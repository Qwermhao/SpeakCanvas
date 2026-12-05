import assert from 'node:assert/strict';
import test from 'node:test';
import { orchestrateUtterance } from '../server/geminiOrchestrator';
import { financeTurns, unconfirmedFinancialInputs } from '../server/financialEvidence';
import { PENDING_FINANCE, type CanvasBoardState } from '../shared/schema';

const blank: CanvasBoardState = { id: 'test', sessionTitle: '', sessionSubtitle: '', mode: 'live', engineMode: 'local-python-verified', createdAt: '', cards: [], traces: [], transcript: [] };
const unclear = 'We sell a ticket at 12 dollars. Each each ticket costs, $3 and fixed costs are $100.';
const spoken = 'We sell eighty tickets at twelve dollars each. Each ticket costs three dollars and fixed costs are four hundred dollars.';
const params = [{ key: 'quantity', label: 'Tickets sold', value: 80 }, { key: 'price', label: 'Ticket price', value: 12 }, { key: 'unit_cost', label: 'Unit cost', value: 3 }, { key: 'fixed_costs', label: 'Fixed costs', value: 400 }];
const model = { parameters: params, primaryExpr: 'quantity * (price - unit_cost) - fixed_costs' };

test('cloud mistranscription requests quantity before any model or financial result', async () => {
  const boardState = { ...blank, transcript: [{ id: 'old', text: spoken, timestamp: '', isFinal: true as const, triggeredCardTypes: [] }] };
  const patch = await orchestrateUtterance({ boardState, utterance: unclear });
  assert.deepEqual(patch.upsertedCards.map(c => c.id), [PENDING_FINANCE]);
  assert.match(patch.sessionSubtitle || '', /quantity sold/);
  assert.ok(!patch.traces.some(t => t.pythonVerified));
  assert.ok(!JSON.stringify(patch).includes('four hundred'));
});
test('values must be tied to their own field, including word numbers, corrections and prior turns', () => {
  assert.deepEqual(unconfirmedFinancialInputs(model, [spoken]), []);
  assert.deepEqual(unconfirmedFinancialInputs(model, ['We sell eighty tickets at twelve dollars each.', 'Each ticket costs three dollars and fixed costs are four hundred dollars.']), []);
  const wrongField = { ...model, parameters: [{ key: 'quantity', label: 'Quantity', value: 12 }, ...params.slice(1)] };
  assert.ok(unconfirmedFinancialInputs(wrongField,[spoken]).includes('Quantity'));
  assert.ok(unconfirmedFinancialInputs(model, [spoken, 'Fixed costs are $100.']).includes('Fixed costs'));
  assert.ok(unconfirmedFinancialInputs({ ...model, primaryExpr: '20 * (price - unit_cost) - fixed_costs' }, [spoken]).length);
  assert.deepEqual(financeTurns({boardState: blank, utterance: spoken}), [spoken]);
});
