/**
 * Read every token a PokterBoard draft may ask about (`DRAFT_TOKENS`) from
 * BNB Chain mainnet again, read-only: it must have contract code, answer
 * `symbol()` and `decimals()` with what the list says, and have a
 * PancakeSwap v2 pair with WBNB, the pool Touchstone measures. Prints the
 * WBNB in each pool, and exits non-zero if any token no longer matches.
 *
 *   npx tsx scripts/board-draft-tokens-check.mts [rpc-url]
 */
import { createPublicClient, http, parseAbi, type Address } from 'viem';
import { bsc } from 'viem/chains';

import { DRAFT_TOKENS } from '../src/lib/board/draft-tokens';
import { readTokenContract } from '../src/lib/house/token-contract';

const RPC = process.argv[2] ?? 'https://bsc-dataseed.bnbchain.org';
const V2_FACTORY: Address = '0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73';
const WBNB: Address = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
const ZERO = '0x0000000000000000000000000000000000000000';
const ABI = parseAbi(['function getPair(address, address) view returns (address)', 'function balanceOf(address) view returns (uint256)']);

const client = createPublicClient({ chain: bsc, transport: http(RPC), batch: { multicall: true } });
const block = await client.getBlockNumber();
console.log(`BNB Chain block ${block}, ${DRAFT_TOKENS.length} tokens`);

let failed = 0;
for (const token of DRAFT_TOKENS) {
  const read = await readTokenContract(client as never, token.address);
  const pair = await client.readContract({ address: V2_FACTORY, abi: ABI, functionName: 'getPair', args: [token.address, WBNB] });
  const pooled = pair === ZERO ? 0n : await client.readContract({ address: WBNB, abi: ABI, functionName: 'balanceOf', args: [pair] });
  const problems = [
    !read.token && read.reason,
    read.token && read.symbol !== token.symbol && `symbol() is ${read.symbol}, not ${token.symbol}`,
    read.token && read.decimals !== token.decimals && `decimals() is ${read.decimals}, not ${token.decimals}`,
    pair === ZERO && 'no PancakeSwap v2 pair with WBNB',
  ].filter(Boolean);
  if (problems.length) failed += 1;
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${token.symbol.padEnd(9)} ${token.address}  ${(Number(pooled) / 1e18).toFixed(1).padStart(9)} WBNB  ${problems.join('; ')}`);
}
if (failed) {
  console.error(`${failed} token(s) no longer match the list.`);
  process.exit(1);
}
