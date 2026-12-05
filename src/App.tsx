import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  KeyRound,
  RotateCcw,
  Share2,
  Check,
  Printer,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import type {
  BentoCard,
  CanvasBoardState,
  CausalFlowData,
  DecisionVerdictData,
  GroundedBenchmarkData,
  PythonWaterfallData,
  UtteranceProcessResponse,
  VoiceSandboxData,
} from '../shared/schema';
import { evaluateFormula, evaluateUnroundedFormula, roundAmount } from '../shared/mathEngine';
import { PENDING_FINANCE } from '../shared/schema';
import type { ScenarioImpact } from './components/ScenarioImpact';
import { CinemaAtmosphere, type CinemaMood } from './components/CinemaAtmosphere';
import { CausalFlowCard } from './components/CausalFlowCard';
import { PythonWaterfallCard } from './components/PythonWaterfallCard';
import { VoiceSandboxCard } from './components/VoiceSandboxCard';
import { GroundedBenchmarkCard } from './components/GroundedBenchmarkCard';
import { DecisionVerdictCard } from './components/DecisionVerdictCard';
import { DEMO_FILM_CUES, FloatingVoiceDock } from './components/FloatingVoiceDock';
import { TraceDrawer } from './components/TraceDrawer';
import { ShareOnePagerModal } from './components/ShareOnePagerModal';
import { useVoiceInput } from './hooks/useVoiceAndScreen';

type CinemaScene = 'causal' | 'audit' | 'benchmark' | 'verdict' | 'panorama';

function createBlankBoard(): CanvasBoardState {
  return {
    id: crypto.randomUUID(),
    sessionTitle: 'SpeakCanvas',
    sessionSubtitle: '',
    mode: 'live',
    engineMode: 'local-python-verified',
    createdAt: new Date().toISOString(),
    cards: [],
    transcript: [],
    traces: [],
  };
}

async function auditScenario(board: CanvasBoardState, values: Record<string, number>) {
  const waterfall = board.cards.find(c => c.type === 'python_waterfall')?.data;
  if (!waterfall || waterfall.type !== 'python_waterfall') return board.cards;
  const response = await fetch('/api/reverify-python', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ waterfall, parameters: values }) });
  if (!response.ok) throw new Error('Could not verify these inputs.');
  const audit = await response.json();
  return board.cards.map(card => {
    if (card.data.type === 'python_waterfall') return { ...card, updatedAt: new Date().toISOString(), data: { ...card.data, steps: audit.steps,
      netResult: audit.netResult, breakEvenValue: audit.breakEvenValue, pythonVerification: audit.proof,
      trapAlert: { ...card.data.trapAlert, title: `Net result ${card.data.currency}${audit.netResult.toFixed(2)}`, severity: audit.netResult < 0 ? 'critical' as const : 'resolved' as const } } };
    if (card.data.type === 'voice_sandbox') return { ...card, data: { ...card.data,
      parameters: card.data.parameters.map(p => ({ ...p, value: values[p.key] ?? p.value })) } };
    return card;
  });
}

export const App: React.FC = () => {
  const [board, setBoard] = useState<CanvasBoardState>(() => createBlankBoard());
  const [activeScene, setActiveScene] = useState<CinemaScene>('causal');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [apiKey, setApiKey] = useState<string>(
    () => localStorage.getItem('speakcanvas_gemini_key') || ''
  );
  const [serverHasKey, setServerHasKey] = useState(false);
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [draftKey, setDraftKey] = useState(apiKey);
  const [showTraces, setShowTraces] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [notice, setNotice] = useState('');

  const [interimCaption, setInterimCaption] = useState('');
  const [lastSpokenText, setLastSpokenText] = useState('');

  // Single-dot continuous cinema demo playback
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState(false);
  const [autoWaitMs, setAutoWaitMs] = useState<number | null>(null);

  const [liveParams, setLiveParams] = useState<Record<string, number>>({});
  const [highlightedKeys, setHighlightedKeys] = useState<string[]>([]);
  const [previousInteractionId, setPreviousInteractionId] = useState<string | undefined>(undefined);

  const boardRef = useRef(board);
  boardRef.current = board;
  const liveParamsRef = useRef(liveParams);
  liveParamsRef.current = liveParams;

  const autoPlayTokenRef = useRef(0);
  const auditVersion = useRef(0);
  const [leverBases, setLeverBases] = useState<Record<string, number>>({});
  const reverifyTimerRef = useRef<number | null>(null);
  const tweenRafRef = useRef<number | null>(null);
  const verdictCutTimerRef = useRef<number | null>(null);

  const causalData = board.cards.find((c) => c.data.type === 'causal_flow')?.data as
    | CausalFlowData
    | undefined;
  const waterfallData = board.cards.find((c) => c.data.type === 'python_waterfall')?.data as
    | PythonWaterfallData
    | undefined;
  const sandboxData = board.cards.find((c) => c.data.type === 'voice_sandbox')?.data as
    | VoiceSandboxData
    | undefined;
  const benchmarkData = board.cards.find((c) => c.data.type === 'grounded_benchmark')?.data as
    | GroundedBenchmarkData
    | undefined;
  const verdictData = board.cards.find((c) => c.data.type === 'decision_verdict')?.data as
    | DecisionVerdictData
    | undefined;

  const liveNetPnl = useMemo(() => {
    if (sandboxData && Object.keys(liveParams).length > 0) {
      return evaluateFormula(sandboxData.primaryMetric.expr, liveParams, waterfallData?.netResult ?? 0);
    }
    return waterfallData?.netResult ?? 0;
  }, [liveParams, sandboxData, waterfallData]);

  const cinemaMood: CinemaMood = useMemo(() => {
    if (board.cards.length === 0) return 'neutral';
    if (activeScene === 'audit') return liveNetPnl >= 0 ? 'profit' : 'loss';
    if (activeScene === 'verdict') return verdictData?.verdict === 'HOLD_AND_FIX' ? 'loss' : 'profit';
    return 'neutral';
  }, [activeScene, board.cards.length, liveNetPnl, verdictData?.verdict]);

  const animateParamsSmoothly = useCallback((targets: Record<string, number>) => {
    if (tweenRafRef.current) cancelAnimationFrame(tweenRafRef.current);

    const startValues = { ...liveParamsRef.current };
    const keys = Object.keys(targets);
    const startTime = performance.now();
    const duration = 1350;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next: Record<string, number> = { ...liveParamsRef.current };

      for (const k of keys) {
        const from = startValues[k] ?? targets[k];
        const to = targets[k];
        const val = from + (to - from) * eased;
        next[k] = Math.abs(to - from) >= 5 ? Math.round(val) : Math.round(val * 100) / 100;
      }

      setLiveParams(next);

      if (progress < 1) {
        tweenRafRef.current = requestAnimationFrame(tick);
      } else {
        setLiveParams((curr) => ({ ...curr, ...targets }));
        tweenRafRef.current = null;
      }
    };

    tweenRafRef.current = requestAnimationFrame(tick);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    fetch('/api/health', {
      headers: apiKey ? { 'x-gemini-api-key': apiKey } : {},
    })
      .then((r) => r.json())
      .then((d) => {
        setServerHasKey(Boolean(d?.geminiConfigured));
      })
      .catch(() => {});

    const pathMatch = window.location.pathname.match(/^\/b\/([a-zA-Z0-9_-]+)/);
    if (pathMatch?.[1]) {
      fetch(`/api/boards/${pathMatch[1]}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((saved: CanvasBoardState | null) => {
          if (saved && Array.isArray(saved.cards)) {
            setBoard(saved);
            setActiveScene('panorama');
            const sb = saved.cards.find((c) => c.type === 'voice_sandbox')?.data as
              | VoiceSandboxData
              | undefined;
            if (sb) {
              setLiveParams(Object.fromEntries(sb.parameters.map((p) => [p.key, p.value])));
            }
          }
        })
        .catch(() => {});
    }
  }, [apiKey]);

  const applyUtterancePatch = useCallback(
    (utterance: string, patch: UtteranceProcessResponse) => {
      if (patch.upsertedCards.some(c => c.type === 'python_waterfall' || c.id === PENDING_FINANCE)) {
        auditVersion.current++;
        setLeverBases({});
      }
      setLastSpokenText(utterance);
      if (patch.interactionId) {
        setPreviousInteractionId(patch.interactionId);
      }
      if (verdictCutTimerRef.current) {
        window.clearTimeout(verdictCutTimerRef.current);
        verdictCutTimerRef.current = null;
      }

      setBoard((prev) => {
        const cardMap = new Map<string, BentoCard>(prev.cards.map((c) => [c.type, c]));
        if (patch.upsertedCards.some(c => c.id === PENDING_FINANCE)) {
          // Prior totals and decisions apply to a different set of inputs.
          cardMap.clear();
        } else if (cardMap.get('causal_flow')?.id === PENDING_FINANCE && patch.upsertedCards.some(c => c.type === 'python_waterfall')) {
          cardMap.delete('causal_flow');
        }
        for (const incoming of patch.upsertedCards) {
          cardMap.set(incoming.type, incoming);
        }
        const mergedCards = Array.from(cardMap.values()).sort((a, b) => a.order - b.order);

        return {
          ...prev,
          sessionTitle: patch.sessionTitle || prev.sessionTitle,
          sessionSubtitle: patch.sessionSubtitle || prev.sessionSubtitle,
          engineMode: patch.engineMode,
          cards: mergedCards,
          transcript: [
            ...prev.transcript,
            {
              id: crypto.randomUUID(),
              text: utterance,
              timestamp: new Date().toISOString(),
              isFinal: true,
              triggeredCardTypes: patch.upsertedCards.map((c) => c.type),
            },
          ],
          traces: [...prev.traces, ...patch.traces],
        };
      });

      const types = new Set(patch.upsertedCards.map((c) => c.type));
      const incomingSandbox = patch.upsertedCards.find((c) => c.type === 'voice_sandbox')?.data as
        | VoiceSandboxData
        | undefined;

      if (patch.sliderUpdates) {
        setActiveScene('audit');
        const keys = Object.keys(patch.sliderUpdates.values);
        setHighlightedKeys(keys);
        window.setTimeout(() => {
          animateParamsSmoothly(patch.sliderUpdates!.values);
        }, 320);
        window.setTimeout(() => setHighlightedKeys([]), 3800);

        if (types.has('decision_verdict') && !types.has('grounded_benchmark')) {
          verdictCutTimerRef.current = window.setTimeout(() => {
            setActiveScene('verdict');
          }, 3200);
        } else if (types.has('grounded_benchmark')) {
          verdictCutTimerRef.current = window.setTimeout(() => {
            setActiveScene('benchmark');
          }, 2600);
        }
      } else {
        if (incomingSandbox) {
          setLiveParams(Object.fromEntries(incomingSandbox.parameters.map((p) => [p.key, p.value])));
        }
        if (types.has('grounded_benchmark')) {
          setActiveScene('benchmark');
        } else if (types.has('python_waterfall')) {
          setActiveScene('audit');
        } else if (types.has('decision_verdict')) {
          setActiveScene('verdict');
        } else if (types.has('causal_flow')) {
          setActiveScene('causal');
        }
      }
    },
    [animateParamsSmoothly]
  );

  const processSpokenUtterance = useCallback(
    async (utterance: string, demo = false) => {
      const clean = utterance.trim();
      if (!clean) return;
      setLastSpokenText(clean);

      const res = await fetch('/api/utterance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { 'x-gemini-api-key': apiKey } : {}),
        },
        body: JSON.stringify({
          boardState: boardRef.current,
          utterance: clean,
          previousInteractionId,
          demo,
        }),
      });
      if (!res.ok) throw new Error('Canvas update failed. Please try again.');
      const patch = (await res.json()) as UtteranceProcessResponse;
      applyUtterancePatch(clean, patch);
    },
    [apiKey, applyUtterancePatch, previousInteractionId]
  );

  const { isMicOn, toggleMic, stopMic, importRecording, voiceStatus } = useVoiceInput({
    apiKey,
    boardRef,
    onInterimTranscript: setInterimCaption,
    onFinalUtterance: processSpokenUtterance,
    onLivePatchFromWs: applyUtterancePatch,
    onLiveStatusChange: () => {},
  });

  const resetBoard = useCallback(() => {
    autoPlayTokenRef.current += 1;
    if (verdictCutTimerRef.current) {
      window.clearTimeout(verdictCutTimerRef.current);
      verdictCutTimerRef.current = null;
    }
    setIsAutoPlaying(false);
    setAutoWaitMs(null);
    stopMic();
    window.history.pushState({}, '', '/');
    auditVersion.current++;
    setLeverBases({});
    const blank = createBlankBoard();
    setBoard(blank);
    boardRef.current = blank;
    setLiveParams({});
    setLastSpokenText('');
    setInterimCaption('');
    setPreviousInteractionId(undefined);
    setCurrentStepIndex(0);
    setActiveScene('causal');
  }, [stopMic]);

  // Press the single dot once → calmly plays through all 4 spoken scenes; press again to pause/resume
  const handleToggleDemo = useCallback(async () => {
    if (isAutoPlaying) {
      autoPlayTokenRef.current += 1;
      setIsAutoPlaying(false);
      setAutoWaitMs(null);
      return;
    }

    const token = ++autoPlayTokenRef.current;
    let startIdx = currentStepIndex;
    const total = DEMO_FILM_CUES.length;

    if (startIdx >= total || boardRef.current.cards.length === 0) {
      auditVersion.current++;
    setLeverBases({});
    const blank = createBlankBoard();
      setBoard(blank);
      boardRef.current = blank;
      setLiveParams({});
      setLastSpokenText('');
      setInterimCaption('');
      setPreviousInteractionId(undefined);
      setCurrentStepIndex(0);
      setActiveScene('causal');
      startIdx = 0;
    }

    setIsAutoPlaying(true);

    for (let i = startIdx; i < total; i++) {
      if (autoPlayTokenRef.current !== token) break;
      const cue = DEMO_FILM_CUES[i];

      // Calm human speaking cadence
      const words = cue.utterance.split(' ');
      let partial = '';
      for (let w = 0; w < words.length; w++) {
        if (autoPlayTokenRef.current !== token) {
          setInterimCaption('');
          return;
        }
        partial = partial ? `${partial} ${words[w]}` : words[w];
        setInterimCaption(partial);
        await new Promise((r) => setTimeout(r, 85));
      }

      await new Promise((r) => setTimeout(r, 420));
      if (autoPlayTokenRef.current !== token) {
        setInterimCaption('');
        return;
      }

      setInterimCaption('');
      try {
        await processSpokenUtterance(cue.utterance, true);
      } catch {
        if (autoPlayTokenRef.current === token) {
          setNotice('The demo could not update the canvas. Press Demo to try again.');
          setIsAutoPlaying(false);
          setAutoWaitMs(null);
        }
        return;
      }
      setCurrentStepIndex(i + 1);

      if (i < total - 1) {
        const pauseMs = 4200;
        setAutoWaitMs(pauseMs);
        const ticks = 42;
        for (let t = 0; t < ticks; t++) {
          if (autoPlayTokenRef.current !== token) break;
          await new Promise((r) => setTimeout(r, pauseMs / ticks));
        }
        setAutoWaitMs(null);
      }
    }

    if (autoPlayTokenRef.current === token) {
      setIsAutoPlaying(false);
      setAutoWaitMs(null);
    }
  }, [currentStepIndex, isAutoPlaying, processSpokenUtterance]);

  const applyParams = useCallback((updates: Record<string, number>) => {
    if (tweenRafRef.current) cancelAnimationFrame(tweenRafRef.current);
    const next = { ...liveParamsRef.current, ...updates };
    liveParamsRef.current = next;
    setLiveParams(next);
    const version = ++auditVersion.current;
    if (reverifyTimerRef.current) window.clearTimeout(reverifyTimerRef.current);
    reverifyTimerRef.current = window.setTimeout(async () => {
      try {
        const cards = await auditScenario(boardRef.current, next);
        if (version !== auditVersion.current) return;
        const byType = new Map(cards.filter(c => c.type === 'voice_sandbox' || c.type === 'python_waterfall').map(c => [c.type as string,c]));
        setBoard(current => ({ ...current, cards: current.cards.map(c => byType.get(c.type) || c) }));
      } catch { if (version === auditVersion.current) setNotice('Could not verify the updated scenario.'); }
    }, 220);
  }, []);
  const handleSliderChange = useCallback((key: string, value: number) => {
    setLeverBases({});
    setBoard(current => ({ ...current, scenarioName: undefined }));
    applyParams({ [key]: value });
  }, [applyParams]);
  const handleApplyPreset = useCallback((values: Record<string, number>) => {
    setLeverBases({});
    setBoard(current => ({ ...current, scenarioName: undefined }));
    applyParams(values);
  }, [applyParams]);
  const chooseScenario = (name: string, values: Record<string,number>) => {
    const changes = Object.fromEntries(Object.entries(values).filter(([key,value]) => Object.hasOwn(liveParams,key) && Number.isFinite(value)));
    if (!Object.keys(changes).length) return;
    setLeverBases({});
    setBoard(current => ({ ...current, scenarioName: name }));
    applyParams(changes);
  };
  const threshold = waterfallData && evaluateUnroundedFormula(waterfallData.breakEvenExpr, liveParams, waterfallData.breakEvenValue);
  const proofParams = waterfallData?.pythonVerification.parameters;
  const impact: ScenarioImpact | undefined = sandboxData && waterfallData && Number.isFinite(threshold) ? {
    currency: waterfallData.currency, net: liveNetPnl, threshold: Math.max(0,Math.ceil(threshold!)), thresholdLabel: waterfallData.breakEvenLabel,
    unit: waterfallData.breakEvenUnit, selected: board.scenarioName,
    verified: Boolean(proofParams && Object.keys(proofParams).length === Object.keys(liveParams).length && Object.entries(proofParams).every(([k,v])=>liveParams[k] === v)),
  } : undefined;
  const controls = [
    { token: /^(?:quantity|cups|units_sold|tickets_sold|prints_sold|sales_volume)$/, label: 'Model 10 extra sales', target: (v: number) => v + 10 },
    { token: /^(?:price|unit_price|selling_price|ticket_price|price_per_unit)$/, label: `Raise unit price by ${impact?.currency || '$'}1`, target: (v: number) => v + 1 },
    { token: /^(?:fixed_costs?|daily_rent)$/, label: 'Model a 10% cost reduction', target: (v: number) => roundAmount(v * 0.9) },
  ];
  const levers = sandboxData && impact ? controls.flatMap(control => {
    const p = sandboxData.parameters.find(param => control.token.test(param.key));
    if (!p || !Number.isFinite(liveParams[p.key])) return [];
    const active = Object.hasOwn(leverBases, p.key);
    const target = active ? leverBases[p.key] : control.target(liveParams[p.key]);
    const change = roundAmount(evaluateFormula(sandboxData.primaryMetric.expr, { ...liveParams, [p.key]: target }) - impact.net);
    return [{ key: p.key, label: control.label, change, active, apply: () => {
      setLeverBases(current => { const next = { ...current }; if (active) delete next[p.key]; else next[p.key] = liveParams[p.key]; return next; });
      applyParams({ [p.key]: target });
    } }];
  }) : [];
  const comparisonProps = { impact, liveParams, primaryExpr: sandboxData?.primaryMetric.expr, onSelect: chooseScenario, onInspect: () => setActiveScene('audit') };
  const handleResetSandbox = useCallback(() => {
    if (!sandboxData) return;
    const base = Object.fromEntries(sandboxData.parameters.map((p) => [p.key, p.baselineValue]));
    handleApplyPreset(base);
  }, [handleApplyPreset, sandboxData]);

  const panoramaElement = useRef<HTMLDivElement | null>(null);
  const pendingPrint = useRef(false);
  const printAfterPaint = useCallback(() => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.print()));
  }, []);
  const attachPanorama = useCallback((element: HTMLDivElement | null) => {
    panoramaElement.current = element;
    if (element && pendingPrint.current) {
      pendingPrint.current = false;
      printAfterPaint();
    }
  }, [printAfterPaint]);
  const handlePrintPdf = useCallback(() => {
    setShareModalOpen(false);
    if (panoramaElement.current) printAfterPaint();
    else {
      pendingPrint.current = true;
      setActiveScene('panorama');
    }
  }, [printAfterPaint]);

  const handleFreezeBoard = useCallback(async () => {
    autoPlayTokenRef.current += 1;
    setIsAutoPlaying(false);
    setAutoWaitMs(null);
    stopMic();
    const durationSeconds = Math.max(
      1,
      Math.round((Date.now() - new Date(board.createdAt).getTime()) / 1000)
    );
    const payload: CanvasBoardState = {
      ...board,
      mode: 'frozen',
      durationSeconds,
      frozenAt: new Date().toISOString(),
    };
    try {
      const present = liveParamsRef.current;
      if (waterfallData && Object.keys(present).length && (!waterfallData.pythonVerification.parameters ||
        Object.entries(present).some(([key,value]) => waterfallData.pythonVerification.parameters?.[key] !== value))) {
        payload.cards = await auditScenario(payload,present);
      }
      const res = await fetch('/api/boards/freeze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error();
      {
        const { slug, board: saved } = await res.json();
        setBoard(saved);
        setActiveScene('panorama');
        const url = `${window.location.origin}/b/${slug}`;
        setShareUrl(url);
        window.history.pushState({}, '', `/b/${slug}`);
        setShareModalOpen(true);
      }
    } catch {
      setNotice('Could not save this board. Please try sharing again.');
    }
  }, [board, stopMic, waterfallData]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'f' || e.key === 'F') toggleFullscreen();
      if (e.key === '1' && causalData) setActiveScene('causal');
      if (e.key === '2' && waterfallData) setActiveScene('audit');
      if (e.key === '3' && benchmarkData) setActiveScene('benchmark');
      if (e.key === '4' && verdictData) setActiveScene('verdict');
      if (e.key === '0' && board.cards.length > 0) setActiveScene('panorama');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [benchmarkData, board.cards.length, causalData, toggleFullscreen, verdictData, waterfallData]);

  const isGeminiConfigured = Boolean(apiKey || serverHasKey);

  const chapters: Array<{ key: CinemaScene; roman: string; enabled: boolean }> = [
    { key: 'causal', roman: 'I', enabled: Boolean(causalData) },
    { key: 'audit', roman: 'II', enabled: Boolean(waterfallData) },
    { key: 'benchmark', roman: 'III', enabled: Boolean(benchmarkData) },
    { key: 'verdict', roman: 'IV', enabled: Boolean(verdictData) },
    { key: 'panorama', roman: 'All', enabled: board.cards.length > 1 },
  ];

  const activeSpokenLine = interimCaption || lastSpokenText;

  return (
    <div className="print-sheet relative min-h-screen w-full text-[#F2EFE9] overflow-x-hidden">
      <CinemaAtmosphere mood={cinemaMood} />

      {/* Borderless Editorial Cinema Header — Quiet, Airy, Zero Chrome Clutter */}
      <header className="no-print fixed top-0 left-0 right-0 z-30">
        <div className="max-w-[1380px] mx-auto px-8 sm:px-14 lg:px-20 pt-7 pb-4 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={resetBoard}
            className="font-mono-tabular text-[11px] uppercase tracking-[0.28em] text-[#8E8A82] hover:text-[#F2EFE9] transition cursor-pointer"
          >
            SpeakCanvas
          </button>

          {/* Center Roman-Numeral Film Index */}
          {board.cards.length > 0 && (
            <nav className="no-print flex items-center gap-7">
              {chapters
                .filter((c) => c.enabled)
                .map((chap) => {
                  const isActive = activeScene === chap.key;
                  return (
                    <button
                      key={chap.key}
                      type="button"
                      onClick={() => setActiveScene(chap.key)}
                      className={`relative pb-2 font-cinema text-base tracking-wider transition cursor-pointer ${
                        isActive ? 'text-[#F2EFE9]' : 'text-[#5C5954] hover:text-[#A8A39B]'
                      }`}
                    >
                      {chap.roman}
                      {isActive && (
                        <motion.span
                          layoutId="roman-active-dot"
                          className="absolute left-1/2 -translate-x-1/2 bottom-0 w-1 h-1 rounded-full bg-[#F2EFE9]"
                        />
                      )}
                    </button>
                  );
                })}
            </nav>
          )}

          {/* Right Quiet Icons */}
          <div className="no-print flex items-center gap-5">
            {board.traces.length > 0 && (
              <button
                type="button"
                onClick={() => setShowTraces(true)}
                className="font-mono-tabular text-[10.5px] uppercase tracking-[0.18em] text-[#6E6B65] hover:text-[#F2EFE9] transition cursor-pointer"
              >
                Trace
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setDraftKey(apiKey);
                setShowKeyModal(true);
              }}
              title="API Key"
              className="relative p-1 text-[#6E6B65] hover:text-[#F2EFE9] transition cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {isGeminiConfigured && (
                <span className="absolute top-0 right-0 w-1.5 h-1.5 rounded-full bg-[#5BAE88]" />
              )}
            </button>

            {board.cards.length > 0 && (
              <button
                type="button"
                onClick={resetBoard}
                title="Reset"
                className="p-1 text-[#6E6B65] hover:text-[#F2EFE9] transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              title="Fullscreen (F)"
              className="p-1 text-[#6E6B65] hover:text-[#F2EFE9] transition cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Full-Screen Film Frame */}
      <main className="relative z-10 pt-20 pb-28 min-h-screen w-full flex flex-col justify-center">
        <AnimatePresence mode="wait">
          {/* OPENING FRAME: Pure Editorial Stillness + Single Little Dot Demo Trigger */}
          {board.cards.length === 0 ? (
            <motion.section
              key="opening-frame"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-[1100px] mx-auto px-8 min-h-[calc(100vh-192px)] flex flex-col items-center justify-center text-center"
            >
              <h1 className="font-cinema text-6xl sm:text-8xl lg:text-[112px] font-normal tracking-[-0.02em] leading-[0.96] text-[#F2EFE9]">
                Speak.
                <br />
                <span className="italic text-[#A8A39B]">Watch it unfold.</span>
              </h1>

              {/* Single Minimal Tactile Dot to Launch Demo Immediately */}
              <div className="mt-14 flex items-center gap-8">
                <button
                  type="button"
                  onClick={toggleMic}
                  aria-label={isMicOn ? "Stop microphone" : "Start microphone"}
                  className="group flex flex-col items-center gap-3.5 cursor-pointer"
                >
                  <span className="w-12 h-12 rounded-full border border-[#F2EFE9]/25 group-hover:border-[#F2EFE9]/85 flex items-center justify-center transition-all duration-500 group-hover:scale-105">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#F2EFE9] transition-transform duration-300 group-hover:scale-125" />
                  </span>
                  <span className="font-mono-tabular text-xs tracking-widest text-[#A8A39B]">{isMicOn ? "Stop listening" : "Start speaking"}</span>
                </button>
              </div>
            </motion.section>
          ) : activeScene === 'causal' && causalData ? (
            <motion.div
              key="act-causal"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
              className="w-full"
            >
              <CausalFlowCard data={causalData} impact={impact} />
            </motion.div>
          ) : activeScene === 'audit' && waterfallData ? (
            <motion.section
              key="act-audit"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-[1320px] mx-auto px-8 sm:px-14 lg:px-20 min-h-[calc(100vh-148px)] py-8 grid grid-cols-1 lg:grid-cols-12 gap-14 items-center"
            >
              <div className={sandboxData ? 'lg:col-span-8' : 'lg:col-span-12'}>
                <PythonWaterfallCard data={waterfallData} liveParams={liveParams} />
              </div>
              {sandboxData && (
                <div className="lg:col-span-4">
                  <VoiceSandboxCard
                    data={sandboxData}
                    values={liveParams}
                    highlightedKeys={highlightedKeys}
                    onChangeParam={handleSliderChange}
                    onApplyPreset={handleApplyPreset}
                    onReset={handleResetSandbox}
                  />
                </div>
              )}
            </motion.section>
          ) : activeScene === 'benchmark' && benchmarkData ? (
            <motion.div
              key="act-benchmark"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
              className="w-full"
            >
              <GroundedBenchmarkCard data={benchmarkData} {...comparisonProps} />
            </motion.div>
          ) : activeScene === 'verdict' && verdictData ? (
            <motion.div
              key="act-verdict"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
              className="w-full"
            >
              <DecisionVerdictCard data={verdictData} impact={impact} levers={levers} onFreezeBoard={handleFreezeBoard} />
            </motion.div>
          ) : (
            /* BORDERLESS PANORAMA REEL */
            <motion.div
              key="act-panorama"
              ref={attachPanorama}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.7 }}
              className="w-full divide-y divide-[#F2EFE9]/10"
            >
              <div className="hidden print:flex items-baseline justify-between border-b border-zinc-300 pb-2 text-xs text-zinc-600"><span>SpeakCanvas · Shared board</span><span>{new Date(board.frozenAt || board.createdAt).toLocaleDateString()}</span></div>
              <div className="w-full max-w-[1320px] mx-auto px-8 sm:px-14 lg:px-20 py-10 flex flex-wrap items-end justify-between gap-6">
                <h1 className="font-cinema text-4xl sm:text-5xl text-[#F2EFE9]">
                  {board.sessionTitle}
                </h1>
                <div className="no-print flex items-center gap-5">
                  <button
                    type="button"
                    onClick={handlePrintPdf}
                    className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] uppercase tracking-[0.16em] text-[#7A766F] hover:text-[#F2EFE9] transition cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print / PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleFreezeBoard}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#F2EFE9] hover:bg-white text-[#0B0B0A] font-mono-tabular text-[11px] uppercase tracking-[0.14em] transition cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share QR</span>
                  </button>
                </div>
              </div>

              {causalData && <CausalFlowCard data={causalData} impact={impact} compact />}

              {waterfallData && (
                <section className="w-full max-w-[1320px] mx-auto px-8 sm:px-14 lg:px-20 py-16 grid grid-cols-1 lg:grid-cols-12 gap-14 items-center">
                  <div className={sandboxData ? 'lg:col-span-8' : 'lg:col-span-12'}>
                    <PythonWaterfallCard data={waterfallData} liveParams={liveParams} />
                  </div>
                  {sandboxData && (
                    <div className="lg:col-span-4">
                      <VoiceSandboxCard
                        data={sandboxData}
                        values={liveParams}
                        highlightedKeys={highlightedKeys}
                        onChangeParam={handleSliderChange}
                        onApplyPreset={handleApplyPreset}
                        onReset={handleResetSandbox}
                      />
                    </div>
                  )}
                </section>
              )}

              {benchmarkData && <GroundedBenchmarkCard data={benchmarkData} {...comparisonProps} compact />}
              {verdictData && <DecisionVerdictCard data={verdictData} impact={impact} levers={levers} compact />}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {notice && <button role="alert" onClick={() => setNotice('')} className="fixed left-1/2 top-14 z-40 -translate-x-1/2 bg-[#262520] px-4 py-2 text-sm">{notice} ×</button>}
      <FloatingVoiceDock
        isMicOn={isMicOn}
        isAutoPlaying={isAutoPlaying}
        autoWaitMs={autoWaitMs}
        currentStepIndex={currentStepIndex}
        spokenLine={activeSpokenLine}
        hasCards={board.cards.length > 0}
        onToggleDemo={handleToggleDemo}
        onToggleMic={toggleMic}
        voiceStatus={voiceStatus}
        onImportRecording={importRecording}
        onFreezeBoard={handleFreezeBoard}
      />

      {/* Minimal Matte API Key Modal */}
      <AnimatePresence>
        {showKeyModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowKeyModal(false)}
            className="no-print fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/75 backdrop-blur-md"
          >
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-[#111110] border border-[#F2EFE9]/12 p-8 space-y-6"
            >
              <h3 className="font-cinema text-3xl text-[#F2EFE9]">Gemini API Key</h3>
              <input
                type="password"
                placeholder="AIza…"
                value={draftKey}
                onChange={(e) => setDraftKey(e.target.value)}
                className="w-full py-2.5 bg-transparent border-b border-[#F2EFE9]/20 focus:border-[#F2EFE9] text-xs font-mono-tabular text-[#F2EFE9] outline-none transition"
              />
              <div className="flex items-center justify-end gap-5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowKeyModal(false)}
                  className="font-mono-tabular text-[11px] uppercase tracking-[0.16em] text-[#7A766F] hover:text-[#F2EFE9] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = draftKey.trim();
                    setApiKey(trimmed);
                    if (trimmed) {
                      localStorage.setItem('speakcanvas_gemini_key', trimmed);
                    } else {
                      localStorage.removeItem('speakcanvas_gemini_key');
                    }
                    setShowKeyModal(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#F2EFE9] hover:bg-white text-[#0B0B0A] font-mono-tabular text-[11px] uppercase tracking-[0.14em] cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <TraceDrawer open={showTraces} traces={board.traces} onClose={() => setShowTraces(false)} />

      <ShareOnePagerModal
        open={shareModalOpen}
        board={board}
        shareUrl={shareUrl}
        onPrintPdf={handlePrintPdf}
        onClose={() => setShareModalOpen(false)}
      />
    </div>
  );
};
