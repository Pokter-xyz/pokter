/**
 * Reloads a page whose files are gone, at most once every few minutes, and
 * only when a reload can help and cannot hide a payment.
 */

const RELOADED_AT = 'pokter:reloaded-at';
/** A file still missing this soon after a reload is not fixed by reloading. */
const AGAIN_AFTER_MS = 5 * 60_000;
/** The server is out of reach for some seconds while a release starts. */
const TRIES = 10;
const BETWEEN_TRIES_MS = 3_000;

export type ReloadOutcome =
  | 'reloading'
  /** Reloaded moments ago, or this browser cannot remember whether it did. */
  | 'reloaded-already'
  /** A hire is being paid in this browser. */
  | 'paying'
  | 'unreachable'
  /** The visitor left the page first. */
  | 'left';

export interface ReloadPage {
  storage: () => Pick<Storage, 'getItem' | 'setItem'>;
  now: () => number;
  serverAnswers: () => Promise<boolean>;
  paying: () => Promise<boolean>;
  wait: (ms: number) => Promise<void>;
  left: () => boolean;
  reload: () => void;
}

export async function reloadOnce(page: ReloadPage): Promise<ReloadOutcome> {
  if (reloadedJustNow(page)) return 'reloaded-already';
  for (let tries = 1; !(await page.serverAnswers()); tries += 1) {
    if (page.left()) return 'left';
    if (tries === TRIES) return 'unreachable';
    await page.wait(BETWEEN_TRIES_MS);
  }
  if (await page.paying()) return 'paying';
  if (page.left()) return 'left';
  if (!remember(page)) return 'reloaded-already';
  page.reload();
  return 'reloading';
}

function reloadedJustNow({ storage, now }: ReloadPage): boolean {
  try {
    const at = Number(storage().getItem(RELOADED_AT) ?? 0);
    return at > 0 && now() - at < AGAIN_AFTER_MS;
  } catch {
    return true;
  }
}

/** Written before the reload: a reload that is not remembered could repeat for ever. */
function remember({ storage, now }: ReloadPage): boolean {
  try {
    storage().setItem(RELOADED_AT, String(now()));
    return true;
  } catch {
    return false;
  }
}

/** This tab's own page. `left` says whether the visitor has moved on since. */
export function thisPage(left: () => boolean, paying: () => Promise<boolean>): ReloadPage {
  return {
    storage: () => window.sessionStorage,
    now: () => Date.now(),
    // HEAD passes the service worker by, so an answer is the server's own.
    serverAnswers: () => fetch('/robots.txt', { method: 'HEAD', cache: 'no-store' }).then((answer) => answer.ok, () => false),
    paying,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    left,
    reload: () => window.location.reload(),
  };
}
