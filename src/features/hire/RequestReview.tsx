'use client';

import { useState } from 'react';

import { briefIsVerbatim, briefSummary, type CompiledBrief, type MissingInput } from '@/lib/hire/brief-compiler';
import type { SkillRequestPreview } from '@/lib/erc8183/skill-request';
import { shortAddress } from '@/lib/ui/format';
import { Button } from '@/ui/Button';
import { Details } from '@/ui/Data';
import { Notice } from '@/ui/Feedback';
import { Field, Input } from '@/ui/Field';
import { Part } from './CheckoutFrame';

/**
 * What the agent will receive, wherever it is not simply what the buyer wrote.
 *
 * Pokter used to take a brief, send something else, and show the buyer the
 * price. Job 1585 was funded that way: the brief named its subject in prose,
 * the skill read it from a structured field, and the mismatch surfaced a day
 * later with the escrow locked. So anything Pokter adds or rewrites is shown
 * in full here, beside the brief, and the buyer ticks that it is what they
 * want before anything can be paid.
 *
 * A brief that travels word for word has nothing to compare: it is already on
 * the page, and "Full details" says it is sent as written. A second copy of
 * the same paragraph made the page longer without saying anything more.
 *
 * It also says what Pokter could *not* work out, in those words. Of 96 live
 * agents surveyed, five publish a format their input can be checked against;
 * the rest publish prose examples or nothing. Telling a buyer their brief
 * was validated against a contract that does not exist would be the more
 * comfortable lie and the more expensive one.
 */

/** What Pokter knows about this skill's input, said plainly. */
export function contractNote(brief: CompiledBrief, agentName: string): string {
  /*
   * A prose brief that took an answer is no longer word for word what the
   * buyer wrote: an "Account: 0x…" line was added from what they gave. The
   * note said "nothing has been rewritten" over the top of the added line,
   * which is the one kind of inaccuracy this page exists to prevent.
   */
  if (brief.contract === 'prose' && !briefIsVerbatim(brief)) {
    return `Your words, with the account you gave added on its own line. ${agentName} publishes example requests in words rather than a format Pokter can check against, so nothing else is changed.`;
  }
  switch (brief.contract) {
    case 'adapter':
      return `${agentName} documents the input its skill reads, and Pokter fills that field from your brief. Your brief is sent whole alongside it.`;
    case 'structured':
      return `${agentName}’s card publishes an example request, so your brief has been rewritten into that exact shape. Check every value.`;
    case 'prose':
      return `Sent as you wrote it. ${agentName} publishes example requests in words rather than a format Pokter can check against, so whether the wording is enough is the agent’s to judge, and it is asked before you pay.`;
    default:
      return `Sent as you wrote it. ${agentName} publishes no example request, so there is no format to check your brief against; the agent is asked before you pay.`;
  }
}

/** Whether there is anything about this request the buyer has not already read in their own brief. */
export function requestNeedsReading(brief: CompiledBrief, resolved: SkillRequestPreview | null): boolean {
  return brief.missing.length > 0 || !brief.ok || !briefIsVerbatim(brief) || Boolean(resolved?.subject) || brief.notes.length > 0;
}

export function RequestReview({ brief, resolved, agentName, answers, busy, onAnswer }: {
  brief: CompiledBrief;
  /** The subject and skill the agent will be asked about, once Pokter has resolved them. */
  resolved: SkillRequestPreview | null;
  agentName: string;
  /** Answers already given, by field key, so a rejected one comes back as typed. */
  answers: Readonly<Record<string, string>>;
  /** An answer is being taken, or the agent is being asked. */
  busy: boolean;
  onAnswer: (missing: MissingInput, answer: string) => void;
}) {
  /* What is in the boxes right now. Seeded from the answers already given,
     so a value rejected for its type comes back as the buyer typed it
     rather than as an empty box beside the same question. */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const valueFor = (key: string) => typed[key] ?? answers[key] ?? '';

  const ready = brief.ok && brief.payload !== null;
  const verbatim = briefIsVerbatim(brief);
  const rows = briefSummary(brief);
  const title = brief.missing.length > 1 ? `${brief.missing.length} things are missing` : brief.missing.length === 1 ? 'One thing is missing' : `What ${agentName} receives`;

  return (
    <Part id="checkout-request" title={title}>
      {/*
        Notes, and whether they are the reason nothing can be priced.

        A value that does not fit its field — "ten" where the card declares
        a number, "my main wallet" where it declares an account — is said as
        the blocker, above the question it belongs to: the buyer was being
        shown that question again with no hint that what they had just typed
        was the problem.
      */}
      {!ready && brief.notes.length > 0 && (
        <Notice tone="bad" title={brief.notes.length === 1 ? 'One value does not fit what the agent asked for' : 'Some values do not fit what the agent asked for'}>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {brief.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
          <span className="mt-2 block">Correct it in your brief, or change the value you gave.</span>
        </Notice>
      )}

      {/*
        What is missing, as questions.

        Each one is something Pokter will not decide: an address, an amount, a
        limit. Brinkwatch's card names a real wallet in its example and
        Gridloom's names 1000 USDT, and a buyer who funded either unchanged
        paid for a report on somebody else's position at somebody else's size.
        The example is offered as a hint and the answer is the buyer's.
      */}
      {brief.missing.map((missing) => (
        <Field
          key={missing.key}
          label={missing.question}
          hint={missing.hint ? `The agent’s own example uses “${missing.hint}”. It is an example, not a default.` : undefined}
        >
          {(field) => (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!busy && valueFor(missing.key).trim()) onAnswer(missing, valueFor(missing.key));
              }}
            >
              <Input
                {...field}
                className="max-w-[26rem] flex-1"
                value={valueFor(missing.key)}
                onChange={(e) => setTyped((prior) => ({ ...prior, [missing.key]: e.target.value }))}
                placeholder={missing.hint ?? ''}
              />
              <Button type="submit" size="s" busy={busy} disabled={!valueFor(missing.key).trim()}>
                Add
              </Button>
              {/* Offered, never written in: an address nobody chose has no
                  business inside a brief that goes on chain. */}
              {missing.suggestion && (
                <Button type="button" size="s" intent="secondary" busy={busy} onClick={() => onAnswer(missing, missing.suggestion!)}>
                  Use my wallet {shortAddress(missing.suggestion)}
                </Button>
              )}
            </form>
          )}
        </Field>
      ))}

      {ready && !verbatim && (
        <>
          <p className="text-[13.5px] leading-relaxed text-ink-2">{contractNote(brief, agentName)}</p>
          {rows.length > 0 && (
            <dl className="grid grid-cols-[minmax(6.5rem,auto)_minmax(0,1fr)] gap-x-5 gap-y-2 text-[14px]">
              {rows.map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-ink-3">{row.label}</dt>
                  <dd className="min-w-0 break-words">
                    <span className="t-readout">{row.value}</span>
                    {/* Whose decision each value was. A figure from the operator's
                        own routing is not the buyer's choice and must not read
                        as one. */}
                    {row.declared && <span className="ml-2 text-[12px] text-ink-3">required by the agent</span>}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {/*
            The exact bytes, available and not forced on anyone. The rows above
            are the readable version; this is what the signature covers.
          */}
          <Details summary="The exact request, as sent">
            <pre className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-ink-2">{brief.payload}</pre>
          </Details>
        </>
      )}

      {/*
        One agent's skill reads its subject from a structured field rather
        than from the prose, and job 1585 was funded with a brief that named
        its subject only in words. The field is filled now, and a brief that
        names no subject is refused, so what is left to say is which agent the
        report will be about, while the brief can still change.
      */}
      {ready && resolved?.subject && (
        <p className="text-[13.5px] leading-relaxed text-ink-2">
          <span className="font-medium text-ink">What {agentName} will be asked: </span>
          a report on agent <span className="t-readout text-ink">{resolved.subject.value}</span>
          {resolved.skill ? (
            <>
              , through the <span className="t-readout text-ink">{resolved.skill}</span> skill it publishes
            </>
          ) : null}
          . Your brief is sent whole alongside it.
        </p>
      )}

      {ready && brief.notes.length > 0 && (
        <ul className="flex flex-col gap-1.5 text-[12.5px] text-ink-3">
          {brief.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </Part>
  );
}
