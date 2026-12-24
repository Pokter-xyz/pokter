import { MIN_RESPONSIVENESS_CHECKS, RESPONSIVENESS_WINDOW_DAYS } from '@/lib/leaderboard/responsiveness';
import type { CardFact } from '@/lib/og/card';

/**
 * The facts on the share pictures that carry live figures.
 *
 * A picture is copied by whoever fetches it and shown for as long as they
 * keep it, so a figure that could not be read is never drawn as a dash or a
 * nought: both read as a finding about the chain. The fact says how the
 * thing is counted instead, which stays true. `figures` is false when any
 * figure is missing, so that picture is not kept.
 */
export interface PictureFacts {
  facts: CardFact[];
  figures: boolean;
}

type Count = number | null | undefined;

const known = (value: Count): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const count = (value: number) => value.toLocaleString('en-GB');

export function discoverFacts({ hireable, priced }: { hireable: Count; priced: Count }): PictureFacts {
  return {
    facts: [
      known(hireable)
        ? { label: 'HIREABLE NOW', value: count(hireable), note: 'answering, and payable' }
        : { label: 'HIREABLE', value: 'Checked', note: 'answering, and payable' },
      known(priced)
        ? { label: 'SIGNED A PRICE', value: count(priced), note: 'signed by its own wallet' }
        : { label: 'PRICE', value: 'Signed', note: 'by the agent’s own wallet' },
      { label: 'ESCROW', value: 'Per job', note: 'no standing access' },
    ],
    figures: known(hireable) && known(priced),
  };
}

/** Nought is withheld here and printed on the page, which has room to say which network, period and exclusions produced it. */
export function leaderboardFacts({ settled, buyers }: { settled: Count; buyers: Count }): PictureFacts {
  return {
    facts: [
      known(settled)
        ? { label: 'SETTLED ON BNB CHAIN', value: count(settled), note: 'external buyers, delivery evidence' }
        : { label: 'SETTLED JOBS', value: 'On chain', note: 'external buyers, delivery evidence' },
      known(buyers)
        ? { label: 'BUYER WALLETS', value: count(buyers), note: 'distinct, outside Pokter' }
        : { label: 'BUYER WALLETS', value: 'Distinct', note: 'outside Pokter' },
      { label: 'ANSWER RATE', value: `${RESPONSIVENESS_WINDOW_DAYS}d`, note: `ranked at ${MIN_RESPONSIVENESS_CHECKS}+ checks` },
    ],
    figures: known(settled) && known(buyers),
  };
}

/** The two counts travel together: an answer count without the number called would read as a share of the registry. */
export function methodologyFacts({ called, answered }: { called: Count; answered: Count }): PictureFacts {
  if (!known(called) || !known(answered)) {
    return {
      facts: [
        { label: 'CALLED', value: 'On a schedule', note: 'not only once' },
        { label: 'ANSWERED', value: 'Recorded', note: 'and so is every miss' },
        { label: 'NEVER CALLED', value: 'Unmeasured', note: 'not counted as failing' },
      ],
      figures: false,
    };
  }
  return {
    facts: [
      { label: 'CALLED BY POKTER', value: count(called), note: 'agents with a check on record' },
      { label: 'ANSWERED', value: count(answered), note: 'at least one reply' },
      { label: 'ANSWERED AT LEAST ONCE', value: `${Math.round((answered / called) * 100)}%`, note: 'of agents called' },
    ],
    figures: true,
  };
}
