import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import QRCode from 'qrcode';
import { Check, Copy, ExternalLink, Printer, X } from 'lucide-react';
import type { CanvasBoardState } from '../../shared/schema';

interface Props {
  open: boolean;
  board: CanvasBoardState;
  shareUrl: string;
  onClose: () => void;
  onPrintPdf: () => void;
}

export const ShareOnePagerModal: React.FC<Props> = ({ open, board, shareUrl, onClose, onPrintPdf }) => {
  const [qr, setQr] = useState<{ url: string; image: string } | null>(null);
  const qrDataUrl = qr?.url === shareUrl ? qr.image : '';
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !shareUrl) return;
    let current = true;
    QRCode.toDataURL(shareUrl, {
      width: 220,
      margin: 4,
      color: {
        dark: '#0B0B0A',
        light: '#F2EFE9',
      },
    })
      .then(image => { if (current) setQr({ url: shareUrl, image }); })
      .catch(() => { if (current) setQr(null); });
    return () => { current = false; };
  }, [open, shareUrl]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
          onClick={onClose}
          className="no-print fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/75 backdrop-blur-md"
        >
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#111110] border border-[#F2EFE9]/12 p-8 space-y-6"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#F2EFE9]/10 pb-4">
              <h3 className="font-cinema text-3xl text-[#F2EFE9] leading-tight">
                {board.sessionTitle}
              </h3>
              <button
                type="button"
                onClick={onClose}
                className="p-1 text-[#7A766F] hover:text-[#F2EFE9] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {qrDataUrl && (
              <div className="flex justify-center py-2">
                <div className="p-3 bg-[#F2EFE9]">
                  <img src={qrDataUrl} alt="Interactive one-pager QR" className="w-40 h-40" />
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 border-y border-[#F2EFE9]/10 py-3">
              <input
                type="text"
                readOnly
                value={shareUrl}
                className="flex-1 bg-transparent text-xs font-mono-tabular text-[#A8A39B] outline-none truncate"
              />
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#F2EFE9] hover:bg-white text-[#0B0B0A] font-mono-tabular text-[11px] uppercase tracking-[0.14em] transition cursor-pointer shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={onPrintPdf}
                className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[#7A766F] hover:text-[#F2EFE9] transition cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / PDF</span>
              </button>

              <a
                href={shareUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[#5BAE88] hover:text-[#F2EFE9] transition"
              >
                <span>Open</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
