import assert from 'node:assert/strict';
import test from 'node:test';

import { createPublicClient, custom, HttpRequestError, parseAbi, TimeoutError } from 'viem';
import { bsc } from 'viem/chains';

import { answerOr, contractAnswered } from '../src/lib/chain/read-failure';

const ADDRESS = '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82';
const read = (answer: () => unknown) =>
  createPublicClient({ chain: bsc, transport: custom({ request: async () => answer() }, { retryCount: 0 }) })
    .readContract({ address: ADDRESS, abi: parseAbi(['function symbol() view returns (string)']), functionName: 'symbol' });
const failure = (answer: () => unknown) => read(answer).then(() => assert.fail('the read succeeded'), (error: unknown) => error);
const rpc = (code: number, message: string) => () => { throw Object.assign(new Error(message), { code }); };

test('a revert, an empty return and a malformed one are the contract’s own answer', async () => {
  const answers = { reverted: rpc(3, 'execution reverted'), 'reverted under an internal code': rpc(-32603, 'execution reverted: no'), 'out of gas': rpc(-32000, 'out of gas'), empty: () => '0x', short: () => '0x01', bytes32: () => `0x${'4d4b52'.padEnd(64, '0')}` };
  for (const [name, answer] of Object.entries(answers)) assert.equal(contractAnswered(await failure(answer)), true, name);
});

test('a node that is down, slow, behind or broken says nothing about the contract', async () => {
  const failures = { down: () => { throw new HttpRequestError({ url: 'https://node.example' }); }, slow: () => { throw new TimeoutError({ url: 'https://node.example', body: {} }); }, behind: rpc(-32000, 'header not found'), broken: rpc(-32603, 'Internal error'), limited: rpc(-32005, 'limit exceeded') };
  for (const [name, answer] of Object.entries(failures)) assert.equal(contractAnswered(await failure(answer)), false, name);
  for (const other of [new Error('anything else'), null, 'text']) assert.equal(contractAnswered(other), false);
});

test('a stand-in value is used only for the contract’s own answer', async () => {
  assert.equal(await answerOr(read(() => '0x'), 'none'), 'none');
  await assert.rejects(answerOr(read(rpc(-32000, 'header not found')), 'none'));
});
