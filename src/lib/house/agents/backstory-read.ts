import { parseAbi, type Address, type PublicClient } from 'viem';

import { settledBlockNumber } from '@/lib/assay/venus';

import { readTokenContract } from '../token-contract';
import type { BackstoryFacts, Holder } from './backstory-report';
import { clean, onPancakeList, onTrustWalletList, readHolderList, readNamesakes, readPools, readSource, type Fetcher } from './backstory-sources';
import { isDelegatedWallet } from './touchstone-math';

const ERC20 = parseAbi(['function name() view returns (string)', 'function totalSupply() view returns (uint256)', 'function balanceOf(address) view returns (uint256)']);

/** Nobody holds the keys to these. */
const BURN = new Set(['0x0000000000000000000000000000000000000000', '0x0000000000000000000000000000000000000001', '0x000000000000000000000000000000000000dead']);

export type BackstoryClient = Pick<PublicClient, 'getBlockNumber' | 'getBlock' | 'getCode' | 'readContract'>;

export type BackstoryRead =
  | { ok: true; facts: BackstoryFacts; asOf: { block: string; time: string } }
  | { ok: false; error: string; need: string };

const orNull = <T>(work: Promise<T>): Promise<T | null> => work.catch(() => null);

/**
 * Everything Backstory reports about one token, read together.
 *
 * The sources say which addresses matter; the chain says what they hold.
 * Without the holder list or the pools there is no report worth paying for,
 * so nothing is delivered; any other source that fails leaves its part
 * unknown.
 */
export async function readBackstory(token: Address, client: BackstoryClient, { fetcher = fetch, now = new Date() }: { fetcher?: Fetcher; now?: Date } = {}): Promise<BackstoryRead> {
  const contract = await readTokenContract(client as PublicClient, token);
  if (!contract.token) return { ok: false, error: `There is no token at ${token}: ${contract.reason}`, need: 'Give the address of a BNB Chain token' };
  const symbol = clean(contract.symbol, 24);
  const block = await settledBlockNumber(client);
  const read = <T>(functionName: 'name' | 'totalSupply' | 'balanceOf', args: readonly unknown[] = []) => client.readContract({ address: token, abi: ERC20, functionName, args: args as never, blockNumber: block }) as Promise<T>;

  const [header, supply, name, source, held, trade, namesakes, pancakeswap, trustwallet] = await Promise.all([
    client.getBlock({ blockNumber: block }),
    read<bigint>('totalSupply'),
    orNull(read<string>('name')),
    orNull(readSource(token, fetcher)),
    orNull(readHolderList(token, fetcher)),
    orNull(readPools(token, fetcher)),
    // Its search refuses a single character.
    symbol && symbol.length > 1 ? orNull(readNamesakes(token, symbol, fetcher)) : null,
    orNull(onPancakeList(token, fetcher)),
    orNull(onTrustWalletList(token, fetcher)),
  ]);
  // Who holds it and where it trades are what the report is for.
  if (!held || !trade) return { ok: false, error: `The public source for ${held ? 'its pools' : 'its holders'} did not answer`, need: 'Try again in a few minutes' };

  const balance = (at: Address) => read<bigint>('balanceOf', [at]);
  const isContract = async (at: Address): Promise<boolean | null> => {
    const code = await orNull(client.getCode({ address: at, blockNumber: block }).then((c) => c ?? '0x'));
    return code === null ? null : code !== '0x' && !isDelegatedWallet(code);
  };
  const creatorAt = source?.deployer ?? held.creator;
  const poolAt = new Set(trade.pools.flatMap((p) => p.address?.toLowerCase() ?? []));
  const [burned, balances, created, creatorBalance, creatorIsContract] = await Promise.all([
    orNull(Promise.all([...BURN].map((at) => balance(at as Address))).then((all) => all.reduce((sum, b) => sum + b, 0n))),
    orNull(Promise.all(held.addresses.map(async (at) => ({ at, amount: await balance(at), contract: await isContract(at) })))),
    source?.block ? orNull(client.getBlock({ blockNumber: source.block })) : null,
    creatorAt ? orNull(balance(creatorAt)) : null,
    creatorAt ? isContract(creatorAt) : null,
  ]);

  // Without the burned amount, every share would be of the wrong total.
  const circulating = burned === null ? 0n : supply - burned;
  const of = (part: bigint, whole: bigint) => (whole > 0n ? Number((part * 1_000_000n) / whole) / 1_000_000 : 0);
  const holders: Holder[] | null = balances && circulating > 0n
    ? balances.filter((h) => h.amount > 0n).sort((a, b) => (b.amount > a.amount ? 1 : -1)).map(({ at, amount, contract: isCode }) => {
      const gone = BURN.has(at.toLowerCase());
      return { address: at, kind: gone ? 'burned' : poolAt.has(at.toLowerCase()) ? 'pool' : isCode ? 'contract' : 'wallet', share: of(amount, gone ? supply : circulating) };
    })
    : null;

  return {
    ok: true,
    asOf: { block: block.toString(), time: new Date(Number(header.timestamp) * 1000).toISOString() },
    facts: {
      token, name: clean(name), symbol, now,
      source: source && { published: source.published },
      createdAt: created ? new Date(Number(created.timestamp) * 1000).toISOString() : null,
      creator: creatorAt && { address: creatorAt, isContract: creatorIsContract, share: creatorBalance !== null && circulating > 0n ? of(creatorBalance, circulating) : null },
      holders,
      holderSource: held.source,
      holderCount: held.count,
      burnedShare: burned === null ? null : of(burned, supply),
      pools: trade.pools,
      poolsCapped: trade.capped,
      lists: { pancakeswap, trustwallet },
      links: trade.links,
      namesakes,
    },
  };
}
