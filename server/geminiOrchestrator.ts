import { spokenComparison } from './spokenScenarios';
import { randomUUID } from 'node:crypto';
import { configuredSpeechClient } from './geminiClient';
import { GoogleGenAI } from '@google/genai';
import type {
  BentoCard,
  CausalFlowData,
  DecisionVerdictData,
  GroundedBenchmarkData,
  GroundingCitation,
  PythonWaterfallData,
  TelemetryTrace,
  UtteranceProcessRequest,
  UtteranceProcessResponse,
  VoiceSandboxData,
} from '../shared/schema';
import { detectVoiceSliderMutation, runLocalVerifiedSynthesis } from './localSemanticEngine';
import { runParametricFinancialAudit } from './pythonSandbox';
import { awaitingFinancialInputs, financeTurns, missingVolume, unconfirmedFinancialInputs } from './financialEvidence';

function requestStatus(error: unknown) {
  return typeof error === 'object' && error !== null && 'status' in error ? Number(error.status) || 0 : 0;
}

const textModel = process.env.GEMINI_MODEL || 'gemini-4-hydrogen';
const alternateTextModel = process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash';

const BENTO_SYNTHESIS_SCHEMA = {
  type: 'object',
  properties: {
    sessionTitle: { type: 'string' },
    sessionSubtitle: { type: 'string' },
    sliderMutation: {
      type: 'object',
      properties: {
        hasMutation: { type: 'boolean' },
        updates: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              key: { type: 'string' },
              value: { type: 'number' },
            },
            required: ['key', 'value'],
          },
        },
      },
      required: ['hasMutation'],
    },
    causalFlow: {
      type: 'object',
      properties: {
        shouldEmit: { type: 'boolean' },
        title: { type: 'string' },
        subtitle: { type: 'string' },
        summaryInsight: { type: 'string' },
        nodes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string' },
              detail: { type: 'string' },
              category: {
                type: 'string',
                enum: ['trigger', 'mechanism', 'bottleneck', 'outcome'],
              },
              badge: { type: 'string' },
              impact: {
                type: 'string',
                enum: ['negative', 'positive', 'neutral'],
              },
            },
            required: ['id', 'label', 'detail', 'category', 'impact'],
          },
        },
        edges: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              from: { type: 'string' },
              to: { type: 'string' },
              label: { type: 'string' },
              polarity: { type: 'string', enum: ['+', '-', 'neutral'] },
            },
            required: ['from', 'to', 'polarity'],
          },
        },
      },
      required: ['shouldEmit'],
    },
    financialModel: {
      type: 'object',
      properties: {
        shouldEmit: { type: 'boolean' },
        title: { type: 'string' },
        subtitle: { type: 'string' },
        currency: { type: 'string' },
        unitLabel: { type: 'string' },
        breakEvenLabel: { type: 'string' },
        breakEvenExpr: { type: 'string' },
        breakEvenUnit: { type: 'string' },
        trapTitle: { type: 'string' },
        trapDetail: { type: 'string' },
        primaryExpr: { type: 'string' },
        parameters: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              key: { type: 'string' },
              label: { type: 'string' },
              unit: { type: 'string' },
              sourceQuote: { type: 'string', description: 'Exact transcript phrase explicitly tying this input to its numeric value.' },
              prefix: { type: 'string' },
              min: { type: 'number' },
              max: { type: 'number' },
              step: { type: 'number' },
              value: { type: 'number' },
            },
            required: ['key', 'label', 'unit', 'min', 'max', 'step', 'value', 'sourceQuote'],
          },
        },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string' },
              sublabel: { type: 'string' },
              kind: {
                type: 'string',
                enum: ['start', 'delta', 'subtotal', 'total'],
              },
              formulaExpr: { type: 'string' },
            },
            required: ['id', 'label', 'kind', 'formulaExpr'],
          },
        },
      },
      required: ['shouldEmit'],
    },
    groundingRequest: {
      type: 'object',
      properties: {
        shouldSearch: { type: 'boolean' },
        searchQuery: { type: 'string' },
        benchmarkTitle: { type: 'string' },
        benchmarkSubtitle: { type: 'string' },
      },
      required: ['shouldSearch'],
    },
    decisionVerdict: {
      type: 'object',
      properties: {
        shouldEmit: { type: 'boolean' },
        title: { type: 'string' },
        verdict: {
          type: 'string',
          enum: ['GO_WITH_CONDITIONS', 'GO', 'HOLD_AND_FIX', 'PIVOT'],
        },
        verdictLabel: { type: 'string' },
        headline: { type: 'string' },
        rationale: { type: 'string' },
        kpis: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              value: { type: 'string' },
              delta: { type: 'string' },
              tone: { type: 'string', enum: ['positive', 'negative', 'neutral'] },
            },
            required: ['label', 'value', 'tone'],
          },
        },
        actions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              text: { type: 'string' },
              owner: { type: 'string' },
              impact: { type: 'string' },
            },
            required: ['id', 'text', 'owner', 'impact'],
          },
        },
      },
      required: ['shouldEmit'],
    },
  },
  required: [
    'sessionTitle',
    'sessionSubtitle',
    'sliderMutation',
    'causalFlow',
    'financialModel',
    'groundingRequest',
    'decisionVerdict',
  ],
};

const BENCHMARK_TABLE_SCHEMA = {
  type: 'object',
  properties: {
    columns: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          label: { type: 'string' },
          align: { type: 'string', enum: ['left', 'right', 'center'] },
        },
        required: ['key', 'label'],
      },
    },
    rows: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          cellsJson: {
            type: 'string',
            description: 'JSON object mapping column key to display string',
          },
          highlight: { type: 'boolean' },
          badge: { type: 'string' },
          sentiment: { type: 'string', enum: ['best', 'warning', 'neutral'] },
        },
        required: ['id', 'cellsJson'],
      },
    },
    takeaway: { type: 'string' },
  },
  required: ['columns', 'rows', 'takeaway'],
};

async function runSearchGroundedBenchmark(
  ai: GoogleGenAI,
  plannerModel: string,
  query: string,
  title: string,
  subtitle: string,
  utteranceContext: string
): Promise<{ data: GroundedBenchmarkData; durationMs: number; interactionId?: string }> {
  const start = performance.now();

  const searchInteraction = await ai.models.generateContent({
    model: plannerModel,
    contents: `Query: ${query}\nSpoken context: ${utteranceContext}`,
    config: {
      systemInstruction: 'Use Google Search to find relevant comparable prices. Identify geography, units and dates. Report missing evidence explicitly.',
      tools: [{ googleSearch: {} }],
    },
  });
  const citations: GroundingCitation[] = [];
  for (const chunk of searchInteraction.candidates?.[0]?.groundingMetadata?.groundingChunks || []) {
    const url = chunk.web?.uri;
    if (!url || !/^https?:\/\//i.test(url) || citations.some(citation => citation.url === url)) continue;
    const domain = new URL(url).hostname;
    citations.push({ url, domain, title: chunk.web?.title || domain });
  }
  const structuredTable = await ai.models.generateContent({
    model: plannerModel,
    contents: `Structure the following findings into a concise comparison table. Keep missing figures as unknown.\n${searchInteraction.text || ''}`,
    config: { responseMimeType: 'application/json', responseJsonSchema: BENCHMARK_TABLE_SCHEMA },
  });
  const parsed = JSON.parse(structuredTable.text || '{}');
  const rows = Array.isArray(parsed.rows)
    ? parsed.rows.map((r: Record<string, unknown>) => {
        let cells: Record<string, string> = {};
        try {
          cells = JSON.parse(String(r.cellsJson || '{}'));
        } catch {
          cells = {};
        }
        return {
          id: String(r.id || randomUUID()),
          cells,
          highlight: Boolean(r.highlight),
          badge: r.badge ? String(r.badge) : undefined,
          sentiment: (r.sentiment as 'best' | 'warning' | 'neutral') || 'neutral',
        };
      })
    : [];

  return {
    durationMs: Math.round(performance.now() - start),
    interactionId: searchInteraction.responseId,
    data: {
      type: 'grounded_benchmark',
      title: title || 'Live Market Benchmarks',
      subtitle: subtitle || `Grounded via Google Search: ${query}`,
      searchQuery: query,
      columns: Array.isArray(parsed.columns) ? parsed.columns : [],
      rows,
      takeaway: String(parsed.takeaway || ''),
      citations: citations.slice(0, 4),
      groundedBy: citations.length ? 'google_search' : 'illustrative',
    },
  };
}

export async function orchestrateUtterance(
  req: UtteranceProcessRequest,
  apiKey?: string
): Promise<UtteranceProcessResponse> {
  if (req.demo === true) {
    // The Demo button plays fixed example lines. Answer them with the deterministic local engine so the
    // walkthrough is instant and repeatable instead of waiting on model quota and search grounding.
    const started = performance.now();
    const local = await runLocalVerifiedSynthesis(req.boardState, req.utterance);
    local.traces.unshift({ id: randomUUID(), stage: 'local_synthesis', model: 'Demo script',
      detail: 'Built-in demo line answered by the local engine. Speak or open a recording to use Gemini.',
      durationMs: Math.round(performance.now() - started), status: 'ok', timestamp: new Date().toISOString() });
    return local;
  }
  const sandboxCard = req.boardState.cards.find(c => c.data.type === 'voice_sandbox');
  const existingSandbox = sandboxCard?.data as VoiceSandboxData | undefined;
  const comparison = spokenComparison(req.utterance, existingSandbox);
  if (comparison) return comparison;
  const evidence = financeTurns(req);
  if (missingVolume(evidence)) return awaitingFinancialInputs(evidence, ['the quantity sold']);
  const ai = configuredSpeechClient(apiKey);

  // Ultra-fast path (<35ms): if user spoke an unambiguous slider adjustment and didn't ask for new benchmark/causal cards,
  // apply immediately & verify with Python 3.14!
  const directSlider = detectVoiceSliderMutation(req.utterance, existingSandbox);
  const asksNewResearch = /compare|rent|pasir|benchmark|search|why|architecture|pricing|billing/i.test(req.utterance);
  if (directSlider && existingSandbox && !asksNewResearch) {
    return runLocalVerifiedSynthesis(req.boardState, req.utterance);
  }
  const scopedBoard = { ...req.boardState, transcript: req.boardState.transcript.filter(t => evidence.slice(0, -1).includes(t.text)) };
  if (!ai) return runLocalVerifiedSynthesis(scopedBoard, req.utterance);

  const t0 = performance.now();
  const now = new Date().toISOString();
  const traces: TelemetryTrace[] = [];
  let plannerModel = textModel;

  try {


    const existingSummary = req.boardState.cards.map((c) => {
      if (c.type === 'voice_sandbox') {
        const sb = c.data as VoiceSandboxData;
        return {
          type: c.type,
          params: sb.parameters.map((p) => ({ key: p.key, value: p.value, min: p.min, max: p.max })),
        };
      }
      if (c.data.type === 'causal_flow') return { type: c.type, title: c.data.title, nodes: c.data.nodes, edges: c.data.edges };
      return { type: c.type, title: (c.data as { title?: string }).title };
    });

    const parts: import('@google/genai').Part[] = [{
      text: `Spoken turn: ${req.utterance}\nBoard: ${JSON.stringify(existingSummary)}\nRecent turns: ${JSON.stringify(req.boardState.transcript.slice(-4).map(turn => turn.text))}`,
    }];
    if (req.screenFrameDataUrl?.startsWith('data:image/jpeg;base64,')) {
      parts.push({ inlineData: { mimeType: 'image/jpeg', data: req.screenFrameDataUrl.split(',')[1] } });
    }
    if (req.audioBase64 && req.audioMimeType) {
      parts.push({ inlineData: { mimeType: req.audioMimeType, data: req.audioBase64 } });
    }
    const systemPrompt = `You are SpeakCanvas (DrawLah!), a real-time voice-to-Bento visual thinking & financial verification engine using spoken input.
Rules:
1. ALWAYS respond in crisp, minimal, executive English. Keep all labels, titles, and bullets short and scannable.
2. NEVER output raw SVG or x,y coordinates. Drive the 5 structured Bento card schemas cleanly.
3. If the user explains a problem, workflow, architecture, or why something loses/makes money, emit causalFlow with the actual spoken steps and edges. Keep all existing steps when appending a step.
4. If the user mentions numbers, unit economics, pricing, taxes (like 9% Singapore GST), rent, costs, or ROI:
   - Include a baseline value only if the presenter explicitly stated the number and its role in the current model; quote the relevant words in sourceQuote. Never supply sample quantities or charge rates. Keep every business amount in a named input, not a formula constant.
   - Emit financialModel with clean snake_case parameter keys (e.g. cups, price, cogs, daily_rent, gst_rate, shift_fixed).
   - Write exact arithmetic formulas in steps[].formulaExpr using ONLY parameter keys, +, -, *, /, parentheses, ceil(), floor(), round(), min(), max().
   - Keep waterfall steps concise (5 to 6 bars max) ending with kind="total".
   - Catch hidden mental-math traps (e.g. inclusive 9% GST, fixed shift costs, break-even volume).
5. If the user asks to compare market benchmarks, rentals, or cloud pricing, set groundingRequest.shouldSearch = true with a sharp Google Search query.
6. If the user asks to tweak an existing parameter (e.g. "raise price by $1", "set volume to 120 cups"), set sliderMutation.hasMutation = true.
7. Emit decisionVerdict when a scenario flips profitable or wraps up.`;

    const hydrogenStart = performance.now();
    const generatePlan = (model: string) => ai.models.generateContent({
      model,
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction: `${systemPrompt}\nReturn one JSON object matching this contract. Omit irrelevant sections or set their shouldEmit or shouldSearch flags to false.\n${JSON.stringify(BENTO_SYNTHESIS_SCHEMA)}`,
        responseMimeType: 'application/json',
        httpOptions: { timeout: 22000, retryOptions: { attempts: 1 } },
      },
    });
    let interaction;
    try {
      interaction = await generatePlan(plannerModel);
    } catch (error) {
      if (![429, 503].includes(requestStatus(error))) throw error;
      if (alternateTextModel === plannerModel) throw error;
      traces.push({ id: randomUUID(), timestamp: now, stage: 'hydrogen_bento', model: plannerModel,
        detail: `HTTP ${requestStatus(error)}. Retried planning with ${alternateTextModel}.`,
        durationMs: Math.round(performance.now() - hydrogenStart), status: 'fallback' });
      plannerModel = alternateTextModel;
      interaction = await generatePlan(plannerModel);
    }
    const hydrogenMs = Math.round(performance.now() - hydrogenStart);

    const plan = JSON.parse(interaction.text || '{}');
    if (plan.financialModel?.shouldEmit) {
      const missing = unconfirmedFinancialInputs(plan.financialModel, evidence);
      if (missing.length) return awaitingFinancialInputs(evidence, missing);
    }
    traces.push({
      id: randomUUID(),
      stage: 'hydrogen_bento',
      model: plannerModel,
      detail: `Structured Bento synthesis (${interaction.responseId?.slice(0, 10) || 'live'})`,
      durationMs: hydrogenMs,
      status: 'ok',
      timestamp: now,
      interactionId: interaction.responseId,
    });

    const upsertedCards: BentoCard[] = [];
    let sliderUpdates: UtteranceProcessResponse['sliderUpdates'];

    // 1. Causal Flow Card
    if (plan.causalFlow?.shouldEmit && Array.isArray(plan.causalFlow.nodes) && plan.causalFlow.nodes.length >= 2) {
      const causalData: CausalFlowData = {
        type: 'causal_flow',
        title: plan.causalFlow.title || 'Causal Flow',
        subtitle: plan.causalFlow.subtitle || '',
        summaryInsight: plan.causalFlow.summaryInsight || '',
        nodes: plan.causalFlow.nodes,
        edges: Array.isArray(plan.causalFlow.edges) ? plan.causalFlow.edges : [],
      };
      upsertedCards.push({
        id: 'card-causal-flow',
        type: 'causal_flow',
        colSpan: 12,
        order: 1,
        updatedAt: now,
        latencyMs: hydrogenMs,
        modelBadge: plannerModel,
        data: causalData,
      });
    }

    // 2. Python-Verified Financial Waterfall + Voice Sandbox
    if (
      plan.financialModel?.shouldEmit &&
      Array.isArray(plan.financialModel.parameters) &&
      Array.isArray(plan.financialModel.steps) &&
      plan.financialModel.steps.length >= 2
    ) {
      const paramObj: Record<string, number> = {};
      for (const p of plan.financialModel.parameters) {
        paramObj[p.key] = Number(p.value);
      }

      const audit = await runParametricFinancialAudit({
        modelName: plan.financialModel.title || 'Financial Model',
        currency: plan.financialModel.currency || 'S$',
        parameters: paramObj,
        steps: plan.financialModel.steps,
        breakEvenExpr: plan.financialModel.breakEvenExpr || '0',
        breakEvenUnit: plan.financialModel.breakEvenUnit || 'units',
      });

      const currency = plan.financialModel.currency || 'S$';
      const waterfallData: PythonWaterfallData = {
        type: 'python_waterfall',
        title: plan.financialModel.title || 'Daily Profit & Loss Waterfall',
        subtitle: plan.financialModel.subtitle || '',
        currency,
        unitLabel: plan.financialModel.unitLabel || '',
        steps: audit.steps,
        netResult: audit.netResult,
        breakEvenLabel: plan.financialModel.breakEvenLabel || 'Break-Even',
        breakEvenValue: audit.breakEvenValue,
        breakEvenUnit: plan.financialModel.breakEvenUnit || '',
        breakEvenExpr: plan.financialModel.breakEvenExpr || '0',
        trapAlert: {
          title:
            plan.financialModel.trapTitle ||
            (audit.netResult < 0
              ? `Python audit alert: net loss of -${currency}${Math.abs(audit.netResult).toFixed(2)}`
              : `Python verified: net profit of +${currency}${audit.netResult.toFixed(2)}`),
          detail:
            plan.financialModel.trapDetail ||
            `Break-even threshold: ${audit.breakEvenValue} ${plan.financialModel.breakEvenUnit || ''}`,
          severity: audit.netResult < 0 ? 'critical' : 'resolved',
        },
        pythonVerification: audit.proof,
      };

      const deltaExprs = plan.financialModel.steps
        .filter((s: { kind: string }) => s.kind === 'start' || s.kind === 'delta')
        .map((s: { formulaExpr: string }) => `(${s.formulaExpr})`)
        .join(' + ');

      const sandboxData: VoiceSandboxData = {
        type: 'voice_sandbox',
        title: 'Interactive P&L Sandbox',
        subtitle: 'Speak a tweak or drag any slider to test scenarios',
        currency,
        parameters: plan.financialModel.parameters.map((p: Record<string, unknown>) => ({
          key: String(p.key),
          label: String(p.label),
          unit: String(p.unit || ''),
          prefix: p.prefix ? String(p.prefix) : undefined,
          min: Number(p.min),
          max: Number(p.max),
          step: Number(p.step || 1),
          value: Number(p.value),
          baselineValue: Number(p.value),
        })),
        primaryMetric: {
          label: 'Net P&L',
          expr: plan.financialModel.primaryExpr || deltaExprs || '0',
          prefix: currency,
          positiveThreshold: 0,
        },
        secondaryMetrics: [
          {
            label: plan.financialModel.breakEvenLabel || 'Break-Even',
            expr: plan.financialModel.breakEvenExpr || '0',
            unit: ` ${plan.financialModel.breakEvenUnit || ''}`,
          },
        ],
        presets: [],
      };

      upsertedCards.push(
        {
          id: 'card-python-waterfall',
          type: 'python_waterfall',
          colSpan: 7,
          order: 2,
          updatedAt: now,
          latencyMs: audit.proof.durationMs,
          modelBadge: `${plannerModel} + ${audit.proof.runtime}`,
          data: waterfallData,
        },
        {
          id: 'card-voice-sandbox',
          type: 'voice_sandbox',
          colSpan: 5,
          order: 3,
          updatedAt: now,
          latencyMs: hydrogenMs,
          modelBadge: 'Voice Reactive Sandbox',
          data: sandboxData,
        }
      );

      traces.push({
        id: randomUUID(),
        stage: 'python_sandbox',
        model: audit.proof.runtime,
        detail: `${audit.proof.runtime} verified: ${currency}${audit.netResult.toFixed(2)} · #${audit.proof.sha256}`,
        durationMs: audit.proof.durationMs,
        status: 'ok',
        timestamp: now,
        pythonVerified: true,
      });
    } else if (
      plan.sliderMutation?.hasMutation &&
      Array.isArray(plan.sliderMutation.updates) &&
      existingSandbox
    ) {
      const mutMap: Record<string, number> = {};
      for (const item of plan.sliderMutation.updates) {
        mutMap[item.key] = Number(item.value);
      }
      sliderUpdates = {
        command: req.utterance,
        values: mutMap,
      };
      const updatedParams = existingSandbox.parameters.map((p) =>
        mutMap[p.key] !== undefined ? { ...p, value: mutMap[p.key] } : p
      );
      upsertedCards.push({
        id: 'card-voice-sandbox',
        type: 'voice_sandbox',
        colSpan: 5,
        order: 3,
        updatedAt: now,
        latencyMs: hydrogenMs,
        modelBadge: `${plannerModel} · Voice update`,
        data: {
          ...existingSandbox,
          parameters: updatedParams,
          lastVoiceAction: {
            command: req.utterance,
            updatedKeys: Object.keys(mutMap),
            timestamp: now,
          },
        },
      });

      const existingWfCard = req.boardState.cards.find((c) => c.type === 'python_waterfall');
      if (existingWfCard) {
        const wf = existingWfCard.data as PythonWaterfallData;
        const paramMap = Object.fromEntries(updatedParams.map((p) => [p.key, p.value]));
        const audit = await runParametricFinancialAudit({
          modelName: wf.title,
          currency: wf.currency,
          parameters: paramMap,
          steps: wf.steps.map((s) => ({
            id: s.id,
            label: s.label,
            sublabel: s.sublabel,
            kind: s.kind,
            formulaExpr: s.formulaExpr || String(s.value),
          })),
          breakEvenExpr: wf.breakEvenExpr || String(wf.breakEvenValue),
          breakEvenUnit: wf.breakEvenUnit,
        });
        upsertedCards.push({
          ...existingWfCard,
          updatedAt: now,
          latencyMs: audit.proof.durationMs,
          data: {
            ...wf,
            steps: audit.steps,
            netResult: audit.netResult,
            breakEvenValue: audit.breakEvenValue,
            pythonVerification: audit.proof,
          },
        });
      }
    }

    // 3. Real Google Search Grounding Benchmark Table
    if (plan.groundingRequest?.shouldSearch && plan.groundingRequest.searchQuery) {
      const grounded = await runSearchGroundedBenchmark(
        ai, plannerModel,
        plan.groundingRequest.searchQuery,
        plan.groundingRequest.benchmarkTitle || 'Live Market Benchmarks',
        plan.groundingRequest.benchmarkSubtitle || '',
        req.utterance
      );
      upsertedCards.push({
        id: 'card-grounded-benchmark',
        type: 'grounded_benchmark',
        colSpan: 7,
        order: 4,
        updatedAt: now,
        latencyMs: grounded.durationMs,
        modelBadge: grounded.data.citations.length ? 'Google Search' : 'Unverified comparison',
        data: grounded.data,
      });
      traces.push({
        id: randomUUID(),
        stage: 'search_grounding',
        model: `${plannerModel} · Google Search`,
        detail: `Search query "${plan.groundingRequest.searchQuery}" (${grounded.data.citations.length} sources)`,
        durationMs: grounded.durationMs,
        status: 'ok',
        timestamp: now,
        interactionId: grounded.interactionId,
        groundedCount: grounded.data.citations.length,
      });
    }

    // 4. Decision Verdict Card
    if (plan.decisionVerdict?.shouldEmit && plan.decisionVerdict.headline) {
      const verdictData: DecisionVerdictData = {
        type: 'decision_verdict',
        title: plan.decisionVerdict.title || 'Action Verdict',
        verdict: plan.decisionVerdict.verdict || 'GO_WITH_CONDITIONS',
        verdictLabel: plan.decisionVerdict.verdictLabel || 'GO WITH CONDITIONS',
        headline: plan.decisionVerdict.headline,
        rationale: plan.decisionVerdict.rationale || '',
        kpis: Array.isArray(plan.decisionVerdict.kpis) ? plan.decisionVerdict.kpis : [],
        actions: Array.isArray(plan.decisionVerdict.actions) ? plan.decisionVerdict.actions : [],
      };
      upsertedCards.push({
        id: 'card-decision-verdict',
        type: 'decision_verdict',
        colSpan: 5,
        order: 5,
        updatedAt: now,
        latencyMs: hydrogenMs,
        modelBadge: `${plannerModel} · Verdict`,
        data: verdictData,
      });
    }

    if (upsertedCards.length === 0) {
      const local = await runLocalVerifiedSynthesis(scopedBoard, req.utterance);
      local.traces.unshift(...traces, { id: randomUUID(), stage: 'local_synthesis', model: 'Local fallback',
        detail: 'The model returned no usable cards. Applied local synthesis.',
        durationMs: Math.round(performance.now() - t0), status: 'fallback', timestamp: now });
      return local;
    }

    return {
      sessionTitle: plan.sessionTitle || req.boardState.sessionTitle,
      sessionSubtitle: plan.sessionSubtitle || req.boardState.sessionSubtitle,
      engineMode: 'gemini',
      interactionId: interaction.responseId,
      upsertedCards,
      sliderUpdates,
      traces,
    };
  } catch (err) {
    const fallbackRes = await runLocalVerifiedSynthesis(scopedBoard, req.utterance);
    fallbackRes.traces.unshift(...traces, {
      id: randomUUID(),
      stage: 'hydrogen_bento',
      model: 'Local fallback',
      detail: requestStatus(err) ? `${plannerModel} returned HTTP ${requestStatus(err)}. Used local synthesis.` : `${plannerModel} output could not be applied. Used local synthesis.`,
      durationMs: Math.round(performance.now() - t0),
      status: 'fallback',
      timestamp: now,
    });
    return fallbackRes;
  }
}
