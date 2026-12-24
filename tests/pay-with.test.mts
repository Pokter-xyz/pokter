import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ContractFunctionExecutionError, ContractFunctionRevertedError, decodeFunctionData, erc20Abi, HttpRequestError, parseAbi, parseUnits,
  type Address, type Hex,
} from 'viem';

import { chosenPayOption, costLabel, defaultPayOption, heldLabel, planPayWith, stableSources, type PayOption } from '../src/lib/hire/pay-with';
import { defaultHireToken, enabledHireTokens, hireTokenAt } from '../src/lib/network/tokens';
import { PANCAKE_V3_SWAP_ROUTER, wrappedNative } from '../src/lib/pancakeswap/swap';
import { acquirePaymentToken } from '../src/lib/wallet/acquire-token';
import { walletActionError } from '../src/lib/wallet/errors';
import { networkFeeMinimum, PASSKEY_MINIMUM, UNPRICED_MINIMUM } from '../src/lib/wallet/network-fee';

/*
 * Paying with what the wallet holds, against a small chain in memory: token
 * balances and allowances, pools with a price per fee tier, and a router
 * that moves the money the way the real one does. The same calls are run
 * against the deployed router and pools in tests/fork/pay-with.fork.mts.
 */

const U: Address = '0xcE24439F2D9C6a2289F741120FE202248B666666';
const USDT: Address = '0x55d398326f99059fF775485246999027B3197955';
const USDC: Address = '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d';
const USD1: Address = '0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d';
const WBNB = wrappedNative(56);
const ME: Address = '0x3fb8779f4f42e1800F27AAec9564530BCaa852Bf';
const ON = enabledHireTokens(`56:${USDT},56:${USDC},56:${USD1}`);
const dollarU = defaultHireToken(56)!;
const usdt = hireTokenAt(56, USDT, ON)!;
const e = (n: string) => parseUnits(n, 18);
/** BNB Chain's gas price on 24 December 2026, and what a wallet must keep for a hire at it. */
const GAS_PRICE = 50_000_000n;
const FEE = networkFeeMinimum(GAS_PRICE)!;

const ROUTER_ABI = parseAbi([
  'function exactOutputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 deadline, uint256 amountOut, uint256 amountInMaximum, uint160 sqrtPriceLimitX96)) payable returns (uint256)',
  'function refundETH() payable',
  'function multicall(bytes[] data) payable returns (bytes[])',
]);

/** A pool's price, in parts per million of the token spent for one bought: 1_000_800 is 1.0008. */
type Pools = Record<string, number>;
const pool = (tokenIn: Address, tokenOut: Address, fee: number) => `${tokenIn}>${tokenOut}@${fee}`;
const POOLS: Pools = {
  [pool(USDT, U, 100)]: 1_000_800,
  [pool(USDC, U, 100)]: 999_900,
  [pool(WBNB, U, 500)]: 2_200,
  [pool(U, USDT, 100)]: 999_400,
  [pool(WBNB, USDT, 100)]: 2_200,
};

function chain(start: { native?: bigint; tokens?: Record<string, bigint>; pools?: Pools; down?: boolean }) {
  const state = {
    native: start.native ?? 0n,
    tokens: { ...start.tokens } as Record<string, bigint>,
    pools: { ...(start.pools ?? POOLS) },
    down: start.down ?? false,
    allowance: {} as Record<string, bigint>,
    nonce: 7,
    sent: [] as Array<{ to: Address; call: string; value: bigint }>,
    gas: [] as Array<bigint | undefined>,
    receipts: new Map<Hex, 'success' | 'reverted'>(),
  };
  const amountIn = (tokenIn: Address, tokenOut: Address, fee: number, amount: bigint) => {
    const price = state.pools[pool(tokenIn, tokenOut, fee)];
    return price === undefined ? null : (amount * BigInt(price)) / 1_000_000n;
  };
  const read = {
    chain: { id: 56 },
    getBalance: async () => state.native,
    getGasPrice: async () => GAS_PRICE,
    readContract: async ({ address, functionName }: { address: Address; functionName: string }) => (functionName === 'allowance' ? (state.allowance[address] ?? 0n) : (state.tokens[address] ?? 0n)),
    simulateContract: async ({ abi, functionName, args }: { abi: never; functionName: string; args: [{ tokenIn: Address; tokenOut: Address; amount: bigint; fee: number }] }) => {
      if (state.down) throw new HttpRequestError({ url: 'https://node.example', status: 429 });
      const [q] = args;
      const cost = amountIn(q.tokenIn, q.tokenOut, q.fee, q.amount);
      if (cost === null) throw new ContractFunctionExecutionError(new ContractFunctionRevertedError({ abi, functionName, message: 'execution reverted' }), { abi, functionName, args });
      return { result: [cost, 0n, 0, 0n] };
    },
    estimateGas: async () => 100_000n,
    getTransactionCount: async () => state.nonce,
    getTransaction: async () => ({ gas: 1_000_000n }),
    waitForTransactionReceipt: async ({ hash }: { hash: Hex }) => ({ status: state.receipts.get(hash), transactionHash: hash, gasUsed: 50_000n }),
  };
  /** The wallet approving: the transaction runs against the state above. */
  const send = async ({ to, data, value, gas }: { to: Address; data: Hex; value: bigint; gas?: bigint }): Promise<Hex> => {
    state.nonce += 1;
    state.gas.push(gas);
    const hash = `0x${state.nonce.toString(16).padStart(64, '0')}` as Hex;
    let status: 'success' | 'reverted' = 'success';
    if (to !== PANCAKE_V3_SWAP_ROUTER) {
      const { functionName, args } = decodeFunctionData({ abi: erc20Abi, data });
      assert.equal(functionName, 'approve');
      assert.equal(args[0], PANCAKE_V3_SWAP_ROUTER, 'only the router is ever allowed to take anything');
      state.allowance[to] = args[1] as bigint;
      state.sent.push({ to, call: `approve ${args[1]}`, value });
    } else {
      const outer = decodeFunctionData({ abi: ROUTER_ABI, data });
      const inner = outer.functionName === 'multicall' ? decodeFunctionData({ abi: ROUTER_ABI, data: outer.args[0][0] }) : outer;
      assert.equal(inner.functionName, 'exactOutputSingle');
      const q = (inner.args as unknown as [{ tokenIn: Address; tokenOut: Address; fee: number; recipient: Address; amountOut: bigint; amountInMaximum: bigint }])[0];
      const cost = amountIn(q.tokenIn, q.tokenOut, q.fee, q.amountOut)!;
      const paysNative = q.tokenIn === WBNB;
      state.sent.push({ to, call: `swap ${q.tokenIn}`, value });
      if (cost > q.amountInMaximum || (!paysNative && (state.allowance[q.tokenIn] ?? 0n) < cost)) status = 'reverted';
      else {
        if (paysNative) state.native -= cost;
        else {
          state.tokens[q.tokenIn] -= cost;
          state.allowance[q.tokenIn] -= cost;
        }
        state.tokens[q.tokenOut] = (state.tokens[q.tokenOut] ?? 0n) + q.amountOut;
      }
    }
    state.receipts.set(hash, status);
    return hash;
  };
  return { state, read: read as never, send };
}

const plan = (c: ReturnType<typeof chain>, over: Partial<Parameters<typeof planPayWith>[0]> = {}) =>
  planPayWith({ read: c.read, account: ME, payToken: dollarU, requiredRaw: e('0.1'), nativeSymbol: 'BNB', tokens: ON, ...over });

const buy = (c: ReturnType<typeof chain>, agreed: { source: 'native' | Address; maxIn: bigint }, over: Partial<Parameters<typeof acquirePaymentToken>[0]> = {}) => {
  let prompts = 0;
  return {
    prompts: () => prompts,
    done: acquirePaymentToken({
      read: c.read, send: c.send, account: ME, payToken: dollarU, requiredRaw: e('0.1'), agreed, tokens: ON, pollMs: 1,
      beforePrompt: () => { prompts += 1; }, stillThere: async () => {}, ...over,
    }),
  };
};

/* ---------- what is offered ---------- */

test('a wallet that holds the price is offered nothing', async () => {
  assert.equal(await plan(chain({ tokens: { [U]: e('0.1') } })), null);
});

test('a short wallet is offered what it holds, for only the missing part, with the most each costs', async () => {
  const found = await plan(chain({ native: e('0.01'), tokens: { [U]: e('0.04'), [USDT]: e('5') } }));
  assert.equal(found!.shortfallRaw, e('0.06'));
  assert.deepEqual(found!.options.map((o) => [o.name, o.symbol, o.affordable]), [['Binance-Peg USDT', 'USDT', true], ['BNB', 'BNB', true]]);
  /* 0.06 at 1.0008, plus 0.3%; and at 0.0022, plus 1%. */
  assert.deepEqual(found!.options.map((o) => o.maxIn), [60_228_144_000_000_000n, 133_320_000_000_000n]);
});

test('an agent paid in USDT can be hired with $U or BNB', async () => {
  const found = await plan(chain({ native: e('0.01'), tokens: { [U]: e('5') } }), { payToken: usdt });
  assert.deepEqual(found!.options.map((o) => o.name), ['$U', 'BNB']);
});

test('a token the wallet holds none of, or with no pool, is not offered', async () => {
  const found = await plan(chain({ tokens: { [USD1]: e('5'), [USDC]: 0n } }));
  assert.deepEqual(found!.options, [], 'USD1 has no pool with $U, and there is no USDC');
});

test('a balance too small to cover it is listed as not affordable, and BNB keeps enough back for the fees', async () => {
  const cost = 222_200_000_000_000n;
  const found = await plan(chain({ native: cost + FEE - 1n, tokens: { [USDT]: e('0.05') } }));
  assert.deepEqual(found!.options.map((o) => o.affordable), [false, false]);
  const enough = await plan(chain({ native: cost + FEE }));
  assert.deepEqual(enough!.options.map((o) => [o.maxIn, o.affordable]), [[cost, true]]);
});

test('a stablecoin route that costs over 1% extra is refused, even when it is the only one', async () => {
  const at = async (price: number) => (await plan(chain({ tokens: { [USDT]: e('5') }, pools: { [pool(USDT, U, 100)]: price } })))!.options.length;
  assert.equal(await at(1_010_000), 1);
  assert.equal(await at(1_010_001), 0);
  assert.equal(await at(285_000_000), 0, 'a drained pool still quotes');
});

test('the cheapest fee tier is the one used', async () => {
  const found = await plan(chain({ tokens: { [USDT]: e('5') }, pools: { [pool(USDT, U, 100)]: 1_004_000, [pool(USDT, U, 500)]: 1_001_000 } }));
  assert.equal(found!.options[0].maxIn, (e('0.1') * 1_001n * 1_003n) / 1_000_000n);
});

test('a node that will not answer is not reported as "nothing can pay"', async () => {
  await assert.rejects(plan(chain({ tokens: { [USDT]: e('5') }, down: true })), /SWAP_QUOTE_UNAVAILABLE/);
});

test('a passkey wallet is offered only BNB, and keeps back what its relay charges, whatever the network’s price', async () => {
  const found = await plan(chain({ native: e('0.01'), tokens: { [USDT]: e('5') } }), { passkey: true });
  assert.deepEqual(found!.options.map((o) => o.source), ['native']);
  const cost = 222_200_000_000_000n;
  const affordable = async (native: bigint) => (await plan(chain({ native }), { passkey: true }))!.options[0].affordable;
  assert.deepEqual([await affordable(cost + PASSKEY_MINIMUM - 1n), await affordable(cost + PASSKEY_MINIMUM)], [false, true]);
});

test('BNB is offered to a wallet with little of it, and with no gas price to go by, only to one with plenty', async () => {
  const native = e('0.0019');
  assert.equal((await plan(chain({ native })))!.options[0].affordable, true, 'a hire costs a fraction of this');
  const unpriced = (held: bigint) => {
    const c = chain({ native: held });
    return { ...c, read: { ...(c.read as object), getGasPrice: async () => { throw new HttpRequestError({ url: 'https://node.example', status: 429 }); } } as never };
  };
  assert.equal((await plan(unpriced(native)))!.options[0].affordable, false);
  assert.equal((await plan(unpriced(222_200_000_000_000n + UNPRICED_MINIMUM)))!.options[0].affordable, true);
});

test('only dollar stablecoins that are switched on are swapped, and none on testnet, where tokens have no price', () => {
  assert.deepEqual(stableSources(dollarU, ON).map((t) => t.symbol), ['USDT', 'USDC', 'USD1']);
  assert.deepEqual(stableSources(dollarU, enabledHireTokens(`56:${USDT}`)).map((t) => t.symbol), ['USDT']);
  assert.deepEqual(stableSources(dollarU, enabledHireTokens('')), []);
  assert.deepEqual(stableSources(defaultHireToken(97)!, enabledHireTokens('97:0x337610d27c682E347C9cD60BD4b3b107C9d34dDd')), []);
});

/* ---------- which is selected, and how it reads ---------- */

const option = (over: Partial<PayOption>): PayOption => ({ source: USDT, name: 'Binance-Peg USDT', symbol: 'USDT', decimals: 18, heldRaw: e('5'), maxIn: e('0.1003'), affordable: true, ...over });
const bnb = option({ source: 'native', name: 'BNB', symbol: 'BNB', maxIn: e('0.0002') });

test('the cheapest stablecoin that covers it is selected first, and BNB only when no stablecoin does', () => {
  const usdc = option({ source: USDC, maxIn: e('0.1001') });
  assert.equal(defaultPayOption([bnb, option({}), usdc])?.source, USDC);
  assert.equal(defaultPayOption([bnb, option({}), { ...usdc, affordable: false }])?.source, USDT);
  assert.equal(defaultPayOption([bnb, option({ affordable: false })])?.source, 'native');
  assert.equal(defaultPayOption([option({ affordable: false })]), null);
  /* A six-decimal token is compared in dollars, not in raw units. */
  assert.equal(defaultPayOption([option({ source: USDC, decimals: 6, maxIn: 100_900n }), option({})])?.source, USDT);
});

test('the buyer’s choice stands while it covers the price, and falls back when it stops', () => {
  assert.equal(chosenPayOption([option({}), bnb], 'native')?.source, 'native');
  assert.equal(chosenPayOption([option({}), { ...bnb, affordable: false }], 'native')?.source, USDT);
  assert.equal(chosenPayOption([option({})], USDC)?.source, USDT);
});

test('a cost is rounded up and a balance down', () => {
  assert.equal(costLabel(100_300_100_000_000_000n, option({})), '0.1004');
  assert.equal(costLabel(e('0.1003'), option({})), '0.1003');
  assert.equal(costLabel(222_200_000_000_001n, bnb), '0.000223');
  assert.equal(costLabel(e('12'), option({})), '12');
  assert.equal(heldLabel(option({ heldRaw: 5_999_999_999_999_999_999n })), '5.99');
  assert.equal(heldLabel(option({ heldRaw: e('100') })), '100');
  assert.equal(heldLabel({ ...bnb, heldRaw: 12_399_000_000_000_000n }), '0.0123');
});

/* ---------- the swap ---------- */

test('paying with a stablecoin approves the agreed amount to the router, swaps, and leaves exactly the price', async () => {
  const c = chain({ native: e('0.01'), tokens: { [U]: e('0.04'), [USDT]: e('5') } });
  const maxIn = (await plan(c))!.options[0].maxIn;
  const run = buy(c, { source: USDT, maxIn });
  assert.equal(await run.done, e('0.06'));
  assert.equal(run.prompts(), 2);
  assert.deepEqual(c.state.sent, [{ to: USDT, call: `approve ${maxIn}`, value: 0n }, { to: PANCAKE_V3_SWAP_ROUTER, call: `swap ${USDT}`, value: 0n }]);
  assert.equal(c.state.tokens[U], e('0.1'));
  assert.equal(c.state.tokens[USDT], e('5') - 60_048_000_000_000_000n, 'charged the price, not the ceiling');
  assert.equal(c.state.native, e('0.01'));
  assert.deepEqual(c.state.gas, [130_000n, 130_000n], 'both carry Pokter’s limit: the estimate and 30%');
});

test('an approval that already covers it is not asked for again', async () => {
  const c = chain({ tokens: { [USDT]: e('5') } });
  c.state.allowance[USDT] = e('1');
  const run = buy(c, { source: USDT, maxIn: e('0.1004') });
  await run.done;
  assert.equal(run.prompts(), 1);
});

test('paying with BNB is one prompt and needs no approval', async () => {
  const c = chain({ native: e('0.01') });
  const run = buy(c, { source: 'native', maxIn: 222_200_000_000_000n });
  await run.done;
  assert.equal(run.prompts(), 1);
  assert.deepEqual(c.state.sent, [{ to: PANCAKE_V3_SWAP_ROUTER, call: `swap ${WBNB}`, value: 222_200_000_000_000n }]);
  assert.equal(c.state.tokens[U], e('0.1'));
});

test('nothing is asked of the wallet when the price has gone past what the buyer was shown', async () => {
  const c = chain({ tokens: { [USDT]: e('5') } });
  const maxIn = (await plan(c))!.options[0].maxIn;
  c.state.pools[pool(USDT, U, 100)] = 1_005_000;
  const run = buy(c, { source: USDT, maxIn });
  await assert.rejects(run.done, /SWAP_PRICE_MOVED/);
  assert.equal(run.prompts(), 0);
  assert.deepEqual(c.state.sent, []);
});

test('a price that moves a little is still held to what the buyer was shown', async () => {
  const c = chain({ tokens: { [USDT]: e('5') } });
  const maxIn = (await plan(c))!.options[0].maxIn;
  c.state.pools[pool(USDT, U, 100)] = 1_002_000;
  await buy(c, { source: USDT, maxIn }).done;
  assert.equal(c.state.sent[0].call, `approve ${maxIn}`, 'not the new price plus a new margin');
});

test('a price that moves while the approval waits in the wallet stops the swap', async () => {
  const c = chain({ tokens: { [USDT]: e('5') } });
  const maxIn = (await plan(c))!.options[0].maxIn;
  const send: typeof c.send = async (tx) => {
    const hash = await c.send(tx);
    c.state.pools[pool(USDT, U, 100)] = 1_009_000;
    return hash;
  };
  await assert.rejects(buy(c, { source: USDT, maxIn }, { send }).done, /SWAP_PRICE_MOVED/);
  assert.equal(c.state.sent.length, 1, 'approved, never swapped');
  assert.equal(c.state.tokens[USDT], e('5'));
});

test('an approval lowered in the wallet stops before the swap', async () => {
  const c = chain({ tokens: { [USDT]: e('5') } });
  const send: typeof c.send = async (tx) => {
    const hash = await c.send(tx);
    c.state.allowance[USDT] = 1n;
    return hash;
  };
  await assert.rejects(buy(c, { source: USDT, maxIn: e('0.1004') }, { send }).done, /SWAP_APPROVAL_TOO_LOW/);
  assert.equal(c.state.sent.length, 1);
});

test('a token Pokter does not offer cannot be named as the thing to pay with', async () => {
  const c = chain({ native: e('1'), tokens: { [WBNB]: e('5') } });
  await assert.rejects(buy(c, { source: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', maxIn: e('5') }).done, /NO_SWAP_ROUTE/);
  assert.deepEqual(c.state.sent, []);
});

test('a refusal in the wallet stops the hire there', async () => {
  const c = chain({ tokens: { [USDT]: e('5') } });
  const run = buy(c, { source: USDT, maxIn: e('0.1004') }, { send: async () => { throw new Error('User rejected the request.'); } });
  await assert.rejects(run.done, /User rejected/);
  assert.equal(run.prompts(), 1);
});

test('a swap that fails on chain is an error, not a balance to wait for', async () => {
  const c = chain({ tokens: { [USDT]: e('5') } });
  const send: typeof c.send = async (tx) => {
    const hash = await c.send(tx);
    if (tx.to === PANCAKE_V3_SWAP_ROUTER) {
      c.state.tokens[U] = 0n;
      c.state.receipts.set(hash, 'reverted');
    }
    return hash;
  };
  await assert.rejects(buy(c, { source: USDT, maxIn: e('0.1004') }, { send }).done, /SWAP_REVERTED/);
});

test('a wallet that sends the swap and never answers is still followed from the chain', async () => {
  const c = chain({ tokens: { [USDT]: e('5') } });
  const send: typeof c.send = async (tx) => {
    await c.send(tx);
    return new Promise<Hex>(() => {});
  };
  assert.equal(await buy(c, { source: USDT, maxIn: e('0.1004') }, { send }).done, e('0.1'));
  assert.equal(c.state.sent.length, 2);
});

test('each way the swap can stop is said in words, and none claims money was lost or sends a buyer to a faucet', () => {
  for (const code of ['INSUFFICIENT_NATIVE_FOR_SWAP', 'INSUFFICIENT_SWAP_TOKEN', 'NO_SWAP_ROUTE', 'SWAP_PRICE_MOVED', 'SWAP_QUOTE_UNAVAILABLE', 'SWAP_APPROVAL_TOO_LOW', 'SWAP_REVERTED', 'SWAP_OUT_OF_GAS', 'SWAPAPPROVAL_REVERTED', 'INSUFFICIENT_HIRE_TOKEN', 'INSUFFICIENT_PAYMENT_TOKEN']) {
    const words = walletActionError(new Error(code), 'Commissioning');
    assert.match(words, /^Commissioning (needs|would|stopped|tried)/, code);
    assert.doesNotMatch(words, new RegExp(code));
    assert.doesNotMatch(words, /faucet|no reason we can translate/);
  }
});
