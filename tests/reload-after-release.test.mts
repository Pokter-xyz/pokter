import assert from 'node:assert/strict';
import test from 'node:test';

import { fundingLockName, fundingUnderway } from '../src/lib/hire/funding-lock';
import { isMissingPageFile } from '../src/lib/ui/page-file';
import { reloadOnce, type ReloadPage } from '../src/lib/ui/reload-once';
import { connectErrorMessage, walletActionError } from '../src/lib/wallet/errors';

/* A page from an older release asks for a file the newer one removed: when it reloads itself, and when it must not. */

const TURBOPACK = 'Failed to load chunk /_next/static/chunks/438cq91a9y1a_.js from module 321636';
const WEBPACK = 'Loading chunk 4821 failed.\n(error: https://pokter.xyz/_next/static/chunks/4821.0a1b2c3d.js)';

function page(over: Partial<ReloadPage> = {}, stored: Record<string, string> = {}) {
  const seen = { reloads: 0, waits: 0, clock: 1_800_000_000_000 };
  const own: ReloadPage = {
    storage: () => ({ getItem: (key) => stored[key] ?? null, setItem: (key, value) => void (stored[key] = value) }),
    now: () => seen.clock,
    serverAnswers: async () => true,
    paying: async () => false,
    wait: async (ms) => {
      seen.waits += 1;
      seen.clock += ms;
    },
    left: () => false,
    reload: () => void (seen.reloads += 1),
    ...over,
  };
  return { own, seen };
}

test('a file of the page that did not load is told apart from other faults', () => {
  for (const message of [TURBOPACK, WEBPACK, 'Loading CSS chunk 77 failed.\n(/_next/static/css/x.css)']) assert.ok(isMissingPageFile(new Error(message)), message);
  assert.ok(isMissingPageFile(Object.assign(new Error('x'), { name: 'ChunkLoadError' })));
  assert.ok(isMissingPageFile(new Error('An unknown RPC error occurred.', { cause: new Error(TURBOPACK) })));
  for (const other of [new Error('Y.slice is not a function'), new Error('The wallet is loading chunks of data'), null, undefined, 'text', 7]) assert.equal(isMissingPageFile(other), false);
});

test('the page reloads once, and not again when the reload did not help', async () => {
  const { own, seen } = page();
  assert.equal(await reloadOnce(own), 'reloading');
  assert.equal(await reloadOnce(own), 'reloaded-already');
  assert.equal(seen.reloads, 1);

  seen.clock += 5 * 60_000;
  assert.equal(await reloadOnce(own), 'reloading', 'a later release is a new reason');
  assert.equal(seen.reloads, 2);
});

test('a browser that cannot remember a reload is never reloaded', async () => {
  const refuses = () => {
    throw new Error('SecurityError');
  };
  const blocked = page({ storage: refuses });
  assert.equal(await reloadOnce(blocked.own), 'reloaded-already');
  const full = page({ storage: () => ({ getItem: () => null, setItem: refuses }) });
  assert.equal(await reloadOnce(full.own), 'reloaded-already');
  assert.equal(blocked.seen.reloads + full.seen.reloads, 0);
});

test('it waits for the server to answer, and gives up without leaving the page', async () => {
  let asked = 0;
  const starting = page({ serverAnswers: async () => (asked += 1) > 3 });
  assert.equal(await reloadOnce(starting.own), 'reloading');
  assert.equal(starting.seen.waits, 3);

  const offline = page({ serverAnswers: async () => false });
  assert.equal(await reloadOnce(offline.own), 'unreachable');
  assert.equal(offline.seen.reloads, 0);
  assert.equal(offline.seen.waits, 9);
});

test('a payment under way is never reloaded over, nor a page the visitor has left', async () => {
  const paying = page({ paying: async () => true });
  assert.equal(await reloadOnce(paying.own), 'paying');
  let left = false;
  const gone = page({ left: () => left, paying: async () => ((left = true), false) });
  assert.equal(await reloadOnce(gone.own), 'left');
  assert.equal(paying.seen.reloads + gone.seen.reloads, 0);
});

test('a payment is known by the lock its tab holds', async () => {
  const locks = (...names: string[]) => ({ query: async () => ({ held: names.map((name) => ({ name })), pending: [] }) }) as unknown as LockManager;
  const wallet = '0xAbC0000000000000000000000000000000000001';
  assert.equal(await fundingUnderway(locks(fundingLockName(wallet, 56))), true);
  assert.equal(await fundingUnderway(locks('pokter:something-else')), false);
  assert.equal(await fundingUnderway(locks()), false);
  assert.equal(await fundingUnderway({ query: async () => { throw new Error('no'); } }), true, 'unknown counts as paying');
});

test('a button that needed the missing file says to reload, and shows no file name', () => {
  const action = walletActionError(new Error(TURBOPACK), 'Commissioning');
  assert.match(action, /^Commissioning stopped: part of this page did not load.*Reload the page, then try again\.$/);
  const connect = connectErrorMessage(TURBOPACK);
  assert.match(connect, /^Your wallet was not asked: .*Reload the page/);
  for (const words of [action, connect]) assert.doesNotMatch(words, /chunk|_next|module/);
});
