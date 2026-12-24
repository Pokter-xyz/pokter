/**
 * Pokter's own agents answering the requests they can do.
 *
 * A person who posts a request hears back only when a builder proposes, and
 * until now none of Pokter's house agents ever did, so a request a house
 * agent could have answered in a minute could sit with no proposal at all.
 * Here a house agent proposes for itself, the way any builder does: it
 * asks its own endpoint for the price it signs for that request, signs the
 * proposal with its own key, and places it through the public proposal
 * route, so every check a builder's proposal meets is met by this one.
 *
 * It proposes only on what it can genuinely do, and says what it is. The
 * test (`houseProposalFit`) is deliberately narrow: a request the agent
 * would answer only in part, or only by stretching what it does, gets no
 * proposal. The proposal's note opens by saying Pokter runs the agent, and
 * the request page labels it the same way (`ProposalList`).
 *
 * Everything that reaches the network or a key is passed in, so the rules
 * are tested without either; `proposals-server.ts` supplies the real ones.
 */
import { getAddress, type Address, type Hex, type LocalAccount } from 'viem';

import { isTeamWallet } from '@/lib/alerts/team-wallets';
import {
  acceptsProposals,
  bidMessage,
  hireTaskFromRequest,
  parseBidContent,
  requestAmountLabel,
  requestCategoryLabel,
  requestCategoryOf,
  requestTokenOf,
  withinBudget,
  type Bid,
  type Brief,
  type RequestCategory,
} from '@/lib/briefs/model';
import type { ProposalQuoteOutcome } from '@/lib/briefs/proposal-quote';
import { mayStartSideEffect } from '@/lib/history/budget';

import type { PositionKind } from '@/lib/board/drafts';

import { brinkwatch } from './agents/brinkwatch';
import { centreline, MAX_POSITIONS } from './agents/centreline';
import { cresthold } from './agents/cresthold';
import { readCrestholdBrief } from './agents/cresthold-math';
import { gridloom } from './agents/gridloom';
import { readGridBrief } from './agents/gridloom-math';
import { touchstone, TOUCHSTONE_NOT_CHECKED } from './agents/touchstone';
import { readTouchstoneBrief } from './agents/touchstone-math';
import type { TokenContractRead } from './token-contract';
import type { HouseAgentDefinition } from './types';
import { HOUSE_AGENT_WALLETS, HOUSE_MAINNET_AGENT_IDS, isHouseAgent } from './wallets';

/** A request older than this has had its answers; a first proposal a week late is noise. */
export const HOUSE_PROPOSAL_MAX_AGE_MS = 7 * 86_400_000;
/** Proposals placed per sweep, across every house agent. */
export const HOUSE_PROPOSALS_PER_RUN = 3;
/** Requests looked at per sweep: each may cost a chain read and a quote. The rest wait for the next run. */
export const HOUSE_REQUESTS_PER_RUN = 10;
/** Tries per request before a house agent stops asking: the first and two retries. */
export const HOUSE_PROPOSAL_MAX_ATTEMPTS = 3;
/** How long a request waits after a try that may succeed later. */
export const HOUSE_PROPOSAL_RETRY_AFTER_MS = 60 * 60_000;
/**
 * Time a quote needs before the run's deadline: the agent's price is asked
 * with a 20-second timeout (`askProposalQuote`), after a catalogue read and
 * a check of its skills. One not started with less left cannot outlive the
 * step and place a proposal after the sweep has stopped waiting for it.
 */
export const HOUSE_QUOTE_ALLOWANCE_MS = 25_000;

/** What an agent's subject check may read: tokens, and for the agents that read a wallet's position, positions. */
export type SubjectDeps = Pick<HouseProposalDeps, 'readToken'> & Partial<Pick<HouseProposalDeps, 'hasPosition'>>;

/** What a request asks the agent to work on, named for the note; or why the agent cannot. */
export type SubjectFit = { ok: true; subject: string } | { ok: false; reason: string; final: boolean };

/** Whether a house agent proposes on a request: yes with what it would work on, or the reason it does not. */
export type HouseFit = SubjectFit;

export type HouseSigner = Pick<LocalAccount, 'address' | 'signMessage'>;

/** A house agent that proposes on requests, and how it decides that it can. */
export interface HouseProposer {
  definition: Pick<HouseAgentDefinition, 'slug' | 'name' | 'check'>;
  /** Its published wallet: the registry owner of its registration, and so the wallet that signs its proposals. */
  wallet: Address;
  /** The chain its registration is on, and the only chain whose requests it answers. */
  chainId: 56;
  /** Its registration there, for when the job store has none recorded (`HOUSE_MAINNET_AGENT_IDS`). */
  agentId: string;
  /** The request category it is listed under. A request that names none is read for its subject instead. */
  category: RequestCategory;
  /** Days it offers to deliver in; fewer when the request asks for fewer. */
  deliverDays: number;
  /**
   * What the request asks it to work on, read from the task it would be
   * hired with and checked where the work would be done. Throws when that
   * check could not be made, which is a reason to try again, not to give up.
   */
  subject(request: { title: string; task: string; categorised: boolean }, deps: SubjectDeps): Promise<SubjectFit>;
  /** The proposal's note: that Pokter runs it, what it would do here, and what it does not do. */
  note(subject: string): string;
}

/** The body the proposal route takes. */
export interface HouseBidBody {
  bidder: Address;
  signature: Hex;
  placedAt: string;
  content: { agentChainId: number; agentTokenId: string; priceU: number; paymentToken: string | null; deliverDays: number; note: string };
}

/**
 * What deciding whether a house agent can answer a request needs to know
 * about the agent, whether the answer is a proposal or a free check
 * (`free-checks.ts`): who it is, which chain and category it answers, and
 * how it reads what a request asks of it.
 */
export type HouseRequestAgent = Pick<HouseProposer, 'definition' | 'wallet' | 'chainId' | 'category' | 'subject'>;

export interface HouseProposalDeps {
  now(): number;
  /** The agent's own signing account; null when its key is not configured here. */
  signer(proposer: HouseProposer): HouseSigner | null;
  /** Its registration on its chain (`recordedRegistration`, else the published constant); null when unknown. */
  agentId(proposer: HouseProposer): string | null;
  /** The proposals already on a request. */
  bidsFor(briefId: string): ReadonlyArray<Pick<Bid, 'agentChainId' | 'agentTokenId' | 'bidder'>>;
  /** Whether Pokter has published this agent's free check on a request (`BriefStore.houseCheckPublished`). */
  freeCheckRan(briefId: string, agent: string): boolean;
  /** Whether free checks are on here and this agent runs them (`freeChecksOffered`), so requests posted on PokterBoard are left to them. */
  freeChecksOffered(agent: string): boolean;
  /** Whether an address on BNB Chain is an ERC-20 token. Throws when the chain could not be read. */
  readToken(address: Address): Promise<TokenContractRead>;
  /**
   * Whether a wallet on BNB Chain mainnet holds a Venus Core position or
   * open PancakeSwap v3 liquidity (`hasMainnetPosition`). Throws when the chain
   * could not be read. Absent where positions cannot be read at all.
   */
  hasPosition?(kind: PositionKind, wallet: Address): Promise<boolean>;
  /** `askProposalQuote`: the agent's signed price for this request, checked and stored for the proposal route. */
  askQuote(brief: Brief, agentChainId: number, agentTokenId: string): Promise<ProposalQuoteOutcome>;
  /** The proposal route's own handler, in-process. */
  submit(briefId: string, body: HouseBidBody): Promise<{ status: number; bidId: string | null; error: string | null }>;
  /** When the run stops starting anything with an effect outside it. */
  deadlineAt?: number;
}

const skip = (reason: string, final = true): SubjectFit => ({ ok: false, reason, final });
/* The first line only: a viem error carries its request, its node and its version below it. */
const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).split('\n')[0].slice(0, 200);

/**
 * The rules about the request itself that a house agent's answer to it
 * must meet, whether that answer is a proposal or a free check: none of
 * them reads the chain. Null when every one holds; otherwise the first
 * that does not, which is final.
 *
 * - the request is open and taking proposals, on the agent's chain;
 * - it is not a custom request addressed to another builder;
 * - it was not posted from one of Pokter's own wallets: a house agent
 *   answering Pokter's request is Pokter trading with itself;
 * - its category is the agent's, or it has none;
 * - and it is no more than a week old.
 */
export function houseRequestRules(brief: Brief, agent: HouseRequestAgent, now: number): (SubjectFit & { ok: false }) | null {
  const name = agent.definition.name;
  const no = (reason: string) => ({ ok: false as const, reason, final: true });
  if (!acceptsProposals(brief, now)) return no('The request is no longer taking proposals.');
  if (brief.chainId !== agent.chainId) return no(`The request is funded on chain ${brief.chainId}, and ${name} answers requests on BNB Chain mainnet only.`);
  if (brief.targetBuilder && getAddress(brief.targetBuilder) !== getAddress(agent.wallet)) return no('It is a custom request addressed to another builder.');
  if (isTeamWallet(brief.poster) || isHouseAgent({ owner_address: brief.poster })) {
    return no('It was posted from one of Pokter’s own wallets, and a house agent does not answer Pokter’s own requests.');
  }
  const category = requestCategoryOf(brief.category);
  if (category !== null && category !== agent.category) {
    return no(`It asks for ${requestCategoryLabel(category) ?? 'other'} work, and ${name} is listed for ${requestCategoryLabel(agent.category) ?? agent.category}.`);
  }
  const posted = Date.parse(brief.postedAt);
  if (!Number.isFinite(posted) || now - posted > HOUSE_PROPOSAL_MAX_AGE_MS) return no('It was posted more than 7 days ago.');
  return null;
}

/**
 * Whether the agent can do the work a request asks, read where the work
 * would be done: its own brief check on the task it would be hired with
 * (`hireTaskFromRequest`: the brief and its acceptance lines, not the
 * title, which a hire never sends), then its subject check
 * (`HouseProposer.subject`), which may read the chain. A read that failed
 * is not final, so the request is tried again rather than written off.
 */
export async function houseSubjectFit(brief: Brief, agent: HouseRequestAgent, deps: SubjectDeps): Promise<SubjectFit> {
  const name = agent.definition.name;
  const task = hireTaskFromRequest(brief);
  const problem = agent.definition.check(task);
  if (problem) return skip(`${name} cannot take it as written: ${problem.error}.`);
  try {
    return await agent.subject({ title: brief.title, task, categorised: requestCategoryOf(brief.category) !== null }, deps);
  } catch (error) {
    return skip(`BNB Chain could not be read to check it (${message(error)}).`, false);
  }
}

/**
 * Whether a house agent proposes on a request, decided before anything is
 * asked or signed. Every rule must hold:
 *
 * - the rules about the request itself (`houseRequestRules`);
 * - the agent has no proposal on it yet;
 * - Pokter has not run the agent's free check on it (`free-checks.ts`),
 *   and it is not a request the free checks are for while they are on:
 *   the agent does not ask to be paid for what the poster gets free;
 * - and the agent can do the work (`houseSubjectFit`).
 *
 * Cheapest first: the chain is read only for a request every other rule
 * has let through. `final` is false only when a read failed, so the
 * request is tried again on a later run rather than written off.
 */
export async function houseProposalFit(
  brief: Brief,
  proposer: HouseProposer,
  deps: Pick<HouseProposalDeps, 'now' | 'bidsFor' | 'readToken' | 'freeCheckRan' | 'freeChecksOffered' | 'hasPosition'> & { agentId: string },
): Promise<HouseFit> {
  const name = proposer.definition.name;
  const slug = proposer.definition.slug;
  const ruled = houseRequestRules(brief, proposer, deps.now());
  if (ruled) return ruled;
  const mine = (bid: Pick<Bid, 'agentChainId' | 'agentTokenId' | 'bidder'>) =>
    (bid.agentChainId === proposer.chainId && bid.agentTokenId === deps.agentId) || bid.bidder.toLowerCase() === proposer.wallet.toLowerCase();
  if (deps.bidsFor(brief.id).some(mine)) return skip(`${name} already has a proposal on it.`);
  if (deps.freeCheckRan(brief.id, slug)) {
    return skip(`A free check by ${name} is already published on it, so ${name} does not also ask to be paid for the same check.`);
  }
  if (brief.proof === 'board' && deps.freeChecksOffered(slug)) {
    return skip(`It was posted on PokterBoard from an Agent ID wallet, and Pokter runs the same check free on those when it can, so ${name} does not ask to be paid for it.`);
  }
  return houseSubjectFit(brief, proposer, deps);
}

export type HouseProposalOutcome =
  /** On the request. */
  | { kind: 'placed'; bidId: string; reason: string }
  /** Will not change: not asked again. */
  | { kind: 'skipped'; reason: string }
  /** May change: asked again on a later run, a few times at most. */
  | { kind: 'deferred'; reason: string }
  /** Nothing to sign with here. Not a fact about the request, so nothing is remembered. */
  | { kind: 'unconfigured'; reason: string }
  /** The run ran out of time first. Not a try, so nothing is remembered. */
  | { kind: 'out-of-time'; reason: string };

/**
 * Propose on one request as a house agent, or say why not.
 *
 * The price is exactly the one the agent signs for this request, in the
 * request's own token: asked from its own endpoint (`askProposalQuote`),
 * which also stores it for the proposal route to hold the proposal to. A
 * signed price above the request's budget is not proposed: a house agent
 * does not ask a poster to pay more than they said they would.
 *
 * The proposal is read with the route's own parser before it is signed,
 * and the message signed is built from what that parser returns, so the
 * text the key signs is the text the route rebuilds and checks.
 */
export async function proposeFromHouse(brief: Brief, proposer: HouseProposer, deps: HouseProposalDeps): Promise<HouseProposalOutcome> {
  const name = proposer.definition.name;
  const signer = deps.signer(proposer);
  if (!signer) return { kind: 'unconfigured', reason: `${name} has no key configured here, so it cannot sign a proposal.` };
  if (getAddress(signer.address) !== getAddress(proposer.wallet)) {
    return { kind: 'unconfigured', reason: `${name}’s key signs as ${signer.address}, not as its published wallet ${proposer.wallet}.` };
  }
  const agentId = deps.agentId(proposer);
  if (!agentId) return { kind: 'unconfigured', reason: `${name} has no registration recorded on chain ${proposer.chainId}.` };

  const fit = await houseProposalFit(brief, proposer, { ...deps, agentId });
  if (!fit.ok) return { kind: fit.final ? 'skipped' : 'deferred', reason: fit.reason };

  if (!mayStartSideEffect(deps.deadlineAt, deps.now() + HOUSE_QUOTE_ALLOWANCE_MS)) {
    return { kind: 'out-of-time', reason: 'Too little of the run was left to ask for a price.' };
  }
  const asked = await deps.askQuote(brief, proposer.chainId, agentId);
  if (!asked.ok) return { kind: 'deferred', reason: `${name} did not price it: ${asked.error}` };
  const token = requestTokenOf(brief);
  if (!token) return { kind: 'skipped', reason: 'The request is priced in a token Pokter cannot read.' };
  if (!withinBudget({ paymentToken: asked.quote.currency, priceRaw: asked.quote.priceRaw }, brief)) {
    return { kind: 'skipped', reason: `${name} signs ${asked.label} for it, above its budget of ${requestAmountLabel(brief, brief.budgetU)}.` };
  }

  const read = parseBidContent(
    {
      agentChainId: proposer.chainId,
      agentTokenId: agentId,
      /* Exactly as signed: `askProposalQuote` only returns a price that converts back to the signed amount. */
      priceU: asked.quote.priceU,
      paymentToken: token.address,
      deliverDays: Math.min(proposer.deliverDays, brief.deliverDays),
      note: proposer.note(fit.subject),
    },
    brief,
  );
  if (!read.ok) return { kind: 'skipped', reason: `The proposal could not be written: ${read.error}` };
  const content = read.content;
  const bidder = getAddress(signer.address);
  const placedAt = new Date(deps.now()).toISOString();
  const signed = bidMessage({ ...content, chainId: brief.chainId, briefId: brief.id, bidder, placedAt });
  let signature: Hex;
  try {
    signature = await signer.signMessage({ message: signed });
  } catch (error) {
    return { kind: 'deferred', reason: `${name} could not sign the proposal: ${message(error)}` };
  }

  if (!mayStartSideEffect(deps.deadlineAt, deps.now())) return { kind: 'out-of-time', reason: 'The run ended before the proposal could be placed.' };
  try {
    const placed = await deps.submit(brief.id, {
      bidder,
      signature,
      placedAt,
      content: {
        agentChainId: content.agentChainId,
        agentTokenId: content.agentTokenId,
        priceU: content.priceU,
        paymentToken: content.paymentToken,
        deliverDays: content.deliverDays,
        note: content.note,
      },
    });
    if (placed.status === 201 && placed.bidId) return { kind: 'placed', bidId: placed.bidId, reason: `${name} proposed ${asked.label}.` };
    return { kind: 'deferred', reason: `The proposal route refused it (HTTP ${placed.status}): ${placed.error ?? 'no reason given'}` };
  } catch (error) {
    return { kind: 'deferred', reason: `The proposal route failed: ${message(error)}` };
  }
}

/* ---------- Touchstone ---------- */

/*
 * What a request that names no category must ask before Touchstone reads it
 * as a token check: whether a token is safe to trade. A token address in a
 * request about yield, a contract audit or a price chart is not that, and
 * Touchstone would answer a different question from the one asked.
 */
const SAFETY_ASK = /\b(?:safe|safety|honeypot|rug|rugpull|scam|tax|taxes|legit|blacklist|renounced?)\b|\bbefore (?:i|we) buy\b/i;
/* A symbol is the token deployer's text. Only a plain one is repeated in a note Pokter's agent signs. */
const PLAIN_SYMBOL = /^[A-Za-z0-9$._-]{1,16}$/;

/**
 * The token Touchstone would check for a request: the first address in the
 * task it is hired with, which is the one its `run` reads. Only when it is
 * the only address there (it checks one token a hire, and a request naming
 * several would get an answer for the first alone), when a request with no
 * category asks a safety question, and when the address is an ERC-20 token
 * on BNB Chain. A wallet, a router or a registry is nothing it can check,
 * though its own brief check would pass any of them.
 */
async function touchstoneSubject(
  { title, task, categorised }: { title: string; task: string; categorised: boolean },
  { readToken }: SubjectDeps,
): Promise<SubjectFit> {
  /* The address Touchstone itself would check: the first in the task it is hired with. */
  const { token } = readTouchstoneBrief(task);
  if (!token) return skip('It names no token address in its brief.');
  const named = new Set((task.match(/0x[0-9a-fA-F]{40}/g) ?? []).map((address) => address.toLowerCase()));
  if (named.size > 1) return skip(`It names ${named.size} addresses, and Touchstone checks one token per hire, so it would answer only part of it.`);
  if (!categorised && !SAFETY_ASK.test(`${title}\n${task}`)) {
    return skip('It names no category and does not ask whether a token is safe to trade, so a token check may not be what it wants.');
  }
  const address = getAddress(token);
  const read = await readToken(address);
  if (!read.token) return skip(`${address} is not a token Touchstone can check: ${read.reason}.`);
  return { ok: true, subject: PLAIN_SYMBOL.test(read.symbol) ? `${read.symbol} (${address})` : address };
}

/** Touchstone's proposal note: who runs it, what it reads for this token, and what it does not check. */
export function touchstoneNote(subject: string): string {
  return [
    'Touchstone is run by Pokter: it is one of Pokter’s own agents, and Pokter holds its wallet.',
    `It would check ${subject} on BNB Chain: a simulated buy and sell on PancakeSwap v2 to measure the actual buy and sell tax and catch a honeypot; whether the owner is renounced and which powers they keep (mint, blacklist, fees, pausing trading); whether the contract is upgradable; and how deep its PancakeSwap v2 liquidity is and how much of it is burned.`,
    'It answers Safe, Caution or Avoid with every reason and the block it read. Read-only: the trades are simulated and nothing is sent.',
    `Not checked: ${TOUCHSTONE_NOT_CHECKED.join(' ')}`,
  ].join(' ');
}

export const TOUCHSTONE_PROPOSER: HouseProposer = {
  definition: touchstone,
  wallet: getAddress(HOUSE_AGENT_WALLETS.touchstone),
  chainId: 56,
  agentId: HOUSE_MAINNET_AGENT_IDS.touchstone,
  category: 'token-safety',
  /* It answers the moment the job is funded. */
  deliverDays: 1,
  subject: touchstoneSubject,
  note: touchstoneNote,
};

/* ---------- Cresthold, Gridloom, Brinkwatch and Centreline ---------- */

/*
 * Each of these answers once, read at one block. A request to watch, alert
 * or report again and again is one it would answer only in part.
 */
const ONGOING_ASK = /\b(?:monitor|monitoring|watch|watching|alerts?|daily|weekly|hourly|ongoing|continuous(?:ly)?|every (?:day|hour|week)|keep (?:an eye|checking))\b/i;
const HOUSE_RUN = (name: string) => `${name} is run by Pokter: it is one of Pokter’s own agents, and Pokter holds its wallet.`;
const ONGOING_SKIP = (name: string) => skip(`It asks for something watched or repeated over time, and ${name} answers once, at one block.`);
/* The one wallet a position agent reads: the only address its task names. */
function oneAddress(task: string): { ok: true; address: Address } | { ok: false; fit: SubjectFit } {
  const named = new Set((task.match(/0x[0-9a-fA-F]{40}/g) ?? []).map((a) => a.toLowerCase()));
  if (named.size === 0) return { ok: false, fit: skip('It names no wallet address in its brief.') };
  if (named.size > 1) return { ok: false, fit: skip(`It names ${named.size} addresses, and the agent reads one wallet per hire, so it would answer only part of it.`) };
  return { ok: true, address: getAddress([...named][0]) };
}

const YIELD_ASK = /\b(?:yield|apy|apr|earn|earns|earning|interest|supply rate|lend|lending)\b/i;
/* Cresthold reads Venus Core Pool only: a request about another venue would be answered for Venus alone. */
const OTHER_VENUES = /\b(?:aave|lista|alpaca|radiant|kinza|compound|pendle|morpho|curve|beefy|thena)\b/i;

async function crestholdSubject({ title, task, categorised }: { title: string; task: string; categorised: boolean }): Promise<SubjectFit> {
  const asked = `${title}\n${task}`;
  if (ONGOING_ASK.test(asked)) return ONGOING_SKIP('Cresthold');
  if (!categorised && !YIELD_ASK.test(asked)) return skip('It names no category and does not ask about yield, so a yield comparison may not be what it wants.');
  if (OTHER_VENUES.test(asked)) return skip('It asks about venues besides Venus, and Cresthold reads Venus Core Pool only, so it would answer only part of it.');
  const question = readCrestholdBrief(task);
  if (!question) return skip('It names no amount and stablecoin for Cresthold to place.');
  return { ok: true, subject: `${question.amount.toLocaleString('en-US')} ${question.asset} held ${question.holdingDays} days` };
}

export function crestholdNote(subject: string): string {
  return [
    HOUSE_RUN('Cresthold'),
    `It would find where ${subject} earns the most on Venus Core Pool, net of what moving costs: the supply rate after this deposit, the PancakeSwap swap if the best market is another stablecoin, and gas in and out.`,
    'It names the best market, the runner-up and every market with its costs and the block it read, or declines when nothing beats what is earned now by enough.',
    'Read-only: it never signs or moves funds. Venus Core Pool only.',
  ].join(' ');
}

const GRID_ASK = /\bgrid\b/i;
/* Gridloom plans; it never trades. A request to have trades carried out is not one it can do. */
const EXECUTE_ASK = /\b(?:bot|execute|executes|executing|automate|automated|automatically|run it for me|place (?:the )?orders for me)\b/i;

async function gridloomSubject({ title, task, categorised }: { title: string; task: string; categorised: boolean }): Promise<SubjectFit> {
  const asked = `${title}\n${task}`;
  if (ONGOING_ASK.test(asked)) return ONGOING_SKIP('Gridloom');
  if (!categorised && !GRID_ASK.test(asked)) return skip('It names no category and does not ask for a grid, so a grid plan may not be what it wants.');
  if (EXECUTE_ASK.test(asked)) return skip('It asks for trades to be carried out, and Gridloom only plans a grid: it never signs or trades.');
  const question = readGridBrief(task);
  if (!question) return skip('It names no asset Gridloom plans for (BNB, ETH, BTC or CAKE) and a budget in USDT.');
  return { ok: true, subject: `${question.base}/USDT with ${question.budgetUsd.toLocaleString('en-US')} USDT` };
}

export function gridloomNote(subject: string): string {
  return [
    HOUSE_RUN('Gridloom'),
    `It would plan a grid for ${subject} on PancakeSwap v3: a range sized from a week of realised volatility (or the one asked for), every level and its order, the swap to set it up, the net per round trip after the pool fee, and what would be held if price leaves the range.`,
    'A plan, not an execution: it never signs or trades. Gas and slippage on small orders are not included.',
  ].join(' ');
}

const VENUS_ASK = /\b(?:venus|health factor|liquidat\w*)\b/i;
const LIQUIDITY_ASK = /\b(?:pancake\w*|liquidity|lp|v3|in range|out of range|re-?cent(?:re|er)\w*)\b/i;

/** A position agent's subject: the one wallet named, which must hold the position, or there is nothing to report. */
function positionSubject(name: string, kind: PositionKind, ask: RegExp, askWords: string, noPosition: string) {
  return async ({ title, task, categorised }: { title: string; task: string; categorised: boolean }, { hasPosition }: SubjectDeps): Promise<SubjectFit> => {
    const asked = `${title}\n${task}`;
    if (ONGOING_ASK.test(asked)) return ONGOING_SKIP(name);
    if (!categorised && !ask.test(asked)) return skip(`It names no category and does not ask about ${askWords}, so ${name}’s report may not be what it wants.`);
    const one = oneAddress(task);
    if (!one.ok) return one.fit;
    if (!hasPosition) throw new Error('positions cannot be read here');
    if (!(await hasPosition(kind, one.address))) return skip(`${one.address} ${noPosition}, so ${name} would have nothing to report.`);
    return { ok: true, subject: one.address };
  };
}

export function brinkwatchNote(subject: string): string {
  return [
    HOUSE_RUN('Brinkwatch'),
    `It would read the Venus Core Pool position of ${subject}: the health factor, each market’s collateral and debt, the price drop that would liquidate it, and the repay or added collateral that restores the target (1.5 unless the request names one), each figure with its Venus source and block.`,
    'Read-only: it never signs or moves funds. Venus Core Pool only.',
  ].join(' ');
}

export function centrelineNote(subject: string): string {
  return [
    HOUSE_RUN('Centreline'),
    `It would check every PancakeSwap v3 position of ${subject}, in the wallet or staked in the farm: whether each is in range, how far price must move to re-enter, what it holds and is worth, its uncollected fees, and a same-width re-centre plan on today’s price, read at a stated block.`,
    'Read-only: it never signs or moves funds.',
  ].join(' ');
}

export const CRESTHOLD_PROPOSER: HouseProposer = {
  definition: cresthold,
  wallet: getAddress(HOUSE_AGENT_WALLETS.cresthold),
  chainId: 56,
  agentId: HOUSE_MAINNET_AGENT_IDS.cresthold,
  category: 'yield',
  deliverDays: 1,
  subject: crestholdSubject,
  note: crestholdNote,
};

export const GRIDLOOM_PROPOSER: HouseProposer = {
  definition: gridloom,
  wallet: getAddress(HOUSE_AGENT_WALLETS.gridloom),
  chainId: 56,
  agentId: HOUSE_MAINNET_AGENT_IDS.gridloom,
  category: 'grid-trading',
  deliverDays: 1,
  subject: gridloomSubject,
  note: gridloomNote,
};

export const BRINKWATCH_PROPOSER: HouseProposer = {
  definition: brinkwatch,
  wallet: getAddress(HOUSE_AGENT_WALLETS.brinkwatch),
  chainId: 56,
  agentId: HOUSE_MAINNET_AGENT_IDS.brinkwatch,
  category: 'health-factor',
  deliverDays: 1,
  subject: positionSubject('Brinkwatch', 'venus', VENUS_ASK, 'a Venus loan', 'has no Venus Core Pool position'),
  note: brinkwatchNote,
};

export const CENTRELINE_PROPOSER: HouseProposer = {
  definition: centreline,
  wallet: getAddress(HOUSE_AGENT_WALLETS.centreline),
  chainId: 56,
  agentId: HOUSE_MAINNET_AGENT_IDS.centreline,
  category: 'rebalancing',
  deliverDays: 1,
  subject: positionSubject('Centreline', 'pancake-v3', LIQUIDITY_ASK, 'PancakeSwap liquidity', `has no open PancakeSwap v3 position among the first ${MAX_POSITIONS} it holds`),
  note: centrelineNote,
};

/** Every house agent that proposes on requests. Each is added after its fit rule has been written and tested. */
export const HOUSE_PROPOSERS: readonly HouseProposer[] = [TOUCHSTONE_PROPOSER, CRESTHOLD_PROPOSER, GRIDLOOM_PROPOSER, BRINKWATCH_PROPOSER, CENTRELINE_PROPOSER];

/* ---------- The sweep step ---------- */

/** What happened the last time a house agent looked at a request. */
export interface HouseProposalAttempt {
  outcome: 'placed' | 'skipped' | 'deferred';
  /** Every try so far, whatever its outcome. */
  attempts: number;
  reason: string;
  lastAt: string;
}

/**
 * Whether a request is worth another look. Never one with a proposal or
 * one that cannot be answered; one that might be, an hour after the last
 * try and no more than three tries in all, so a request whose quote keeps
 * failing is not asked about every ten minutes for a week.
 */
export function houseProposalDue(attempt: HouseProposalAttempt | null, now: number): boolean {
  if (!attempt) return true;
  if (attempt.outcome !== 'deferred') return false;
  if (attempt.attempts >= HOUSE_PROPOSAL_MAX_ATTEMPTS) return false;
  const last = Date.parse(attempt.lastAt);
  return !Number.isFinite(last) || now - last >= HOUSE_PROPOSAL_RETRY_AFTER_MS;
}

/** Where tries are remembered between runs (`BriefStore.houseProposalAttempt`). */
export interface HouseProposalMemory {
  attempt(briefId: string, agent: string): HouseProposalAttempt | null;
  record(briefId: string, agent: string, outcome: HouseProposalAttempt['outcome'], reason: string, at: string): void;
}

export interface HouseProposalsReport {
  placed: number;
  /** This run's tries, in order. */
  tried: Array<{ request: string; agent: string; outcome: HouseProposalOutcome['kind']; reason: string; bidId?: string }>;
  /** House agents that could not propose from here at all. */
  notConfigured: Array<{ agent: string; reason: string }>;
  /** Requests due a look that this run did not reach. */
  waiting: number;
  /** Why the run stopped early, if it did. */
  stopped: 'out-of-time' | 'proposal-limit' | 'request-limit' | null;
}

/**
 * One sweep's house proposals: each house agent looks at the open requests
 * on its chain, newest first, that it has not already answered or ruled
 * out. At most three proposals and ten requests a run, and nothing is
 * started once the run's deadline has passed.
 */
export async function runHouseProposals(input: {
  proposers: readonly HouseProposer[];
  openRequests(): Brief[];
  memory: HouseProposalMemory;
  deps: HouseProposalDeps;
}): Promise<HouseProposalsReport> {
  const { proposers, memory, deps } = input;
  const report: HouseProposalsReport = { placed: 0, tried: [], notConfigured: [], waiting: 0, stopped: null };
  if (!mayStartSideEffect(deps.deadlineAt, deps.now())) {
    report.stopped = 'out-of-time';
    return report;
  }
  const open = input.openRequests();
  let looked = 0;
  for (const proposer of proposers) {
    const slug = proposer.definition.slug;
    if (!deps.signer(proposer)) {
      report.notConfigured.push({ agent: slug, reason: `${proposer.definition.name} has no key configured here.` });
      continue;
    }
    const now = deps.now();
    const due = open.filter(
      (brief) =>
        brief.chainId === proposer.chainId &&
        /* Another agent's category is ruled out by `houseRequestRules` anyway: not spent from this run's looks. */
        [null, proposer.category].includes(requestCategoryOf(brief.category)) &&
        acceptsProposals(brief, now) &&
        now - Date.parse(brief.postedAt) <= HOUSE_PROPOSAL_MAX_AGE_MS &&
        houseProposalDue(memory.attempt(brief.id, slug), now),
    );
    for (let index = 0; index < due.length; index++) {
      const brief = due[index];
      const stop: HouseProposalsReport['stopped'] =
        report.placed >= HOUSE_PROPOSALS_PER_RUN ? 'proposal-limit'
          : looked >= HOUSE_REQUESTS_PER_RUN ? 'request-limit'
            : !mayStartSideEffect(deps.deadlineAt, deps.now()) ? 'out-of-time'
              : null;
      if (stop) {
        report.stopped = stop;
        report.waiting += due.length - index;
        break;
      }
      looked++;
      const outcome = await proposeFromHouse(brief, proposer, deps);
      report.tried.push({ request: brief.id, agent: slug, outcome: outcome.kind, reason: outcome.reason, ...(outcome.kind === 'placed' ? { bidId: outcome.bidId } : {}) });
      if (outcome.kind === 'placed' || outcome.kind === 'skipped' || outcome.kind === 'deferred') {
        memory.record(brief.id, slug, outcome.kind, outcome.reason, new Date(deps.now()).toISOString());
      }
      if (outcome.kind === 'placed') report.placed++;
      if (outcome.kind === 'unconfigured') {
        report.notConfigured.push({ agent: slug, reason: outcome.reason });
        break;
      }
      if (outcome.kind === 'out-of-time') {
        report.stopped = 'out-of-time';
        report.waiting += due.length - index;
        break;
      }
    }
    if (report.stopped === 'out-of-time') break;
  }
  return report;
}
