import { parseAbi, type Address, type PublicClient } from 'viem';

import { contractAnswered } from '@/lib/chain/read-failure';

import { isDelegatedWallet } from './agents/touchstone-math';

const ERC20 = parseAbi(['function decimals() view returns (uint8)', 'function symbol() view returns (string)']);

/** What an address is, as far as deciding whether there is a token there to check. */
export type TokenContractRead =
  | { token: true; symbol: string; decimals: number }
  | { token: false; reason: string };

export type TokenContractReader = Pick<PublicClient, 'getCode' | 'readContract'>;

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
