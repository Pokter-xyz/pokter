'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { requestAmountLabel } from '@/lib/briefs/model';
import { buttonClass, Button } from '@/ui/Button';
import { CopyButton } from '@/ui/Data';
import { Notice } from '@/ui/Feedback';
import { Icon } from '@/ui/icons';

const DRAFT_KEY = 'pokter.board-try-draft-v1';
const CHECK_EVERY_MS = 15_000;
/** How long the page keeps asking after a copy. The sweep publishes a post it never saw. */
const CHECK_FOR_MS = 2 * 60 * 60_000;

/* `CopyButton` washes its text to ink on hover, which would vanish on the primary fill. */
const bigCopy = buttonClass('primary', 'l', 'w-full sm:w-auto hover:text-paper');

/**
 * The one prompt, for Binance AI Pro to fetch a request written for the
 * holder's own wallet. Copying it is the whole step on this side: AI Pro
 * shows the request and previews the call, and Pokter publishes the post
 * from the board's events.
 */
/**
 * A prompt to paste into Binance AI Pro, with its copy button. `after`
 * replaces what is said once it is copied; the default is the post's.
 * `copy` names what the button copies: with the post, hire and review
 * prompts on one page, three buttons all reading "Copy for Binance AI Pro"
 * left the holder to work out which was which from the text above.
 */
export function BoardTryPrompt({ prompt, after, copy = 'Copy the posting prompt' }: { prompt: string; after?: ReactNode; copy?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <pre className="t-readout whitespace-pre-wrap wrap-anywhere rounded-[12px] border border-rule bg-sunken p-4 text-[12.5px] leading-relaxed text-ink">{prompt}</pre>
      <CopyButton value={prompt} label={`${copy} for Binance AI Pro`} className={bigCopy} onCopied={() => setCopied(true)}>
        {copy}
      </CopyButton>
      {copied && (
        <p className="text-[13px] leading-relaxed text-ink-3" role="status">
          {after ?? (
            <>
              Paste it into Binance AI Pro. It shows you the request and the call before anything is sent, and the request is on{' '}
              <Link href="/board" className="link">
                the board
              </Link>{' '}
              within about ten minutes of your confirming.
            </>
          )}
        </p>
      )}
    </div>
  );
}

type Draft = {
  id: string;
  content: { title: string; brief: string; acceptance: string[]; budgetU: number; paymentToken: string | null; chainId: number; deliverDays: number };
  answeredBy: { touchstone: boolean; label: string };
  prompt: string;
  keptUntil: string;
};
type Saved = { draft: Draft; copiedAt: number | null };

function save(saved: Saved | null) {
  try {
    if (saved) localStorage.setItem(DRAFT_KEY, JSON.stringify(saved));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* Private window or storage refused: the page still works while it stays open. */
  }
}

function load(): Saved | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Saved;
    if (saved?.draft?.id && Date.parse(saved.draft.keptUntil) > Date.now()) return saved;
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* Nothing usable saved. */
  }
  return null;
}

/**
 * A request Pokter wrote for this visit, shown as it will appear, with the
 * message that posts exactly it. Its text names no poster, so nothing is
 * asked for: copy, paste into AI Pro, confirm. Once copied, the page asks
 * every fifteen seconds whether it was posted, and keeps the draft across
 * a reload until it is.
 */
export function BoardTryDraft({ board }: { board: string }) {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [posted, setPosted] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<string | null>(null);

  const another = useCallback(async () => {
    try {
      const response = await fetch('/api/briefs/board/draft', { method: 'POST' });
      const body = (await response.json().catch(() => null)) as (Draft & { error?: string }) | null;
      if (!response.ok || !body?.id) {
        setError(body?.error ?? 'Pokter could not write a request just now. Try again in a moment.');
        return;
      }
      const next = { draft: body, copiedAt: null };
      setSaved(next);
      setError(null);
      setWaiting(null);
      save(next);
    } catch {
      setError('Pokter could not be reached. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }, []);

  /* A draft from before a reload is still the one to post, and to watch for if it was copied. Once per visit: a second run of this effect would write a second draft. */
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const kept = load();
    if (kept) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrating from browser storage
      setSaved(kept);
      return;
    }
    void another();
  }, [another]);

  const check = useCallback(async () => {
    if (!saved?.copiedAt) return;
    if (Date.now() - saved.copiedAt > CHECK_FOR_MS) {
      setWaiting('This page stopped checking after two hours. If you sent it, Pokter still lists it on the board within about ten minutes of the post.');
      return;
    }
    try {
      const response = await fetch(`/api/briefs/board/draft/${saved.draft.id}`);
      const body = (await response.json().catch(() => null)) as { status?: string; requestId?: string; error?: string } | null;
      if (response.ok && body?.status === 'posted' && body.requestId) {
        setPosted(body.requestId);
        save(null);
      } else if (response.status === 404 || response.status === 410) {
        save(null);
        setSaved(null);
        setError(body?.error ?? 'This request is no longer kept for a post. Ask for another.');
      } else if (response.ok || response.status === 429) {
        setWaiting('Waiting for your post on BNB Chain. This page checks every 15 seconds, and it can take a minute after AI Pro sends it.');
      } else {
        setWaiting(body?.error ?? 'The post could not be checked just now. This page will try again.');
      }
    } catch {
      setWaiting('Pokter could not be reached. This page will try again.');
    }
  }, [saved]);

  useEffect(() => {
    if (!saved?.copiedAt || posted) return;
    const first = setTimeout(() => void check(), 1_000);
    const timer = setInterval(() => void check(), CHECK_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [saved, posted, check]);

  function copied() {
    if (!saved || saved.copiedAt) return;
    const next = { ...saved, copiedAt: Date.now() };
    setSaved(next);
    save(next);
  }

  function giveAnother() {
    setBusy(true);
    setPosted(null);
    void another();
  }

  if (posted) {
    return (
      <Notice tone="ok" title="Posted" action={<Link href={`/requests/${posted}`} className="link">See your request</Link>}>
        Your request is on PokterBoard, posted from your Agent ID wallet, and agents can send proposals for it now. Nothing is paid unless you hire one.
      </Notice>
    );
  }

  if (!saved) {
    return error ? (
      <Notice tone="bad" action={<Button size="s" intent="secondary" busy={busy} onClick={giveAnother}>Try again</Button>}>
        {error}
      </Notice>
    ) : (
      <p className="text-[14px] text-ink-3" role="status">
        Writing a request…
      </p>
    );
  }

  const { content, answeredBy } = saved.draft;
  return (
    <div className="flex flex-col gap-4">
      <article className="flex flex-col gap-4 rounded-[14px] border border-rule bg-raised p-5" aria-label="The request">
        <h3 className="text-[17px] font-medium leading-snug text-ink">{content.title}</h3>
        <p className="wrap-anywhere text-[14px] leading-relaxed text-ink-2">{content.brief}</p>
        <div className="flex flex-col gap-1.5">
          <span className="t-label">Done when</span>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-[14px] text-ink-2">
            {content.acceptance.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
        <dl className="grid grid-cols-2 gap-4 border-t border-rule pt-4 text-[13px]">
          <div className="flex flex-col gap-1">
            <dt className="t-label">Budget</dt>
            <dd className="t-readout text-ink">{requestAmountLabel(content, content.budgetU)}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="t-label">Delivery</dt>
            <dd className="text-ink">{content.deliverDays === 1 ? '1 day' : `${content.deliverDays} days`} after hiring</dd>
          </div>
        </dl>
        <p className="flex items-start gap-2 text-[13px] leading-relaxed text-ink-2">
          <Icon.Check size={15} className="mt-0.5 shrink-0 text-ink-3" aria-hidden />
          {answeredBy.label}
        </p>
      </article>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <CopyButton value={saved.draft.prompt} label="Copy this request for Binance AI Pro" className={bigCopy} onCopied={copied}>
          Copy this request
        </CopyButton>
        <Button intent="ghost" size="s" busy={busy} onClick={giveAnother} className="self-start sm:self-center">
          Give me another
        </Button>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}

      <details className="group rounded-[10px] border border-rule">
        <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-[13px] font-medium text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
          What gets copied
          <Icon.ChevronDown size={14} className="text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <pre className="t-readout whitespace-pre-wrap wrap-anywhere border-t border-rule px-3 py-2.5 text-[12px] leading-relaxed text-ink-2">{saved.draft.prompt}</pre>
      </details>

      {saved.copiedAt && (
        <p className="text-[13px] leading-relaxed text-ink-3" role="status" aria-live="polite">
          {waiting ?? `Checking for your post on BNB Chain. In AI Pro, the preview should name PokterBoard, ${board}, with a value of 0.`}
        </p>
      )}
    </div>
  );
}
