'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import type { HiredJob } from '@/lib/erc8183/types';

import { jobAmountLabel } from '@/lib/erc8183/job-amount';
import { formatAmount } from '@/lib/network/tokens';
import { jobTimeline } from '@/lib/jobs/timeline';
import { useJobActions } from '@/lib/jobs/useJobActions';
import { disputeSummary, reviewWindowSummary, settleOpensAt } from '@/lib/erc8183/settle-window';
import { readDisputeState, readReviewTiming } from '@/lib/wallet/external';
import { releaseAvailable } from '@/lib/wallet/job-events';
import { recordDerivedJobEvent } from '@/lib/wallet/notifications';
import { explorerBaseFor, shortNetworkLabel } from '@/lib/network/presentation';
import { supportMailto } from '@/lib/support/contact';
import { cn } from '@/lib/ui/cn';
import { formatElapsed } from '@/lib/ui/format';
import { rememberJob } from '@/lib/wallet/activity';
import { AgentAvatar } from '@/ui/Agent';
import { Button, LinkButton } from '@/ui/Button';
import { Breadcrumbs } from '@/ui/Controls';
import { jobEvidencePath, utcWhen } from '@/lib/jobs/evidence-view';
import { Address, Details, TxLink } from '@/ui/Data';
import { EmptyState, Notice, Skeleton } from '@/ui/Feedback';
import { Checkbox } from '@/ui/Field';
import { Icon } from '@/ui/icons';
import { jobPhase, PHASE, STATUS_NAME, useMyJobs } from './hooks';
import { useClockThrough } from '@/lib/ui/use-moment';
import { PhaseLabel } from './parts';
import { JobAnswer } from './JobAnswer';
import { ReportCheck } from './ReportCheck';
import { ReviewForm } from './ReviewForm';
import { UsefulnessQuestion } from './UsefulnessQuestion';
import { JobUpdates } from './JobUpdates';
import { localMoment } from '@/lib/time/local-moment';
import { releaseAllowed } from '@/lib/jobs/release';
import { reviewableJob } from '@/lib/reviews/model';

/**
 * Finds the job in this device's memory, or rebuilds it from chain. A job
 * page must never be a dead end because a browser forgot something.
 */
export function JobDetailLoader({ jobId, chainId }: { jobId: string; chainId: number | null }) {
  const { jobs, address, ready } = useMyJobs();
  // A link without a chain is from before hires could be funded on more than
  // one escrow; it means whichever this device remembers, else the default.
  const local = jobs.find((j) => j.jobId === jobId && (chainId === null || j.chainId === chainId)) ?? null;
  const remoteQuery = useQuery({
    queryKey: ['job-from-chain', chainId, jobId],
    enabled: ready && !local,
    retry: false,
    queryFn: async (): Promise<{ job: HiredJob; client: string } | 'missing'> => {
      const r = await fetch(`/api/jobs/${encodeURIComponent(jobId)}${chainId === null ? '' : `?chain=${chainId}`}`, { cache: 'no-store' });
      if (r.status === 404) return 'missing';
      const body = (await r.json()) as { job?: HiredJob; client?: string };
      if (!r.ok || !body.job) throw new Error('unreadable');
      return { job: body.job, client: body.client ?? '' };
    },
  });
  const remote = remoteQuery.data && remoteQuery.data !== 'missing' ? remoteQuery.data : null;
  const state: 'idle' | 'loading' | 'missing' | 'error' = remoteQuery.data === 'missing' ? 'missing' : remoteQuery.isError ? 'error' : remoteQuery.isFetching ? 'loading' : 'idle';

  // Keep a recovered job on this device, but only for the wallet that funded it.
  useEffect(() => {
    if (remote && address && remote.client.toLowerCase() === address.toLowerCase() && !local) rememberJob(address, remote.job);
  }, [remote, address, local]);

  const job = local ?? remote?.job ?? null;
  if (!ready || (!job && state === 'loading') || (!job && state === 'idle' && !remoteQuery.isFetched)) {
    return (
      <div className="flex flex-col gap-4" role="status" aria-label="Loading job">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-12 w-80 max-w-full" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (!job) {
    return (
      <EmptyState
        tone={state === 'error' ? 'bad' : 'neutral'}
        title={state === 'missing' ? `Job #${jobId} is not a Pokter job` : 'This job could not be read'}
        action={<LinkButton href="/workspace/jobs" intent="secondary" size="s">All jobs</LinkButton>}
      >
        {state === 'missing'
          ? 'It does not exist on this network, or it was not commissioned through Pokter, so there is no job envelope to read.'
          : 'The chain RPC did not answer. Nothing about the job has changed; try again in a moment.'}
      </EmptyState>
    );
  }
  const owned = Boolean(address && (local || (remote?.client && remote.client.toLowerCase() === address.toLowerCase())));
  return <JobDetail key={job.id} job={job} owned={owned} connected={Boolean(address)} />;
}

function Countdown({ to }: { to: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const ms = Date.parse(to) - now;
  return <>{ms <= 0 ? 'passed' : formatElapsed(ms)}</>;
}

interface SellerAnswer {
  status: 'accepted' | 'rejected' | 'unreachable';
  reason: string | null;
  attempts: number;
  at: string;
}

/** What the seller said when told the job was funded. Refreshed with the job while it is in progress. */
function useSellerAnswer(job: HiredJob, live: boolean): SellerAnswer | null {
  const query = useQuery({
    queryKey: ['seller-notice', job.chainId, job.jobId],
    refetchInterval: live ? 60_000 : false,
    queryFn: async (): Promise<SellerAnswer | null> => {
      const r = await fetch(`/api/jobs/${encodeURIComponent(job.jobId)}/notice?chain=${job.chainId}`, { cache: 'no-store' });
      if (!r.ok) return null;
      return ((await r.json()) as { notice: SellerAnswer | null }).notice;
    },
  });
  return query.data ?? null;
}

/*
 * The seller's answer, in the buyer's terms. A refusal used to reach no
 * one: the page said "Waiting for the agent to deliver" until the job
 * expired a day later. The reason is the seller's own words, quoted.
 */
function SellerAnswerNotice({ job, answer }: { job: HiredJob; answer: SellerAnswer }) {
  const who = job.providerLabel ?? job.agentName;
  if (answer.status === 'rejected') {
    return (
      <Notice tone="bad" title={`${who} refused this job, so nothing will be delivered`}>
        {answer.reason ? <>It said: “{answer.reason}”. </> : 'It gave no reason. '}
        Your {escrowedAmount(job) ?? 'payment'} stays in escrow. You can reclaim all of it here once the deadline passes, in <Countdown to={job.expiredAt} />. Pokter’s team has been told.
      </Notice>
    );
  }
  if (answer.status === 'unreachable') {
    return (
      <Notice tone="watch" title={`${who} has not confirmed this job yet`}>
        {answer.reason ? `${answer.reason} ` : ''}
        {answer.attempts < 3 ? 'Pokter tries again automatically. ' : 'Pokter has stopped retrying. '}
        An agent that watches the escrow itself can still deliver; if nothing arrives by the deadline, you can reclaim the full amount here.
      </Notice>
    );
  }
  return (
    <p className="flex items-center gap-2 text-[13px] text-ink-2">
      <Icon.Check size={14} /> {who} confirmed it received the job at {new Date(answer.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
    </p>
  );
}

/**
 * The escrowed amount, as the buyer agreed it, in the job's own token. A job
 * whose token has not been verified has no amount label to show yet.
 */
export function escrowedAmount(job: HiredJob): string | null {
  if (!job.paymentToken || !formatAmount(job.chainId, job.paymentToken, job.budgetRaw)) return null;
  return jobAmountLabel(job);
}

function JobDetail({ job: initial, owned, connected }: { job: HiredJob; owned: boolean; connected: boolean }) {
  const a = useJobActions(initial);
  const job = a.job;
  const phase = jobPhase(job);
  // The delivery is still on the table while a dispute's vote is open.
  const delivered = phase === 'review' || (phase === 'disputed' && job.status === 'SUBMITTED');
  const answer = useSellerAnswer(job, phase === 'working');
  /*
   * Release waits on the delivered record matching its hash on chain. With
   * the proof now one level below the answer, the check runs by itself
   * once a delivery is under review, and its result is the line under it.
   */
  const autoVerified = useRef(false);
  useEffect(() => {
    if (!owned || phase !== 'review' || a.receiptVerified || autoVerified.current) return;
    autoVerified.current = true;
    void a.verifyReceipt();
  }, [owned, phase, a]);
  /*
   * When the review window closes, read from the escrow: the policy's
   * window after the seller's submission. 15 minutes on testnet, 7 days on
   * mainnet, and the one date a buyer of a delivered job needs.
   */
  const reviewTiming = useQuery({
    queryKey: ['review-timing', job.chainId, job.jobId],
    queryFn: () => readReviewTiming(job.chainId, BigInt(job.jobId)),
    enabled: delivered,
    staleTime: 60_000,
  });
  /*
   * A rejected or refunded job can be reviewed only if the agent delivered
   * something (`reviewableJob`), and the escrow is what records that.
   */
  const lapsed = job.status === 'REJECTED' || job.status === 'EXPIRED';
  const lapsedDelivery = useQuery({
    queryKey: ['job-delivered', job.chainId, job.jobId],
    queryFn: async () => (await readReviewTiming(job.chainId, BigInt(job.jobId))).submittedAt,
    enabled: lapsed && owned,
    staleTime: 5 * 60_000,
  });
  const reviewable = job.status === 'COMPLETED' || (lapsed && reviewableJob(job.status, lapsedDelivery.data ?? 0));
  /*
   * Frozen, except that it jumps once as the review window closes. `useNow`
   * alone never moves, and nothing on chain changes at that moment either
   * — so "Release opens in 40 seconds" stayed on the page forty minutes
   * later, and the derived `release-available` note below fired only on the
   * buyer's next visit rather than when it happened.
   */
  const now = useClockThrough(
    reviewTiming.data && reviewTiming.data.submittedAt > 0
      ? reviewTiming.data.submittedAt + reviewTiming.data.disputeWindowSeconds
      : null,
  );
  const review = reviewTiming.data && reviewTiming.data.submittedAt > 0 ? reviewWindowSummary({ ...reviewTiming.data, now: Math.floor(now / 1000) }) : null;
  // A dispute leaves the job SUBMITTED; the policy records it and its vote.
  const disputeState = useQuery({
    queryKey: ['dispute-state', job.chainId, job.jobId, a.job.disputeTxHash ?? null],
    queryFn: () => readDisputeState(job.chainId, BigInt(job.jobId)),
    enabled: delivered,
    staleTime: 60_000,
  });
  const dispute =
    disputeState.data?.disputed && reviewTiming.data
      ? disputeSummary({ ...disputeState.data, windowClosesAt: settleOpensAt(reviewTiming.data), expiredAt: reviewTiming.data.expiredAt, now: Math.floor(now / 1000) })
      : null;
  /*
   * The window opening is the one moment a buyer can act on, and the status
   * does not change when it arrives — so nothing recorded it. Derived here,
   * where the submission time and the policy's window are already read, and
   * written once: `recordDerivedJobEvent` is keyed by the event and ignores
   * a repeat. A sweep could not do this; the testnet window is 15 minutes
   * and the sweep runs every two hours.
   */
  useEffect(() => {
    if (!a.walletAddress || !reviewTiming.data) return;
    const open = releaseAvailable({
      ...reviewTiming.data,
      now: Math.floor(now / 1000),
      status: job.status,
      disputed: disputeState.data?.disputed,
    });
    if (open) recordDerivedJobEvent(a.walletAddress, job, 'release-available');
  }, [a.walletAddress, reviewTiming.data, now, job, disputeState.data?.disputed]);

  const refused = phase === 'working' && answer?.status === 'rejected';
  const meta = refused
    ? { ...PHASE[phase], next: 'The agent refused this job. Your escrow is safe.' }
    : dispute
      ? { ...PHASE[phase], needsYou: dispute.outcome === 'rejected', next: dispute.text }
      : PHASE[phase];
  const timeline = jobTimeline(job);
  const amount = escrowedAmount(job);

  return (
    <div className="flex flex-col gap-8">
      <Breadcrumbs items={[{ href: '/workspace/jobs', label: 'Jobs' }, { label: `#${job.jobId}` }]} />

      <header className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4">
          <AgentAvatar name={job.agentName} seed={`${job.agentChainId}:${job.agentTokenId}`} size={52} />
          <div className="flex flex-col gap-1.5">
            <h1 className="t-h2">{job.agentName}</h1>
            <p className="text-[13px] text-ink-3">
              Job <span className="t-readout">#{job.jobId}</span> · {shortNetworkLabel(job.chainId)} · hired {utcWhen(job.hiredAt) ?? 'at an unrecorded time'}
            </p>
            {/* The one date a delivered job turns on, beside its status rather than inside a paragraph further down. */}
            {dispute ? (
              <span className="text-sm font-medium text-watch">Disputed · voters deciding</span>
            ) : (
              <PhaseLabel job={job} className="text-sm" label={review && phase === 'review' ? (review.open ? `Delivered · review by ${review.closes}` : `Delivered · review closed ${review.closes}`) : undefined} />
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button intent="secondary" size="s" onClick={() => void a.act('refresh')} busy={a.busy === 'refresh'} icon={<Icon.Refresh size={14} />}>
            Refresh from chain
          </Button>
        </div>
      </header>

      {!owned && (
        <Notice tone="neutral" title={connected ? 'This job was funded by a different wallet' : 'Read-only'}>
          You can see its public record. The release, dispute and reclaim controls here are for the wallet that funded it. To share it, send its{' '}
          <Link href={jobEvidencePath(job)} className="underline underline-offset-2">
            evidence page
          </Link>
          , which anyone can read and which shows a buyer&rsquo;s brief only for Pokter&rsquo;s own test jobs.
        </Notice>
      )}

      {/* The answer first: it is what the buyer hired the agent for. */}
      {(job.status === 'SUBMITTED' || job.status === 'COMPLETED' || job.status === 'REJECTED') && (
        <section aria-labelledby="answer-title" className="flex flex-col gap-4 rounded-[16px] border border-rule-strong bg-raised p-5 sm:p-6">
          <h2 id="answer-title" className="t-h3">The answer</h2>
          <JobAnswer job={job} owned={owned} reviewOpen={review?.open ?? null} deliverableUrl={a.deliverableUrl ?? null} verify={{ run: () => void a.verifyReceipt(), busy: a.busy === 'verify', verified: a.receiptVerified }} />
        </section>
      )}

      {/*
        And, where Pokter can recompute what the report claims, whether it
        is true. It sits directly under the answer because that is where
        the buyer is reading, and above "your move" because it is one of
        the things that informs it — it decides nothing itself.
      */}
      {(job.status === 'SUBMITTED' || job.status === 'COMPLETED' || job.status === 'REJECTED') && <ReportCheck job={job} />}

      {/* The one thing that matters now */}
      {/* "Your move" only to the wallet that can make it; anyone else is reading a status. */}
      <section aria-labelledby="now-title" className={cn('flex flex-col gap-4 rounded-[16px] border p-5 sm:p-6', meta.needsYou && owned ? 'border-ink bg-raised shadow-lift' : 'border-rule bg-raised')}>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 flex-1 basis-[22rem] flex-col gap-1">
            <span className="t-label">{meta.needsYou && owned ? 'Your move' : 'Status'}</span>
            <h2 id="now-title" className="t-h3">{meta.next}</h2>
          </div>
          <div className="shrink-0 sm:text-right">
            <span className="t-label">Escrow</span>
            <p className="t-readout text-xl">{amount ?? 'Checking currency…'}</p>
          </div>
        </div>

        {phase === 'working' && (
          <div className="flex flex-col gap-2 text-sm text-ink-2">
            <p>
              Deadline in <strong className="font-semibold text-ink"><Countdown to={job.expiredAt} /></strong>. Pokter re-reads the job every 30 seconds while this page is open.
            </p>
            {answer && <SellerAnswerNotice job={job} answer={answer} />}
            {a.quiet && !refused && (
              <Notice tone="watch" title="Nothing has been submitted for a while">
                That is a fact about the job, not a diagnosis of the agent. If nothing arrives by the deadline, you can reclaim the full amount here.
              </Notice>
            )}
          </div>
        )}

        {delivered && (
          <div className="flex flex-col gap-4">
            {dispute && (
              <Notice tone="watch" title={dispute.title}>
                {dispute.text}
              </Notice>
            )}
            {dispute?.outcome === 'rejected' && owned && (
              // Settling a rejected job is what returns the escrow: the contract refunds in the same transaction.
              <Button intent="primary" onClick={() => void a.act('approve')} busy={a.busy === 'approve'} className="self-start">
                Settle and refund me
              </Button>
            )}
            {review && !dispute && (
              <p className="flex items-start gap-2 rounded-[12px] border border-rule bg-paper px-4 py-3 text-[13px] text-ink-2">
                <Icon.Clock size={15} className="mt-0.5 shrink-0 text-ink-3" />
                <span>{review.text}</span>
              </p>
            )}
            <div className="flex flex-col gap-3">
              {/*
                An acknowledgement the buyer makes deliberately, with no
                financial effect of its own: it does not release, waive a
                dispute or move a deadline.
              */}
              {owned && !dispute && phase === 'review' && (
                <div className="rounded-[12px] border border-rule bg-paper px-4 py-3">
                  <Checkbox
                    checked={a.reviewed}
                    onChange={(e) => a.setReviewed(e.target.checked)}
                    label="I have reviewed this delivery"
                  />
                  <p className="mt-1 pl-7 text-[12.5px] text-ink-3">
                    Only a note to yourself that you have read it. It pays nobody, gives up no dispute right and changes no deadline.
                  </p>
                </div>
              )}
            </div>
            {owned && !dispute && phase === 'review' && (
              <div className="flex flex-col gap-3 border-t border-rule pt-4 sm:flex-row sm:items-start sm:justify-between">
                {/*
                  The one button here that moves money, so it says so
                  before the wallet is asked. It no longer waits on the
                  review acknowledgement: that is a note to the buyer, and
                  gating a payment on it made a private checkbox into a
                  financial control.
                */}
                <span className="flex flex-col gap-1.5">
                  <Button intent="primary" onClick={() => void a.act('approve', { reviewClosed: review?.open === false })} busy={a.busy === 'approve'} disabled={!amount || !releaseAllowed({ reviewOpen: review ? review.open : null, receiptVerified: a.receiptVerified, disputed: false }).allowed}>
                    {review?.open ? `Release opens ${review.closes}` : amount ? `Release ${amount} to ${job.agentName}` : 'Checking escrow currency…'}
                  </Button>
                  <span className="max-w-xs text-[12px] leading-snug text-ink-3">
                    {!amount
                      ? 'The escrow currency could not be verified yet. Refresh from chain to check it before releasing payment.'
                      : review?.open
                      ? `The escrow will not release before then. Local time: ${localMoment(review.closesAt)}.`
                      : !a.receiptVerified && review?.open === false
                        ? 'The receipt could not be checked just now, but the review window has closed with no dispute, so the escrow already accepts this delivery. This pays the agent now and cannot be undone.'
                        : 'This pays the agent from escrow now. It cannot be undone, and the delivery can no longer be disputed.'}
                  </span>
                </span>
                <div className="flex flex-col gap-2 sm:items-end">
                  {review?.open === true ? (
                    <>
                      <Checkbox checked={a.disputeConfirmed} onChange={(e) => a.setDisputeConfirmed(e.target.checked)} label="It did not deliver what I asked" />
                      <Button intent="danger" size="s" onClick={() => void a.act('dispute')} busy={a.busy === 'dispute'} disabled={!a.disputeConfirmed}>
                        Open a dispute
                      </Button>
                    </>
                  ) : (
                    <span className="text-[12.5px] text-ink-3">{review?.open === false ? 'Dispute window closed' : 'Checking dispute window…'}</span>
                  )}
                </div>
              </div>
            )}
            {!dispute && phase === 'review' && (
              <p className="text-[12.5px] text-ink-3">
                Under the escrow&rsquo;s optimistic policy, doing nothing accepts the delivery: once the review window closes, the payment can be released to the agent. A dispute can only be opened while the window is open, and is decided by the policy&rsquo;s voters.
              </p>
            )}
          </div>
        )}

        {phase === 'reclaim' && owned && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-ink-2">The only possible destination is the wallet that funded it: yours.</p>
            <Button intent="primary" onClick={() => void a.act('reclaim')} busy={a.busy === 'reclaim'} disabled={!amount} className="self-start">
              {amount ? `Reclaim ${amount}` : 'Checking escrow currency…'}
            </Button>
          </div>
        )}


        {a.error && <Notice tone="bad">{a.error}</Notice>}
      </section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section aria-labelledby="timeline-title" className="flex flex-col gap-4">
          <h2 id="timeline-title" className="t-label">
            Timeline
          </h2>
          <ol className="flex flex-col">
            {timeline.map((step, i) => (
              <li key={step.id} className="grid grid-cols-[24px_minmax(0,1fr)] gap-4 pb-6 last:pb-0">
                <span className="relative flex justify-center">
                  <span
                    className={cn(
                      'z-10 mt-0.5 grid size-6 place-items-center rounded-full border',
                      step.state === 'complete' ? 'border-ok bg-ok text-paper' : step.state === 'current' ? 'border-ink bg-raised' : step.state === 'terminal' ? 'border-bad bg-bad-wash text-bad' : 'border-rule-strong bg-raised',
                    )}
                  >
                    {step.state === 'complete' ? <Icon.Check size={13} /> : step.state === 'current' ? <span className="size-2 rounded-full bg-ink pulse" /> : step.state === 'terminal' ? <Icon.Cross size={12} /> : null}
                  </span>
                  {i < timeline.length - 1 && <span className={cn('absolute top-7 h-[calc(100%-4px)] w-px', step.state === 'complete' ? 'bg-ok' : 'bg-rule')} aria-hidden />}
                </span>
                <div className="flex flex-col gap-1">
                  <span className={cn('text-sm font-medium', step.state === 'upcoming' && 'text-ink-3')}>{step.label}</span>
                  <span className="text-[13px] leading-snug text-ink-2">{step.detail}</span>
                  <span className="flex flex-wrap items-center gap-2 text-[12px] text-ink-3">
                    <span className="t-label">{step.source === 'onchain' ? 'On chain' : step.source === 'receipt' ? 'Receipt' : 'Pending'}</span>
                    {step.transactionHash && <TxLink hash={step.transactionHash} chainId={job.chainId} />}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <aside className="flex flex-col gap-5">
          <div className="flex flex-col gap-3 rounded-[14px] border border-rule bg-raised p-5 text-sm">
            <span className="t-label">The job</span>
            {/* The brief is the buyer's: shown to the wallet that funded it, as on the public evidence page. */}
            {owned ? (
              <p className="whitespace-pre-line break-words text-[13.5px] leading-relaxed text-ink-2">{job.task}</p>
            ) : (
              <p className="text-[13.5px] leading-relaxed text-ink-3">The brief is shown to the wallet that funded this job.</p>
            )}
            <Details summary="On-chain details">
              <dl className="flex flex-col gap-2 text-[13px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-3">Status</dt>
                  <dd className="t-readout">{STATUS_NAME[job.status]}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-ink-3">Provider</dt>
                  <dd><Address address={job.provider} chainId={job.chainId} /></dd>
                </div>
                {job.providerLabel && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-3">Delivered by</dt>
                    <dd>{job.providerLabel}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-3">Deadline</dt>
                  <dd>{new Date(job.expiredAt).toLocaleString()}</dd>
                </div>
                {job.hireTxHash && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-3">Funding tx</dt>
                    <dd><a className="t-readout link" href={`${explorerBaseFor(job.chainId)}/tx/${job.hireTxHash}`} target="_blank" rel="noreferrer noopener">{job.hireTxHash.slice(0, 10)}…</a></dd>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-3">Last read</dt>
                  <dd>{job.statusCheckedAt ? new Date(job.statusCheckedAt).toLocaleTimeString() : '—'}</dd>
                </div>
              </dl>
            </Details>
          </div>
          <Link href={`/agents/${job.agentChainId}/${job.agentTokenId}`} className="flex items-center justify-between rounded-[14px] border border-rule bg-raised p-4 text-sm hover:border-rule-strong">
            View the agent <Icon.Arrow size={15} />
          </Link>
          {owned && (phase === 'working' || phase === 'review') && <JobUpdates jobId={job.jobId} chainId={job.chainId} compact />}
          {(phase === 'working' || phase === 'disputed') && (
            <a href={supportMailto({ subject: 'Help with a Pokter job', jobId: job.jobId })} className="text-[13px] text-ink-3 hover:text-ink">
              Something wrong? Contact support
            </a>
          )}
        </aside>
      </div>

      {/*
        The public review and the private answer side by side, each saying
        who sees it. The review can be written once the job has ended with
        a delivery: settled, or rejected or refunded after the agent
        delivered. Until then the private question stands alone.
      */}
      {(job.status === 'SUBMITTED' || reviewable) && owned && (
        <section aria-labelledby="feedback-title" className="flex flex-col gap-4">
          <div>
            <h2 id="feedback-title" className="t-h3">How did the agent do?</h2>
            <p className="text-[13.5px] text-ink-2">
              {reviewable ? 'Share how this job went.' : 'Tell Pokter privately whether the answer helped. You can review the job once escrow settles.'}
            </p>
          </div>
          <div className={cn('grid items-start gap-4', reviewable ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,21rem)]' : 'max-w-xl')}>
            {reviewable && <ReviewForm job={job} />}
            <UsefulnessQuestion job={job} />
          </div>
        </section>
      )}
    </div>
  );
}

