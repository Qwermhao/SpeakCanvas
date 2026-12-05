import React from 'react';
import { formatMoney } from '../../shared/mathEngine';

export interface ScenarioImpact {
  currency: string;
  net: number;
  threshold: number;
  thresholdLabel: string;
  unit: string;
  selected?: string;
  verified: boolean;
}

export function ScenarioImpactStrip({ impact }: { impact: ScenarioImpact }) {
  return <div aria-label="Scenario impact" className="grid grid-cols-2 gap-4 border-y border-[#F2EFE9]/15 py-4">
    <div><p className="text-[11px] uppercase tracking-wider text-[#A8A39B]">{impact.verified ? 'Verified net' : 'Projected net'}</p>
      <strong className={`font-cinema text-3xl font-normal ${impact.net < 0 ? 'text-[#D95F4E]' : 'text-[#5BAE88]'}`}>{formatMoney(impact.net,impact.currency,true)}</strong></div>
    <div><p className="text-[11px] uppercase tracking-wider text-[#A8A39B]">{impact.thresholdLabel}</p><strong className="font-cinema text-3xl font-normal">{impact.threshold} {impact.unit}</strong></div>
    {impact.selected && <p className="col-span-2 text-sm text-[#A8A39B]">Selected scenario · {impact.selected}</p>}
  </div>;
}
