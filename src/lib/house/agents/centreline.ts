import { getAddress, parseAbi, type Address } from 'viem';

import { settledBlockNumber, venusClient } from '@/lib/assay/venus';
import { answerOr } from '@/lib/chain/read-failure';

import type { HouseAgentDefinition } from '../types';
import { positionReport, readCentrelineBrief, reportScope, type PositionInput } from './centreline-math';

export const POSITION_MANAGER: Address = '0x46A15B0b27311cedF172AB29E4f4766fbE7F4364';
export const FARM: Address = '0x556B9306565093C855AEA9AE92A594704c2Cd59e';
const FACTORY: Address = '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865';
/** How many positions one report lists, open ones first. */
const MAX_LISTED = 20;
/**
 * How many positions are looked through for open ones, in the wallet and
 * again in the farm. A withdrawn position is rarely burned, so an active
 * provider holds far more closed ones than open; past this a wallet is a
 * bot's, or a burn address with tens of thousands.
 */
export const MAX_LOOKED = 500;
/** Calldata bytes in one multicall: a full look-through is about a dozen requests rather than one for every few positions. */
const MULTICALL_BYTES = 8_192;
const MAX128 = 2n ** 128n - 1n;

const NFT = parseAbi(['function balanceOf(address) view returns (uint256)', 'function tokenOfOwnerByIndex(address,uint256) view returns (uint256)']);
const MANAGER = parseAbi([
  'function positions(uint256) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)',
  'function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max)) returns (uint256 amount0, uint256 amount1)',
]);
const POOL_FACTORY = parseAbi(['function getPool(address,address,uint24) view returns (address)']);
const POOL = parseAbi(['function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16, uint16, uint16, uint32, bool)']);
const ERC20 = parseAbi(['function symbol() view returns (string)', 'function decimals() view returns (uint8)']);

type Client = ReturnType<typeof venusClient>;

/** How many positions the wallet or the farm holds for this owner, and the last of them listed, where the recent ones are. */
async function lastListed(client: Client, holder: Address, owner: Address, block?: bigint): Promise<{ held: number; ids: readonly bigint[] }> {
  const held = Number(await client.readContract({ address: holder, abi: NFT, functionName: 'balanceOf', args: [owner], blockNumber: block }));
  const looked = Math.min(held, MAX_LOOKED);
  const ids = await client.multicall({
    allowFailure: false,
    batchSize: MULTICALL_BYTES,
    blockNumber: block,
    contracts: Array.from({ length: looked }, (_, i) => ({ address: holder, abi: NFT, functionName: 'tokenOfOwnerByIndex', args: [owner, BigInt(held - looked + i)] }) as const),
  });
  return { held, ids };
}

/**
 * A wallet's positions, its own and those staked in the farm: how many it
 * holds, and those looked at, open ones first and the newest of each
 * first. Throws when the chain could not be read, so an unread wallet is
 * never reported as an empty one.
 */
export async function lookThrough(client: Client, owner: Address, block?: bigint) {
  const [wallet, farm] = await Promise.all([lastListed(client, POSITION_MANAGER, owner, block), lastListed(client, FARM, owner, block)]);
  const ids = [...wallet.ids.map((id) => ({ id, staked: false })), ...farm.ids.map((id) => ({ id, staked: true }))];
  const stored = await client.multicall({
    allowFailure: false,
    batchSize: MULTICALL_BYTES,
    blockNumber: block,
    contracts: ids.map(({ id }) => ({ address: POSITION_MANAGER, abi: MANAGER, functionName: 'positions', args: [id] }) as const),
  });
  const looked = ids.map((position, i) => ({ ...position, stored: stored[i], open: stored[i][7] > 0n }));
  looked.sort((a, b) => Number(b.open) - Number(a.open) || (a.id < b.id ? 1 : -1));
  return { held: wallet.held + farm.held, looked };
}

/**
 * Whether a report on this wallet would have an open position in it, found
 * the way the report finds them. A withdrawn position stays in the wallet
 * with no liquidity, so holding one is not enough. Read at the newest
 * block, since a yes or no is not reported with the block it came from.
 */
export async function hasOpenPosition(client: Client, owner: Address): Promise<boolean> {
  const { looked } = await lookThrough(client, owner);
  return looked.some(({ open }) => open);
}

const tokenInfo = new Map<string, { symbol: string; decimals: number }>();
async function token(client: Client, address: Address) {
  const known = tokenInfo.get(address);
  if (known) return known;
  const [symbol, decimals] = await Promise.all([
    answerOr(client.readContract({ address, abi: ERC20, functionName: 'symbol' }), address.slice(0, 8)),
    answerOr(client.readContract({ address, abi: ERC20, functionName: 'decimals' }), 18),
  ]);
  const info = { symbol: String(symbol), decimals: Number(decimals) };
  tokenInfo.set(address, info);
  return info;
}

/**
 * Uncollected fees, by simulating `collect` as the NFT's holder (the wallet,
 * or the farm for a staked position). An eth_call: nothing is collected.
 */
async function uncollected(client: Client, id: bigint, holder: Address, block: bigint): Promise<{ raw0: number; raw1: number } | null> {
  try {
    const { result } = await client.simulateContract({ account: holder, address: POSITION_MANAGER, abi: MANAGER, functionName: 'collect', args: [{ tokenId: id, recipient: holder, amount0Max: MAX128, amount1Max: MAX128 }], blockNumber: block });
    return { raw0: Number(result[0]), raw1: Number(result[1]) };
  } catch {
    return null;
  }
}

export const centreline: HouseAgentDefinition = {
  slug: 'centreline',
  name: 'Centreline by Pokter',
  version: '1.0.0',
  category: 'rebalancing',
  description:
    'Rebalancing for PancakeSwap v3 liquidity on BNB Chain. Checks the positions a wallet holds, in the wallet or staked in the PancakeSwap farm: whether each is in range and earning, how far price must move to re-enter, what it holds and is worth, its uncollected fees, and a re-centre plan (same-width range on today’s price, the split it needs and the swap to get there). Needs the wallet address. Read-only: it never signs or moves funds.',
  priceU: 0.1,
  skill: {
    id: 'lp_range_check',
    name: 'PancakeSwap v3 range check and re-centre plan',
    description:
      'Give a BNB Chain wallet address. Returns each v3 position with its range, current price, in or out of range, holdings and value, uncollected fees, and a re-centre plan, with the block it was read at. Lists up to 20 positions, open ones first.',
    examples: [
      'PancakeSwap V3 range check and re-centre plan for the positions of 0x306A785375989685DE4ec9a75261959773D6DF9d',
      'PancakeSwap V3 range check and re-centre plan for the positions of 0x…',
      'Are the LP positions of 0x… still in range?',
      'Check my PancakeSwap v3 positions: 0x…',
    ],
    tags: ['pancakeswap', 'liquidity', 'rebalancing', 'bnb-chain'],
  },
  deliverables: 'The wallet’s PancakeSwap v3 positions, up to 20 with open ones first: range, in or out, distance to re-enter, holdings and value, uncollected fees, and a same-width re-centre plan.',
  qualityStandards: 'Positions, pool prices and fees read from PancakeSwap v3 contracts on BNB Chain mainnet at a stated block.',
  check(brief) {
    return readCentrelineBrief(brief).account ? null : { error: 'The brief names no wallet address', need: 'Include the BNB Chain wallet whose positions to check, e.g. "range check for 0x1234…abcd"' };
  },
  async run(brief) {
    const { account } = readCentrelineBrief(brief);
    if (!account) return { ok: false, error: 'The brief names no wallet address', need: 'Include the wallet to check' };
    const owner = getAddress(account) as Address;
    const client = venusClient();
    const block = await settledBlockNumber(client);
    const [{ held, looked }, header] = await Promise.all([lookThrough(client, owner, block), client.getBlock({ blockNumber: block })]);
    const positions = await Promise.all(
      looked.slice(0, MAX_LISTED).map(async ({ id, staked, stored: p }) => {
        const [token0, token1, fee, tickLower, tickUpper, liquidity] = [p[2], p[3], Number(p[4]), Number(p[5]), Number(p[6]), p[7]];
        const pool = await client.readContract({ address: FACTORY, abi: POOL_FACTORY, functionName: 'getPool', args: [token0, token1, p[4]], blockNumber: block });
        const [slot0, t0, t1, fees] = await Promise.all([
          client.readContract({ address: pool, abi: POOL, functionName: 'slot0', blockNumber: block }),
          token(client, token0),
          token(client, token1),
          liquidity > 0n || p[10] > 0n || p[11] > 0n ? uncollected(client, id, staked ? FARM : owner, block) : Promise.resolve({ raw0: 0, raw1: 0 }),
        ]);
        const input: PositionInput = {
          id: id.toString(), staked,
          symbol0: t0.symbol, symbol1: t1.symbol, decimals0: t0.decimals, decimals1: t1.decimals,
          fee, tickLower, tickUpper,
          liquidity: Number(liquidity),
          tick: Number(slot0[1]),
          sqrtPrice: Number(slot0[0]) / 2 ** 96,
          feesRaw0: fees?.raw0 ?? null,
          feesRaw1: fees?.raw1 ?? null,
        };
        return positionReport(input);
      }),
    );
    const { summary, note } = reportScope({
      held,
      looked: looked.length,
      open: looked.filter(({ open }) => open).length,
      listed: positions.length,
      inRange: positions.filter((p) => p.status === 'in-range').length,
      outOfRange: positions.filter((p) => p.status === 'out-of-range').length,
    });
    return {
      ok: true,
      content: {
        account: owner,
        protocol: 'PancakeSwap v3, BNB Smart Chain mainnet',
        as_of: { block: block.toString(), time: new Date(Number(header.timestamp) * 1000).toISOString() },
        summary,
        positions,
        sources: [
          `PancakeSwap v3 position manager ${POSITION_MANAGER} and farm ${FARM} at block ${block}`,
          'Pool prices from each pool’s slot0; uncollected fees by simulating collect as the position’s holder (nothing was collected).',
        ],
        ...(note ? { note } : {}),
      },
    };
  },
};
