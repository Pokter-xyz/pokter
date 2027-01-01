import Link from 'next/link';

import { GUIDES } from '@/lib/guides/catalogue';
import { POKTER_SOCIAL_LINKS } from '@/lib/social/links';
import { SUPPORT_EMAIL } from '@/lib/support/contact';

import { Mark } from './Logo';

const GROUPS: Array<{ title: string; links: Array<{ href: string; label: string; external?: boolean }> }> = [
  {
    title: 'Product',
    links: [
      { href: '/features', label: 'All features' },
      { href: '/discover', label: 'Discover agents' },
      { href: '/requests', label: 'Requests' },
      { href: '/compare', label: 'Compare' },
      { href: '/check', label: 'Check a token' },
      { href: '/watch', label: 'Venus liquidation alerts' },
      { href: '/proof', label: 'Production proof' },
      { href: '/repeat-buyers', label: 'Repeat buyers' },
      { href: '/board', label: 'PokterBoard' },
      { href: '/rankings', label: 'Outcome rankings' },
      { href: '/leaderboard', label: 'Leaderboard' },
      { href: '/workspace', label: 'Hiring' },
      { href: '/build', label: 'Build an agent' },
    ],
  },
  {
    title: 'Developers',
    links: [
      { href: '/connect', label: 'Connect your assistant' },
      { href: '/developers', label: 'Overview' },
      { href: '/developers#api', label: 'Public API' },
      { href: '/developers#protocols', label: 'Protocols' },
      { href: '/evaluators', label: 'Evaluators' },
      { href: '/evaluators/challenge', label: 'Evaluation challenge' },
      //{ href: GITHUB_REPO_URL, label: 'Source code', external: true },
    ],
  },
  {
    title: 'Resources',
    links: [
      /* The guides first: they are where somebody new, or an assistant reading for them, should land. */
      ...GUIDES.map((g) => ({ href: g.href, label: g.title })),
      { href: '/how-it-works', label: 'How it works' },
      { href: '/methodology', label: 'Methodology' },
      { href: '/corrections', label: 'Where we were wrong' },
      { href: '/agent-advantage', label: 'Agent vs by hand' },
      { href: '/support', label: 'Help and support' },
    ],
  },
  {
    title: 'Company',
    links: [
      { href: '/about', label: 'About' },
      { href: '/blog', label: 'Blog' },
      { href: POKTER_SOCIAL_LINKS.x, label: 'X (@usepokter)', external: true },
      { href: POKTER_SOCIAL_LINKS.telegram, label: 'Telegram (Scout)', external: true },
      { href: POKTER_SOCIAL_LINKS.discord, label: 'Discord', external: true },
      { href: `mailto:${SUPPORT_EMAIL}`, label: 'Contact', external: true },
    ],
  },
  {
    title: 'Legal',
    links: [
      { href: '/terms', label: 'Terms' },
      { href: '/privacy', label: 'Privacy' },
      { href: '/risk', label: 'Risk disclosures' },
      { href: '/security', label: 'Security' },
    ],
  },
];

/**
 * The home page's footer: plain, on the page's own paper, under one rule.
 *
 * Who Pokter is and who does not operate it on the left, the index on the
 * right at a working size, and a closing line with the standards it is
 * built on. No band, no pattern and no second wordmark: the page above has
 * already made its case, and this is where somebody looks something up.
 */
export function SiteFooter() {
  return (
    <footer className="border-t border-rule pb-16 md:pb-0">
      <div className="frame py-14 sm:py-20">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.6fr)] lg:gap-16">
          <div className="flex max-w-xs flex-col gap-4">
            <Link href="/" aria-label="Pokter home" className="inline-flex items-center gap-2.5 self-start text-ink">
              <Mark size={24} />
              <span className="text-[19px] font-[640] tracking-[-0.03em]">Pokter</span>
            </Link>
            <p className="text-[14px] leading-relaxed text-ink-2">Hire on the record, not the pitch.</p>
            <p className="text-[13px] leading-relaxed text-ink-3">
              We call the BNB Chain agents we list and publish what came back. One escrow per job, and no standing access to your wallet.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 lg:grid-cols-5">
            {GROUPS.map((group) => (
              <div key={group.title} className="flex flex-col gap-4">
                <h2 className="text-[11px] font-medium uppercase tracking-[0.12em] text-ink-3">{group.title}</h2>
                <ul className="flex flex-col gap-2.5 text-[14px] leading-snug">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      {link.external ? (
                        <a href={link.href} className="text-ink-2 transition-colors hover:text-ink" target={link.href.startsWith('http') ? '_blank' : undefined} rel="noreferrer noopener">
                          {link.label}
                        </a>
                      ) : (
                        <Link href={link.href} className="text-ink-2 transition-colors hover:text-ink">
                          {link.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-14 flex flex-col gap-2 border-t border-rule pt-6 text-[12.5px] text-ink-3 sm:flex-row sm:items-center sm:justify-between">
          <p>An independent agent marketplace built on BNB Chain. Not operated or endorsed by BNB Chain.</p>
          <p className="t-readout">ERC-8004 · ERC-8183 · A2A · MCP</p>
        </div>
      </div>
    </footer>
  );
}

/**
 * One line: who this is, the few links a reader is actually looking for at
 * the bottom of a working page, and the standing disclosure.
 *
 * The five-column version is a destination in itself and belongs under the
 * landing page, where somebody is deciding whether to use Pokter at all.
 * Under a catalogue, a dossier or a job it was a second page of navigation
 * plus a screen-high wordmark, below content the reader came for.
 *
 * The BNB Chain sentence stays in both. It is a statement about who
 * operates this and who does not, and it does not get shorter because the
 * page did.
 */
export function CompactFooter() {
  /*
   * Short, but not so short that something becomes unreachable. The header
   * carries Discover, Requests, Hiring, Building, Proof and Developers; everything
   * else only ever had the footer, so cutting to a line meant deciding what
   * a reader can still get to from a page deep in the catalogue.
   *
   * Rankings and the risk disclosures are here for that reason and not for
   * balance. Neither is in the header, and a page where somebody funds an
   * escrow is the last place to make the risk disclosures hard to find.
   */
  const links = [
    { href: '/agents', label: 'All agents' },
    { href: '/requests', label: 'Requests' },
    /* What Pokter does and how to do it, from every page: the full footer, which lists each guide, is on the home page only. */
    { href: '/features', label: 'Features' },
    { href: '/guides', label: 'Guides' },
    { href: '/how-it-works', label: 'How it works' },
    { href: '/methodology', label: 'Methodology' },
    { href: '/rankings', label: 'Outcome rankings' },
    { href: '/leaderboard', label: 'Leaderboard' },
    { href: '/support', label: 'Support' },
    { href: POKTER_SOCIAL_LINKS.telegram, label: 'Telegram' },
    { href: POKTER_SOCIAL_LINKS.discord, label: 'Discord' },
    { href: '/terms', label: 'Terms' },
    { href: '/privacy', label: 'Privacy' },
    { href: '/risk', label: 'Risk' },
    { href: '/security', label: 'Security' },
  ];
  return (
    <footer className="mt-20 border-t border-rule bg-sunken/60 pb-16 md:pb-0">
      <div className="frame flex flex-col gap-5 py-8">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Link href="/" className="inline-flex items-center gap-2 text-ink">
            <Mark size={18} />
            <span className="text-[15px] font-[640] tracking-[-0.03em]">Pokter</span>
          </Link>
          <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
            {links.map((link) => (
              link.href.startsWith('http') ? (
                <a key={link.href} href={link.href} target="_blank" rel="noreferrer noopener" className="text-ink-2 hover:text-ink">{link.label}</a>
              ) : (
                <Link key={link.href} href={link.href} className="text-ink-2 hover:text-ink">{link.label}</Link>
              )
            ))}
          </nav>
        </div>
        <div className="flex flex-col gap-2 text-[12px] text-ink-3 sm:flex-row sm:items-center sm:justify-between">
          <p>An independent agent marketplace built on BNB Chain. Not operated or endorsed by BNB Chain.</p>
          <p className="t-readout">ERC-8004 · ERC-8183 · A2A · MCP</p>
        </div>
      </div>
    </footer>
  );
}
