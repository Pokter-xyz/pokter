import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import Module from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { decodeFunctionData, encodeFunctionResult, parseAbi, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import paid from '../fixtures/paid-agent-jobs.json' with { type: 'json' };

/*
 * A funded job that does not pay is refused before the agent does the work
 * or sends anything, against a stand-in node. Server conditions, because
 * delivery is `server-only`.
 */

process.env.JOB_DB_PATH = join(mkdtempSync(join(tmpdir(), 'pokter-house-delivery-')), 'jobs.db');
const KEY: Hex = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
process.env.HOUSE_AGENT_TEST_AGENT_KEY = KEY;
process.env.ALTANA_ADMIN_KEY = KEY;

/* The SDK publishes no entry a required module can resolve, so its file is named for it here. */
const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolve = loader._resolveFilename;
loader._resolveFilename = (request, ...rest) => (request === '@altananetwork/sdk' ? join(process.cwd(), 'node_modules/@altananetwork/sdk/dist/index.js') : resolve(request, ...rest));

const { GET_JOB_ABI } = await import('../../src/lib/erc8183/get-job');
const { encodePokterJobEnvelope } = await import('../../src/lib/erc8183/job-envelope');
const { deliverEvidenceJob } = await import('../../src/lib/evidence/deliver');
const { deliverHouseJob } = await import('../../src/lib/house/deliver');

const wallet = privateKeyToAccount(KEY).address;
const testnet = paid.find((job) => job.chainId === 97)!;
const router = testnet.router as Hex;
const paymentToken = testnet.paymentToken as Hex;
const abi = [...GET_JOB_ABI, ...parseAbi(['function jobPaymentToken(uint256) view returns (address)', 'function disputeWindow() view returns (uint64)', 'function getAgentWallet(uint256) view returns (address)'])];

let ran = 0;
const agent = {
  slug: 'test-agent', name: 'Test Agent', version: '1.0.0', category: 'yield' as const, description: 'A test agent.', priceU: 0.05,
  skill: { id: 'test_skill', name: 'Test', description: 'Tests.', examples: ['Where should 1000 USDT earn the most?'], tags: [] },
  deliverables: 'An answer.', qualityStandards: 'Sourced.', check: () => null,
  run: async () => { ran += 1; return { ok: false as const, error: 'The work was started' }; },
};

const TASK = 'Where should 1000 USDT earn the most?';
const chain = { budget: 50_000_000_000_000_000n, evaluator: router, tokenReads: true, task: TASK, identity: '1', wallets: { '1': wallet } as Record<string, Hex> };
const asked: string[] = [];
globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
  const body = JSON.parse(init.body) as { id: number; method: string; params: Array<{ data: Hex }> };
  asked.push(body.method);
  const reply = (fields: object) => new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, ...fields }), { headers: { 'content-type': 'application/json' } });
  const { functionName, args } = decodeFunctionData({ abi, data: body.params[0]!.data });
  if (functionName === 'disputeWindow') return reply({ result: encodeFunctionResult({ abi, functionName, result: 900n }) });
  if (functionName === 'jobPaymentToken') return chain.tokenReads ? reply({ result: encodeFunctionResult({ abi, functionName, result: paymentToken }) }) : reply({ error: { code: -32000, message: 'header not found' } });
  if (functionName === 'getAgentWallet') {
    const registered = chain.wallets[String(args[0])];
    return registered ? reply({ result: encodeFunctionResult({ abi, functionName, result: registered }) }) : reply({ error: { code: -32000, message: 'header not found' } });
  }
  const description = encodePokterJobEnvelope({ identityChainId: 97, agentTokenId: chain.identity, category: 'yield', provider: wallet, task: chain.task });
  const job = { id: 7n, client: wallet, provider: wallet, evaluator: chain.evaluator, description, budget: chain.budget, expiredAt: BigInt(Math.floor(Date.now() / 1000) + 86_400), status: 1, hook: router, submittedAt: 0n, deliverable: `0x${'0'.repeat(64)}` as Hex };
  return reply({ result: encodeFunctionResult({ abi, functionName: 'getJob', result: job }) });
}) as typeof fetch;

test('an underpaid job, or one its buyer would judge, is refused before any work', async () => {
  chain.budget = 1n;
  const short = await deliverHouseJob(agent, 97, '7');
  assert.deepEqual(short, { status: 'refused', jobId: '7', reason: 'This job pays 0.000000000000000001 $U and the price is 0.05 $U. Nothing was submitted; the escrow stays reclaimable.' });
  chain.budget = 50_000_000_000_000_000n;
  chain.evaluator = wallet;
  assert.match(String((await deliverHouseJob(agent, 97, '7') as { reason: string }).reason), /not settled by the escrow’s own router/);
  chain.evaluator = router;
  assert.equal(ran, 0);
});

test('a job whose token cannot be read is left to try again, not refused', async () => {
  chain.tokenReads = false;
  await assert.rejects(deliverHouseJob(agent, 97, '7'), /could not be read/);
  chain.tokenReads = true;
  assert.equal(ran, 0);
});

test('a job that pays the price goes on to the work', async () => {
  const outcome = await deliverHouseJob(agent, 97, '7');
  assert.equal(ran, 1);
  assert.match(String((outcome as { reason: string }).reason), /The work was started/);
  assert.deepEqual([...new Set(asked)], ['eth_call']);
});

/* Underpaid throughout: the price is the last thing asked, so that refusal means the brief was read and the job taken as this agent's. */
const UNDERPAID = 'This job pays 0.000000000000000001 $U and the price is 0.01 $U. Nothing was submitted; the escrow stays reclaimable.';
const evidenceReason = async (over: Partial<typeof chain>) => {
  Object.assign(chain, { budget: 1n, identity: '1', ...over });
  const outcome = await deliverEvidenceJob(97, '7');
  assert.equal(outcome.status, 'refused');
  return (outcome as { reason: string }).reason;
};

test('Pokter Evidence reads an agent named in a sentence, and holds the job to its own price', async () => {
  for (const task of ['97/2618', 'Report on agent 97/2618 (Brinkwatch), and say where each number came from.']) assert.equal(await evidenceReason({ task }), UNDERPAID);
  assert.match(await evidenceReason({ task: 'Report on a lending agent' }), /^The brief names no agent .* the escrow stays reclaimable\.$/);
  assert.match(await evidenceReason({ task: 'Compare 97/2618 with 97/2619' }), /more than one agent \(97\/2618, 97\/2619\)/);
});

test('Pokter Evidence leaves a trial job for another agent alone, though it is paid to the same wallet', async () => {
  chain.wallets['2620'] = router;
  assert.equal(await evidenceReason({ identity: '2620', task: 'Compare your answer with agent 97/2618' }), 'This job is for another agent.');
  chain.identity = '404';
  await assert.rejects(deliverEvidenceJob(97, '7'), /could not be read from the registry/);
});
