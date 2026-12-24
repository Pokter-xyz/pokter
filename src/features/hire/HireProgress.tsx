'use client';

import { useEffect, useState } from 'react';

import type { ProgressStep } from '@/lib/hire/progress-steps';
import { cn } from '@/lib/ui/cn';
import { Spinner } from '@/ui/Button';
import { Icon } from '@/ui/icons';

/** The steps that wait on the buyer's wallet. */
const WALLET_PROMPTS = new Set(['swapping', 'creating', 'registering', 'budgeting', 'approving', 'funding']);
/** How long one wallet step may take before the page says what it is waiting for. */
const WALLET_STEP_PATIENCE_MS = 20_000;

/**
 * Whether the current wallet step has been waiting longer than a prompt
 * usually takes. Resets whenever the step changes.
 */
export function useWaitingOnWallet(step: string | null): boolean {
  const [late, setLate] = useState<string | null>(null);
  useEffect(() => {
    if (!step || !WALLET_PROMPTS.has(step)) return;
    const timer = setTimeout(() => setLate(step), WALLET_STEP_PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [step]);
  return late !== null && late === step;
}

/** Where a payment has got to, step by step, as the wallet and the chain report it. */
export function Progress({ steps, current }: { steps: ProgressStep[]; current: string }) {
  const index = steps.findIndex((s) => s.id === current);
  return (
    <ol className="flex flex-col" aria-live="polite">
      {steps.map((s, i) => {
        const done = i < index;
        const now = i === index;
        return (
          <li key={s.id} className="grid grid-cols-[24px_minmax(0,1fr)] gap-3 pb-4 last:pb-0">
            <span className="relative flex justify-center">
              <span className={cn('z-10 grid size-6 place-items-center rounded-full border text-[11px]', done ? 'border-ok bg-ok text-paper' : now ? 'border-ink bg-raised text-ink' : 'border-rule-strong bg-raised text-ink-3')}>
                {done ? <Icon.Check size={13} /> : now ? <Spinner size={12} /> : i + 1}
              </span>
              {i < steps.length - 1 && <span className={cn('absolute top-6 h-[calc(100%-8px)] w-px', done ? 'bg-ok' : 'bg-rule')} aria-hidden />}
            </span>
            <span className="flex flex-col pt-0.5">
              <span className={cn('text-sm', now ? 'font-semibold text-ink' : done ? 'text-ink-2' : 'text-ink-3')}>{s.label}</span>
              {now && s.hint && <span className="text-[12.5px] text-ink-3">{s.hint}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
