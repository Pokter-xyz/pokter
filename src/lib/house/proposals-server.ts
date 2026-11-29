import 'server-only';

import { createPublicClient } from 'viem';
import { bsc } from 'viem/chains';

import { askProposalQuote } from '@/lib/briefs/proposal-quote';
import { getBriefStore } from '@/lib/briefs/store';
import { readTransport } from '@/lib/chain/rpc';
import { publicReadUrls } from '@/lib/chain/transport';
import { siteOrigin } from '@/lib/evidence/origin';

import { houseAccount, HouseAgentNotConfigured } from './keys';
import { HOUSE_PROPOSERS, runHouseProposals, type HouseBidBody, type HouseProposalsReport } from './proposals';
import { recordedRegistration } from './register';
import { readTokenContract } from './token-contract';

/** The proposal route's own handler (`POST /api/briefs/[id]/bids`). */
export type PlaceBid = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;

/* Mainnet, as the board and the agentic hire read it: public nodes first, NodeReal behind them when its key is set. */
function makeClient() {
  return createPublicClient({ chain: bsc, transport: readTransport(56, publicReadUrls(56, process.env.BSC_MAINNET_RPC_URL)) });
}
let mainnet: ReturnType<typeof makeClient> | null = null;

/**
 * Place a proposal through the proposal route's own handler, in-process, as
 * the provider MCP's `submit_proposal` does: the registry owner, the
 * signature, the signed price and the request's state are all checked by
 * the code every other proposal goes through, not by a copy of it. The
 * handler is the caller's to pass, so this module does not import a route.
 *
 * The request carries no forwarding header, so the route's rate limit
 * counts it in the shared bucket for callers it cannot place; three a run
 * is well inside that bucket's ten a minute.
 */
async function submitThrough(placeBid: PlaceBid, briefId: string, body: HouseBidBody) {
  const request = new Request(new URL(`/api/briefs/${encodeURIComponent(briefId)}/bids`, siteOrigin()).href, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'Pokter house proposals' },
    body: JSON.stringify(body),
  });
  const response = await placeBid(request, { params: Promise.resolve({ id: briefId }) });
  const payload = (await response.json().catch(() => ({}))) as { bid?: { id?: unknown }; error?: unknown };
  return {
    status: response.status,
    bidId: typeof payload.bid?.id === 'string' ? payload.bid.id : null,
    error: typeof payload.error === 'string' ? payload.error : null,
  };
}

/**
 * The sweep's `houseProposals` step: each house agent proposes on the open
 * requests it can do (`runHouseProposals`), with its own key, through the
 * proposal route. A house agent with no key here (any machine but
 * production) proposes nothing and says so.
 */
export function sweepHouseProposals({ deadlineAt, placeBid }: { deadlineAt: number; placeBid: PlaceBid }): Promise<HouseProposalsReport> {
  const store = getBriefStore();
  return runHouseProposals({
    proposers: HOUSE_PROPOSERS,
    openRequests: () => store.all('open'),
    memory: {
      attempt: (briefId, agent) => store.houseProposalAttempt(briefId, agent),
      record: (briefId, agent, outcome, reason, at) => store.recordHouseProposalAttempt(briefId, agent, outcome, reason, at),
    },
    deps: {
      now: () => Date.now(),
      deadlineAt,
      signer: (proposer) => {
        try {
          return houseAccount(proposer.definition);
        } catch (error) {
          if (error instanceof HouseAgentNotConfigured) return null;
          throw error;
        }
      },
      /* The id recorded when Pokter registered it, else the published one: a store without the cursor still knows it. */
      agentId: (proposer) => {
        try {
          return recordedRegistration(proposer.definition.slug, proposer.chainId) ?? proposer.agentId;
        } catch {
          return proposer.agentId;
        }
      },
      bidsFor: (briefId) => store.bidsFor(briefId),
      readToken: (address) => readTokenContract((mainnet ??= makeClient()), address),
      askQuote: askProposalQuote,
      submit: (briefId, body) => submitThrough(placeBid, briefId, body),
    },
  });
}
