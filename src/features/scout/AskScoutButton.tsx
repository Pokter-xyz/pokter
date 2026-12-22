'use client';

import { cn } from '@/lib/ui/cn';

import { openScout } from './open';
import { ScoutFigure } from './ScoutFigure';

/**
 * "Ask Scout about this agent", first in the row of actions under its name.
 *
 * It leads the row because that is where a newcomer stops: the builder's
 * own words, then a page of evidence in Pokter's vocabulary.
 * Scout reads that evidence back in plain words. It explains only what
 * Pokter already holds, so asking never contacts the agent.
 */
export function AskScoutButton({ chainId, tokenId, name, className }: { chainId: 56 | 97; tokenId: string; name: string; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => openScout({ about: { chainId, tokenId, name }, ask: `Explain ${name} in simple terms: what it does, what Pokter’s checks show, and what hiring it would involve.` })}
      className={cn(
        'group inline-flex h-9 items-center gap-2 rounded-full border border-rule-strong bg-raised pl-2.5 pr-3.5 text-[13.5px] font-medium text-ink transition-colors hover:border-ink',
        className,
      )}
    >
      <ScoutFigure size={30} near={240} />
      {/* Two words on a phone, so the whole row stays on one line; the full name is still read out. */}
      <span>
        Ask Scout<span className="max-sm:sr-only"> about this agent</span>
      </span>
    </button>
  );
}
