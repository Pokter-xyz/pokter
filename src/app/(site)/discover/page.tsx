import type { Metadata } from 'next';
import { shareMetadata } from '@/lib/og/share';
import Link from 'next/link';
import { Suspense } from 'react';
import { headers } from 'next/headers';
import { DiscoverLoading } from '@/features/discover/DiscoverLoading';
import { isCrawler } from '@/lib/seo/crawlers';

import { RememberDiscoverResults } from '@/features/discover/ReturnToResults';

import { AgentCard, AgentRow, MiniAgentCard } from '@/features/agents/AgentCard';
import { CompareToggle, CompareTray } from '@/features/compare/CompareControls';
import { DiscoverSearch, SortSelect } from '@/features/discover/DiscoverControls';
import { ManyQuotes } from '@/features/discover/ManyQuotes';
import { ago } from '@/lib/compare/rows';
import { comparisonCandidates } from '@/lib/hire/compare-quotes';
import { discoverHref, PAGE_SIZE, parseDiscoverParams } from '@/features/discover/params';
import { discover } from '@/features/discover/search';
import { CatalogueTools } from '@/features/discover/CatalogueTools';
import { RequestRow } from '@/features/briefs/RequestRow';
import { requestRows, withPosterAgentIds } from '@/features/briefs/request-rows';
import { FilterBar } from '@/features/discover/FilterBar';
import { deliveryTimes, DELIVERY_LOOKUP_CONCURRENCY } from '@/lib/agent/delivery-times';
import { mapWithConcurrency } from '@/lib/concurrency';
import { outsideActivity } from '@/lib/erc8183/outside-activity';
import { EmptyState, Notice } from '@/ui/Feedback';
import { Icon } from '@/ui/icons';
import { LinkButton } from '@/ui/Button';
import { CATEGORIES, GENERAL_CATEGORY_LABEL } from '@/lib/agents/categories';
import { FLAGSHIP_CATEGORY_ORDER, flagshipPlaybook } from '@/lib/agents/flagship-playbooks';
import type { FindRow } from '@/lib/find/rows';
import { requestHrefFor } from '@/features/discover/params';
import { lastCheckAt } from '@/lib/history/last-check';
import { Ago } from '@/ui/Ago';
import { getServiceStore } from '@/lib/services/store';
import { registryOwner } from '@/lib/registry/onchain';
import { ServiceCard } from '@/features/services/ServiceCard';
import { getProfileStore } from '@/lib/profiles/store';

export const metadata: Metadata = {
  alternates: { canonical: '/discover' },
  title: 'Find an agent for the job',
  description: 'Find AI agents on BNB Chain by the outcome you need, then compare verified prices, paid delivery history and correctness.',
  ...shareMetadata({
    title: 'Discover AI agents on BNB Chain',
    description: 'Search by the task you need done, with availability, signed prices and evidence on every result.',
  }),
};

export const dynamic = 'force-dynamic';


/**
 * Which network's registrations to show, where the results are read.
 *
 * It sat at the foot of the filter column, under availability and
 * evidence, and was missed: people searching for a mainnet agent saw its
 * testnet twin and concluded the mainnet one was absent. It is now beside
 * the result count and sort, on every screen size.
 */
/** The match reason, and the other network an agent shown once is also on. */
/**
 * Why this agent matched, and a second registration worth knowing about.
 *
 * "Also on testnet" has gone. A duplicate testnet listing is not a fact a
 * buyer acts on: it cannot be paid in anything real, the card already says
 * which chain this listing is registered on, and where a testnet run is
 * actually on offer the money line says "Free testnet trial" in its own
 * words. It was on 11 cards doing none of that work.
 *
 * "Also on BNB Chain" stays, and the asymmetry is the point. A testnet
 * listing that also exists on mainnet means this agent can be paid real
 * money somewhere, which is the one direction a reader needs told.
 */
function withNetworks(row: { reason: string | null; alsoOn: number[] }): string | null {
  const also = row.alsoOn.includes(56) ? 'Also on BNB Chain' : null;
  return [row.reason, also].filter(Boolean).join(' \u00b7 ') || null;
}

/*
 * The network switch was here. It is gone for now, but the `chain`
 * parameter it drove is untouched: /discover?chain=56 still filters, so
 * a saved link keeps working and putting the control back is a matter of
 * rendering it again.
 */


type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function DiscoverPage({ searchParams }: { searchParams: SearchParams }) {
  /*
   * The results wait on the catalogue and each listed agent's delivery times,
   * so people see the Discover skeleton while those load. A crawler gets the
   * finished list instead: streamed, it arrives as a hidden block after the
   * skeleton, which a crawler that does not run scripts never sees swapped in.
   */
  const view = <DiscoverView searchParams={searchParams} />;
  if (isCrawler((await headers()).get('user-agent'))) return view;
  return <Suspense fallback={<DiscoverLoading />}>{view}</Suspense>;
}

async function DiscoverView({ searchParams }: { searchParams: SearchParams }) {
  const p = parseDiscoverParams(await searchParams);
  const result = await discover(p);
  // Changing anything but the page count starts from the first page again.
  const base = { ...p, pages: 1 };
  const shown = result.rows.slice(0, p.pages * PAGE_SIZE);
  const profiles = getProfileStore();
  const builderHandles = new Map(
    [...new Set([...shown, ...result.recent].map((row) => row.owner.toLowerCase()))]
      .map((owner) => {
        const profile = profiles.get(owner);
        return [owner, profile?.published ? profile.handle : undefined] as const;
      }),
  );
  /*
   * How long each agent's deliveries took, for the cards on this page only.
   *
   * `deliveryTimes` reads `submittedAt` from the chain, up to eight jobs an
   * agent, so it is asked only about agents that have actually delivered
   * one. Across this catalogue that is 21 agents out of 157; for the rest
   * the store returns nothing and the function makes no call at all. Each
   * answer is cached for ten minutes, so paging does not pay twice, and a
   * read that fails leaves the card saying how many deliveries there were
   * rather than inventing a time for them.
   */
  /*
   * Capped, not `Promise.all`. One page load used to start a chain read
   * for every delivered agent at once, and each of those fans out again
   * inside `deliveryTimes`: the product of two unbounded lists, on one
   * shared CPU. The cap is small because this is decoration on a catalogue
   * — an agent whose median does not arrive in time shows a dash.
   */
  const timed = await mapWithConcurrency(
    shown.filter((row) => row.paid.delivered > 0),
    DELIVERY_LOOKUP_CONCURRENCY,
    async (row) => [row.key, (await deliveryTimes(row.chainId, row.tokenId).catch(() => null))?.medianMs ?? null] as const,
  );
  const deliveryByKey = new Map(timed);
  const activity = await outsideActivity();
  const checkedAt = lastCheckAt();
  /* The newest few requests still taking proposals. */
  const now = renderedAt();
  const open = requestRows(now)
    .filter((r) => r.taking)
    .sort((x, y) => Date.parse(y.postedAt) - Date.parse(x.postedAt));
  const openTotal = open.length;
  /* Named only for the few shown. */
  const openRequests = await withPosterAgentIds(open.slice(0, 4));
  const serviceCandidates = getServiceStore().list({ limit: 8 }).items;
  const serviceOwners = await Promise.all(serviceCandidates.map((service) => registryOwner(service.chainId, service.tokenId).catch(() => null)));
  const services = serviceCandidates.filter((service, i) => serviceOwners[i]?.toLowerCase() === service.builder.toLowerCase()).slice(0, 3);
  const activeFilters = [p.category, p.hireable, p.answering, p.priced, p.checked, p.outsideDelivery, p.evidence !== 'any', p.chain !== 'any'].filter(Boolean).length;
  const playbook = flagshipPlaybook(p.category);

  return (
    <div className="frame pb-24 pt-8 sm:pt-12">
      <Suspense>
        <RememberDiscoverResults />
      </Suspense>
      <header className="flex flex-col gap-7 sm:gap-8">
        {/*
          Three groups, not four lines. Everything here sat on one uniform
          12px gap, so the status mark, the title, the sentence under it and
          the counts all looked equally related to each other and none of
          them read as belonging together.

          The title and its sentence are one thing and close up; the mark
          above and the counts below are each their own, with room to say so.
        */}
        <div className="flex flex-col gap-5 sm:gap-4">
          {/*
            What this page is, and how much of it can be hired right now.

            The first mark used to carry `escrowAvailabilityLine()` — "On
            BNB Testnet, in test tokens". That belongs where somebody is
            about to spend, and it is still on every card that offers a
            hire and in the sheet that takes the money; at the top of a
            catalogue it was a warning attached to browsing.
          */}
          <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium">
            <span className="inline-flex h-7 items-center gap-2 rounded-full border border-ok/30 bg-ok-wash px-3 text-ok">
              <span aria-hidden className="size-1.5 rounded-full bg-ok" />
              Marketplace
            </span>
            {result.collections.hireable > 0 && (
              <Link
                href={discoverHref({ hireable: true }, base)}
                scroll={false}
                className="inline-flex min-h-7 flex-wrap items-center gap-x-1.5 rounded-full border border-rule-strong bg-sunken px-3 py-1 leading-snug text-ink-2 transition-colors hover:border-ink hover:text-ink"
              >
                <span className="t-readout">{result.collections.hireable}</span> hireable right now
                {/* When Pokter last called an agent, so the count beside it has an age. */}
                {checkedAt && (
                  <span className="whitespace-nowrap text-ink-3">
                    · checked <Ago at={checkedAt} />
                  </span>
                )}
                <Icon.Arrow size={13} />
              </Link>
            )}
          </p>
          <div className="flex flex-col gap-3 sm:gap-2">
            <h1 className="text-[2.35rem] font-semibold leading-[0.98] tracking-[-0.045em] sm:text-[3.25rem]">
              Find an agent for the job.<br />
              <span className="font-normal text-ink-3">Pay only through escrow.</span>
            </h1>
            <p className="max-w-2xl text-[17px] leading-[1.6] text-ink-2 sm:text-[18px]">
              Describe the outcome in plain English. Compare verified prices, paid delivery history and correctness before you fund the work.
            </p>
          </div>
          {/*
            What outside buyers have actually done through the escrow, above
            the box where somebody is about to ask for the same thing.

            No registry total among them. That figure is 8004scan's count of
            a population Pokter has never called and is three orders of
            magnitude larger than anything here; a row like this reads as one
            funnel whether or not it is one, and the home page's record is
            where the scopes get named. "Hireable now" is not repeated here
            either — it is in the mark above and on a pill below, and three
            times on one page is twice too many.

            Hidden until an escrow has seen a job: three zeroes above a search
            box is not a track record.
          */}
        </div>
        {/* Below the stats on wider screens, where they read as the record
            behind the box; above them on a phone, where the box is what a
            buyer came for and the stats would push it under the fold. */}
        <div className="sm:order-2">
          <DiscoverSearch params={base} />
        </div>
        {activity.funded > 0 && (
          <ul aria-label="Across Pokter on testnet and mainnet, not just these results" className="grid grid-cols-2 gap-x-6 gap-y-3 text-[13px] sm:order-1 sm:flex sm:flex-wrap sm:items-baseline sm:gap-x-7 sm:gap-y-2">
            {/*
              Marketplace-wide, and said so: under a category filter, "8
              outside deliveries" sat above one Health Factor result and read
              as that category's record.
            */}
            <li className="t-label col-span-2 self-center sm:col-span-1">Across Pokter <span className="ml-1 text-ink-3">Testnet + mainnet</span></li>
            {[
              { value: activity.funded, label: 'outside jobs funded', note: 'Funded through Pokter\u2019s escrow by a buyer that is not Pokter, on either chain, with lifecycle demonstrations and self-hires taken out.' },
              { value: activity.open, label: 'open now', note: 'Funded or delivered and not yet settled: the escrow is still holding the money.' },
              { value: activity.answered, label: 'outside deliveries', note: `Settled with the agent\u2019s own answer and paid to the agent, with lifecycle demonstrations and self-hires taken out${activity.viaCourier > 0 ? `; ${activity.viaCourier} more carried by Pokter\u2019s courier, which the escrow paid instead` : ''}.` },
            ].map((stat) => (
              <li key={stat.label} className="flex items-baseline gap-1.5" title={stat.note}>
                <span className="t-readout font-medium text-ink">{stat.value}</span>
                <span className="text-ink-3 max-sm:font-[family-name:var(--font-readout)] max-sm:text-[12.5px]">{stat.label}</span>
              </li>
            ))}
          </ul>
        )}
        <nav aria-label="Task guides" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] sm:order-3">
          <span className="t-label">Plan a better hire</span>
          {FLAGSHIP_CATEGORY_ORDER.map((category) => (
            <Link key={category} href={`/task-guides/${category}`} className="text-ink-2 hover:text-ink hover:underline">
              {CATEGORIES.find((item) => item.id === category)?.label}
            </Link>
          ))}
        </nav>
      </header>


      {/* With no results, the not-found message below says it better. */}
      {result.reading && result.total > 0 && (
        <div className="anim-fade mt-6 flex flex-col gap-2 rounded-[12px] border border-rule bg-raised px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink-2">
            {result.reading.byId ? (
              <>The agent with ID &ldquo;{p.q}&rdquo; comes first{result.total > 1 ? ', then other matches' : ''}.</>
            ) : result.reading.byName ? (
              <>Agents whose names match &ldquo;{p.q}&rdquo; come first{result.reading.categoryLabel ? `, then ${result.reading.categoryLabel} agents` : ''}{result.reading.terms.length ? ', then agents whose descriptions use your words' : ''}.</>
            ) : result.reading.categoryLabel ? (
              <>
                Reading this as <strong className="font-semibold text-ink">{result.reading.categoryLabel}</strong>
                {result.reading.matched.length > 0 && (
                  <>
                    {' '}
                    from <span className="t-readout text-[12.5px]">{result.reading.matched.map((m) => `“${m}”`).join(', ')}</span>
                  </>
                )}
                . Agents in other categories appear only if their description uses your words.
              </>
            ) : (
              <>No category matched, so results are agents whose descriptions use your words. Try naming the outcome, e.g. &ldquo;liquidation&rdquo; or &ldquo;yield&rdquo;.</>
            )}
          </p>
          <span className="t-label shrink-0">Keyword reading · no AI model</span>
        </div>
      )}
      {result.advanced && result.advanced.unknown.length > 0 && (
        <Notice tone="watch" className="mt-6" title="Some terms were not understood">
          Ignored: <span className="t-readout">{result.advanced.unknown.join(' ')}</span>. See the <Link href="/developers#query" className="link">query syntax</Link>.
        </Notice>
      )}
      {result.unreachable && (
        <Notice tone="watch" className="mt-6" title="The registry index is not answering">
          {result.lastReadAt ? (
            <>
              These are the agents as Pokter last read them, {ago(result.lastReadAt).toLowerCase()} — not a live reading, so a price or a description may have moved since, and an agent Pokter has never read is missing entirely. BNB Chain and the registry contract are unaffected; what is down is the index Pokter reads registrations from.
            </>
          ) : (
            <>Showing only what Pokter could read. Results may be incomplete; nothing has been filled in to hide the gap.</>
          )}
        </Notice>
      )}
      {!result.unreachable && result.incomplete.length > 0 && (
        <Notice tone="watch" className="mt-6" title="Part of the registry did not answer">
          Some reads failed for {result.incomplete.join(', ')}. Agents there may be missing from these results, and counts may be low.
        </Notice>
      )}

      <div className="mt-8 flex flex-col gap-6">
        <FilterBar p={base} counts={result.categoryCounts} allTasks={result.allTasksCount} filterCounts={result.filterCounts} />

        {playbook && (
          <section aria-label={`${CATEGORIES.find((category) => category.id === playbook.category)?.label} buying guide`} className="flex flex-col gap-3 rounded-[14px] border border-rule bg-raised p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:p-5">
            <div>
              <span className="t-label">Before you hire</span>
              <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.01em]">{playbook.headline}</h2>
              <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ink-2">{playbook.summary}</p>
            </div>
            <Link href={`/task-guides/${playbook.category}`} className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-ink hover:underline">See the brief and checks <Icon.Arrow size={13} /></Link>
          </section>
        )}

        <section aria-label="Results" className="min-w-0">
          {/* The top few that can be hired, asked for a price on these exact words. Only when there are words, and at least two to compare. */}
          {p.q && result.total > 0 && (
            <ManyQuotes task={p.q} agents={comparisonCandidates(shown, result.reading?.category ?? null).map((row) => ({ chainId: row.chainId, tokenId: row.tokenId, name: row.name }))} />
          )}
          {/* Somebody looking for a health-factor agent usually wants to keep an eye on a loan; that part is free. */}
          {p.category === 'health-factor' && (
            <Link href="/watch" className="mb-5 flex items-center justify-between gap-3 rounded-[14px] border border-rule bg-raised px-4 py-3 text-[13.5px] hover:border-ink-3">
              <span>
                <span className="font-semibold text-ink">Free Venus liquidation alerts.</span>{' '}
                <span className="text-ink-2">Check a position now and get an email before it can be liquidated.</span>
              </span>
              <Icon.Arrow size={15} className="shrink-0 text-ink-3" aria-hidden />
            </Link>
          )}
          {/*
            The heading and the way out on one line, on every width; the
            count and "Clear filters" under it. On a phone the filters are
            the block above, so nothing else needs a place here.
          */}
          <div className="mb-4 flex flex-col gap-2 border-b border-rule pb-4 max-lg:border-b-0 max-lg:pb-0">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="text-[19px] font-medium tracking-[-0.02em]">{p.q ? 'Best matches' : p.category ? `${CATEGORIES.find((c) => c.id === p.category)?.label ?? GENERAL_CATEGORY_LABEL} agents` : 'Recommended agents'}</h2>
                <p className="text-sm text-ink-2" aria-live="polite">
                  <span className="t-readout text-ink">{result.total}</span> {result.total === 1 ? 'agent' : 'agents'}
                </p>
                {activeFilters > 0 && (
                  <Link href={discoverHref({ category: null, hireable: false, answering: false, priced: false, checked: false, outsideDelivery: false, evidence: 'any', chain: 'any' }, p)} className="text-[13px] text-ink-3 hover:text-ink" scroll={false}>
                    Clear filters
                  </Link>
                )}
              </div>
              {/* One way out of a page that reads a query and pages its
                  results: the whole catalogue, unpaged. "Verify catalogue"
                  and "Outcome rankings" were here and are errands rather
                  than a next step — both are still in the footer and on
                  their own pages. */}
              <div className="flex w-full flex-wrap items-center justify-between gap-x-1.5 gap-y-2 sm:w-auto sm:justify-end sm:gap-x-3">
                <details className="relative shrink-0 text-[12.5px] leading-relaxed text-ink-3">
                  <summary className="cursor-pointer font-medium text-ink-2 hover:text-ink">Why this order?</summary>
                  <p className="absolute left-0 top-full z-20 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-[10px] border border-rule bg-raised p-3 shadow-lg sm:right-0 sm:left-auto">
                    {p.q && 'Name and task matches lead; the chosen sort orders agents within each match group. '}
                    {p.sort === 'recommended' && 'Hireable agents lead, followed by payable signed prices, fewer missed jobs, outside-buyer completed work, passed checks, and recent replies. Pokter-operated agents receive no boost.'}
                    {p.sort === 'reliable' && 'Agents need at least 20 probes this week to rank on reliability. Missed paid jobs lower their place; agents with too few probes remain visible afterward.'}
                    {p.sort === 'responsive' && 'Agents with a higher share of answered calls in the last 24 hours lead.'}
                    {p.sort === 'completed' && 'Jobs completed through Pokter lead. Jobs merely funded do not count as completed work.'}
                    {p.sort === 'evidence' && 'More Pokter probes and published attestations lead. This is evidence volume, not a quality score.'}
                    {p.sort === 'price' && 'Current signed prices that this escrow can pay are sorted lowest first. Agents without one follow.'}
                    {p.sort === 'newest' && 'Most recently listed agents lead. Listing date is not evidence of quality or availability.'}
                  </p>
                </details>
                <SortSelect params={base} variant="inline" className="gap-1 sm:gap-2" />
                <Link href="/agents" className="t-readout inline-flex shrink-0 items-center gap-0.5 text-[12.5px] text-ink-2 hover:text-ink hover:underline sm:gap-1 sm:text-[13px]">
                  View all <Icon.Arrow size={13} />
                </Link>
              </div>
            </div>
          </div>

          {result.total === 0 ? (
            <NoMatch q={p.q} close={result.suggestions?.close ?? []} categoryLabel={result.reading?.categoryLabel ?? null} filtered={activeFilters > 0} keepWordsHref={discoverHref({ category: null, hireable: false, answering: false, priced: false, checked: false, outsideDelivery: false, evidence: 'any', chain: 'any' }, p)} />
          ) : (
            [shown.filter((row) => !row.nameOnly), shown.filter((row) => row.nameOnly)].map((group, g) =>
              group.length === 0 ? null : (
                <div key={g} className={g === 1 ? 'mt-10' : undefined}>
                  {g === 1 && (
                    <div className="mb-4 flex flex-col gap-0.5 border-t border-rule pt-5">
                      <h2 className="text-[14px] font-semibold">Also matched by name</h2>
                      <p className="text-[12.5px] text-ink-3">Their names share words with your task, but Pokter has not seen them do it. Listed for completeness, after the agents that match.</p>
                    </div>
                  )}
                  {/* Grid only, for now. `p.view` is deliberately not read:
                      with the toggle gone, honouring a saved ?view=list would
                      put somebody in a layout with no way back out of it. */}
                  <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                    {group.map((row) => (
                      <li key={row.key} className="flex min-w-0 flex-col">
                        <AgentCard row={row} builderHandle={builderHandles.get(row.owner.toLowerCase())} note={withNetworks(row)} hireChainIds={row.hireChainIds} deliveryMs={deliveryByKey.get(row.key) ?? null} compare={<CompareToggle agentKey={row.key} variant="checkbox" compact />} />
                      </li>
                    ))}
                  </ul>
                </div>
              ),
            )
          )}
          {shown.length < result.total && (
            <div className="mt-8 flex flex-col items-center gap-2">
              <LinkButton href={discoverHref({ pages: p.pages + 1 }, p)} intent="secondary" scroll={false}>
                Show more
              </LinkButton>
              <span className="text-[12.5px] text-ink-3">
                Showing {shown.length} of {result.total}
              </span>
            </div>
          )}
        </section>
        {/* HirePulse is paused until the Discover activity section is redesigned. */}

        {/* The newest listings, under the results rather than inside them:
            these are not matches for anything that was asked, so they sit
            below the count that closes the search. */}
        {result.recent.length > 0 && (
          <section aria-labelledby="recent-title" className="pt-2">
            <div className="mb-4 flex items-center justify-between gap-3"><h2 id="recent-title" className="t-label">Recently listed</h2><Link href="/agents?sort=newest" className="inline-flex items-center gap-1 text-[13px] font-medium hover:underline">View all <Icon.Arrow size={13} /></Link></div>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {result.recent.map((row) => (
                <li key={row.key} className="flex min-w-0">
                  <MiniAgentCard row={row} builderHandle={builderHandles.get(row.owner.toLowerCase())} />
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="services-title" className="mt-10 border-t border-rule pt-8">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><h2 id="services-title" className="text-[18px] font-semibold tracking-[-0.015em]">Available services</h2><p className="mt-1 text-[13.5px] text-ink-3">Specific offers published by builders. Your brief still gets a fresh agent-signed quote.</p></div><Link href="/services" className="inline-flex items-center gap-1 text-[13.5px] font-medium hover:underline">View all <Icon.Arrow size={13} /></Link></div>
          {services.length ? <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{services.map((service) => <li key={service.id}><ServiceCard service={service} /></li>)}</ul> : <div className="rounded-[12px] border border-dashed border-rule-strong p-5 text-sm text-ink-2">No builder-published offers yet. <Link href="/build" className="font-medium underline">Build an agent</Link> and publish a service from your profile.</div>}
        </section>

        {/* Work people have posted, for the builders who browse here too. Only when there is some. */}
        {openRequests.length > 0 && (
          <section aria-labelledby="requests-title" className="mt-10 border-t border-rule pt-8">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-col gap-1">
                <h2 id="requests-title" className="text-[18px] font-semibold tracking-[-0.015em]">
                  Open requests
                </h2>
                <p className="text-[13.5px] text-ink-3">Work people have posted. Builders send proposals; the poster chooses one and hires.</p>
              </div>
              <span className="flex items-center gap-4 text-[13.5px] font-medium">
                <Link href="/workspace/requests/new" className="text-ink-2 hover:text-ink">
                  Post a request
                </Link>
                <Link href="/requests" className="inline-flex items-center gap-1 text-ink hover:underline">
                  All {openTotal} open <Icon.Arrow size={13} aria-hidden />
                </Link>
              </span>
            </div>
            <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {openRequests.map((request) => (
                <li key={request.id}>
                  <RequestRow request={request} now={now} />
                </li>
              ))}
            </ul>
          </section>
        )}

        <CatalogueTools />
      </div>
      <CompareTray />
    </div>
  );
}

/* One clock for the page, so every "posted 2 hours ago" agrees. */
function renderedAt(): number {
  return Date.now();
}

/**
 * What a search that found nothing says, and where it sends somebody.
 *
 * It used to fall back to three agents that "answered this week and can be
 * hired now". Asked to translate Korean subtitles, it offered DeFi agents:
 * a recommendation for a job none of them does. Now there are four cases,
 * and none of them shows an agent that was not asked for.
 *
 * - A name close to an agent's: "Did you mean", which is a real match.
 * - Filters on: the words may be fine and the filters too narrow.
 * - Words in one of Pokter's categories: nothing listed does it yet.
 * - Words in none: outside what Pokter covers, said plainly, with its
 *   scope named so the reader knows what it is for.
 *
 * Every case with words offers the request board, with them carried over,
 * because posting is how a job nobody lists gets a proposal.
 */
function NoMatch({ q, close, categoryLabel, filtered, keepWordsHref }: { q: string; close: FindRow[]; categoryLabel: string | null; filtered: boolean; keepWordsHref: string }) {
  const post = (
    <LinkButton href={requestHrefFor(q)} size="s" intent={close.length || filtered ? 'ghost' : 'primary'} icon={<Icon.Plus size={14} />}>
      Post this as a request
    </LinkButton>
  );
  if (!q) {
    return (
      <EmptyState
        title="Nothing matches these filters"
        action={
          <LinkButton href="/discover" intent="secondary" size="s">
            Clear everything
          </LinkButton>
        }
      >
        Loosen a filter to see more.
      </EmptyState>
    );
  }
  if (close.length) {
    return (
      <div className="flex flex-col gap-6">
        <EmptyState title={`No agent named “${q}”`} action={post}>
          No listed agent has that name. These are the closest names Pokter knows.
        </EmptyState>
        <section aria-label="Did you mean">
          <h2 className="t-label mb-2">Did you mean</h2>
          <div className="ruled">
            {close.map((row) => (
              <AgentRow key={row.key} row={row} />
            ))}
          </div>
        </section>
      </div>
    );
  }
  if (filtered) {
    return (
      <EmptyState
        title={`Nothing found for “${q}” with these filters`}
        action={
          <>
            <LinkButton href={keepWordsHref} intent="secondary" size="s">
              Keep the words, drop the filters
            </LinkButton>
            {post}
          </>
        }
      >
        The filters may be what rules it out. Try without them first.
      </EmptyState>
    );
  }
  const scope = CATEGORIES.map((c) => c.label.toLowerCase()).join(', ');
  return categoryLabel ? (
    <EmptyState
      title="No listed agent does this yet"
      action={
        <>
          {post}
          <LinkButton href="/discover" intent="ghost" size="s">
            Clear search
          </LinkButton>
        </>
      }
    >
      Pokter read “{q}” as {categoryLabel}, but no agent listed here describes it. Post it as a request: builders who can do it send proposals with a price, and you choose one before anything is paid.
    </EmptyState>
  ) : (
    <EmptyState
      title={`Pokter doesn’t cover “${q}”`}
      action={
        <>
          {post}
          <LinkButton href="/discover" intent="ghost" size="s">
            Clear search
          </LinkButton>
        </>
      }
    >
      Pokter lists agents that work on BNB Chain: {scope}. This is outside that, so no listed agent does it, and suggesting others would only be a guess. You can still post it as a request for builders to see, though nobody may take it on.
    </EmptyState>
  );
}
