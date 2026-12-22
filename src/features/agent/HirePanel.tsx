import Link from 'next/link';
import { DEFAULT_BUDGET_LABEL } from '@/lib/erc8183/pricing';
import { chainLabel, escrowMoney } from '@/lib/network/presentation';
import { cn } from '@/lib/ui/cn';
import { buttonClass, LinkButton } from '@/ui/Button';
import { Icon } from '@/ui/icons';
import { NetworkRow } from '@/ui/Network';
import { PAYMENT_TERMS } from '@/lib/erc8183/payment-terms';
import type { AgentProfile } from './profile';
import { mainnetHireBlocked } from '@/lib/hire/mainnet-blocked';
import { defaultHireToken, escrowMoney as tokenMoney, paymentTokenAt } from '@/lib/network/tokens';
import { AskForPrice } from './AskForPrice';
import { CopyForAssistant } from './CopyForAssistant';
import { assistantHirePrompt } from '@/lib/hire/assistant-prompt';
import { siteUrl } from '@/lib/site';
import { utcWhen } from '@/lib/jobs/evidence-view';

/*
 * Every amount named by the route it belongs to, and by what it is. Only a
 * current signed quote is an "escrow quote"; an expired one is the last
 * signed escrow quote, and a budget the agent never signed is a budget.
 * Pay-per-call (x402) is another route with its own prices, which Pokter
 * does not take, so an amount here never stands for it.
 *
 * An expired quote says when it expired, and that the price a hire is
 * held to is a new one signed for the buyer's own brief. "Expired" with no
 * date left a reader to guess whether it lapsed a minute or a month ago,
 * and the stored quote was signed for Pokter's standing price enquiry, not
 * for anything the reader has written. `expired` is for the phone bar,
 * which has room for the word and not the sentence.
 */
export function priceSummary(p: AgentProfile) {
  if (p.quote) {
    if (p.quote.current) return { headline: p.quote.label, caption: 'Escrow quote · signed by the agent', signed: true, expired: false };
    const when = utcWhen(p.quote.expiresAt);
    return { headline: p.quote.label, caption: `Last signed escrow quote · expired${when ? ` ${when}` : ''}; a quote for your brief is asked for before payment`, signed: true, expired: true };
  }
  if (p.suggestion) return { headline: p.suggestion.label, caption: 'Suggested escrow budget · it has not signed a quote', signed: false, expired: false };
  return { headline: DEFAULT_BUDGET_LABEL, caption: 'Default escrow budget · it has not signed a quote', signed: false, expired: false };
}

/**
 * The money a hire from this panel is funded in, as one sentence.
 *
 * It read "Paid in real $U on BNB Chain" for every agent, including the one
 * that signs in USDT — a buyer holding only $U would learn otherwise at the
 * wallet. A hire is funded in the token the agent signed, so that is what
 * is named. $U is named only where it is true: no signed price, so the hire
 * is a $U budget the buyer sets. A price signed on another chain (the
 * testnet trial of a mainnet-priced agent) is not the money spent here, so
 * it is not named as if it were.
 */
export function hireMoneySentence(p: Pick<AgentProfile, 'quote' | 'escrow'>): string {
  const chainId = p.escrow.chainId;
  if (p.quote) {
    const token = p.quote.settlementChainId === chainId ? paymentTokenAt(chainId, p.quote.currency) : null;
    if (token) return `Paid in ${tokenMoney(chainId, token)}.`;
    return chainId === 97 ? 'Test tokens only.' : 'Its signed price is not in a token this escrow funds.';
  }
  const budget = defaultHireToken(chainId);
  return budget ? `Paid in ${tokenMoney(chainId, budget)}.` : 'Test tokens only.';
}

/*
 * Which money a hire spends sits with the price, as the network row
 * (`NetworkRow`): "0.10 $U" is a real cost on one chain and faucet
 * currency on the other, and the number looks identical either way.
 */

/** One bordered card of the panel. Its parts are ruled apart, edge to edge. */
const CARD = 'overflow-hidden rounded-[16px] border border-rule bg-raised';

/** What protects the money, in the order a buyer worries about it. Each line is a way in to `PAYMENT_TERMS`, never a softer version. */
const PROTECTIONS = [
  { icon: Icon.Lock, text: 'Held in escrow, with time to dispute', more: 'The agent is paid after the review window.' },
  { icon: Icon.Refresh, text: 'Reclaim it all if nothing is delivered', more: 'After the deadline, back to the funding wallet.' },
  { icon: Icon.Key, text: 'No standing access to your wallet', more: 'One payment, one job.' },
];

/**
 * The decision panel, down the side of the page: two cards, with who built
 * the agent as a third under them (`BuilderIdentity`).
 *
 * The first is the decision, each part ruled off from the next: what it
 * costs, in what money, what could go wrong, then the ways to hire, in a
 * browser or through the buyer's own assistant. The warnings sit above the
 * button, not below it. The second is what protects the payment, and it is
 * the one that grows, so the three fill the side of any window.
 */
export function HirePanel({ profile }: { profile: AgentProfile }) {
  const price = priceSummary(profile);
  /* An expired price says two things: which price this is, and that the buyer gets their own. */
  const [route, next] = price.caption.split('; ');
  const hireHref = `/hire/${profile.chainId}/${profile.tokenId}`;
  const blocked = mainnetHireBlocked(profile);
  /*
   * Nowhere to send a brief at all: no endpoint, or a card naming no
   * interface. Neither a paid hire nor a testnet trial can reach it, since
   * the trial carries the brief to the same place, so no button leads
   * there. A missing negotiate skill is not this: a trial can still reach
   * a card that offers other skills. Nor is a card Pokter could not read
   * (`card-unreadable`), which is a failed check and not a fact about the
   * agent — withdrawing the buttons over one would hide a working agent.
   */
  const unreachable = profile.hireBlocker?.code === 'no-endpoint' && !profile.hireBlocker.transient;
  /* Hired on mainnet by default, and on testnet for free as well. */
  const testnetToo = !unreachable && profile.escrowOptions.length > 1 && profile.escrowOptions.includes(97) && profile.escrow.chainId !== 97;
  const trial = !unreachable && profile.trialAvailable;
  const canHire = profile.hireable && !unreachable && !blocked;
  return (
    <aside aria-label="Hire this agent" data-scout-avoid className="flex flex-col gap-3 lg:flex-[1_0_auto]">
      <div className={cn(CARD, 'shrink-0')}>
        <div className="px-5 pb-3 pt-3.5">
          <span className="t-label">Price per job</span>
          <p className="mt-1 text-[2.125rem] font-semibold leading-none tracking-[-0.035em] text-ink tabular-nums">{price.headline}</p>
          <p className="mt-2.5 flex items-start gap-1.5 text-[12.5px] leading-snug text-ink-2">
            {price.signed && <Icon.Shield size={13} className="mt-0.5 shrink-0 text-ok" />}
            {route}
          </p>
          {next && <p className="panel-extra mt-1 text-[12.5px] leading-snug text-ink-3">{next.charAt(0).toUpperCase() + next.slice(1)}.</p>}
        </div>
        <NetworkRow chainId={profile.escrow.chainId} className="border-t border-rule bg-sunken/50 px-5 py-2" />
        {/*
          Why it cannot be priced, from the latest sweep: said where its owner
          looks, with the part of the integration kit that explains the fix.
        */}
        {profile.hireBlocker && (
          <div className="border-t border-rule px-5 py-3.5">
            {/* A check that did not run is not a price that failed, so it is not headed as one. */}
            <p className="mb-1 text-[13px] font-semibold text-ink">
              {profile.hireBlocker.code === 'card-unreadable'
                ? 'Pokter could not check this one'
                : profile.hireBlocker.transient
                  ? 'No escrow quote at the last check'
                  : 'Why it cannot be hired through escrow'}
            </p>
            <p className="text-[12.5px] leading-snug text-ink-2">{profile.hireBlocker.reason}</p>
            <p className="mt-1.5 text-[12px] text-ink-3">
              Is this your agent? <Link href={profile.hireBlocker.fix.href} className="link">{profile.hireBlocker.fix.label}</Link> explains the fix.
              {profile.hireBlocker.observedAt ? ` Checked ${new Date(profile.hireBlocker.observedAt).toUTCString().slice(5, 22)} UTC.` : ''}
            </p>
            {/* Only for a reason that will not pass on its own: a buyer can tell the owner they wanted it. */}
            {!profile.hireBlocker.transient && <AskForPrice chainId={profile.chainId} tokenId={profile.tokenId} asks={profile.priceAsks} />}
          </div>
        )}
        {profile.warnings.length > 0 && (
          /* Folded so the price and the hire button stay together; the
             heading keeps the count and the warning colour, so closing it
             never hides that there is something to read. */
          <details className="group border-t border-rule bg-watch-wash/60 px-5 py-2">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[13px] font-semibold text-watch [&::-webkit-details-marker]:hidden">
              <Icon.Alert size={15} /> Before you hire
              <span className="font-normal text-ink-2">
                · {profile.warnings.length} {profile.warnings.length === 1 ? 'thing' : 'things'} to know
              </span>
              <Icon.ChevronRight size={14} className="ml-auto text-ink-3 transition-transform duration-200 group-open:rotate-90" />
            </summary>
            <ul className="mt-1.5 flex list-disc flex-col gap-1 pl-5 text-[12.5px] leading-snug text-ink-2">
              {profile.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </details>
        )}
        <div className="flex flex-col gap-2 border-t border-rule px-5 py-3">
          {unreachable ? (
            /*
             * Said for all three `no-endpoint` cases, so it claims only what
             * they share. An MCP-only agent is one of them: it was told
             * "nothing can be sent to this agent" and that it becomes hireable
             * "when its operator connects a running agent", while Pokter was
             * probing it over MCP and this same page was listing its MCP tools.
             */
            <p className="text-[13px] text-ink-2">Both a paid hire and the free trial carry the brief over A2A, and there is nowhere to send it, so neither can complete. The reason above is what has to change.</p>
          ) : profile.hireable && blocked ? (
            /* A known reason the hire cannot complete: no purchase button that leads to it. */
            <p className="text-[13px] text-ink-2">A paid job on {chainLabel(56)} cannot complete until the reason above is fixed, because the escrow needs the agent&rsquo;s signed price.</p>
          ) : profile.hireable ? (
            <LinkButton href={hireHref} intent="primary" size="l" className="w-full" trailing={<Icon.Arrow size={16} />}>
              Hire {profile.name.length > 22 ? 'this agent' : profile.name}
            </LinkButton>
          ) : (
            <p className="text-[13px] text-ink-2">{profile.testnetRelay && profile.escrowOptions.length === 0 ? profile.testnetRelay.note : 'Pokter cannot route a paid job to this agent: no reachable provider wallet was found.'}</p>
          )}
          {/* The two ways in that cost nothing, side by side under the one that does. */}
          {(testnetToo || trial) && (
            <div className="flex gap-2">
              {testnetToo && (
                <a href={`${hireHref}?escrow=97`} className={buttonClass('secondary', 's', 'h-9 min-w-0 flex-1 px-2')}>
                  {blocked ? 'Try free on testnet' : 'Hire free on testnet'}
                </a>
              )}
              {/* A plain anchor: native hash navigation fires hashchange, which the tabs listen for. */}
              {trial && (
                <a href="#try" className={buttonClass('secondary', 's', 'h-9 min-w-0 flex-1 px-2')}>
                  Try it free first
                </a>
              )}
            </div>
          )}
          {profile.testnetRelay && profile.escrowOptions.length > 0 && (
            <p className="text-[12px] leading-snug text-ink-3">
              {profile.testnetRelay.status === 'unknown' ? 'Testnet: Pokter is checking that this agent answers relayed briefs. Try again in a minute.' : 'Not offered on testnet: it does not answer a brief Pokter relays to it.'}
            </p>
          )}
          {canHire && (
            <>
              <span aria-hidden className="panel-extra flex items-center gap-3 py-0.5 text-[12px] text-ink-3 before:h-px before:flex-1 before:bg-rule after:h-px after:flex-1 after:bg-rule">
                or
              </span>
              <CopyForAssistant prompt={assistantHirePrompt({ origin: siteUrl(), chainId: profile.chainId, tokenId: profile.tokenId })} />
            </>
          )}
        </div>
        <p className="panel-note border-t border-rule bg-sunken/50 px-5 py-2 text-[12px] leading-snug text-ink-3">
          You review everything before any wallet opens. {hireMoneySentence(profile)}
        </p>
      </div>

      {/*
        A tall window has room for what each line means and a short one keeps
        the lines, so who built the agent is still in view. The full terms are
        one press away on both, in the wording every page takes from
        PAYMENT_TERMS.
      */}
      <div className={cn(CARD, 'flex flex-col lg:flex-[1_0_auto]')}>
        <h2 className="panel-terms t-label border-b border-rule bg-sunken/50 px-5 py-2">How your payment is protected</h2>
        <ul className="flex flex-1 flex-col divide-y divide-rule">
          {PROTECTIONS.map((line) => (
            <li key={line.text} className="flex flex-1 items-center gap-3 px-5 py-1.5">
              <line.icon size={16} className="shrink-0 text-ink-2" aria-hidden />
              <span className="flex min-w-0 flex-col">
                <span className="text-[13px] font-medium leading-snug text-ink">{line.text}</span>
                <span className="panel-terms text-[12px] leading-snug text-ink-3">{line.more}</span>
              </span>
            </li>
          ))}
        </ul>
        <details className="group border-t border-rule">
          <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-2 text-[13px] font-medium text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            How the payment works
            <Icon.ChevronRight size={14} className="text-ink-3 transition-transform duration-200 group-open:rotate-90" aria-hidden />
          </summary>
          <div className="flex flex-col gap-2 px-5 pb-3.5 text-[12.5px] leading-snug text-ink-2">
            {next && <p>{next.charAt(0).toUpperCase() + next.slice(1)}.</p>}
            <p>
              On {chainLabel(profile.escrow.chainId)}. {PAYMENT_TERMS.held}
            </p>
            <p>{PAYMENT_TERMS.undelivered}</p>
            <p>One payment, one job: nothing is granted over your wallet, so there is nothing to revoke.</p>
          </div>
        </details>
      </div>
    </aside>
  );
}

/** Phones get the decision as a bar at the thumb, above the tab bar. */
export function MobileHireBar({ profile }: { profile: AgentProfile }) {
  const price = priceSummary(profile);
  const money = escrowMoney(profile.escrow.chainId);
  if (!profile.hireable || mainnetHireBlocked(profile)) return null;
  return (
    <div data-hire-bar className={cn('fixed inset-x-0 bottom-[calc(56px+max(12px,env(safe-area-inset-bottom)))] z-30 border-t border-rule bg-[color-mix(in_oklab,var(--raised)_94%,transparent)] px-4 py-3 backdrop-blur-md lg:hidden')}>
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col">
          <span className="flex items-baseline gap-1.5">
            <span className="t-readout text-[15px]">{price.headline}</span>
            {/* The "~" is a suggested budget, which the desktop panel says in its caption; say it here too. */}
            {!price.signed && <span className="text-[11.5px] text-ink-3">escrow budget, no signed quote</span>}
            {/* The desktop caption dates it; the bar only has room to say the number is no longer a standing price. */}
            {price.expired && <span className="text-[11.5px] text-ink-3">last signed, expired</span>}
          </span>
          {/*
            The bar showed a bare number and "Escrowed until delivered", so
            on a phone — where this is the primary call to action and the
            panel above is off screen — nothing said whether the amount was
            real. The money comes first; the warning count follows.
          */}
          <span className="truncate text-[11.5px]">
            <span className={money.real === false ? 'font-semibold text-watch' : 'font-semibold text-ink-2'}>
              {money.money ?? money.network}
            </span>
            <span className="text-ink-3">
              {' · '}
              {profile.warnings.length > 0
                ? `${profile.warnings.length} thing${profile.warnings.length > 1 ? 's' : ''} to know first`
                : `escrowed on ${money.network}`}
            </span>
          </span>
        </div>
        <LinkButton href={`/hire/${profile.chainId}/${profile.tokenId}`} intent="primary">
          Hire
        </LinkButton>
      </div>
    </div>
  );
}
