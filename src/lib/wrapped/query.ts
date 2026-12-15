import type { DatabaseSync } from 'node:sqlite';

/**
 * The year a listed agent had, read past the thirty-day window.
 *
 * Every other read of the probe store goes through `HISTORY_DAYS` in
 * `marketplace.ts`, which is why `observedDays` tops out at thirty
 * everywhere on the site. That window is right for a page answering "is it
 * up now"; it is wrong for one answering "what did it do this year". These
 * queries take their own `since` and leave that constant alone, because
 * widening it would move every figure on every other page.
 *
 * Here rather than in the store for the reason `history/stats-query.ts`
 * gives: the store is `server-only` and a test cannot import it, and the
 * SQL is the part that passes typecheck, lint and the build while being
 * wrong.
 *
 * Probes Pokter marked as its own measurement error are excluded, as they
 * are everywhere availability is read.
 */

const LIVE = 'id NOT IN (SELECT probe_id FROM probe_corrections)';

export interface AgentYear {
  probes: number;
  answered: number;
  /** ISO, or null when nothing was read in the span. */
  firstSeen: string | null;
  lastSeen: string | null;
  /** Of answered probes only; null when none answered. */
  medianMs: number | null;
}

export function readAgentYear(db: DatabaseSync, chainId: number, tokenId: string, since: string): AgentYear {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS probes, COALESCE(SUM(ok), 0) AS answered,
              MIN(probed_at) AS firstSeen, MAX(probed_at) AS lastSeen
         FROM probes
        WHERE chain_id = ? AND token_id = ? AND probed_at >= ? AND ${LIVE}`,
    )
    .get(chainId, tokenId, since) as unknown as Omit<AgentYear, 'medianMs'>;

  return { ...row, medianMs: medianOf(latencies(db, `chain_id = ? AND token_id = ? AND probed_at >= ?`, [chainId, tokenId, since])) };
}

/** One day's calls, for the streak. Days with no call are absent, not zero. */
export interface AgentDay {
  date: string;
  probes: number;
  answered: number;
}

export function readAgentDays(db: DatabaseSync, chainId: number, tokenId: string, since: string): AgentDay[] {
  return db
    .prepare(
      `SELECT substr(probed_at, 1, 10) AS date, COUNT(*) AS probes, COALESCE(SUM(ok), 0) AS answered
         FROM probes
        WHERE chain_id = ? AND token_id = ? AND probed_at >= ? AND ${LIVE}
        GROUP BY date
        ORDER BY date`,
    )
    .all(chainId, tokenId, since) as unknown as AgentDay[];
}

/**
 * Answer rates for every agent on a chain with enough calls to judge,
 * ascending, for the rank card.
 *
 * Agents under `minProbes` are left out rather than ranked low: a handful
 * of calls says nothing about an agent, and including them would flatter
 * everyone above them with a denominator of agents nobody measured.
 */
export function readRateDistribution(db: DatabaseSync, chainId: number, since: string, minProbes: number): number[] {
  return (
    db
      .prepare(
        `SELECT CAST(SUM(ok) AS REAL) / COUNT(*) AS rate
           FROM probes
          WHERE chain_id = ? AND probed_at >= ? AND ${LIVE}
          GROUP BY token_id
         HAVING COUNT(*) >= ?
          ORDER BY rate`,
      )
      .all(chainId, since, minProbes) as unknown as Array<{ rate: number }>
  ).map((row) => row.rate);
}

/** The median answered-probe latency across a chain, for the speed card's comparison. */
export function readMedianLatency(db: DatabaseSync, chainId: number, since: string): number | null {
  return medianOf(latencies(db, 'chain_id = ? AND probed_at >= ?', [chainId, since]));
}

function latencies(db: DatabaseSync, where: string, args: Array<number | string>): number[] {
  return (
    db
      .prepare(
        `SELECT latency_ms AS ms FROM probes
          WHERE ${where} AND ok = 1 AND latency_ms IS NOT NULL AND ${LIVE}
          ORDER BY latency_ms`,
      )
      .all(...args) as unknown as Array<{ ms: number }>
  ).map((row) => row.ms);
}

/** Of a sorted list. Even counts take the lower of the two middles, so the figure is one that was measured. */
function medianOf(sorted: number[]): number | null {
  return sorted.length ? (sorted[Math.floor((sorted.length - 1) / 2)] ?? null) : null;
}

/**
 * The longest run of consecutive calendar days on which every call was
 * answered.
 *
 * A day nobody called is not a day the agent held the run: the run ends
 * there rather than carrying across the gap, because we did not watch and
 * cannot say. Counting it as a win would turn our own quiet weekend into
 * the agent's achievement.
 */
export function longestAnsweringRun(days: AgentDay[]): number {
  return longestAnsweringSpan(days)?.length ?? 0;
}

/** The same run with its first and last day, so a calendar can show where it fell. The earliest wins a tie. */
export interface RunSpan {
  length: number;
  from: string;
  to: string;
}

export function longestAnsweringSpan(days: AgentDay[]): RunSpan | null {
  let best: RunSpan | null = null;
  let run = 0;
  let from = '';
  let previous: string | null = null;

  for (const day of days) {
    const perfect = day.probes > 0 && day.answered === day.probes;
    if (perfect && run > 0 && previous !== null && isNextDay(previous, day.date)) run += 1;
    else if (perfect) {
      run = 1;
      from = day.date;
    } else run = 0;
    previous = day.date;
    if (run > (best?.length ?? 0)) best = { length: run, from, to: day.date };
  }
  return best;
}

function isNextDay(previous: string, date: string): boolean {
  return new Date(`${previous}T00:00:00Z`).getTime() + 86_400_000 === new Date(`${date}T00:00:00Z`).getTime();
}

/**
 * What share of the distribution this rate beats, 0 to 1.
 *
 * Strictly below, so an agent is never told it beat an identical one. With
 * the top of this population crowded — most agents that answer at all
 * answer nearly everything — ties are common and counting them as wins
 * would push almost everybody into the nineties.
 */
export function shareBeaten(sortedRates: number[], rate: number): number | null {
  if (sortedRates.length === 0) return null;
  let below = 0;
  for (const other of sortedRates) {
    if (other >= rate) break;
    below += 1;
  }
  return below / sortedRates.length;
}
