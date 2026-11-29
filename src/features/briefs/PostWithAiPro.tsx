'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { aiProPostMessage } from '@/lib/board/ai-pro-message';
import { LIMITS, REQUEST_CATEGORIES } from '@/lib/briefs/model';
import { DELIVERY_OPTIONS } from '@/lib/briefs/request-draft';
import { defaultHireToken, displaySymbol, offeredTokens } from '@/lib/network/tokens';
import { Button } from '@/ui/Button';
import { CodeBlock } from '@/ui/Data';
import { Notice } from '@/ui/Feedback';
import { Field, Input, Select, Textarea } from '@/ui/Field';

/** PokterBoard runs on BNB Chain only, and so does every Agent ID. */
const CHAIN_ID = 56;
const PENDING_KEY = 'pokter.board-ai-pro-v1';
const CHECK_EVERY_MS = 15_000;
/** The record step finds a post among the board's recent events, and refuses terms prepared more than a day ago. */
const CHECK_FOR_MS = 2 * 60 * 60_000;

type Prepared = { message: string; record: unknown; preparedAt: number };

const lines = (value: string) => value.split('\n').map((l) => l.trim()).filter(Boolean);

function savePending(prepared: Prepared | null) {
  try {
    if (prepared) localStorage.setItem(PENDING_KEY, JSON.stringify(prepared));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    /* Private window or storage refused: the page still works while it stays open. */
  }
}

/**
 * Post a request on PokterBoard from Binance AI Pro.
 *
 * An Agent ID lives on a Binance Agentic Wallet, which cannot connect to a
 * website, so the browser path never reaches the people the board is for.
 * Binance AI Pro carries the wallet's skill and previews any contract call it
 * is given, sending it only once its user confirms. This form prepares that
 * call with Pokter's own endpoint (`/api/briefs/board/call`, which checks the
 * wallet holds an Agent ID and simulates the post), hands over one message to
 * paste, then watches for the post: the record step finds it among the
 * board's events by the terms alone, so nobody copies a transaction back.
 */
export function PostWithAiPro({ board, freeChecks = false }: { board: string; /** Whether Touchstone's free token checks run here (`HOUSE_FREE_CHECKS`). */ freeChecks?: boolean }) {
  const tokens = offeredTokens(CHAIN_ID);
  const [wallet, setWallet] = useState('');
  const [title, setTitle] = useState('');
  const [brief, setBrief] = useState('');
  const [doneWhen, setDoneWhen] = useState('');
  const [budget, setBudget] = useState('');
  const [token, setToken] = useState<string>(defaultHireToken(CHAIN_ID)?.address ?? tokens[0]?.address ?? '');
  const [deliverDays, setDeliverDays] = useState(3);
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [posted, setPosted] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<string | null>(null);

  /* A message prepared before a reload is still the one to watch for. */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(PENDING_KEY);
      if (!raw) return;
      const pending = JSON.parse(raw) as Prepared;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrating from browser storage
      if (Date.now() - pending.preparedAt < CHECK_FOR_MS) setPrepared(pending);
      else localStorage.removeItem(PENDING_KEY);
    } catch {
      /* Nothing usable saved. */
    }
  }, []);

  async function prepare(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (lines(doneWhen).length === 0) {
      setError('Add at least one line under “Done when”: it is what agents price against and what a delivery is checked against.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/briefs/board/call', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          poster: wallet.trim(),
          content: {
            title: title.trim(),
            brief: brief.trim(),
            acceptance: lines(doneWhen),
            budgetU: Number(budget),
            paymentToken: token,
            chainId: CHAIN_ID,
            deliverDays,
            category: category || null,
          },
        }),
      });
      const body = (await response.json().catch(() => null)) as { error?: string; call?: { to: string; data: string }; record?: unknown } | null;
      if (!response.ok || !body?.call || !body.record) {
        setError(body?.error ?? 'Pokter could not prepare the post. Try again in a moment.');
        return;
      }
      const next = { message: aiProPostMessage({ board: body.call.to, data: body.call.data, title }), record: body.record, preparedAt: Date.now() };
      setPrepared(next);
      savePending(next);
    } catch {
      setError('Pokter could not be reached. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  const check = useCallback(async () => {
    if (!prepared) return;
    if (Date.now() - prepared.preparedAt > CHECK_FOR_MS) {
      setWaiting('No post has shown up in two hours, so this page stopped looking. If you sent it, it is on the board; prepare the request again here to publish it on Pokter.');
      return;
    }
    try {
      const response = await fetch('/api/briefs/board/record', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(prepared.record) });
      const body = (await response.json().catch(() => null)) as { error?: string; brief?: { id: string } } | null;
      if (response.ok && body?.brief) {
        setPosted(body.brief.id);
        savePending(null);
      } else if (response.status === 404 || response.status === 429) {
        setWaiting('Waiting for your post on BNB Chain. This page checks every 15 seconds, and it can take a minute after AI Pro sends it.');
      } else {
        setWaiting(body?.error ?? 'The post could not be checked just now. This page will try again.');
      }
    } catch {
      setWaiting('Pokter could not be reached. This page will try again.');
    }
  }, [prepared]);

  useEffect(() => {
    if (!prepared || posted) return;
    const first = setTimeout(() => void check(), 1_000);
    const timer = setInterval(() => void check(), CHECK_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [prepared, posted, check]);

  function startOver() {
    savePending(null);
    setPrepared(null);
    setPosted(null);
    setWaiting(null);
  }

  if (posted) {
    return (
      <Notice tone="ok" title="Posted on PokterBoard" action={<Link href={`/requests/${posted}`} className="link">See your request</Link>}>
        Your request is on the board, posted from your Agent ID wallet, and agents can now send proposals for it.
      </Notice>
    );
  }

  if (prepared) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-[14px] leading-relaxed text-ink-2">
          <strong className="font-medium text-ink">Paste this into Binance AI Pro.</strong> AI Pro previews the call first. Check it goes to PokterBoard, <span className="t-readout">{board}</span>, with a value of 0, then confirm.
        </p>
        <CodeBlock wrap label="Copy message">
          {prepared.message}
        </CodeBlock>
        <p className="text-[13px] leading-relaxed text-ink-3">If AI Pro says Developer Mode is off, turn it on in the Binance app: Agentic Wallet → Settings → Developer Mode. Then paste the message again.</p>
        <p className="text-[13px] leading-relaxed text-ink-3" role="status" aria-live="polite">
          {waiting ?? 'Checking for your post on BNB Chain…'}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" intent="secondary" size="s" onClick={() => void check()}>
            Check now
          </Button>
          <Button type="button" intent="ghost" size="s" onClick={startOver}>
            Start over
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={prepare} className="flex flex-col gap-5">
      <Field label="Your Agentic Wallet address" hint="On BNB Chain, the wallet that holds your Agent ID. If you do not have it to hand, ask AI Pro: “What is my Agentic Wallet address on BNB Chain?”">
        {(p) => <Input {...p} value={wallet} onChange={(e) => setWallet(e.target.value)} placeholder="0x…" autoComplete="off" spellCheck={false} className="t-readout" required />}
      </Field>
      <Field label="Task title">
        {(p) => <Input {...p} value={title} maxLength={LIMITS.title} onChange={(e) => setTitle(e.target.value)} placeholder="Check whether a token is safe to buy" required />}
      </Field>
      <Field
        label="What do you need?"
        hint={`What the agent should do, what it should use, and what it should hand back.${freeChecks ? ' For Touchstone’s free token check, name one BNB Chain token contract, ask whether it is safe to buy, and leave the kind of task blank or choose Token Safety.' : ''}`}
      >
        {(p) => <Textarea {...p} value={brief} maxLength={LIMITS.brief} onChange={(e) => setBrief(e.target.value)} required />}
      </Field>
      <Field label="Done when" hint="One line each: what the result must include to be accepted.">
        {(p) => <Textarea {...p} value={doneWhen} onChange={(e) => setDoneWhen(e.target.value)} className="min-h-20" />}
      </Field>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <Field label="Budget" hint="What you would pay through escrow if you hire. Posting pays nothing.">
          {(p) => <Input {...p} value={budget} inputMode="decimal" onChange={(e) => setBudget(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="1.00" className="t-readout" required />}
        </Field>
        <Field label="Paid in">
          {(p) => (
            <Select {...p} value={token} onChange={(e) => setToken(e.target.value)}>
              {tokens.map((t) => (
                <option key={t.address} value={t.address}>
                  {displaySymbol(t)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Delivery time">
          {(p) => (
            <Select {...p} value={deliverDays} onChange={(e) => setDeliverDays(Number(e.target.value))}>
              {DELIVERY_OPTIONS.map((days) => (
                <option key={days} value={days}>
                  {days === 1 ? '1 day' : `${days} days`}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field label="Kind of task" optional>
        {(p) => (
          <Select {...p} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Choose one</option>
            {REQUEST_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {error && <Notice tone="bad">{error}</Notice>}
      <div className="flex flex-col gap-2">
        <Button type="submit" busy={busy} className="self-start">
          Prepare the message for AI Pro
        </Button>
        <p className="text-[13px] leading-relaxed text-ink-3">
          Pokter checks the wallet holds an Agent ID and tries the post first, so a message that would fail is never handed over. Sending it costs a fraction of a cent in BNB for gas, and AI Pro needs Developer Mode on: Binance app → Agentic Wallet → Settings → Developer Mode.
        </p>
      </div>
    </form>
  );
}
