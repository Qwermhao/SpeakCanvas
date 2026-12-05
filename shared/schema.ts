export const PENDING_FINANCE = 'card-financial-inputs-pending';

export type BentoCardType =
  | 'causal_flow'
  | 'python_waterfall'
  | 'voice_sandbox'
  | 'grounded_benchmark'
  | 'decision_verdict';

export interface CausalNode {
  id: string;
  label: string;
  detail: string;
  category: 'trigger' | 'mechanism' | 'bottleneck' | 'outcome';
  badge?: string;
  impact: 'negative' | 'positive' | 'neutral';
}

export interface CausalEdge {
  from: string;
  to: string;
  label?: string;
  polarity: '+' | '-' | 'neutral';
}

export interface CausalFlowData {
  type: 'causal_flow';
  title: string;
  subtitle: string;
  summaryInsight: string;
  nodes: CausalNode[];
  edges: CausalEdge[];
}

export interface WaterfallStep {
  id: string;
  label: string;
  sublabel?: string;
  kind: 'start' | 'delta' | 'subtotal' | 'total';
  value: number;
  formulaExpr?: string;
}

export interface PythonVerificationProof {
  parameters?: Record<string, number>;
  verified: boolean;
  runtime: string;
  durationMs: number;
  sha256: string;
  code: string;
  stdout: string;
  executedAt: string;
}

export interface PythonWaterfallData {
  type: 'python_waterfall';
  title: string;
  subtitle: string;
  currency: string;
  unitLabel: string;
  steps: WaterfallStep[];
  netResult: number;
  breakEvenLabel: string;
  breakEvenValue: number;
  breakEvenUnit: string;
  breakEvenExpr?: string;
  trapAlert: {
    title: string;
    detail: string;
    severity: 'critical' | 'warning' | 'resolved';
  };
  pythonVerification: PythonVerificationProof;
}

export interface SandboxParameter {
  key: string;
  label: string;
  unit: string;
  prefix?: string;
  min: number;
  max: number;
  step: number;
  value: number;
  baselineValue: number;
  description?: string;
}

export interface SandboxPreset {
  id: string;
  label: string;
  values: Record<string, number>;
  voiceHint?: string;
}

export interface VoiceSandboxData {
  type: 'voice_sandbox';
  title: string;
  subtitle: string;
  currency: string;
  parameters: SandboxParameter[];
  primaryMetric: {
    label: string;
    expr: string;
    unit?: string;
    prefix?: string;
    positiveThreshold: number;
  };
  secondaryMetrics: Array<{
    label: string;
    expr: string;
    unit?: string;
    prefix?: string;
  }>;
  presets: SandboxPreset[];
  lastVoiceAction?: {
    command: string;
    updatedKeys: string[];
    timestamp: string;
  };
}

export interface GroundingCitation {
  title: string;
  url: string;
  domain: string;
  snippet?: string;
}

export interface GroundedBenchmarkData {
  type: 'grounded_benchmark';
  title: string;
  subtitle: string;
  searchQuery: string;
  columns: Array<{
    key: string;
    label: string;
    align?: 'left' | 'right' | 'center';
  }>;
  rows: Array<{
    id: string;
    cells: Record<string, string>;
    parameterValues?: Record<string, number>;
    highlight?: boolean;
    badge?: string;
    sentiment?: 'best' | 'warning' | 'neutral';
  }>;
  takeaway: string;
  citations: GroundingCitation[];
  groundedBy: 'google_search' | 'live_grounding' | 'illustrative';
}

export interface DecisionVerdictData {
  type: 'decision_verdict';
  title: string;
  verdict: 'GO_WITH_CONDITIONS' | 'GO' | 'HOLD_AND_FIX' | 'PIVOT';
  verdictLabel: string;
  headline: string;
  rationale: string;
  kpis: Array<{
    label: string;
    value: string;
    delta?: string;
    tone: 'positive' | 'negative' | 'neutral';
  }>;
  actions: Array<{
    id: string;
    text: string;
    owner: string;
    impact: string;
  }>;
}

export type BentoCardPayload =
  | CausalFlowData
  | PythonWaterfallData
  | VoiceSandboxData
  | GroundedBenchmarkData
  | DecisionVerdictData;

export interface BentoCard {
  id: string;
  type: BentoCardType;
  colSpan: 5 | 6 | 7 | 12;
  order: number;
  updatedAt: string;
  latencyMs: number;
  modelBadge: string;
  data: BentoCardPayload;
}

export interface TranscriptSegment {
  id: string;
  text: string;
  timestamp: string;
  isFinal: boolean;
  triggeredCardTypes?: BentoCardType[];
}

export interface TelemetryTrace {
  id: string;
  stage: 'local_synthesis' | 'audio_live' | 'hydrogen_bento' | 'python_sandbox' | 'search_grounding' | 'slider_mutation';
  model: string;
  detail: string;
  durationMs: number;
  status: 'ok' | 'running' | 'fallback';
  timestamp: string;
  interactionId?: string;
  pythonVerified?: boolean;
  groundedCount?: number;
}

export interface CanvasBoardState {
  id: string;
  slug?: string;
  sessionTitle: string;
  sessionSubtitle: string;
  mode: 'live' | 'frozen';
  engineMode: 'gemini' | 'gemini-4-live' | 'local-python-verified';
  createdAt: string;
  frozenAt?: string;
  durationSeconds?: number;
  scenarioName?: string;
  cards: BentoCard[];
  transcript: TranscriptSegment[];
  traces: TelemetryTrace[];
}

export interface UtteranceProcessRequest {
  boardState: CanvasBoardState;
  utterance: string;
  screenFrameDataUrl?: string;
  audioBase64?: string;
  audioMimeType?: string;
  previousInteractionId?: string;
  /** True when the line comes from the built-in Demo script rather than the presenter. */
  demo?: boolean;
}

export interface UtteranceProcessResponse {
  sessionTitle?: string;
  sessionSubtitle?: string;
  engineMode: 'gemini' | 'gemini-4-live' | 'local-python-verified';
  interactionId?: string;
  upsertedCards: BentoCard[];
  sliderUpdates?: {
    command: string;
    values: Record<string, number>;
  };
  traces: TelemetryTrace[];
}
