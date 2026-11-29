import assert from 'node:assert/strict';
import test from 'node:test';

import { createPublicClient, custom, encodeAbiParameters, getAddress, HttpRequestError, type Hex } from 'viem';
import { bsc } from 'viem/chains';

import { readTokenContract } from '../src/lib/house/token-contract';

/*
 * Whether there is a token at an address, read the way viem reads it, from
 * a node that answers as a real one would. A wallet, a delegated wallet and
 * a contract that is not an ERC-20 are each "not a token"; a node that does
 * not answer is not evidence of anything, and is said to have failed.
 */

const ADDRESS = getAddress('0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82');
const DECIMALS = '0x313ce567';
const SYMBOL = '0x95d89b41';

type Answer = (method: string, params: unknown[]) => unknown;

function node(answer: Answer) {
  const calls: string[] = [];
  const client = createPublicClient({
    chain: bsc,
    transport: custom({
      async request({ method, params }) {
        calls.push(method);
        return answer(method, (params ?? []) as unknown[]);
      },
    }, { retryCount: 0 }),
  });
  return { client, calls };
}

const selectorOf = (params: unknown[]) => String((params[0] as { data?: Hex }).data ?? (params[0] as { input?: Hex }).input ?? '').slice(0, 10);

const token = (method: string, params: unknown[]) => {
  if (method === 'eth_getCode') return '0x6080604052';
  if (method === 'eth_call') {
    const selector = selectorOf(params);
    if (selector === DECIMALS) return encodeAbiParameters([{ type: 'uint8' }], [18]);
    if (selector === SYMBOL) return encodeAbiParameters([{ type: 'string' }], ['Cake']);
  }
  throw new Error(`unexpected ${method}`);
};

test('a contract that answers decimals() and symbol() is a token', async () => {
  const { client } = node(token);
  assert.deepEqual(await readTokenContract(client, ADDRESS), { token: true, symbol: 'Cake', decimals: 18 });
});

test('an address with no code is a wallet, and is not called', async () => {
  const { client, calls } = node((method) => (method === 'eth_getCode' ? '0x' : token(method, [])));
  const read = await readTokenContract(client, ADDRESS);
  assert.equal(read.token, false);
  assert.match(!read.token ? read.reason : '', /no contract code/);
  assert.deepEqual(calls, ['eth_getCode']);
});

test('a wallet delegating under EIP-7702 is a wallet, not a token', async () => {
  const { client } = node((method, params) => (method === 'eth_getCode' ? `0xef0100${'ab'.repeat(20)}` : token(method, params)));
  const read = await readTokenContract(client, ADDRESS);
  assert.equal(read.token, false);
  assert.match(!read.token ? read.reason : '', /EIP-7702/);
});

test('a contract with no decimals() returns no data and is not a token', async () => {
  const { client } = node((method, params) => (method === 'eth_call' && selectorOf(params) === DECIMALS ? '0x' : token(method, params)));
  const read = await readTokenContract(client, ADDRESS);
  assert.equal(read.token, false);
  assert.match(!read.token ? read.reason : '', /does not answer decimals\(\)/);
});

test('a contract whose symbol() reverts is not a token', async () => {
  const { client } = node((method, params) => {
    if (method === 'eth_call' && selectorOf(params) === SYMBOL) throw Object.assign(new Error('execution reverted'), { code: 3, data: '0x' });
    return token(method, params);
  });
  const read = await readTokenContract(client, ADDRESS);
  assert.equal(read.token, false);
  assert.match(!read.token ? read.reason : '', /does not answer symbol\(\)/);
});

test('a node that does not answer is a failed read, never "not a token"', async () => {
  const down = node((method, params) => {
    if (method === 'eth_call') throw new HttpRequestError({ url: 'https://bsc-dataseed.bnbchain.org', status: 503 });
    return token(method, params);
  });
  await assert.rejects(readTokenContract(down.client, ADDRESS));
  const codeless = node(() => {
    throw new HttpRequestError({ url: 'https://bsc-dataseed.bnbchain.org', status: 429 });
  });
  await assert.rejects(readTokenContract(codeless.client, ADDRESS));
});
