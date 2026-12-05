import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import type { TelemetryTrace } from '../../shared/schema';

interface Props {
  open: boolean;
  traces: TelemetryTrace[];
  onClose: () => void;
}

export const TraceDrawer: React.FC<Props> = ({ open, traces, onClose }) => {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          onClick={onClose}
          className="no-print fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
        >
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#111110] border-l border-[#F2EFE9]/10 h-full p-8 flex flex-col justify-between overflow-y-auto"
          >
            <div className="space-y-6">
              <div className="flex items-center justify-between border-b border-[#F2EFE9]/10 pb-4">
                <h3 className="font-mono-tabular text-[11px] uppercase tracking-[0.22em] text-[#F2EFE9]">
                  Execution Trace
                </h3>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1 text-[#7A766F] hover:text-[#F2EFE9] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {traces.length === 0 ? (
                <div className="text-xs text-[#6E6B65] py-16 text-center font-light">
                  No spans recorded yet.
                </div>
              ) : (
                <div className="divide-y divide-[#F2EFE9]/10">
                  {[...traces].reverse().map((t) => (
                    <div key={t.id} className="py-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-tabular text-xs text-[#F2EFE9]">{t.model}</span>
                        <span className="font-mono-tabular text-[11px] text-[#7A766F]">
                          {t.durationMs}ms
                        </span>
                      </div>
                      <div className="text-xs text-[#8E8A82] font-light leading-relaxed">
                        {t.detail}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-[#F2EFE9]/10 font-mono-tabular text-[10px] uppercase tracking-[0.18em] text-[#5C5954] flex items-center justify-between">
              <span>Execution history</span>
              <span>SpeakCanvas</span>
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
