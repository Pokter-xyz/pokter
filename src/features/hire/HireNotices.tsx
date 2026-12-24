'use client';

import { useState } from 'react';

import { explainFailure } from '@/lib/hire/failure';
import type { Hire } from '@/lib/hire/useHire';
import { shortAddress } from '@/lib/ui/format';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Feedback';

/**
 * What has to be read before anything else on the page: earlier payments
 * from this wallet that are not settled, and why the last attempt stopped.
 * An unresolved attempt blocks funding whatever the buyer is doing.
 */
export function HireNotices({ hire, canFund, continuing, onContinue }: {
  hire: Hire;
  /** Whether the pay button itself could be pressed, so "continue" says which of the two it does. */
  canFund: boolean;
  continuing: boolean;
  onContinue: () => void;
}) {
  const failure = hire.state === 'error' && hire.error ? explainFailure(hire.error, hire.errorLayer, hire.errorCode) : null;
  const pending = hire.pendingAttempt;
  const remote = hire.remoteOpen;
  /* The warning about another hire already says why; the same stop again in red read as a second, different problem. */
  const showFailure = failure && !(remote && hire.errorLayer === 'attempt');
  if (!hire.unreadable.length && !hire.unreadableNote && !pending && !hire.reconcileNote && !remote && !showFailure) return null;
  return (
    <div id="checkout-notices" className="flex scroll-mt-6 flex-col gap-3">
      {hire.unreadable.length > 0 && <UnreadableRecordNotice hire={hire} />}
      {hire.unreadable.length === 0 && hire.unreadableNote && <Notice tone="ok" title="The earlier payment record is resolved">{hire.unreadableNote} The record is kept in this browser.</Notice>}
      {pending && (
        <Notice
          tone="watch"
          title={hire.resumableJobId ? `Job ${hire.resumableJobId} is waiting to be funded` : 'An earlier funding attempt is being checked'}
          action={
            <>
              {hire.resumableJobId && (
                <Button size="s" busy={hire.state === 'hiring'} onClick={() => void hire.resumeFunding()}>
                  Finish funding job {hire.resumableJobId}
                </Button>
              )}
              {hire.resumableJobId && (
                <Button size="s" intent="secondary" busy={hire.reconciling} onClick={() => void hire.startOver()}>Start a new hire instead</Button>
              )}
              <Button size="s" intent="secondary" busy={hire.reconciling} onClick={() => void hire.recheckFunding()}>Check again</Button>
            </>
          }
        >
          {hire.reconcileNote ?? 'It may have gone through, so nothing new is funded from this wallet until the chain says how it ended.'}
          {' '}
          {[
            pending.jobId ? `Job ${pending.jobId}` : pending.predictedJobId ? `Expected job ${pending.predictedJobId}` : null,
            pending.callsId ? `batch ${pending.callsId.slice(0, 10)}…` : null,
            ...pending.txHashes.map((h) => `transaction ${shortAddress(h)}`),
          ].filter(Boolean).join(' · ')}
        </Notice>
      )}
      {!pending && hire.reconcileNote && <Notice tone="ok" title="The earlier attempt is resolved">{hire.reconcileNote}</Notice>}
      {/*
        Another hire from this wallet, from the server: a different device,
        or this one before a reload lost track of it. Blocking only with
        chain evidence that the wallet acted. Without it, Pokter cannot tell
        whether the wallet signed anything for it, and says so: "has not
        sent anything" claimed more than the record shows.
      */}
      {remote && (
        <Notice
          tone="watch"
          title={remote.blocking ? 'Another hire from this wallet is being funded' : 'Another hire from this wallet was not finished'}
          action={
            <>
              {!remote.blocking && (
                <Button size="s" busy={continuing} onClick={onContinue}>{canFund ? 'I’ve checked my wallet; fund this hire' : 'I’ve checked my wallet; continue'}</Button>
              )}
              <Button size="s" intent="secondary" disabled={continuing} onClick={() => void hire.recheckRemote()}>Check again</Button>
            </>
          }
        >
          {remote.blocking
            ? `The chain shows that attempt acted (${[remote.attempt.jobId ? `job ${remote.attempt.jobId}` : null, ...remote.attempt.txHashes.slice(0, 2).map((h) => `transaction ${shortAddress(h)}`)].filter(Boolean).join(', ')}), so it may still pay. Nothing new is funded from this wallet until it is funded or can no longer pay; finish it where it started, or reject any pending request in your wallet.`
            : `It was started ${new Date(remote.attempt.startedAt).toLocaleString()}, on another device or before this page was reloaded. Pokter has no transaction from it on record, but cannot tell whether your wallet signed one. Look in your wallet’s activity for a job created or funded since then: if there is one, finish that hire instead. If there is none, continue here.`}
          {hire.remoteCheck && (
            <span className="mt-1.5 block text-[12.5px] text-ink-3">
              {`Checked again at ${new Date(hire.remoteCheck.at).toLocaleTimeString()}: `}
              {hire.remoteCheck.result === 'unchanged' ? 'no change, still no transaction from it on record.' : hire.remoteCheck.result === 'changed' ? 'it has changed since you last looked; read it again before going on.' : 'Pokter could not be reached, so nothing was checked. Try again in a moment.'}
            </span>
          )}
        </Notice>
      )}
      {showFailure && (
        <Notice tone="bad" title={failure.title}>
          {failure.body}
          {hire.heldAfterFailure && ` The ${hire.heldAfterFailure} swapped in for this hire stays in your wallet.`}
        </Notice>
      )}
    </div>
  );
}

/**
 * A stored payment record this browser cannot read (`UnreadableRecord`).
 *
 * It may stand for a payment that went through, so it blocks funding from
 * this wallet here until the chain shows none can still happen. The buyer
 * is told what it is, what Pokter checked, and can copy it exactly as
 * stored, for support or their own records. There is no way to discard it
 * from here: a record that cannot be read cannot be shown to be harmless.
 */
function UnreadableRecordNotice({ hire }: { hire: Hire }) {
  const [copied, setCopied] = useState(false);
  const record = hire.unreadable[0];
  return (
    <Notice
      tone="watch"
      title="An earlier payment record on this browser cannot be read"
      action={
        <>
          <Button size="s" busy={hire.checkingUnreadable} onClick={() => void hire.checkUnreadable()}>Check the chain again</Button>
          <Button
            size="s"
            intent="secondary"
            onClick={() => {
              void navigator.clipboard?.writeText(hire.unreadable.map((r) => r.raw).join('\n')).then(() => setCopied(true), () => setCopied(false));
            }}
          >
            {copied ? 'Copied' : 'Copy the record'}
          </Button>
        </>
      }
    >
      This browser keeps a record of each payment from a wallet until the chain shows how it ended. {record.problem} Pokter cannot tell whether that payment went through, so nothing is funded from this wallet here until the chain shows that no payment from it can still happen. Nothing has been sent.
      {hire.unreadableNote && <span className="mt-1.5 block text-ink">{hire.unreadableNote}</span>}
    </Notice>
  );
}
