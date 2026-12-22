import Link from 'next/link';

import type { Category } from '@/lib/agents/categories';
import { touchstone } from '@/lib/house/agents/touchstone';
import { SectionHead } from '@/features/landing/Sheet';
import { AgentAvatar } from '@/ui/Agent';
import { buttonClass } from '@/ui/Button';
import { Icon } from '@/ui/icons';

import type { HomeData } from './data';
import { OUTCOMES } from './outcomes';

/* BNB Chain's four, the commonest worry first. */
const FOUR: Category[] = ['health-factor', 'yield', 'rebalancing', 'grid-trading'];
const ALSO: Category[] = ['research', 'trading', 'content'];

/**
 * Where a buyer starts: the one job that needs nothing written, on a card
 * of its own, and BNB Chain's four beside it as a plain list. Each says how
 * many agents can be hired for it now, and opens exactly those.
 */
export function StartWithJob({ outcomes, hireable }: { outcomes: HomeData['outcomes']; hireable: number }) {
  const of = (id: Category) => outcomes.find((outcome) => outcome.id === id);
  const also = ALSO.filter((id) => (of(id)?.count ?? 0) > 0);

  return (
    <section className="frame py-16 sm:py-24" aria-labelledby="outcomes-title">
      <SectionHead
        label="Start with the job"
        id="outcomes-title"
        title="What do you want handled?"
        aside={
          hireable > 0 && (
            <Link href="/discover?hireable=1" className="inline-flex items-center gap-1.5 text-[14px] font-medium text-ink-2 transition-colors hover:text-ink hover:underline">
              All {hireable} hireable agents <Icon.Arrow size={15} />
            </Link>
          )
        }
      />
      <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,26.5rem)_minmax(0,1fr)] lg:gap-12 xl:gap-16">
        <form action="/check" method="get" aria-labelledby="start-token-title" className="flex flex-col gap-3 self-start rounded-[20px] border border-rule bg-raised p-6 sm:p-8">
          <h3 id="start-token-title" className="t-h2">
            Check a token before you buy
          </h3>
          <p className="text-[15px] leading-relaxed text-ink-2">
            Paste its address. Touchstone, Pokter&rsquo;s own agent, simulates the buy and the sell, and answers Safe, Caution or Avoid with every reason.
          </p>
          <label htmlFor="start-token" className="sr-only">
            Token contract address on BNB Chain
          </label>
          <input
            id="start-token"
            name="token"
            required
            placeholder="0x… token address"
            autoComplete="off"
            spellCheck={false}
            className="t-readout mt-3 h-12 w-full rounded-[12px] border border-rule-strong bg-paper px-4 text-[14px] text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-ink"
          />
          <button type="submit" className={buttonClass('primary', 'l', 'w-full')}>
            Check it <Icon.Arrow size={17} />
          </button>
          <p className="pt-1 text-[13px] text-ink-3">{touchstone.priceU} USDT, held in escrow until it delivers.</p>
        </form>

        <div className="flex flex-col">
          <ul className="-mx-4 flex flex-col gap-1">
            {FOUR.map((id) => {
              const entry = of(id);
              const ready = entry?.hireable ?? 0;
              return (
                <li key={id}>
                  <Link
                    href={ready > 0 ? `/discover?category=${id}&hireable=1` : `/discover?category=${id}`}
                    className="group flex items-center gap-4 rounded-[14px] px-4 py-4 transition-colors duration-200 hover:bg-raised focus-visible:outline-2 focus-visible:outline-ink"
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="text-[1.15rem] font-semibold leading-snug tracking-[-0.02em]">{OUTCOMES[id].verb}</span>
                      <span className="text-[14px] leading-relaxed text-ink-3">{OUTCOMES[id].detail}</span>
                      {ready > 0 && <span className="text-[13px] text-ink-2 sm:hidden">{ready} hireable</span>}
                    </span>
                    <span className="flex shrink-0 -space-x-2 max-sm:hidden" aria-hidden>
                      {(entry?.top ?? []).slice(0, 3).map((row) => (
                        <AgentAvatar key={row.key} name={row.name} imageUrl={row.imageUrl} seed={row.key} size={28} className="rounded-full border-2 border-paper" />
                      ))}
                    </span>
                    <span className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[13px] text-ink-2 sm:w-[6rem] sm:justify-end">
                      {ready > 0 && <span className="max-sm:hidden">{ready} hireable</span>}
                      <Icon.Arrow size={16} className="text-ink-3 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {also.length > 0 && (
            <p className="mt-5 flex flex-wrap gap-x-5 gap-y-1.5 text-[14px] text-ink-3">
              Also
              {also.map((id) => (
                <Link key={id} href={`/discover?category=${id}`} className="font-medium text-ink-2 hover:text-ink hover:underline">
                  {OUTCOMES[id].verb}
                </Link>
              ))}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
