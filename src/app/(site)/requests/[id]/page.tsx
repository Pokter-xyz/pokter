import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { WithdrawRequest } from '@/features/briefs/BriefActions';
import { FreeCheck } from '@/features/briefs/FreeCheck';
import { RequestDetail } from '@/features/briefs/RequestDetail';
import { PostOnBoard } from '@/features/briefs/PostOnBoard';
import { ago } from '@/features/briefs/RequestRow';
import { amountText, requestCategoryLabel, requestTokenOf, type Brief } from '@/lib/briefs/model';
import { proposalCards } from '@/features/briefs/proposal-cards';
import { orderProposals, PROPOSAL_ORDER_NOTE } from '@/lib/briefs/proposal-order';
import { ProposalList } from '@/features/briefs/ProposalList';
import { closingDate, RequestTerms } from '@/features/briefs/RequestTerms';
import { escrowMoney, explorerBaseFor } from '@/lib/network/presentation';
import { BOARD_CHAIN_ID } from '@/lib/board/contract';
import { agentIdHandles } from '@/lib/board/server';
import { acceptsProposals, requestStatus } from '@/lib/briefs/model';
import { getBriefStore } from '@/lib/briefs/store';
import { readProposalPrefill } from '@/lib/briefs/public-view';
import { hireForChosenProposal } from '@/lib/briefs/hired';
import { displaySymbol, tokenIdentity } from '@/lib/network/tokens';
import { getJobStore } from '@/lib/erc8183/store';
import { houseChecker } from '@/lib/house/free-checks';
import { Address } from '@/ui/Data';
import { AgentIdName } from '@/ui/AgentIdName';
import { AvatarImage } from '@/ui/AvatarImage';
import { avatarUrl } from '@/lib/ui/avatar-art';
import { publicIdentity } from '@/lib/profiles/identity';
import { profilePath } from '@/lib/profiles/model';
import { getProfileStore } from '@/lib/profiles/store';
import { Notice } from '@/ui/Feedback';
import { Icon } from '@/ui/icons';
import { NetworkTag } from '@/ui/Network';
import { shareMetadata } from '@/lib/og/share';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const brief = getBriefStore().get(id);
  const title = brief?.title ?? 'Request';
  const description = brief?.targetBuilder
    ? 'A builder-directed request on Pokter. Review the task and any proposal before a separate wallet-confirmed hire.'
    : 'An open request on Pokter. Review the task and any proposal before a separate wallet-confirmed hire.';
  return { title, description, ...(brief && { alternates: { canonical: `/requests/${id}` } }), ...shareMetadata({ title: `${title} · Pokter request`, description }) };
}

export default async function BriefPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const store = getBriefStore();
  const brief = store.get(id);
  if (!brief) notFound();
  const bids = store.bidsFor(id);
  const cards = orderProposals(
    await proposalCards(bids),
    ({ bid, row }) => ({ bid, verdict: row?.verdict ?? null, outsideCompleted: row?.paid.outsideCompleted ?? 0 }),
    brief.awardedBidId,
  );
  const taking = acceptsProposals(brief);
  const poster = publicIdentity(brief.poster);
  /* A published profile is the name its owner chose here; without one, the handle of the Agent ID the wallet holds, if any. */
  const posterHandle = poster ? null : ((await agentIdHandles([brief.poster])).get(brief.poster.toLowerCase()) ?? null);
  const targetProfile = brief.targetBuilder ? getProfileStore().get(brief.targetBuilder) : null;
  const targetName = targetProfile?.published ? targetProfile.displayName || `@${targetProfile.handle}` : 'the selected builder';
  const chosenBid = brief.awardedBidId ? bids.find((bid) => bid.id === brief.awardedBidId) : undefined;
  const hire = chosenBid
    ? hireForChosenProposal(getJobStore().byClient(brief.poster), brief, chosenBid)
    : null;
  const hired = hire && !hire.returned ? hire : null;
  /* Pokter's free check, when it ran one on this request: the result as the agent returned it, and the agent that ran it. */
  const freeCheck = store.houseCheckPublished(id);
  const checker = freeCheck ? houseChecker(freeCheck.agent) : null;
  const said = requestStatus({ ...brief, hired: Boolean(hired) });
  const status = { label: said.label, tone: said.tone === 'ended' ? 'border-rule-strong text-ink-3' : 'border-ok/30 bg-ok-wash text-ok' };

  return (
    <div className="frame pb-24 pt-8 sm:pt-12">
      <Link href="/requests" className="inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-ink">
        <Icon.ChevronLeft size={14} /> Requests
      </Link>

      {sp.posted === '1' && brief.state === 'open' && (
        <Notice tone="ok" title={brief.targetBuilder ? 'Your custom request is live' : 'Your request is live'} className="mt-5">
          {brief.targetBuilder ? `Listed for ${targetName} in their Pokter workspace. Only their currently owned agents can propose through Pokter.` : 'Builders can send proposals now.'} Proposals appear here and under Hiring → My requests. Nothing is funded until you hire.
        </Notice>
      )}

      <RequestDetail
        request={{ id: brief.id, title: brief.title, chainId: brief.chainId, deliverDays: brief.deliverDays, budgetU: brief.budgetU, budgetRaw: brief.budgetRaw, paymentToken: brief.paymentToken, poster: brief.poster, targetBuilder: brief.targetBuilder }}
        taking={taking}
        ended={said.tone === 'ended'}
        prefill={taking ? readProposalPrefill(sp) : null}
        head={
          <div className="flex flex-col gap-3">
            <span className={`inline-flex h-6 w-fit items-center rounded-full border px-2.5 text-[12px] font-medium ${status.tone}`}>{status.label}</span>
            {brief.targetBuilder && <p className="text-[13px] text-ink-2">Custom request for <Link href={profilePath(brief.targetBuilder, targetProfile?.published ? targetProfile.handle : null)} className="font-medium text-ink underline">{targetName}</Link></p>}
            <RequestTerms
              content={brief}
              part="head"
              facts={false}
              byline={
                <>
                  Posted by{' '}
                  {poster ? (
                    <Link href={poster.href} className="inline-flex items-center gap-1.5 align-middle font-medium text-ink-2 hover:text-ink hover:underline">
                      <AvatarImage src={poster.avatar} fallback={avatarUrl(brief.poster.toLowerCase())} name={poster.name} size={20} className="rounded-full" eager />
                      {poster.name}
                    </Link>
                  ) : posterHandle ? (
                    <>
                      {/* The name first, and the address beside it, so the wallet that signed stays one look away. */}
                      <AgentIdName wallet={brief.poster} handle={posterHandle} />{' '}
                      <Address address={brief.poster} chainExplorer={false} className="align-middle text-ink-3" />
                    </>
                  ) : (
                    <Address address={brief.poster} chainExplorer={false} />
                  )}
                  {posterHandle
                    ? brief.proof === 'board'
                      ? ', posted on PokterBoard from that wallet'
                      : `, signed with that wallet${brief.board ? ' and posted on PokterBoard' : ''}`
                    : brief.proof === 'board'
                      ? ', posted on PokterBoard from their wallet with an Agent ID'
                      : `, signed with their wallet${brief.board ? ' and posted on PokterBoard with an Agent ID' : ''}`}
                  {/* Posted from a request Pokter drafted (`/board/try`): the holder chose and posted it, in Pokter's words. */}
                  {brief.boardRef ? ', in wording Pokter suggested' : null}
                </>
              }
            />
          </div>
        }
        summary={<RequestSummary brief={brief} proposals={bids.length} now={renderedAt()} />}
      >
        <RequestTerms content={brief} part="body" facts={false} />

        {/* Only while it takes proposals: withdrawing one that already closed would change nothing but its label. */}
        {taking && (
          <div className="flex justify-start">
            <WithdrawRequest briefId={brief.id} poster={brief.poster} />
          </div>
        )}

        {/* The poster's own: post it on PokterBoard with their Agent ID, or close the post once it stops taking proposals. Nothing for anyone else. */}
        <PostOnBoard briefId={brief.id} poster={brief.poster} />

        {/* An answer to the request, ahead of the proposals: free, run by Pokter, and labelled as neither a job nor a proposal. */}
        {freeCheck?.content && checker && (
          <FreeCheck
            check={{ ...freeCheck, content: freeCheck.content }}
            checker={{ shortName: checker.shortName, href: `/agents/${checker.chainId}/${checker.agentId}`, chainId: checker.chainId, notChecked: checker.notChecked }}
          />
        )}

        {/* Under the request, so the terms and the answers to them read as one page; the form is beside them. */}
        <section aria-labelledby="proposals-title" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="proposals-title" className="t-label">
              Proposals ({bids.length})
            </h2>
            {/* Only where there is an order to explain, and a record on at least one card that it was made from. */}
            {cards.length > 1 && cards.some((card) => card.row) && <p className="text-[12.5px] text-ink-3">{brief.awardedBidId ? 'The chosen proposal comes first.' : PROPOSAL_ORDER_NOTE}</p>}
          </div>
          {bids.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-[14px] border border-dashed border-rule-strong px-5 py-8 text-center">
              <span className="grid size-10 place-items-center rounded-full bg-sunken text-ink-2">
                <Icon.Doc size={18} />
              </span>
              <p className="text-[14.5px] font-medium">{taking ? 'No proposals yet.' : 'No proposals were sent.'}</p>
              {taking && <p className="text-[13px] text-ink-3">Be the first to propose a solution.</p>}
            </div>
          ) : (
            <ProposalList
              cards={cards}
              now={renderedAt()}
              request={{ id: brief.id, poster: brief.poster, chainId: brief.chainId, deliverDays: brief.deliverDays, budgetU: brief.budgetU, budgetRaw: brief.budgetRaw, paymentToken: brief.paymentToken, state: brief.state, awardedBidId: brief.awardedBidId }}
              hire={hire}
            />
          )}
        </section>
      </RequestDetail>
    </div>
  );
}

/* One clock for every "sent 2 hours ago" on the page. */
function renderedAt(): number {
  return Date.now();
}

/**
 * The request's terms as a builder prices them, budget first. Times are
 * given in UTC so the page reads the same wherever it is rendered.
 */
function RequestSummary({ brief, proposals, now }: { brief: Brief; proposals: number; now: number }) {
  const money = escrowMoney(brief.chainId);
  const testnet = money.real === false;
  /* The request's own token; a request from before tokens is $U. Unknown is said, not shown as $U. */
  const token = requestTokenOf(brief);
  const symbol = token ? displaySymbol(token) : 'unknown token';
  const category = requestCategoryLabel(brief.category);
  const days = (n: number) => (n === 1 ? '1 day' : `${n} days`);
  const rows: Array<[string, React.ReactNode]> = [
    ['Posted', ago(brief.postedAt, now)],
    ['Posted at', `${new Date(brief.postedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC`],
    /* The same Mainnet or Testnet tag as the request's card. The budget above says "test" on test money, and "Paid in" names the token, chain and contract. */
    ['Network', <NetworkTag key="n" chainId={brief.chainId} />],
    ...(token && !token.offered
      ? ([['Paid in', <span key="t" className="t-readout wrap-anywhere text-[12px]">{tokenIdentity(token)}{token.disclosure ? ` · ${token.disclosure}` : ''}</span>]] as Array<[string, React.ReactNode]>)
      : []),
    ['Delivery', `${days(brief.deliverDays)} after hiring`],
    ['Proposals close', brief.closesAt ? closingDate(brief.closesAt) : 'When one is chosen'],
    ['Proposals', String(proposals)],
    ...(category ? ([['Category', category]] as Array<[string, React.ReactNode]>) : []),
    ['Who can propose through Pokter', brief.targetBuilder ? 'Only agents currently owned by the selected builder' : 'Any agent’s owner'],
    /* Posted by its poster with an Agent ID: the board's own request number, linked to the transaction that posted it. */
    ...(brief.board
      ? ([
          [
            'On PokterBoard',
            <span key="b">
              <a href={`${explorerBaseFor(BOARD_CHAIN_ID)}/tx/${brief.board.tx}`} target="_blank" rel="noreferrer noopener" className="link">
                Request #{brief.board.requestId}
              </a>
              {brief.board.closedTx ? ' · closed' : ` · until ${new Date(brief.board.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}`}
            </span>,
          ],
        ] as Array<[string, React.ReactNode]>)
      : []),
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <span className="t-label">Proposed budget</span>
        <span className="t-readout text-[34px] leading-none tracking-[-0.02em] text-ink">
          {amountText(brief.budgetU)} <span className="text-[18px] text-ink-2">{testnet ? `test ${symbol}` : symbol}</span>
        </span>
      </div>
      <dl className="ruled rounded-[12px] border border-rule bg-paper px-4 text-[13px]">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 py-2.5">
            <dt className="shrink-0 text-ink-3">{label}</dt>
            <dd className="text-right font-medium text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
