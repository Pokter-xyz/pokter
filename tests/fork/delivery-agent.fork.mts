/**
 * Pokter's delivery agent submitting its work, and its wallet covering
 * network fees, on a private copy of BNB Testnet with Altana's relay refused.
 * Nothing is broadcast: anvil forks the chain into this machine and the copy
 * is thrown away.
 *
 * The wallet carries the same delegated code the real one does, and the jobs
 * are hired through the deployed escrow.
 *
 * Run: npx tsx --conditions=react-server tests/fork/delivery-agent.fork.mts
 * Needs anvil (Foundry), and the network to fork from.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import Module from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createTestClient, encodeAbiParameters, getAddress, http, keccak256, numberToHex, parseAbi, parseUnits, publicActions, walletActions, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

const KEY = generatePrivateKey();
const stores = mkdtempSync(join(tmpdir(), 'pokter-delivery-fork-'));
for (const name of ['JOB', 'DELIVERABLE', 'QUEST', 'RATE_LIMIT']) process.env[`${name}_DB_PATH`] = join(stores, `${name.toLowerCase()}.db`);
Object.assign(process.env, { ALTANA_ADMIN_KEY: KEY, NEXT_PUBLIC_APP_URL: 'https://pokter.xyz' });

/* The SDK publishes no entry a required module can resolve, so its file is named for it here. */
const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolve = loader._resolveFilename;
loader._resolveFilename = (request, ...rest) => (request === '@altananetwork/sdk' ? join(process.cwd(), 'node_modules/@altananetwork/sdk/dist/index.js') : resolve(request, ...rest));

const PORT = 8556;
const LOCAL = `http://127.0.0.1:${PORT}`;
const anvil = spawn('anvil', ['--fork-url', process.env.FORK_URL ?? 'https://bsc-testnet-rpc.publicnode.com', '--port', String(PORT), '--chain-id', '97', '--hardfork', 'prague', '--auto-impersonate', '--retries', '5', '--timeout', '20000', '--silent'], { stdio: 'inherit' });

/* Every node is this machine's copy; the relay, and anything else, is refused. */
const real = globalThis.fetch;
const refused: string[] = [];
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.href.startsWith(LOCAL)) return real(input, init);
  if (/publicnode|prebsc|nodereal/.test(url.hostname)) return real(LOCAL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: init?.body });
  refused.push(url.hostname);
  throw new Error(`refused: ${url.hostname}`);
}) as typeof fetch;

const { buildHireCalls, encodeErc8183Manifest, erc8183ManifestHash } = await import('@altananetwork/sdk');
const { correctedErc8183Addresses } = await import('../../src/lib/erc8183/addresses');
const { readErc8183Job } = await import('../../src/lib/erc8183/get-job');
const { readDeliverable, writeDeliverable } = await import('../../src/lib/erc8183/deliverables');
const { submitDemoDeliverable } = await import('../../src/lib/erc8183/demo-seller');
const { GAS_TARGET, sponsorGas } = await import('../../src/lib/wallet/sponsor');

const at = correctedErc8183Addresses(97);
const chain = createTestClient({ chain: bscTestnet, mode: 'anvil', transport: http(LOCAL, { timeout: 60_000 }), pollingInterval: 100 }).extend(publicActions).extend(walletActions);
const seller = privateKeyToAccount(KEY).address;
const BUYER = getAddress('0x00000000000000000000000000000000b0b0b0b1');
const PRICE = parseUnits('0.1', 18);
const ERC20 = parseAbi(['function balanceOf(address) view returns (uint256)']);
const COUNTER = parseAbi(['function jobCounter() view returns (uint256)']);
const step = (name: string) => console.log(`  ok  ${name}`);

async function give(to: Address, amount: bigint) {
  for (let slot = 0n; slot < 60n; slot += 1n) {
    const index = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [to, slot]));
    const before = (await chain.getStorageAt({ address: at.paymentToken, slot: index })) ?? '0x0';
    await chain.setStorageAt({ address: at.paymentToken, index, value: numberToHex(amount, { size: 32 }) });
    if ((await chain.readContract({ address: at.paymentToken, abi: ERC20, functionName: 'balanceOf', args: [to] }).catch(() => 0n)) === amount) return;
    await chain.setStorageAt({ address: at.paymentToken, index, value: numberToHex(BigInt(before), { size: 32 }) });
  }
  throw new Error('No balance slot found');
}

async function hire(): Promise<string> {
  const jobId = (await chain.readContract({ address: at.commerce, abi: COUNTER, functionName: 'jobCounter' })) + 1n;
  const expiredAt = (await chain.getBlock()).timestamp + 86_400n;
  for (const call of buildHireCalls({ addresses: at as never, jobId, provider: seller, description: 'A brief', budget: PRICE, expiredAt })) {
    const hash = await chain.sendTransaction({ account: BUYER, to: call.to as Address, data: call.data as Hex, chain: bscTestnet });
    assert.equal((await chain.waitForTransactionReceipt({ hash })).status, 'success');
  }
  return String(jobId);
}

/** The agent's answer, already collected and kept. */
function answered(jobId: string) {
  const manifest = { version: 1 as const, job_id: Number(jobId), chain_id: 97, contracts: { commerce: at.commerce, router: at.router, policy: at.policy }, response: { content: `{"answer":"for job ${jobId}"}`, content_type: 'application/json' }, metadata: { producer: 'Pokter delivery agent (courier)' } };
  writeDeliverable({ jobId, manifestText: encodeErc8183Manifest(manifest), submitTxHash: null, createdAt: new Date().toISOString() });
  return erc8183ManifestHash(manifest);
}
const onChain = (jobId: string) => readErc8183Job(chain as never, at.commerce as Address, BigInt(jobId));

try {
  for (let tries = 0; ; tries += 1) {
    if (await chain.getBlockNumber().then(() => true).catch(() => false)) break;
    assert.ok(tries < 60, 'anvil did not start');
    await new Promise((done) => setTimeout(done, 500));
  }
  await chain.setBalance({ address: seller, value: parseUnits('0.1', 18) });
  await chain.setBalance({ address: BUYER, value: parseUnits('1', 18) });
  await chain.setCode({ address: seller, bytecode: '0xef01004f4dde38da9f8abbb96c48ca520b992d4badc3d6' });
  await give(BUYER, PRICE * 3n);

  const first = await hire();
  const hash = answered(first);
  const sent = await submitDemoDeliverable(first);
  const job = await onChain(first);
  assert.equal(job.statusName, 'SUBMITTED');
  assert.equal(job.deliverable, hash);
  const receipt = await chain.getTransactionReceipt({ hash: sent.submitTxHash! });
  assert.equal(getAddress(receipt.from), seller);
  assert.equal(readDeliverable(first)?.submitTxHash, sent.submitTxHash);
  step(`a job delivered by an ordinary transaction from the delivery wallet, ${receipt.gasUsed} gas`);

  assert.deepEqual(await submitDemoDeliverable(first), sent);
  const text = readDeliverable(first)!;
  writeDeliverable({ ...text, submitTxHash: null });
  assert.equal((await submitDemoDeliverable(first)).deliverableUrl, sent.deliverableUrl);
  step('asked again, and after a restart that lost the transaction, it sends nothing twice');

  const [second, third] = [await hire(), await hire()];
  answered(second);
  answered(third);
  const buyers = [1, 2].map(() => privateKeyToAccount(generatePrivateKey()).address);
  for (const buyer of buyers) await give(buyer, PRICE);
  const [, , ...fees] = await Promise.all([submitDemoDeliverable(second), submitDemoDeliverable(third), ...buyers.map((buyer, i) => sponsorGas(buyer, `client-${i}`))]);
  assert.deepEqual([(await onChain(second)).statusName, (await onChain(third)).statusName], ['SUBMITTED', 'SUBMITTED']);
  assert.deepEqual(fees.map((fee) => fee.status), ['funded', 'funded']);
  for (const buyer of buyers) assert.equal(await chain.getBalance({ address: buyer }), GAS_TARGET);
  step('two deliveries and two fee top-ups asked for at once all land');

  assert.deepEqual(refused, [], 'nothing was asked of the relay or anyone else');
  step('Altana’s relay was never asked');
} finally {
  anvil.kill();
}
process.exit(0);
