import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Clock3, X } from 'lucide-react';
import type { PythonWaterfallData } from '../../shared/schema';
import { evaluateFormula, evaluateUnroundedFormula, formatMoney, roundAmount } from '../../shared/mathEngine';

interface Props {
  data: PythonWaterfallData;
  liveParams?: Record<string, number>;
}

interface ComputedBar {
  id: string;
  label: string;
  kind: 'start' | 'delta' | 'subtotal' | 'total';
  value: number;
  startVal: number;
  endVal: number;
}

export const PythonWaterfallCard: React.FC<Props> = ({ data, liveParams }) => {
  const [showCode, setShowCode] = useState(false);

  const computed = useMemo(() => {
    const hasLiveParams = liveParams && Object.keys(liveParams).length > 0;
    let running = 0;
    const bars: ComputedBar[] = [];

    for (const step of data.steps) {
      let val = step.value;
      if (hasLiveParams && step.formulaExpr && step.kind !== 'total') {
        val = evaluateFormula(step.formulaExpr, liveParams!, step.value);
      }

      if (step.kind === 'start') {
        const previous = running;
        running = roundAmount(running + val);
        bars.push({ id: step.id, label: step.label, kind: step.kind, value: val, startVal: previous, endVal: running });
      } else if (step.kind === 'subtotal') {
        bars.push({ id: step.id, label: step.label, kind: step.kind, value: val, startVal: 0, endVal: val });
      } else if (step.kind === 'delta') {
        const prev = running;
        running = roundAmount(running + val);
        bars.push({ id: step.id, label: step.label, kind: step.kind, value: val, startVal: prev, endVal: running });
      } else {
        bars.push({ id: step.id, label: step.label, kind: 'total', value: running, startVal: 0, endVal: running });
      }
    }

    const netResult = bars.length ? running : data.netResult;
    const breakEven =
      hasLiveParams && data.breakEvenExpr
        ? Math.max(0, Math.ceil(evaluateUnroundedFormula(data.breakEvenExpr, liveParams!, data.breakEvenValue)))
        : data.breakEvenValue;

    const allPoints = bars.flatMap((b) => [b.startVal, b.endVal, 0]);
    const maxVal = Math.max(10, ...allPoints) * 1.2;
    const minVal = Math.min(0, ...allPoints) * 1.3;

    return {
      bars,
      netResult,
      breakEven,
      maxVal,
      minVal,
      span: Math.max(1, maxVal - minVal),
    };
  }, [data, liveParams]);

  const proof = data.pythonVerification;
  const matchesInputs = !liveParams || !Object.keys(liveParams).length || (
    proof.parameters && Object.keys(proof.parameters).length === Object.keys(liveParams).length &&
    Object.entries(proof.parameters).every(([key, value]) => liveParams[key] === value)
  );
  const isVerified = proof.verified && matchesInputs;
  const isProfitable = computed.netResult >= 0;
  const zeroLinePct = ((computed.maxVal - 0) / computed.span) * 100;

  return (
    <div className="relative flex flex-col justify-between gap-10 h-full">
      {/* Minimal Editorial Header (Zero Subtitle) */}
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div className="space-y-2">
          <span className="font-mono-tabular text-[11px] uppercase tracking-[0.24em] text-[#8E8A82]">
            II / Financial Audit
          </span>
          <h2 className="font-cinema text-4xl sm:text-5xl font-normal tracking-[-0.015em] text-[#F2EFE9] leading-[1.05]">
            {data.title}
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setShowCode(true)}
          className="no-print inline-flex items-center gap-1.5 font-mono-tabular text-[11px] uppercase tracking-[0.16em] text-[#8E8A82] hover:text-[#F2EFE9] transition cursor-pointer"
        >
          {isVerified ? <Check className="w-3.5 h-3.5 text-[#5BAE88]" /> : <Clock3 className="w-3.5 h-3.5" />}
          <span>{isVerified ? `${proof.runtime} verified · View audit` : 'Live preview · Last audit'}</span>
        </button>
      </div>

      {/* Crisp Matte Architectural Waterfall Bars (Zero Neon Glow) */}
      <div className="relative w-full pt-8 pb-2">
        <div className="relative h-64 sm:h-72 lg:h-[330px] w-full">
          {/* Clean 1px Datum Line */}
          <div
            className="absolute left-0 right-0 h-px bg-[#F2EFE9]/20 z-0 transition-all duration-[1050ms] ease-[cubic-bezier(0.16,1,0.3,1)]"
            style={{ top: `${zeroLinePct}%` }}
          >
            <span className="absolute -top-5 left-0 font-mono-tabular text-[10px] tracking-[0.18em] text-[#6E6B65]">
              {data.currency}0
            </span>
          </div>

          <div
            className="relative z-10 grid h-full gap-4 sm:gap-7 items-stretch"
            style={{
              gridTemplateColumns: `repeat(${computed.bars.length}, minmax(0, 1fr))`,
            }}
          >
            {computed.bars.map((bar, idx) => {
              const topVal = Math.max(bar.startVal, bar.endVal);
              const bottomVal = Math.min(bar.startVal, bar.endVal);
              const topPct = ((computed.maxVal - topVal) / computed.span) * 100;
              const heightPct = Math.max(2.5, ((topVal - bottomVal) / computed.span) * 100);

              let barFill = 'bg-[#EAE6DF] print-bar-gross';
              let labelColor = 'text-[#EAE6DF]';

              if (bar.kind === 'subtotal') {
                barFill = 'bg-[#6F7883] print-bar-sub';
                labelColor = 'text-[#A3ACB6]';
              } else if (bar.kind === 'delta') {
                barFill = bar.value < 0 ? 'bg-[#C8503F]/85 print-bar-neg' : 'bg-[#4D9E7A]/85 print-bar-pos';
                labelColor = bar.value < 0 ? 'text-[#D96B5B]' : 'text-[#62B58F]';
              } else if (bar.kind === 'total') {
                barFill = bar.value >= 0 ? 'bg-[#4D9E7A] print-bar-pos' : 'bg-[#C8503F] print-bar-neg';
                labelColor = bar.value >= 0 ? 'text-[#62B58F] font-medium' : 'text-[#D96B5B] font-medium';
              }

              const showPlus = bar.kind === 'delta' || (bar.kind === 'total' && bar.value > 0);
              const isBelowZero = bar.kind === 'total' && bar.value < 0;

              return (
                <motion.div
                  key={bar.id}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.85, delay: idx * 0.08, ease: [0.16, 1, 0.3, 1] }}
                  className="relative h-full flex flex-col items-center"
                >
                  <div
                    className={`absolute font-mono-tabular text-[11px] sm:text-xs whitespace-nowrap transition-all duration-[1050ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${labelColor}`}
                    style={{
                      top: isBelowZero
                        ? `${Math.min(93, topPct + heightPct + 3.5)}%`
                        : `${Math.max(-5, topPct - 10.5)}%`,
                    }}
                  >
                    {formatMoney(bar.value, data.currency, showPlus)}
                  </div>

                  <div
                    className={`absolute w-full max-w-[44px] rounded-[2px] transition-all duration-[1050ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${barFill}`}
                    style={{
                      top: `${topPct}%`,
                      height: `${heightPct}%`,
                    }}
                  />
                </motion.div>
              );
            })}
          </div>
        </div>

        {/* Minimal Bar Labels */}
        <div
          className="grid gap-4 sm:gap-7 mt-5 pt-4 border-t border-[#F2EFE9]/10"
          style={{
            gridTemplateColumns: `repeat(${computed.bars.length}, minmax(0, 1fr))`,
          }}
        >
          {computed.bars.map((bar) => (
            <div
              key={bar.id}
              className={`text-center text-[11px] tracking-wide ${
                bar.kind === 'total' ? 'text-[#F2EFE9] font-medium' : 'text-[#7A766F]'
              }`}
            >
              {bar.label}
            </div>
          ))}
        </div>
      </div>

      {/* Single Crisp Bottom Audit Line */}
      <div className="pt-5 border-t border-[#F2EFE9]/10 flex flex-wrap items-baseline justify-between gap-4">
        <p className={`text-sm font-normal ${isProfitable ? 'text-[#62B58F]' : 'text-[#D96B5B]'}`}>
          {isProfitable && data.trapAlert.severity === 'critical'
            ? `Net result ${formatMoney(computed.netResult, data.currency, true)}`
            : data.trapAlert.title}
        </p>

        <span className="font-mono-tabular text-xs uppercase tracking-[0.16em] text-[#8E8A82]">
          {data.breakEvenLabel} · <strong className="text-[#F2EFE9] font-medium">{computed.breakEven} {data.breakEvenUnit}</strong>
        </span>
      </div>

      {/* Matte Python Audit Code Sheet */}
      <AnimatePresence>
        {showCode && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="no-print fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-6"
            onClick={() => setShowCode(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl max-h-[88dvh] overflow-y-auto bg-[#111110] border border-[#F2EFE9]/12 p-6 sm:p-8 space-y-6" role="dialog" aria-modal="true" aria-label="Python audit"
            >
              <div className="flex items-center justify-between border-b border-[#F2EFE9]/10 pb-4">
                <span className="font-mono-tabular text-[11px] uppercase tracking-[0.18em] text-[#8E8A82]">
                  {data.pythonVerification.runtime} · #{data.pythonVerification.sha256} · {data.pythonVerification.durationMs}ms
                </span>
                <button
                  type="button"
                  aria-label="Close Python audit"
                  onClick={() => setShowCode(false)}
                  className="p-1 text-[#8E8A82] hover:text-[#F2EFE9] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <pre className="font-mono-tabular text-xs leading-relaxed text-[#D6D2CA] overflow-x-auto whitespace-pre-wrap">
                {data.pythonVerification.code}
              </pre>

              <div className="border-t border-[#F2EFE9]/10 pt-4 font-mono-tabular text-xs text-[#62B58F] break-all">
                {data.pythonVerification.stdout}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
