import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { BaseError, keccak256, parseTransaction, recoverMessageAddress, recoverTransactionAddress, stringToHex, type Hex } from 'viem';
import { recoverAuthorizationAddress } from 'viem/utils';
import { privateKeyToAccount } from 'viem/accounts';

import { approve, askToSign, refuse, showRequestsOn, waitingRequest, type SignRequest } from '../src/lib/wallet/device/approvals';
import { batchStanding, DELEGATED_CODE, DELEGATOR } from '../src/lib/wallet/device/batch';
import { nothingWasSent } from '../src/lib/wallet/device/errors';
import { createDeviceProvider } from '../src/lib/wallet/device/provider';
import type { KnownContracts } from '../src/lib/wallet/device/describe';
import { spendingLimits } from '../src/lib/wallet/device/spending';

const owner = privateKeyToAccount(`0x${'11'.repeat(32)}`);
const stranger = privateKeyToAccount(`0x${'22'.repeat(32)}`);
const CONTRACTS: KnownContracts = {
  commerce: '0xa206c0517B6371C6638CD9e4a42Cc9f02A33B0DE',
  router: '0xD7d36D66d2F1B608A0F943f722D27e3744f66F25',
  policy: '0xd6a4217588F6B1F5657a92A3e94E6422aD771cEA',
  registry: '0x8004A818BFB912233c491871b3d84c89A494BD9e',
  reviews: '0x8004B663056A597Dffe9eCcC1965A193B7388713',
  swap: '0x1b81D678ffb9C0263b24A97847620C99d213eB14',
};
const TO = '0x93847647d7eb72a69E162117df6a8697dF53EDda';

/** A node that keeps what it is sent. */
function node(over: Record<string, unknown> = {}) {
  const sent: Hex[] = [];
  return {
    sent,
    client: {
      getCode: async () => undefined,
      estimateGas: async () => 100_000n,
      getGasPrice: async () => 50_000_000n,
      getBalance: async () => 10n ** 17n,
      getTransactionCount: async () => 4,
      sendRawTransaction: async ({ serializedTransaction }: { serializedTransaction: Hex }) => {
        sent.push(serializedTransaction);
        return keccak256(serializedTransaction);
      },
      getTransaction: async () => { throw new Error('not found'); },
      getTransactionReceipt: async () => ({ transactionHash: '0x1', blockHash: '0x2', blockNumber: 1n, gasUsed: 1n, status: 'success', logs: [] }),
      ...over,
    },
  };
}

function wallet(over: Record<string, unknown> = {}, signer = owner) {
  const asked: SignRequest[] = [];
  const network = node(over);
  const provider = createDeviceProvider({
    address: () => owner.address,
    ask: async (request, sign) => {
      asked.push(request);
      return sign(signer);
    },
    client: () => network.client as never,
    chains: [97],
    jobToken: async () => null,
    contracts: () => CONTRACTS,
    limits: spendingLimits(() => { throw new Error('testnet keeps no count'); }),
  });
  return { provider, asked, sent: network.sent };
}

const call = { to: TO, data: '0x1234', value: '0x0' };
const batch = (calls: unknown[]) => ({ method: 'wallet_sendCalls', params: [{ version: '2.0.0', chainId: '0x61', from: owner.address, atomicRequired: true, calls }] });

describe('the passkey wallet as a provider', () => {
  it('says nothing was sent when it stops before the network has the transaction, and never once the network may', async () => {
    const pay = { method: 'eth_sendTransaction', params: [{ from: owner.address, ...call }] };
    const stops = async (over: Record<string, unknown>, method: { method: string; params: unknown[] } = pay) => {
      const { provider, sent } = wallet(over);
      const error = await provider.request(method).then(() => assert.fail('it went through'), (reason: unknown) => reason as Error);
      return { sent: sent.length, safe: nothingWasSent(error), wrapped: nothingWasSent(new Error('the page could not pay', { cause: error })), message: error.message };
    };
    const refused = await stops({ estimateGas: async () => { throw new BaseError('Execution reverted with reason: custom error 0xf7a0748c.'); } }, batch([call, call]));
    assert.deepEqual([refused.sent, refused.safe, refused.wrapped], [0, true, true]);
    assert.match(refused.message, /The contract would refuse this right now, so nothing was sent and no fee was spent/);
    const offline = await stops({ getGasPrice: async () => { throw new Error('fetch failed'); } });
    assert.deepEqual([offline.sent, offline.safe], [0, true]);
    assert.match(offline.message, /could not reach the network, so nothing was sent/);
    const lost = await stops({ sendRawTransaction: async () => { throw new Error('timeout'); } });
    assert.deepEqual([lost.safe, lost.wrapped], [false, false]);
  });

  it('sends one call as one signed transaction, with headroom over the estimate', async () => {
    const { provider, asked, sent } = wallet();
    const hash = await provider.request({ method: 'eth_sendTransaction', params: [{ from: owner.address, ...call }] });
    const tx = parseTransaction(sent[0]);
    assert.equal(hash, keccak256(sent[0]));
    assert.deepEqual([tx.type, tx.chainId, tx.nonce, tx.gas, tx.to?.toLowerCase()], ['eip1559', 97, 4, 130_000n, TO.toLowerCase()]);
    assert.equal(await recoverTransactionAddress({ serializedTransaction: sent[0] as never }), owner.address);
    assert.equal((asked[0] as { feeWei: bigint }).feeWei, 130_000n * 50_000_000n);
  });

  it('sends a whole hire as one transaction to itself, naming the batch contract the first time', async () => {
    const { provider, sent } = wallet();
    const { id } = (await provider.request(batch([call, call]))) as { id: Hex };
    const tx = parseTransaction(sent[0]) as unknown as { type: string; to: string; nonce: number; authorizationList: { address: Hex; chainId: number; nonce: number; r: Hex; s: Hex; yParity: number }[] };
    assert.equal(id, keccak256(sent[0]));
    assert.equal(tx.type, 'eip7702');
    assert.equal(tx.to.toLowerCase(), owner.address.toLowerCase());
    const [named] = tx.authorizationList;
    // The transaction itself uses the first nonce, so the authorisation takes the next, and only on this network.
    assert.deepEqual([named.address.toLowerCase(), named.chainId, named.nonce], [DELEGATOR.toLowerCase(), 97, tx.nonce + 1]);
    assert.equal(await recoverAuthorizationAddress({ authorization: named }), owner.address);
  });

  it('names nothing once the address already batches', async () => {
    const { provider, sent } = wallet({ getCode: async () => DELEGATED_CODE });
    await provider.request(batch([call, call]));
    assert.equal(parseTransaction(sent[0]).type, 'eip1559');
  });

  it('will not replace other wallet code on the address, and says it cannot batch', async () => {
    const { provider, asked } = wallet({ getCode: async () => `0xef0100${'ab'.repeat(20)}` });
    assert.deepEqual(await provider.request({ method: 'wallet_getCapabilities', params: [owner.address] }), { '0x61': { atomic: { status: 'unsupported' } } });
    await assert.rejects(provider.request(batch([call, call])), /other wallet code/);
    assert.equal(asked.length, 0);
    assert.equal(batchStanding('0x'), 'needs-delegation');
  });

  it('checks a batch again after approval, before paying a fee for one that would fail', async () => {
    let estimates = 0;
    const { provider, sent } = wallet({ estimateGas: async () => { if (++estimates > 1) throw new Error('reverted'); return 100_000n; } });
    await assert.rejects(provider.request(batch([call, call])), /was not sent\. Nothing moved/);
    assert.equal(sent.length, 0);
  });

  it('believes the network over a node that refuses what another node took', async () => {
    const refusing = { sendRawTransaction: async () => { throw new Error('already known'); } };
    const known = wallet({ ...refusing, getTransaction: async () => ({}) });
    assert.match(String(await known.provider.request({ method: 'eth_sendTransaction', params: [{ from: owner.address, ...call }] })), /^0x[0-9a-f]{64}$/);
    const lost = wallet(refusing);
    await assert.rejects(lost.provider.request({ method: 'eth_sendTransaction', params: [{ from: owner.address, ...call }] }), /already known/);
  });

  it('refuses requests for another wallet, another network, or a method it does not have', async () => {
    const { provider, asked } = wallet();
    await assert.rejects(provider.request({ method: 'eth_sendTransaction', params: [{ from: stranger.address, ...call }] }), /different wallet/);
    await assert.rejects(provider.request({ method: 'personal_sign', params: ['0x00', stranger.address] }), /different wallet/);
    await assert.rejects(provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x38' }] }), { code: 4902 });
    await assert.rejects(provider.request({ method: 'eth_signTypedData_v4', params: [owner.address, JSON.stringify({ domain: { chainId: 56 }, types: {}, primaryType: 'X', message: {} })] }), /network this passkey wallet does not work on/);
    await assert.rejects(provider.request({ method: 'eth_sign', params: [owner.address, '0x00'] }), { code: 4200 });
    await assert.rejects(provider.request({ method: 'eth_sendTransaction', params: [{ from: owner.address, data: '0x60' }] }), /does not deploy contracts/);
    assert.equal(asked.length, 0);
    assert.equal(await provider.request({ method: 'eth_chainId' }), '0x61');
  });

  it('signs messages an ordinary wallet’s signature check accepts', async () => {
    const { provider } = wallet();
    const signature = (await provider.request({ method: 'personal_sign', params: [stringToHex('hello'), owner.address] })) as Hex;
    assert.equal(await recoverMessageAddress({ message: 'hello', signature }), owner.address);
  });

  it('follows a batch by its transaction', async () => {
    const found = wallet();
    assert.equal(((await found.provider.request({ method: 'wallet_getCallsStatus', params: ['0xabc'] })) as { status: number }).status, 200);
    const waiting = wallet({ getTransactionReceipt: async () => { throw new Error('none yet'); } });
    assert.equal(((await waiting.provider.request({ method: 'wallet_getCallsStatus', params: ['0xabc'] })) as { status: number }).status, 100);
  });
});

describe('approving a request', () => {
  let leave = () => {};
  beforeEach(() => leave());
  const request: SignRequest = { kind: 'message', chainId: 97, message: '0x' };

  it('is refused when no screen is there to show it', async () => {
    leave = () => {};
    await assert.rejects(askToSign(request, async () => 'signed'), /cannot ask for approval on this page/);
  });

  it('signs only after the passkey opens, and survives a prompt that was closed', async () => {
    leave = showRequestsOn(() => {});
    let signed = 0;
    const result = askToSign(request, async (account) => { signed += 1; return account.address; });
    const { id } = waitingRequest()!;
    await assert.rejects(approve(id, async () => { throw new Error('closed'); }), /closed/);
    assert.equal(signed, 0);
    assert.equal(waitingRequest()?.id, id, 'still there to try again');
    await approve(id, async () => owner);
    assert.equal(await result, owner.address);
    assert.equal(waitingRequest(), null);
  });

  it('never signs a request cancelled while the passkey was open', async () => {
    leave = showRequestsOn(() => {});
    let signed = 0;
    const result = askToSign(request, async () => { signed += 1; });
    const { id } = waitingRequest()!;
    const refused = assert.rejects(result, { code: 4001 });
    await approve(id, async () => { refuse(id); return owner; });
    await refused;
    assert.equal(signed, 0);
  });

  it('shows on one screen only, and moves to the next when that one goes', async () => {
    const seen: Record<string, number | null> = {};
    const closeHeader = showRequestsOn((waiting) => { seen.header = waiting?.id ?? null; });
    leave = showRequestsOn((waiting) => { seen.page = waiting?.id ?? null; });
    const refused = assert.rejects(askToSign(request, async () => 'signed'), { code: 4001 });
    const { id } = waitingRequest()!;
    assert.deepEqual(seen, { header: id, page: null });
    closeHeader();
    assert.equal(seen.page, id);
    refuse(id);
    await refused;
    assert.equal(seen.page, null);
  });

  it('refuses what is waiting when the screen goes away', async () => {
    const gone = showRequestsOn(() => {});
    leave = () => {};
    const refused = assert.rejects(askToSign(request, async () => 'signed'), { code: 4001 });
    gone();
    await refused;
    assert.equal(waitingRequest(), null);
  });
});
