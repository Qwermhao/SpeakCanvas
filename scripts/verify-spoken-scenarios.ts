import assert from 'node:assert/strict';
import test from 'node:test';
import { runLocalVerifiedSynthesis } from '../server/localSemanticEngine';
import type { CanvasBoardState } from '../shared/schema';

function blank(): CanvasBoardState {
  return { id: 'test', sessionTitle: '', sessionSubtitle: '', mode: 'live', engineMode: 'local-python-verified',
    createdAt: '', cards: [], transcript: [], traces: [] };
}

async function speak(board: CanvasBoardState, text: string) {
  const result = await runLocalVerifiedSynthesis(board, text);
  const cards = new Map(board.cards.map(card => [card.type, card]));
  for (const card of result.upsertedCards) cards.set(card.type, card);
  board.cards = [...cards.values()];
  board.transcript.push({ id: String(board.transcript.length), text, isFinal: true, timestamp: '' });
  return result;
}

test('new spoken processes, incremental steps and replacement retain their spoken content', async () => {
  const board = blank();
  await speak(board, 'Our bicycle workflow. First collect the repair requests, then book a volunteer, finally return the bikes.');
  await speak(board, 'Before returning the bikes, check the brakes.');
  await speak(board, 'Add a final step: send the rider a receipt.');
  await speak(board, 'Replace book a volunteer with schedule a mechanic.');
  const card = board.cards[0];
  assert.equal(card.modelBadge, 'Transcript extraction');
  assert.ok(card.data.type === 'causal_flow');
  assert.equal(card.data.title, 'Our bicycle workflow');
  assert.deepEqual(card.data.nodes.map(n => n.label), [
    'Collect the repair requests', 'Schedule a mechanic', 'Check the brakes', 'Return the bikes', 'Send the rider a receipt',
  ]);
});

test('spoken unit economics across turns runs Python for both baseline and voice change', async () => {
  const board = blank();
  await speak(board, 'We sell eighty tickets at twelve dollars each.');
  await speak(board, 'Each ticket costs three dollars and fixed costs are four hundred dollars.');
  const first = board.cards.find(c => c.type === 'python_waterfall')?.data;
  assert.ok(first?.type === 'python_waterfall');
  assert.equal(first.netResult, 320);
  assert.equal(first.breakEvenValue, 45);
  assert.ok(first.pythonVerification.verified);
  const response = await speak(board, 'Raise ticket sales to one hundred and give me a verdict.');
  const next = response.upsertedCards.find(c => c.type === 'python_waterfall')?.data;
  assert.ok(next?.type === 'python_waterfall');
  assert.equal(next.netResult, 500);
  assert.ok(response.upsertedCards.some(c => c.type === 'decision_verdict'));
  assert.equal(response.sliderUpdates?.values.quantity, 100);
});

test('financial statements without all four inputs do not invent costs', async () => {
  const board = blank();
  const response = await speak(board, 'We sell 75 prints at 8 dollars each.');
  assert.ok(!response.upsertedCards.some(c => c.type === 'python_waterfall'));
  const followup = await speak(board, 'Each print costs 2 dollars and our overhead is 100 dollars.');
  const audit = followup.upsertedCards.find(c => c.type === 'python_waterfall')?.data;
  assert.ok(audit?.type === 'python_waterfall');
  assert.equal(audit.netResult, 350);
});
