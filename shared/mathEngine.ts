/** Small arithmetic grammar shared by the browser preview and the Python audit. */
type Operator = '+' | '-' | '*' | '/';
type FunctionName = 'abs' | 'ceil' | 'floor' | 'round' | 'min' | 'max';
export type Formula =
  | { kind: 'number'; value: number }
  | { kind: 'parameter'; name: string }
  | { kind: 'unary'; op: '+' | '-'; value: Formula }
  | { kind: 'binary'; op: Operator; left: Formula; right: Formula }
  | { kind: 'call'; name: FunctionName; args: Formula[] };

export function parseFormula(source: string): Formula {
  if (typeof source !== 'string' || !source.trim() || source.length > 512) {
    throw new Error('Expected an arithmetic formula of 1–512 characters');
  }
  const tokens = source.match(/(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_][A-Za-z0-9_]*|[^\s]/g) || [];
  let index = 0;

  function requireToken(token: string) {
    if (tokens[index++] !== token) throw new Error(`Expected ${token} in formula`);
  }
  function primary(): Formula {
    const token = tokens[index++];
    if (!token) throw new Error('Missing value in formula');
    if (token === '-' || token === '+') return { kind: 'unary', op: token, value: primary() };
    if (token === '(') {
      const result = sum();
      requireToken(')');
      return result;
    }
    if (/^[.\d]/.test(token) && Number.isFinite(Number(token))) return { kind: 'number', value: Number(token) };
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(token)) throw new Error('Unsupported formula token');
    if (tokens[index] !== '(') return { kind: 'parameter', name: token };
    const functions = ['abs', 'ceil', 'floor', 'round', 'min', 'max'];
    if (!functions.includes(token)) throw new Error('Unsupported arithmetic function');
    index++;
    const args = [sum()];
    while (tokens[index] === ',') { index++; args.push(sum()); }
    requireToken(')');
    const maxArgs = token === 'round' ? 2 : (token === 'min' || token === 'max' ? 32 : 1);
    if (args.length > maxArgs) throw new Error(`Too many arguments to ${token}`);
    return { kind: 'call', name: token as FunctionName, args };
  }
  function product(): Formula {
    let result = primary();
    while (tokens[index] === '*' || tokens[index] === '/') {
      const op = tokens[index++] as Operator;
      result = { kind: 'binary', op, left: result, right: primary() };
    }
    return result;
  }
  function sum(): Formula {
    let result = product();
    while (tokens[index] === '+' || tokens[index] === '-') {
      const op = tokens[index++] as Operator;
      result = { kind: 'binary', op, left: result, right: product() };
    }
    return result;
  }
  const result = sum();
  if (index !== tokens.length) throw new Error('Unexpected trailing formula input');
  return result;
}

// Financial model convention: round midpoint values away from zero.
export function roundAmount(value: number, places = 2): number {
  if (!Number.isInteger(places) || Math.abs(places) > 6) throw new Error('Unsupported rounding precision');
  const scale = 10 ** places;
  return Math.sign(value) * Math.floor(Math.abs(value) * scale + 0.5) / scale;
}

function evaluate(node: Formula, vars: Record<string, number>): number {
  if (node.kind === 'number') return node.value;
  if (node.kind === 'parameter') {
    if (!Object.hasOwn(vars, node.name) || !Number.isFinite(vars[node.name])) throw new Error('Unknown parameter');
    return vars[node.name];
  }
  if (node.kind === 'unary') {
    const value = evaluate(node.value, vars);
    return node.op === '-' ? -value : value;
  }
  if (node.kind === 'binary') {
    const left = evaluate(node.left, vars);
    const right = evaluate(node.right, vars);
    switch (node.op) {
      case '+': return left + right;
      case '-': return left - right;
      case '*': return left * right;
      case '/': if (!right) throw new Error('Division by zero'); return left / right;
    }
  }
  const args = node.args.map(arg => evaluate(arg, vars));
  switch (node.name) {
    case 'ceil': return Math.ceil(args[0]);
    case 'floor': return Math.floor(args[0]);
    case 'abs': return Math.abs(args[0]);
    case 'round': return roundAmount(args[0], args[1] ?? 0);
    case 'min': return Math.min(...args);
    case 'max': return Math.max(...args);
  }
}

export function evaluateUnroundedFormula(expr: string | undefined, vars: Record<string, number>, fallback = 0): number {
  try {
    const value = evaluate(parseFormula(expr || ''), vars);
    return Number.isFinite(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

export function evaluateFormula(expr: string | undefined, vars: Record<string, number>, fallback = 0): number {
  return roundAmount(evaluateUnroundedFormula(expr, vars, fallback));
}

export function formatMoney(amount: number, currency = '$', showPlus = false): string {
  const absVal = Math.abs(amount);
  const formatted = absVal.toLocaleString('en-US', {
    minimumFractionDigits: absVal % 1 === 0 && absVal >= 100 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  if (amount < -0.005) return `-${currency}${formatted}`;
  if (showPlus && amount > 0.005) return `+${currency}${formatted}`;
  return `${currency}${formatted}`;
}
