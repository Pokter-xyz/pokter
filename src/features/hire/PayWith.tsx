import type { ReactNode } from 'react';

import type { PayChoice, PayChoiceState } from '@/lib/hire/pay-choices';
import type { PaySourceId } from '@/lib/hire/pay-with';
import { cn } from '@/lib/ui/cn';

/** Why a choice is out of reach, where its balance does not already say so. */
const OUT: Partial<Record<PayChoiceState, string>> = { fees: 'kept for fees', declined: 'not accepted' };

/**
 * What to pay with: everything Pokter can take here, each with what the
 * wallet holds of it. One choice is shown the same way as several, so the
 * buyer always sees what is about to be spent.
 */
export function PayWith({ choices, value, onChoose, busy, children }: {
  choices: readonly PayChoice[];
  value: PaySourceId;
  onChoose: (source: PaySourceId) => void;
  /** The agent is being asked for a price; a second choice would race the first. */
  busy: boolean;
  /** What choosing this one means. */
  children?: ReactNode;
}) {
  return (
    <>
      <div role="radiogroup" aria-label="Pay with" className="-mx-3 grid grid-cols-[repeat(auto-fill,minmax(7.15rem,1fr))] gap-1">
        {choices.map((choice) => {
          const on = choice.source === value;
          const out = choice.state !== 'ready';
          return (
            <label
              key={choice.source}
              title={choice.name}
              className={cn(
                'flex items-start gap-2.5 rounded-[12px] py-2.5 pl-3 pr-2 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink',
                on && 'bg-sunken',
                out && !on ? 'cursor-default opacity-50' : 'cursor-pointer',
                !on && !out && 'hover:bg-sunken/55',
              )}
            >
              <input type="radio" name="pay-with" value={choice.source} checked={on} disabled={(out && !on) || busy} onChange={() => onChoose(choice.source)} className="mt-[3px] size-[17px] shrink-0 accent-ink outline-none" />
              <span className="min-w-0">
                <span className="block text-[15px] font-medium leading-snug">{choice.symbol}</span>
                {(choice.held !== null || OUT[choice.state]) && (
                  <span className={cn('block truncate text-[12.5px] leading-snug text-ink-3', !OUT[choice.state] && 't-readout')}>
                    {OUT[choice.state] ?? <><span className="sr-only">You have </span>{choice.held}</>}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      {children && <div className="flex flex-col gap-2 text-[12.5px] leading-relaxed text-ink-3">{children}</div>}
    </>
  );
}
