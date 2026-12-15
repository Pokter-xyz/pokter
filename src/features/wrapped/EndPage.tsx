'use client';

import type { ReactNode } from 'react';

import { cn } from '@/lib/ui/cn';

import { SHARE_TONES, type ShareTone } from './cards/deck';
import { SHEET, TONES } from './cards/kit';
import { ShareActions, type ShareTarget } from './ShareSheet';

const NAMES: Record<ShareTone, string> = { teal: 'Teal', signal: 'Yellow', indigo: 'Indigo', rust: 'Rust', sky: 'Sky', paper: 'Paper', band: 'Graphite' };

/**
 * Where the set ends: the one card that holds the whole year, on the ground
 * the visitor picks for it, and the ways to send it.
 *
 * One card rather than all of them, because every other card can already be
 * shared from where it is read, and a page of nine is a choice nobody came
 * to make. The colour is the choice worth offering: it is what makes a card
 * somebody posts look like theirs.
 */
export function EndPage({
  children,
  width,
  height,
  ground,
  onGround,
  target,
}: {
  /** The year card, drawn on the chosen ground. */
  children: ReactNode;
  /** The room there is, which the card is fitted to. */
  width: number;
  height: number;
  ground: ShareTone;
  onGround: (tone: ShareTone) => void;
  target: ShareTarget;
}) {
  /* Beside the actions where there is room for both, above them where there is not. */
  const wide = width >= 760;
  const scale = wide ? Math.min((height - 8) / SHEET.height, (width - 440) / SHEET.width, 0.5) : Math.min((width - 16) / SHEET.width, 0.34);

  return (
    <div className={cn('flex w-full items-center justify-center gap-x-12 gap-y-6 py-1', wide ? 'h-full flex-row' : 'flex-col')}>
      <div className="relative shrink-0 overflow-hidden shadow-[0_30px_80px_-20px_rgb(0_0_0/0.8),0_0_0_1px_rgb(238_236_229/0.1)]" style={{ width: SHEET.width * scale, height: SHEET.height * scale, borderRadius: 44 * scale }}>
        <div style={{ width: SHEET.width, height: SHEET.height, transform: `scale(${scale})`, transformOrigin: 'top left' }}>{children}</div>
      </div>

      <div className="flex w-full max-w-[24rem] flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-[clamp(1.7rem,5vw,2.3rem)] font-[650] leading-none tracking-[-0.03em] [font-stretch:80%]">Make it yours.</h2>
          <p className="text-[14px] text-[var(--band-ink-2)]">Pick a colour, then save or share the card.</p>
        </div>

        <div role="radiogroup" aria-label="Card colour" className="flex flex-wrap gap-2.5">
          {SHARE_TONES.map((tone) => (
            <button
              key={tone}
              type="button"
              role="radio"
              aria-checked={tone === ground}
              aria-label={NAMES[tone]}
              title={NAMES[tone]}
              onClick={() => onGround(tone)}
              className={cn(
                'size-9 rounded-full border border-[rgb(238_236_229/0.25)] transition-transform hover:scale-110',
                tone === ground && 'scale-110 shadow-[0_0_0_2px_#09090a,0_0_0_4px_var(--signal)]',
              )}
              style={{ backgroundColor: TONES[tone].ground }}
            />
          ))}
        </div>

        <ShareActions {...target} />
      </div>
    </div>
  );
}
