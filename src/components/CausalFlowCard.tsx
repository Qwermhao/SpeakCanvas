import React, { useId, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { computeCausalLayout } from '../../shared/dagLayout';
import { ScenarioImpactStrip, type ScenarioImpact } from './ScenarioImpact';
import type { CausalFlowData } from '../../shared/schema';

interface Props {
  data: CausalFlowData;
  impact?: ScenarioImpact;
  compact?: boolean;
}

function RelationshipMap({ data }: { data: CausalFlowData }) {
  const layout = useMemo(() => computeCausalLayout(data.nodes, data.edges), [data]);
  const arrowId = useId().replace(/[^a-zA-Z0-9_-]/g, '') + '-arrow';
  const nodeNames = new Map(data.nodes.map(node => [node.id, node.label]));
  const displayed = new Set(layout.nodes.map(node => node.id));
  const otherEdges = data.edges.filter(edge => nodeNames.has(edge.from) && nodeNames.has(edge.to) &&
    (edge.from === edge.to || !displayed.has(edge.from) || !displayed.has(edge.to)));
  const relationships = [...layout.edges, ...otherEdges];
  return (
    <div className="min-w-0">
      {layout.nodes.length < data.nodes.length && (
        <p className="mb-3 text-sm text-[#A8A39B]">Map preview of the first {layout.nodes.length} steps. The relationship list covers all {data.nodes.length} steps.</p>
      )}
      <div className="overflow-x-auto rounded-lg border border-[#F2EFE9]/15 bg-[#141514]" tabIndex={0} role="region" aria-label="Scrollable relationship diagram">
        <svg viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label={`${data.title} relationship diagram`}
          className="block w-full" style={{ minWidth: Math.min(layout.width, Math.max(260, layout.width * 0.72)) }}>
          <defs>
            <marker id={arrowId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#ACA89C" />
            </marker>
          </defs>
          {layout.edges.map(edge => (
            <g key={edge.id}>
              <title>{nodeNames.get(edge.from)} → {nodeNames.get(edge.to)}{edge.label ? ` · ${edge.label}` : ''}</title>
              <path d={edge.pathD} fill="none" stroke="#ACA89C" strokeWidth="2" markerEnd={`url(#${arrowId})`} />
            </g>
          ))}
          {layout.nodes.map(node => (
            <g key={node.id}>
              <rect x={node.x} y={node.y} width={node.width} height={node.height} rx="7" fill="#212320" stroke="#595B53" />
              <foreignObject x={node.x + 12} y={node.y + 6} width={node.width - 24} height={node.height - 12}>
                <div className="flex h-full items-center justify-center text-center text-[17px] leading-tight text-[#F2EFE9]">
                  <span className="line-clamp-3 break-words" title={node.label}>{node.label}</span>
                </div>
              </foreignObject>
            </g>
          ))}
          {layout.edges.map((edge, i) => (
            <g key={edge.id} transform={`translate(${edge.labelX},${edge.labelY})`} aria-hidden="true">
              <circle r="10" fill="#262923" stroke="#72756C" />
              <text textAnchor="middle" dy="0.34em" fill="#F2EFE9" fontSize="12">{i + 1}</text>
            </g>
          ))}
        </svg>
      </div>
      <ol aria-label="Directed relationships" className="mt-4 divide-y divide-white/10">
        {relationships.map((edge, i) => (
          <li key={`${edge.from}-${edge.to}-${i}`} className="flex items-baseline gap-3 py-2 text-sm text-[#DAD6CD]">
            <span aria-hidden="true" className="min-w-6 text-right font-mono-tabular text-xs text-[#A8A39B]">{i + 1}</span>
            <span className="min-w-0 break-words">{nodeNames.get(edge.from)} → {nodeNames.get(edge.to)}{edge.label && <span className="text-[#ABA79D]"> · {edge.label}</span>}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export const CausalFlowCard: React.FC<Props> = ({ data, impact, compact = false }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const nodes = data.nodes;
  const [mode, setMode] = useState<'Steps' | 'Map'>('Steps');

  return (
    <section
      className={`w-full max-w-[1320px] mx-auto px-8 sm:px-14 lg:px-20 flex items-center ${
        compact ? 'py-16' : 'min-h-[calc(100vh-148px)] py-8'
      }`}
    >
      <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-20 items-start">
        {/* Left Asymmetric Editorial Title Column */}
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-5 lg:sticky lg:top-28 space-y-6"
        >
          <span className="font-mono-tabular text-[11px] uppercase tracking-[0.24em] text-[#8E8A82]">
            I / Causal
          </span>
          <h2 className="font-cinema text-4xl sm:text-5xl lg:text-[64px] font-normal tracking-[-0.015em] leading-[1.03] text-[#F2EFE9]">
            {data.title}
          </h2>
          {impact && <ScenarioImpactStrip impact={impact} />}
          <div role="group" aria-label="Workflow view" className="inline-flex rounded-full border border-[#F2EFE9]/25 p-1 text-sm">
            {(['Steps', 'Map'] as const).map(view => (
              <button type="button" key={view} aria-pressed={mode === view} onClick={() => setMode(view)}
                className={`cursor-pointer rounded-full px-4 py-1.5 transition-colors focus-visible:outline focus-visible:outline-offset-2 ${mode === view ? 'bg-[#E5E1D8] text-[#171815]' : 'text-[#C4C1B6] hover:text-white'}`}>
                {view}
              </button>
            ))}
          </div>
        </motion.div>

        {/* Right Stepped Editorial Sequence (Zero Boxes, Zero Neon) */}
        {mode === 'Map' ? (
          <div className="min-w-0 lg:col-span-7"><RelationshipMap data={data} /></div>
        ) : (
        <div className="lg:col-span-7 divide-y divide-[#F2EFE9]/10 border-t border-b border-[#F2EFE9]/10">
          {nodes.map((node, idx) => {
            const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;
            const edgeOut = data.edges.find(edge => edge.from === node.id);
            const metricColor =
              node.impact === 'negative'
                ? 'text-[#D95F4E]'
                : node.impact === 'positive'
                  ? 'text-[#5BAE88]'
                  : 'text-[#A8A39B]';

            return (
              <motion.div
                key={node.id}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: isDimmed ? 0.32 : 1, y: 0 }}
                transition={{
                  duration: 0.85,
                  delay: 0.14 * idx,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="py-7 sm:py-8 grid grid-cols-12 gap-4 items-baseline cursor-default select-none transition-opacity duration-300"
              >
                <div className="col-span-2 sm:col-span-1 font-cinema italic text-2xl text-[#6E6B65]">
                  0{idx + 1}
                </div>

                <div className="col-span-10 sm:col-span-7 space-y-1.5">
                  <h3 className="text-lg sm:text-2xl font-normal tracking-[-0.01em] text-[#F2EFE9]">
                    {node.label}
                  </h3>
                  <p className="text-sm text-[#8E8A82] font-light leading-relaxed">
                    {node.detail}
                  </p>
                </div>

                <div className="col-span-10 col-start-3 sm:col-span-4 sm:col-start-auto sm:text-right space-y-1">
                  {node.badge && (
                    <div className={`font-mono-tabular text-xs sm:text-[13px] ${metricColor}`}>
                      {node.badge}
                    </div>
                  )}
                  {edgeOut?.label && idx < nodes.length - 1 && (
                    <div className="font-mono-tabular text-[10px] uppercase tracking-[0.16em] text-[#5C5954]">
                      ↓ {edgeOut.label}
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
        )}
      </div>
    </section>
  );
};
