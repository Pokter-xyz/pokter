'use client';

import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';

export interface ShareTarget {
  imageUrl: string;
  fileName: string;
  text: string;
  url: string;
}

const ROW =
  'flex w-full items-center justify-between gap-4 rounded-[12px] border border-[rgb(238_236_229/0.14)] px-4 py-3.5 text-left text-[15px] font-medium text-[var(--band-ink)] transition-colors hover:border-signal hover:bg-[rgb(238_236_229/0.05)]';
const HINT = 't-readout text-[11.5px] font-normal text-[var(--band-ink-2)]';

/**
 * The ways a card leaves the page.
 *
 * The image is the post, so saving it comes first and the link second. On
 * a phone the card can go straight to the system's share sheet as a file;
 * that needs the image in hand at the moment of the tap, so it is fetched
 * as soon as a card is chosen rather than when the button is pressed — and
 * only where the system takes files at all.
 */
export function ShareActions({ imageUrl, fileName, text, url }: ShareTarget) {
  const [ready, setReady] = useState<{ from: string; file: File } | null>(null);
  const [copied, setCopied] = useState(false);
  /* A file fetched for the card chosen before this one is not this card's. */
  const file = ready?.from === imageUrl ? ready.file : null;

  useEffect(() => {
    if (typeof navigator.canShare !== 'function' || !navigator.canShare({ files: [new File([], fileName, { type: 'image/png' })] })) return;
    let live = true;
    fetch(imageUrl)
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(String(response.status)))))
      .then((blob) => {
        if (live) setReady({ from: imageUrl, file: new File([blob], fileName, { type: 'image/png' }) });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [imageUrl, fileName]);

  const copy = async () => {
    await navigator.clipboard.writeText(url).catch(() => undefined);
    setCopied(true);
  };

  return (
    <div className="flex flex-col gap-2">
      {file && (
        <button type="button" className={ROW} onClick={() => void navigator.share({ files: [file], text: `${text} ${url}` }).catch(() => undefined)}>
          <span className="shrink-0">Share the image</span>
          <span className={HINT}>to any app</span>
        </button>
      )}
      <a className={ROW} href={`${imageUrl}${imageUrl.includes('?') ? '&' : '?'}download`} download={fileName}>
        <span className="shrink-0">Save the image</span>
        <span className={HINT}>PNG · 1080 × 1350</span>
      </a>
      <a className={ROW} href={`https://x.com/intent/post?${new URLSearchParams({ text, url })}`} target="_blank" rel="noreferrer noopener">
        <span className="shrink-0">Post on X</span>
        <span className={HINT}>attach the saved image</span>
      </a>
      <button type="button" className={ROW} onClick={() => void copy()}>
        <span className="shrink-0">{copied ? 'Link copied' : 'Copy the link'}</span>
        <span className={`${HINT} min-w-0 truncate`}>{url.replace(/^https?:\/\//, '')}</span>
      </button>
    </div>
  );
}

/** The same actions for the card on screen, over the page, from the Share button. */
export function ShareSheet({ cardTitle, onClose, ...target }: ShareTarget & { cardTitle: string; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panel.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  return (
    <div className="absolute inset-0 z-40 flex items-end justify-center sm:items-center" role="presentation">
      <motion.button
        type="button"
        aria-label="Close"
        className="absolute inset-0 cursor-default bg-[rgb(0_0_0/0.6)] backdrop-blur-[3px]"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Share this card"
        tabIndex={-1}
        className="relative w-full max-w-[26rem] rounded-t-[20px] border border-[rgb(238_236_229/0.14)] bg-[#17181b] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] outline-none sm:rounded-[20px]"
        initial={{ opacity: 0, y: 28 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 28 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="mb-4 flex items-baseline justify-between gap-4">
          <span className="text-[17px] font-semibold tracking-[-0.01em] text-[var(--band-ink)]">Share this card</span>
          <span className={HINT}>{cardTitle}</span>
        </div>
        <ShareActions {...target} />
      </motion.div>
    </div>
  );
}
