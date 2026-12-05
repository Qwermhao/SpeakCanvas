import { randomUUID } from 'node:crypto';
import type { UtteranceProcessRequest, UtteranceProcessResponse } from '../shared/schema';
import { parseFormula, type Formula } from '../shared/mathEngine';
import { normalizeNumbers } from './localSemanticEngine';

import { PENDING_FINANCE } from '../shared/schema';
const money = '(?:s?\\$|sgd|usd)?\\s*';
const amount = '(-?\\d+(?:\\.\\d+)?)';
const connector = '(?:\\s+(?:is|are|of|equals?|was|were|us|total|at|to|costs?|sales|sold|volume|quantity|count)){0,4}\\s*[,=:]?\\s*';
const countUnits = 'tickets?|cups?|units?|items?|badges?|prints?|boxes?|orders?|seats?|customers?|attendees?|viewers?|users?|copies|pieces?|people|participants?|members?|bottles?|meals?|books?';
const clean = (s: string) => normalizeNumbers(s).replace(/\s+/g, ' ').trim();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

type Parameter = { key?: unknown; label?: unknown; unit?: unknown; value?: unknown; sourceQuote?: unknown };
interface Model { parameters?: Parameter[]; steps?: { formulaExpr?: string }[]; primaryExpr?: string; breakEvenExpr?: string }

export function financeTurns(req: UtteranceProcessRequest): string[] {
  const current = req.utterance.trim();
  if (/\b(?:start over|new (?:scenario|model|budget|business|example)|different (?:scenario|model))\b/i.test(current)) return [current];
  if (/\b(?:we (?:sell|expect to sell)|we are selling)\b.*\b(?:at|for)\b/i.test(current)) return [current];
  const pending = req.boardState.cards.find(c => c.id === PENDING_FINANCE)?.data;
  if (pending?.type === 'causal_flow' && /\d|quantity|cost|sales|sell|price|ticket|rent|volume|rate/i.test(clean(current))) {
    const quoted = pending.nodes.filter(n => n.id.startsWith('heard-')).map(n => n.detail);
    return [...quoted.slice(-3), current];
  }
  // A complete older audit, canned scenario or a separate sale is never evidence for a new model.
  if (pending || req.boardState.cards.some(c => c.type === 'python_waterfall' || c.modelBadge === 'Illustrative scenario') || /\b(?:we (?:sell|expect to sell)|new plan)\b/i.test(current)) return [current];
  const prior: string[] = [];
  for (const turn of [...req.boardState.transcript].reverse().slice(0, 3)) {
    if (turn.triggeredCardTypes?.some(t => t === 'python_waterfall' || t === 'voice_sandbox') || !/\b(?:sell|sold|price|costs?|rent|tickets?|quantity|volume)\b/i.test(turn.text)) break;
    prior.unshift(turn.text);
  }
  return [...prior, current];
}

function extract(text: string, patterns: string[]): number[] {
  return patterns.flatMap(pattern => Array.from(text.matchAll(new RegExp(pattern, 'gi')), m => ({ position: m.index, value: Number(m[1]) })))
    .sort((a, b) => a.position - b.position).map(hit => hit.value);
}
const quantities = (text: string, unitWords = countUnits) => extract(text, [
  `(?<![\\d.$])\\b${amount}\\s+(?:${unitWords})\\b(?!\\s+(?:price|cost))`,
  `\\b(?:quantity|(?:sales|daily) volume|number of (?:${unitWords})|(?:${unitWords})\\s+(?:sold|sales|count))${connector}${amount}\\b(?!\\s*(?:dollars?|percent|%))`,
]);

export function missingVolume(turns: string[]): boolean {
  const text = clean(turns.join(' . '));
  return /\b(?:sell|selling|sold)\b/.test(text) && /\b(?:fixed costs?|overhead|unit cost)\b/.test(text)
    && new RegExp(`\\b(?:${countUnits})\\b`).test(text) && !quantities(text).length;
}

function parameterIsSpoken(p: Parameter, turns: string[]): boolean {
  if (typeof p.key !== 'string' || typeof p.value !== 'number' || !Number.isFinite(p.value)) return false;
  const descriptor = (p.key + ' ' + String(p.label || '')).toLowerCase().replace(/_/g, ' ');
  const text = turns.map(clean).join(' . ');
  let values: number[];
  if (/\b(?:fixed|overhead)\b/.test(descriptor)) {
    values = extract(text, [`\\b(?:fixed (?:costs?|fees?|expenses?|overhead)|overhead)${connector}${money}${amount}`, `${money}${amount}\\s*(?:dollars?\\s+)?(?:in |of )?fixed costs?`]);
  } else if (/\b(?:unit|variable|ingredient|ingredients|cogs|per)\b/.test(descriptor) && /cost|cogs|ingredient/.test(descriptor)) {
    values = extract(text, [`\\b(?:unit costs?|variable costs?|ingredients?|cogs|(?:each\\s+)?[a-z]+\\s+costs?\\b(?!\\s+(?:fixed|total)))${connector}${money}${amount}`, `\\b(?:costs?|costs? us|pay)\\s+${money}${amount}\\s*(?:dollars?\\s+)?(?:per|a|each)\\s+[a-z]+`]);
    // Exclude fixed-cost matches from the broad "ticket costs" pattern.
    const variableOnly = text.replace(new RegExp(`\\b(?:fixed|total) costs?${connector}${money}${amount}`, 'gi'), '');
    if (variableOnly !== text) return parameterIsSpoken(p, [variableOnly]);
  } else if (/\b(?:price|selling|fare)\b/.test(descriptor)) {
    values = extract(text, [`\\b(?:price|priced|fare|sells? for|selling for|(?:${countUnits})\\s+(?:at|for))${connector}${money}${amount}`]);
  } else if (/\b(?:quantity|volume|count|sold|sales quantity|attendance|viewers?|tickets?|cups?|units?|attendees?|customers?)\b/.test(descriptor)) {
    values = quantities(text);
  } else {
    // Other input types require a verbatim, single-valued source phrase naming the field.
    if (typeof p.sourceQuote !== 'string' || !p.sourceQuote.trim()) return false;
    const quote = clean(p.sourceQuote);
    if (!turns.some(t => clean(t).includes(quote))) return false;
    const names = descriptor.split(/[^a-z]+/).filter(word => word.length > 2 && !['per','day','the','input','value','cost','total','rate','unit','base','number'].includes(word));
    if (!names.length || !names.some(n => new RegExp('\\b'+escape(n)+'s?\\b').test(quote))) return false;
    values = extract(quote, [amount]);
    if (values.length !== 1) return false;
  }
  return values.at(-1) === p.value;
}

function structuralFormula(node: Formula, parent?: Formula): boolean {
  switch (node.kind) {
    case 'number': return node.value === 0 || node.value === 1 || (node.value === 100 && parent?.kind === 'binary' && parent.op === '/' && parent.right === node) || (parent?.kind === 'call' && parent.name === 'round' && parent.args[1] === node && Number.isInteger(node.value) && node.value >= 0 && node.value <= 6);
    case 'parameter': return true;
    case 'unary': return structuralFormula(node.value, node);
    case 'binary': return structuralFormula(node.left, node) && structuralFormula(node.right, node);
    case 'call': return node.args.every(child => structuralFormula(child, node));
  }
}

export function unconfirmedFinancialInputs(model: Model, turns: string[]): string[] {
  const questions: string[] = [];
  if (!Array.isArray(model.parameters) || !model.parameters.length) questions.push('the model inputs');
  for (const p of model.parameters || []) if (!parameterIsSpoken(p, turns)) {
    questions.push(String(p.label || p.key || 'input').slice(0, 65));
  }
  if (missingVolume(turns)) questions.push('quantity sold');
  const formulas = [...(model.steps || []).map(s => s.formulaExpr), model.primaryExpr, model.breakEvenExpr].filter((s): s is string => Boolean(s));
  try { if (!formulas.every(s => structuralFormula(parseFormula(s)))) questions.push('the amounts used in the calculation'); }
  catch { questions.push('the calculation inputs'); }
  return [...new Set(questions)];
}

export function awaitingFinancialInputs(turns: string[], questions: string[]): UtteranceProcessResponse {
  const timestamp = new Date().toISOString();
  const detail = `Please state ${questions.join(', ')} with its unit.`;
  const heard = turns.slice(-4).map((turn, i) => ({ id: `heard-${i}`, label: 'Heard', detail: turn, category: 'trigger' as const, impact: 'neutral' as const }));
  return { sessionTitle: 'Confirm financial inputs', sessionSubtitle: detail, engineMode: 'local-python-verified', upsertedCards: [{
    id: PENDING_FINANCE, type: 'causal_flow', colSpan: 12, order: 1, updatedAt: timestamp, latencyMs: 0, modelBadge: 'Awaiting confirmation',
    data: { type: 'causal_flow', title: 'Confirm financial inputs', subtitle: detail, summaryInsight: detail,
      nodes: [...heard, { id: 'confirm', label: detail, detail: 'The calculation will run once these figures are confirmed.', category: 'outcome', impact: 'neutral', badge: 'Awaiting confirmation' }], edges: [] },
  }], traces: [{ id: randomUUID(), stage: 'local_synthesis', model: 'Input evidence check', detail, durationMs: 0, status: 'ok', timestamp }] };
}
