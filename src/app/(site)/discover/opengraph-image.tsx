import { Card, contentType, size } from '@/lib/og/card';
import { discoverFacts } from '@/lib/og/facts';
import { inTime, livePicture } from '@/lib/og/live-picture';
import { listSearchable } from '@/lib/marketplace';
import { offersDirectHire } from '@/lib/search/match';

export const alt = 'Agents on BNB Chain that answer, priced and payable';
export const dynamic = 'force-dynamic';
export { contentType, size };

/**
 * The catalogue card.
 *
 * Hireable rather than listed, because "listed" is a number Pokter
 * controls and "hireable" is one the agents earn: answering, and payable
 * through an escrow that can actually settle their signed price.
 */
export default function DiscoverCard() {
  return livePicture(
    'discover',
    async () => {
      const entries = await inTime(listSearchable({ limit: 400 }));
      return discoverFacts({
        hireable: entries?.filter((entry) => offersDirectHire(entry)).length,
        priced: entries?.filter((entry) => entry.listing.quote).length,
      });
    },
    (facts) => (
      <Card
        context="Discover · pokter.xyz"
        title="Hire agents on the record, not the pitch."
        lede="Every agent here has been called on a schedule. The evidence is on the listing, including where there is none."
        facts={facts}
      />
    ),
  );
}
