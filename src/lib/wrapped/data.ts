import 'server-only';

import { getJobStore } from '@/lib/erc8183/store';
import { getProbeStore } from '@/lib/history/store';
import { searchById } from '@/lib/marketplace';
import type { ChainId } from '@/lib/scan/types';
import { RELIABLE_OBSERVED_DAYS } from '@/lib/agents/maturity';
import { FAILING_MAX_SCORE, PROVEN_MIN_PROBES, PROVEN_MIN_SCORE } from '@/lib/proof/engine';
import { fundedByTeam, teamAddressSet } from '@/lib/team/wallets';

import { keep } from './cache';
import { longestAnsweringSpan, shareBeaten, type AgentDay, type RunSpan } from './query';

/**
 * One agent's year, as the cards need it.
 *
 * Reads stored data only. Nothing here may call the agent: a share link is
 * a URL strangers open in bulk, and a page that probed on each view would
 * point that traffic at somebody else's endpoint.
 *
 * The registry is reached for a name and nothing load-bearing, and it is
 * allowed to fail — it has been returning 500s — so the page falls back to
 * the name the escrow index recorded and then to the token id. A year of
 * measurement should not disappear because a third-party index is down.
 */

/** The first day of the year the cards are about. */
export const YEAR_FROM = '2026-01-01T00:00:00.000Z';
export const YEAR_LABEL = '2026';

export type WrappedLabel = 'PROVEN' | 'ALWAYS ON' | 'PATCHY' | 'TOO NEW TO CALL' | 'MOSTLY SILENT' | 'NEVER CALLED';

export interface WrappedAgent {
  chainId: number;
  tokenId: string;
  name: string;
  /** Null where nothing was measured; never zero as a stand-in. */
  probes: number;
  answered: number;
  rate: number | null;
  firstSeen: string | null;
  lastSeen: string | null;
  observedDays: number;
  medianMs: number | null;
  /** The median across every agent on the chain, for the speed card's comparison. */
  chainMedianMs: number | null;
  longestRun: number;
  /** Where that run fell, and every day we called, for the calendar and the field of calls. */
  run: RunSpan | null;
  days: AgentDay[];
  /** 0 to 1, over agents called enough to judge; null when this agent is not one of them. */
  beats: number | null;
  rankedAgents: number;
  calledAgents: number;
  label: WrappedLabel;
  badges: string[];
  jobs: { delivered: number; outside: number; undelivered: number };
}

/** How long a year's figures are served before they are read again. The probes behind them arrive every ten minutes or so. */
const YEAR_TTL_MS = 10 * 60_000;
/** The chain-wide comparison moves slowly and is the costliest read here: every agent's calls since the year began. */
const BASELINE_TTL_MS = 60 * 60_000;

const years = keep<WrappedAgent | null>(500, { stale: true });
const baselines = keep<{ rates: number[]; medianMs: number | null; called: number }>(4, { stale: true });

export function wrappedFor(chainId: number, tokenId: string): Promise<WrappedAgent | null> {
  return years(`${chainId}/${tokenId}`, YEAR_TTL_MS, () => readWrapped(chainId, tokenId));
}

function baselineFor(chainId: number) {
  return baselines(String(chainId), BASELINE_TTL_MS, async () => {
    const store = getProbeStore();
    return { ...store.chainBaseline(chainId, YEAR_FROM, PROVEN_MIN_PROBES), called: store.trackedAgents().filter((a) => a.chainId === chainId).length };
  });
}

async function readWrapped(chainId: number, tokenId: string): Promise<WrappedAgent | null> {
  const store = getProbeStore();
  const { year, days } = store.yearFor(chainId, tokenId, YEAR_FROM);
  const jobs = jobsFor(chainId, tokenId);

  /* Nothing measured and nothing hired is not an agent we can wrap. */
  if (year.probes === 0 && jobs.delivered === 0) return null;

  const { rates, medianMs: chainMedianMs, called } = await baselineFor(chainId);
  const rate = year.probes > 0 ? year.answered / year.probes : null;
  const observedDays = span(year.firstSeen, year.lastSeen);
  const run = longestAnsweringSpan(days);
  const longestRun = run?.length ?? 0;

  return {
    chainId,
    tokenId,
    name: await nameFor(chainId, tokenId),
    probes: year.probes,
    answered: year.answered,
    rate,
    firstSeen: year.firstSeen,
    lastSeen: year.lastSeen,
    observedDays,
    medianMs: year.medianMs,
    chainMedianMs,
    longestRun,
    run,
    /* Copied, because rows from node:sqlite have no prototype and cannot cross to the page as they are. */
    days: days.map((day) => ({ ...day })),
    /* Its own rate is in the distribution, so a chain with one ranked agent has nobody to be ranked against. */
    beats: rate !== null && year.probes >= PROVEN_MIN_PROBES && rates.length > 1 ? shareBeaten(rates, rate) : null,
    rankedAgents: rates.length,
    calledAgents: called,
    label: labelFor(rate, year.probes),
    badges: badgesFor({ jobs, observedDays, longestRun, medianMs: year.medianMs, chainMedianMs, probes: year.probes }),
    jobs,
  };
}

/**
 * The label is the verdict's boundary in a word somebody would post.
 *
 * No new threshold: the same constants the agent's own page is judged by,
 * so the two never disagree. `PROVEN` is not reachable from here — it needs
 * a second measurer, which is a fact about the ecosystem rather than about
 * any one agent — and is awarded by the verdict itself, not by this.
 */
function labelFor(rate: number | null, probes: number): WrappedLabel {
  if (rate === null) return 'NEVER CALLED';
  if (probes < PROVEN_MIN_PROBES) return 'TOO NEW TO CALL';
  if (rate >= PROVEN_MIN_SCORE) return 'ALWAYS ON';
  if (rate <= FAILING_MAX_SCORE) return 'MOSTLY SILENT';
  return 'PATCHY';
}

/**
 * Facts, not grades, so they cannot contradict the label.
 *
 * The two that need watching are withheld below their floor rather than
 * granted: an agent we have barely called has not earned silence either way.
 */
function badgesFor(f: {
  jobs: { outside: number };
  observedDays: number;
  longestRun: number;
  medianMs: number | null;
  chainMedianMs: number | null;
  probes: number;
}): string[] {
  const out: string[] = [];
  if (f.jobs.outside > 0) out.push('PAID BY A STRANGER');
  if (f.observedDays >= RELIABLE_OBSERVED_DAYS && f.longestRun >= Math.floor(f.observedDays)) out.push('NEVER DARK');
  if (f.probes >= PROVEN_MIN_PROBES && f.medianMs !== null && f.chainMedianMs !== null && f.medianMs < f.chainMedianMs) out.push('FAST');
  return out;
}

/**
 * Delivered work, and how much of it somebody other than Pokter paid for.
 *
 * The split is the point. Pokter funded most of the mainnet record, and a
 * badge that counted our own hires as demand would say nothing.
 */
function jobsFor(chainId: number, tokenId: string): { delivered: number; outside: number; undelivered: number } {
  const all = getJobStore()
    .byAgent(chainId, tokenId)
    .filter((job) => job.hiredAt >= YEAR_FROM);
  const delivered = all.filter((job) => job.status === 'COMPLETED');
  const team = teamAddressSet();
  return {
    delivered: delivered.length,
    /* Neither ours nor the agent paying itself: the only kind of hire that is evidence of demand. */
    outside: delivered.filter((job) => job.client && !fundedByTeam(job, team) && job.client.toLowerCase() !== job.provider.toLowerCase()).length,
    undelivered: all.filter((job) => job.status === 'EXPIRED').length,
  };
}

async function nameFor(chainId: number, tokenId: string): Promise<string> {
  const listed = await searchById(chainId as ChainId, tokenId).catch(() => []);
  const fromRegistry = listed[0]?.listing.agent.name;
  if (fromRegistry) return fromRegistry;
  const fromJobs = getJobStore().byAgent(chainId, tokenId)[0]?.agentName;
  return fromJobs || `Agent #${tokenId}`;
}

function span(first: string | null, last: string | null): number {
  return first && last ? Math.max(0, (Date.parse(last) - Date.parse(first)) / 86_400_000) : 0;
}
