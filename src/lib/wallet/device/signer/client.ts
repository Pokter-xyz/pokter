import type { Hex } from 'viem';

import { Refused, WindowClosed } from '../errors';
import { SIGNER_ORIGIN } from './origin';
import { fromWire, HEARD, readOpened, readReply, wrap, type Ask, type OpenedWallet } from './protocol';

/*
 * The site's side of the signing page: opens it in a window of its own, asks
 * one thing and waits for the answer.
 *
 * A window, not a frame: this page could draw over a frame, and what it says
 * would no longer be what is signed.
 *
 * On a phone the window covers this page, and the browser may pause this page
 * or load it again meanwhile. So a closed window counts only once this page is
 * back in view, and a wallet made while it was away is still taken (`late`).
 */

export interface SigningStep {
  /** `press`: the browser wants a tap before it opens a window. `open`: the window is up. */
  stage: 'press' | 'open';
  ask: Ask;
  /** Opens the window, or brings it forward. */
  show: () => void;
  cancel: () => void;
}

type SigningWindow = Pick<Window, 'closed' | 'close' | 'focus' | 'postMessage'>;

export interface SignerPage {
  origin: string;
  open: (url: string) => SigningWindow | null;
  listen: (heard: (event: { origin: string; source: unknown; data: unknown }) => void) => () => void;
  /** Whether the person can see this page. */
  visible: () => boolean;
  /** Whether a wallet was asked for and not answered. Outlives a reload. */
  awaiting: { get: () => boolean; set: (waiting: boolean) => void };
}

const LOOK_EVERY_MS = 250;
/** How long after the window closes its last message may still arrive. */
const LAST_WORD_MS = 1_500;

export function createSignerClient(page: SignerPage) {
  let step: SigningStep | null = null;
  let last: Promise<unknown> = Promise.resolve();
  let unfinished = 0;
  /* A page can hold two wallet areas, the header's and its own. The first says where to look; the others stay blank. */
  let screens: ((step: SigningStep | null) => void)[] = [];
  const show = (next: SigningStep | null) => {
    step = next;
    screens.forEach((screen, index) => screen(index === 0 ? step : null));
  };

  const heard = (from: unknown) => (from as SigningWindow | null)?.postMessage(wrap(HEARD), { targetOrigin: page.origin });

  function run(ask: Ask, own?: (step: SigningStep | null) => void): Promise<unknown> {
    const tell = own ?? show;
    return new Promise((resolve, reject) => {
      let signing: SigningWindow | null = null;
      let ready = false;
      let sentHash: Hex | null = null;
      let closedAt = 0;
      let cancelled = false;
      const forWallet = ask.kind === 'create' || ask.kind === 'open';
      if (forWallet) page.awaiting.set(true);

      const end = (settle: () => void) => {
        clearInterval(looking);
        silence();
        tell(null);
        settle();
      };
      const answered = (settle: () => void) => {
        if (forWallet) page.awaiting.set(false);
        end(settle);
      };
      const opened = () => {
        if (signing && !signing.closed) return signing.focus();
        signing = page.open(`${page.origin}/`);
        closedAt = 0;
        tell({ stage: signing ? 'open' : 'press', ask, show: opened, cancel });
      };
      const cancel = () => {
        cancelled = true;
        if (!signing) return answered(() => reject(new Refused()));
        signing.close();
        tell(null);
      };

      const silence = page.listen(({ origin, source, data }) => {
        /* A browser can forget which window spoke once that window is gone. */
        if (origin !== page.origin || !signing || (source !== signing && !(source === null && signing.closed))) return;
        const reply = readReply(data);
        /* A window left open from an earlier ask repeats that answer until it has loaded again. */
        if (reply?.kind === 'ready') ready = true;
        if (!ready) return;
        /* Asked again only if the page reloaded before it signed, so nothing can be paid twice. */
        if (reply?.kind === 'ready' && !sentHash) signing.postMessage(wrap(ask), { targetOrigin: page.origin });
        if (reply?.kind === 'sending') sentHash = reply.hash;
        if (reply?.kind !== 'done' && reply?.kind !== 'failed') return;
        heard(source);
        answered(() => (reply.kind === 'done' ? resolve(reply.result) : reject(fromWire(reply.error))));
      });

      const looking = setInterval(() => {
        if (!signing?.closed || !page.visible()) return;
        closedAt ||= Date.now();
        if (Date.now() - closedAt < LAST_WORD_MS) return;
        /* Closed after it began sending: the hash is the answer, and the chain says the rest. */
        const hash = sentHash;
        if (hash) return end(() => resolve(ask.kind === 'sign' && ask.method === 'wallet_sendCalls' ? { id: hash } : hash));
        if (cancelled) return answered(() => reject(new Refused()));
        end(() => reject(new WindowClosed()));
      }, LOOK_EVERY_MS);

      opened();
    });
  }

  return {
    /** One at a time: a second ask waits for the first to end. `own` is told where the person is, in place of the shared screen. */
    ask(ask: Ask, own?: (step: SigningStep | null) => void): Promise<unknown> {
      const turn = unfinished ? last.then(() => run(ask, own)) : run(ask, own);
      unfinished += 1;
      last = turn.catch(() => undefined).then(() => void (unfinished -= 1));
      return turn;
    },
    /** Whether a wallet was asked for on the signing page and this page never heard back. */
    unanswered: () => unfinished === 0 && page.awaiting.get(),
    /** Takes a wallet made or opened after this page stopped waiting for it, or was loaded again. */
    late(take: (wallet: OpenedWallet) => void): () => void {
      return page.listen(({ origin, source, data }) => {
        if (origin !== page.origin || unfinished || !page.awaiting.get()) return;
        const reply = readReply(data);
        if (reply?.kind !== 'done' && reply?.kind !== 'failed') return;
        page.awaiting.set(false);
        heard(source);
        if (reply.kind === 'done') take(readOpened(reply.result));
      });
    },
    /** Where the person is with the signing page, for the sheet that says so. */
    watch(screen: (step: SigningStep | null) => void): () => void {
      screens = [...screens, screen];
      show(step);
      return () => {
        screens = screens.filter((one) => one !== screen);
        show(step);
      };
    },
  };
}

const AWAITING = 'pokter.signing-page.awaiting';
/** Kept for the tab. A browser that refuses storage only loses the help after a reload. */
const awaiting = {
  get: () => {
    try {
      return sessionStorage.getItem(AWAITING) !== null;
    } catch {
      return false;
    }
  },
  set: (waiting: boolean) => {
    try {
      if (waiting) sessionStorage.setItem(AWAITING, '1');
      else sessionStorage.removeItem(AWAITING);
    } catch {
      /* As above. */
    }
  },
};

const WIDE = { width: 880, height: 600 };

/** Over the middle of this page, and wide enough for the signing page's two halves. Phones open a tab whatever this says. */
function features(): string {
  const width = Math.min(WIDE.width, window.screen.availWidth);
  const height = Math.min(WIDE.height, window.screen.availHeight);
  const left = Math.round(window.screenX + (window.outerWidth - width) / 2);
  const top = Math.round(window.screenY + (window.outerHeight - height) / 2);
  return `popup,width=${width},height=${height},left=${left},top=${top}`;
}

let client: ReturnType<typeof createSignerClient> | null = null;

export function signerClient() {
  if (!SIGNER_ORIGIN) throw new Error('This site has no signing page.');
  client ??= createSignerClient({
    origin: SIGNER_ORIGIN,
    open: (url) => window.open(url, 'pokter-sign', features()),
    listen: (heard) => {
      window.addEventListener('message', heard);
      return () => window.removeEventListener('message', heard);
    },
    visible: () => document.visibilityState === 'visible',
    awaiting,
  });
  return client;
}
