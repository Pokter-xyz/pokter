/**
 * The passkey wallet hiring, being refunded and holding its own, on a private
 * copy of BNB Testnet. Nothing is broadcast: anvil forks the chain into this machine and
 * the copy is thrown away.
 *
 * The wallet's own provider signs with a key made from a fixed passkey
 * answer, and pays through Pokter's own call builders into the deployed
 * escrow, so what passes here is what a buyer's Approve sends.
 *
 * Run: npx tsx tests/fork/device-wallet.fork.mts
 * Needs anvil (Foundry), and the network to fork from.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

import { buildHireCalls, erc8183Addresses } from '@altananetwork/sdk';
import { createTestClient, encodeAbiParameters, encodeFunctionData, erc20Abi, getAddress, hashMessage, http, keccak256, numberToHex, parseAbi, parseUnits, publicActions, stringToHex, walletActions, type Address, type Hex, type PublicClient } from 'viem';
import { bscTestnet } from 'viem/chains';

import { COMMERCE_TOKEN_ABI, encodeTokenHireCalls } from '../../src/lib/erc8183/hire-calls';
import { POLICY_OVERRIDES } from '../../src/lib/erc8183/policy-override';
import { DELEGATED_CODE, encodeBatch } from '../../src/lib/wallet/device/batch';
import { accountFromAnswer } from '../../src/lib/wallet/device/derive';
import { createDeviceProvider } from '../../src/lib/wallet/device/provider';
import { PANCAKE_V3_SWAP_ROUTER } from '../../src/lib/pancakeswap/swap';
import { spendingLimits } from '../../src/lib/wallet/device/spending';

const FORK_URL = process.env.FORK_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const PORT = 8553;
const at = { ...erc8183Addresses(97), policy: POLICY_OVERRIDES[97] ?? erc8183Addresses(97).policy } as { commerce: Address; router: Address; policy: Address; paymentToken: Address; registry: Address };
const USDT = getAddress('0x337610d27c682E347C9cD60BD4b3b107C9d34dDd');
const AGENT = getAddress('0x93847647d7eb72a69E162117df6a8697dF53EDda');
const STRANGER = getAddress('0x00000000000000000000000000000000b0b0b0b0');
const PRICE = parseUnits('0.1', 18);

const anvil = spawn('anvil', ['--fork-url', FORK_URL, '--port', String(PORT), '--chain-id', '97', '--hardfork', 'prague', '--auto-impersonate', '--retries', '5', '--timeout', '20000', '--silent'], { stdio: 'inherit' });
const chain = createTestClient({ chain: bscTestnet, mode: 'anvil', transport: http(`http://127.0.0.1:${PORT}`, { timeout: 60_000 }), pollingInterval: 100 }).extend(publicActions).extend(walletActions);

const passed: string[] = [];
const step = (name: string) => { passed.push(name); console.log(`  ok  ${name}`); };

/** Sets a balance by finding where the token keeps them. */
async function give(token: Address, to: Address, amount: bigint) {
  for (let slot = 0n; slot < 60n; slot += 1n) {
    const index = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [to, slot]));
    const before = (await chain.getStorageAt({ address: token, slot: index })) ?? '0x0';
    await chain.setStorageAt({ address: token, index, value: numberToHex(amount, { size: 32 }) });
    const held = await chain.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [to] }).catch(() => 0n);
    if (held === amount) return;
    await chain.setStorageAt({ address: token, index, value: numberToHex(BigInt(before), { size: 32 }) });
  }
  throw new Error(`No balance slot found in ${token}`);
}

const balance = (token: Address, of: Address) => chain.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [of] });
const JOB = parseAbi([
  'struct Job { uint256 id; address client; address provider; address evaluator; string description; uint256 budget; uint256 expiredAt; uint8 status; address hook; }',
  'function jobCounter() view returns (uint256)',
  'function claimRefund(uint256 jobId)',
]);

try {
  for (let tries = 0; ; tries += 1) {
    if (await chain.getBlockNumber().then(() => true).catch(() => false)) break;
    assert.ok(tries < 60, 'anvil did not start');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const unlock = () => accountFromAnswer(Uint8Array.from({ length: 32 }, (_, i) => i + 1));
  const me = (await unlock()).address;
  let approvals = 0;
  const wallet = createDeviceProvider({
    address: () => me,
    ask: async (_, sign) => { approvals += 1; return sign(await unlock()); },
    client: () => chain as unknown as PublicClient,
    chains: [97],
    jobToken: async () => null,
    contracts: () => ({ ...at, reviews: '0x8004B663056A597Dffe9eCcC1965A193B7388713', swap: PANCAKE_V3_SWAP_ROUTER }),
    limits: spendingLimits(() => { throw new Error('testnet keeps no count'); }),
  });
  const landed = async (hash: Hex) => {
    const receipt = await chain.waitForTransactionReceipt({ hash });
    assert.equal(receipt.status, 'success');
    return receipt;
  };
  await Promise.all([chain.setBalance({ address: me, value: parseUnits('0.01', 18) }), chain.setBalance({ address: STRANGER, value: parseUnits('1', 18) })]);
  await give(USDT, me, PRICE);
  await give(at.paymentToken, me, PRICE);
  assert.equal((await chain.getCode({ address: me })) ?? '0x', '0x');

  const expiredAt = (await chain.getBlock()).timestamp + 9n * 86_400n;
  const next = async () => (await chain.readContract({ address: at.commerce, abi: JOB, functionName: 'jobCounter' })) + 1n;
  const hire = async (token: Address | null) => {
    const jobId = await next();
    const input = { addresses: at as never, jobId, provider: AGENT, description: `{"v":1,"task":"${'Check this wallet. '.repeat(40)}"}`, budget: PRICE, expiredAt };
    const calls = token ? encodeTokenHireCalls({ chainId: 97, ...input, addresses: at, token }) : buildHireCalls(input);
    const { id } = (await wallet.request({ method: 'wallet_sendCalls', params: [{ version: '2.0.0', chainId: '0x61', from: me, atomicRequired: true, calls: calls.map(({ to, data }) => ({ to, data, value: '0x0' })) }] })) as { id: Hex };
    const receipt = await landed(id);
    const paidIn = await chain.readContract({ address: at.commerce, abi: COMMERCE_TOKEN_ABI, functionName: 'jobPaymentToken', args: [jobId] });
    return { jobId, receipt, paidIn };
  };

  assert.deepEqual(await wallet.request({ method: 'wallet_getCapabilities', params: [me] }), { '0x61': { atomic: { status: 'supported' } } });
  const first = await hire(USDT);
  assert.equal(approvals, 1);
  assert.equal(first.receipt.type, 'eip7702');
  assert.equal(first.paidIn, USDT);
  assert.equal(await balance(USDT, me), 0n);
  assert.equal((await chain.getCode({ address: me }))?.toLowerCase(), DELEGATED_CODE.toLowerCase());
  step(`a whole USDT hire with one approval, ${first.receipt.gasUsed} gas`);

  const second = await hire(null);
  assert.equal(second.receipt.type, 'eip1559');
  assert.equal(await balance(at.paymentToken, me), 0n);
  step(`a whole $U hire with one approval, ${second.receipt.gasUsed} gas`);

  const allowance = await chain.readContract({ address: USDT, abi: erc20Abi, functionName: 'allowance', args: [me, at.commerce] });
  assert.equal(allowance, 0n);
  step('nothing left approved to the escrow');

  await give(USDT, me, PRICE);
  const steal = encodeBatch([{ to: USDT, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [STRANGER, PRICE] }) }]);
  await assert.rejects(chain.call({ account: STRANGER, to: me, data: steal }));
  await chain.call({ account: me, to: me, data: steal });
  step('a stranger cannot make the wallet act, though its owner can');

  const good = { to: USDT, value: '0x0', data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [STRANGER, 1n] }) };
  const bad = { to: USDT, value: '0x0', data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [STRANGER, PRICE * 2n] }) };
  await assert.rejects(wallet.request({ method: 'wallet_sendCalls', params: [{ from: me, calls: [good, bad] }] }));
  assert.equal(await balance(USDT, me), PRICE);
  step('a batch with one failing step sends nothing');

  const registered = await landed((await wallet.request({ method: 'eth_sendTransaction', params: [{ from: me, to: at.registry, data: encodeFunctionData({ abi: parseAbi(['function register(string agentURI) returns (uint256)']), args: ['data:application/json;base64,e30='] }) }] })) as Hex);
  assert.ok(registered.logs.length > 0);
  step('it can own an agent, now that its address has code');

  await landed(await chain.sendTransaction({ account: STRANGER, to: me, value: 5n }));
  step('it still receives BNB');

  const signature = (await wallet.request({ method: 'personal_sign', params: [stringToHex('Pokter'), me] })) as Hex;
  assert.equal(await chain.readContract({ address: me, abi: parseAbi(['function isValidSignature(bytes32, bytes) view returns (bytes4)']), functionName: 'isValidSignature', args: [hashMessage('Pokter'), signature] }), '0x1626ba7e');
  step('contracts accept its signatures');

  await chain.setNextBlockTimestamp({ timestamp: expiredAt + 3_600n });
  await chain.mine({ blocks: 1 });
  await landed((await wallet.request({ method: 'eth_sendTransaction', params: [{ from: me, to: at.commerce, data: encodeFunctionData({ abi: JOB, functionName: 'claimRefund', args: [first.jobId] }) }] })) as Hex);
  assert.equal(await balance(USDT, me), PRICE * 2n);
  step('an undelivered job is refunded in full');

  console.log(`${passed.length} steps passed`);
} finally {
  anvil.kill('SIGKILL');
}
