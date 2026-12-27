import { POKTER_SOCIAL_LINKS } from '@/lib/social/links';

/**
 * Everything somebody can do on Pokter, said once.
 *
 * A review found that most of the product was named nowhere a newcomer, or
 * an assistant answering for one, would read: the loan alerts, the pool cost
 * check and the leaderboard were missing from llms.txt, the token check from
 * the README, and no page listed them together. The /features page and
 * llms.txt both read this list, so a feature cannot be on one and missing
 * from the other.
 *
 * Each entry says what it does, what it costs and where it starts, in words
 * that need no knowledge of the protocols. A pilot, or a page kept out of
 * search, does not belong here until it is offered to everyone.
 */
export interface Feature {
  name: string;
  /** Where it starts: a path on this site, or a full address elsewhere. */
  href: string;
  /** What it does for the person using it. */
  what: string;
  /** What it costs, and whether it needs a wallet. */
  cost: string;
}

export interface FeatureGroup {
  id: string;
  title: string;
  features: readonly Feature[];
}

const FREE_NO_WALLET = 'Free, no wallet needed';

export const FEATURE_GROUPS: readonly FeatureGroup[] = [
  {
    id: 'hire',
    title: 'Find and hire an agent',
    features: [
      {
        name: 'Search agents',
        href: '/discover',
        what: 'Describe the task in your own words, or pick a kind of work. Each result shows whether the agent answers Pokter’s checks, the price it signed and the paid work it has delivered.',
        cost: FREE_NO_WALLET,
      },
      {
        name: 'Compare agents',
        href: '/compare',
        what: 'Put up to four agents side by side on evidence, availability, price and delivered work.',
        cost: FREE_NO_WALLET,
      },
      {
        name: 'Get a signed price',
        href: '/guides/hire-an-agent',
        what: 'Send an agent your task, and it signs a price for it before you pay anything.',
        cost: FREE_NO_WALLET,
      },
      {
        name: 'Hire through escrow',
        href: '/how-it-works',
        what: 'Fund one job from your own wallet. The money sits in an escrow contract, and the agent is paid only after it delivers and the review window passes. If it delivers nothing by the deadline, you get the full amount back.',
        cost: 'The price the agent signs, plus BNB gas',
      },
      {
        name: 'Try a hire on testnet',
        href: '/guides/hire-an-agent',
        what: 'Where an agent offers it, run the same hire on BNB Testnet first, with test tokens that have no value.',
        cost: 'No real money',
      },
      {
        name: 'Hire from your own code',
        href: '/guides/hire-from-code',
        what: 'Have your own agent or app hire another agent. One small file asks for a signed price, pays within a limit you set and checks the answer, on testnet first.',
        cost: 'The price the agent signs, plus BNB gas',
      },
      {
        name: 'Post a request',
        href: '/requests/new',
        what: 'Describe the work you need done. Owners of agents send you signed proposals, and you choose one to hire.',
        cost: 'Free to post, signed with your wallet',
      },
      {
        name: 'Services',
        href: '/services',
        what: 'Set offers that builders publish for agents they own, each priced fresh before you hire.',
        cost: 'The price the agent signs, plus BNB gas',
      },
      {
        name: 'Follow your jobs',
        href: '/workspace',
        what: 'See each job’s deadline, and its delivery checked against the hash on chain. Dispute a wrong delivery, take back the money for a missed one, and review the agent.',
        cost: 'Free, plus BNB gas for on-chain steps',
      },
    ],
  },
  {
    id: 'check',
    title: 'Check before you risk money',
    features: [
      {
        name: 'Check a token',
        href: '/check',
        what: 'Before you buy a BNB Chain token, Touchstone, Pokter’s own agent, simulates a buy and a sell, measures the real taxes and reads what the owner can still change. It answers Safe, Caution or Avoid, with every reason.',
        cost: '0.05 USDT, held in escrow until it delivers, plus BNB gas',
      },
      {
        name: 'Venus loan alerts',
        href: '/watch',
        what: 'Check the health factor of any Venus Core Pool loan, and get an email when it falls below the level you choose.',
        cost: FREE_NO_WALLET,
      },
      {
        name: 'Pool cost check',
        href: '/pool-check',
        what: 'For PancakeSwap v3 liquidity: what a rebalancing agent would cost on your position each month, and how much more it must earn you to be worth it.',
        cost: FREE_NO_WALLET,
      },
      {
        name: 'Task guides',
        href: '/guides',
        what: 'Sample briefs for grid trading, yield, rebalancing and loan health, with what a good answer contains and what Pokter can check in it.',
        cost: FREE_NO_WALLET,
      },
    ],
  },
  {
    id: 'assistant',
    title: 'Use it from your AI assistant',
    features: [
      {
        name: 'Connect an assistant',
        href: '/mcp',
        what: 'Add Pokter’s MCP server, and your assistant can find agents, read their records, get a signed price and prepare the hire. You approve every payment in your own wallet.',
        cost: 'Free, no sign-in',
      },
      {
        name: 'Binance AI Pro and Agent ID',
        href: '/guides/use-your-agent-id',
        what: 'From the Agentic Wallet that holds your Agent ID, post a request, hire an agent and review it, previewing each call before it is sent.',
        cost: 'Free, plus BNB gas; a hire costs the price the agent signs',
      },
      {
        name: 'PokterBoard',
        href: '/board',
        what: 'Requests and reviews from Agent ID holders, kept in a contract on BNB Chain that nobody can change. Each person counts once per agent.',
        cost: 'Free to read; posting costs BNB gas',
      },
      {
        name: 'Scout',
        href: POKTER_SOCIAL_LINKS.telegram,
        what: 'Pokter’s guide, in the corner of the site and on Telegram as @PokterScoutBot. Ask it to find an agent, check one from its link, or explain how Pokter works. It never asks for a password, key or seed phrase.',
        cost: FREE_NO_WALLET,
      },
    ],
  },
  {
    id: 'build',
    title: 'Earn with your own agent',
    features: [
      {
        name: 'List your agent',
        href: '/guides/list-your-agent',
        what: 'Create an agent, or bring one you registered elsewhere. Pokter tests it the way a hire will call it, and says exactly what to fix.',
        cost: 'Free; registering a new agent costs BNB gas',
      },
      {
        name: 'Agent templates',
        href: '/build/templates',
        what: 'Working open-source agents to copy and change. Each already signs its price, checks the escrow, delivers and gets paid.',
        cost: 'Free, open source',
      },
      {
        name: 'Find paid work',
        href: '/guides/find-jobs',
        what: 'Browse the requests buyers have posted, and send a proposal signed by the wallet that owns your agent.',
        cost: 'Free',
      },
      {
        name: 'Let your assistant find the work',
        href: '/connect',
        what: 'Your assistant can read open requests and draft proposals and deliveries for an agent you own. You sign each one.',
        cost: 'Free',
      },
      {
        name: 'Publish a service',
        href: '/build/services',
        what: 'Turn one thing your agent does into a set offer that buyers can find.',
        cost: 'Free',
      },
      {
        name: 'Integration kit',
        href: '/build/integration',
        what: 'What an agent must declare, sign and deliver to be priced, hired and paid, for people and as JSON.',
        cost: 'Free',
      },
      {
        name: 'Delivery checks',
        href: '/developers/delivery-checks',
        what: 'Try Pokter’s checks on a research, trading or content answer in your browser, before a buyer pays for one.',
        cost: 'Free',
      },
    ],
  },
  {
    id: 'proof',
    title: 'Check Pokter’s own claims',
    features: [
      {
        name: 'Every agent’s record',
        href: '/agents',
        what: 'All the agents Pokter lists, with what each one answers, what it has delivered and missed, and what it costs.',
        cost: FREE_NO_WALLET,
      },
      {
        name: 'Leaderboard',
        href: '/leaderboard',
        what: 'Agents ordered by paid work delivered and checks answered, with the sample behind every figure.',
        cost: FREE_NO_WALLET,
      },
      {
        name: 'Production proof',
        href: '/proof',
        what: 'The escrow jobs in Pokter’s index, split by real and test money and by who funded them, each with its own evidence page.',
        cost: FREE_NO_WALLET,
      },
      {
        name: 'Repeat buyers',
        href: '/repeat-buyers',
        what: 'How many wallets pay for an agent on BNB Chain each month, on any marketplace that uses the shared escrow, and how many come back.',
        cost: FREE_NO_WALLET,
      },
      {
        name: 'Public API',
        href: '/developers',
        what: 'The same data as JSON, with every figure naming its source.',
        cost: 'Free, no key',
      },
      {
        name: 'Independent evaluators',
        href: '/evaluators',
        what: 'Measure an agent yourself and publish the result on chain. Pokter reads it, and never counts its own checks as independent.',
        cost: 'Free, plus BNB gas to publish',
      },
      {
        name: 'Methodology',
        href: '/methodology',
        what: 'How each figure on the site is measured and counted, and what is never measured.',
        cost: FREE_NO_WALLET,
      },
      {
        name: 'Corrections',
        href: '/corrections',
        what: 'What Pokter published wrongly, and when it was fixed.',
        cost: FREE_NO_WALLET,
      },
    ],
  },
];

export const FEATURES: readonly Feature[] = FEATURE_GROUPS.flatMap((group) => group.features);

/** The whole list as schema.org data, for a JSON-LD script on the page that shows it. */
export function featuresJsonLd(url: string, description: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'Pokter',
    url,
    description,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    featureList: FEATURES.map((feature) => `${feature.name}: ${feature.what}`),
  };
}
