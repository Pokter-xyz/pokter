import { jobAmountLabel } from '@/lib/erc8183/job-amount';
import type { HiredJob } from '@/lib/erc8183/types';
import type { PayOption } from './pay-with';

/**
 * What a paid receipt may say, read from the job and never from the form.
 *
 * The form goes on describing the next hire: once the escrow has the money,
 * the wallet is short of it, and the page would work out a swap that never
 * happened. And the job is not always the one on the form. Finishing an
 * earlier payment, or finding on chain that one went through, ends on this
 * same page with another brief, another amount and sometimes another agent.
 */
export function paidReceipt(job: HiredJob, form: { agent: { chainId: number; tokenId: string }; task: string; swap: PayOption | null }): {
  /** What the escrow holds, in the job's own money. */
  amount: string;
  /** This is the hire the form describes, so its terms are this job's terms. */
  fromForm: boolean;
  sameAgent: boolean;
  /** The swap this hire began with; none for a job the form does not describe. */
  swap: PayOption | null;
} {
  const sameAgent = job.agentTokenId === form.agent.tokenId && (job.agentChainId === undefined || job.agentChainId === form.agent.chainId);
  const fromForm = sameAgent && job.task === form.task;
  return { amount: jobAmountLabel(job), fromForm, sameAgent, swap: fromForm ? form.swap : null };
}
