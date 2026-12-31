'use client';

import { useEffect, useState } from 'react';

import { fundingUnderway } from '@/lib/hire/funding-lock';
import { reloadOnce, thisPage, type ReloadOutcome } from '@/lib/ui/reload-once';
import { reportClientError } from '@/lib/ui/report-client-error';
import { Button, LinkButton, Spinner } from '@/ui/Button';

type Stopped = Exclude<ReloadOutcome, 'reloading' | 'left'>;

const WHY: Record<Stopped, string> = {
  'reloaded-already': 'Part of this page did not load. Reload it, and if this comes back, try again in a few minutes.',
  unreachable: 'Pokter could not be reached. Check your connection, then reload the page.',
  paying:
    'Part of this page did not load while a hire was being paid, so it was not reloaded for you. Check your wallet first: a step you approved there may still go through. Then reload to see where the hire stands.',
};

/**
 * A page whose files were removed by a newer release. It reloads itself, and
 * asks the visitor to only when that would not help or a payment is under way.
 */
export function OutdatedPage({ error }: { error: Error }) {
  const [stopped, setStopped] = useState<Stopped | null>(null);

  useEffect(() => {
    let left = false;
    void reloadOnce(thisPage(() => left, fundingUnderway)).then((outcome) => {
      if (left || outcome === 'left') return;
      reportClientError({ message: `[${outcome}] ${error.message}`, stack: error.stack });
      if (outcome !== 'reloading') setStopped(outcome);
    });
    return () => {
      left = true;
    };
  }, [error]);

  return (
    <main id="main" className="frame flex min-h-[70vh] flex-col items-start justify-center py-24">
      <div role="status" className="flex flex-col items-start gap-6">
        {stopped ? (
          <>
            <h1 className="t-h1 max-w-xl">This page needs a reload.</h1>
            <p className="t-body max-w-lg text-ink-2">{WHY[stopped]}</p>
          </>
        ) : (
          <p className="flex items-center gap-3 text-ink-2">
            <Spinner size={18} />
            Loading the latest version of this page…
          </p>
        )}
      </div>
      {stopped && (
        <div className="mt-6 flex flex-wrap gap-3">
          <Button onClick={() => window.location.reload()}>Reload the page</Button>
          <LinkButton href="/workspace" intent="secondary">
            Your hires
          </LinkButton>
          <LinkButton href="/" intent="ghost">
            Home
          </LinkButton>
        </div>
      )}
    </main>
  );
}
