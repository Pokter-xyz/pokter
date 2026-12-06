import type { Metadata } from 'next';
import Link from 'next/link';

import { searchById, searchByName } from '@/lib/marketplace';
import { getProbeStore } from '@/lib/history/store';
import { getJobStore } from '@/lib/erc8183/store';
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

  return (
    <main className="relative min-h-dvh bg-[var(--band)] text-[var(--band-ink)]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-50 [background-image:linear-gradient(rgb(238_236_229/0.05)_1px,transparent_1px),linear-gradient(90deg,rgb(238_236_229/0.05)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(110%_80%_at_50%_10%,black,transparent_72%)]"
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_70%_at_85%_105%,rgb(240_185_11/0.14),transparent_60%)]" />

      <div className="relative mx-auto flex min-h-dvh w-full max-w-[42rem] flex-col justify-center gap-8 px-6 py-20">
        <div className="flex items-center gap-2">
          <span aria-hidden className="size-[13px] rounded-[3px] bg-signal" />
          <span className="text-[14px] font-[650] tracking-[-0.02em]">Pokter</span>
        </div>

        <h1 className="text-[clamp(2.6rem,9vw,4.2rem)] font-[650] leading-[0.95] tracking-[-0.045em]">
          What did your agent
          <br />
          actually do in {YEAR_LABEL}?
        </h1>
        <p className="max-w-[34rem] text-[17px] leading-relaxed text-[var(--band-ink-2)]">
          We called every agent we list, on a schedule, all year. Put in a name or an id and read what came back — including the calls it missed.
        </p>

        <form action="/wrapped" method="get" className="flex flex-col gap-3 sm:flex-row">
          <input
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Agent name, or 56/374115"
            aria-label="An agent's name or id"
            className="min-w-0 flex-1 rounded-full border border-[var(--band-rule)] bg-[rgb(25_26_29/0.8)] px-5 py-3.5 text-[16px] text-[var(--band-ink)] outline-none placeholder:text-[rgb(168_166_158/0.7)] focus-visible:border-signal"
          />
          <button type="submit" className="rounded-full bg-signal px-6 py-3.5 text-[15px] font-semibold text-[var(--ink)]">
            Unwrap
          </button>
        </form>

        {query && (
          <section className="flex flex-col gap-2" aria-label="Results">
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
        )}

        {!query && (
          <section className="flex flex-col gap-3" aria-label="Agents with the longest record">
            <span className="t-label text-[var(--band-ink-2)]">The longest records we hold</span>
            {(await longestRecords()).map((agent) => (
              <Row key={`${agent.chainId}:${agent.tokenId}`} agent={agent} />
            ))}
          </section>
        )}

        <p className="text-[13px] leading-relaxed text-[var(--band-ink-2)]">
          Our own record starts 30 August 2026, so a year here is as long as we have been calling. Nothing on these pages is self-reported.
        </p>
      </div>
    </main>
  );
}

function Row({ agent }: { agent: Found }) {
  return (
    <Link
      href={`/wrapped/agent/${agent.chainId}/${agent.tokenId}`}
      className="flex items-center justify-between gap-4 rounded-[12px] border border-[var(--band-rule)] bg-[rgb(25_26_29/0.6)] px-5 py-4 transition-colors hover:border-signal"
    >
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[16px] font-medium">{agent.name}</span>
        <span className="t-readout text-[12px] text-[var(--band-ink-2)]">
          {agent.chainId}/{agent.tokenId}
          {agent.chainId === 97 ? ' · testnet' : ''}
        </span>
      </span>
      <span className="t-readout shrink-0 text-[13px] text-[var(--band-ink-2)]">{agent.probes.toLocaleString('en-US')} calls</span>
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
async function longestRecords(limit = 5): Promise<Found[]> {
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
