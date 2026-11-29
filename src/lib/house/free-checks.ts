/**
 * Free token checks for Agent ID holders.
 *
 * A request posted on PokterBoard comes from a wallet holding an Agent ID,
 * one per person. When such a request asks for a check Touchstone can do,
 * Pokter runs Touchstone's check itself and publishes the result on the
 * request, labelled as Pokter's and as free. It is the same check a hire
 * gets, called the way a funded job calls it, without the job: no escrow,
 * no wallet, no key and no transaction. Touchstone reads the chain and
 * simulates its trades in one `eth_call`; nothing is sent.
 *
 * It is not a paid job and is never counted as one. Nothing here writes to
 * the job index, the deliverable store or anything an agent's record is
 * read from: the result lives in the request store (`house_checks`) and is
 * shown only on the request it answers.
 *
 * Which requests: the ones a house proposal would answer
 * (`houseRequestRules` and `houseSubjectFit`, shared with `proposals.ts`),
 * posted on PokterBoard, and not checked before. How many: one a day per
 * poster, a cap a day across Pokter, a few per sweep. Over a limit waits
 * for a later run or day. A chain that could not be read is tried again a
 * few times, half an hour apart; a request Touchstone cannot check is
 * recorded once and never looked at again.
 *
 * Everything that reaches the network is passed in, so the rules are
 * tested without it; `free-checks-server.ts` supplies the real pieces.
 */
import type { Address } from 'viem';

import { acceptsProposals, hireTaskFromRequest, type Brief } from '@/lib/briefs/model';
import { mayStartSideEffect } from '@/lib/history/budget';

import { touchstone, TOUCHSTONE_NOT_CHECKED } from './agents/touchstone';
import { HOUSE_PROPOSAL_MAX_AGE_MS, houseRequestRules, houseSubjectFit, TOUCHSTONE_PROPOSER, type HouseRequestAgent } from './proposals';
import type { TokenContractRead } from './token-contract';
import type { HouseAgentDefinition, HouseResult } from './types';

/** Free checks run per sweep, newest request first. The rest wait for the next run. */
export const HOUSE_CHECKS_PER_RUN = 5;
/** Requests whose token is read per sweep: each costs a chain read. */
export const HOUSE_CHECK_REQUESTS_PER_RUN = 10;
/** Free checks published per poster wallet per UTC day. */
export const HOUSE_CHECKS_PER_POSTER_DAY = 1;
/** Free checks published per UTC day across Pokter. Past it, the rest wait for the next day. */
export const HOUSE_CHECKS_PER_DAY = 200;
/** Retries after a check that failed because the chain could not be read. */
export const HOUSE_CHECK_MAX_RETRIES = 3;
/** How long a failed check waits before it is tried again. */
export const HOUSE_CHECK_RETRY_AFTER_MS = 30 * 60_000;
/**
 * Time a check needs before the run's deadline. Touchstone's run is a
 * couple of dozen reads against one node, a few seconds; one not started
 * with less left could outlive the step.
 */
export const HOUSE_CHECK_RUN_ALLOWANCE_MS = 10_000;

/** A house agent that runs free checks: how it decides it can, and what its check does not cover. */
export interface HouseChecker extends HouseRequestAgent {
  definition: Pick<HouseAgentDefinition, 'slug' | 'name' | 'check' | 'run'>;
  /** Its registration on its chain, for its page. */
  agentId: string;
  /** Its name without "by Pokter", as in "Free check by Touchstone". */
  shortName: string;
  /** What its check does not cover, shown beside every result. */
  notChecked: readonly string[];
}

export const TOUCHSTONE_CHECKER: HouseChecker = {
  definition: touchstone,
  wallet: TOUCHSTONE_PROPOSER.wallet,
  chainId: TOUCHSTONE_PROPOSER.chainId,
  category: TOUCHSTONE_PROPOSER.category,
  subject: TOUCHSTONE_PROPOSER.subject,
  agentId: TOUCHSTONE_PROPOSER.agentId,
  shortName: 'Touchstone',
  notChecked: TOUCHSTONE_NOT_CHECKED,
};

/** Every house agent that runs free checks. */
export const HOUSE_CHECKERS: readonly HouseChecker[] = [TOUCHSTONE_CHECKER];

export function houseChecker(slug: string): HouseChecker | null {
  return HOUSE_CHECKERS.find((checker) => checker.definition.slug === slug) ?? null;
}

/**
 * `HOUSE_FREE_CHECKS`: unset or `on` is on, `off` is off. Any other value
 * is read as off too, so a mistyped kill switch never leaves checks running.
 */
export function freeChecksOn(value: string | undefined): boolean {
  const said = (value ?? '').trim().toLowerCase();
  return said === '' || said === 'on';
}

/** Whether free checks are on here and this agent runs them: the proposals leave requests posted on PokterBoard to it. */
export function freeChecksOffered(agent: string, value: string | undefined): boolean {
  return freeChecksOn(value) && houseChecker(agent) !== null;
}

/** What Pokter's free check made of one request. */
export interface HouseCheck {
  briefId: string;
  /** The house agent's slug. */
  agent: string;
  /** The request's poster, lower case: the wallet the daily limit counts. */
  poster: string;
  /**
   * `checked`: the result is published. `unfit`: the agent cannot check
   * this request; never looked at again. `failed`: the chain could not be
   * read; tried again, a few times at most.
   */
  outcome: 'checked' | 'unfit' | 'failed';
  /** Every try so far, whatever its outcome. */
  attempts: number;
  /** Why it is unfit, or what failed; empty for a check that ran. */
  reason: string;
  /** Exactly what the agent's run returned; null unless checked. */
  content: Record<string, unknown> | null;
  /** When it last ran, or was tried. */
  ranAt: string;
}

/**
 * Whether a request is due a free check. Never one already checked or one
 * the agent cannot check; one whose read failed, half an hour after the
 * last try and no more than three retries in all.
 */
export function houseCheckDue(check: HouseCheck | null, now: number): boolean {
  if (!check) return true;
  if (check.outcome !== 'failed') return false;
  if (check.attempts > HOUSE_CHECK_MAX_RETRIES) return false;
  const last = Date.parse(check.ranAt);
  return !Number.isFinite(last) || now - last >= HOUSE_CHECK_RETRY_AFTER_MS;
}

/** The UTC day an instant falls in, as the two ISO instants that bound it. */
export function utcDay(now: number): { from: string; to: string } {
  const start = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
  return { from: new Date(start).toISOString(), to: new Date(start + 86_400_000).toISOString() };
}

/** Where free checks are kept between runs (`BriefStore.houseCheck` and its neighbours). */
export interface HouseCheckMemory {
  check(briefId: string, agent: string): HouseCheck | null;
  /** Checks published from `from` up to `to`, by every poster or by one. */
  publishedBetween(from: string, to: string, poster?: string): number;
  /** One more try, with how it ended. A published check is never replaced. */
  record(entry: Omit<HouseCheck, 'attempts'>): void;
}

export interface HouseCheckDeps {
  now(): number;
  /** `HOUSE_FREE_CHECKS`, read with `freeChecksOn`. Off, the step reads and runs nothing. */
  enabled: boolean;
  /** Whether an address on BNB Chain is an ERC-20 token. Throws when the chain could not be read. */
  readToken(address: Address): Promise<TokenContractRead>;
  /** The agent's own run on the task, read-only, as a funded job calls it and with nothing about a job. Throws when the chain could not be read. */
  run(checker: HouseChecker, task: string): Promise<HouseResult>;
  /** When the run stops starting anything. */
  deadlineAt?: number;
}

export type HouseCheckOutcome =
  /** Published on the request. */
  | { kind: 'checked'; reason: string; verdict: string | null }
  /** Cannot be checked: recorded, never looked at again. */
  | { kind: 'unfit'; reason: string }
  /** The chain could not be read: recorded, tried again later. */
  | { kind: 'failed'; reason: string }
  /** Its poster had a free check today. Not a try: nothing is recorded, and it waits for another day. */
  | { kind: 'limited'; reason: string }
  /** Too little of the run was left. Not a try: nothing is recorded. */
  | { kind: 'out-of-time'; reason: string };

/* The first line only: a viem error carries its request, its node and its version below it. */
const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).split('\n')[0].slice(0, 200);

/**
 * Run one free check, or say why not. The request's own rules first, then
 * the poster's daily limit, then whether it names a token the agent can
 * check (a chain read), then the check itself. Reports whether the chain
 * was read and whether the agent ran, for the run's limits.
 */
export async function freeCheckRequest(
  brief: Brief,
  checker: HouseChecker,
  input: { memory: HouseCheckMemory; deps: HouseCheckDeps },
): Promise<{ outcome: HouseCheckOutcome; read: boolean; ran: boolean }> {
  const { memory, deps } = input;
  const slug = checker.definition.slug;
  const poster = brief.poster.toLowerCase();
  const remember = (outcome: HouseCheck['outcome'], reason: string, content: HouseCheck['content'] = null) =>
    memory.record({ briefId: brief.id, agent: slug, poster, outcome, reason, content, ranAt: new Date(deps.now()).toISOString() });

  if (brief.proof !== 'board') {
    /* Never offered one: not a fact worth a row. The step does not pass these in. */
    return { outcome: { kind: 'unfit', reason: 'It was not posted on PokterBoard from an Agent ID wallet.' }, read: false, ran: false };
  }
  const ruled = houseRequestRules(brief, checker, deps.now());
  if (ruled) {
    remember('unfit', ruled.reason);
    return { outcome: { kind: 'unfit', reason: ruled.reason }, read: false, ran: false };
  }
  const day = utcDay(deps.now());
  if (memory.publishedBetween(day.from, day.to, poster) >= HOUSE_CHECKS_PER_POSTER_DAY) {
    return { outcome: { kind: 'limited', reason: 'Its poster already had a free check today (UTC); it waits for another day.' }, read: false, ran: false };
  }

  const fit = await houseSubjectFit(brief, checker, deps);
  if (!fit.ok) {
    remember(fit.final ? 'unfit' : 'failed', fit.reason);
    return { outcome: { kind: fit.final ? 'unfit' : 'failed', reason: fit.reason }, read: true, ran: false };
  }

  if (!mayStartSideEffect(deps.deadlineAt, deps.now() + HOUSE_CHECK_RUN_ALLOWANCE_MS)) {
    return { outcome: { kind: 'out-of-time', reason: 'Too little of the run was left to run the check.' }, read: true, ran: false };
  }
  let result: HouseResult;
  try {
    result = await deps.run(checker, hireTaskFromRequest(brief));
  } catch (error) {
    const reason = `The check could not read BNB Chain: ${message(error)}`;
    remember('failed', reason);
    return { outcome: { kind: 'failed', reason }, read: true, ran: true };
  }
  if (!result.ok) {
    /* The agent's own refusal of the task: it will refuse it the same way next time. */
    const reason = `${checker.definition.name} declined it: ${result.error}${result.need ? `. ${result.need}` : ''}`;
    remember('unfit', reason);
    return { outcome: { kind: 'unfit', reason }, read: true, ran: true };
  }
  remember('checked', '', result.content);
  const verdict = typeof result.content.verdict === 'string' ? result.content.verdict : null;
  return { outcome: { kind: 'checked', reason: `${checker.shortName} checked ${fit.subject}${verdict ? `: ${verdict}` : ''}.`, verdict }, read: true, ran: true };
}

export interface HouseChecksReport {
  /** Whether `HOUSE_FREE_CHECKS` let the step run. */
  enabled: boolean;
  /** Published this run. */
  checked: number;
  /** This run's looks, in order. */
  tried: Array<{ request: string; agent: string; outcome: HouseCheckOutcome['kind']; reason: string; verdict?: string | null }>;
  /** Requests due a check that this run did not reach. */
  waiting: number;
  /** Why the run stopped early, if it did. */
  stopped: 'off' | 'out-of-time' | 'check-limit' | 'request-limit' | 'daily-cap' | null;
}

/**
 * One sweep's free checks: each checker looks at the open requests posted
 * on PokterBoard on its chain, newest first, that it has not checked or
 * ruled out. At most five checks and ten token reads a run, none past the
 * day's cap, and nothing started once the run's deadline has passed.
 */
export async function runHouseChecks(input: {
  checkers: readonly HouseChecker[];
  openRequests(): Brief[];
  memory: HouseCheckMemory;
  deps: HouseCheckDeps;
}): Promise<HouseChecksReport> {
  const { checkers, memory, deps } = input;
  const report: HouseChecksReport = { enabled: deps.enabled, checked: 0, tried: [], waiting: 0, stopped: null };
  if (!deps.enabled) {
    report.stopped = 'off';
    return report;
  }
  if (!mayStartSideEffect(deps.deadlineAt, deps.now())) {
    report.stopped = 'out-of-time';
    return report;
  }
  const open = input.openRequests();
  let ran = 0;
  let read = 0;
  for (const checker of checkers) {
    const slug = checker.definition.slug;
    const now = deps.now();
    const due = open
      .filter(
        (brief) =>
          brief.proof === 'board' &&
          brief.chainId === checker.chainId &&
          acceptsProposals(brief, now) &&
          now - Date.parse(brief.postedAt) <= HOUSE_PROPOSAL_MAX_AGE_MS &&
          houseCheckDue(memory.check(brief.id, slug), now),
      )
      .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt));
    for (let index = 0; index < due.length; index++) {
      const brief = due[index];
      const day = utcDay(deps.now());
      const stop: HouseChecksReport['stopped'] =
        ran >= HOUSE_CHECKS_PER_RUN ? 'check-limit'
          : read >= HOUSE_CHECK_REQUESTS_PER_RUN ? 'request-limit'
            : memory.publishedBetween(day.from, day.to) >= HOUSE_CHECKS_PER_DAY ? 'daily-cap'
              : !mayStartSideEffect(deps.deadlineAt, deps.now()) ? 'out-of-time'
                : null;
      if (stop) {
        report.stopped = stop;
        report.waiting += due.length - index;
        break;
      }
      const { outcome, read: didRead, ran: didRun } = await freeCheckRequest(brief, checker, { memory, deps });
      if (didRead) read++;
      if (didRun) ran++;
      report.tried.push({ request: brief.id, agent: slug, outcome: outcome.kind, reason: outcome.reason, ...(outcome.kind === 'checked' ? { verdict: outcome.verdict } : {}) });
      if (outcome.kind === 'checked') report.checked++;
      if (outcome.kind === 'out-of-time') {
        report.stopped = 'out-of-time';
        report.waiting += due.length - index;
        break;
      }
    }
    if (report.stopped) break;
  }
  return report;
}

/* ---------- As the API returns it ---------- */

/** A published free check, as the request API returns it, saying what it is and is not. */
export interface FreeCheckView {
  agent: { slug: string; name: string; chainId: number; tokenId: string; page: string };
  /** The agent's verdict word (Safe, Caution or Avoid for Touchstone); null if it gave none. */
  verdict: string | null;
  ranAt: string;
  /** Exactly what the agent's run returned. */
  content: Record<string, unknown>;
  note: string;
}

export const FREE_CHECK_NOTE =
  'A free, read-only check Pokter ran itself because the request was posted on PokterBoard from an Agent ID wallet. It is not a paid job or a delivery: nothing was escrowed or paid, and it does not count towards the agent’s record. It is not a recommendation to buy.';

export function freeCheckView(check: HouseCheck | null, origin: string): FreeCheckView | null {
  if (!check || check.outcome !== 'checked' || !check.content) return null;
  const checker = houseChecker(check.agent);
  if (!checker) return null;
  return {
    agent: {
      slug: checker.definition.slug,
      name: checker.definition.name,
      chainId: checker.chainId,
      tokenId: checker.agentId,
      page: `${origin}/agents/${checker.chainId}/${checker.agentId}`,
    },
    verdict: typeof check.content.verdict === 'string' ? check.content.verdict : null,
    ranAt: check.ranAt,
    content: check.content,
    note: FREE_CHECK_NOTE,
  };
}
