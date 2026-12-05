import 'server-only';

import { parseAbi, type Address } from 'viem';

import { venusClient, VENUS_COMPTROLLER } from '@/lib/assay/venus';
import type { PositionKind } from '@/lib/board/drafts';

import { FARM, POSITION_MANAGER } from './agents/centreline';

const COMPTROLLER = parseAbi(['function getAssetsIn(address) view returns (address[])']);
const VTOKEN = parseAbi(['function getAccountSnapshot(address) view returns (uint256, uint256, uint256, uint256)']);
const NFT = parseAbi(['function balanceOf(address) view returns (uint256)']);

/**
 * Whether a wallet on BNB Chain mainnet holds the position a Brinkwatch or
 * Centreline answer reads: a Venus Core Pool market it has entered with a
 * balance or a debt, or a PancakeSwap v3 position in the wallet or staked
 * in the farm. A request about a position that is not there would be paid
 * for and answered with "no position", so neither agent is offered without
 * one. Throws when the chain could not be read.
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
  const [held, staked] = await Promise.all([
    client.readContract({ address: POSITION_MANAGER, abi: NFT, functionName: 'balanceOf', args: [wallet] }),
    client.readContract({ address: FARM, abi: NFT, functionName: 'balanceOf', args: [wallet] }),
  ]);
  return held > 0n || staked > 0n;
}
