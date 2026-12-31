import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import Module from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { decodeFunctionData, encodeFunctionResult, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

/*
 * Altana's relay answering late, with a reply its own SDK refuses. Pokter's
 * wallet address, a paid seller's notice and an agent's page must not wait
 * for it; only what the relay delivers is withheld.
 */

const stores = mkdtempSync(join(tmpdir(), 'pokter-relay-outage-'));
for (const name of ['JOB', 'DELIVERABLE', 'ASSAY', 'REGISTRY', 'PROBE', 'QUEST']) process.env[`${name}_DB_PATH`] = join(stores, `${name.toLowerCase()}.db`);
const KEY: Hex = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
process.env.ALTANA_ADMIN_KEY = KEY;
process.env.NEXT_PUBLIC_ESCROW_CHAINS = '97,56';
const operator = privateKeyToAccount(KEY).address;
const SELLER = '0x071044a5A92F6C90cf9D08D5059921da734D19e7';

/* The SDK publishes no entry a required module can resolve, so its file is named for it here. */
const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolve = loader._resolveFilename;
loader._resolveFilename = (request, ...rest) => (request === '@altananetwork/sdk' ? join(process.cwd(), 'node_modules/@altananetwork/sdk/dist/index.js') : resolve(request, ...rest));

const { GET_JOB_ABI } = await import('../../src/lib/erc8183/get-job');
const { demoSellerAddress, deliveryRelayAnswers, isDemoSeller } = await import('../../src/lib/erc8183/demo-seller');
const { relayStatus } = await import('../../src/lib/erc8183/relay-refusal');
const { getJobStore } = await import('../../src/lib/erc8183/store');
const { POST: notifyFunded } = await import('../../src/app/api/notify-funded/route');

const RELAY_DELAY_MS = 1_500;
/* A complete reply but for the token's `symbol`, which the SDK requires. */
const at = (address: string, version: string | null = null) => ({ address, version });
const CAPABILITIES = {
  contracts: { orchestrator: at(SELLER, '0.5.5'), accountImplementation: at(SELLER, '0.5.10'), legacyOrchestrators: [], legacyAccountImplementations: [], accountProxy: at(SELLER), simulator: at(SELLER), funder: at(SELLER), escrow: at(SELLER) },
  fees: { recipient: SELLER, quoteConfig: { constantRate: 1, gas: { intentBuffer: 2_150_000, txBuffer: 500_000 }, ttl: 120, rateTtl: 300 }, tokens: [{ uid: 'bnb', address: `0x${'0'.repeat(40)}`, decimals: 18, feeToken: true, interop: false, nativeRate: '0xde0b6b3a7640000' }] },
};
let relayCalls = 0;
let provider: string = SELLER;
globalThis.fetch = (async (input: unknown, init?: { body?: string }) => {
  const url = String(input instanceof Request ? input.url : input);
  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
  if (url.includes('relay.altana')) {
    relayCalls += 1;
    await new Promise((done) => setTimeout(done, RELAY_DELAY_MS));
    return json({ jsonrpc: '2.0', id: 1, result: { '0x61': CAPABILITIES } });
  }
  const body = init?.body ? (JSON.parse(init.body) as { id: number; method?: string; params?: Array<{ data: Hex }> }) : null;
  if (body?.method !== 'eth_call') return json({ error: 'not here' }, 404);
  let functionName: string;
  try {
    functionName = decodeFunctionData({ abi: GET_JOB_ABI, data: body.params![0]!.data }).functionName;
  } catch {
    return json({ jsonrpc: '2.0', id: body.id, error: { code: -32000, message: 'header not found' } });
  }
  const job = { id: 7n, client: operator, provider: provider as Hex, evaluator: SELLER as Hex, description: 'A brief', budget: 1n, expiredAt: BigInt(Math.floor(Date.now() / 1000) + 86_400), status: 1, hook: SELLER as Hex, submittedAt: 0n, deliverable: `0x${'0'.repeat(64)}` as Hex };
  return json({ jsonrpc: '2.0', id: body.id, result: encodeFunctionResult({ abi: GET_JOB_ABI, functionName, result: job } as never) });
}) as typeof fetch;

const notify = (escrowChainId: number) =>
  notifyFunded(new Request('https://pokter.xyz/api/notify-funded', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ agentChainId: 56, tokenId: '374107', jobId: '7', provider, escrowChainId }),
  }));

test('the delivery wallet is known from its key, with no request to the relay', async () => {
  assert.equal(await demoSellerAddress(), operator);
  assert.equal(await isDemoSeller(operator.toLowerCase()), true);
  assert.equal(await isDemoSeller(SELLER), false);
  assert.equal(relayCalls, 0);
});

test('a seller paid on mainnet is still told, and the attempt is kept', async () => {
  const response = await notify(56);
  assert.equal(relayCalls, 0, 'telling a seller asks the relay nothing');
  const notice = getJobStore().noticeFor(56, '7');
  assert.equal(notice?.attempts, 1, 'the seller was asked');
  assert.doesNotMatch(JSON.stringify(await response.json()), /Validation failed/);
});

test('a job naming Pokter’s delivery wallet is recognised without the relay', async () => {
  provider = operator;
  const response = await notify(56);
  provider = SELLER;
  assert.equal(response.status, 409);
  assert.match(((await response.json()) as { error: string }).error, /only on testnet jobs/);
  assert.equal(relayCalls, 0);
});

test('testnet delivery is withheld while the relay is failing, and no page waits to learn it', async () => {
  const started = performance.now();
  const first = await relayStatus(56, '374107');
  assert.equal(first.status, 'unknown', 'nothing known against the relay yet');
  assert.ok(performance.now() - started < RELAY_DELAY_MS, 'answered before the relay did');

  while (deliveryRelayAnswers()) await new Promise((done) => setTimeout(done, 50));
  const now = await relayStatus(56, '374107');
  assert.equal(now.status, 'down');
  assert.match(now.note ?? '', /Pokter’s delivery agent cannot submit work/, 'the fault is named as Pokter’s, not the agent’s');
});
