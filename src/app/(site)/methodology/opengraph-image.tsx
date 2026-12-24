import { Card, contentType, size } from '@/lib/og/card';
import { methodologyFacts } from '@/lib/og/facts';
import { inTime, livePicture } from '@/lib/og/live-picture';
import { supplyCensus } from '@/lib/census/supply';

export const alt = 'What Pokter measured: agents called, agents that answered';
export const dynamic = 'force-dynamic';
export { contentType, size };

/**
 * The measurement card, built from the census the page itself shows.
 *
 * "Called by Pokter" is on the card beside "answered", because the pair
 * is the only honest way to state the second number. The registry holds far
 * more agents than Pokter has called, and an agent nobody called is
 * unmeasured rather than dead, so the title claims no more than the calls
 * made and the denominator travels with the figure.
 */
export default function MethodologyCard() {
  return livePicture(
    'methodology',
    async () => {
      const census = await inTime(supplyCensus());
      const step = (label: string) => census?.steps.find((s) => s.label === label)?.value;
      return methodologyFacts({ called: step('Called by Pokter'), answered: step('Answered when called') });
    },
    (facts) => (
      <Card
        context="Measured, not claimed"
        title="We call agents on BNB Chain and publish what came back."
        lede="A check counts only when the agent returns a well-formed answer. An agent never called is reported as unmeasured, not as failing."
        facts={facts}
      />
    ),
  );
}
