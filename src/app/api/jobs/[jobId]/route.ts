import { NextResponse } from 'next/server';
import { getErc8183DeliverableUrl } from '@altananetwork/sdk';

import { ALTANA_NETWORK, altanaNetworkFor } from '@/lib/altana/client';
import { jobChainParam, missingJobMessage, otherJobChain } from '@/lib/jobs/href';
import { decodePokterJobEnvelope, decodeReferenceJobDescription } from '@/lib/erc8183/job-envelope';
import { jobIdentity } from '@/lib/erc8183/job-identity';
import { consumeRateLimit, requestClientKey } from '@/lib/security/rate-limit';
import { correctedErc8183Addresses } from '@/lib/erc8183/addresses';
import { findDeliverableUrl } from '@/lib/erc8183/deliverable-url';
import { historyClient } from '@/lib/erc8183/history-client';
import { getErc8183Job } from '@/lib/erc8183/job-read';
import type { HiredJob } from '@/lib/erc8183/types';
import { getJobStore } from '@/lib/erc8183/store';
import { jobAmountLabel } from '@/lib/erc8183/job-amount';
import { jobPaymentTokenOnChain } from '@/lib/erc8183/job-onchain';
import { estimatedFundedAt } from '@/lib/erc8183/dispute-window';
import { logAndPublic } from '@/lib/api/public-error';

export const dynamic = 'force-dynamic';

/*
 * The link is read from the narrow block range the job was submitted in, as
 * the sweep reads it, and from the SDK's scan of recent logs when that finds
 * nothing. The scan alone can take a minute on a public RPC, so a program
 * waiting for its answer could be told of none long after delivery. A
 * recovered job without its link is still useful; a request that hangs is not.
 */
function deliverableWithin(network: ReturnType<typeof altanaNetworkFor>, jobId: string, submittedAt: bigint, ms = 8_000): Promise<string | null> {
  const chainId = network.chainId === 56 ? 56 : 97;
  const lookup = findDeliverableUrl(historyClient(chainId), correctedErc8183Addresses(chainId).policy, BigInt(jobId), submittedAt).catch(() => undefined);
  return Promise.race([
    lookup.then((found) => found ?? getErc8183DeliverableUrl(network, BigInt(jobId))).then((u) => u ?? null).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}
export const maxDuration = 20;

/**
 * One job, read from chain by its id.
 *
 * The activity page has always told people that "an escrowed job hired
 * elsewhere can be recovered from chain by its job ID" and never gave them
 * anything to type it into. Records live in this browser's storage, so a
 * hire made on a phone is invisible on a laptop, and the only way back was
 * to be told there was no way back.
 *
 * Public, because the data is: ERC-8183 jobs are on a public chain and
 * anyone can already read this with a node. Its one write is adding a
 * genuine Pokter job the index lacks (see below). What the endpoint
 * does not do is decide whose job it is — it returns the funding wallet and
 * lets the caller compare, so the page can refuse to file somebody else's
 * job under your activity without pretending that is a secrecy boundary.
 *
 * Rate-limited because each call is an RPC round trip on infrastructure we
 * share with the sweep.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ jobId: string }> },
): Promise<NextResponse> {
  const limited = consumeRateLimit(`job-lookup:${requestClientKey(request)}`, {
    limit: 20,
    windowMs: 60_000,
  });
  if (!limited.allowed) {
    return NextResponse.json(
      { error: 'Too many lookups. Wait a moment and try again.' },
      { status: 429, headers: { 'retry-after': String(limited.retryAfterSeconds) } },
    );
  }

  const { jobId } = await context.params;
  if (!/^\d{1,18}$/.test(jobId)) {
    return NextResponse.json(
      { error: 'A job ID is a number, like 1372.' },
      { status: 400 },
    );
  }

  // The escrow the job is on (`?chain=`). Read-only, so any chain Pokter has
  // funded on is accepted, enabled for new hires or not.
  const chainId =
    jobChainParam(new URL(request.url).searchParams.get('chain')) ??
    // The site's own network, which is always one of the two Pokter funds on.
    jobChainParam(String(ALTANA_NETWORK.chainId)) ??
    97;
  const network = altanaNetworkFor(chainId);

  try {
    const onchain = await getErc8183Job(network, BigInt(jobId));

    /*
     * An id nobody has used reads back as a zero struct rather than an
     * error, so "no such job" and "someone else's job" arrive looking
     * identical. They are not: one is a typo and the other is a real job
     * that is not ours to hand over, and telling somebody their mistyped
     * id "exists on this contract" sends them looking for a job that was
     * never there.
     */
    const exists =
      onchain.client !== '0x0000000000000000000000000000000000000000';
    if (!exists) {
      /*
       * Before blaming the number, look on the other escrow. `?chain=`
       * defaults to the site's network, so a mainnet id asked for without
       * one lands here with nothing wrong but the chain.
       */
      const other = otherJobChain(chainId);
      const foundElsewhere = await getErc8183Job(altanaNetworkFor(other), BigInt(jobId))
        .then((j) => j.client !== '0x0000000000000000000000000000000000000000')
        .catch(() => false);
      return NextResponse.json(
        { error: missingJobMessage(jobId, chainId, foundElsewhere ? other : null) },
        { status: 404 },
      );
    }

    const envelope = decodePokterJobEnvelope(onchain.description);

    /*
     * Jobs from other projects share this contract — 37 of the 41 expired
     * ones on it are not Pokter's. Importing one would put a job Pokter
     * cannot describe, track or settle into somebody's activity list.
     */
    /*
     * Older Pokter jobs predate the envelope. If Pokter's own index recorded
     * the job when it was funded, that record is the identity source; the
     * chain still supplies every piece of state.
     */
    const indexed = envelope
      ? null
      : getJobStore()
          .all()
          .find((j) => j.jobId === jobId && j.chainId === chainId) ?? null;

    if (!envelope && indexed) {
      // This older row may predate the client column. Attach the funder only
      // when the task is already on chain: /api/jobs?client is public.
      const reference = decodeReferenceJobDescription(onchain.description);
      if (reference) getJobStore().setChainClient(chainId, jobId, onchain.client, reference.task);
      const deliverable =
        indexed.deliverableUrl ?? (['SUBMITTED', 'COMPLETED'].includes(onchain.statusName) ? await deliverableWithin(network, jobId, onchain.submittedAt) : null);
      const job: HiredJob = {
        ...indexed,
        // Records from before agentChainId existed are mainnet identities.
        agentChainId: indexed.agentChainId ?? 56,
        // This endpoint is public and these older jobs did not put the brief
        // on chain, so it is not returned. The funding device still has it.
        // A job written as the seller's signed quote alone carries its brief there.
        task: reference?.task ?? 'The brief for this job was not stored on chain, so it is only shown on the device that hired.',
        id: `${chainId}:${jobId}`,
        provider: onchain.provider,
        budgetRaw: onchain.budget.toString(),
        /* The index's token when it has one, else the escrow's; unknown stays null, never $U. */
        paymentToken: indexed.paymentToken ?? (await jobPaymentTokenOnChain(chainId, jobId)),
        expiredAt: new Date(Number(onchain.expiredAt) * 1000).toISOString(),
        status: onchain.statusName,
        statusCheckedAt: new Date().toISOString(),
        deliverableUrl: deliverable ?? indexed.deliverableUrl ?? null,
      };
      return NextResponse.json(jobResponse(job, onchain.client));
    }

    const identity = await jobIdentity(onchain.description, onchain.provider, chainId);
    if (!identity) {
      return NextResponse.json(
        {
          error:
            'That job exists on this contract but was not commissioned through Pokter, so there is nothing here to recover.',
        },
        { status: 404 },
      );
    }

    const now = new Date().toISOString();
    const deliverableUrl = ['SUBMITTED', 'COMPLETED'].includes(onchain.statusName)
      ? await deliverableWithin(network, jobId, onchain.submittedAt)
      : null;

    /*
     * Built from chain state and a Pokter identity: an on-chain envelope or
     * a reference-format quote whose negotiation Pokter recorded. Nothing
     * the caller sent is trusted beyond the id.
     *
     * `hiredAt` is unknown from chain: the contract records when a job
     * expires, not when it was funded. The index's record is used where
     * there is one, else an estimate from the deadline (`estimatedFundedAt`).
     */
    const known = getJobStore().all().find((j) => j.jobId === jobId && j.chainId === chainId);
    /*
     * The token is read from the escrow (`jobPaymentToken`) unless the index
     * already has it. A row recorded without one would be labelled "currency
     * not yet read" until the currency backfill reached it.
     */
    const paymentToken = known?.paymentToken ?? (await jobPaymentTokenOnChain(chainId, jobId));
    const hiredAt = known?.hiredAt ?? (await estimatedFundedAt(chainId, Number(onchain.expiredAt))).toISOString();
    const job: HiredJob = {
      id: `${chainId}:${jobId}`,
      jobId,
      chainId,
      isTestnet: chainId === 97,
      agentChainId: identity.agentChainId,
      agentTokenId: identity.agentTokenId,
      agentName: identity.agentName,
      providerLabel: identity.providerLabel,
      provider: onchain.provider,
      task: identity.task,
      budgetRaw: onchain.budget.toString(),
      paymentToken,
      expiredAt: new Date(Number(onchain.expiredAt) * 1000).toISOString(),
      hiredAt,
      hireTxHash: null,
      status: onchain.statusName,
      statusCheckedAt: now,
      deliverableUrl: deliverableUrl ?? null,
      settleTxHash: null,
    };

    /*
     * A Pokter job the index is missing, typically hired through another
     * deployment, joins it here, so the agent's track record and the
     * buyer's other devices see it. Nothing comes from the caller: the
     * identity proves it is Pokter's, the contract supplies its state and
     * its funder, and an unfunded job is left out, as /api/jobs/index
     * leaves it out.
     */
    const store = getJobStore();
    if (known) store.setChainClient(chainId, jobId, onchain.client, identity.task);
    else if (onchain.statusName !== 'OPEN') {
      store.record({ ...job, client: onchain.client });
    }

    return NextResponse.json(jobResponse(job, onchain.client));
  } catch (error) {
    return NextResponse.json(
      { error: `That job could not be read: ${logAndPublic('jobs/read', error)}` },
      { status: 502 },
    );
  }
}

/*
 * The job, its funder, and its amount in the job's own money. `amount` is
 * "2 USDT" or "0.1 $U", and "… base units (currency not yet read)" when the
 * escrow did not answer for the token: a reader is never handed a bare
 * `budgetRaw` to scale as eighteen-decimal $U.
 */
function jobResponse(job: HiredJob, client: string) {
  return { job, client, paymentToken: job.paymentToken ?? null, amount: jobAmountLabel(job) };
}
