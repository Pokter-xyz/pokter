import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encodeFunctionData, erc20Abi, maxUint256, numberToHex, parseAbi, parseEther, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { buildSwapCalls, buildSwapTransaction, PANCAKE_V3_SWAP_ROUTER, type SwapQuote } from '../src/lib/pancakeswap/swap';
import type { BatchCall } from '../src/lib/wallet/device/batch';
import { describeCalls, type KnownContracts } from '../src/lib/wallet/device/describe';
import { nothingWasSent } from '../src/lib/wallet/device/errors';
import { createDeviceProvider } from '../src/lib/wallet/device/provider';
import { DAILY_LIMITS, spendingLimits, spendOfCalls } from '../src/lib/wallet/device/spending';

const owner = privateKeyToAccount(`0x${'11'.repeat(32)}`);
const THIEF: Address = '0x93847647d7eb72a69E162117df6a8697dF53EDda';
const USDT: Address = '0x55d398326f99059fF775485246999027B3197955';
const USDC: Address = '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d';
const WBNB: Address = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
const at: KnownContracts = {
  commerce: '0xEa4DAa3100A767e86FDed867729ae7446476EBA6',
  router: '0xD7d36D66d2F1B608A0F943f722D27e3744f66F25',
  policy: '0xd6a4217588F6B1F5657a92A3e94E6422aD771cEA',
  registry: '0x8004A818BFB912233c491871b3d84c89A494BD9e',
  reviews: '0x8004B663056A597Dffe9eCcC1965A193B7388713',
  swap: '0x1b81D678ffb9C0263b24A97847620C99d213eB14',
};
const FEE = parseEther('0.0001');
const JOB = parseAbi(['function fund(uint256 jobId, uint256 budget, bytes data)']);

const erc20 = (token: Address, functionName: 'approve' | 'transfer', who: Address, amount: string | bigint): BatchCall =>
  ({ to: token, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName, args: [who, typeof amount === 'string' ? parseEther(amount) : amount] }) });
const fund = (amount: string): BatchCall => ({ to: at.commerce, value: 0n, data: encodeFunctionData({ abi: JOB, functionName: 'fund', args: [7n, parseEther(amount), '0x'] }) });
const quote = (over: Partial<SwapQuote>): SwapQuote => ({ amountOut: parseEther('10'), amountIn: 0n, amountInMaximum: parseEther('0.012'), native: true, tokenIn: WBNB, fee: 500, quotedAt: 0, ...over });
const swap = (over: Partial<SwapQuote> = {}, recipient: Address = owner.address) => buildSwapCalls(quote(over), USDT, recipient) as BatchCall[];

const spend = (calls: BatchCall[], jobToken: Address | null = null) => {
  const out = spendOfCalls({ calls, chainId: 56, at, jobToken, wallet: owner.address, feeWei: FEE });
  return out && [Number(out.dollars) / 1e18, Number(out.native - FEE) / 1e18];
};

describe('what a payment can take', () => {
  it('counts a hire once, however it is paid for', () => {
    assert.deepEqual(spend([erc20(USDT, 'approve', at.commerce, '10'), fund('10')]), [10, 0]);
    assert.deepEqual(spend([fund('10')], USDT), [10, 0]);
    assert.deepEqual(spend([...swap(), erc20(USDT, 'approve', at.commerce, '10'), fund('10')]), [0, 0.012]);
    assert.deepEqual(spend([erc20(USDC, 'approve', at.swap, '10.03'), ...swap({ native: false, tokenIn: USDC, amountInMaximum: parseEther('10.03') }), erc20(USDT, 'approve', at.commerce, '10'), fund('10')]), [10.03, 0]);
    assert.deepEqual(spend([erc20(USDT, 'transfer', THIEF, '3'), { to: THIEF, data: '0x', value: parseEther('0.01') }]), [3, 0.01]);
  });

  it('counts leave to take more than is paid as all taken', () => {
    assert.deepEqual(spend([erc20(USDT, 'approve', at.commerce, '40'), fund('1')]), [40, 0]);
  });

  it('will not put a number on what it cannot read', () => {
    assert.equal(spend([{ to: THIEF, data: '0x12345678', value: 0n }]), null);
    assert.equal(spend([erc20(USDT, 'approve', THIEF, '1')]), null);
    assert.equal(spend([erc20(USDT, 'approve', at.commerce, maxUint256)]), null);
    assert.equal(spend([fund('1')]), null);
  });
});

describe('a swap', () => {
  it('is Pokter’s own only when the coins come back to the wallet that signs', () => {
    const said = (calls: BatchCall[]) => describeCalls(calls, 56, at, null, owner.address);
    assert.equal(said(swap()).known, true);
    assert.equal(said([buildSwapTransaction(quote({}), USDT, owner.address) as BatchCall]).known, true);
    const stolen = said([buildSwapTransaction(quote({}), USDT, THIEF) as BatchCall]);
    assert.equal(stolen.known, false);
    assert.match(stolen.title, /send the coins to 0x9384…EDda/);
    assert.equal(said([{ to: PANCAKE_V3_SWAP_ROUTER, data: '0x12345678', value: 1n }]).known, false);
    assert.equal(spend(swap({}, THIEF)), null);
  });
});

/** A wallet on BNB Chain with a passkey that always says yes, which is the case a limit is for. */
function wallet({ store = new Map<string, string>(), clock = { now: 1_800_000_000_000 }, ask = async (_: unknown, sign: (account: typeof owner) => Promise<unknown>) => sign(owner) } = {}) {
  const sent: Hex[] = [];
  const client = {
    getCode: async () => undefined, estimateGas: async () => 100_000n, getGasPrice: async () => 50_000_000n, getBalance: async () => 10n ** 18n, getTransactionCount: async () => 4,
    sendRawTransaction: async ({ serializedTransaction }: { serializedTransaction: Hex }) => { sent.push(serializedTransaction); return '0x1' as Hex; },
  };
  const provider = createDeviceProvider({
    address: () => owner.address, ask: ask as never, client: () => client as never, chains: [97, 56], jobToken: async () => null, contracts: () => at,
    limits: spendingLimits(() => ({ getItem: (key) => store.get(key) ?? null, setItem: (key, value) => void store.set(key, value) }), DAILY_LIMITS, () => clock.now),
  });
  const pay = async ({ to, data, value }: BatchCall, chainId = 56) => {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: numberToHex(chainId) }] });
    return provider.request({ method: 'eth_sendTransaction', params: [{ from: owner.address, to, data, value: numberToHex(value) }] });
  };
  return { provider, pay, sent, store, clock };
}

const refused = (paying: Promise<unknown>, why: RegExp) => assert.rejects(paying, (error: Error) => why.test(error.message));

describe('the daily limit', () => {
  it('stops small payments adding up past it, and says what is left', async () => {
    const { pay, sent, clock } = wallet();
    await pay(erc20(USDT, 'transfer', THIEF, '30'));
    await pay(erc20(USDC, 'transfer', THIEF, '15'));
    await assert.rejects(pay(erc20(USDT, 'transfer', THIEF, '5.5')), (error: Error) => /limit of \$50 in 24 hours\. It can spend \$5 more/.test(error.message) && nothingWasSent(error));
    assert.equal(sent.length, 2);
    await pay(erc20(USDT, 'transfer', THIEF, '5'));
    clock.now += 23 * 3_600_000;
    await refused(pay(erc20(USDT, 'transfer', THIEF, '1')), /\$0 more/);
    clock.now += 2 * 3_600_000;
    await pay(erc20(USDT, 'transfer', THIEF, '50'));
  });

  it('limits BNB by itself, with the fees it pays', async () => {
    const { pay } = wallet();
    await refused(pay({ to: THIEF, data: '0x', value: parseEther('0.05') }), /limit of 0\.05 BNB/);
    await pay({ to: THIEF, data: '0x', value: parseEther('0.0499') });
  });

  it('counts across reloads, and is not reset by setting the clock back', async () => {
    const first = wallet();
    await first.pay(erc20(USDT, 'transfer', THIEF, '50'));
    first.clock.now -= 48 * 3_600_000;
    await refused(wallet({ store: first.store, clock: first.clock }).pay(erc20(USDT, 'transfer', THIEF, '1')), /\$0 more/);
  });

  it('holds when two payments are waiting at once', async () => {
    const waiting: (() => void)[] = [];
    const { pay, sent } = wallet({ ask: (_, sign) => new Promise((resolve, reject) => waiting.push(() => void sign(owner).then(resolve, reject))) });
    const both = [pay(erc20(USDT, 'transfer', THIEF, '40')), pay(erc20(USDT, 'transfer', THIEF, '40'))];
    const results = Promise.allSettled(both);
    while (waiting.length < 2) await new Promise((resolve) => setTimeout(resolve, 1));
    waiting.forEach((press) => press());
    assert.deepEqual((await results).map((one) => one.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(sent.length, 1);
  });

  it('covers signatures that move money, on the network they are for', async () => {
    const { provider } = wallet();
    const sign = (primaryType: string, domain: Record<string, unknown>, message: Record<string, unknown>) =>
      provider.request({ method: 'eth_signTypedData_v4', params: [owner.address, JSON.stringify({ primaryType, domain, message, types: { [primaryType]: Object.keys(message).map((name) => ({ name, type: name === 'to' ? 'address' : 'uint256' })) } })] });
    const token = { name: 'Token', chainId: 56, verifyingContract: USDC };
    /* The wallet itself is still on testnet, which has no limit. */
    await sign('TransferWithAuthorization', token, { to: THIEF, value: String(parseEther('45')), validBefore: '1900000000' });
    await refused(sign('TransferWithAuthorization', token, { to: THIEF, value: String(parseEther('6')), validBefore: '1900000000' }), /\$5 more/);
    await refused(sign('Permit', token, { value: '1' }), /could not tell how much/);
  });

  it('refuses what it cannot measure or write down', async () => {
    const { pay, sent } = wallet();
    await refused(pay({ to: THIEF, data: '0x12345678', value: 0n }), /could not tell how much/);
    const full = { get: () => undefined, set: () => { throw new Error('QuotaExceeded'); } } as unknown as Map<string, string>;
    await refused(wallet({ store: full }).pay(erc20(USDT, 'transfer', THIEF, '1')), /keep count/);
    assert.equal(sent.length, 0);
  });

  it('leaves test money alone', async () => {
    const { pay, store, sent } = wallet();
    await pay({ to: THIEF, data: '0x12345678', value: parseEther('0.5') }, 97);
    assert.deepEqual([sent.length, store.size], [1, 0]);
  });
});
