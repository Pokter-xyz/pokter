import 'server-only';

import { correctedErc8183Addresses } from '@/lib/erc8183/addresses';
import { jobPaymentTokenOnChain } from '@/lib/erc8183/job-onchain';
import { jobPaymentProblem, type FundedJob } from '@/lib/erc8183/job-payment';

/**
 * `jobPaymentProblem` for a job on chain: its text ready for the buyer, or
 * null when the job pays. Throws when the escrow does not say which token it
 * holds. That is a fault to retry, not a reason to refuse a paid job.
 */
export async function fundedPaymentProblem(chainId: number, jobId: string, job: FundedJob, listPrice: number): Promise<string | null> {
  const paymentToken = await jobPaymentTokenOnChain(chainId, jobId);
  if (!paymentToken) throw new Error('The token this job is funded in could not be read. Try again shortly.');
  const { commerce, router } = correctedErc8183Addresses(chainId);
  const problem = await jobPaymentProblem(job, { chainId, commerce, router, paymentToken }, listPrice);
  return problem && `${problem} Nothing was submitted; the escrow stays reclaimable.`;
}
