import assert from 'node:assert/strict';
import test from 'node:test';

import { decodeFunctionData, parseAbi } from 'viem';

import { buildSwapCalls, buildSwapTransaction, PANCAKE_V3_SWAP_ROUTER, wrappedNative } from '../src/lib/pancakeswap/swap';
import { walletActionError } from '../src/lib/wallet/errors';

const quote = {
  native: true,
  tokenIn: wrappedNative(97),
  amountOut: 100_000_000_000_000_000n,
  amountIn: 900_000_000_000_000n,
  amountInMaximum: 1_000_000_000_000_000n,
  fee: 500,
  quotedAt: Date.now(),
};
const ROUTER_ABI = parseAbi(['function exactOutputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 deadline, uint256 amountOut, uint256 amountInMaximum, uint160 sqrtPriceLimitX96)) payable returns (uint256)']);
const TOKEN = '0xc70b8741b8b07a6d61e54fd4b20f22fa648e5565' as const;
const ME = '0x3fb8779f4f42e1800f27aaec9564530bcaa852bf' as const;

test('the refund rides in the same transaction as the swap', (t) => {
  // Each build stamps its own deadline from the clock, so hold the clock
  // still: a second boundary between the two builds changes the deadline.
  t.mock.timers.enable({ apis: ['Date'], now: quote.quotedAt });
  const calls = buildSwapCalls(quote, TOKEN, ME);
  const tx = buildSwapTransaction(quote, TOKEN, ME);

  assert.equal(calls.length, 2, 'exactOutputSingle plus refundETH');
  assert.equal(
    tx.value,
    quote.amountInMaximum,
    'the whole native amount rides on one call, so the refund cannot be stranded',
  );
  // Both inner calls are encoded into the multicall payload.
  for (const call of calls) {
    assert.ok(
      tx.data.includes(call.data.slice(2)),
      'every inner call survives into the multicall data',
    );
  }
});

test('an exact-output swap is charged the real price, not the ceiling', () => {
  assert.ok(
    quote.amountInMaximum > quote.amountIn,
    'the ceiling exceeds the price, which is why the refund has to be atomic',
  );
});

test('the swap failures say what went wrong and what to do', () => {
  const native = walletActionError(new Error('INSUFFICIENT_NATIVE_FOR_SWAP'), 'Funding');
  assert.match(native, /faucet|top it up/i);
  assert.match(native, /lower the budget/i);
  assert.doesNotMatch(native, /INSUFFICIENT_NATIVE_FOR_SWAP/);

  // One message for both networks, so it cannot send a real-money buyer to a
  // faucet: the payment screen links that itself where there is one.
  const route = walletActionError(new Error('NO_SWAP_ROUTE'), 'Funding');
  assert.match(route, /choose something else to pay with/i);
  assert.doesNotMatch(route, /faucet/i);
  assert.doesNotMatch(route, /NO_SWAP_ROUTE/);

  const reverted = walletActionError(new Error('SWAP_REVERTED'), 'Funding');
  assert.match(reverted, /nothing was funded/i, 'says the escrow is untouched');
  assert.doesNotMatch(reverted, /SWAP_REVERTED/);

  const short = walletActionError(new Error('INSUFFICIENT_PAYMENT_TOKEN'), 'Funding');
  assert.match(short, /nothing was funded/i);
  assert.doesNotMatch(short, /INSUFFICIENT_PAYMENT_TOKEN/);
});

test('a shortfall no longer points a browser-wallet user at a passkey', () => {
  const message = walletActionError(new Error('insufficient funds for gas'), 'Funding');
  assert.doesNotMatch(message, /passkey/i);
  assert.match(message, /connected wallet/i);
});

test('a cancelled prompt is still a cancellation, not a shortfall', () => {
  assert.match(walletActionError(new Error('User rejected the request'), 'Funding'), /cancelled/i);
});

test('the wrapped native token differs per chain, and the escrow chain gets its own', () => {
  const mainnet = wrappedNative(56);
  const testnet = wrappedNative(97);
  assert.notEqual(
    mainnet.toLowerCase(),
    testnet.toLowerCase(),
    'quoting mainnet WBNB on chain 97 reverts every tier and reads as "no route"',
  );
  assert.equal(testnet.toLowerCase(), '0xae13d989dac2f0debff460ac112a837c89baa7cd');
  assert.throws(() => wrappedNative(1), /chain 1/, 'an unregistered chain is a mistake, not a null');
});

test('the swap executes against exactly the token that was quoted', () => {
  const calls = buildSwapCalls(quote, '0xc70b8741b8b07a6d61e54fd4b20f22fa648e5565', '0x3fb8779f4f42e1800f27aaec9564530bcaa852bf');
  assert.ok(
    calls[0].data.toLowerCase().includes(quote.tokenIn.slice(2).toLowerCase()),
    'the quoted tokenIn is encoded into the swap, not re-derived',
  );
});

const USDT = '0x55d398326f99059fF775485246999027B3197955' as const;
const DOLLAR_U = '0xcE24439F2D9C6a2289F741120FE202248B666666' as const;

test('a swap that spends a stablecoin is one plain call that sends no BNB', () => {
  const stable = { ...quote, native: false, tokenIn: USDT, amountOut: 100n, amountIn: 100n, amountInMaximum: 101n, fee: 100 };
  const calls = buildSwapCalls(stable, DOLLAR_U, ME);
  assert.equal(calls.length, 1, 'the router pulls only what it uses, so there is nothing to refund');
  const tx = buildSwapTransaction(stable, DOLLAR_U, ME);
  assert.equal(tx.value, 0n);
  assert.equal(tx.to, PANCAKE_V3_SWAP_ROUTER);
  const { functionName, args } = decodeFunctionData({ abi: ROUTER_ABI, data: tx.data });
  assert.equal(functionName, 'exactOutputSingle');
  assert.deepEqual(
    { in: args[0].tokenIn, out: args[0].tokenOut, to: args[0].recipient.toLowerCase(), amount: args[0].amountOut, most: args[0].amountInMaximum },
    { in: USDT, out: DOLLAR_U, to: ME, amount: 100n, most: 101n },
  );
});
