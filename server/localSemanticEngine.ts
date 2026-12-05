import { randomUUID } from 'node:crypto';
import type {
  BentoCard, BentoCardPayload, CanvasBoardState, CausalFlowData, GroundedBenchmarkData,
  PythonWaterfallData, SandboxParameter, TelemetryTrace, UtteranceProcessResponse, VoiceSandboxData,
} from '../shared/schema';
import { runParametricFinancialAudit, type ParametricAuditInput } from './pythonSandbox';

const COFFEE = 'Coffee stall scenario';
const PITCH = 'Live pitch cost scenario';
const SPOKEN_FLOW = 'Spoken workflow';
const SCENARIO_LABEL = 'Illustrative scenario';

function asCard(data: BentoCardPayload, source: string, started: number): BentoCard {
  const orders = { causal_flow: 1, python_waterfall: 2, voice_sandbox: 3, grounded_benchmark: 4, decision_verdict: 5 };
  return {
    id: 'card-' + data.type.replace(/_/g, '-'), type: data.type,
    order: orders[data.type], colSpan: data.type === 'causal_flow' ? 12 : /waterfall|benchmark/.test(data.type) ? 7 : 5,
    updatedAt: new Date().toISOString(), latencyMs: Math.round(performance.now() - started),
    modelBadge: source, data,
  };
}

function localTrace(stage: TelemetryTrace['stage'], model: string, detail: string, started: number): TelemetryTrace {
  return { id: randomUUID(), stage, model, detail, durationMs: Math.round(performance.now() - started),
    timestamp: new Date().toISOString(), status: 'ok' };
}

function words(text: string) {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

function tidy(text: string) {
  return text.trim().replace(/^[\s,.:;–-]+|[\s,.:;!?–-]+$/g, '').trim();
}

function sentence(text: string) {
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}

function spokenFlow(board: CanvasBoardState, input: string): CausalFlowData {
  const existing = board.cards.find(c => c.modelBadge === 'Transcript extraction' && c.data.type === 'causal_flow');
  const previous = existing?.data.type === 'causal_flow' ? existing.data : undefined;
  const original = previous?.nodes.map(n => n.detail || n.label) ?? [];
  const text = tidy(input);
  // A spoken introduction such as “Our bicycle repair workflow. First …”
  // names the board. Preserve its title while subsequent turns add steps.
  const intro = text.match(/^(.{3,76}?)[.:,;]?\s+first(?:ly)?\b/i);
  const rawTitle = intro?.[1].replace(/^(?:(?:here(?:'s| is)|this is)\s+|(?:let's|please)\s+(?:draw|map|explain)\s+)/i, '');
  const title = rawTitle ? sentence(tidy(rawTitle)) : /^first\b/i.test(text) ? SPOKEN_FLOW : previous?.title || SPOKEN_FLOW;
  const before = text.match(/^(before|after)\s+(.+?)[,;:]\s*(.+)$/i);
  const replace = text.match(/^(?:please\s+)?(?:replace|change)\s+(.+?)\s+(?:with|to)\s+(.+)$/i);
  const append = /^(?:and\s+)?(?:then|next|finally|after that|add (?:a |one |another |the )?(?:final |last |new |extra )?step)\b[,:.\s-]*/i;
  const split = (s: string) => s
    .replace(/^.*?\b(?:first(?:ly)?|step one)\b[,:\s-]+/i, '')
    .split(/\s*[;]\s*|[.!?]+\s+|\s*(?:,\s*)?\b(?:and then|then|next|after that|finally|secondly|lastly|which leads to|leading to)\b[,:\s-]*/i)
    .map(tidy).filter(Boolean);
  let clauses: string[];
  if ((before || replace) && original.length) {
    const target = before ? before[2] : replace![1];
    const normalized = (s: string) => words(s).filter(w => !['the','a','an','we','to'].includes(w))
      .map(w => w.replace(/ing$|s$/g, '')).join(' ');
    const key = normalized(target);
    const index = key ? original.findIndex(c => normalized(c).includes(key)) : -1;
    clauses = [...original];
    if (index >= 0) {
      clauses.splice(index + (before?.[1]?.toLowerCase() === 'after' ? 1 : 0), replace ? 1 : 0, tidy(before ? before[3] : replace![2]));
    } else {
      // Keep the spoken instruction intact when the referenced step is ambiguous.
      clauses.push(text);
    }
  } else {
    const fresh = split(text.replace(append, ''));
    const startsNew = /\b(?:first|step one)\b/i.test(text) || /\b(?:new workflow|start over)\b/i.test(text);
    clauses = (startsNew ? [] : original).concat(fresh);
  }
  const nodes: CausalFlowData['nodes'] = clauses.filter(Boolean).slice(0, 30).map((clause, i, all) => {
    const label = clause.length > 54 ? clause.split(/\s+/).slice(0, 6).join(' ') + '…' : clause;
    return { id: 'spoken-' + (i + 1), label: sentence(label), detail: label === clause ? '' : sentence(clause),
      category: i === 0 ? 'trigger' : i === all.length - 1 ? 'outcome' : 'mechanism', impact: 'neutral' };
  });
  return { type: 'causal_flow', title, subtitle: 'Steps captured from speech', summaryInsight: '',
    nodes, edges: nodes.slice(1).map((node, i) => ({ from: nodes[i].id, to: node.id, label: 'Next', polarity: 'neutral' })) };
}

const smallNumbers: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const numberWord = '(?:' + Object.keys(smallNumbers).concat('hundred', 'thousand').join('|') + ')';
const spokenNumbers = new RegExp('\\b' + numberWord + '(?:[\\s-]+(?:and\\s+)?' + numberWord + ')*\\b', 'gi');

export function normalizeNumbers(text: string) {
  return text.toLowerCase().replace(/(\d),(\d{3})\b/g, '$1$2').replace(spokenNumbers, matched => {
    let total = 0;
    let part = 0;
    for (const word of matched.split(/[\s-]+/)) {
      if (word === 'and') continue;
      if (word === 'hundred') part = Math.max(1, part) * 100;
      else if (word === 'thousand') { total += Math.max(1, part) * 1000; part = 0; }
      else part += smallNumbers[word];
    }
    return String(total + part);
  }).replace(/(\d+)\s+dollars?\s+(?:and\s+)?(\d{1,2})\s+cents?\b/g,
    (_, dollars: string, cents: string) => dollars + '.' + cents.padStart(2, '0'))
    .replace(/(\d+) point (\d+)\b/g, '$1.$2');
}

function numberFrom(text: string, patterns: RegExp[], fallback: number): number {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match) {
      const n = Number(match[1].replace(/,/g, ''));
      if (Number.isFinite(n)) return n;
    }
  }
  return fallback;
}

function bounded(p: SandboxParameter, n: number) { return Math.max(p.min, Math.min(n, p.max)); }

export function detectVoiceSliderMutation(utterance: string, sandbox?: VoiceSandboxData): Record<string, number> | null {
  if (!sandbox) return null;
  const text = normalizeNumbers(utterance);
  const magnitude = '(\\d+(?:,\\d{3})*(?:\\.\\d+)?)';
  const signals: Array<[string, string]> = [
    ['cups', 'cups?|volume|orders?'],
    ['concurrent_users', 'audience|viewers?|people|users?'],
    ['daily_rent', 'rent|booth fee'],
    ['price', 'price|latte'],
    ['cogs', 'ingredients?|unit cost'],
    ['quantity', 'sales|volume|quantity|units?|tickets?|badges?|prints?|orders?|bookings?'],
    ['unit_cost', 'variable cost|unit cost'],
    ['fixed_costs', 'fixed costs?|overhead'],
    ['pitch_mins', 'duration|minutes?'],
  ];
  const changes: Record<string, number> = {};
  for (const [key, nouns] of signals) {
    const p = sandbox.parameters.find(v => v.key === key);
    if (!p) continue;
    const name = '(?:' + nouns + ')';
    const by = text.match(new RegExp('(raise|increase|bump|reduce|lower|drop)\\b[^,.]{0,18}\\b' + name + '\\s+by\\s+\\$?' + magnitude, 'i'));
    if (by) {
      const change = Number(by[2].replace(/,/g, '')) * (/reduce|lower|drop/.test(by[1]) ? -1 : 1);
      changes[key] = bounded(p, Math.round((p.value + change) * 100) / 100);
      continue;
    }
    const amountAfter = new RegExp('\\b' + name + '\\s+(?:down\\s+to|up\\s+to|to|at|=)\\s*\\$?' + magnitude, 'i');
    const amountBefore = new RegExp('\\b(?:to|at|hit|reach)\\s+\\$?' + magnitude + '\\s+' + name + '\\b', 'i');
    const n = numberFrom(text, [amountAfter, amountBefore], NaN);
    if (Number.isFinite(n)) changes[key] = bounded(p, n);
  }
  return Object.keys(changes).length ? changes : null;
}

function param(key: string, label: string, value: number, min: number, max: number, step: number, unit = '', prefix?: string): SandboxParameter {
  return { key, label, unit, prefix, min: Math.min(min, value), max: Math.max(max, value), step, value, baselineValue: value };
}

function stepsFor(row: [string, string, 'start' | 'delta' | 'subtotal' | 'total', string][]): ParametricAuditInput['steps'] {
  return row.map(([id, label, kind, formulaExpr]) => ({ id, label, kind, formulaExpr }));
}

interface ScenarioModel {
  scenario: string;
  title: string;
  parameters: SandboxParameter[];
  steps: ParametricAuditInput['steps'];
  expr: string;
  breakEvenExpr: string;
  breakEvenUnit: string;
  breakEvenLabel?: string;
  assumptions: string;
  presets: VoiceSandboxData['presets'];
}

function coffeeModel(text: string): ScenarioModel {
  const rent = numberFrom(text, [/rent\D{0,12}(\d+(?:\.\d+)?)/i], 180);
  const cups = numberFrom(text, [/(\d+)\s*cups/i], 95);
  const price = numberFrom(text, [/cups\s+at\s+\$?(\d+(?:\.\d+)?)/i, /\$?(\d+(?:\.\d+)?)\s*(?:a cup|per cup|each)/i, /price\D{0,12}(\d+(?:\.\d+)?)/i], 6.5);
  const cogs = numberFrom(text, [/(?:ingredients|unit cost|cogs)\D{0,12}(\d+(?:\.\d+)?)/i], 2.1);
  const gst = numberFrom(text, [/(\d+(?:\.\d+)?)\s*(?:%|percent)\s*gst/i, /gst\D{0,10}(\d+(?:\.\d+)?)/i], 9);
  const margin = 'price / (1 + gst_rate / 100) - cogs - packaging_mdr';
  const expr = 'cups * (' + margin + ') - daily_rent - shift_fixed';
  return {
    scenario: COFFEE, title: 'Daily profit and loss', expr,
    breakEvenExpr: 'ceil((daily_rent + shift_fixed) / (' + margin + '))', breakEvenUnit: 'cups',
    assumptions: 'Example model includes $196.71 per shift and $0.36 packaging per cup.',
    parameters: [
      param('cups', 'Cups sold', cups, 0, 250, 1, ' cups'),
      param('price', 'Menu price', price, 2, 15, 0.1, '/cup', '$'),
      param('cogs', 'Ingredients', cogs, 0.2, 5, 0.1, '/cup', '$'),
      param('daily_rent', 'Daily rent', rent, 0, 500, 5, '/day', '$'),
      param('gst_rate', 'Inclusive GST', gst, 0, 15, 1, '%'),
      param('shift_fixed', 'Shift cost', 196.71, 0, 400, 1, '/day', '$'),
      param('packaging_mdr', 'Packaging & fees', 0.36, 0, 1, 0.01, '/cup', '$'),
    ],
    steps: stepsFor([
      ['gross_sales', 'Gross sales', 'start', 'cups * price'],
      ['gst_cut', 'GST', 'delta', '-(cups * price - cups * price / (1 + gst_rate / 100))'],
      ['ops_cogs', 'Operations', 'delta', '-(cups * (cogs + packaging_mdr) + shift_fixed)'],
      ['pre_rent_cash', 'Before rent', 'subtotal', 'cups * (' + margin + ') - shift_fixed'],
      ['booth_rent', 'Rent', 'delta', '-daily_rent'],
      ['net_pnl', 'Daily net', 'total', '0'],
    ]),
    presets: [
      { id: 'baseline', label: 'Starting case', values: { cups, price, daily_rent: rent } },
      { id: 'price-up', label: 'Price +$1', values: { cups, price: price + 1, daily_rent: rent } },
      { id: 'target', label: '120 cups', values: { cups: 120, price, daily_rent: rent } },
    ],
  };
}

function spokenUnitModel(raw: string): ScenarioModel | undefined {
  const text = normalizeNumbers(raw);
  // These four amounts must come from the speaker. Guessing any one of them changes the result.
  const sale = text.match(/\b(\d+)\s+([a-z]+)\s+(?:at|for|priced at|selling for|selling at)\s+\$?\s*(\d+(?:\.\d+)?)/);
  if (!sale || /^(?:days?|minutes?|percent|dollars?|cents?)$/.test(sale[2])) return;
  const unit = sale[2];
  const item = unit.endsWith('ies') ? unit.slice(0, -3) + 'y' : unit.replace(/s$/, '');
  const amount = '(\\d+(?:\\.\\d+)?)';
  const unitCost = numberFrom(text, [
    new RegExp('(?:each\\s+' + item + '|(?:unit|variable)\\s+costs?)\\s+(?:(?:costs?|is|are|us|of)\\s+)*\\$?\\s*' + amount),
    new RegExp(item + 's?\\s+costs?\\s+(?:us\\s+)?\\$?\\s*' + amount),
    new RegExp('(?:costs?|pay|spend)\\s+(?:us\\s+)?\\$?\\s*' + amount + '\\s*(?:dollars?\\s+)?(?:per|a|each)\\s+' + item),
  ], NaN);
  const fixed = numberFrom(text, [
    /(?:fixed (?:costs?|fees?|expenses?)|overhead)\s*(?:(?:are|is|of|total|at|equals?)\s+)*\$?\s*(\d+(?:\.\d+)?)/,
    /(\d+(?:\.\d+)?)\s*(?:dollars?\s+)?(?:in|of)\s+fixed costs?/,
  ], NaN);
  if (!Number.isFinite(unitCost) || !Number.isFinite(fixed)) return;
  const qty = Number(sale[1]);
  const price = Number(sale[3]);
  const name = sentence(item) + ' economics';
  const positiveMargin = price > unitCost;
  return {
    scenario: name, title: name, expr: 'quantity * (price - unit_cost) - fixed_costs',
    breakEvenExpr: positiveMargin ? 'ceil(fixed_costs / (price - unit_cost))' : 'ceil(max(0, fixed_costs - quantity * (price - unit_cost)))',
    breakEvenLabel: positiveMargin ? 'Break-even' : 'Funding gap', breakEvenUnit: positiveMargin ? unit : 'dollars',
    assumptions: 'Uses the spoken quantity, selling price, cost per unit and fixed costs.',
    parameters: [
      param('quantity', sentence(unit) + ' sold', qty, 0, Math.max(qty * 3, 100), 1, ' ' + unit),
      param('price', 'Selling price', price, 0, Math.max(price * 3, 20), 0.1, '/unit', '$'),
      param('unit_cost', 'Unit cost', unitCost, 0, Math.max(unitCost * 3, 10), 0.1, '/unit', '$'),
      param('fixed_costs', 'Fixed costs', fixed, 0, Math.max(fixed * 3, 200), 1, '', '$'),
    ],
    steps: stepsFor([
      ['revenue', 'Revenue', 'start', 'quantity * price'],
      ['variable', 'Variable cost', 'delta', '-quantity * unit_cost'],
      ['fixed', 'Fixed cost', 'delta', '-fixed_costs'],
      ['profit', 'Net profit', 'total', '0'],
    ]), presets: [],
  };
}

function pitchModel(text: string): ScenarioModel {
  const people = numberFrom(text, [/(\d+(?:,\d{3})*)\s*(?:live\s+)?(?:people|audience|viewers|users)/i], 335);
  const minutes = numberFrom(text, [/(\d+)\s*min/i], 3);
  return {
    scenario: PITCH, title: 'Pitch cost estimate',
    expr: 'hourly_rate * 1.5 - concurrent_users * pitch_mins * cloudrun_rate - pitch_mins * 0.19 - 0.14',
    breakEvenExpr: '1', breakEvenUnit: 'pitch',
    assumptions: 'Example pricing assumptions. Actual cloud charges depend on usage and billing.',
    parameters: [
      param('concurrent_users', 'Audience', people, 1, 3000, 1, ' people'),
      param('pitch_mins', 'Duration', minutes, 1, 30, 1, ' min'),
      param('hourly_rate', 'Team hourly value', 120, 0, 400, 1, '/hr', '$'),
      param('cloudrun_rate', 'Assumed rate', 0.0024, 0, 0.01, 0.0001, '/viewer-min', '$'),
    ],
    steps: stepsFor([
      ['prep', 'Prep time saved', 'start', 'hourly_rate * 1.5'],
      ['compute', 'Compute', 'delta', '-concurrent_users * pitch_mins * cloudrun_rate'],
      ['audio', 'Audio', 'delta', '-pitch_mins * 0.19'],
      ['audit', 'Audit', 'delta', '-0.14'],
      ['net', 'Net value', 'total', '0'],
    ]),
    presets: [
      { id: 'baseline', label: 'Starting case', values: { concurrent_users: people, pitch_mins: minutes } },
      { id: 'townhall', label: '2,000 viewers', values: { concurrent_users: 2000, pitch_mins: minutes } },
    ],
  };
}

function scenarioFlow(scenario: string): CausalFlowData {
  const items = scenario === COFFEE
    ? ['Rain reduces foot traffic', 'Fewer cups are sold', 'Rent and shift costs stay fixed', 'Daily margin falls']
    : ['Presenter explains a workflow', 'Speech becomes a board', 'Python checks the arithmetic', 'A link shares the outcome'];
  return {
    type: 'causal_flow', title: scenario === COFFEE ? 'How rain affects a coffee stall' : 'From speech to a shared board',
    subtitle: SCENARIO_LABEL, summaryInsight: '',
    nodes: items.map((label, i) => ({ id: 's' + i, label, detail: '', impact: 'neutral',
      category: (['trigger', 'mechanism', 'bottleneck', 'outcome'] as const)[i] })),
    edges: items.slice(1).map((_, i) => ({ from: 's' + i, to: 's' + (i + 1), label: 'Next', polarity: 'neutral' })),
  };
}

function scenarioComparison(scenario: string, values: Record<string, number>): GroundedBenchmarkData {
  const coffee = scenario === COFFEE;
  const value = coffee ? values.daily_rent : values.concurrent_users;
  const cases = coffee ? [0.8, 1, 1.2] : [0.5, 1, 2];
  const display = (multiplier: number) => {
    const qty = Math.round(value * multiplier);
    return { scope: coffee ? '$' + qty + '/day' : qty + ' viewers',
      difference: coffee ? '$' + Math.abs(qty - value).toFixed(2) + '/day' :
        '$' + (qty * values.pitch_mins * values.cloudrun_rate).toFixed(2) };
  };
  return { type: 'grounded_benchmark', title: coffee ? 'Rent sensitivity' : 'Audience sensitivity',
    subtitle: 'Illustrative comparison using your model inputs', searchQuery: '',
    columns: [{ key: 'case', label: 'Scenario' }, { key: 'scope', label: coffee ? 'Rent' : 'Audience' },
      { key: 'difference', label: coffee ? 'Distance from baseline' : 'Estimated compute' }],
    rows: cases.map((n, i) => ({ id: 'case-' + i, cells: { case: ['Low', 'Baseline', 'High'][i], ...display(n) },
      highlight: i === 1 })), takeaway: coffee ? 'These rent scenarios use 80%, 100% and 120% of the spoken baseline. No market quotes were retrieved.' :
      'Estimates apply the assumed per-viewer rate to half, baseline and double the audience. No provider prices were retrieved.',
    citations: [], groundedBy: 'illustrative' };
}

function valueMap(sandbox: VoiceSandboxData) {
  return Object.fromEntries(sandbox.parameters.map(p => [p.key, p.value]));
}

async function auditCards(sandbox: VoiceSandboxData, waterfall: Pick<PythonWaterfallData, 'title' | 'subtitle' | 'currency' | 'steps' | 'breakEvenExpr' | 'breakEvenUnit' | 'unitLabel' | 'breakEvenLabel'>, started: number) {
  const audit = await runParametricFinancialAudit({
    modelName: waterfall.title, currency: waterfall.currency, parameters: valueMap(sandbox),
    steps: waterfall.steps.map(s => ({ ...s, formulaExpr: s.formulaExpr || String(s.value) })),
    breakEvenExpr: waterfall.breakEvenExpr || '0', breakEvenUnit: waterfall.breakEvenUnit,
  });
  const sign = audit.netResult >= 0 ? '+' : '−';
  const result: PythonWaterfallData = {
    ...waterfall, type: 'python_waterfall', steps: audit.steps, netResult: audit.netResult,
    breakEvenValue: audit.breakEvenValue, pythonVerification: audit.proof,
    trapAlert: { title: 'Net result ' + sign + waterfall.currency + Math.abs(audit.netResult).toFixed(2),
      detail: waterfall.subtitle, severity: audit.netResult < 0 ? 'critical' : 'resolved' },
  };
  return { result, cards: [asCard(result, audit.proof.runtime, started), asCard(sandbox, 'Interactive model', started)],
    trace: { ...localTrace('python_sandbox', audit.proof.runtime, 'Recalculated with current parameters.', started),
      durationMs: audit.proof.durationMs, pythonVerified: audit.proof.verified } };
}

function buildVerdict(wf: PythonWaterfallData, started: number): BentoCard {
  const net = wf.netResult;
  const money = (net < 0 ? '−' : '+') + wf.currency + Math.abs(net).toFixed(2);
  return asCard({ type: 'decision_verdict', title: 'Scenario decision',
    verdict: net >= 0 ? 'GO_WITH_CONDITIONS' : 'HOLD_AND_FIX',
    verdictLabel: net >= 0 ? 'GO WITH CONDITIONS' : 'REVIEW COSTS',
    headline: net >= 0 ? 'The model clears its costs at ' + money + '.' : 'The model runs a deficit of ' + wf.currency + Math.abs(net).toFixed(2) + '.',
    rationale: wf.subtitle, kpis: [{ label: 'Net result', value: money, tone: net >= 0 ? 'positive' : 'negative' },
      { label: wf.breakEvenLabel, value: wf.breakEvenValue + ' ' + wf.breakEvenUnit, tone: 'neutral' }],
    actions: [{ id: 'check', text: 'Confirm the input assumptions before making a commitment.', owner: 'Presenter', impact: 'Check estimate' }],
  }, 'Scenario decision', started);
}

export async function runLocalVerifiedSynthesis(board: CanvasBoardState, utterance: string): Promise<UtteranceProcessResponse> {
  const started = performance.now();
  const cards: BentoCard[] = [];
  const traces: TelemetryTrace[] = [];
  const previousSandbox = board.cards.find(c => c.data.type === 'voice_sandbox')?.data;
  const previousWaterfall = board.cards.find(c => c.data.type === 'python_waterfall')?.data;
  const sandbox = previousSandbox?.type === 'voice_sandbox' ? previousSandbox : undefined;
  const waterfall = previousWaterfall?.type === 'python_waterfall' ? previousWaterfall : undefined;
  const flow = board.cards.find(c => c.data.type === 'causal_flow')?.data;
  const coffeeContext = flow?.type === 'causal_flow' && flow.title === 'How rain affects a coffee stall' || sandbox?.title === COFFEE;
  const pitchContext = flow?.type === 'causal_flow' && flow.title === 'From speech to a shared board' || sandbox?.title === PITCH;
  const comparison = /\b(compare|comparison|versus|benchmark|rentals?)\b/i.test(utterance);
  const verdict = /\b(verdict|decision|conclude|recommendation)\b/i.test(utterance);
  const change = detectVoiceSliderMutation(utterance, sandbox);
  const isCoffee = /\b(?:coffee stall|pop[- ]up coffee|coffee kiosk|oat latte)\b/i.test(utterance) ||
    Boolean(coffeeContext && (/\b(?:rent|cups?|latte|ingredients?|gst|booth|volume)\b/i.test(utterance) || verdict || comparison));
  const isPitch = /\b(?:zero slides|no slides)\b/i.test(utterance) ||
    Boolean(pitchContext && (/\b(?:cloud\s*run|audience|viewers?|pitch|slides?|billing)\b/i.test(utterance) || verdict || comparison));
  const candidate = !isCoffee && !isPitch && /\b(?:costs?|sell|sold|tickets?|units?|sales|fixed|overhead)\b/i.test(utterance)
    ? spokenUnitModel(utterance) || (sandbox ? undefined : spokenUnitModel([...board.transcript.slice(-2).map(t => t.text), utterance].join('. ')))
    : undefined;
  const scenario = isCoffee ? COFFEE : isPitch ? PITCH : candidate?.scenario;
  const editingFlow = /^(?:(?:please|and)\s+)?(?:first|then|next|finally|add (?:a |one |another |the )?(?:final |last |new |extra )?step|before|after|change .+ (?:to|with)|replace)\b/i.test(utterance);
  const response: UtteranceProcessResponse = { engineMode: 'local-python-verified', upsertedCards: cards, traces };
  if ((!scenario && !change && !(verdict && waterfall)) || editingFlow && !change && !candidate) {
    const result = spokenFlow(board, utterance);
    cards.push(asCard(result, 'Transcript extraction', started));
    traces.push(localTrace('local_synthesis', 'Transcript extraction', 'Mapped spoken clauses in sequence.', started));
    return { ...response, sessionTitle: result.title, sessionSubtitle: 'Steps captured from speech' };
  }

  let activeSandbox = sandbox;
  let activeWaterfall = waterfall;
  if (change && sandbox && waterfall) {
    activeSandbox = { ...sandbox, parameters: sandbox.parameters.map(p => ({ ...p, value: change[p.key] ?? p.value })),
      lastVoiceAction: { command: utterance, updatedKeys: Object.keys(change), timestamp: new Date().toISOString() } };
    const updated = await auditCards(activeSandbox, waterfall, started);
    cards.push(...updated.cards);
    traces.push(updated.trace);
    activeWaterfall = updated.result;
    response.sliderUpdates = { command: utterance, values: change };
  } else if (scenario) {
    if (!candidate && (!flow || scenario === COFFEE && !coffeeContext || scenario === PITCH && !pitchContext)) {
      cards.push(asCard(scenarioFlow(scenario), SCENARIO_LABEL, started));
    }
    const mentionsInputs = /\d/.test(utterance) && /\b(?:rent|cups?|costs?|gst|pricing|audience|viewers?|roi)\b/i.test(utterance);
    if (candidate || mentionsInputs) {
      const model = candidate || (scenario === PITCH ? pitchModel(utterance) : coffeeModel(utterance));
      activeSandbox = { type: 'voice_sandbox', title: model.scenario, subtitle: model.assumptions, currency: '$',
        parameters: model.parameters, presets: model.presets, primaryMetric: { label: 'Net result', expr: model.expr,
          prefix: '$', positiveThreshold: 0 }, secondaryMetrics: [{ label: model.breakEvenLabel || 'Break-even', expr: model.breakEvenExpr, unit: ' ' + model.breakEvenUnit }] };
      const generated = await auditCards(activeSandbox, { title: model.title, subtitle: model.assumptions,
        currency: '$', unitLabel: model.breakEvenUnit, breakEvenLabel: model.breakEvenLabel || 'Break-even', breakEvenUnit: model.breakEvenUnit,
        breakEvenExpr: model.breakEvenExpr, steps: model.steps.map(s => ({ ...s, value: 0 })) }, started);
      cards.push(...generated.cards);
      traces.push(generated.trace);
      activeWaterfall = generated.result;
    }
  }
  if (comparison && (scenario === COFFEE || scenario === PITCH) && activeSandbox && activeSandbox.title === scenario) {
    cards.push(asCard(scenarioComparison(scenario, valueMap(activeSandbox)), SCENARIO_LABEL, started));
    traces.push(localTrace('local_synthesis', SCENARIO_LABEL, 'Compared assumptions from the current model.', started));
  }
  if (activeWaterfall && (verdict || change && board.cards.some(c => c.type === 'decision_verdict'))) {
    cards.push(buildVerdict(activeWaterfall, started));
  }
  if (scenario) {
    response.sessionTitle = scenario;
    response.sessionSubtitle = candidate ? candidate.assumptions : 'Illustrative model with adjustable assumptions';
  }
  if (!traces.length) traces.push(localTrace('local_synthesis', SCENARIO_LABEL, 'Selected an illustrative scenario from the transcript.', started));
  return response;
}
