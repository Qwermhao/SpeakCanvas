import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { VoiceSandboxData } from '../../shared/schema';
import { evaluateFormula, formatMoney } from '../../shared/mathEngine';

interface Props {
  data: VoiceSandboxData;
  values: Record<string, number>;
  highlightedKeys: string[];
  onChangeParam: (key: string, value: number) => void;
  onApplyPreset: (presetValues: Record<string, number>) => void;
  onReset: () => void;
}

export const VoiceSandboxCard: React.FC<Props> = ({
  data,
  values,
  highlightedKeys,
  onChangeParam,
  onReset,
}) => {
  const [showAdvanced, setShowAdvanced] = useState(false);

  const primaryVal = useMemo(
    () => evaluateFormula(data.primaryMetric.expr, values, 0),
    [data.primaryMetric.expr, values]
  );

  const secondaryVals = useMemo(
    () =>
      data.secondaryMetrics.map((m) => ({
        ...m,
        val: evaluateFormula(m.expr, values, 0),
      })),
    [data.secondaryMetrics, values]
  );

  const isPositive = primaryVal >= data.primaryMetric.positiveThreshold;
  const primarySliders = data.parameters.slice(0, 3);
  const extraSliders = data.parameters.slice(3);

  return (
    <div className="flex flex-col justify-between gap-10 h-full lg:border-l lg:border-[#F2EFE9]/10 lg:pl-12">
      {/* Clean Monumental Numeral */}
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <span className="font-mono-tabular text-[11px] uppercase tracking-[0.2em] text-[#8E8A82]">
            {data.primaryMetric.label}
          </span>
          <button
            type="button"
            onClick={onReset}
            title="Reset"
            className="no-print p-1 text-[#6E6B65] hover:text-[#F2EFE9] transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div
          className={`font-cinema text-6xl sm:text-7xl tracking-[-0.02em] leading-none transition-colors duration-700 ${
            isPositive ? 'text-[#5BAE88]' : 'text-[#D95F4E]'
          }`}
        >
          {data.primaryMetric.prefix
            ? formatMoney(primaryVal, data.primaryMetric.prefix, true)
            : `${primaryVal}${data.primaryMetric.unit || ''}`}
        </div>

        {secondaryVals.length > 0 && (
          <div className="grid grid-cols-2 gap-6 pt-5 border-t border-[#F2EFE9]/10">
            {secondaryVals.map((sec) => (
              <div key={sec.label}>
                <div className="font-mono-tabular text-[10px] uppercase tracking-[0.16em] text-[#6E6B65]">
                  {sec.label}
                </div>
                <div className="font-mono-tabular text-base text-[#F2EFE9] mt-1">
                  {sec.prefix
                    ? formatMoney(sec.val, sec.prefix, false)
                    : `${sec.val}${sec.unit || ''}`}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Three Precision Matte Mechanical Sliders */}
      <div className="space-y-7">
        {[...primarySliders, ...(showAdvanced ? extraSliders : [])].map((param) => {
          const current = values[param.key] ?? param.value;
          const pct = Math.max(
            0,
            Math.min(100, ((current - param.min) / Math.max(0.0001, param.max - param.min)) * 100)
          );
          const isLit = highlightedKeys.includes(param.key);

          return (
            <div key={param.key} className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={`text-xs tracking-wide transition-colors duration-300 ${
                    isLit ? 'text-[#F2EFE9]' : 'text-[#8E8A82]'
                  }`}
                >
                  {param.label}
                </span>
                <span className="font-mono-tabular text-sm text-[#F2EFE9]">
                  {param.prefix || ''}
                  {current}
                  {param.unit}
                </span>
              </div>

              <input
                type="range"
                className="film-slider w-full"
                style={{
                  background: `linear-gradient(to right, ${
                    isLit ? '#5BAE88' : '#F2EFE9'
                  } ${pct}%, rgba(242,239,233,0.14) ${pct}%)`,
                }}
                min={param.min}
                max={param.max}
                step={param.step}
                value={current}
                onChange={(e) => onChangeParam(param.key, Number(e.target.value))}
              />
            </div>
          );
        })}

        {extraSliders.length > 0 && (
          <button
            type="button"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced((v) => !v)}
            className="no-print font-mono-tabular text-[10.5px] uppercase tracking-[0.16em] text-[#6E6B65] hover:text-[#F2EFE9] transition cursor-pointer"
          >
            {showAdvanced ? 'Fewer assumptions' : 'More assumptions'}
          </button>
        )}
      </div>
    </div>
  );
};
