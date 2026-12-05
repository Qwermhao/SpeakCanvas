import assert from 'node:assert/strict';
import test from 'node:test';
import { GoogleGenAI } from '@google/genai';
import { orchestrateUtterance } from '../server/geminiOrchestrator';
import type { CanvasBoardState } from '../shared/schema';

const boardState: CanvasBoardState = { id: 'planner-test', sessionTitle: '', sessionSubtitle: '', mode: 'live', engineMode: 'local-python-verified', createdAt: '', cards: [], traces: [], transcript: [] };
const utterance = 'First collect the orders, then print the artworks, finally pack the prints.';
const response = { text: JSON.stringify({ causalFlow: { shouldEmit: true, title: 'Art sale workflow', nodes: ['Collect orders','Print artworks','Pack prints'].map((label,i)=>({id:String(i),label,detail:'',category:i===0?'trigger':i===2?'outcome':'mechanism',impact:'neutral'})), edges:[{from:'0',to:'1',polarity:'neutral'},{from:'1',to:'2',polarity:'neutral'}] } }), responseId:'test' };
const transport = Object.getPrototypeOf(new GoogleGenAI({apiKey:'test'}).models);
const primary = process.env.GEMINI_MODEL || 'gemini-4-hydrogen';
const alternate = process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash';

for (const [title, statuses] of [ ['healthy primary', [200]], ['quota recovery', [429,200]], ['both unavailable', [503,429]], ['invalid credentials', [401]] ] as const) {
  test(title,async t=>{
    const calls: string[]=[];
    const reply=async ({model}:{model:string})=>{
      const status=statuses[calls.length]; calls.push(model);
      if(status!==200) throw Object.assign(new Error('simulated provider status'),{status});
      return response;
    };
    for(const method of ['generateContentWithContinuation','generateContentInternal']) t.mock.method(transport,method,reply);
    const result=await orchestrateUtterance({boardState,utterance},'test');
    assert.deepEqual(calls,statuses.length===2?[primary,alternate]:[primary]);
    const card=result.upsertedCards[0]; assert.equal(card.type,'causal_flow');
    if(statuses.at(-1)===200){
      assert.equal(result.engineMode,'gemini');assert.equal(card.modelBadge,calls.at(-1));
      assert.ok(result.traces.some(trace=>trace.status==='ok'&&trace.model===calls.at(-1)));
    } else {
      assert.equal(result.engineMode,'local-python-verified');assert.equal(card.modelBadge,'Transcript extraction');
      assert.ok(result.traces.some(trace=>trace.status==='fallback'&&trace.model==='Local fallback'&&trace.detail.includes(calls.at(-1)!)));
    }
    if(statuses.length===2) assert.ok(result.traces.some(trace=>trace.model===primary&&trace.status==='fallback'&&trace.detail.includes(alternate)));
  });
}
