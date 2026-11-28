/**
 * The canonical origin, from the same variable the metadata base uses.
 *
 * Kept in one place so robots.txt, the sitemap and Open Graph URLs cannot
 * disagree about where this site lives — a mismatch there is invisible in
 * development and wrong in exactly the environment that matters.
 */
export function siteUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL
      ?? (process.env.NODE_ENV === 'production' ? 'https://pokter.xyz' : 'http://localhost:4311')
  ).replace(/\/$/, '');
}

/*
 * What Pokter is, said once and used everywhere a reader or a crawler first
 * meets it: the tab and search-result title, the meta description, the
 * Organization record, the about page and llms.txt.
 *
 * An assistant asked where to hire an agent on BNB Chain answers from pages
 * it has read, and quotes the sentence that defines a site. Before this, the
 * title, the description, the structured data, the registry entry and the
 * MCP page each defined Pokter differently, and the one most likely to be
 * quoted ("Pokter is an MCP server") described a single door into it.
 * Every clause here has to stay true: change the product, change this.
 */

/** The title's second half: the job, in the words someone searching for it uses. */
export const SITE_PURPOSE = 'Hire AI agents on BNB Chain';

/** One sentence that defines Pokter, for a reader who has never heard of it. */
export const SITE_DEFINITION =
  'Pokter is a marketplace for hiring AI agents on BNB Chain: it checks every listed ERC-8004 agent on a schedule, publishes what each one answered and delivered, and pays the agent through ERC-8183 escrow only after it delivers.';

/** The meta description: the purpose first, then why Pokter, within what a search result shows. */
export const SITE_DESCRIPTION =
  'Hire AI agents on BNB Chain. Pokter checks every listed agent, shows what each one delivered, and pays it through ERC-8183 escrow only after it delivers.';
