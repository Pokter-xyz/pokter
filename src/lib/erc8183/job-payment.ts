import { parseUnits, type Address } from 'viem';

import { decodePokterJobEnvelope } from '@/lib/erc8183/job-envelope';
import { signedTermsOf } from '@/lib/erc8183/reference-delivery';
import { formatAmount, hireTokenAt } from '@/lib/network/tokens';

/** What the escrow says about a funded job, as `getJob` returns it. */
export interface FundedJob {
  description: string;
  budget: bigint;
  provider: Address;
  evaluator: Address;
  hook: Address;
}

/** The escrow a job is on, and the token that job is bound to (`jobPaymentToken`, not the escrow's default). */
export interface JobEscrow {
  chainId: number;
  commerce: string;
  router: string;
  paymentToken: string;
}

/**
 * Why a funded job would not pay one of Pokter's own agents properly, or
 * null when it would. Asked before the work is done, because the escrow lets
 * anyone fund a job of any amount naming any wallet.
 *
 * A job written as the agent's signed quote owes the price signed, even
 * after the quote expires: the signature covers the brief too, so an old
 * quote only ever buys that one answer. Any other job owes today's list
 * price. Pokter's envelope can be written with no quote, or with one whose
 * terms are not in it, so a price it states is only the buyer's word.
 */
export async function jobPaymentProblem(job: FundedJob, escrow: JobEscrow, listPrice: number): Promise<string | null> {
  const { chainId, router, paymentToken } = escrow;
  /* The evaluator decides who is paid and the hook can stop a delivery, so either one in the buyer's hands could take the work and keep the money. */
  if (!same(job.evaluator, router) || !same(job.hook, router)) return 'This job is not settled by the escrow’s own router, so payment for it is not assured.';

  let owed: bigint;
  if (decodePokterJobEnvelope(job.description)) {
    const token = hireTokenAt(chainId, paymentToken);
    if (!token) return 'This job is funded in a token this agent does not take.';
    owed = parseUnits(String(listPrice), token.decimals);
  } else {
    const signed = await signedTermsOf({ description: job.description, provider: job.provider, escrow });
    if (!signed.ok) return signed.reason;
    owed = signed.priceRaw;
  }
  if (job.budget >= owed) return null;
  const amount = (raw: bigint) => formatAmount(chainId, paymentToken, raw)?.label ?? `${raw} units`;
  return `This job pays ${amount(job.budget)} and the price is ${amount(owed)}.`;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
