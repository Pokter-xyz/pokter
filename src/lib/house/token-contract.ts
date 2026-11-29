import { parseAbi, type Address, type PublicClient } from 'viem';

import { isDelegatedWallet } from './agents/touchstone-math';

const ERC20 = parseAbi(['function decimals() view returns (uint8)', 'function symbol() view returns (string)']);

/** What an address is, as far as deciding whether there is a token there to check. */
export type TokenContractRead =
  | { token: true; symbol: string; decimals: number }
  | { token: false; reason: string };

export type TokenContractReader = Pick<PublicClient, 'getCode' | 'readContract'>;

const CONTRACT_ANSWERS = new Set([
  'ContractFunctionRevertedError',
  'ContractFunctionZeroDataError',
  'AbiDecodingZeroDataError',
  'AbiDecodingDataSizeTooSmallError',
  'PositionOutOfBoundsError',
]);

/**
 * Whether the contract answered the call itself, rather than the call
 * never completing.
 *
 * A revert, an empty return from an address whose code has no such
 * function, or a return that does not decode as the declared type are all
 * the contract's own answer: it is not an ERC-20, or not a standard one.
 * Anything else (a timeout, a node refusing, an error shape nobody
 * anticipated) says nothing about the address, so the caller is told the
 * chain could not be read and may try again later, rather than told the
 * token is not one. The same split `registryOwnerRead` makes.
 *
 * By name along the cause chain rather than `instanceof`: viem's errors
 * set their names, and a class check fails whenever two copies of viem are
 * loaded (its ESM and CommonJS builds side by side), which would turn every
 * revert into "the chain could not be read".
 */
function contractAnswered(error: unknown): boolean {
  for (let e: unknown = error, depth = 0; e instanceof Error && depth < 10; e = e.cause, depth++) {
    if (CONTRACT_ANSWERS.has(e.name)) return true;
  }
  return false;
}

/**
 * Whether an address on BNB Chain is an ERC-20 token: it has contract code
 * (not a wallet, and not a wallet delegating to code under EIP-7702) and
 * answers `decimals()` and `symbol()`.
 *
 * Throws when the chain could not be read, so a node having a bad minute is
 * never recorded as "not a token".
 */
export async function readTokenContract(client: TokenContractReader, address: Address): Promise<TokenContractRead> {
  const code = await client.getCode({ address });
  if (!code || code === '0x') return { token: false, reason: 'it has no contract code on BNB Chain, so it is a wallet or an unused address, not a token' };
  if (isDelegatedWallet(code)) return { token: false, reason: 'it is a wallet (its code is an EIP-7702 delegation), not a token' };
  const read = async <T>(functionName: 'decimals' | 'symbol'): Promise<{ ok: true; value: T } | { ok: false }> => {
    try {
      return { ok: true, value: (await client.readContract({ address, abi: ERC20, functionName })) as T };
    } catch (error) {
      if (contractAnswered(error)) return { ok: false };
      throw error;
    }
  };
  const [decimals, symbol] = await Promise.all([read<number>('decimals'), read<string>('symbol')]);
  if (!decimals.ok || !symbol.ok) {
    const missing = [!decimals.ok && 'decimals()', !symbol.ok && 'symbol()'].filter(Boolean).join(' or ');
    return { token: false, reason: `it is a contract that does not answer ${missing}, so it is not an ERC-20 token` };
  }
  return { token: true, symbol: symbol.value, decimals: Number(decimals.value) };
}
