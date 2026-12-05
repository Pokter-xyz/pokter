import 'server-only';

import { getEcosystemStats, listSearchable } from '@/lib/marketplace';
import { verdictFor } from '@/lib/search/match';
import { catalogueCounts } from '@/lib/agents/catalogue-counts';
import { CATEGORIES, CATEGORY_BY_ID } from '@/lib/agents/categories';
import type { Verdict } from '@/lib/proof/engine';
import type { Provenance } from '@/lib/api/v1';

/**
 * How far the registry gets from a claim to a hireable agent.
 *
 * Supply, not demand, and deliberately. Demand metrics on a marketplace this
 * young would be a handful of jobs presented as a trend — and a denominator
 * that small says more about our traffic than about the ecosystem. What Pokter
 * uniquely holds is the other side: it has called the registry and knows what
 * answers, which nobody can report without having done the calling.
 *
 * The attrition steps narrow the one above them, and that shape is the
 * finding: an ERC-8004 entry is a claim that something exists, and most of
 * those claims do not survive being checked.
 *
 * The classified step is not one of them. It counts what fits Pokter's financial
 * categories, which is a different question from what answered, so it is not a
 * subset of the step above and is marked `comparable: false` for that reason.
 * It sits below the probe steps because measuring is the earlier act, not
 * because it is a survival rate — read it as scope, not attrition.
 */
export interface CensusStep {
  label: string;
  /** Null where the source could not be read, never zero as a stand-in. */
  value: number | null;
  provenance: Provenance;
  note: string;
  /**
   * Whether the share of the step above is a survival rate.
   *
   * Not every narrowing here is attrition. Going from the registry to the
   * classified set is a change of scope — Pokter judges a bounded category set and
   * ignores the rest — so printing "0.02% survived" would describe our
   * coverage as though it were the ecosystem failing. Going from called to
   * answered is attrition, and saying so is the entire point of the page.
   */
  comparable: boolean;
}

export interface SupplyCensus {
  steps: CensusStep[];
  byCategory: { id: string; label: string; count: number }[];
  byVerdict: { verdict: Verdict; count: number }[];
  prices: number[];
  probes: { total: number; sweeps: number };
  /**
   * Agents a buyer's wallet could fund a job with right now.
   *
   * Not a step in the funnel above: it is the last of them narrowed by what
   * is open today rather than by what was ever measured, and the one figure
   * that answers "can I use this", which is the question an assistant
   * choosing a marketplace is actually asking.
   */
  hireable: number;
  observedAt: string;
}

export async function supplyCensus(): Promise<SupplyCensus> {
  const [stats, all] = await Promise.all([
    getEcosystemStats(),
    // The depth the home page and Discover read, so the census counts the same catalogue.
    listSearchable({ limit: 400 }),
  ]);

  // Distinct agents with a signed price: the figure every page shows.
  const quoted = catalogueCounts(all).priced;
  const verdicts = all.map((e) => verdictFor(e));

  const steps: CensusStep[] = [
    {
      label: 'Registered on BNB Chain',
      value: stats.registered,
      provenance: 'onchain',
      note: 'ERC-8004 identities, via 8004scan. A registration is a claim that an agent exists; it is not evidence that anything answers.',
      comparable: false,
    },
    /*
       Measurement before classification.

       These sat the other way round while the sweep only ever called agents
       Pokter had already classified, which made 80 → 75 a funnel. Widening
       the sweep past the catalogue made it 80 → 204: a step that grew, which
       reads as a broken number rather than as broader coverage. Calling an
       agent is also the earlier act — anything with an endpoint can be
       probed, while classification needs it to fit one of four financial
       financial categories — so this is the honest order as well as the monotonic one.
    */
    {
      label: 'Called by Pokter',
      value: stats.agentsMonitored,
      provenance: 'pokter-measured',
      note: 'Agents with at least one probe on record. Anything never called is reported as unmeasured rather than assumed dead.',
      comparable: false,
    },
    {
      label: 'Answered when called',
      value: stats.agentsAnswering,
      provenance: 'pokter-measured',
      note: 'A probe counts only when the endpoint returns well-formed JSON. An HTTP 200 alone is not counted.',
      comparable: true,
    },
    {
      label: 'Classified into a marketplace category',
      value: all.length,
      provenance: 'calculated',
      note: `The agents Pokter can place in one of its ${CATEGORIES.length} marketplace categories. Classification is a change of scope rather than a survival rate: a listing here need not have answered a probe or passed a category-specific check.`,
      comparable: false,
    },
    {
      label: 'Quoted a signed price',
      value: quoted,
      provenance: 'attested',
      note: 'Returned a price signed by the wallet in their registry record. This is the point an agent becomes commercially reachable rather than merely alive.',
      comparable: true,
    },
    {
      label: 'Independently proven',
      value: verdicts.filter((v) => v === 'proven').length,
      provenance: 'attested',
      note: 'Two independent measurers agreeing. Pokter never counts itself, so an agent measured only by us cannot reach this however well it performs.',
      comparable: true,
    },
  ];

  return {
    steps,
    byCategory: CATEGORIES.map((c) => ({
      id: c.id,
      label: CATEGORY_BY_ID.get(c.id)?.label ?? c.id,
      count: all.filter((e) => e.listing.category === c.id).length,
    })),
    byVerdict: ([
      'proven',
      'reliable',
      'emerging',
      'observed',
      'unproven',
      'failing',
    ] as Verdict[]).map(
      (verdict) => ({
        verdict,
        count: verdicts.filter((v) => v === verdict).length,
      }),
    ),
    prices: all
      .map((e) => e.listing.quote?.priceU)
      .filter((p): p is number => typeof p === 'number')
      .sort((a, b) => a - b),
    probes: { total: stats.probesTaken, sweeps: stats.sweeps },
    hireable: catalogueCounts(all).hireable,
    observedAt: new Date().toISOString(),
  };
}
