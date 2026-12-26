import type { DatabaseSync } from 'node:sqlite';

import { chosenCategory } from '@/lib/agents/categories';

import type { ScanAgent, ScanAgentDetail } from './types';

/**
 * Pokter's own last reading of each agent it has looked up.
 *
 * The catalogue is built from one indexer's list routes, which Pokter does
 * not own. The set of agents is Pokter's own — their chain and token ids are
 * in the probe store, and the sweep's roster comes from there rather than
 * from a list query — but every descriptive field is read live, so a list
 * route returning 500 empties a page whose contents were last read minutes
 * ago.
 *
 * So every successful single-agent read is kept, and the catalogue falls
 * back to it when the live reads fail. The agents a visitor then sees are
 * the ones Pokter has actually met, which is a narrower and more defensible
 * set than the registry's own listing anyway.
 *
 * Each row carries the time it was read, and callers must pass that on
 * rather than present it as current: a stale row shown as live is the one
 * way this could make Pokter less honest than having no catalogue at all.
 * The exception is a search the registry is too slow to answer, which only
 * recent rows stand in for (`recentListRows`).
 *
 * The SQL lives here, apart from the store that owns the database, so this
 * behaviour can be driven against a database of the caller's own.
 */
export const REGISTRY_MIRROR_SCHEMA = `
  CREATE TABLE IF NOT EXISTS registry_rows (
    chain_id INTEGER NOT NULL,
    token_id TEXT    NOT NULL,
    score    REAL    NOT NULL,
    haystack TEXT    NOT NULL,
    row      TEXT    NOT NULL,
    read_at  TEXT    NOT NULL,
    PRIMARY KEY (chain_id, token_id)
  );
  CREATE INDEX IF NOT EXISTS registry_rows_rank ON registry_rows (chain_id, score DESC);
`;

export function applyRegistryMirrorSchema(db: DatabaseSync): void {
  db.exec(REGISTRY_MIRROR_SCHEMA);
}

/** An agent as Pokter last read it, with when that was. */
export interface LastReading {
  agent: ScanAgentDetail;
  readAt: string;
}

/**
 * What a term search matches on.
 *
 * The live keyword search is the indexer's, across name and description.
 * Tags and categories join them here because these are detail rows, which
 * carry both, and a publisher's own tags are the strongest statement the
 * registry holds about what an agent does.
 */
function haystackOf(agent: ScanAgentDetail): string {
  return [agent.name, agent.description ?? '', ...(agent.tags ?? []), ...(agent.categories ?? [])]
    .join(' ')
    .toLowerCase();
}

/** The words a search must all match. Punctuation is dropped, so "grid-trading" finds "grid trading". */
function words(term: string): string[] {
  return [...new Set(term.toLowerCase().split(/[^a-z0-9]+/i).filter((word) => word.length >= 2))].slice(0, 6);
}

interface Row {
  row: string;
  read_at: string;
}

function readingOf(row: Row): LastReading {
  return { agent: JSON.parse(row.row) as ScanAgentDetail, readAt: row.read_at };
}

/** Keep this reading, replacing any older one of the same agent. */
export function rememberReadingIn(db: DatabaseSync, agent: ScanAgentDetail, readAt = new Date().toISOString()): void {
  db.prepare(
    `INSERT INTO registry_rows (chain_id, token_id, score, haystack, row, read_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(chain_id, token_id) DO UPDATE SET score = excluded.score, haystack = excluded.haystack, row = excluded.row, read_at = excluded.read_at`,
  ).run(agent.chain_id, agent.token_id, agent.total_score ?? 0, haystackOf(agent), JSON.stringify(agent), readAt);
}

export function readingIn(db: DatabaseSync, chainId: number, tokenId: string): LastReading | undefined {
  const row = db
    .prepare('SELECT row, read_at FROM registry_rows WHERE chain_id = ? AND token_id = ?')
    .get(chainId, tokenId) as unknown as Row | undefined;
  return row ? readingOf(row) : undefined;
}

/**
 * Every agent whose text uses all of the term's words, best-scored first.
 *
 * An empty or one-letter term matches nothing rather than everything: this
 * stands in for a search, and a search with no term is not a request for the
 * whole catalogue.
 */
export function searchReadingsIn(db: DatabaseSync, chainId: number, term: string, limit: number): LastReading[] {
  const parts = words(term);
  if (parts.length === 0) return [];
  const clauses = parts.map(() => 'haystack LIKE ?').join(' AND ');
  const rows = db
    .prepare(`SELECT row, read_at FROM registry_rows WHERE chain_id = ? AND ${clauses} ORDER BY score DESC LIMIT ?`)
    .all(chainId, ...parts.map((part) => `%${part}%`), limit) as unknown as Row[];
  return rows.map(readingOf);
}

/** The best-scored agents on a chain, for a listing with no term to go on. */
export function topReadingsIn(db: DatabaseSync, chainId: number, limit: number): LastReading[] {
  const rows = db
    .prepare('SELECT row, read_at FROM registry_rows WHERE chain_id = ? ORDER BY score DESC LIMIT ?')
    .all(chainId, limit) as unknown as Row[];
  return rows.map(readingOf);
}

export function countReadingsIn(db: DatabaseSync, chainId: number): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM registry_rows WHERE chain_id = ?').get(chainId) as unknown as { n: number };
  return row.n;
}

/** What a publisher declared about an agent, from its full record. */
export type Declaration = Pick<ScanAgent, 'tags' | 'categories'>;

/** The declarations of these agents, by token id, for those Pokter has read. */
export function declarationsIn(db: DatabaseSync, chainId: number, tokenIds: string[]): Map<string, Declaration> {
  if (tokenIds.length === 0) return new Map();
  const rows = db
    .prepare(
      `SELECT token_id, row -> '$.tags' AS tags, row -> '$.categories' AS categories
       FROM registry_rows WHERE chain_id = ? AND token_id IN (SELECT value FROM json_each(?))`,
    )
    .all(chainId, JSON.stringify(tokenIds)) as unknown as Array<{ token_id: string; tags: string | null; categories: string | null }>;
  const list = (value: string | null): string[] => {
    const parsed: unknown = value === null ? [] : JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  };
  return new Map(rows.map((row) => [row.token_id, { tags: list(row.tags), categories: list(row.categories) }]));
}

/**
 * List rows with the category each publisher chose, which the indexer leaves out.
 *
 * Without it a listing sorted agents by their prose alone while the agent's
 * own page read the full record, so the builder's choice counted on only one
 * of them. Only the choice is added, never the rest of the tags: those feed
 * the score a listing ranks by, and the agents Pokter has read, its own
 * among them, would rank above the ones it has not.
 */
export function withChosenCategory(
  agents: ScanAgent[],
  read: (chainId: number, tokenIds: string[]) => Map<string, Declaration>,
): ScanAgent[] {
  const missing = agents.filter((agent) => !agent.tags && !agent.categories);
  const chains = new Map([...new Set(missing.map((agent) => agent.chain_id))].map((chainId) =>
    [chainId, read(chainId, missing.filter((agent) => agent.chain_id === chainId).map((agent) => agent.token_id))] as const));
  return agents.map((agent) => {
    const declaration = agent.tags || agent.categories ? undefined : chains.get(agent.chain_id)?.get(agent.token_id);
    const choice = declaration ? chosenCategory({ ...agent, ...declaration }) : null;
    return choice ? { ...agent, categories: [choice] } : agent;
  });
}

/** How old a saved reading may be and still stand in for a live search. */
const RECENT_MS = 7 * 24 * 60 * 60_000;

/**
 * Recent readings as the indexer's list route would return them.
 *
 * Tags go for the same reason as above: a saved row must not outrank a live one for
 * carrying more of its record. The category its publisher chose stays.
 */
export function recentListRows(readings: LastReading[], now = Date.now()): ScanAgent[] {
  return readings
    .filter((reading) => now - Date.parse(reading.readAt) <= RECENT_MS)
    .map(({ agent }) => {
      const choice = chosenCategory(agent);
      return { ...agent, tags: undefined, categories: choice ? [choice] : undefined };
    });
}

/** When the freshest row on this chain was read, for telling a reader how old a fallback is. */
export function newestReadingIn(db: DatabaseSync, chainId: number): string | null {
  const row = db
    .prepare('SELECT MAX(read_at) AS at FROM registry_rows WHERE chain_id = ?')
    .get(chainId) as unknown as { at: string | null } | undefined;
  return row?.at ?? null;
}

/**
 * Live candidates, topped up from the last reading when live reads failed.
 *
 * Only when they failed. A read that answered with nothing answered: a
 * category that has emptied out should look empty, and padding it from a
 * store would hide exactly the kind of change the catalogue exists to show.
 * The store is not even opened in that case.
 *
 * Live rows win on collision and keep their own order, so a read that
 * worked is never reordered or overwritten by an older copy of itself.
 */
export function withLastReading(
  live: ScanAgent[],
  failed: number,
  lastReading: () => LastReading[],
): { candidates: ScanAgent[]; fromLastReading: number; readAt: string | null } {
  if (failed === 0) return { candidates: live, fromLastReading: 0, readAt: null };

  const seen = new Set(live.map((agent) => `${agent.chain_id}:${agent.token_id}`));
  const added: LastReading[] = [];
  for (const row of lastReading()) {
    const key = `${row.agent.chain_id}:${row.agent.token_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    added.push(row);
  }

  return {
    candidates: [...live, ...added.map((row) => row.agent)],
    fromLastReading: added.length,
    readAt: added.reduce<string | null>((newest, row) => (newest === null || row.readAt > newest ? row.readAt : newest), null),
  };
}
