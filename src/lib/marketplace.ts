import 'server-only';

import {
  countAgents,
  getAgent,
  listAgents,
  listFeedbacks,
  searchAgents,
} from '@/lib/scan/client';
import { withLastReading } from '@/lib/scan/last-reading';
import { getRegistryMirror } from '@/lib/scan/mirror';
import type { ChainId, ScanAgent, ScanAgentDetail } from '@/lib/scan/types';
import { BSC_MAINNET, BSC_TESTNET } from '@/lib/scan/types';
import { chosenCategory, classify, scoreCategories, CATEGORIES } from '@/lib/agents/categories';
import type { Category } from '@/lib/agents/categories';
import { toAttestation, type Attestation } from '@/lib/proof/attestation';
import { resolveAttestationAuthors } from '@/lib/proof/attestation-authors';
import { catalogueImagesFor } from '@/lib/registry/image';
import { registryOwner } from '@/lib/registry/onchain';
import { summariseProof, type ProofSummary } from '@/lib/proof/engine';
import { probeAgent, type LiveReading } from '@/lib/proof/prober';
import { mapWithConcurrency } from '@/lib/concurrency';
import { cache } from 'react';

import { timed, timedSync } from '@/lib/health/span';
import {
  catalogueSuggestion,
  suggestionsByCategory,
  type Suggestion,
} from '@/lib/find/suggested';

import { getProbeStore, type ProbeRecord, type QuoteRecord } from '@/lib/history/store';
import { requestQuote } from '@/lib/erc8183/quote';
import { escrowChainForCurrency } from '@/lib/network/escrow';
import { buildTrackRecord, type TrackRecord } from '@/lib/history/record';
import { toSweepAttestation } from '@/lib/history/attest';
import { computeScore } from '@/lib/score/engine';
import { ScanError } from '@/lib/scan/client';
import type { PokterScore } from '@/lib/score/types';
import type { AgentEconomicHistory } from '@/lib/erc8183/economic-history';
import { agentHistory, agentPaidWork, type PaidWork } from '@/lib/agent/credited-history';
import type { EscrowRecord } from '@/lib/agent/escrow-record';
import { agentRecordJobs } from '@/lib/agent/record-jobs';
import { buyerCounts, type BuyerCounts } from '@/lib/agent/buyers';
import { getReviewStore } from '@/lib/reviews/store';
import { agentBoardRating, type BoardRating } from '@/lib/board/ratings';
import { agentIdHolderSet } from '@/lib/board/server';
import { isPromotableAgent } from '@/lib/agents/eligibility';
import { capPerOwner, preferDistinctOwners } from '@/lib/agents/diversity';
import { getAssayStore } from '@/lib/assay/store';
import { getWalletActivityStore } from '@/lib/activity/store';
import { getFunderStore } from '@/lib/funding/store';
import { getCapabilityStore } from '@/lib/capability/store';
import { getQuestStore } from '@/lib/quest/store';
import { declaredAction, onChainSummary, type CapabilityRead, type Declared } from '@/lib/capability/match';
import { reviewCoordination, type Coordination } from '@/lib/proof/coordination';
import type { WalletActivity } from '@/lib/activity/reading';
import { assayForCategory } from '@/lib/assay/catalog';
import { passedCheck } from '@/lib/assay/standing';
import type { SearchableAgent } from '@/lib/search/match';
import { catalogueVersion } from '@/lib/catalogue-version';
export { preferDistinctOwners };

/**
 * How many listings one publisher may hold in a single category shelf.
 *
 * Two, because one shows the publisher exists and two shows they have
 * range, while seventeen shows only that minting is cheap.
 */
export const MAX_LISTINGS_PER_OWNER_PER_CATEGORY = 2;
type SearchableWithHistory = SearchableAgent & { history: AgentEconomicHistory };

/** Each agent's registered wallet, from the table the capability sweep reads, keyed `chain:token`. */
function agentWallets(): Map<string, string> {
  return new Map(getQuestStore().allAgentWallets().map((row) => [`${row.chainId}:${row.tokenId}`, row.wallet]));
}

/** The card's one-word reading of what the agent's own wallet does on chain. */
function onChainOf(agent: ScanAgent, category: Category | 'unclassified', wallets: Map<string, string>) {
  const wallet = wallets.get(`${agent.chain_id}:${agent.token_id}`) ?? null;
  return onChainSummary({
    category,
    description: agent.description,
    wallet,
    reads: wallet ? getCapabilityStore().reads(wallet) : [],
    chainLabel: (chainId) => (chainId === 56 ? 'BNB Chain' : 'BNB Testnet'),
  });
}

function passedCategoryCheck(agent: ScanAgent, category: Category | 'unclassified'): boolean {
  const assay = assayForCategory(category);
  if (!assay) return false;
  const run = getAssayStore().latest({ chainId: agent.chain_id, tokenId: agent.token_id }, assay.id);
  return passedCheck(run);
}

/**
 * Retrieval is deliberately hybrid.
 *
 * Semantic search finds agents that describe the job in their own words, but it
 * reliably misses agents whose name *is* the keyword — searching it for grid
 * strategies returns generic trading bots while thirteen agents with "Grid" in
 * the title sit unretrieved. Keyword search catches exactly those. Neither path
 * alone covers a category; the classifier then filters both.
 */
const KEYWORD_TERMS: Record<Category, string[]> = {
  rebalancing: ['rebalanc', 'allocation'],
  'grid-trading': ['grid', 'ladder'],
  yield: ['yield', 'vault'],
  'health-factor': ['health factor', 'liquidation'],
  'token-safety': ['honeypot', 'token safety'],
  research: ['research', 'due diligence'],
  trading: ['trading', 'trade execution'],
  content: ['content creation', 'copywriting'],
};

const DISCOVERY_QUERIES: Record<Category, string[]> = {
  rebalancing: ['portfolio rebalancing agent maintaining target allocation'],
  'grid-trading': ['grid trading bot buy low sell high ladder'],
  yield: ['yield optimiser moving capital to the best APY'],
  'health-factor': ['health factor monitor preventing loan liquidation'],
  'token-safety': ['token safety screen honeypot sellability contract risk'],
  research: ['research agent cited report due diligence'],
  trading: ['trading agent trade plan spot execution'],
  content: ['content writer blog social media copy'],
};

/** A marketplace listing: a registry agent plus what we can prove about it. */
export interface Listing {
  agent: ScanAgent;
  /**
   * `unclassified` only for an agent reached by name rather than through a
   * category listing — see `searchByName`. Everything built by
   * `listCategory` carries a marketplace category.
   */
  category: Category | 'unclassified';
  confidence: number;
  /** Cheap, list-level signal. Full proof is computed on the detail page. */
  attestationCount: number;
  /**
   * The last price this agent quoted for itself, if it has ever quoted one.
   *
   * Undefined where the caller did not join the quote store; null where it
   * did and the agent has never answered a price enquiry. The card has to
   * tell those apart, because "we did not ask" and "it would not say" are
   * different facts about an agent.
   */
  quote?: QuoteRecord | null;
  /**
   * Whether that quote is in money this escrow can actually pay.
   *
   * Undefined where the caller did not join the quote store, and where the
   * agent has never quoted — "it names no price" is not a payment problem,
   * because the buyer sets the budget and the job settles anyway.
   *
   * It is false for a quote denominated in another chain's token, which is
   * the common case: the two ERC-8183 deployments settle in different
   * contracts, a seller quotes in whichever it thinks it settles in, and a
   * quote in chain 56's $U verifies perfectly and still cannot be paid out
   * of a chain 97 escrow. Nothing about the agent looks wrong — it answers
   * every probe and signs an honest price — so this is the one fact that
   * separates a listing that can complete a hire from one that cannot.
   */
  quotePayable?: boolean;
  /**
   * Its card last said the endpoint needs credentials, so Pokter cannot carry
   * a task to it or tell it a job is funded. Absent when never read.
   */
  requiresAuth?: boolean;
}

/**
 * Whether a quote is denominated in the token an enabled escrow settles in.
 *
 * Only the currency. A missing or mismatched signing domain also stops a
 * hire, but that is re-negotiated at funding time by the quote route,
 * which refuses on a mismatch — and no seller in the catalogue publishes a
 * domain today, so treating its absence as unhireable would empty the
 * list on a rule the funding step already enforces properly. The currency
 * is the part nothing downstream can repair: the escrow holds one token
 * and pays out in it.
 *
 * Undefined, not false, when there is no quote to judge.
 */
function payable(quote: QuoteRecord | undefined): boolean | undefined {
  if (!quote) return undefined;
  // Any enabled escrow will do: the hire is funded on whichever settles in
  // the quoted token (see `escrowChainForHire`).
  return escrowChainForCurrency(quote.currency) !== null;
}

function dedupe(agents: ScanAgent[]): ScanAgent[] {
  const seen = new Set<string>();
  return agents.filter((a) => {
    if (seen.has(a.token_id)) return false;
    seen.add(a.token_id);
    return true;
  });
}

/**
 * Collapse clone farms.
 *
 * Large parts of the registry are minted in bulk: dozens of agents sharing one
 * identical description ("Automated portfolio rebalancing") under sequential
 * names. Showing four of them crowds out real agents and tells the user nothing,
 * so we keep the best-evidenced representative of each identical description.
 */
function collapseClones(listings: Listing[]): Listing[] {
  const best = new Map<string, Listing>();

  for (const listing of listings) {
    const key = (listing.agent.description ?? '').trim().toLowerCase();
    // Agents with no description at all are not necessarily clones of each
    // other, so they are keyed individually and always kept.
    const dedupeKey = key === '' ? `__unique:${listing.agent.token_id}` : key;

    const incumbent = best.get(dedupeKey);
    if (!incumbent || rank(listing) > rank(incumbent)) {
      best.set(dedupeKey, listing);
    }
  }

  return [...best.values()];
}

/**
 * Ordering signal. Evidence dominates; after that we prefer agents that publish
 * a service endpoint, since an agent we can probe is one the user can actually
 * watch — which is the entire promise of the marketplace.
 */
function rank(listing: Listing): number {
  const probeable = (listing.agent.supported_protocols ?? []).length > 0 ? 1 : 0;
  return (
    listing.attestationCount * 1000 +
    probeable * 100 +
    listing.confidence * 10 +
    listing.agent.total_score / 100
  );
}

/**
 * Build the listing set for one category.
 *
 * Ordering puts agents that carry *any* on-chain evidence first — in a registry
 * where the median agent is unproven, having a record at all is the strongest
 * differentiator we can surface cheaply.
 */
/**
 * One category's listings and how many of its registry reads failed.
 *
 * Each read swallows its own failure so one bad query cannot take the
 * category down, and that is kept. What was lost was the count: a category
 * whose every read failed came back as an empty list, indistinguishable
 * from a category with no agents in it, so an outage reached the reader as
 * "nothing matches".
 *
 * When reads do fail, the candidates are topped up from Pokter's own last
 * reading of each agent, which the single-agent reads keep. Those rows go
 * through the same classifier and ranking as live ones, so nothing is
 * listed here that a live read would not have listed; what changes is only
 * how recently it was read, which `readAt` carries out to the reader.
 */
const gatherCategory = cache(async function gatherCategory(
  category: Category,
  chainId: ChainId,
  limit: number,
): Promise<{ candidates: ScanAgent[]; failed: number; total: number; fromLastReading: number; readAt: string | null }> {
  const queries = DISCOVERY_QUERIES[category];

  const empty = { items: [] as ScanAgent[], total: 0, limit: 0, offset: 0 };

  const lookups: (() => Promise<typeof empty>)[] = [
    ...queries.map((q) => () => searchAgents(q, { chainId, limit: 12 })),
    ...KEYWORD_TERMS[category].map(
      (term) => () => listAgents({ chainId, search: term, limit: 20 }),
    ),
  ];

  // Concurrency was capped at 3 to stay inside the anonymous 30/min limit. With
  // a key the ceiling is 600/min, and the real cost is now latency rather than
  // quota — so the slow semantic queries run alongside each other instead of
  // queueing behind one another.
  let failed = 0;
  const pages = await mapWithConcurrency(lookups, 6, (run) =>
    run().catch(() => {
      failed += 1;
      return empty;
    }),
  );

  const { candidates, fromLastReading, readAt } = withLastReading(
    dedupe(pages.flatMap((p) => p.items)),
    failed,
    () => KEYWORD_TERMS[category].flatMap((term) => getRegistryMirror().search(chainId, term, limit * 3)),
  );

  return { candidates, failed, total: lookups.length, fromLastReading, readAt };
});

/** An agent as this category lists it. Its score there is what the category's own terms found, whoever placed it. */
function listingIn(category: Category, agent: ScanAgent): Listing {
  const confidence = scoreCategories(agent).find((score) => score.category === category)?.confidence ?? 0;
  return { agent, category, confidence, attestationCount: agent.total_feedbacks };
}

/** The candidates Pokter's classifier agrees belong in this category, ranked and capped. */
function shelve(category: Category, candidates: ScanAgent[], limit: number): Listing[] {
  const scored = candidates.filter((agent) => classify(agent) === category).map((agent) => listingIn(category, agent));

  /*
   * Collapse, rank, then cap. The cap runs on ranked input so a publisher
   * keeps their strongest listings rather than whichever the registry
   * happened to return first.
   */
  return capPerOwner(
    collapseClones(scored).sort((a, b) => rank(b) - rank(a)),
    MAX_LISTINGS_PER_OWNER_PER_CATEGORY,
  ).slice(0, limit);
}

/**
 * Throws when every registry read for the category failed and the last
 * reading held nothing either: that is an outage, not an empty category.
 */
export async function listCategory(
  category: Category,
  { chainId = BSC_MAINNET, limit = 8 }: { chainId?: ChainId; limit?: number } = {},
): Promise<Listing[]> {
  const read = await gatherCategory(category, chainId, limit);
  const listings = shelve(category, read.candidates, limit);
  if (read.total > 0 && read.failed === read.total && listings.length === 0) {
    throw new Error(`The registry did not answer any read for ${category} on chain ${chainId}.`);
  }
  return listings;
}

/** The full marketplace: every category, fetched in parallel, treated equally. */
/**
 * Both chains the campaign recognises, unless a caller names one.
 *
 * The catalogue was mainnet only, which made Pokter unusable for the half
 * of the campaign that matters most to a builder. BNB's rules accept an
 * agent "registered on the ERC-8004 identity registry (chain 56 or 97)",
 * and separately require that it "has performed at least 5 onchain
 * actions" — a bar no mainnet-registered agent can clear here, because
 * escrow settles on testnet and Pokter's own seller performs every
 * delivery in their place.
 *
 * A testnet-registered agent is on the escrow chain. It receives the job,
 * delivers it itself, and those are its own transactions. Listing chain 97
 * is therefore not a preference about which registry is nicer; it is the
 * only route by which anyone building on Pokter can satisfy the build
 * track at all.
 *
 * Mainnet stays listed. It is the larger registry, the census rests on it,
 * and an agent being unable to execute does not make it uninteresting to a
 * buyer who wants a written assessment.
 */
export const LISTED_CHAINS: ChainId[] = [BSC_MAINNET, BSC_TESTNET];

export async function listMarketplace(
  options: { chainId?: ChainId; limit?: number } = {},
): Promise<{ category: Category; listings: Listing[] }[]> {
  return (await listMarketplaceWithStatus(options)).sections;
}

/**
 * The same listing, plus whether the registry could be reached at all.
 *
 * Every per-category read swallows its own failure so one bad query cannot
 * take the whole catalogue down. That is right, and it also meant an outage
 * rendered as "no agent matches these filters" — a statement about the
 * reader's filters when the truth was that nothing was asked. `unreachable`
 * is true only when every read failed, so a partial outage still lists what
 * came back.
 */
export async function listMarketplaceWithStatus(
  options: { chainId?: ChainId; limit?: number } = {},
): Promise<{
  sections: { category: Category; listings: Listing[] }[];
  unreachable: boolean;
  /** Categories where some or all registry reads failed, so listings may be missing. */
  incomplete: Array<{ category: Category; chainId: ChainId }>;
  /**
   * When the newest listing that came from Pokter's own last reading was
   * read, or null if every listing here came from a live read. A reader
   * told the registry is not answering needs to know how old the answer
   * they are looking at is.
   */
  lastReadAt: string | null;
}> {
  const chains = options.chainId ? [options.chainId] : LISTED_CHAINS;
  const limit = options.limit ?? 8;
  let attempts = 0;
  let failures = 0;
  let lastReadAt: string | null = null;
  const incomplete: Array<{ category: Category; chainId: ChainId }> = [];

  // All categories at once. The inner fan-out is what used to trip the
  // rate limit; with a key in place, serialising categories only adds the
  // slowest semantic query's latency four times over.
  const gathered = await mapWithConcurrency(CATEGORIES, 4, async ({ id }) => {
    const perChain = await mapWithConcurrency(chains, 2, async (chainId) => {
      attempts += 1;
      const read = await gatherCategory(id, chainId, limit).catch(() => ({ candidates: [] as ScanAgent[], failed: 1, total: 1, fromLastReading: 0, readAt: null }));
      if (read.failed > 0) incomplete.push({ category: id, chainId });
      if (read.total > 0 && read.failed === read.total) failures += 1;
      if (read.fromLastReading > 0 && read.readAt && (lastReadAt === null || read.readAt > lastReadAt)) lastReadAt = read.readAt;
      return read.candidates;
    });
    return { category: id, perChain };
  });

  /*
   * An agent whose publisher chose a category its text does not name is found
   * by some other category's search, so each shelf also takes the agents that
   * chose it from everything found on that chain.
   */
  const chosen = chains.map((_, chain) => {
    const found = dedupe(gathered.flatMap(({ perChain }) => perChain[chain]));
    return Map.groupBy(found, chosenCategory);
  });
  const sections = gathered.map(({ category, perChain }) => ({
    category,
    listings: perChain.flatMap((own, chain) => shelve(category, dedupe([...own, ...(chosen[chain].get(category) ?? [])]), limit)),
  }));

  await addEnrolledMisses(sections, chains);

  return { sections, unreachable: attempts > 0 && failures === attempts, incomplete, lastReadAt };
}

/**
 * Agents Pokter enrolled for checks that the registry's search did not
 * surface, placed in the category Pokter's classifier gives them.
 *
 * Each category is discovered by asking the registry for its terms and
 * keeping the top matches, so an agent can be one Pokter registered,
 * probes, prices and has graded, and still not be listed: mainnet
 * Cresthold was in no listing and no search, including a search for its
 * own name, because the name fallback only runs when nothing matches and
 * its testnet registration always did. Enrolment is Pokter's own record
 * of the agents it measures (house agents and Studio registrations), so
 * nothing on it should be unfindable. A registry read that fails leaves
 * the agent out, as before.
 */
async function addEnrolledMisses(sections: { category: Category; listings: Listing[] }[], chains: readonly ChainId[]): Promise<void> {
  const listed = new Set(sections.flatMap(({ listings }) => listings.map((l) => `${l.agent.chain_id}:${l.agent.token_id}`)));
  const missing = getProbeStore()
    .enrolledAgents()
    .filter((a) => (chains as readonly number[]).includes(a.chainId) && !listed.has(`${a.chainId}:${a.tokenId}`));
  if (missing.length === 0) return;
  const found = await mapWithConcurrency(missing, 4, (a) => getAgent(a.chainId as ChainId, a.tokenId).catch(() => null));
  for (const agent of found) {
    if (!agent) continue;
    const category = classify(agent);
    const section = sections.find((s) => s.category === category);
    if (!section) continue;
    section.listings.push(listingIn(section.category, agent));
  }
}

/** Everything the detail page needs to justify or warn against a hire. */
export interface AgentDossier {
  agent: ScanAgentDetail;
  category: ReturnType<typeof classify>;
  /** Third-party attestations read from chain. */
  attestations: Attestation[];
  proof: ProofSummary;
  live: LiveReading;
  /** What our own scheduled sweeps have accumulated. */
  record: TrackRecord;
  /** The newest scheduled check, answered or not. Each sweep checks a share of the roster, so this is per agent. */
  latestCheck: ProbeRecord | null;
  /** The transparent evaluation shown on the detail page. */
  score: PokterScore;
  /** Its paid work: its jobs without those the escrow paid to Pokter's courier (`agentPaidWork`). The score reads this. */
  paidWork: PaidWork;
  /** The jobs behind `paidWork`: Pokter's, and the escrow's others for its wallet (`agentRecordJobs`), with what was left out. */
  escrowRecord: EscrowRecord;
  /** Who funded that paid work from outside Pokter, and how far they are from independent. */
  buyers: BuyerCounts;
  /** Its rating on PokterBoard from distinct people holding an Agent ID, when it has one (`agentBoardRating`). */
  boardRating: BoardRating | null;
  /**
   * The last price this agent signed for itself, and whether it still
   * stands. The hire form needs it: without the agent's own price it fell
   * back to a flat budget, so an agent advertising 0.05 was funded at 0.10.
   */
  quote: QuoteRecord | null;
  quoteCurrent: boolean;
}

/** How far back the detail page reads accumulated history. */
const HISTORY_DAYS = 30;

/**
 * Assemble the full evidence dossier for one agent: third-party attestations
 * from chain, plus a live first-party reading taken at request time.
 */
/**
 * The agent's price, asked for now when Pokter has never asked.
 *
 * Quotes come from the sweep, which runs every two hours. So an agent
 * registered between sweeps has no stored price, and the listing says
 * "it has not signed a price" — and, because an agent with no signed
 * price is routed to the testnet escrow rather than assumed onto
 * mainnet, also "Hired on BNB Testnet · test tokens". Both are
 * statements about Pokter's ignorance, printed as findings about
 * somebody's agent.
 *
 * 56/372022 was registered on mainnet and read that way for the hours
 * before a sweep reached it, while answering live in 48ms and signing a
 * mainnet price on request. A builder looks at their listing in the
 * minute after they publish it; that is exactly the window this was
 * wrong in.
 *
 * Only when Pokter has never reached this agent at all — no stored
 * quote and no probe history. Both conditions matter. A swept agent
 * costs nothing extra, and an agent Pokter has probed without ever
 * getting a price was asked and did not answer: "no signed price" is
 * then a finding rather than a gap, and re-asking it on every page view
 * would spend eight seconds to learn what the sweep already knows.
 *
 * The page already makes a live probe when it renders, and this is the
 * same kind of call. The result is recorded, so the next reader and the
 * next sweep see what this one saw — the same observation the sweep
 * would have made, taken earlier.
 *
 * Failure is silence. An agent that will not quote on demand is listed
 * exactly as it was before, because "no price" was already the honest
 * reading of that.
 */
async function quoteNowIfNeverAsked(
  agent: ScanAgentDetail,
  stored: QuoteRecord | null,
  probesTaken: number,
): Promise<QuoteRecord | null> {
  if (stored || probesTaken > 0) return stored;
  const quote = await requestQuote(agent, { timeoutMs: 8_000 }).catch(() => null);
  if (!quote) return null;
  const record: QuoteRecord = {
    chainId: agent.chain_id,
    tokenId: agent.token_id,
    priceRaw: quote.priceRaw,
    priceU: quote.priceU,
    currency: quote.currency,
    signer: quote.signer,
    quotedAt: quote.quotedAt,
    expiresAt: quote.expiresAt,
    domain: quote.domain,
  };
  try {
    getProbeStore().recordQuotes([record]);
  } catch {
    /* The reader still gets the right page; the next one asks again. */
  }
  return record;
}

export async function getDossier(
  chainId: ChainId,
  tokenId: string,
): Promise<AgentDossier> {
  const agent = await getAgent(chainId, tokenId);
  const escrowRecord = agentRecordJobs(agent);

  const [feedbackPage, live, paidWork, listedOwners] = await Promise.all([
    listFeedbacks({ chainId, agentId: agent.id, limit: 50 }).catch(() => ({
      items: [],
      total: 0,
      limit: 0,
      offset: 0,
    })),
    // One protocol handshake keeps the decision current without adding three
    // serial network round trips to every dossier. Scheduled sweeps remain the
    // source of repeated-sample reliability evidence.
    probeAgent(agent, { samples: 1 }),
    // At most one registry read, for an agent with a job paid to a Pokter wallet.
    agentPaidWork(escrowRecord.jobs),
    // Cached; never more than `OWNERS_WAIT_MS` on a cold start.
    listedOwnerSet(),
  ]);

  const [currentOwner, agentIdHolders] = await Promise.all([
    registryOwner(chainId, tokenId).catch(() => null),
    // Which outside buyers are distinct people; cached a day per holder, and never more than a few seconds.
    agentIdHolderSet([...paidWork.outsideBuyers.keys()]),
  ]);
  const authors = await resolveAttestationAuthors(chainId, currentOwner ?? agent.owner_address, feedbackPage.items);
  const attestations = feedbackPage.items.map((row) => toAttestation(row, authors.get(row.id)));
  const boardRating = agentBoardRating(agent);

  const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000);
  const probes = getProbeStore().historyFor(chainId, tokenId, since);
  const record = buildTrackRecord(probes);
  /* The newest scheduled check, answered or not: when Pokter last called it and what came back. */
  const latestCheck = probes.reduce<ProbeRecord | null>((latest, probe) => (!latest || probe.probedAt > latest.probedAt ? probe : latest), null);

  // Our accumulated sweeps count as evidence alongside third-party
  // attestations, which is the point of measuring on a schedule: without it an
  // agent nobody else has checked can never be anything but unproven.
  const sweep = toSweepAttestation(record, { agentId: agent.id, chainId });

  const proof = summariseProof(sweep ? [...attestations, sweep] : attestations);
  const category = classify(agent);

  const quote = await quoteNowIfNeverAsked(
    agent,
    getProbeStore().quotesFor([{ chainId, tokenId }]).get(`${chainId}:${tokenId}`) ?? null,
    record.totalProbes,
  );

  return {
    agent,
    category,
    attestations,
    proof,
    live,
    record,
    latestCheck,
    score: computeScore({ agent, category, proof, attestations, record, live, history: paidWork.history, buyerRating: boardRating }),
    paidWork,
    escrowRecord,
    buyers: buyerCounts(paidWork.outsideBuyers, { listedOwners, owner: currentOwner ?? agent.owner_address ?? null, agentIdHolders }),
    boardRating,
    quote,
    quoteCurrent: Boolean(
      quote && (!quote.expiresAt || Date.parse(quote.expiresAt) > Date.now()),
    ),
  };
}

/** §14. Live ecosystem figures. Every number here is counted, never estimated. */
export interface EcosystemStats {
  /** Agents in the ERC-8004 registry on this chain, per 8004scan. */
  registered: number | null;
  categories: number;
  agentsMonitored: number;
  /** Of those, how many have ever answered. The gap is the product's point. */
  agentsAnswering: number;
  probesTaken: number;
  probesAnswered: number;
  sweeps: number;
}

export async function getEcosystemStats(
  chainId: ChainId = BSC_MAINNET,
): Promise<EcosystemStats> {
  const [page, stats] = await Promise.all([
    countAgents(chainId).catch(() => null),
    /*
     * Scoped to the same chain as the registry count beside it. These were
     * already inconsistent — `registered` was per-chain and the measurement
     * totals were every chain — which went unnoticed while only one chain
     * was ever probed. Testnet probing makes that difference real, and the
     * census sentence is "most of the registry has never answered", about
     * one registry.
     */
    Promise.resolve(getProbeStore().stats(chainId)),
  ]);

  return {
    // Null rather than zero when the registry is unreachable: "we could not
    // read it" and "there are none" are different claims.
    registered: page?.total ?? null,
    categories: CATEGORIES.length,
    ...stats,
  };
}

/**
 * A comparison entry: everything the compare table needs, without the live
 * probe.
 *
 * Comparing four agents would otherwise mean twelve outbound requests and
 * several seconds of latency for a sample that adds nothing — the accumulated
 * track record is the better evidence, and the detail page is where a
 * request-time probe belongs.
 */
export interface Comparison {
  agent: ScanAgentDetail;
  category: ReturnType<typeof classify>;
  proof: ProofSummary;
  record: TrackRecord;
  score: PokterScore;
  quote: QuoteRecord | null;
  quoteCurrent: boolean;
  /** Its paid work, as on its profile: jobs the escrow paid to Pokter's courier are not in it (`agentPaidWork`). */
  economicHistory: AgentEconomicHistory;
  reviewCount: number;
  reviewAverage: number | null;
  /** Pokter's most recent probe of it, answered or not. */
  latestProbe: ProbeRecord | null;
  /** The latest correctness check for its category, when it has one. */
  check: { passed: number; total: number; status: string; ranAt: string; via: string } | null;
  /** The owner the registry reports now, which can differ from the indexer's copy. */
  currentOwner: string | null;
  /** What it says about acting on chain, and what its agent wallet was seen doing. */
  capability: { declared: Declared; reads: CapabilityRead[] };
  /** Whether its on-chain reviews look coordinated, from patterns in who wrote them and when. */
  reviewPattern: Coordination;
  /** What its agent wallet has done, from the daily read: on BNB Chain, and on BNB Testnet for agents registered there. */
  walletActivity: { mainnet: WalletActivity | null; testnet: WalletActivity | null };
}

export async function getComparison(
  chainId: ChainId,
  tokenId: string,
): Promise<Comparison> {
  // The owner read needs only the id, so it runs alongside the indexer
  // lookups rather than after them: a compare waited on each in turn.
  const ownerRead = registryOwner(chainId, tokenId).catch(() => null);
  const agent = await getAgent(chainId, tokenId);

  const [feedbackPage, currentOwner] = await Promise.all([
    listFeedbacks({
      chainId,
      agentId: agent.id,
      limit: 50,
    }).catch(() => ({ items: [], total: 0, limit: 0, offset: 0 })),
    ownerRead,
  ]);
  const authors = await resolveAttestationAuthors(chainId, currentOwner ?? agent.owner_address, feedbackPage.items);
  const attestations = feedbackPage.items.map((row) => toAttestation(row, authors.get(row.id)));
  const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000);
  const history = getProbeStore().historyFor(chainId, tokenId, since);
  const record = buildTrackRecord(history);
  const latestProbe = history.reduce<ProbeRecord | null>((latest, probe) => (!latest || probe.probedAt > latest.probedAt ? probe : latest), null);

  const sweep = toSweepAttestation(record, { agentId: agent.id, chainId });
  const proof = summariseProof(sweep ? [...attestations, sweep] : attestations);
  const category = classify(agent);
  const quote = await quoteNowIfNeverAsked(
    agent,
    getProbeStore().quotesFor([{ chainId, tokenId }]).get(`${chainId}:${tokenId}`) ?? null,
    record.totalProbes,
  );
  const { history: economicHistory } = await agentPaidWork(agentRecordJobs(agent).jobs);
  const reviews = getReviewStore().byAgent(chainId, tokenId);

  return {
    agent,
    category,
    proof,
    record,
    score: computeScore({ agent, category, proof, attestations, record, history: economicHistory, buyerRating: agentBoardRating(agent) }),
    quote,
    quoteCurrent: Boolean(
      quote && (!quote.expiresAt || Date.parse(quote.expiresAt) > Date.now()),
    ),
    economicHistory,
    latestProbe,
    check: (() => {
      const definition = assayForCategory(category);
      const run = definition ? getAssayStore().latest({ chainId, tokenId }, definition.id) : null;
      return run ? { passed: run.passed, total: run.total, status: run.status, ranAt: run.ranAt, via: run.via } : null;
    })(),
    currentOwner,
    capability: {
      declared: declaredAction(agent.description),
      reads: agent.agent_wallet ? getCapabilityStore().reads(agent.agent_wallet) : [],
    },
    reviewPattern: reviewCoordination(attestations, {
      funders: getFunderStore().funders(attestations.flatMap((a) => (a.authorAddress ? [a.authorAddress] : []))),
      owner: currentOwner ?? agent.owner_address,
      agentWallet: agent.agent_wallet,
    }),
    walletActivity: {
      mainnet: agent.agent_wallet ? getWalletActivityStore().get(56, agent.agent_wallet) : null,
      testnet: agent.agent_wallet && chainId === 97 ? getWalletActivityStore().get(97, agent.agent_wallet) : null,
    },
    reviewCount: reviews.length,
    reviewAverage: reviews.length
      ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length
      : null,
  };
}

/** Resolve a set of "chainId:tokenId" keys, skipping any that cannot be read. */
export async function getComparisons(keys: string[]): Promise<Comparison[]> {
  const parsed = keys
    .map((key) => key.split(':'))
    .filter((parts): parts is [string, string] => parts.length === 2)
    .map(([chainId, tokenId]) => ({ chainId: Number(chainId) as ChainId, tokenId }))
    .filter((entry) => entry.chainId === 56 || entry.chainId === 97);

  // Compare holds at most four, so all four load at once.
  const results = await mapWithConcurrency(parsed, 4, (entry) =>
    getComparison(entry.chainId, entry.tokenId).catch(() => null),
  );

  return results.filter((entry): entry is Comparison => entry !== null);
}

/**
 * Every listed agent, joined to what Pokter has measured about it.
 *
 * Used by search, which filters across all categories at once rather than
 * within one. The probe history comes from local storage, so enriching costs
 * nothing beyond the category queries themselves.
 */
export async function listSearchable(
  options: { chainId?: ChainId; limit?: number } = {},
): Promise<SearchableWithHistory[]> {
  return (await listSearchableWithStatus(options)).entries;
}

/** `listSearchable`, plus whether the registry answered. See `listMarketplaceWithStatus`. */
/**
 * Agents found by name, outside the category listings.
 *
 * Discover is built by searching the registry for each category's own
 * terms and keeping what Pokter's classifier agrees with, so an agent in
 * no category is in no listing — and because Discover's search runs over
 * that same pool, it could not be found by typing its name either.
 * Pokter's own evidence agents are the clearest case: both deliberately
 * carry no category, both answer, both sign a price, and searching
 * "Pokter Evidence" returned nothing at all.
 *
 * That is a bad failure for a catalogue. "Not in a category" is a fact
 * about how Pokter sorts things; "does not exist" is what the reader was
 * told instead.
 *
 * The indexer can already do this — it matched the exact name when asked
 * directly — so when a query finds nothing in the pool, it is asked.
 * Narrow on purpose: only when there is a query, only when the pool had
 * nothing for it, and capped, because this is a fallback for a miss
 * rather than a second search engine.
 */
export async function searchByName(
  query: string,
  limit = 12,
): Promise<SearchableWithHistory[]> {
  const term = query.trim();
  if (term.length < 3) return [];

  /*
   * A failed read falls back to Pokter's own last reading of the agents it
   * has met. A name search is where this matters most: someone typing an
   * agent's name has been told it exists, and "no such agent" is the one
   * answer that is certainly wrong.
   */
  let failed = 0;
  const pages = await Promise.all(
    LISTED_CHAINS.map((chainId) =>
      listAgents({ chainId, search: term, limit }).catch(() => {
        failed += 1;
        return { items: [] as ScanAgent[] };
      }),
    ),
  );
  const { candidates } = withLastReading(
    dedupe(pages.flatMap((page) => page.items)),
    failed,
    () => LISTED_CHAINS.flatMap((chainId) => getRegistryMirror().search(chainId, term, limit)),
  );
  return searchableFrom(candidates.slice(0, limit));
}

/**
 * An agent typed by its ID ("56/342378", or "342378" on either network),
 * read from the registry directly. Like a name search, it finds an agent
 * that is in no category listing; a missing ID is an empty answer, not an
 * error.
 */
export async function searchById(chainId: ChainId | null, tokenId: string): Promise<SearchableWithHistory[]> {
  const chains = chainId === null ? LISTED_CHAINS : [chainId];
  const found = await Promise.all(chains.map((chain) => getAgent(chain, tokenId).catch(() => null)));
  return searchableFrom(found.filter((agent): agent is ScanAgentDetail => agent !== null));
}

/** Registry rows as Discover's entries, with the evidence Pokter keeps for each. */
function searchableFrom(found: ScanAgent[]): SearchableWithHistory[] {
  if (found.length === 0) return [];

  const store = getProbeStore();
  const wallets = agentWallets();
  const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000);
  const quotes = store.quotesFor(
    found.map((agent) => ({ chainId: agent.chain_id, tokenId: agent.token_id })),
  );
  const gated = store.gatedAgents();

  return found.map((agent) => {
    const key = `${agent.chain_id}:${agent.token_id}`;
    const quote = quotes.get(key) ?? null;
    const category = classify(agent);
    return {
      listing: {
        agent,
        /* Whatever the classifier makes of it, including nothing. */
        category,
        confidence: 0,
        attestationCount: agent.total_feedbacks,
        quote,
        quotePayable: payable(quote ?? undefined),
        requiresAuth: gated.has(key),
      },
      record: buildTrackRecord(store.historyFor(agent.chain_id, agent.token_id, since)),
      history: agentHistory(agentRecordJobs(agent).jobs),
      tested: passedCategoryCheck(agent, category),
      onChain: onChainOf(agent, category, wallets),
    };
  });
}

type SearchableWithStatus = {
  entries: SearchableWithHistory[];
  unreachable: boolean;
  incomplete: Array<{ category: Category; chainId: ChainId }>;
  /** See `listMarketplaceWithStatus`: when the oldest-sourced listing here was read. */
  lastReadAt: string | null;
};

/** How long one built catalogue serves every request. Its stores change when the sweep runs, about every ten minutes. */
export const CATALOGUE_FRESH_MS = 60_000;
const catalogueCache = new Map<string, { at: number; version: number; value: Promise<SearchableWithStatus> }>();

/**
 * The catalogue, shared across requests for a minute.
 *
 * It was built per request, and only `react`'s per-request `cache` stood in
 * front of it: about 600ms of CPU each time (`catalogue.entries`), on the
 * one CPU that serves the site. Steady traffic of about one page a second
 * was enough to keep the event loop 1.5s behind, and on 23 October the home
 * page, Discover and the agent list each took 10 to 13 seconds to load.
 *
 * One build now serves every request for `CATALOGUE_FRESH_MS`, and requests
 * that arrive while it is building wait for that build rather than starting
 * their own. A build that fails is not kept, so the next request tries
 * again. Nothing it reads changes faster than the sweep writes it.
 */
export function listSearchableWithStatus(options: { chainId?: ChainId; limit?: number } = {}): Promise<SearchableWithStatus> {
  const key = `${options.chainId ?? 'all'}:${options.limit ?? 'default'}`;
  const now = Date.now();
  const hit = catalogueCache.get(key);
  /* Fresh, and built since the last stored price check (`catalogueChanged`). */
  if (hit && now - hit.at < CATALOGUE_FRESH_MS && hit.version === catalogueVersion()) return hit.value;
  const value = buildSearchableWithStatus(options);
  catalogueCache.set(key, { at: now, version: catalogueVersion(), value });
  value.catch(() => {
    if (catalogueCache.get(key)?.value === value) catalogueCache.delete(key);
  });
  return value;
}

/*
 * The owners of every listed agent, both registry chains, lower-cased: the
 * set the leaderboard checks buyers against, for the same check on a
 * profile. A buyer who runs a mainnet agent and buys on testnet is the case
 * it is for, and a one-chain set would miss it.
 *
 * From the catalogue read Discover and the profile's benchmark already make,
 * at most once per `OWNERS_FRESH_MS`, and served stale while it refreshes. A
 * cold read longer than `OWNERS_WAIT_MS` returns null rather than holding the
 * page, and the profile says the ownership was not read.
 */
const OWNERS_FRESH_MS = 10 * 60_000;
const OWNERS_WAIT_MS = 4_000;
let ownersCached: { at: number; value: ReadonlyMap<string, number> } | null = null;
let ownersInflight: Promise<ReadonlyMap<string, number>> | null = null;

async function buildListedOwners(): Promise<ReadonlyMap<string, number>> {
  const { entries, unreachable } = await listSearchableWithStatus({ limit: 400 });
  /* A registry that did not answer is not a listing with no owners in it. */
  if (unreachable) throw new Error('listing unreachable');
  return listingsPerOwner(entries);
}

/** The owners themselves, for asking whether a buyer is one. */
export async function listedOwnerSet(): Promise<ReadonlySet<string> | null> {
  const owners = await listedOwners();
  return owners && new Set(owners.keys());
}

/** How many agents this wallet has listed, on both registry chains. Null when the listing was not read, never zero. */
export async function listedAgentsBy(owner: string): Promise<number | null> {
  const owners = await listedOwners();
  return owners && (owners.get(owner.toLowerCase()) ?? 0);
}

async function listedOwners(): Promise<ReadonlyMap<string, number> | null> {
  if (ownersCached && Date.now() - ownersCached.at < OWNERS_FRESH_MS) return ownersCached.value;
  if (!ownersInflight) {
    ownersInflight = buildListedOwners()
      .then((value) => {
        ownersCached = { at: Date.now(), value };
        return value;
      })
      .finally(() => {
        ownersInflight = null;
      });
    /* Served stale below, so a failed refresh must not surface as an unhandled rejection. */
    ownersInflight.catch(() => undefined);
  }
  if (ownersCached) return ownersCached.value;
  return Promise.race([ownersInflight, new Promise<null>((resolve) => setTimeout(() => resolve(null), OWNERS_WAIT_MS))]).catch(() => null);
}

async function buildSearchableWithStatus(
  options: { chainId?: ChainId; limit?: number } = {},
): Promise<SearchableWithStatus> {
  /*
   * Split in two, because the whole point is which half costs the 0.7s.
   *
   * `catalogue.registry` is the read this function does not own; everything
   * after it is local work over the probe and job stores. Measurement on
   * 20 October put the probe history at roughly 16ms of a request, so if the
   * remainder is also small the cost is in the registry read and not here.
   */
  const { sections, unreachable, incomplete, lastReadAt } = await timed('catalogue.registry', () =>
    listMarketplaceWithStatus(options),
  );
  const store = getProbeStore();
  const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000);

  const all = sections.flatMap(({ listings }) => listings);
  const quotes = store.quotesFor(
    all.map((l) => ({ chainId: l.agent.chain_id, tokenId: l.agent.token_id })),
  );
  const gated = store.gatedAgents();

  /*
   * What happened to the jobs, carried at list level.
   *
   * It was already on the agent page and in the comparison table, which is
   * where a reader ends up after choosing — and the choosing happens in the
   * grid. An agent that answers every probe and completes no job looked
   * identical there to one that delivers, because availability was the only
   * outcome a card could show.
   *
   * Reads the local job and escrow indexes, so this costs nothing the
   * category queries were not already paying.
   */
  const wallets = agentWallets();
  /* The image each agent registered, ahead of the indexer's proxy copy; see `catalogueImagesFor`. */
  const registeredImages = catalogueImagesFor(all.map((l) => ({ chainId: l.agent.chain_id, tokenId: l.agent.token_id })));

  const entries = timedSync('catalogue.entries', () => all.map((listing) => ({
    listing: {
      ...listing,
      agent: {
        ...listing.agent,
        image_url: registeredImages.get(`${listing.agent.chain_id}:${listing.agent.token_id}`) ?? listing.agent.image_url,
      },
      quote:
        quotes.get(`${listing.agent.chain_id}:${listing.agent.token_id}`) ?? null,
      quotePayable: payable(
        quotes.get(`${listing.agent.chain_id}:${listing.agent.token_id}`),
      ),
      requiresAuth: gated.has(`${listing.agent.chain_id}:${listing.agent.token_id}`),
    },
    record: buildTrackRecord(
      store.historyFor(listing.agent.chain_id, listing.agent.token_id, since),
    ),
    history: agentHistory(agentRecordJobs(listing.agent).jobs),
    tested: passedCategoryCheck(listing.agent, listing.category),
    onChain: onChainOf(listing.agent, listing.category, wallets),
  })));

  /*
   * Agents that have signed a price for Pokter but that no category listing
   * returned: their work fits none of the marketplace categories,
   * or the category search ranked them out. Stockroom, Bound, Lattice and
   * Tidemark held signed quotes and appeared nowhere in hiring discovery or
   * in the "signed a price" count. They are included as what they are: a
   * registry row and a signed price, classified by the same rule as a name
   * search (`searchableFrom`), so most read "Unclassified" and none claims
   * an evaluation Pokter has not run.
   */
  const listed = new Set(all.map((l) => `${l.agent.chain_id}:${l.agent.token_id}`));
  const signedElsewhere = store
    .quotedAgents()
    .filter((a) => !listed.has(`${a.chainId}:${a.tokenId}`) && (options.chainId === undefined || a.chainId === options.chainId));
  /* Only ones Pokter would promote: this path exists to surface agents for hire, so an identity that says it is a test stays findable by its name or ID and is not added here (`isPromotableAgent`). */
  const extra = searchableFrom((await signedAgentRows(signedElsewhere)).filter((agent) => isPromotableAgent(agent)));

  return { entries: [...entries, ...extra], unreachable, incomplete, lastReadAt };
}

/*
 * Registry rows for signed agents outside the category listings, kept
 * between catalogue builds: the catalogue rebuilds every minute, and these
 * rows change far less often than that. A failed read is retried sooner.
 */
const SIGNED_ROW_TTL_MS = 30 * 60_000;
const SIGNED_ROW_MISS_MS = 5 * 60_000;
const SIGNED_ROW_LIMIT = 60;
const signedRows = new Map<string, { agent: ScanAgentDetail | null; at: number }>();

async function signedAgentRows(agents: Array<{ chainId: number; tokenId: string }>, now = Date.now()): Promise<ScanAgentDetail[]> {
  const wanted = agents.filter((a) => a.chainId === BSC_MAINNET || a.chainId === BSC_TESTNET).slice(0, SIGNED_ROW_LIMIT);
  const rows = await mapWithConcurrency(wanted, 6, async ({ chainId, tokenId }) => {
    const key = `${chainId}:${tokenId}`;
    const known = signedRows.get(key);
    if (known && now - known.at < (known.agent ? SIGNED_ROW_TTL_MS : SIGNED_ROW_MISS_MS)) return known.agent;
    const agent = await getAgent(chainId as ChainId, tokenId).catch(() => null);
    signedRows.set(key, { agent, at: now });
    return agent;
  });
  return rows.filter((agent): agent is ScanAgentDetail => agent !== null);
}

/**
 * The figure the hire drawer opens on when the agent has never signed one.
 *
 * Reads one category rather than the catalogue, because the agent page holds
 * a dossier and nothing else, and loading 162 listings to derive a single
 * number would make every agent page pay for the one case where it has no
 * price. `listCategory` is request-cached, so a page that already listed the
 * category pays nothing twice.
 *
 * Falls back to the catalogue-wide default when a category has too few
 * signed prices to have a median worth the name. See `suggestionsByCategory`
 * for why this is never presented as a quote.
 */
export const suggestedBudgetFor = cache(async function suggestedBudgetFor(
  category: Category,
  options: { chainId?: ChainId } = {},
): Promise<Suggestion> {
  const listings = await listCategory(category, options);
  const quotes = getProbeStore().quotesFor(
    listings.map((l) => ({ chainId: l.agent.chain_id, tokenId: l.agent.token_id })),
  );
  /* Currency carried through: `suggestionsByCategory` keeps $U prices only. */
  const priced: { category: string; priceU: number; currency: string | null }[] = [];
  for (const listing of listings) {
    const quote = quotes.get(`${listing.agent.chain_id}:${listing.agent.token_id}`);
    if (quote) priced.push({ category, priceU: Number(quote.priceU), currency: quote.currency ?? null });
  }
  const byCategory = suggestionsByCategory(priced);
  return byCategory.get(category) ?? catalogueSuggestion(byCategory);
});

/** One category enriched with the same track record used by search and cards. */
export async function listCategorySearchable(
  category: Category,
  options: { chainId?: ChainId; limit?: number } = {},
): Promise<
  { listing: Listing; record: TrackRecord; history: AgentEconomicHistory }[]
> {
  const listings = await listCategory(category, options);
  const store = getProbeStore();
  const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000);

  const quotes = store.quotesFor(
    listings.map((l) => ({
      chainId: l.agent.chain_id,
      tokenId: l.agent.token_id,
    })),
  );
  const gated = store.gatedAgents();

  /*
   * What happened to the jobs, carried at list level.
   *
   * It was already on the agent page and in the comparison table, which is
   * where a reader ends up after choosing — and the choosing happens in the
   * grid. An agent that answers every probe and completes no job looked
   * identical there to one that delivers, because availability was the only
   * outcome the card could show.
   *
   * Reads the local job and escrow indexes, so this costs nothing the
   * category queries were not already paying.
   */
  return listings.map((listing) => ({
    listing: {
      ...listing,
      quote:
        quotes.get(`${listing.agent.chain_id}:${listing.agent.token_id}`) ?? null,
      quotePayable: payable(
        quotes.get(`${listing.agent.chain_id}:${listing.agent.token_id}`),
      ),
      requiresAuth: gated.has(`${listing.agent.chain_id}:${listing.agent.token_id}`),
    },
    record: buildTrackRecord(
      store.historyFor(listing.agent.chain_id, listing.agent.token_id, since),
    ),
    history: agentHistory(agentRecordJobs(listing.agent).jobs),
  }));
}



/**
 * A dossier lookup that distinguishes absent from unreachable.
 *
 * `getDossier` throwing means one of several things, and the pages that call it
 * were treating all of them as "not found" — so a rate limit or a cold-cache
 * timeout told visitors an agent did not exist. Only a genuine 404 from the
 * registry means that.
 */
export type DossierResult =
  | { state: 'ok'; dossier: AgentDossier }
  | { state: 'missing' }
  | { state: 'unreachable' };

export async function loadDossier(
  chainId: ChainId,
  tokenId: string,
): Promise<DossierResult> {
  try {
    return { state: 'ok', dossier: await getDossier(chainId, tokenId) };
  } catch (error) {
    if (error instanceof ScanError && error.status === 404) {
      return { state: 'missing' };
    }
    return { state: 'unreachable' };
  }
}

/** A stronger same-category alternative offered for a high-risk hire. */
export interface Alternative {
  listing: Listing;
  verdict: ProofSummary['verdict'];
  answered: number;
  probes: number;
}

/**
 * Agents in the same category that are worth trying instead.
 *
 * FE-01. A high-risk hire used to end in an empty screen, which sends a quest
 * user to finish the category on somebody else's marketplace. A strong warning
 * and explicit acceptance are right; silently making the decision is not.
 *
 * Deliberately built from the category listing and the local probe record
 * only. Resolving a full dossier per candidate would mean a live probe each,
 * turning a dead end into a slow dead end. The trade is that these are agents
 * that have been answering, not agents guaranteed to answer this second — so
 * the UI says "recently" rather than implying a promise.
 */
export async function recommendedAlternatives(
  category: Category,
  excludeTokenId: string,
  limit = 3,
): Promise<Alternative[]> {
  const listings = await listCategory(category, { limit: 12 });
  const store = getProbeStore();
  const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000);

  const ranked = listings
    .filter(
      (listing) =>
        listing.agent.token_id !== excludeTokenId &&
        isPromotableAgent(listing.agent),
    )
    .map((listing) => {
      const history = store.historyFor(
        listing.agent.chain_id,
        listing.agent.token_id,
        since,
      );
      const answered = history.filter((probe) => probe.ok).length;
      const sweep = toSweepAttestation(buildTrackRecord(history), {
        agentId: listing.agent.id,
        chainId: listing.agent.chain_id,
      });
      return {
        listing,
        verdict: summariseProof(sweep ? [sweep] : []).verdict,
        answered,
        probes: history.length,
      };
    })
    // Only agents with a record of answering. An alternative that has never
    // responded is the problem being solved, not a way out of it.
    .filter((entry) => entry.probes > 0 && entry.answered > 0)
    .sort(
      (a, b) => b.answered / b.probes - a.answered / a.probes || b.probes - a.probes,
    );

  return preferDistinctOwners(ranked, limit);
}

/**
 * One agent per publisher first, then fill from what is left.
 *
 * FE-19. Ranking alone offered three members of the same family — distinct
 * registry entries with strong records, but not three choices. On the screen
 * where somebody has just been refused, variety is most of the value; a
 * second opinion from the same publisher is barely a second opinion.
 *
 * Order within each pass is preserved, so the best agent from each publisher
 * still leads and nothing is promoted over a stronger record from elsewhere.
 */
/**
 * How many listings each publisher holds across the indexed set.
 *
 * Two operators account for eighteen of the eighty entries by registering the
 * same agent repeatedly. Collapsing them would make the marketplace look
 * tidier by making the census less true — "80 curated listings" is the honest
 * count of what the registry contains, and it appears on pages whose whole job
 * is to be that count. So the concentration is reported instead of removed,
 * and a card can say how much of the catalogue its publisher is.
 */
export function listingsPerOwner<T extends { listing: Listing }>(
  entries: T[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const owner = entry.listing.agent.owner_address?.toLowerCase();
    if (!owner) continue;
    counts.set(owner, (counts.get(owner) ?? 0) + 1);
  }
  return counts;
}
