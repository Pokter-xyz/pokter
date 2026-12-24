import 'server-only';

import { parseAbi, type Address } from 'viem';

import { venusClient, VENUS_COMPTROLLER } from '@/lib/assay/venus';
import type { PositionKind } from '@/lib/board/drafts';

import { hasOpenPosition } from './agents/centreline';

const COMPTROLLER = parseAbi(['function getAssetsIn(address) view returns (address[])']);
const VTOKEN = parseAbi(['function getAccountSnapshot(address) view returns (uint256, uint256, uint256, uint256)']);

/**
 * Whether a wallet on BNB Chain mainnet holds the position a Brinkwatch or
 * Centreline answer reads: a Venus Core Pool market it has entered with a
 * balance or a debt, or an open PancakeSwap v3 position in the wallet or
 * staked in the farm. A request about a position that is not there would be
 * paid for and answered with "no position", so neither agent is offered
 * without one. Throws when the chain could not be read.
 */
export async function hasMainnetPosition(kind: PositionKind, wallet: Address): Promise<boolean> {
  const client = venusClient();
  if (kind === 'venus') {
    const markets = await client.readContract({ address: VENUS_COMPTROLLER, abi: COMPTROLLER, functionName: 'getAssetsIn', args: [wallet] });
    for (const market of markets) {
      const [error, supplied, borrowed] = await client.readContract({ address: market, abi: VTOKEN, functionName: 'getAccountSnapshot', args: [wallet] });
      if (error === 0n && (supplied > 0n || borrowed > 0n)) return true;
    }
    return false;
  }
  return hasOpenPosition(client, wallet);
}
