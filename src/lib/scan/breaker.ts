/**
 * Stop asking a registry that has already said no.
 *
 * The timeout above this one bounds a single slow read. It does nothing
 * about many fast failures, which is the other way this dependency takes
 * the site down: a catalogue render fans out to hundreds of reads, and when
 * every one of them fails in a fifth of a second the page still waits for
 * all of them. On 8 December 2026 that was a 38-second home page against an
 * upstream answering in 216ms — the registry was not slow, there were just
 * a great many ways to ask it.
 *
 * So the first few failures are paid for and the rest are not: once the
 * registry has failed `failuresBeforeOpen` times in a row the breaker opens
 * and every later call is refused without leaving the machine, until
 * `coolOffMs` has passed and ONE call is let through to find out whether it
 * is back. A success at any point closes it.
 *
 * That one is literal. Letting the cool-off simply lapse was not enough:
 * these reads run in parallel, so a whole wave reached the check before any
 * of them had failed, and a render that happened to begin on the lapse paid
 * the full price again — measured at 21s and 28s against 5s for the renders
 * that did not. While a probe is out every other call is still refused.
 *
 * Pure, with the clock injected, so its behaviour can be tested without
 * sleeping or a network.
 */

export interface Breaker {
  /** Whether to refuse this call without making it. */
  blocked(): boolean;
  succeeded(): void;
  failed(): void;
  /** For logging the state change only; never a decision. */
  readonly state: () => 'closed' | 'open';
}

export interface BreakerOptions {
  failuresBeforeOpen?: number;
  coolOffMs?: number;
  now?: () => number;
}

export function createBreaker({ failuresBeforeOpen = 5, coolOffMs = 60_000, now = Date.now }: BreakerOptions = {}): Breaker {
  let failures = 0;
  let openedAt: number | null = null;
  let probing = false;

  return {
    blocked() {
      if (openedAt === null) return false;
      if (probing) return true;
      if (now() - openedAt < coolOffMs) return true;
      /* Cool-off over: exactly one call goes out, and everything else waits on what it finds. */
      probing = true;
      return false;
    },

    succeeded() {
      failures = 0;
      openedAt = null;
      probing = false;
    },

    failed() {
      probing = false;
      failures += 1;
      /* A probe that failed re-opens the breaker on the spot, rather than spending another round. */
      if (failures >= failuresBeforeOpen) openedAt = now();
    },

    state: () => (openedAt === null ? 'closed' : 'open'),
  };
}
