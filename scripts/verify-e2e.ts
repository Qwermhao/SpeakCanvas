import assert from 'node:assert/strict';
import type {
  BentoCard,
  CanvasBoardState,
  PythonWaterfallData,
  VoiceSandboxData,
} from '../shared/schema';
import { runParametricFinancialAudit } from '../server/pythonSandbox';
import { orchestrateUtterance } from '../server/geminiOrchestrator';
import { getBoardSnapshot, saveBoardSnapshot } from '../server/store';
import { evaluateFormula } from '../shared/mathEngine';
import { computeCausalLayout } from '../shared/dagLayout';

function applyPatch(board: CanvasBoardState, upserted: BentoCard[]): CanvasBoardState {
  const map = new Map(board.cards.map((c) => [c.type, c]));
  for (const c of upserted) {
    map.set(c.type, c);
  }
  return {
    ...board,
    cards: Array.from(map.values()).sort((a, b) => a.order - b.order),
  };
}

async function main() {
  console.log('[1/5] Verifying arithmetic grammar, Python proof and browser parity...');
  const model = {
    modelName: 'Ticket estimate', currency: '$', parameters: { tickets: 21, price: 6 },
    steps: [{ id: 'sales', label: 'Ticket sales', kind: 'start' as const, formulaExpr: 'tickets * price' }],
    breakEvenExpr: 'ceil(125 / price)', breakEvenUnit: 'tickets',
  };
  const verified = await runParametricFinancialAudit(model);
  assert.equal(verified.netResult, 126);
  assert.equal(verified.breakEvenValue, 21);
  assert.match(verified.proof.runtime, /^Python 3\./);
  assert.deepEqual(verified.proof.parameters, model.parameters);
  for (const invalid of ['tickets +', 'unknown + 1', 'foo(tickets)', '1 / 0']) {
    await assert.rejects(runParametricFinancialAudit({ ...model, breakEvenExpr: invalid }));
    assert.equal(evaluateFormula(invalid, model.parameters, -7), -7);
  }
  const fractional = { ...model, steps: [{ ...model.steps[0], formulaExpr: 'round(-1.25, 1)' }] };
  const withRounding = await runParametricFinancialAudit(fractional);
  assert.equal(withRounding.netResult, -1.3);
  assert.equal(evaluateFormula(fractional.steps[0].formulaExpr, {}), withRounding.netResult);

  let board: CanvasBoardState = {
    id: 'test-board-en',
    sessionTitle: 'SpeakCanvas',
    sessionSubtitle: '',
    mode: 'live',
    engineMode: 'local-python-verified',
    createdAt: new Date().toISOString(),
    cards: [],
    transcript: [],
    traces: [],
  };

  console.log('🧪 [2/5] Verifying English Line 1 -> 4-Node Causal Flow...');
  const res1 = await orchestrateUtterance({
    boardState: board,
    utterance: 'Let’s unpack why our Singapore pop-up coffee stall loses money on rainy days.',
  });
  board = applyPatch(board, res1.upsertedCards);
  const causal = board.cards.find((c) => c.type === 'causal_flow');
  assert.ok(causal && causal.data.type === 'causal_flow', 'Must emit causal_flow');
  const layout = computeCausalLayout(causal.data.nodes, causal.data.edges);
  assert.equal(layout.nodes.length, 4, 'Must have 4 clean nodes');
  console.log(`  ✅ Causal Flow ready: ${layout.nodes.length} nodes, ${layout.edges.length} splines (${layout.width}x${layout.height}px)`);

  console.log('🧪 [3/5] Verifying English Line 2 -> Python Waterfall & 9% GST Catch...');
  const res2 = await orchestrateUtterance({
    boardState: board,
    utterance: 'Daily rent is $180, we sell 95 cups at $6.50, ingredients cost $2.10, plus 9% GST.',
  });
  board = applyPatch(board, res2.upsertedCards);
  const wfCard = board.cards.find((c) => c.type === 'python_waterfall');
  assert.ok(wfCard && wfCard.data.type === 'python_waterfall', 'Must emit python_waterfall');
  const wf = wfCard.data as PythonWaterfallData;
  assert.equal(wf.pythonVerification.verified, true, 'Python audit must succeed');
  const preRent = wf.steps.find((s) => s.id === 'pre_rent_cash')?.value;
  assert.equal(preRent, 136.1, 'Cash before rent must be $136.10');
  assert.equal(wf.netResult, -43.9, 'Daily net loss must be -$43.90');
  assert.equal(wf.breakEvenValue, 108, 'Break-even must be 108 cups');
  console.log(
    `  ✅ Python Verified (${wf.pythonVerification.runtime}, ${wf.pythonVerification.durationMs}ms, #${wf.pythonVerification.sha256}): Pre-Rent $${preRent}, Net $${wf.netResult}, Break-Even ${wf.breakEvenValue} cups`
  );

  console.log('🧪 [4/5] Verifying English Line 3 & 4 -> Pasir Panjang Benchmarks + 120-Cup Slider Flip...');
  const res3 = await orchestrateUtterance({
    boardState: board,
    utterance: 'What if we raise oat latte by $1 and compare real pop-up rentals around Pasir Panjang?',
  });
  board = applyPatch(board, res3.upsertedCards);
  assert.ok(board.cards.some((c) => c.type === 'grounded_benchmark'), 'Must emit grounded_benchmark');

  const res4 = await orchestrateUtterance({
    boardState: board,
    utterance: 'Now push daily volume to 120 cups and show the final verdict.',
  });
  board = applyPatch(board, res4.upsertedCards);
  const sb = board.cards.find((c) => c.type === 'voice_sandbox')?.data as VoiceSandboxData;
  const wfAfter = board.cards.find((c) => c.type === 'python_waterfall')?.data as PythonWaterfallData;
  const paramMap = Object.fromEntries(sb.parameters.map((p) => [p.key, p.value]));
  assert.equal(paramMap.cups, 120, 'Voice must glide volume slider to 120 cups');
  assert.ok(wfAfter.netResult > 0, 'Net P&L must flip positive');
  const frontendEval = evaluateFormula(sb.primaryMetric.expr, paramMap, 0);
  assert.ok(Math.abs(frontendEval - wfAfter.netResult) < 0.05, 'Frontend math parity with Python');
  assert.equal(board.cards.length, 5, 'All 5 Bento components active');
  console.log(`  ✅ Flipped profitable: +$${wfAfter.netResult} (frontend parity +$${frontendEval}), 5/5 Bento modules active`);

  console.log('🧪 [5/5] Verifying Zero-Slide Finals Pitch (3 lines) & SQLite One-Pager Freeze...');
  let finalsBoard: CanvasBoardState = { ...board, cards: [] };
  const f1 = await orchestrateUtterance({
    boardState: finalsBoard,
    utterance: 'I built zero slides for tonight’s finals. Watch SpeakCanvas draw my live architecture as I speak.',
  });
  finalsBoard = applyPatch(finalsBoard, f1.upsertedCards);
  assert.equal(finalsBoard.cards.length, 1, 'Line 1 should cleanly show 1 architecture card first');

  const f2 = await orchestrateUtterance({
    boardState: finalsBoard,
    utterance: 'Audit the real Cloud Run pricing and Python ROI for 335 live audience members over a 3 minute pitch.',
  });
  finalsBoard = applyPatch(finalsBoard, f2.upsertedCards);
  assert.equal(finalsBoard.cards.length, 3, 'Line 2 should add waterfall + sandbox (3 cards total)');

  const f3 = await orchestrateUtterance({
    boardState: finalsBoard,
    utterance: 'Compare Cloud Run against dedicated VMs, scale to 2000 viewers, and give the executive verdict.',
  });
  finalsBoard = applyPatch(finalsBoard, f3.upsertedCards);
  assert.equal(finalsBoard.cards.length, 5, 'Line 3 should complete all 5 Bento cards');

  const frozen = saveBoardSnapshot(board);
  const loaded = getBoardSnapshot(frozen.slug!);
  assert.equal(loaded?.cards.length, 5, 'Frozen one-pager reload must preserve all 5 modules');
  console.log(`  ✅ Finals 3-step progression (1 → 3 → 5 cards) & SQLite freeze (/b/${frozen.slug}) verified!`);

  console.log('\n🎉 ALL PURE-ENGLISH SPEAKCANVAS VERIFICATIONS PASSED!');
}

main().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
