import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encodeFunctionData, erc20Abi, maxUint256, parseAbi, parseUnits, stringToHex, type Address } from 'viem';

import { describeCalls, describeMessage, describeTypedData, type KnownContracts } from '../src/lib/wallet/device/describe';

const at: KnownContracts = {
  commerce: '0xa206c0517B6371C6638CD9e4a42Cc9f02A33B0DE',
  router: '0xD7d36D66d2F1B608A0F943f722D27e3744f66F25',
  policy: '0xd6a4217588F6B1F5657a92A3e94E6422aD771cEA',
  registry: '0x8004A818BFB912233c491871b3d84c89A494BD9e',
  reviews: '0x8004B663056A597Dffe9eCcC1965A193B7388713',
  swap: '0x1b81D678ffb9C0263b24A97847620C99d213eB14',
};
const USDT: Address = '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd';
const AGENT: Address = '0x93847647d7eb72a69E162117df6a8697dF53EDda';
const price = parseUnits('0.1', 18);
const JOB = parseAbi([
  'function createJobWithToken(address provider, address evaluator, uint256 expiredAt, string description, address hook, address paymentToken)',
  'function setBudget(uint256 jobId, uint256 budget, bytes data)',
  'function fund(uint256 jobId, uint256 budget, bytes data)',
  'function claimRefund(uint256 jobId)',
]);
const approve = (spender: Address, amount: bigint) => ({ to: USDT, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, amount] }) });
const job = (functionName: 'setBudget' | 'fund') => ({ to: at.commerce, value: 0n, data: encodeFunctionData({ abi: JOB, functionName, args: [7n, price, '0x'] }) });

describe('what the approval screen says', () => {
  it('leads a whole hire with what is paid', () => {
    const hire = [
      { to: at.commerce, value: 0n, data: encodeFunctionData({ abi: JOB, functionName: 'createJobWithToken', args: [AGENT, at.router, 1n, 'brief', at.router, USDT] }) },
      { to: at.router, value: 0n, data: encodeFunctionData({ abi: parseAbi(['function registerJob(uint256 jobId, address policy)']), args: [7n, at.policy] }) },
      job('setBudget'),
      approve(at.commerce, price),
      job('fund'),
    ];
    const said = describeCalls(hire, 97, at);
    assert.equal(said.title, 'Pay 0.1 USDT into the escrow');
    assert.equal(said.known, true);
    assert.match(said.lines[0], /job #7\. If nothing is delivered by the deadline, you can take it back\./);
    assert.ok(said.lines.includes('Let the escrow take 0.1 USDT.'));
  });

  it('names the money of a lone payment only when its token is known', () => {
    assert.equal(describeCalls([job('fund')], 97, at, USDT).title, 'Pay 0.1 USDT into the escrow');
    assert.equal(describeCalls([job('fund')], 97, at).title, 'Pay the agreed price into the escrow');
  });

  it('says an approval is exact, and warns when it has no limit or goes to a stranger', () => {
    assert.deepEqual(describeCalls([approve(at.commerce, price)], 97, at), { title: 'Let the escrow take 0.1 USDT', lines: ['Exactly this much, and no more.'], known: true });
    assert.equal(describeCalls([approve(at.commerce, maxUint256)], 97, at).known, false);
    assert.match(describeCalls([approve(at.commerce, maxUint256)], 97, at).title, /any amount of USDT/);
    assert.equal(describeCalls([approve(AGENT, price)], 97, at).known, false);
    assert.equal(describeCalls([approve(at.commerce, 0n)], 97, at).title, 'Stop the escrow taking USDT');
  });

  it('does not recognise a contract, a call or a token Pokter never uses', () => {
    for (const call of [
      { to: AGENT, value: 0n, data: '0x12345678' as const },
      { to: at.commerce, value: 0n, data: '0x12345678' as const },
      { to: AGENT, value: 0n, data: approve(at.commerce, price).data },
    ]) {
      const said = describeCalls([call], 97, at);
      assert.equal(said.known, false);
      assert.match(said.lines[0], /does not recognise/);
    }
    // One stranger among known steps is enough to warn about them all.
    assert.equal(describeCalls([approve(at.commerce, price), { to: AGENT, value: 0n, data: '0x12345678' }], 97, at).known, false);
  });

  it('says when a call takes the network’s coin with it', () => {
    const refund = { to: at.commerce, value: parseUnits('1', 18), data: encodeFunctionData({ abi: JOB, functionName: 'claimRefund', args: [7n] }) };
    assert.equal(describeCalls([{ ...refund, value: 0n }], 97, at).known, true);
    const said = describeCalls([refund], 97, at);
    assert.equal(said.known, false);
    assert.ok(said.lines.includes('It takes 1 tBNB with it.'));
    assert.equal(describeCalls([{ to: AGENT, value: parseUnits('0.2', 18), data: '0x' }], 97, at).title, 'Send 0.2 tBNB to 0x9384…EDda');
  });

  it('shows a message as its own words', () => {
    assert.deepEqual(describeMessage(stringToHex('Pokter: sign in')).lines, ['Pokter: sign in']);
  });

  it('says a payment signature is a payment', () => {
    const said = describeTypedData({ primaryType: 'TransferWithAuthorization', domain: { name: 'USDT', chainId: 97, verifyingContract: USDT }, message: { to: AGENT, value: price.toString(), validBefore: '1798761600' } }, 97);
    assert.equal(said.title, 'Pay 0.1 USDT to 0x9384…EDda');
    assert.match(said.lines[0], /Signing this is the payment/);
  });

  it('calls no other app’s typed data safe', () => {
    for (const typed of [
      { primaryType: 'Permit', domain: { name: 'USDT', chainId: 97 }, message: { spender: AGENT } },
      { primaryType: 'OrderComponents', domain: { name: 'Seaport', chainId: 97 }, message: {} },
      { message: {} },
    ]) {
      assert.equal(describeTypedData(typed, 97).known, false);
    }
    assert.equal(describeTypedData({ primaryType: 'WithdrawRequest', domain: { name: 'Pokter', chainId: 97 }, message: { action: 'Withdraw my request on Pokter. This moves no money.' } }, 97).known, true);
  });
});
