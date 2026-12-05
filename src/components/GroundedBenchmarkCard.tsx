import React from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import type { GroundedBenchmarkData } from '../../shared/schema';

interface Props {
  data: GroundedBenchmarkData;
  compact?: boolean;
}

export const GroundedBenchmarkCard: React.FC<Props> = ({ data, compact = false }) => {
  return (
    <section
      className={`w-full max-w-[1320px] mx-auto px-8 sm:px-14 lg:px-20 flex flex-col justify-center ${
        compact ? 'py-16 gap-10' : 'min-h-[calc(100vh-148px)] py-8 gap-12'
      }`}
    >
      {/* Clean Editorial Title (Zero Subtitle) */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
        className="space-y-3 max-w-3xl"
      >
        <span className="font-mono-tabular text-[11px] uppercase tracking-[0.24em] text-[#8E8A82]">
          {data.groundedBy === 'illustrative' ? 'III / Scenario comparison' : 'III / Market evidence'}
        </span>
        <h2 className="font-cinema text-4xl sm:text-5xl lg:text-[60px] font-normal tracking-[-0.015em] leading-[1.04] text-[#F2EFE9]">
          {data.title}
        </h2>
      </motion.div>

      {/* Pure Hairline Swiss Ledger */}
      <div className="w-full overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#F2EFE9]/15 font-mono-tabular text-[10.5px] uppercase tracking-[0.18em] text-[#6E6B65]">
              {data.columns.map((col) => (
                <th
                  key={col.key}
                  className={`py-4 px-2 font-normal ${
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                        ? 'text-center'
                        : 'text-left'
                  }`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row, rIdx) => {
              const isHighlight = Boolean(row.highlight);
              const isWarning = row.sentiment === 'warning';

              return (
                <motion.tr
                  key={row.id}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.75, delay: 0.1 * rIdx, ease: [0.16, 1, 0.3, 1] }}
                  className="border-b border-[#F2EFE9]/10 hover:bg-[#F2EFE9]/[0.02] transition-colors"
                >
                  {data.columns.map((col, cIdx) => (
                    <td
                      key={col.key}
                      className={`py-6 px-2 align-middle ${
                        col.align === 'right'
                          ? 'text-right font-mono-tabular text-base sm:text-lg text-[#F2EFE9]'
                          : col.align === 'center'
                            ? 'text-center text-sm'
                            : 'text-left'
                      }`}
                    >
                      <div
                        className={`flex items-center gap-3.5 ${
                          col.align === 'right'
                            ? 'justify-end'
                            : col.align === 'center'
                              ? 'justify-center'
                              : 'justify-start'
                        }`}
                      >
                        {cIdx === 0 && (
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isHighlight
                                ? 'bg-[#5BAE88]'
                                : isWarning
                                  ? 'bg-[#D95F4E]'
                                  : 'bg-[#3D3B38]'
                            }`}
                          />
                        )}
                        <span
                          className={
                            cIdx === 0
                              ? 'text-base sm:text-xl font-normal text-[#F2EFE9]'
                              : 'text-sm text-[#8E8A82] font-light'
                          }
                        >
                          {row.cells[col.key] || '—'}
                        </span>
                      </div>
                    </td>
                  ))}
                </motion.tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Quiet Citation Footer */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
        <p className="text-sm text-[#A8A39B] font-light max-w-xl">{data.takeaway}</p>

        <div className="flex flex-wrap items-center gap-5 shrink-0">
          {data.citations.filter(cite => /^https?:\/\//i.test(cite.url)).map((cite, idx) => (
            <a
              key={`${cite.url}-${idx}`}
              href={cite.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono-tabular text-[11px] text-[#6E6B65] hover:text-[#F2EFE9] transition"
              title={cite.title}
            >
              <span>{cite.domain}</span>
              <ArrowUpRight className="w-3 h-3" />
            </a>
          ))}
        </div>
      </div>
    </section>
  );
};
