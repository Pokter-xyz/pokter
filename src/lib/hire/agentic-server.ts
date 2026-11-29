import 'server-only';

import { buildHireCalls } from '@altananetwork/sdk';
import { createPublicClient, getAddress, isAddress, type Address } from 'viem';
import { bsc } from 'viem/chains';

import type { PreparedHire } from '@/lib/assistant/hire-request';
import type { PreparedHireRecord } from '@/lib/assistant/prepared-store';
import { readTransport } from '@/lib/chain/rpc';
import { publicReadUrls } from '@/lib/chain/transport';
import { correctedErc8183Addresses } from '@/lib/erc8183/addresses';
import { deliverySecondsFor } from '@/lib/erc8183/deadline';
import { getJobStore } from '@/lib/erc8183/store';
import { AGENTIC_CHAIN_ID, nextAgenticCall, type AgenticNext, type AgenticQuote, type AgenticReader, type AgenticTerms } from './agentic';

/**
 * The next call of a prepared hire for a wallet that signs one call at a
 * time, read from the chain: shared by the JSON route an assistant drives
 * through the wallet's CLI (`/api/hire/agentic`) and the plain-text one
 * Binance AI Pro reads (`/board/hire.txt`), so both hand out exactly the
 * same calls, built from the same prepared terms.
 *
 * The routes it reaches (the agent's fresh price, the job index, the
 * agent's notice) are passed in, so this module never imports a route.
 */

/** A request to one of Pokter's own routes, carrying the caller's headers so it is rate-limited and logged as them. */
export type InnerRequest = (path: string, payload: unknown) => Request;

export function innerRequestFor(request: Request): InnerRequest {
  const passed: Record<string, string> = Object.fromEntries(
    ['fly-client-ip', 'x-forwarded-for', 'user-agent', 'x-forwarded-host', 'x-forwarded-proto'].flatMap((header) =>
      request.headers.get(header) ? [[header, request.headers.get(header) as string]] : [],
    ),
  );
  const origin = new URL(request.url).origin;
  return (path, payload) =>
    new Request(new URL(path, origin).href, { method: 'POST', headers: { ...passed, 'content-type': 'application/json' }, body: JSON.stringify(payload) });
}

export interface AgenticRoutes {
  /** `/api/hire/quote`: the agent's signed price for the brief. */
  quote: (request: Request) => Promise<Response>;
  /** `/api/jobs/index`: record the funded job against its prepared hire. */
  index: (request: Request) => Promise<Response>;
  /** `/api/notify-funded`: tell the agent its job is funded. */
  notify: (request: Request) => Promise<Response>;
}

export type AgenticAnswer =
  | { ok: true; next: AgenticNext & { indexed?: boolean; agentNotified?: boolean }; record: PreparedHireRecord }
  | { ok: false; status: number; error: string };

/**
 * Where a prepared hire stands for this wallet, and the next call when
 * there is one. The first time it is seen funded, the job is indexed
 * against the hire and the agent is told, as the browser hire does.
 */
export async function agenticNextFor(input: {
  requestKey: string;
  wallet: Address;
  jobId: string | null;
  searchFrom: string | null;
  inner: InnerRequest;
  routes: AgenticRoutes;
  /** The delivery days of the proposal this hire carries out, when the prepared hire does not name it. */
  deliverDays?: number;
}): Promise<AgenticAnswer> {
  const record = getJobStore().preparedHire(input.requestKey);
  if (!record) return { ok: false, status: 404, error: 'No prepared hire has that key. Prepare the hire first.' };
  if (record.chainId !== AGENTIC_CHAIN_ID) {
    return {
      ok: true,
      record,
      next: { state: 'stopped', jobId: null, reason: `This hire was prepared to fund on chain ${record.chainId}. An Agentic Wallet funds hires on BNB Smart Chain mainnet (56): prepare it again for chain 56.` },
    };
  }
  let prepared: PreparedHire;
  try {
    prepared = JSON.parse(record.request) as PreparedHire;
  } catch {
    return { ok: false, status: 409, error: 'The prepared hire could not be read. Prepare it again.' };
  }

  const terms: AgenticTerms = {
    agent: { chainId: record.agentChainId, tokenId: record.agentTokenId, name: prepared.agent.name, category: prepared.agent.category },
    provider: getAddress(record.provider),
    providerLabel: prepared.terms.provider.label,
    task: record.task,
    token: { address: getAddress(record.token), symbol: prepared.terms.token.symbol, decimals: prepared.terms.token.decimals },
    amountRaw: BigInt(record.amountRaw),
    owner: record.owner && isAddress(record.owner, { strict: false }) ? getAddress(record.owner) : null,
    jobId: record.jobId,
    /* A hire from a chosen proposal allows the days that proposal promised, as the hire page does. */
    deliverySeconds: deliverySecondsFor(prepared.proposal?.deliverDays ?? input.deliverDays),
  };
  const addresses = correctedErc8183Addresses(AGENTIC_CHAIN_ID);
  const next = await nextAgenticCall({
    terms,
    wallet: input.wallet,
    addresses: addresses as never,
    reader: chainReader(addresses as never),
    freshQuote: () => freshQuote(terms, input.inner, input.routes.quote),
    buildDefaultCalls: buildHireCalls as never,
    jobId: input.jobId ? BigInt(input.jobId) : null,
    searchFrom: input.searchFrom ? BigInt(input.searchFrom) : null,
  });
  if (next.state === 'funded' && !record.jobId) {
    /* The first time this hire is seen funded: index it against the prepared hire and tell the agent, as the browser does. */
    const indexed = await input.routes.index(input.inner('/api/jobs/index', { chainId: AGENTIC_CHAIN_ID, jobId: next.jobId, requestKey: input.requestKey }));
    const notified = await input.routes.notify(
      input.inner('/api/notify-funded', { agentChainId: record.agentChainId, tokenId: record.agentTokenId, jobId: next.jobId, provider: record.provider, escrowChainId: AGENTIC_CHAIN_ID }),
    );
    return { ok: true, record, next: { ...next, indexed: indexed.ok, agentNotified: notified.ok } };
  }
  return { ok: true, record, next };
}

/* The agent's price for exactly the prepared brief, asked afresh through the route every hire uses. */
async function freshQuote(terms: AgenticTerms, inner: InnerRequest, quoteRoute: AgenticRoutes['quote']): Promise<AgenticQuote | { error: string }> {
  const response = await quoteRoute(
    inner('/api/hire/quote', { chainId: terms.agent.chainId, tokenId: terms.agent.tokenId, task: terms.task, category: terms.agent.category, escrowChainId: AGENTIC_CHAIN_ID, preferredToken: terms.token.address }),
  );
  const body = (await response.json().catch(() => ({}))) as {
    quote?: { negotiationHash: string; providerSignature: string; priceRaw: string; currency: string; expiresAt: string | null; domain: { chainId: number; verifyingContract: string } | null; anchor?: Record<string, unknown> | null };
    escrowChainId?: number;
    task?: string;
    error?: string;
  };
  if (!response.ok || !body.quote) return { error: body.error ?? 'The agent did not return a signed price for this brief. Nothing was sent.' };
  const q = body.quote;
  const expiresAt = q.expiresAt ? Math.floor(Date.parse(q.expiresAt) / 1000) : undefined;
  const domain = q.domain ? { chainId: q.domain.chainId, verifyingContract: getAddress(q.domain.verifyingContract) } : undefined;
  return {
    quote: { negotiationHash: q.negotiationHash, providerSignature: q.providerSignature, priceRaw: q.priceRaw, expiresAt, domain, anchor: q.anchor ?? undefined },
    intent: {
      provider: terms.provider,
      task: body.task ?? terms.task,
      amountRaw: q.priceRaw,
      currency: q.currency as Address,
      chainId: body.escrowChainId ?? domain?.chainId ?? Number.NaN,
      verifyingContract: domain?.verifyingContract ?? null,
      expiresAt: expiresAt ?? null,
      negotiationHash: q.negotiationHash,
    },
  };
}

const COMMERCE_ABI = [
  { name: 'jobCounter', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'jobPaymentToken', type: 'function', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'address' }] },
  {
    name: 'getJob', type: 'function', stateMutability: 'view', inputs: [{ name: 'jobId', type: 'uint256' }],
    outputs: [{ type: 'tuple', components: [
      { name: 'id', type: 'uint256' }, { name: 'client', type: 'address' }, { name: 'provider', type: 'address' }, { name: 'evaluator', type: 'address' },
      { name: 'description', type: 'string' }, { name: 'budget', type: 'uint256' }, { name: 'expiredAt', type: 'uint256' }, { name: 'status', type: 'uint8' },
      { name: 'hook', type: 'address' }, { name: 'submittedAt', type: 'uint256' }, { name: 'deliverable', type: 'bytes32' },
    ] }],
  },
] as const;
const ROUTER_ABI = [{ name: 'jobPolicy', type: 'function', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'address' }] }] as const;
const POLICY_ABI = [{ name: 'disputeWindow', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint64' }] }] as const;
const ERC20_ABI = [
  { name: 'allowance', type: 'function', stateMutability: 'view', inputs: [{ type: 'address' }, { type: 'address' }], outputs: [{ type: 'uint256' }] },
  { name: 'balanceOf', type: 'function', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'uint256' }] },
] as const;

function chainReader(addresses: { commerce: Address; router: Address; policy: Address }): AgenticReader {
  const client = createPublicClient({ chain: bsc, transport: readTransport(AGENTIC_CHAIN_ID, publicReadUrls(AGENTIC_CHAIN_ID, process.env.BSC_MAINNET_RPC_URL)) });
  return {
    jobCounter: () => client.readContract({ address: addresses.commerce, abi: COMMERCE_ABI, functionName: 'jobCounter' }),
    job: (jobId) => client.readContract({ address: addresses.commerce, abi: COMMERCE_ABI, functionName: 'getJob', args: [jobId] }),
    jobPolicy: (jobId) => client.readContract({ address: addresses.router, abi: ROUTER_ABI, functionName: 'jobPolicy', args: [jobId] }),
    jobToken: (jobId) => client.readContract({ address: addresses.commerce, abi: COMMERCE_ABI, functionName: 'jobPaymentToken', args: [jobId] }),
    allowance: (token, owner, spender) => client.readContract({ address: token, abi: ERC20_ABI, functionName: 'allowance', args: [owner, spender] }),
    balance: (token, owner) => client.readContract({ address: token, abi: ERC20_ABI, functionName: 'balanceOf', args: [owner] }),
    disputeWindow: async () => Number(await client.readContract({ address: addresses.policy, abi: POLICY_ABI, functionName: 'disputeWindow' })),
  };
}
