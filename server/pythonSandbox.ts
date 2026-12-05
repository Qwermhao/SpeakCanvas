import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { parseFormula, type Formula } from '../shared/mathEngine';
import type { PythonVerificationProof, WaterfallStep } from '../shared/schema';

export interface ParametricAuditInput {
  modelName: string;
  currency: string;
  parameters: Record<string, number>;
  steps: Array<{
    id: string;
    label: string;
    sublabel?: string;
    kind: WaterfallStep['kind'];
    formulaExpr: string;
  }>;
  breakEvenExpr: string;
  breakEvenUnit: string;
}

export interface ParametricAuditOutput {
  steps: WaterfallStep[];
  netResult: number;
  breakEvenValue: number;
  proof: PythonVerificationProof;
}

/** Emit Python exclusively from the arithmetic grammar. Display text never becomes program text. */
function pythonExpression(node: Formula, parameters: Record<string, number>): string {
  const render = (child: Formula) => pythonExpression(child, parameters);
  switch (node.kind) {
    case 'number': return `float(${node.value})`;
    case 'parameter':
      if (!Object.hasOwn(parameters, node.name)) throw new Error(`Unknown model parameter: ${node.name}`);
      return `p[${JSON.stringify(node.name)}]`;
    case 'unary': return `(${node.op}${render(node.value)})`;
    case 'binary': return `(${render(node.left)} ${node.op} ${render(node.right)})`;
    case 'call': {
      const args = node.args.map(render).join(', ');
      switch (node.name) {
        case 'min': case 'max': return `${node.name}([${args}])`;
        case 'round': return `round_amount(${args})`;
        case 'ceil': case 'floor': return `math.${node.name}(${args})`;
        case 'abs': return `abs(${args})`;
      }
    }
  }
}

let activeAudits = 0;

async function runAuditProgram(program: string): Promise<string> {
  if (activeAudits >= 8) throw new Error('The arithmetic verifier is busy. Try again shortly.');
  activeAudits++;
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = execFile('python3', ['-I', '-B', '-'], {
        timeout: 3500, maxBuffer: 32 * 1024, env: { PATH: process.env.PATH, LANG: 'C', LC_ALL: 'C' },
      }, (error, stdout, stderr) => {
        if (error) {
          const reason = stderr.trim().split('\n').at(-1) || 'Python runtime unavailable';
          reject(new Error(`Python could not verify the model: ${reason.slice(0, 180)}`));
          return;
        }
        resolve(stdout.trim());
      });
      child.stdin?.on('error', () => {}); // The completion callback reports an early process exit.
      child.stdin?.end(program);
    });
  } finally {
    activeAudits--;
  }
}

export async function runParametricFinancialAudit(input: ParametricAuditInput): Promise<ParametricAuditOutput> {
  const started = performance.now();
  if (!input.parameters || typeof input.parameters !== 'object' || Array.isArray(input.parameters)) {
    throw new Error('Expected named numeric parameters');
  }
  const entries = Object.entries(input.parameters);
  if (entries.length > 64 || entries.some(([name, value]) => !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name) || !Number.isFinite(value))) {
    throw new Error('Invalid numeric model parameters');
  }
  if (!Array.isArray(input.steps) || !input.steps.length || input.steps.length > 32) throw new Error('Expected 1–32 waterfall steps');
  const parameters = Object.fromEntries(entries);
  const expressions = input.steps.map((step, i) => {
    if (!['start', 'delta', 'subtotal', 'total'].includes(step.kind)) throw new Error('Unknown waterfall step');
    return `step_${i + 1} = round_amount(${pythonExpression(parseFormula(step.formulaExpr), parameters)}, 2)`;
  });
  const summands = input.steps.flatMap((step, i) => step.kind === 'start' || step.kind === 'delta' ? [`step_${i + 1}`] : []);
  const variables = input.steps.map((_, i) => `step_${i + 1}`);
  const breakEven = pythonExpression(parseFormula(input.breakEvenExpr || '0'), parameters);
  const program = [
    'import json, math, platform', '',
    'def round_amount(value, places=0):',
    '    if places != int(places) or abs(places) > 6:',
    '        raise ValueError("Unsupported rounding precision")',
    '    scale = 10.0 ** int(places)',
    '    return math.copysign(math.floor(abs(value) * scale + 0.5) / scale, value)', '',
    `p = ${JSON.stringify(parameters, null, 2)}`, 'p = {key: float(value) for key, value in p.items()}', '',
    ...expressions,
    `net = round_amount(${summands.join(' + ') || '0.0'}, 2)`,
    `break_even = max(0, math.ceil(${breakEven}))`, '',
    'print(json.dumps({',
    `    "steps": [${variables.join(', ')}],`,
    '    "net": net, "break_even": break_even,',
    '    "runtime": "Python " + platform.python_version(),',
    '}, allow_nan=False))',
  ].join('\n');
  const stdout = await runAuditProgram(program);
  const values = JSON.parse(stdout) as { steps: number[]; net: number; break_even: number; runtime: string };
  if (!Array.isArray(values.steps) || input.steps.length !== values.steps.length || !values.steps.every(Number.isFinite)
    || !Number.isFinite(values.net) || !Number.isFinite(values.break_even)) throw new Error('Invalid Python audit result');
  return {
    steps: input.steps.map((step, i) => ({ ...step, value: step.kind === 'total' ? values.net : values.steps[i] })),
    netResult: values.net,
    breakEvenValue: values.break_even,
    proof: {
      verified: true,
      runtime: values.runtime,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      sha256: createHash('sha256').update(program + '\n' + stdout).digest('hex').slice(0, 12),
      code: program,
      stdout,
      parameters,
      executedAt: new Date().toISOString(),
    },
  };
}
