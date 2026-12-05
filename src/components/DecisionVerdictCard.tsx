import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Share2 } from 'lucide-react';
import { ScenarioImpactStrip, type ScenarioImpact } from './ScenarioImpact';
import { formatMoney } from '../../shared/mathEngine';
import type { DecisionVerdictData } from '../../shared/schema';

interface Props {
  data: DecisionVerdictData;
  impact?: ScenarioImpact;
  levers?: Array<{ key: string; label: string; change: number; active: boolean; apply: () => void }>;

  onFreezeBoard?: () => void;
  compact?: boolean;
}

export const DecisionVerdictCard: React.FC<Props> = ({
  data, impact, levers = [],
  onFreezeBoard,
  compact = false,
}) => {
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});

  const toggleAction = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section
      className={`w-full max-w-[1320px] mx-auto px-8 sm:px-14 lg:px-20 flex flex-col justify-center ${
        compact ? 'py-16 gap-12' : 'min-h-[calc(100vh-148px)] py-8 gap-14'
      }`}
    >
      {/* Monumental Closing Headline (Zero Filler Rationale) */}
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
        className="space-y-4 max-w-4xl"
      >
        <span className="font-mono-tabular text-[11px] uppercase tracking-[0.24em] text-[#5BAE88]">
          IV / {impact ? (impact.net < 0 ? 'Review costs' : impact.net === 0 ? 'Break-even' : 'Positive margin') : data.verdictLabel}
        </span>

        <h2 className="font-cinema text-4xl sm:text-6xl lg:text-[68px] font-normal tracking-[-0.015em] leading-[1.04] text-[#F2EFE9]">
          {impact ? (impact.net === 0 ? 'This scenario breaks even.' : `This scenario ${impact.net > 0 ? 'earns' : 'loses'} ${formatMoney(Math.abs(impact.net), impact.currency)}.`) : data.headline}
        </h2>
      </motion.div>

      {/* Clean 3-Metric Strip */}
      {impact && <ScenarioImpactStrip impact={impact} />}
      {levers.length > 0 && <div className="space-y-3">
        <h3 className="text-[11px] uppercase tracking-[0.18em] text-[#A8A39B]">Test a decision</h3>
        <div className="flex flex-wrap gap-3">{levers.map(lever => <button type="button" key={lever.key} aria-pressed={lever.active} onClick={lever.apply}
          className={`rounded-lg border px-5 py-3 text-left transition-colors cursor-pointer ${lever.active ? 'border-[#5BAE88] bg-[#19251F]' : 'border-white/20 hover:border-white/50'}`}>
          <span className="block text-base">{lever.label}</span><span className="mt-1 block text-xs text-[#A8A39B]">{lever.active ? 'Undo' : 'Projected change'} · {formatMoney(lever.change,impact?.currency || '$',true)}</span>
        </button>)}</div>
      </div>}
      {!impact && data.kpis.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-10 py-8 border-y border-[#F2EFE9]/10">
          {data.kpis.map((kpi, idx) => (
            <motion.div
              key={kpi.label}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.12 * idx, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-1.5"
            >
              <div className="font-mono-tabular text-[10.5px] uppercase tracking-[0.18em] text-[#6E6B65]">
                {kpi.label}
              </div>
              <div
                className={`font-cinema text-4xl sm:text-5xl ${
                  kpi.tone === 'positive'
                    ? 'text-[#5BAE88]'
                    : kpi.tone === 'negative'
                      ? 'text-[#D95F4E]'
                      : 'text-[#F2EFE9]'
                }`}
              >
                {kpi.value}
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* Minimal Action List + Share Link */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-end">
        <div className="lg:col-span-8 divide-y divide-[#F2EFE9]/10">
          {data.actions.map((act, idx) => {
            const done = Boolean(checkedIds[act.id]);
            return (
              <motion.div
                key={act.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.7, delay: 0.18 + idx * 0.08 }}
                onClick={() => toggleAction(act.id)}
                className="group py-4 flex items-center gap-4 cursor-pointer"
              >
                <span
                  className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 border transition ${
                    done
                      ? 'bg-[#5BAE88] border-[#5BAE88] text-[#0B0B0A]'
                      : 'border-[#F2EFE9]/25 group-hover:border-[#F2EFE9]'
                  }`}
                >
                  {done && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </span>

                <span
                  className={`flex-1 text-sm sm:text-base font-light transition-colors ${
                    done ? 'text-[#5C5954] line-through' : 'text-[#D6D2CA] group-hover:text-[#F2EFE9]'
                  }`}
                >
                  {act.text}
                </span>
              </motion.div>
            );
          })}
        </div>

        {onFreezeBoard && !compact && (
          <div className="no-print lg:col-span-4 flex lg:justify-end">
            <button
              type="button"
              onClick={onFreezeBoard}
              className="inline-flex items-center gap-2.5 px-6 py-3 rounded-full bg-[#F2EFE9] hover:bg-white text-[#0B0B0A] font-mono-tabular text-[11px] font-medium uppercase tracking-[0.16em] transition cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share One-Pager</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
