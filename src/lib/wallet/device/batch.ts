import { concatHex, encodeAbiParameters, encodeFunctionData, type Address, type Hex } from 'viem';

/*
 * Several calls in one transaction, from an ordinary address (EIP-7702).
 *
 * The first batch also points the address at MetaMask's stateless delegator,
 * whose code then runs as the address itself: it accepts calls from the
 * address and carries them out together or not at all. It keeps no state and
 * checks signatures against the address's own key, so it adds no new owner.
 * v1.3.0, the same address on BNB Chain and BNB Testnet, audited:
 * https://github.com/MetaMask/delegation-framework (documents/Deployments.md).
 */
export const DELEGATOR: Address = '0x63c0c19a282a1B52b07dD5a65b58948A07DAE32B';

/** What an address's code reads as once it points at the delegator. */
export const DELEGATED_CODE: Hex = concatHex(['0xef0100', DELEGATOR]);

/** What naming the delegator adds to a transaction, on top of the calls (EIP-7702's per-authorisation cost). */
export const DELEGATION_GAS = 25_000n;

/** ERC-7579: a batch that undoes itself when any call fails. */
const BATCH_OR_NOTHING: Hex = `0x01${'00'.repeat(31)}`;

export interface BatchCall {
  to: Address;
  data: Hex;
  value: bigint;
}

/** Where an address stands: it can batch as it is, after naming the delegator, or not without replacing somebody else's choice. */
export function batchStanding(code: Hex | undefined): 'ready' | 'needs-delegation' | 'other-code' {
  if (!code || code === '0x') return 'needs-delegation';
  return code.toLowerCase() === DELEGATED_CODE.toLowerCase() ? 'ready' : 'other-code';
}

export function encodeBatch(calls: readonly BatchCall[]): Hex {
  const executions = encodeAbiParameters(
    [{ type: 'tuple[]', components: [{ name: 'target', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'callData', type: 'bytes' }] }],
    [calls.map((call) => ({ target: call.to, value: call.value, callData: call.data }))],
  );
  return encodeFunctionData({
    abi: [{ type: 'function', name: 'execute', stateMutability: 'payable', inputs: [{ name: 'mode', type: 'bytes32' }, { name: 'executionCalldata', type: 'bytes' }], outputs: [] }],
    functionName: 'execute',
    args: [BATCH_OR_NOTHING, executions],
  });
}
