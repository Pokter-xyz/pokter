import 'server-only';

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import { catalogueChanged } from '@/lib/catalogue-version';
import { readBriefQuote, writeBriefQuote } from '@/lib/history/brief-quote-query';
import { readCoverageByMonth, type CoverageMonth } from '@/lib/census/history-query';
import { readLastProbedAt, readProbeTotals } from '@/lib/history/stats-query';
import { readAgentDays, readAgentYear, readMedianLatency, readRateDistribution, type AgentDay, type AgentYear } from '@/lib/wrapped/query';
import type { CorrectableProbe, ProbeCorrection } from './corrections';

/** One recorded probe of one agent at one moment. */
/** The newest checks on record, leaving out the ones Pokter marked as its own error. Takes the limit. */
export const RECENT_PROBES_SQL = 'SELECT * FROM probes WHERE id NOT IN (SELECT probe_id FROM probe_corrections) ORDER BY probed_at DESC LIMIT ?';

export interface ProbeRecord {
  chainId: number;
  tokenId: string;
  endpoint: string | null;
  protocol: string;
  ok: boolean;
  latencyMs: number | null;
  status: number | null;
  detail: string;
  probedAt: string;
  /** The probe revision that took it (`PROBE_ADAPTER`); null on rows from before it was recorded. */
  adapter?: string | null;
}

/**
 * The last price one agent quoted for itself.
 *
 * Only ever one row per agent: a quote carries an expiry measured in minutes,
 * so a history of stale prices would be a history of numbers nobody may still
 * honour. The current observation, dated, is the honest thing to keep.
 */
export interface QuoteRecord {
  chainId: number;
  tokenId: string;
  priceRaw: string;
  priceU: number;
  currency: string;
  signer: string;
  quotedAt: string;
  expiresAt: string | null;
  /** The chain and contract the seller bound its signature to, if it said. */
  domain: { chainId: number; verifyingContract: string } | null;
}

/** Summary of one sweep across the roster. */
export interface QuoteFailureRecord {
  chainId: number;
  tokenId: string;
  code: string;
  detail: string | null;
  sellerReason: string | null;
  observedAt: string;
}

/**
 * The last signed quote a buyer's own brief got from one agent.
 *
 * Only ever one row per agent, like `QuoteRecord`: what matters is whether
 * the agent priced a real brief recently, not a list of expired prices.
 * `@/lib/hire/blocker` reads it as `BriefQuote`, and that is where what it
 * may and may not override is decided.
 */
export interface BriefQuoteRecord {
  quotedAt: string;
  payable: boolean;
}

export interface SweepRecord {
  startedAt: string;
  finishedAt: string;
  agents: number;
  probes: number;
  answered: number;
}

/**
 * Persistence for accumulated measurements.
 *
 * Kept behind an interface deliberately: the SQLite implementation writes to
 * local disk, which is correct for a long-running host but wrong for an
 * ephemeral serverless filesystem. Swapping in a hosted database at deploy time
 * should not require touching anything above this boundary.
 */
export interface ProbeStore {
  record(probes: ProbeRecord[]): void;
  recordSweep(sweep: SweepRecord): void;
  /** Replace each agent's stored quote with what it just said. */
  recordQuotes(quotes: QuoteRecord[]): void;
  /** The last quote held for each of the given agents, keyed `chainId:tokenId`. */
  quotesFor(agents: { chainId: number; tokenId: string }[]): Map<string, QuoteRecord>;
  /** Agents whose stored price this wallet signed, on any chain. */
  agentsBySigner(wallet: string): { chainId: number; tokenId: string }[];
  /**
   * Whether each agent's card last said its endpoint needs credentials. Only
   * the latest reading is kept: a builder who opens the endpoint is hireable
   * from the next sweep.
   */
  recordCardAccess(entries: { chainId: number; tokenId: string; requiresAuth: boolean; observedAt: string }[]): void;
  /** Agents whose card last required credentials, as `chainId:tokenId`. */
  gatedAgents(): Set<string>;
  /** Probes for one agent, newest first, limited to `since`. */
  historyFor(chainId: number, tokenId: string, since: Date): ProbeRecord[];
  /** Agents we hold any history for, as `chainId:tokenId`. */
  trackedAgents(): { chainId: number; tokenId: string }[];
  /**
   * When each agent on a chain was last probed, keyed by token id.
   *
   * This is how a bounded sweep decides who to spend its budget on: oldest
   * reading first, so coverage accumulates across runs instead of a single
   * run trying to walk the whole roster. `idx_probes_agent` already orders
   * by `(chain_id, token_id, probed_at DESC)`, so the grouping is served
   * from the index rather than a scan of the probe table.
   */
  lastProbedAt(chainId: number): Map<string, string>;
  /**
   * Add an agent to the sweep roster without recording anything about it.
   *
   * Deliberately separate from `record`. Enrolment says "call this from now
   * on"; a probe says "this is what happened when we did". Keeping them apart
   * is what stops a builder who runs the diagnostic repeatedly from writing
   * their own track record — every figure Pokter publishes still comes from a
   * sweep Pokter scheduled, which is the one claim this marketplace cannot
   * afford to have bought.
   */
  enroll(agents: { chainId: number; tokenId: string }[]): void;
  /** Agents asked to be measured, whether or not they have been yet. */
  enrolledAgents(): { chainId: number; tokenId: string }[];
  /** The newest registration time discovery has read on a chain (see discovery.ts), or null before its first run. */
  discoveryCursor(chainId: number): string | null;
  setDiscoveryCursor(chainId: number, newestCreatedAt: string): void;
  /** Queues newly seen registrations; one already queued, promoted or dropped is left as it is. Returns how many were added. */
  enqueueDiscovered(rows: { chainId: number; tokenId: string; registeredAt: string | null }[], now?: string): number;
  /** Queued new registrations due a try on a chain, longest waiting first. Backfilled ones have their own (`dueBackfill`). */
  dueDiscoveries(chainId: number, now: string, limit: number): { chainId: number; tokenId: string; attempts: number }[];
  /** `host` is the address host the try would call, kept so the backfill can sample a host before calling all of it. */
  recordDiscoveryAttempt(input: { chainId: number; tokenId: string; state: string; attempts: number; nextAttemptAt: string | null; outcome: string; at: string; host?: string | null }): void;
  /** Discovered agents that answered, new or backfilled: part of the roster from then on. */
  discoveredAgents(): { chainId: number; tokenId: string }[];
  /** New registrations only: the backfill reports its own (`backfillCounts`). */
  discoveryCounts(chainId: number): { queued: number; promoted: number; dropped: number; cursor: string | null };
  /** How far each backfill pass on a chain has read (see discovery.ts); a pass never started has no row. */
  backfillPasses(chainId: number): { pass: string; cursor: string | null; done: boolean; pages: number }[];
  /** Records a page read: where the next one starts, and whether this pass reached the end. */
  saveBackfillPage(chainId: number, pass: string, cursor: string | null, done: boolean): void;
  /** Queues older registrations; any already in the queue, new or backfilled, are left as they are. Returns how many were added. */
  enqueueBackfill(rows: { chainId: number; tokenId: string; registeredAt: string | null }[], now?: string): number;
  /** Backfilled registrations still waiting for their one try. */
  backfillWaiting(chainId: number): number;
  /** The next backfilled registrations to try, oldest registration first. */
  dueBackfill(chainId: number, limit: number): { chainId: number; tokenId: string; attempts: number }[];
  /** Backfill tries per address host, and how many answered; sampled-out rows are not tries. */
  backfillHostStats(chainId: number): Map<string, { tried: number; answered: number }>;
  backfillCounts(chainId: number): { queued: number; promoted: number; dropped: number; sampledOut: number; pages: number; passesDone: number; started: boolean };
  /** Every MCP probe row, with whether it is already corrected, for planning corrections. */
  correctableMcpRows(): CorrectableProbe[];
  /** Marks rows as Pokter's measurement error. Idempotent; returns how many were newly marked. */
  applyCorrections(corrections: ProbeCorrection[]): number;
  /** Corrected rows for one agent, by reason, for the agent page to disclose. */
  correctionsFor(chainId: number, tokenId: string): Array<{ rule: string; reason: string; count: number }>;
  /** Records why price requests failed, and clears the agents that quoted. */
  recordQuoteOutcomes(failed: QuoteFailureRecord[], quoted: { chainId: number; tokenId: string }[]): void;
  /** Why the latest price request to an agent failed, or null when it quoted or was never asked. */
  quoteFailureFor(chainId: number, tokenId: string): QuoteFailureRecord | null;
  /**
   * A buyer's brief got a signed, verified quote from this agent now.
   *
   * `payable` is whether an enabled escrow settles the currency it signed,
   * decided where the quote was read with `escrowChainForCurrency`. It is
   * recorded rather than inferred later because an unpayable signature is
   * still a signature: it proves the agent prices, and it must not be read
   * as proof that the agent can be hired.
   */
  noteBriefQuote(chainId: number, tokenId: string, quote: { payable: boolean; at?: string }): void;
  /** The last signed quote a buyer's brief got from this agent, or null. */
  briefQuote(chainId: number, tokenId: string): BriefQuoteRecord | null;
  /** Agents that have signed a price for Pokter: offered for sale, so measured. */
  quotedAgents(): { chainId: number; tokenId: string }[];
  lastSweep(): SweepRecord | null;
  /** Aggregate counts for the ecosystem panel. */
  /**
   * Measurement totals, optionally for one chain.
   *
   * The filter exists because Pokter probes more than it lists. Testnet
   * agents are measured so a track record accrues before anything is
   * listed from there, and folding those into the census would quietly
   * restate what "agents monitored" means on a page whose argument is the
   * size of the gap between registered and answering.
   */
  stats(chainId?: number): StoreStats;
  /**
   * One agent's calls over a span of the caller's choosing, past the
   * thirty days every other read of this store is capped at.
   */
  yearFor(chainId: number, tokenId: string, since: string): { year: AgentYear; days: AgentDay[] };
  /** What the rest of a chain did over the same span, for a rank and a comparison. */
  chainBaseline(chainId: number, since: string, minProbes: number): { rates: number[]; medianMs: number | null };
  /** How many agents were called each month, and how many of them answered. */
  coverageByMonth(): CoverageMonth[];
  /** The most recent probes taken, newest first, across all agents. */
  recent(limit: number): ProbeRecord[];
}

/** What Pokter itself has measured, as opposed to what the registry reports. */
export interface StoreStats {
  agentsMonitored: number;
  /**
   * Agents that have ever answered Pokter when called.
   *
   * Counted separately from `agentsMonitored` because the difference between
   * them is the one number this marketplace exists to report: a registry
   * entry is a claim that something is there, and most of them are not.
   */
  agentsAnswering: number;
  probesTaken: number;
  probesAnswered: number;
  sweeps: number;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS probes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    chain_id   INTEGER NOT NULL,
    token_id   TEXT    NOT NULL,
    endpoint   TEXT,
    protocol   TEXT    NOT NULL,
    ok         INTEGER NOT NULL,
    latency_ms INTEGER,
    status     INTEGER,
    detail     TEXT    NOT NULL,
    probed_at  TEXT    NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_probes_agent
    ON probes (chain_id, token_id, probed_at DESC);

  -- The newest checks across every agent (RECENT_PROBES_SQL). Pages read
  -- them on each render, and without this that read sorts the whole table.
  CREATE INDEX IF NOT EXISTS idx_probes_newest
    ON probes (probed_at DESC);

  CREATE TABLE IF NOT EXISTS quotes (
    chain_id   INTEGER NOT NULL,
    token_id   TEXT    NOT NULL,
    price_raw  TEXT    NOT NULL,
    price_u    REAL    NOT NULL,
    currency   TEXT    NOT NULL,
    signer     TEXT    NOT NULL,
    quoted_at  TEXT    NOT NULL,
    expires_at TEXT,
    domain_chain_id INTEGER,
    domain_contract TEXT,
    PRIMARY KEY (chain_id, token_id)
  );

  CREATE TABLE IF NOT EXISTS card_access (
    chain_id      INTEGER NOT NULL,
    token_id      TEXT    NOT NULL,
    requires_auth INTEGER NOT NULL,
    observed_at   TEXT    NOT NULL,
    PRIMARY KEY (chain_id, token_id)
  );

  CREATE TABLE IF NOT EXISTS enrolled (
    chain_id    INTEGER NOT NULL,
    token_id    TEXT    NOT NULL,
    enrolled_at TEXT    NOT NULL,
    PRIMARY KEY (chain_id, token_id)
  );

  -- Why the latest price request to an agent failed, if it did. One row per
  -- agent, replaced each sweep and removed when the agent quotes.
  CREATE TABLE IF NOT EXISTS quote_failures (
    chain_id      INTEGER NOT NULL,
    token_id      TEXT    NOT NULL,
    code          TEXT    NOT NULL,
    detail        TEXT,
    seller_reason TEXT,
    observed_at   TEXT    NOT NULL,
    PRIMARY KEY (chain_id, token_id)
  );

  -- When a buyer's own brief last got a signed, verified quote from an agent.
  -- The sweep's quote_failures come from its own generic price request, which
  -- some agents answer without a price because it names no wallet or token;
  -- a signed quote for a real brief proves the agent can be priced. The
  -- payable column says whether an enabled escrow settles the currency it
  -- signed: a price nothing can pay is not evidence that it can be hired.
  CREATE TABLE IF NOT EXISTS brief_quotes (
    chain_id  INTEGER NOT NULL,
    token_id  TEXT    NOT NULL,
    quoted_at TEXT    NOT NULL,
    payable   INTEGER NOT NULL,
    PRIMARY KEY (chain_id, token_id)
  );

  -- A probe row Pokter mismeasured: the row itself is never edited or
  -- deleted, and reads that feed availability leave corrected rows out.
  CREATE TABLE IF NOT EXISTS probe_corrections (
    probe_id     INTEGER PRIMARY KEY,
    rule         TEXT    NOT NULL,
    reason       TEXT    NOT NULL,
    corrected_at TEXT    NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sweeps (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at  TEXT    NOT NULL,
    finished_at TEXT    NOT NULL,
    agents      INTEGER NOT NULL,
    probes      INTEGER NOT NULL,
    answered    INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS discovery_cursor (
    chain_id          INTEGER PRIMARY KEY,
    newest_created_at TEXT    NOT NULL,
    read_at           TEXT    NOT NULL
  );

  CREATE TABLE IF NOT EXISTS discovery_queue (
    chain_id        INTEGER NOT NULL,
    token_id        TEXT    NOT NULL,
    registered_at   TEXT,
    first_seen      TEXT    NOT NULL,
    attempts        INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TEXT    NOT NULL,
    last_attempt_at TEXT,
    last_outcome    TEXT,
    state           TEXT    NOT NULL,
    PRIMARY KEY (chain_id, token_id)
  );

  CREATE INDEX IF NOT EXISTS idx_discovery_due ON discovery_queue (chain_id, state, next_attempt_at);

  -- How far each backfill pass has read the registry, by the indexer's cursor.
  CREATE TABLE IF NOT EXISTS registry_backfill (
    chain_id INTEGER NOT NULL,
    pass     TEXT    NOT NULL,
    cursor   TEXT,
    done     INTEGER NOT NULL DEFAULT 0,
    pages    INTEGER NOT NULL DEFAULT 0,
    read_at  TEXT,
    PRIMARY KEY (chain_id, pass)
  );
`;

interface ProbeRow {
  chain_id: number;
  token_id: string;
  endpoint: string | null;
  protocol: string;
  ok: number;
  latency_ms: number | null;
  status: number | null;
  detail: string;
  probed_at: string;
  adapter?: string | null;
}

interface QuoteRow {
  chain_id: number;
  token_id: string;
  price_raw: string;
  price_u: number;
  currency: string;
  signer: string;
  quoted_at: string;
  expires_at: string | null;
  domain_chain_id: number | null;
  domain_contract: string | null;
}

interface SweepRow {
  started_at: string;
  finished_at: string;
  agents: number;
  probes: number;
  answered: number;
}

function rowToProbe(row: ProbeRow): ProbeRecord {
  return {
    chainId: row.chain_id,
    tokenId: row.token_id,
    endpoint: row.endpoint,
    protocol: row.protocol,
    ok: row.ok === 1,
    latencyMs: row.latency_ms,
    status: row.status,
    detail: row.detail,
    probedAt: row.probed_at,
    adapter: row.adapter ?? null,
  };
}

class SqliteProbeStore implements ProbeStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    // WAL keeps a running sweep from blocking page reads.
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec(SCHEMA);
    // CREATE TABLE IF NOT EXISTS does not add columns to a table that is
    // already there, and the deployed index has quotes in it worth keeping.
    for (const statement of [
      'ALTER TABLE quotes ADD COLUMN domain_chain_id INTEGER',
      'ALTER TABLE quotes ADD COLUMN domain_contract TEXT',
      'ALTER TABLE probes ADD COLUMN adapter TEXT',
      /* A table made before `payable` existed crashed every hire page that read it. Old rows read as unpayable, the safe direction. */
      'ALTER TABLE brief_quotes ADD COLUMN payable INTEGER NOT NULL DEFAULT 0',
      /* Every row before the backfill came from discovery of new registrations. */
      "ALTER TABLE discovery_queue ADD COLUMN source TEXT NOT NULL DEFAULT 'new'",
      'ALTER TABLE discovery_queue ADD COLUMN host TEXT',
    ]) {
      try {
        this.db.exec(statement);
      } catch (error) {
        if (!(error instanceof Error) || !/duplicate column name/i.test(error.message)) {
          throw error;
        }
      }
    }
    /* After the columns it names exist. */
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_discovery_source ON discovery_queue (chain_id, source, state)');
  }

  record(probes: ProbeRecord[]): void {
    if (probes.length === 0) return;

    const insert = this.db.prepare(
      `INSERT INTO probes
         (chain_id, token_id, endpoint, protocol, ok, latency_ms, status, detail, probed_at, adapter)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    this.db.exec('BEGIN');
    try {
      for (const p of probes) {
        insert.run(
          p.chainId,
          p.tokenId,
          p.endpoint,
          p.protocol,
          p.ok ? 1 : 0,
          p.latencyMs,
          p.status,
          p.detail,
          p.probedAt,
          p.adapter ?? null,
        );
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  recordQuotes(quotes: QuoteRecord[]): void {
    if (quotes.length === 0) return;
    catalogueChanged();

    const upsert = this.db.prepare(
      `INSERT INTO quotes
         (chain_id, token_id, price_raw, price_u, currency, signer, quoted_at, expires_at,
          domain_chain_id, domain_contract)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (chain_id, token_id) DO UPDATE SET
         price_raw = excluded.price_raw,
         price_u = excluded.price_u,
         currency = excluded.currency,
         signer = excluded.signer,
         quoted_at = excluded.quoted_at,
         expires_at = excluded.expires_at,
         domain_chain_id = excluded.domain_chain_id,
         domain_contract = excluded.domain_contract`,
    );

    this.db.exec('BEGIN');
    try {
      for (const q of quotes) {
        upsert.run(
          q.chainId,
          q.tokenId,
          q.priceRaw,
          q.priceU,
          q.currency,
          q.signer,
          q.quotedAt,
          q.expiresAt,
          q.domain?.chainId ?? null,
          q.domain?.verifyingContract ?? null,
        );
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  recordCardAccess(entries: { chainId: number; tokenId: string; requiresAuth: boolean; observedAt: string }[]): void {
    if (entries.length === 0) return;
    const upsert = this.db.prepare(
      `INSERT INTO card_access (chain_id, token_id, requires_auth, observed_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (chain_id, token_id) DO UPDATE SET
         requires_auth = excluded.requires_auth,
         observed_at = excluded.observed_at`,
    );
    this.db.exec('BEGIN');
    try {
      for (const entry of entries) {
        upsert.run(entry.chainId, entry.tokenId, entry.requiresAuth ? 1 : 0, entry.observedAt);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  gatedAgents(): Set<string> {
    const rows = this.db
      .prepare('SELECT chain_id, token_id FROM card_access WHERE requires_auth = 1')
      .all() as unknown as { chain_id: number; token_id: string }[];
    return new Set(rows.map((row) => `${row.chain_id}:${row.token_id}`));
  }

  agentsBySigner(wallet: string): { chainId: number; tokenId: string }[] {
    const rows = this.db.prepare('SELECT chain_id, token_id FROM quotes WHERE lower(signer) = ?').all(wallet.toLowerCase()) as Array<{ chain_id: number; token_id: string }>;
    return rows.map((row) => ({ chainId: row.chain_id, tokenId: row.token_id }));
  }

  quotesFor(
    agents: { chainId: number; tokenId: string }[],
  ): Map<string, QuoteRecord> {
    const found = new Map<string, QuoteRecord>();
    if (agents.length === 0) return found;

    const select = this.db.prepare(
      'SELECT * FROM quotes WHERE chain_id = ? AND token_id = ?',
    );
    for (const agent of agents) {
      const row = select.get(agent.chainId, agent.tokenId) as
        | unknown as QuoteRow
        | undefined;
      if (!row) continue;
      found.set(`${row.chain_id}:${row.token_id}`, {
        chainId: row.chain_id,
        tokenId: row.token_id,
        priceRaw: row.price_raw,
        priceU: row.price_u,
        currency: row.currency,
        signer: row.signer,
        quotedAt: row.quoted_at,
        expiresAt: row.expires_at,
        domain:
          row.domain_chain_id && row.domain_contract
            ? { chainId: row.domain_chain_id, verifyingContract: row.domain_contract }
            : null,
      });
    }
    return found;
  }

  recordSweep(sweep: SweepRecord): void {
    this.db
      .prepare(
        `INSERT INTO sweeps (started_at, finished_at, agents, probes, answered)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        sweep.startedAt,
        sweep.finishedAt,
        sweep.agents,
        sweep.probes,
        sweep.answered,
      );
  }

  historyFor(chainId: number, tokenId: string, since: Date): ProbeRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM probes
          WHERE chain_id = ? AND token_id = ? AND probed_at >= ?
            AND id NOT IN (SELECT probe_id FROM probe_corrections)
          ORDER BY probed_at DESC`,
      )
      .all(chainId, tokenId, since.toISOString()) as unknown as ProbeRow[];

    return rows.map(rowToProbe);
  }

  trackedAgents(): { chainId: number; tokenId: string }[] {
    const rows = this.db
      .prepare('SELECT DISTINCT chain_id, token_id FROM probes')
      .all() as unknown as { chain_id: number; token_id: string }[];

    return rows.map((r) => ({ chainId: r.chain_id, tokenId: r.token_id }));
  }

  lastProbedAt(chainId: number): Map<string, string> {
    return readLastProbedAt(this.db, chainId);
  }

  enroll(agents: { chainId: number; tokenId: string }[]): void {
    if (agents.length === 0) return;
    const now = new Date().toISOString();
    const insert = this.db.prepare(
      `INSERT INTO enrolled (chain_id, token_id, enrolled_at)
       VALUES (?, ?, ?)
       ON CONFLICT (chain_id, token_id) DO NOTHING`,
    );
    this.db.exec('BEGIN');
    try {
      for (const agent of agents) {
        insert.run(agent.chainId, agent.tokenId, now);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  recordQuoteOutcomes(failed: QuoteFailureRecord[], quoted: { chainId: number; tokenId: string }[]): void {
    if (failed.length === 0 && quoted.length === 0) return;
    catalogueChanged();
    const upsert = this.db.prepare(
      `INSERT INTO quote_failures (chain_id, token_id, code, detail, seller_reason, observed_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (chain_id, token_id) DO UPDATE SET code = excluded.code, detail = excluded.detail, seller_reason = excluded.seller_reason, observed_at = excluded.observed_at`,
    );
    const clear = this.db.prepare('DELETE FROM quote_failures WHERE chain_id = ? AND token_id = ?');
    this.db.exec('BEGIN');
    try {
      for (const f of failed) upsert.run(f.chainId, f.tokenId, f.code, f.detail, f.sellerReason, f.observedAt);
      for (const q of quoted) clear.run(q.chainId, q.tokenId);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  quoteFailureFor(chainId: number, tokenId: string): QuoteFailureRecord | null {
    const row = this.db
      .prepare('SELECT * FROM quote_failures WHERE chain_id = ? AND token_id = ?')
      .get(chainId, tokenId) as { chain_id: number; token_id: string; code: string; detail: string | null; seller_reason: string | null; observed_at: string } | undefined;
    return row ? { chainId: row.chain_id, tokenId: row.token_id, code: row.code, detail: row.detail, sellerReason: row.seller_reason, observedAt: row.observed_at } : null;
  }

  /* Both in `brief-quote-query`, so the write's own rule can be executed in a test. */
  noteBriefQuote(chainId: number, tokenId: string, quote: { payable: boolean; at?: string }): void {
    catalogueChanged();
    writeBriefQuote(this.db, chainId, tokenId, { quotedAt: quote.at ?? new Date().toISOString(), payable: quote.payable });
  }

  briefQuote(chainId: number, tokenId: string): BriefQuoteRecord | null {
    return readBriefQuote(this.db, chainId, tokenId);
  }

  quotedAgents(): { chainId: number; tokenId: string }[] {
    const rows = this.db
      .prepare('SELECT DISTINCT chain_id, token_id FROM quotes')
      .all() as unknown as { chain_id: number; token_id: string }[];
    return rows.map((r) => ({ chainId: r.chain_id, tokenId: r.token_id }));
  }

  correctableMcpRows(): CorrectableProbe[] {
    const rows = this.db
      .prepare(
        `SELECT p.id, p.chain_id, p.token_id, p.protocol, p.ok, p.status, p.probed_at, c.probe_id AS corrected
           FROM probes p LEFT JOIN probe_corrections c ON c.probe_id = p.id
          WHERE p.protocol = 'mcp'`,
      )
      .all() as unknown as Array<{ id: number; chain_id: number; token_id: string; protocol: string; ok: number; status: number | null; probed_at: string; corrected: number | null }>;
    return rows.map((r) => ({ id: r.id, chainId: r.chain_id, tokenId: r.token_id, protocol: r.protocol, ok: r.ok === 1, status: r.status, probedAt: r.probed_at, corrected: r.corrected !== null }));
  }

  applyCorrections(corrections: ProbeCorrection[]): number {
    if (corrections.length === 0) return 0;
    const now = new Date().toISOString();
    const insert = this.db.prepare(
      `INSERT INTO probe_corrections (probe_id, rule, reason, corrected_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (probe_id) DO NOTHING`,
    );
    let added = 0;
    this.db.exec('BEGIN');
    try {
      for (const c of corrections) added += Number(insert.run(c.probeId, c.rule, c.reason, now).changes);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return added;
  }

  correctionsFor(chainId: number, tokenId: string): Array<{ rule: string; reason: string; count: number }> {
    return this.db
      .prepare(
        `SELECT c.rule, c.reason, COUNT(*) AS count FROM probe_corrections c JOIN probes p ON p.id = c.probe_id
          WHERE p.chain_id = ? AND p.token_id = ? GROUP BY c.rule, c.reason`,
      )
      .all(chainId, tokenId) as unknown as Array<{ rule: string; reason: string; count: number }>;
  }

  enrolledAgents(): { chainId: number; tokenId: string }[] {
    const rows = this.db
      .prepare('SELECT chain_id, token_id FROM enrolled')
      .all() as unknown as { chain_id: number; token_id: string }[];
    return rows.map((r) => ({ chainId: r.chain_id, tokenId: r.token_id }));
  }

  discoveryCursor(chainId: number): string | null {
    const row = this.db.prepare('SELECT newest_created_at FROM discovery_cursor WHERE chain_id = ?').get(chainId) as { newest_created_at: string } | undefined;
    return row?.newest_created_at ?? null;
  }

  setDiscoveryCursor(chainId: number, newestCreatedAt: string): void {
    this.db
      .prepare(
        `INSERT INTO discovery_cursor (chain_id, newest_created_at, read_at) VALUES (?, ?, ?)
         ON CONFLICT (chain_id) DO UPDATE SET newest_created_at = excluded.newest_created_at, read_at = excluded.read_at`,
      )
      .run(chainId, newestCreatedAt, new Date().toISOString());
  }

  enqueueDiscovered(rows: { chainId: number; tokenId: string; registeredAt: string | null }[], now = new Date().toISOString()): number {
    if (rows.length === 0) return 0;
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO discovery_queue (chain_id, token_id, registered_at, first_seen, attempts, next_attempt_at, state)
       VALUES (?, ?, ?, ?, 0, ?, 'queued')`,
    );
    let added = 0;
    this.db.exec('BEGIN');
    try {
      for (const row of rows) added += Number(insert.run(row.chainId, row.tokenId, row.registeredAt, now, now).changes);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return added;
  }

  dueDiscoveries(chainId: number, now: string, limit: number): { chainId: number; tokenId: string; attempts: number }[] {
    const rows = this.db
      .prepare(
        `SELECT chain_id, token_id, attempts FROM discovery_queue
         WHERE chain_id = ? AND source = 'new' AND state = 'queued' AND next_attempt_at <= ?
         ORDER BY next_attempt_at, first_seen LIMIT ?`,
      )
      .all(chainId, now, limit) as unknown as { chain_id: number; token_id: string; attempts: number }[];
    return rows.map((r) => ({ chainId: r.chain_id, tokenId: r.token_id, attempts: r.attempts }));
  }

  recordDiscoveryAttempt(input: { chainId: number; tokenId: string; state: string; attempts: number; nextAttemptAt: string | null; outcome: string; at: string; host?: string | null }): void {
    this.db
      .prepare(
        `UPDATE discovery_queue SET state = ?, attempts = ?, next_attempt_at = COALESCE(?, next_attempt_at), last_attempt_at = ?, last_outcome = ?, host = COALESCE(?, host)
         WHERE chain_id = ? AND token_id = ?`,
      )
      .run(input.state, input.attempts, input.nextAttemptAt, input.at, input.outcome, input.host ?? null, input.chainId, input.tokenId);
  }

  discoveredAgents(): { chainId: number; tokenId: string }[] {
    const rows = this.db
      .prepare("SELECT chain_id, token_id FROM discovery_queue WHERE state = 'promoted'")
      .all() as unknown as { chain_id: number; token_id: string }[];
    return rows.map((r) => ({ chainId: r.chain_id, tokenId: r.token_id }));
  }

  discoveryCounts(chainId: number): { queued: number; promoted: number; dropped: number; cursor: string | null } {
    const rows = this.db
      .prepare("SELECT state, COUNT(*) AS n FROM discovery_queue WHERE chain_id = ? AND source = 'new' GROUP BY state")
      .all(chainId) as unknown as { state: string; n: number }[];
    const count = (state: string) => Number(rows.find((r) => r.state === state)?.n ?? 0);
    return { queued: count('queued'), promoted: count('promoted'), dropped: count('dropped'), cursor: this.discoveryCursor(chainId) };
  }

  backfillPasses(chainId: number): { pass: string; cursor: string | null; done: boolean; pages: number }[] {
    const rows = this.db
      .prepare('SELECT pass, cursor, done, pages FROM registry_backfill WHERE chain_id = ?')
      .all(chainId) as unknown as { pass: string; cursor: string | null; done: number; pages: number }[];
    return rows.map((r) => ({ pass: r.pass, cursor: r.cursor, done: r.done === 1, pages: Number(r.pages) }));
  }

  saveBackfillPage(chainId: number, pass: string, cursor: string | null, done: boolean): void {
    this.db
      .prepare(
        `INSERT INTO registry_backfill (chain_id, pass, cursor, done, pages, read_at) VALUES (?, ?, ?, ?, 1, ?)
         ON CONFLICT (chain_id, pass) DO UPDATE SET cursor = excluded.cursor, done = excluded.done, pages = pages + 1, read_at = excluded.read_at`,
      )
      .run(chainId, pass, cursor, done ? 1 : 0, new Date().toISOString());
  }

  enqueueBackfill(rows: { chainId: number; tokenId: string; registeredAt: string | null }[], now = new Date().toISOString()): number {
    if (rows.length === 0) return 0;
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO discovery_queue (chain_id, token_id, registered_at, first_seen, attempts, next_attempt_at, state, source)
       VALUES (?, ?, ?, ?, 0, ?, 'queued', 'backfill')`,
    );
    let added = 0;
    this.db.exec('BEGIN');
    try {
      for (const row of rows) added += Number(insert.run(row.chainId, row.tokenId, row.registeredAt, now, now).changes);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return added;
  }

  backfillWaiting(chainId: number): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS n FROM discovery_queue WHERE chain_id = ? AND source = 'backfill' AND state = 'queued'")
      .get(chainId) as { n: number } | undefined;
    return Number(row?.n ?? 0);
  }

  dueBackfill(chainId: number, limit: number): { chainId: number; tokenId: string; attempts: number }[] {
    const rows = this.db
      .prepare(
        `SELECT chain_id, token_id, attempts FROM discovery_queue
         WHERE chain_id = ? AND source = 'backfill' AND state = 'queued'
         ORDER BY registered_at, first_seen LIMIT ?`,
      )
      .all(chainId, limit) as unknown as { chain_id: number; token_id: string; attempts: number }[];
    return rows.map((r) => ({ chainId: r.chain_id, tokenId: r.token_id, attempts: r.attempts }));
  }

  backfillHostStats(chainId: number): Map<string, { tried: number; answered: number }> {
    const rows = this.db
      .prepare(
        `SELECT host, COUNT(*) AS tried, SUM(CASE WHEN last_outcome = 'answered' THEN 1 ELSE 0 END) AS answered
           FROM discovery_queue
          WHERE chain_id = ? AND source = 'backfill' AND host IS NOT NULL AND last_outcome IS NOT NULL AND last_outcome != 'host-sampled'
          GROUP BY host`,
      )
      .all(chainId) as unknown as { host: string; tried: number; answered: number }[];
    return new Map(rows.map((r) => [r.host, { tried: Number(r.tried), answered: Number(r.answered) }]));
  }

  backfillCounts(chainId: number): { queued: number; promoted: number; dropped: number; sampledOut: number; pages: number; passesDone: number; started: boolean } {
    const rows = this.db
      .prepare(
        `SELECT state, last_outcome = 'host-sampled' AS sampled, COUNT(*) AS n FROM discovery_queue
          WHERE chain_id = ? AND source = 'backfill' GROUP BY state, sampled`,
      )
      .all(chainId) as unknown as { state: string; sampled: number | null; n: number }[];
    const count = (state: string, sampled?: boolean) =>
      rows.filter((r) => r.state === state && (sampled === undefined || (r.sampled === 1) === sampled)).reduce((sum, r) => sum + Number(r.n), 0);
    const passes = this.backfillPasses(chainId);
    return {
      queued: count('queued'),
      promoted: count('promoted'),
      dropped: count('dropped', false),
      sampledOut: count('dropped', true),
      pages: passes.reduce((sum, p) => sum + p.pages, 0),
      passesDone: passes.filter((p) => p.done).length,
      started: passes.length > 0,
    };
  }

  recent(limit: number): ProbeRecord[] {
    const rows = this.db
      .prepare(RECENT_PROBES_SQL)
      .all(limit) as unknown as ProbeRow[];
    return rows.map(rowToProbe);
  }

  yearFor(chainId: number, tokenId: string, since: string): { year: AgentYear; days: AgentDay[] } {
    return { year: readAgentYear(this.db, chainId, tokenId, since), days: readAgentDays(this.db, chainId, tokenId, since) };
  }

  chainBaseline(chainId: number, since: string, minProbes: number): { rates: number[]; medianMs: number | null } {
    return { rates: readRateDistribution(this.db, chainId, since, minProbes), medianMs: readMedianLatency(this.db, chainId, since) };
  }

  coverageByMonth(): CoverageMonth[] {
    return readCoverageByMonth(this.db);
  }

  stats(chainId?: number): StoreStats {
    const probes = readProbeTotals(this.db, chainId);

    const sweeps = this.db
      .prepare('SELECT COUNT(*) AS n FROM sweeps')
      .get() as unknown as { n: number };

    return {
      agentsMonitored: probes.agents,
      agentsAnswering: probes.answering,
      probesTaken: probes.taken,
      probesAnswered: probes.answered,
      sweeps: sweeps.n,
    };
  }

  lastSweep(): SweepRecord | null {
    const row = this.db
      .prepare('SELECT * FROM sweeps ORDER BY id DESC LIMIT 1')
      .get() as unknown as SweepRow | undefined;

    if (!row) return null;
    return {
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      agents: row.agents,
      probes: row.probes,
      answered: row.answered,
    };
  }
}

/**
 * Left as a relative path on purpose. `path.resolve` on an environment-derived
 * value makes the bundler trace the entire project, and node:sqlite resolves
 * relative paths against the working directory just as well.
 */
const DB_PATH = process.env.PROBE_DB_PATH ?? './data/probes.db';

let cached: ProbeStore | null = null;

/**
 * The process-wide store. Cached because opening SQLite per request would
 * churn file handles under Next's request-per-render model.
 */
export function getProbeStore(): ProbeStore {
  if (cached) return cached;

  cached = new SqliteProbeStore(DB_PATH);
  return cached;
}
