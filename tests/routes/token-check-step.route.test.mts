import assert from 'node:assert/strict';
import test from 'node:test';

import { getAddress, parseUnits, type Address } from 'viem';

/*
 * One step of a direct token check (`tokenCheckStep`): the token is read
 * first, the price is in a dollar token the wallet can pay, funds are
 * checked before any call, the hire is prepared once a day, and every
 * call after is the chain's next step.
 */
process.env.NEXT_PUBLIC_HIRE_TOKENS = '56:0x55d398326f99059fF775485246999027B3197955,56:0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d';

const { tokenCheckStep } = await import('../../src/lib/check/token-check-server');
const { offeredTokens } = await import('../../src/lib/network/tokens');

const WALLET: Address = getAddress('0x3172955000000000000000000000000000000001');
const CAKE: Address = getAddress('0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82');
const NOW = Date.parse('2026-12-21T12:00:00.000Z');
const USDT = offeredTokens(56).find((t) => t.symbol === 'USDT')!;
const USDC = offeredTokens(56).find((t) => t.symbol === 'USDC')!;

type Row = { wallet: string; bidId: string; requestKey: string; searchFrom: string | null; createGivenAt: string | null; jobId: string | null; updatedAt: string };
function memoryStore() {
  const rows = new Map<string, Row>();
  const k = (w: string, b: string) => `${w.toLowerCase()}|${b}`;
  return {
    rows,
    boardHire: (w: string, b: string) => rows.get(k(w, b)) ?? null,
    startBoardHire: (w: string, b: string, requestKey: string, at: string) => {
      if (!rows.has(k(w, b))) rows.set(k(w, b), { wallet: w.toLowerCase(), bidId: b, requestKey, searchFrom: null, createGivenAt: null, jobId: null, updatedAt: at });
    },
    setBoardHireCreate: (w: string, b: string, searchFrom: string | null, at: string | null) => {
      const r = rows.get(k(w, b));
      if (r) rows.set(k(w, b), { ...r, searchFrom, createGivenAt: at });
    },
    setBoardHireJob: (w: string, b: string, jobId: string) => {
      const r = rows.get(k(w, b));
      if (r) rows.set(k(w, b), { ...r, jobId });
    },
  };
}

const plenty = async () => ({ token: parseUnits('10', 18), bnb: parseUnits('1', 18), gasPrice: 50_000_000n });
const call = (step: 'approve' | 'create', number: number) => ({
  ok: true as const,
  next: { state: 'call' as const, step, number, of: 5 as const, jobId: null, call: { to: USDT.address, value: '0' as const, data: '0x01' as const }, expect: 'Do it.', ...(step === 'create' ? { searchFrom: '57305' } : {}) },
  record: {} as never,
});

function deps(over: Record<string, unknown> = {}) {
  const prepared: Array<Record<string, unknown>> = [];
  const store = memoryStore();
  return {
    prepared,
    store,
    deps: {
      store,
      now: NOW,
      readToken: async () => ({ token: true as const, symbol: 'Cake', decimals: 18 }),
      stables: async () => [{ token: USDT, balance: parseUnits('1', 18) }],
      funds: plenty,
      prepare: async (body: Record<string, unknown>) => {
        prepared.push(body);
        return { ok: true as const, requestKey: `key-${prepared.length}` };
      },
      next: async () => call('approve', 1),
      ...over,
    },
  };
}

test('an address that is not a token, or a chain that cannot be read, sends nothing', async () => {
  const notToken = await tokenCheckStep(WALLET, CAKE, {}, deps({ readToken: async () => ({ token: false as const, reason: 'it has no code' }) }).deps);
  assert.equal(notToken.kind, 'refused');
  assert.match(notToken.kind === 'refused' ? notToken.reason : '', /is not a token Touchstone can check: it has no code\. Nothing was sent\.$/);
  const down = await tokenCheckStep(WALLET, CAKE, {}, deps({ readToken: async () => { throw new Error('rpc'); } }).deps);
  assert.ok(down.kind === 'refused' && /could not be read just now/.test(down.reason));
});

test('the hire is prepared once, for Touchstone, with the token in its brief, and gives the first call', async () => {
  const d = deps();
  const first = await tokenCheckStep(WALLET, CAKE, {}, d.deps);
  assert.ok(first.kind === 'call');
  assert.equal(first.next.step, 'approve');
  assert.equal(first.label, `Cake (${CAKE})`);
  assert.equal(first.choice.price, '0.05 USDT');
  assert.equal(d.prepared.length, 1);
  const body = d.prepared[0];
  assert.equal(body.chainId, 56);
  assert.equal(body.tokenId, '374115');
  assert.equal(body.maxBudget, 0.05);
  assert.equal(getAddress(String(body.paymentToken)), USDT.address);
  assert.ok(String(body.task).includes(CAKE));

  const again = await tokenCheckStep(WALLET, CAKE, {}, { ...d.deps, now: NOW + 60_000 });
  assert.equal(again.kind, 'call');
  assert.equal(d.prepared.length, 1, 'the same day, the same hire');

  const tomorrow = await tokenCheckStep(WALLET, CAKE, {}, { ...d.deps, now: NOW + 86_400_000 });
  assert.equal(tomorrow.kind, 'call');
  assert.equal(d.prepared.length, 2, 'the next day, a fresh check at a fresh price');
});

test('a wallet that holds USDC and no USDT is priced in USDC', async () => {
  const d = deps({ stables: async () => [{ token: USDT, balance: 0n }, { token: USDC, balance: parseUnits('0.1', 18) }] });
  const step = await tokenCheckStep(WALLET, CAKE, {}, d.deps);
  assert.ok(step.kind === 'call');
  assert.equal(step.choice.price, '0.05 USDC');
  assert.equal(getAddress(String(d.prepared[0].paymentToken)), USDC.address);
});

test('a wallet that cannot pay is told before anything is prepared or sent', async () => {
  const d = deps({ funds: async () => ({ token: 0n, bnb: parseUnits('1', 18), gasPrice: 50_000_000n }) });
  const step = await tokenCheckStep(WALLET, CAKE, {}, d.deps);
  assert.equal(step.kind, 'short');
  assert.equal(d.prepared.length, 0);
});

test('a create call just handed out is waited for, not handed out twice; a funded check stays funded', async () => {
  const d = deps({ next: async () => call('create', 2) });
  assert.equal((await tokenCheckStep(WALLET, CAKE, {}, d.deps)).kind, 'call');
  const soon = await tokenCheckStep(WALLET, CAKE, {}, { ...d.deps, now: NOW + 30_000 });
  assert.equal(soon.kind, 'waiting');

  const fund = deps({ next: async () => ({ ok: true as const, next: { state: 'funded' as const, jobId: '57310' }, record: {} as never }) });
  const funded = await tokenCheckStep(WALLET, CAKE, {}, fund.deps);
  assert.ok(funded.kind === 'funded' && funded.jobId === '57310');
  const later = await tokenCheckStep(WALLET, CAKE, {}, { ...fund.deps, next: async () => assert.fail('a funded check reads nothing more') });
  assert.ok(later.kind === 'funded' && later.jobId === '57310');
});
