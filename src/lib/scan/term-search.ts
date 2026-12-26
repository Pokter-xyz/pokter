import 'server-only';

import { listAgents } from './client';
import { recentListRows } from './last-reading';
import { getRegistryMirror } from './mirror';
import { BSC_MAINNET, type ChainId, type ScanAgent } from './types';

/** How many agents the registry is asked for per term. */
const PAGE = 20;

/**
 * Terms so common that the registry cannot search them in time.
 *
 * "trading" matches almost every agent on BNB Chain and takes as long as a
 * read is allowed, so its category kept reporting a failed read. Testnet
 * answers the same term quickly.
 */
const TOO_COMMON: Partial<Record<ChainId, readonly string[]>> = { [BSC_MAINNET]: ['trading'] };

/**
 * The agents a category's terms find on one chain, one lookup per term.
 *
 * A too-common term is answered from Pokter's own recent readings once they
 * hold as many matches as the registry would return; until then it is asked
 * like any other. Those lookups come last, so a live row wins over a saved one.
 */
export function termLookups(chainId: ChainId, terms: readonly string[], limit: number): (() => Promise<{ items: ScanAgent[] }>)[] {
  const common = terms.filter((term) => TOO_COMMON[chainId]?.includes(term));
  const ask = (term: string) => listAgents({ chainId, search: term, limit: PAGE });
  return [
    ...terms.filter((term) => !common.includes(term)).map((term) => () => ask(term)),
    ...common.map((term) => async () => {
      const saved = recentListRows(getRegistryMirror().search(chainId, term, limit));
      return saved.length >= PAGE ? { items: saved } : ask(term);
    }),
  ];
}
