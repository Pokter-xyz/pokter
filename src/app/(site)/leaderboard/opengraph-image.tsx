import { Card, contentType, size } from '@/lib/og/card';
import { leaderboardFacts } from '@/lib/og/facts';
import { inTime, livePicture } from '@/lib/og/live-picture';
import { loadOutcomeBoard } from '@/lib/leaderboard/server';

export const alt = 'Pokter leaderboard: settled escrow jobs from external buyers, by network';
export const dynamic = 'force-dynamic';
export { contentType, size };

/**
 * The board's own card.
 *
 * Mainnet, because that is the board a reader arrives on and the one where
 * the figure means money. What the index could not supply is never drawn as
 * a figure (`leaderboardFacts`): a card reading "0 settled jobs" would
 * circulate as a claim about the marketplace that Pokter has not made.
 */
export default function LeaderboardCard() {
  return livePicture(
    'leaderboard',
    async () => {
      const board = await inTime(loadOutcomeBoard('mainnet', 'settled-jobs'));
      const rows = board?.state === 'ready' ? board.data.rows : null;
      return leaderboardFacts({
        settled: rows?.reduce((sum, row) => sum + row.settledJobs, 0),
        /* Across agents, so one wallet that paid two agents counts once. Rows with
           no recorded funder are dropped rather than folded into one empty key,
           which would add a buyer that does not exist. */
        buyers: rows ? new Set(rows.flatMap((row) => row.settled.flatMap((job) => (job.client ? [job.client.toLowerCase()] : [])))).size : null,
      });
    },
    (facts) => (
      <Card
        context="Leaderboard · pokter.xyz"
        title="Two boards. No overall score."
        lede="Settled escrow jobs from external buyers, with evidence the agent did the work. Separately, whether it answered Pokter’s scheduled check. Mainnet and testnet are never merged."
        signalRule
        facts={facts}
      />
    ),
  );
}
