import 'server-only';

import { getJobStore } from '@/lib/erc8183/store';
import { getProbeStore } from '@/lib/history/store';
import { PROVEN_MIN_PROBES } from '@/lib/proof/engine';

import { keep } from './cache';
import { YEAR_FROM } from './data';

export type Found = { chainId: number; tokenId: string; name: string; probes: number };

/**
 * The agents with the longest record this year, most called first.
 *
 * Built from the probe store, so it works when the registry does not.
 * Names come from the escrow index where an agent was ever hired, and from
 * its id otherwise: an id is not a pretty label, but it is never wrong.
 */
/* A read of every tracked agent's year, so it is made once an hour and not once a visit. */
const longestKept = keep<Found[]>(1, { stale: true });

export function longestRecords(): Promise<Found[]> {
  return longestKept('longest', 60 * 60_000, () => readLongestRecords());
}

async function readLongestRecords(limit = 5): Promise<Found[]> {
  const store = getProbeStore();
  const jobs = getJobStore();
  const counted = store
    .trackedAgents()
    .map(({ chainId, tokenId }) => ({ chainId, tokenId, probes: store.yearFor(chainId, tokenId, YEAR_FROM).year.probes }))
    .filter((agent) => agent.probes >= PROVEN_MIN_PROBES)
    .sort((a, b) => b.probes - a.probes)
    .slice(0, limit);

  return counted.map((agent) => ({
    ...agent,
    name: jobs.byAgent(agent.chainId, agent.tokenId)[0]?.agentName || `Agent #${agent.tokenId}`,
  }));
}
