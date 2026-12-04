import type { DatabaseSync } from 'node:sqlite';

/**
 * What Pokter measured, month by month.
 *
 * Two databases answer this, so the queries sit here rather than inside
 * either store: they are one feature's reading of both, the store that owns
 * a table is `server-only` and cannot be imported from a test, and running
 * the SQL is the only thing that catches a fault in it — a query that passed
 * typecheck, lint and the build reached production broken once already
 * (`history/stats-query.ts`).
 *
 * Months are cut from the stored ISO timestamps, which are UTC. A month with
 * nothing in it returns no row at all; filling the gaps is the caller's job,
 * because a month Pokter did not sweep and a month where nothing answered
 * are different findings and only the caller knows which it is reading.
 */

export interface CoverageMonth {
  /** YYYY-MM, UTC. */
  month: string;
  /** Agents called at least once that month. */
  called: number;
  /** Of those, how many answered at least once. */
  answered: number;
  /** Calls made that month, and how many came back. */
  calls: number;
  callsAnswered: number;
}

export interface HireMonth {
  month: string;
  /** Escrows funded that month, counted by when the job was hired. */
  funded: number;
  /** Of those, how many the agent delivered and the escrow settled. */
  delivered: number;
  /** How many were funded on mainnet, in money that is worth something. */
  mainnet: number;
}

/**
 * Rows Pokter marked as its own measurement error are left out, as they are
 * everywhere availability is read.
 */
export function readCoverageByMonth(db: DatabaseSync): CoverageMonth[] {
  return db
    .prepare(
      `SELECT substr(probed_at, 1, 7) AS month,
              COUNT(DISTINCT chain_id || ':' || token_id) AS called,
              COUNT(DISTINCT CASE WHEN ok = 1
                    THEN chain_id || ':' || token_id END) AS answered,
              COUNT(*) AS calls,
              COALESCE(SUM(ok), 0) AS callsAnswered
         FROM probes
        WHERE id NOT IN (SELECT probe_id FROM probe_corrections)
        GROUP BY month
        ORDER BY month`,
    )
    .all() as unknown as CoverageMonth[];
}

export function readHiresByMonth(db: DatabaseSync): HireMonth[] {
  return db
    .prepare(
      `SELECT substr(hired_at, 1, 7) AS month,
              COUNT(*) AS funded,
              COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS delivered,
              COALESCE(SUM(CASE WHEN is_testnet = 0 THEN 1 ELSE 0 END), 0) AS mainnet
         FROM jobs
        GROUP BY month
        ORDER BY month`,
    )
    .all() as unknown as HireMonth[];
}

/** One month of the record, with both readings lined up. */
export interface MeasuredMonth {
  /** YYYY-MM, UTC. */
  month: string;
  /**
   * Null for a month Pokter did not sweep. Absence, not a zero anybody
   * measured: nobody was called, so nobody failed to answer.
   */
  called: number | null;
  answered: number | null;
  calls: number | null;
  callsAnswered: number | null;
  /**
   * Zero where it is zero. The jobs table is the whole record of what was
   * hired, so a month with no row is a month nothing was funded in, which
   * is a finding rather than a gap.
   */
  funded: number;
  delivered: number;
  mainnet: number;
}

/** Every month from the first reading to the last, including the empty ones. */
export function measuredMonths(coverage: CoverageMonth[], hires: HireMonth[]): MeasuredMonth[] {
  const months = [...coverage.map((row) => row.month), ...hires.map((row) => row.month)].filter(Boolean).sort();
  const first = months[0];
  const last = months[months.length - 1];
  if (!first || !last) return [];

  const byCoverage = new Map(coverage.map((row) => [row.month, row]));
  const byHire = new Map(hires.map((row) => [row.month, row]));
  const out: MeasuredMonth[] = [];

  for (let at = first; at <= last; at = nextMonth(at)) {
    const c = byCoverage.get(at);
    const h = byHire.get(at);
    out.push({
      month: at,
      called: c?.called ?? null,
      answered: c?.answered ?? null,
      calls: c?.calls ?? null,
      callsAnswered: c?.callsAnswered ?? null,
      funded: h?.funded ?? 0,
      delivered: h?.delivered ?? 0,
      mainnet: h?.mainnet ?? 0,
    });
  }
  return out;
}

function nextMonth(month: string): string {
  const [year, index] = month.split('-').map(Number) as [number, number];
  return index === 12 ? `${year + 1}-01` : `${year}-${String(index + 1).padStart(2, '0')}`;
}
