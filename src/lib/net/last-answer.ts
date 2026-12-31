import { withTimeout } from './bounded';

/** How long an answer, or the lack of one, is believed before asking again. */
const ANSWERED_FOR_MS = 10 * 60_000;
const FAILED_FOR_MS = 60_000;
/** Generous on purpose: nobody waits for it, and slow is not the same as down. */
const ASK_TIMEOUT_MS = 30_000;

/**
 * Whether a service answered when last asked, for callers that must not wait
 * to find out.
 *
 * Each call returns what is already known, and asks again in the background
 * once that has aged. A service never asked counts as answering, so a fresh
 * start does not withdraw what it has not tested.
 */
export function lastAnswer({ label, ask, now = Date.now }: { label: string; ask: () => Promise<unknown>; now?: () => number }): () => boolean {
  let known: { at: number; answered: boolean } | null = null;
  let asking = false;

  const settle = (answered: boolean, why?: unknown) => {
    if (known?.answered !== answered && (known || !answered)) {
      console.warn(`[${label}] ${answered ? 'answering again' : `not answering: ${why instanceof Error ? why.message : String(why)}`}`);
    }
    known = { at: now(), answered };
    asking = false;
  };

  return () => {
    const stale = !known || now() - known.at >= (known.answered ? ANSWERED_FOR_MS : FAILED_FOR_MS);
    if (stale && !asking) {
      asking = true;
      /* `ask` runs inside the promise, so one that throws at once is a failure too. */
      withTimeout(Promise.resolve().then(ask), label, ASK_TIMEOUT_MS).then(() => settle(true), (error: unknown) => settle(false, error));
    }
    return known?.answered ?? true;
  };
}
