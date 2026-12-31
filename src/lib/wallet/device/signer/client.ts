import type { Hex } from 'viem';

import { Refused } from '../errors';
import { SIGNER_ORIGIN } from './origin';
import { fromWire, readReply, wrap, type Ask } from './protocol';

/*
 * The site's side of the signing page: opens it in a window of its own, asks
 * one thing and waits for the answer.
 *
 * A window, not a frame: this page could draw over a frame, and what it says
 * would no longer be what is signed.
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
}

const LOOK_EVERY_MS = 250;
/** How long after the window closes its last message may still arrive. */
const LAST_WORD_MS = 1_000;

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

  function run(ask: Ask): Promise<unknown> {
    return new Promise((resolve, reject) => {
      let signing: SigningWindow | null = null;
      let sentHash: Hex | null = null;
      let closedAt = 0;

      const end = (settle: () => void) => {
        clearInterval(looking);
        silence();
        show(null);
        settle();
      };
      const opened = () => {
        if (signing && !signing.closed) return signing.focus();
        signing = page.open(`${page.origin}/`);
        closedAt = 0;
        show({ stage: signing ? 'open' : 'press', ask, show: opened, cancel });
      };
      const cancel = () => (signing ? signing.close() : end(() => reject(new Refused())));

      const silence = page.listen(({ origin, source, data }) => {
        if (origin !== page.origin || !signing || source !== signing) return;
        const reply = readReply(data);
        /* Asked again only if the page reloaded before it signed, so nothing can be paid twice. */
        if (reply?.kind === 'ready' && !sentHash) signing.postMessage(wrap(ask), { targetOrigin: page.origin });
        if (reply?.kind === 'sending') sentHash = reply.hash;
        if (reply?.kind === 'done') end(() => resolve(reply.result));
        if (reply?.kind === 'failed') end(() => reject(fromWire(reply.error)));
      });

      const looking = setInterval(() => {
        if (!signing?.closed) return;
        closedAt ||= Date.now();
        if (Date.now() - closedAt < LAST_WORD_MS) return;
        /* Closed after it began sending: the hash is the answer, and the chain says the rest. */
        const hash = sentHash;
        end(() => (hash ? resolve(ask.kind === 'sign' && ask.method === 'wallet_sendCalls' ? { id: hash } : hash) : reject(new Refused())));
      }, LOOK_EVERY_MS);

      opened();
    });
  }

  return {
    /** One at a time: a second ask waits for the first to end. */
    ask(ask: Ask): Promise<unknown> {
      const turn = unfinished ? last.then(() => run(ask)) : run(ask);
      unfinished += 1;
      last = turn.catch(() => undefined).then(() => void (unfinished -= 1));
      return turn;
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

const FEATURES = 'popup,width=440,height=720';

let client: ReturnType<typeof createSignerClient> | null = null;

export function signerClient() {
  if (!SIGNER_ORIGIN) throw new Error('This site has no signing page.');
  client ??= createSignerClient({
    origin: SIGNER_ORIGIN,
    open: (url) => window.open(url, 'pokter-sign', FEATURES),
    listen: (heard) => {
      window.addEventListener('message', heard);
      return () => window.removeEventListener('message', heard);
    },
  });
  return client;
}
