import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Mic, Share2 } from 'lucide-react';

export interface StageCue {
  id: string;
  utterance: string;
}

export const DEMO_FILM_CUES: StageCue[] = [
  {
    id: 'line-1',
    utterance: 'Let’s unpack why our Singapore pop-up coffee stall loses money on rainy days.',
  },
  {
    id: 'line-2',
    utterance:
      'Daily rent is $180, we sell 95 cups at $6.50, ingredients cost $2.10, plus 9% GST.',
  },
  {
    id: 'line-3',
    utterance:
      'What if we raise oat latte by $1 and compare real pop-up rentals around Pasir Panjang?',
  },
  {
    id: 'line-4',
    utterance: 'Now push daily volume to 120 cups and show the final verdict.',
  },
];

interface Props {
  isMicOn: boolean;
  isAutoPlaying: boolean;
  autoWaitMs: number | null;
  currentStepIndex: number;
  spokenLine: string;
  hasCards: boolean;
  onToggleDemo: () => void;
  onToggleMic: () => void;
  voiceStatus?: string;
  onImportRecording?: (file: File) => void;
  onFreezeBoard: () => void;
}

export const FloatingVoiceDock: React.FC<Props> = ({
  isMicOn,
  isAutoPlaying,
  autoWaitMs,
  currentStepIndex,
  spokenLine,
  hasCards,
  onToggleDemo,
  onToggleMic,
  voiceStatus,
  onImportRecording,
  onFreezeBoard,
}) => {
  return (
    <div className="no-print fixed bottom-0 left-0 right-0 z-40 pointer-events-none flex flex-col items-center">
      {/* Pure Cinema Spoken Dialogue Line Only — Zero AI Loading Subtitles */}
      <AnimatePresence mode="wait">
        {spokenLine && (
          <motion.div
            key="live-caption"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            className="mb-5 max-w-2xl px-8 text-center"
          >
            <p className="font-cinema italic text-xl sm:text-2xl text-[#F2EFE9]/90 leading-snug">
              “{spokenLine}”
            </p>
            {autoWaitMs && isAutoPlaying && (
              <div className="mx-auto mt-2.5 w-24 h-px bg-[#F2EFE9]/12 overflow-hidden">
                <div
                  key={`${currentStepIndex}-${autoWaitMs}`}
                  style={{ animationDuration: `${autoWaitMs}ms` }}
                  className="animate-caption-progress h-full bg-[#F2EFE9]/60"
                />
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {voiceStatus && (
        <p role="status" aria-live="polite" className="px-6 text-center text-xs text-[#c6c2bb]">{voiceStatus}</p>
      )}

      {/* Borderless Bottom Cinema Controls */}
      <div className="pointer-events-auto w-full max-w-[1380px] mx-auto px-8 sm:px-14 lg:px-20 pb-7 pt-2 flex items-center justify-between">
        <div className="flex items-center gap-5">
        <button
          type="button"
          onClick={onToggleMic}
          aria-pressed={isMicOn}
          className={`inline-flex items-center gap-2.5 font-mono-tabular text-[11px] uppercase tracking-[0.2em] transition cursor-pointer ${
            isMicOn ? 'text-[#D95F4E]' : 'text-[#7A766F] hover:text-[#F2EFE9]'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full transition-colors ${
              isMicOn ? 'bg-[#D95F4E] animate-pulse' : 'bg-[#F2EFE9]/35'
            }`}
          />
          <Mic className="w-3.5 h-3.5" />
          <span>{isMicOn ? 'Listening' : 'Speak'}</span>
        </button>

        {onImportRecording && (
          <label className="font-mono-tabular text-[10px] uppercase tracking-[0.12em] text-[#a39e96] hover:text-white cursor-pointer focus-within:outline">
            Open audio
            <input
              type="file"
              accept="audio/*"
              aria-label="Open audio recording"
              className="sr-only"
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                if (file) onImportRecording(file);
                event.currentTarget.value = '';
              }}
            />
          </label>
        )}
        </div>

        {/* Right: Single Minimal Dot Demo Trigger + Optional Share */}
        <div className="flex items-center gap-6">
          {hasCards && (
            <button
              type="button"
              onClick={onFreezeBoard}
              className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] uppercase tracking-[0.18em] text-[#7A766F] hover:text-[#F2EFE9] transition cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>
          )}

          {/* The Single Tactile Little Dot Button — Press Once to Start Demo Immediately */}
          <button
            type="button"
            onClick={onToggleDemo}
            title={isAutoPlaying ? 'Pause demo' : 'Start demo'}
            aria-label={isAutoPlaying ? 'Pause demo' : 'Start demo'}
            className="group inline-flex items-center gap-2.5 cursor-pointer"
          >
            <span className="font-mono-tabular text-[10.5px] uppercase tracking-[0.2em] text-[#6E6B65] group-hover:text-[#F2EFE9] transition">
              {isAutoPlaying ? 'Playing' : 'Demo'}
            </span>
            <span
              className={`relative w-8 h-8 rounded-full border flex items-center justify-center transition-all duration-300 ${
                isAutoPlaying
                  ? 'border-[#F2EFE9]/70 bg-[#F2EFE9]/10'
                  : 'border-[#F2EFE9]/25 group-hover:border-[#F2EFE9]/80'
              }`}
            >
              <span
                className={`rounded-full transition-all duration-300 ${
                  isAutoPlaying
                    ? 'w-2 h-2 bg-[#5BAE88] animate-pulse'
                    : 'w-2 h-2 bg-[#F2EFE9] group-hover:scale-125'
                }`}
              />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
