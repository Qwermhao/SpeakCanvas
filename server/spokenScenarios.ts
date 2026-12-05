import { randomUUID } from 'node:crypto';
import type { UtteranceProcessResponse, VoiceSandboxData } from '../shared/schema';
import { normalizeNumbers } from './localSemanticEngine';

function quotedOption(clause: string) {
  const parts = /^\s*(?:the\s+)?(.{1,60}?)\s+(?:at|for|costs?)\s+(.+?)\s*[?.!]?$/i.exec(clause.trim());
  if (!parts) return;
  const amount = /^(?:s\$|\$|sgd\s*|usd\s*)?(\d+(?:\.\d{1,2})?)(?:\s+dollars?)?(?:\s+(?:(?:in|of|for)\s+)?(fixed costs?|rent|booth fees?))?\s*$/i.exec(normalizeNumbers(parts[2]).replace(/[.,!?]+$/, ''));
  if (!amount) return;
  return { name: parts[1].trim(), amount: Number(amount[1]), basis: amount[2] || '' };
}

export function spokenComparison(utterance: string, sandbox?: VoiceSandboxData): UtteranceProcessResponse | undefined {
  if (!sandbox) return;
  const match = /\bcompare\s+(.+?)\s+(?:with|against|versus|vs\.?)\s+(.+?)\s*$/i.exec(utterance);
  if (!match) return;
  const left = quotedOption(match[1]);
  const right = quotedOption(match[2]);
  if (!left || !right || left.name.toLowerCase() === right.name.toLowerCase()) return;
  const bases = [left.basis, right.basis].filter(Boolean).map(s => /^fixed/.test(s) ? 'fixed_costs' : 'daily_rent');
  if (!bases.length || bases.some(key => key !== bases[0])) return;
  const parameter = sandbox.parameters.find(p => p.key === bases[0]);
  if (!parameter || [left, right].some(o => o.amount < parameter.min || o.amount > parameter.max)) return;
  const timestamp = new Date().toISOString();
  return {
    engineMode: 'local-python-verified',
    upsertedCards: [{
      id: 'card-grounded-benchmark', type: 'grounded_benchmark', order: 4, colSpan: 7,
      updatedAt: timestamp, latencyMs: 0, modelBadge: 'Spoken assumptions',
      data: {
        type: 'grounded_benchmark', title: 'Compare your options', subtitle: 'Amounts supplied in this conversation.',
        searchQuery: '', groundedBy: 'illustrative', citations: [],
        columns: [{ key: 'option', label: 'Option' }, { key: 'amount', label: parameter.label, align: 'right' }],
        rows: [left, right].map((o, i) => ({
          id: 'option-' + i, cells: { option: o.name, amount: (parameter.prefix || '') + o.amount },
          parameterValues: { [parameter.key]: o.amount },
        })),
        takeaway: 'Choose an option to see its effect on the current calculation.',
      },
    }],
    traces: [{ id: randomUUID(), stage: 'local_synthesis', model: 'Spoken scenario comparison',
      detail: 'Matched two named options to their stated costs.', durationMs: 0, status: 'ok', timestamp }],
  };
}
