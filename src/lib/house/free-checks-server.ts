import 'server-only';

import { getBriefStore } from '@/lib/briefs/store';

import { freeChecksOn, HOUSE_CHECKERS, runHouseChecks, type HouseChecksReport } from './free-checks';
import { readMainnetToken } from './mainnet-read';

/**
 * The sweep's `houseChecks` step: Pokter runs its house agents' checks, free
 * and read-only, on the requests posted on PokterBoard that they can do
 * (`runHouseChecks`), and keeps the results in the request store. Off when
 * `HOUSE_FREE_CHECKS` says so.
 *
 * The check is called as a funded job calls it (`deliverHouseJob`), with
 * the task the request would be hired with and the chain it is on, and
 * nothing else: no job to read, no key, no manifest, no transaction.
 */
export function sweepHouseChecks({ deadlineAt }: { deadlineAt: number }): Promise<HouseChecksReport> {
  const store = getBriefStore();
  return runHouseChecks({
    checkers: HOUSE_CHECKERS,
    openRequests: () => store.all('open'),
    memory: {
      check: (briefId, agent) => store.houseCheck(briefId, agent),
      publishedBetween: (from, to, poster) => store.houseChecksPublishedBetween(from, to, poster),
      record: (entry) => store.recordHouseCheck(entry),
    },
    deps: {
      now: () => Date.now(),
      deadlineAt,
      enabled: freeChecksOn(process.env.HOUSE_FREE_CHECKS),
      readToken: readMainnetToken,
      run: (checker, task) => checker.definition.run(task, { chainId: checker.chainId, now: new Date() }),
    },
  });
}
