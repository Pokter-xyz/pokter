import Link from 'next/link';

import { jobAmountLabel } from '@/lib/erc8183/job-amount';
import type { HiredJob } from '@/lib/erc8183/types';
import type { Hire } from '@/lib/hire/useHire';
import { shortAddress } from '@/lib/ui/format';
import { JobUpdates } from '@/features/workspace/JobUpdates';
import { Button, Spinner } from '@/ui/Button';
import { Notice } from '@/ui/Feedback';

/** The left side once the job is paid for: whether the agent has it, and what the buyer can do now. */
export function PaidHire({ hire, job, agentName, txUrl }: { hire: Hire; job: HiredJob; agentName: string; txUrl: (hash: string) => string }) {
  return (
    <>
      <div className="anim-rise">
        <h1 className="t-h2">Paid. Job #{job.jobId} is funded</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-ink-2">
          {jobAmountLabel(job)} is in escrow. {agentName} is paid only after it delivers and the review window passes without a successful dispute.
        </p>
        <p className="mt-3 flex items-start gap-2.5 text-[14px] leading-relaxed" role="status">
          {hire.notification === 'notifying' && <Spinner className="mt-1 shrink-0" />}
          <span>
            {hire.notification === 'notifying' && 'Telling the agent the job is funded…'}
            {hire.notification === 'accepted' && 'The agent verified the funded job and accepted the work.'}
            {hire.notification === 'rejected' && 'The agent saw the job but declined the delivery request. If nothing is delivered by the deadline, you reclaim the full amount.'}
            {hire.notification === 'failed' && `Pokter could not confirm the agent took the job (${hire.notificationDetail ?? 'no detail'}). It may still deliver: Pokter checks the chain for its delivery. The job stays funded; if nothing arrives by the deadline, you reclaim it.`}
            {hire.notification === 'not-applicable' && hire.notificationDetail}
            {hire.notification === 'idle' && 'Waiting to notify the agent.'}
          </span>
        </p>
      </div>
      {/* The chain held something other than what was asked for: said here, because this is where it is read. */}
      {hire.reconcileNote && <Notice tone="watch" title="Check this job">{hire.reconcileNote}</Notice>}
      <dl className="flex flex-wrap gap-x-10 gap-y-4 text-[14px]">
        <div>
          <dt className="text-[13px] text-ink-3">Deadline</dt>
          <dd>{new Date(job.expiredAt).toLocaleString()}</dd>
        </div>
        <div>
          <dt className="text-[13px] text-ink-3">Provider</dt>
          <dd className="t-readout">{shortAddress(job.provider)}</dd>
        </div>
        {job.hireTxHash && (
          <div>
            <dt className="text-[13px] text-ink-3">Transaction</dt>
            <dd>
              <a href={txUrl(job.hireTxHash)} target="_blank" rel="noreferrer noopener" className="t-readout link">
                {job.hireTxHash.slice(0, 10)}…
              </a>
            </dd>
          </div>
        )}
      </dl>
      <JobUpdates jobId={job.jobId} chainId={job.chainId} />
      {hire.active.mode === 'external' && !hire.revoked && (
        <Notice
          tone="neutral"
          title="Optional: clear the leftover approval"
          action={
            <Button size="s" intent="secondary" onClick={hire.revokeAllowance} busy={hire.revoking}>
              Revoke approval
            </Button>
          }
        >
          The approval was for exactly the budget and has been used. Revoking sets it to zero, which costs a small network fee and is not required.
        </Notice>
      )}
      <Link href="/discover" className="link self-start text-[14px]">Hire another agent</Link>
    </>
  );
}
