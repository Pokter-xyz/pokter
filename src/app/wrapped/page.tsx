import type { Metadata } from 'next';
import Link from 'next/link';

import { keep } from '@/lib/wrapped/cache';
import { searchById, searchByName } from '@/lib/marketplace';
import { getProbeStore } from '@/lib/history/store';
import { getJobStore } from '@/lib/erc8183/store';
import { FestiveMark } from '@/features/wrapped/cards/kit';
import { PROVEN_MIN_PROBES } from '@/lib/proof/engine';
import { YEAR_FROM, YEAR_LABEL } from '@/lib/wrapped/data';

/**
 * The way in: one box that takes an agent's name or its id.
 *
 * Names come from the registry, which is a read this page does not own and
 * which has been failing. So the box also takes an id, which needs nobody
 * else, and the suggestions below are built from Pokter's own probe store
 * rather than the registry — they are the agents with the longest record,
 * which are the ones with a year worth reading anyway. The page is never a
 * dead end because a third party is down.
 *
 * A wallet is not an input yet. The builder stack is not built, and
 * offering a box that takes an address and then cannot answer would be
 * worse than not offering it.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: `Wrapped ${YEAR_LABEL} · Pokter`,
  description: `What an agent on BNB Chain actually did in ${YEAR_LABEL}, measured by Pokter rather than claimed.`,
  robots: { index: false, follow: true },
};

type Found = { chainId: number; tokenId: string; name: string; probes: number };

export default async function WrappedPicker({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const query = (q ?? '').trim();
  const results = query ? await find(query) : [];
  const longest = query ? [] : await longestRecords();
  /* The agent with the longest record is the example: its cards are real, so the page shows the thing before anyone types. */
  const example = longest[0];

  return (
    <main className="relative isolate min-h-dvh overflow-hidden bg-[#09090a] text-[var(--band-ink)]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 opacity-60 [background-image:linear-gradient(rgb(238_236_229/0.045)_1px,transparent_1px),linear-gradient(90deg,rgb(238_236_229/0.045)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(100%_80%_at_50%_20%,black,transparent_78%)]"
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(50%_45%_at_78%_45%,rgb(240_185_11/0.13),transparent_70%)]" />

      <div className="mx-auto grid min-h-dvh w-full max-w-[76rem] items-center gap-x-10 gap-y-14 px-6 py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)] lg:py-20">
        <div className="flex min-w-0 flex-col gap-7">
          <Link href="/" className="flex items-center gap-2 self-start text-[15px] font-[650] tracking-[-0.02em]">
            <FestiveMark size={22} ink="#eeece5" />
            Pokter
            <span className="t-readout rounded-full border border-[rgb(238_236_229/0.18)] px-2.5 py-1 text-[11px] font-normal tracking-[0.08em] text-[var(--band-ink-2)]">WRAPPED {YEAR_LABEL}</span>
          </Link>

          <h1 className="text-[clamp(3rem,9.5vw,5.6rem)] font-[650] leading-[0.92] tracking-[-0.045em] [font-stretch:80%]">
            What did your agent <span className="text-signal">actually do</span> in {YEAR_LABEL}?
          </h1>
          <p className="max-w-[34rem] text-[17px] leading-relaxed text-[var(--band-ink-2)] sm:text-[18px]">
            We called every agent we list, on a schedule, all year. Put in a name or an id and get the year back as a set of cards — every one an image you
            can save and post, including the calls it missed.
          </p>

          <form action="/wrapped" method="get" className="flex max-w-[36rem] items-center gap-2 rounded-full border border-[rgb(238_236_229/0.18)] bg-[rgb(238_236_229/0.04)] p-1.5 pl-5 transition-colors focus-within:border-signal">
            <input
              type="search"
              name="q"
              defaultValue={query}
              placeholder="Agent name, or 56/374115"
              aria-label="An agent's name or id"
              className="min-w-0 flex-1 bg-transparent py-2.5 text-[16px] text-[var(--band-ink)] outline-none placeholder:text-[rgb(168_166_158/0.7)]"
            />
            <button type="submit" className="shrink-0 rounded-full bg-signal px-6 py-3 text-[15px] font-semibold text-[#16171a] transition-transform hover:scale-[1.03] active:scale-[0.98]">
              Unwrap
            </button>
          </form>

          {query ? (
            <section className="flex max-w-[36rem] flex-col gap-2" aria-label="Results">
              {results.length > 0 ? (
                results.map((agent) => <Row key={`${agent.chainId}:${agent.tokenId}`} agent={agent} />)
              ) : (
                <p className="text-[15px] leading-relaxed text-[var(--band-ink-2)]">
                  Nothing found for &ldquo;{query}&rdquo;. Names are searched through the ERC-8004 registry, which Pokter does not run and which is
                  sometimes unreachable — an agent&rsquo;s id, like <span className="t-readout text-[var(--band-ink)]">56/374115</span>, is read from our own
                  record and always works.
                </p>
              )}
            </section>
          ) : (
            <section className="flex max-w-[36rem] flex-col gap-2" aria-label="Agents with the longest record">
              <span className="t-label mb-1 text-[var(--band-ink-2)]">The longest records we hold</span>
              {longest.map((agent) => (
                <Row key={`${agent.chainId}:${agent.tokenId}`} agent={agent} />
              ))}
            </section>
          )}

          <p className="max-w-[36rem] text-[13px] leading-relaxed text-[var(--band-ink-2)]">
            Our own record starts 30 August 2026, so a year here is as long as we have been calling. Nothing on these cards is self-reported.
          </p>
        </div>

        {example && <Fan agent={example} />}
      </div>
    </main>
  );
}

/**
 * Three of one agent's cards, fanned, as the way into its set.
 *
 * They are the images the card route serves, not a mock-up of them, so what
 * a visitor sees here is exactly what they would be saving.
 */
function Fan({ agent }: { agent: Found }) {
  const base = `/wrapped/agent/${agent.chainId}/${agent.tokenId}`;
  const cards = [
    { key: 'year', className: '-translate-x-[24%] translate-y-[3%] -rotate-[9deg]' },
    { key: 'open', className: 'translate-x-[24%] translate-y-[2%] rotate-[8deg]' },
    { key: 'label', className: 'rotate-[-1.5deg] transition-transform duration-500 ease-out group-hover:-translate-y-2 group-hover:rotate-0' },
  ];

  return (
    <Link href={base} className="group relative mx-auto flex w-full max-w-[19rem] flex-col items-center gap-9 sm:max-w-[21rem] lg:mx-0 lg:justify-self-center" aria-label={`Open the ${YEAR_LABEL} cards for ${agent.name}`}>
      <span className="relative block aspect-[4/5] w-full">
        {cards.map((card) => (
          /* Drawn by the card route at request time, which the image optimiser would only cache a stale copy of. */
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={card.key}
            src={`${base}/card/${card.key}`}
            alt=""
            width={1080}
            height={1350}
            className={`absolute inset-0 size-full rounded-[18px] bg-[var(--band-raised)] shadow-[0_30px_70px_-20px_rgb(0_0_0/0.85),0_0_0_1px_rgb(238_236_229/0.1)] ${card.className}`}
          />
        ))}
      </span>
      <span className="t-readout text-center text-[12px] text-[var(--band-ink-2)]">
        {agent.name} · <span className="text-[var(--band-ink)] underline-offset-4 group-hover:underline">open the set</span>
      </span>
    </Link>
  );
}

function Row({ agent }: { agent: Found }) {
  return (
    <Link
      href={`/wrapped/agent/${agent.chainId}/${agent.tokenId}`}
      className="group flex items-center justify-between gap-4 rounded-[14px] border border-[rgb(238_236_229/0.12)] bg-[rgb(238_236_229/0.03)] px-5 py-3.5 transition-colors hover:border-signal hover:bg-[rgb(240_185_11/0.06)]"
    >
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[16px] font-medium">{agent.name}</span>
        <span className="t-readout text-[12px] text-[var(--band-ink-2)]">
          {agent.chainId}/{agent.tokenId}
          {agent.chainId === 97 ? ' · testnet' : ''}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-3">
        <span className="t-readout text-[13px] text-[var(--band-ink-2)]">{agent.probes.toLocaleString('en-US')} calls</span>
        <span aria-hidden className="text-[var(--band-ink-2)] transition-[color,transform] group-hover:translate-x-0.5 group-hover:text-signal">
          →
        </span>
      </span>
    </Link>
  );
}

/** An id needs nobody else; a name needs the registry, and is allowed to find nothing. */
async function find(query: string): Promise<Found[]> {
  const byId = query.match(/^(?:(56|97)\s*[/:]\s*)?(\d{1,12})$/);
  const listed = byId
    ? await searchById(byId[1] ? (Number(byId[1]) as 56 | 97) : null, byId[2]!).catch(() => [])
    : await searchByName(query).catch(() => []);

  const store = getProbeStore();
  return listed
    .map((entry) => {
      const { chain_id: chainId, token_id: tokenId, name } = entry.listing.agent;
      return { chainId, tokenId, name: name || `Agent #${tokenId}`, probes: store.yearFor(chainId, tokenId, YEAR_FROM).year.probes };
    })
    .filter((agent) => agent.probes > 0);
}

/**
 * Built from the probe store, so it works when the registry does not.
 * Names come from the escrow index where an agent was ever hired, and from
 * its id otherwise: an id is not a pretty label, but it is never wrong.
 */
/* A read of every tracked agent's year, so it is made once an hour and not once a visit. */
const longestKept = keep<Found[]>(1);

function longestRecords(): Promise<Found[]> {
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
