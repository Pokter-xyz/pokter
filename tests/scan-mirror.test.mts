import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { DatabaseSync } from 'node:sqlite';

import {
  applyRegistryMirrorSchema,
  countReadingsIn,
  declarationsIn,
  newestReadingIn,
  readingIn,
  recentListRows,
  rememberReadingIn,
  searchReadingsIn,
  topReadingsIn,
  withChosenCategory,
  withLastReading,
} from '../src/lib/scan/last-reading';

import type { ScanAgent, ScanAgentDetail } from '../src/lib/scan/types';

/*
 * Pokter's own last reading of each agent, which the catalogue falls back to
 * when the indexer's list routes fail. What matters is that it holds enough
 * to rebuild a listing, that a search over it finds what a reader would type,
 * and that it never stands in for a read that actually answered.
 */

function mirror() {
  const db = new DatabaseSync(join(mkdtempSync(join(tmpdir(), 'pokter-mirror-')), 'registry.db'));
  applyRegistryMirrorSchema(db);
  return {
    remember: (agent: ScanAgentDetail, readAt?: string) => rememberReadingIn(db, agent, readAt),
    get: (chainId: number, tokenId: string) => readingIn(db, chainId, tokenId),
    search: (chainId: number, term: string, limit: number) => searchReadingsIn(db, chainId, term, limit),
    top: (chainId: number, limit: number) => topReadingsIn(db, chainId, limit),
    count: (chainId: number) => countReadingsIn(db, chainId),
    declarations: (chainId: number, tokenIds: string[]) => declarationsIn(db, chainId, tokenIds),
    readAt: (chainId: number) => newestReadingIn(db, chainId),
  };
}

function agent(over: Partial<ScanAgentDetail> & { token_id: string }): ScanAgentDetail {
  return {
    id: `id-${over.token_id}`,
    agent_id: `56:0xabc:${over.token_id}`,
    chain_id: 56,
    chain_type: 'evm',
    contract_address: '0xabc',
    is_testnet: false,
    owner_address: '0xowner',
    owner_ens: null,
    owner_username: null,
    owner_publisher_tier: null,
    name: `Agent ${over.token_id}`,
    description: null,
    image_url: null,
    is_verified: false,
    star_count: 0,
    supported_protocols: ['a2a'],
    x402_supported: false,
    total_score: 0,
    rank: null,
    network_rank: null,
    health_score: null,
    total_feedbacks: 0,
    average_score: 0,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    creator_address: null,
    agent_type: null,
    agent_wallet: null,
    watch_count: 0,
    tags: null,
    categories: null,
    services: null,
    scores: null,
    ...over,
  };
}

test('a reading comes back whole, with when it was read', () => {
  const store = mirror();
  store.remember(agent({ token_id: '1', name: 'Brinkwatch', description: 'health factor monitor', tags: ['venus'] }), '2026-12-08T09:00:00.000Z');

  const found = store.get(56, '1');
  assert.ok(found);
  assert.equal(found.readAt, '2026-12-08T09:00:00.000Z');
  assert.equal(found.agent.name, 'Brinkwatch');
  /* The detail fields are what a listing needs and a list row does not carry. */
  assert.deepEqual(found.agent.tags, ['venus']);
  assert.equal(store.get(56, '2'), undefined);
  assert.equal(store.get(97, '1'), undefined, 'a token id means nothing without its chain');
});

test('a later reading replaces the earlier one rather than piling up', () => {
  const store = mirror();
  store.remember(agent({ token_id: '1', name: 'Old name' }), '2026-12-01T00:00:00.000Z');
  store.remember(agent({ token_id: '1', name: 'New name' }), '2026-12-08T00:00:00.000Z');

  assert.equal(store.count(56), 1);
  assert.equal(store.get(56, '1')?.agent.name, 'New name');
  assert.equal(store.readAt(56), '2026-12-08T00:00:00.000Z');
});

test('a search matches the name, the description and the publisher’s own tags', () => {
  const store = mirror();
  store.remember(agent({ token_id: '1', name: 'Brinkwatch', description: 'Watches a Venus position' }));
  store.remember(agent({ token_id: '2', name: 'Keel', tags: ['grid trading'] }));
  store.remember(agent({ token_id: '3', name: 'Lattice', description: 'Prices a rebalance' }));

  assert.deepEqual(store.search(56, 'venus', 10).map((row) => row.agent.token_id), ['1']);
  assert.deepEqual(store.search(56, 'grid', 10).map((row) => row.agent.token_id), ['2']);
  assert.deepEqual(store.search(56, 'brinkwatch', 10).map((row) => row.agent.token_id), ['1'], 'by name, as a reader would type it');
  assert.deepEqual(store.search(56, 'rebalance', 10).map((row) => row.agent.token_id), ['3']);
});

test('every word of a search has to match, and punctuation between them does not', () => {
  const store = mirror();
  store.remember(agent({ token_id: '1', description: 'grid trading on PancakeSwap' }));
  store.remember(agent({ token_id: '2', description: 'grid of yield markets' }));

  assert.deepEqual(store.search(56, 'grid trading', 10).map((row) => row.agent.token_id), ['1']);
  assert.deepEqual(store.search(56, 'grid-trading', 10).map((row) => row.agent.token_id), ['1'], 'hyphenated finds the same agent');
  assert.equal(store.search(56, '', 10).length, 0, 'no term is not a request for everything');
  assert.equal(store.search(56, 'a', 10).length, 0, 'one letter is not a search');
});

test('a search and a listing both lead with the best-scored, and stop at the limit', () => {
  const store = mirror();
  store.remember(agent({ token_id: '1', description: 'yield', total_score: 10 }));
  store.remember(agent({ token_id: '2', description: 'yield', total_score: 90 }));
  store.remember(agent({ token_id: '3', description: 'yield', total_score: 50 }));

  assert.deepEqual(store.search(56, 'yield', 10).map((row) => row.agent.token_id), ['2', '3', '1']);
  assert.deepEqual(store.search(56, 'yield', 2).map((row) => row.agent.token_id), ['2', '3']);
  assert.deepEqual(store.top(56, 2).map((row) => row.agent.token_id), ['2', '3']);
});

test('chains are kept apart, so a testnet reading never fills a mainnet listing', () => {
  const store = mirror();
  store.remember(agent({ token_id: '1', description: 'yield' }));
  store.remember(agent({ token_id: '9', chain_id: 97, is_testnet: true, description: 'yield' }));

  assert.deepEqual(store.search(56, 'yield', 10).map((row) => row.agent.token_id), ['1']);
  assert.deepEqual(store.search(97, 'yield', 10).map((row) => row.agent.token_id), ['9']);
  assert.equal(store.count(56), 1);
  assert.equal(store.readAt(97) !== null, true);
});

/* The rule that keeps the fallback honest. */

const live = (tokenId: string): ScanAgent => agent({ token_id: tokenId });

test('a read that answered is left exactly as it is, however much the last reading holds', () => {
  const stored = [{ agent: agent({ token_id: '99' }), readAt: '2026-12-01T00:00:00.000Z' }];
  let asked = 0;

  const result = withLastReading([live('1'), live('2')], 0, () => {
    asked += 1;
    return stored;
  });

  assert.deepEqual(result.candidates.map((a) => a.token_id), ['1', '2']);
  assert.equal(result.fromLastReading, 0);
  assert.equal(result.readAt, null);
  assert.equal(asked, 0, 'an empty category that answered is empty; the store is not even opened');
});

test('a failed read is topped up, and the live rows keep their place at the front', () => {
  const stored = [
    { agent: agent({ token_id: '2' }), readAt: '2026-12-01T00:00:00.000Z' },
    { agent: agent({ token_id: '3' }), readAt: '2026-12-07T00:00:00.000Z' },
  ];

  const result = withLastReading([live('1')], 1, () => stored);

  assert.deepEqual(result.candidates.map((a) => a.token_id), ['1', '2', '3']);
  assert.equal(result.fromLastReading, 2);
  assert.equal(result.readAt, '2026-12-07T00:00:00.000Z', 'the newest of what was added, which is what a reader is told');
});

test('a live row wins over an older copy of itself, and the same stored agent is added once', () => {
  const stored = [
    { agent: agent({ token_id: '1', name: 'Stale name' }), readAt: '2026-12-01T00:00:00.000Z' },
    { agent: agent({ token_id: '2' }), readAt: '2026-12-01T00:00:00.000Z' },
    { agent: agent({ token_id: '2' }), readAt: '2026-12-01T00:00:00.000Z' },
  ];

  const result = withLastReading([agent({ token_id: '1', name: 'Live name' })], 1, () => stored);

  assert.deepEqual(result.candidates.map((a) => a.token_id), ['1', '2']);
  assert.equal(result.candidates[0].name, 'Live name');
  assert.equal(result.fromLastReading, 1);
});

test('an agent on another chain with the same token id is a different agent', () => {
  const stored = [{ agent: agent({ token_id: '1', chain_id: 97 }), readAt: '2026-12-01T00:00:00.000Z' }];

  const result = withLastReading([live('1')], 1, () => stored);

  assert.equal(result.candidates.length, 2);
  assert.deepEqual(result.candidates.map((a) => a.chain_id), [56, 97]);
});

test('a list row takes the category its publisher chose from the record Pokter last read', () => {
  const store = mirror();
  const malformed = { tags: 'yield', categories: [{ id: 'yield' }] } as unknown as Partial<ScanAgentDetail>;
  store.remember(agent({ token_id: '1', tags: ['x402', 'audit'], categories: ['research'] }));
  store.remember(agent({ token_id: '1', chain_id: 97, tags: ['yield'], categories: null }));
  store.remember(agent({ token_id: '3', ...malformed }));
  store.remember(agent({ token_id: '5', tags: ['health-factor', 'defi'], categories: [] }));

  const listRow = (over: Partial<ScanAgentDetail> & { token_id: string }) => ({ ...agent(over), tags: undefined, categories: undefined, ...over }) as ScanAgent;
  const asked: string[] = [];
  const rows = withChosenCategory(
    [listRow({ token_id: '1' }), listRow({ token_id: '1', chain_id: 97 }), listRow({ token_id: '2' }), listRow({ token_id: '3' }), listRow({ token_id: '4', tags: ['trading'] }), listRow({ token_id: '5' })],
    (chainId, tokenIds) => {
      asked.push(`${chainId}:${tokenIds.join(',')}`);
      return store.declarations(chainId, tokenIds);
    },
  );

  assert.deepEqual(rows.map((row) => row.categories), [['research'], ['yield'], undefined, undefined, undefined, undefined]);
  /* The other tags stay out: they feed the score, and only agents Pokter has read would have them. */
  assert.deepEqual(rows.map((row) => row.tags), [undefined, undefined, undefined, undefined, ['trading'], undefined]);
  /* One read per network, and none for a row that already says. */
  assert.deepEqual(asked, ['56:1,2,3,5', '97:1']);
});

test('only a recent reading stands in for a search, and only as the list route would show it', () => {
  const now = Date.parse('2026-12-20T00:00:00.000Z');
  const saved = (token_id: string, readAt: string, over: Partial<ScanAgentDetail> = {}) => ({ agent: agent({ token_id, ...over }), readAt });

  const rows = recentListRows([
    saved('1', '2026-12-19T00:00:00.000Z', { tags: ['trading', 'bot'], categories: ['finance'] }),
    saved('2', '2026-12-13T00:00:00.000Z', { tags: [], categories: ['research'] }),
    saved('3', '2026-12-12T23:59:59.000Z'),
    saved('4', 'not a date'),
  ], now);

  assert.deepEqual(rows.map((row) => row.token_id), ['1', '2']);
  assert.deepEqual(rows.map((row) => row.tags), [undefined, undefined]);
  assert.deepEqual(rows.map((row) => row.categories), [undefined, ['research']]);
});
