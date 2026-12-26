import type { ScanAgent, ScanAgentDetail } from '@/lib/scan/types';

/**
 * Classification works off list rows and full detail alike; detail rows simply
 * carry `tags`, which is the strongest signal we have.
 */
export type ClassifiableAgent = ScanAgent | ScanAgentDetail;

/**
 * The agent categories the marketplace must treat equally.
 * `unclassified` is deliberately not one of them — it is the holding pen for
 * work that does not fit a current marketplace shelf.
 *
 * Token safety joined the four because an agent that screens a contract
 * before anyone buys it had nowhere to go: it classified as noise, failed the
 * category check, and could not be listed however well it worked. The other
 * four all answer a question about a position somebody already holds. This
 * one answers the question asked before there is a position, which is the
 * earliest point at which evidence is worth anything.
 */
export type Category =
  | 'rebalancing'
  | 'grid-trading'
  | 'yield'
  | 'health-factor'
  | 'token-safety'
  | 'research'
  | 'trading'
  | 'content';

export type Classification = Category | 'unclassified';

/** Display name for work that has no specific category; the stored id stays stable. */
export const GENERAL_CATEGORY_LABEL = 'General';

/**
 * A publisher saying none of the listed categories fits, as opposed to not having
 * chosen yet.
 *
 * Studio once required one of the original five to register, so an agent that fits
 * none had to claim one — and a declared tag is close to decisive in the
 * classifier, so the claim became the description buyers read. Pokter's
 * own evidence agent went out tagged `token-safety`, and its page told
 * readers it reports on what a token contract can do to a holder. That
 * is the marketplace publishing a false claim about an agent to satisfy
 * its own form.
 *
 * These agents can appear under General when they have a hireable listing,
 * without claiming a task-specific correctness check.
 */
export const NO_CATEGORY = 'none';

export interface CategoryMeta {
  id: Category;
  label: string;
  /** What this kind of agent does, in the user's terms. */
  blurb: string;
  /** The question a user is really asking when they browse this category. */
  question: string;
  accent: string;
}

/**
 * How many listings per category, per chain, the catalogue shows: Discover,
 * search, the public agents API and the home page all read this deep.
 *
 * Also how deep the sweep reads (`SWEEP_PER_CATEGORY`), and that is the
 * point of keeping it here. The sweep took twelve a category while the
 * catalogue showed up to four hundred, so agents with working addresses sat
 * on Discover with no probe on record at all.
 */
export const CATALOGUE_PER_CATEGORY = 400;

/*
 * What a buyer gets, not what the strategy is called.
 *
 * These blurbs described agents that act: keeping weights on target, running
 * a ladder, moving capital, watching a loan and acting before liquidation.
 * Nothing hired here does any of that. Every task template ends "Do not
 * execute transactions", and delegated execution is disabled outright, so
 * what arrives is an assessment. A category that promises management and
 * delivers a report is the exact gap this marketplace exists to expose in
 * other people's agents.
 */
export const CATEGORIES: CategoryMeta[] = [
  {
    id: 'rebalancing',
    label: 'Rebalancing',
    blurb: 'Reports how far your weights have drifted, and what restoring them would take.',
    question: 'Would this have kept my allocation on target without overtrading?',
    accent: 'sky',
  },
  {
    id: 'grid-trading',
    label: 'Grid Trading',
    blurb: 'Reports whether a buy-low/sell-high range still fits how the market is moving.',
    question: 'Does its range still match how this market is actually moving?',
    accent: 'violet',
  },
  {
    id: 'yield',
    label: 'Yield Optimisation',
    blurb: 'Compares yield routes, net of gas and impermanent loss.',
    question: 'Is it chasing headline APY, or net of gas and impermanent loss?',
    accent: 'emerald',
  },
  {
    id: 'health-factor',
    label: 'Health Factor',
    blurb: 'Reports a loan\'s health factor and how far it sits from liquidation.',
    question: 'How close is the position, and whose numbers is that from?',
    accent: 'amber',
  },
  {
    id: 'token-safety',
    label: 'Token Safety',
    blurb: 'Reports what a token contract can do to a holder before you buy it.',
    question: 'Can I sell this again, and who can change that after I buy?',
    accent: 'rose',
  },
  {
    id: 'research',
    label: 'Research',
    blurb: 'Investigates a question and delivers a report with named sources.',
    question: 'Can I trace the report’s claims back to its sources?',
    accent: 'sky',
  },
  {
    id: 'trading',
    label: 'Trading',
    blurb: 'Reviews a trade or proposes a strategy with its assumptions and risks.',
    question: 'What supports this trade, and what would invalidate it?',
    accent: 'violet',
  },
  {
    id: 'content',
    label: 'Content',
    blurb: 'Creates written content from a brief, with sources where factual claims need them.',
    question: 'Does the work follow my brief, and can I check its factual claims?',
    accent: 'amber',
  },
];

/**
 * Keyed by `Classification`, not `Category`, so a lookup for an agent
 * that belongs to no category is a miss rather than a type error. An
 * agent reached by name has no category, and every reader of this map
 * already handles `undefined` by showing the General label.
 */
export const CATEGORY_BY_ID = new Map<Classification, CategoryMeta>(
  CATEGORIES.map((c) => [c.id, c]),
);

/**
 * Keyword evidence per category. Ordered by strength: a term in `strong` is
 * close to decisive, `weak` terms only matter in combination.
 */
const SIGNALS: Record<Category, { strong: string[]; weak: string[] }> = {
  rebalancing: {
    strong: ['rebalanc', 'portfolio weight', 'target allocation', 'drift'],
    weak: ['portfolio', 'allocation', 'index', 'basket', 'weighting'],
  },
  'grid-trading': {
    strong: ['grid trad', 'grid bot', 'grid strategy', 'dca bot'],
    weak: ['grid', 'range', 'ladder', 'market making', 'spread', 'dca'],
  },
  yield: {
    strong: ['yield optimi', 'yield aggregat', 'auto-compound', 'autocompound', 'apy optimi'],
    weak: ['yield', 'apy', 'apr', 'farming', 'staking', 'vault', 'lending', 'compound'],
  },
  'token-safety': {
    strong: [
      'honeypot',
      'rug pull',
      'rugpull',
      'token safety',
      'contract safety',
      'pre-trade safety',
      'sell tax',
      'buy tax',
      'mint authority',
      'can i sell',
      'sellability',
    ],
    weak: [
      'bep-20',
      'bep20',
      'erc-20',
      'scam',
      'risk signal',
      'lp lock',
      'liquidity lock',
      'ownership renounc',
      'proxy',
      'blacklist',
      'screen',
      'holder',
    ],
  },
  'health-factor': {
    strong: [
      'health factor',
      'liquidation protect',
      'anti liquidation',
      'liquidation risk',
      'loan health',
      'lending position',
      'collateral ratio',
    ],
    weak: ['liquidation', 'collateral', 'ltv', 'borrow', 'loan', 'margin call', 'monitor'],
  },
  research: {
    strong: ['market research', 'onchain research', 'on-chain research', 'research report', 'due diligence', 'cited research'],
    weak: ['research', 'investigation', 'fact checking', 'source analysis'],
  },
  trading: {
    strong: ['trading agent', 'trading bot', 'execute trades', 'trade execution', 'spot trading', 'trading strategy', 'token snip'],
    weak: ['trading', 'swap execution', 'order execution', 'trade signal'],
  },
  content: {
    strong: ['content creation', 'content writer', 'copywriting', 'social media content', 'blog writing'],
    weak: ['article writing', 'newsletter', 'marketing copy', 'content'],
  },
};

export interface CategoryScore {
  category: Category;
  confidence: number;
  /** The exact terms that drove the match, so the UI can show its working. */
  matched: string[];
}

/**
 * Registry text arrives with separators baked into names ("yield-optimizer.agent",
 * "bnb_lending_guardian"), which would hide multi-word signals like "yield optimi".
 * Flattening separators to spaces is what lets those match.
 */
function normalise(text: string): string {
  return text.toLowerCase().replace(/[-_./]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Text we are willing to classify on, split by trustworthiness.
 *
 * Tags are publisher-declared and structured, so they are the strongest signal
 * available — an agent tagged `health-factor` is telling us its category
 * outright. Name and description are prose and treated as weaker evidence.
 */
function corpusFor(agent: ClassifiableAgent): {
  tags: string;
  name: string;
  text: string;
} {
  return {
    tags: normalise((agent.tags ?? []).join(' ')),
    // The name is separated from the description because a publisher who calls
    // their agent "BSC Grid Planner" is naming its category, while the same word
    // buried in prose may be incidental.
    name: normalise(agent.name),
    text: normalise(`${agent.name} ${agent.description ?? ''}`),
  };
}

/** Pokter's categories by the two ways a publisher writes one: its id, and the label on its shelf. */
const CATEGORY_BY_NAME = new Map(CATEGORIES.flatMap(({ id, label }) => [[normalise(id), id], [normalise(label), id]] as const));

/**
 * The category the publisher chose for this agent, or null.
 *
 * A choice is a field that holds one of Pokter's categories and nothing
 * else: the listing form writes it to both fields, and other publishers write
 * it to `categories`. One name among other labels describes the agent rather
 * than placing it, and is scored like the rest of its text.
 *
 * It does not stand against the agent's own text when that names another
 * category's work and never mentions this one: a rebalancing plan filed under
 * Grid Trading would mislead whoever opens that shelf.
 */
export function chosenCategory(agent: ClassifiableAgent): Category | null {
  const choice = soleCategoryIn(agent.categories) ?? soleCategoryIn(agent.tags);
  if (!choice) return null;
  const { text } = corpusFor(agent);
  const has = (term: string) => text.includes(term);
  const mentioned = SIGNALS[choice].strong.some(has) || SIGNALS[choice].weak.some(has);
  return mentioned || !CATEGORIES.some(({ id }) => SIGNALS[id].strong.some(has)) ? choice : null;
}

/** Publisher-written JSON, so it is not trusted to be a list of strings. */
function soleCategoryIn(values: unknown): Category | null {
  if (!Array.isArray(values) || values.length === 0) return null;
  const named = new Set(values.map((value) => (typeof value === 'string' ? CATEGORY_BY_NAME.get(normalise(value)) : undefined)));
  const [only] = named;
  return named.size === 1 && only ? only : null;
}

/**
 * Score an agent against every category. Returns all non-zero matches, sorted,
 * because an agent can legitimately span two (a yield vault that also
 * rebalances) and the UI should be able to say so.
 */
export function scoreCategories(agent: ClassifiableAgent): CategoryScore[] {
  const { tags, name, text } = corpusFor(agent);

  return CATEGORIES.map(({ id }) => {
    const { strong, weak } = SIGNALS[id];

    const tagStrong = strong.filter((term) => tags.includes(term));
    const tagWeak = weak.filter((term) => tags.includes(term));
    const nameStrong = strong.filter((term) => name.includes(term));
    const nameWeak = weak.filter((term) => name.includes(term));
    const textStrong = strong.filter((term) => text.includes(term));
    const textWeak = weak.filter((term) => text.includes(term));

    // A declared tag is close to decisive. A term in the name is deliberate
    // self-description and counts well above the same term in prose, which
    // accumulates but saturates so keyword-stuffed descriptions cannot outrank
    // an agent that simply says what it is.
    const confidence = Math.min(
      1,
      tagStrong.length * 0.9 +
        Math.min(tagWeak.length, 2) * 0.2 +
        nameStrong.length * 0.7 +
        Math.min(nameWeak.length, 2) * 0.35 +
        textStrong.length * 0.6 +
        Math.min(textWeak.length, 3) * 0.15,
    );

    const matched = [
      ...new Set([...tagStrong, ...tagWeak, ...nameStrong, ...nameWeak, ...textStrong, ...textWeak]),
    ];
    return { category: id, confidence, matched };
  })
    .filter((s) => s.confidence > 0)
    .sort((a, b) => b.confidence - a.confidence);
}

/** Minimum confidence before we will place an agent in a category at all. */
const CLASSIFY_THRESHOLD = 0.3;

/**
 * What put an agent in its category: the publisher, or Pokter reading prose.
 *
 * A declared tag carries 0.9 of the 1.0 confidence budget — "close to
 * decisive", as the scorer says — so for most classified agents the
 * category is the publisher's own declaration that Pokter accepted, not
 * something Pokter worked out. Saying otherwise was a provenance claim
 * about provenance, which is the one kind this product cannot get wrong.
 */
export function categorySignalSource(
  agent: ClassifiableAgent,
  category: Category,
): 'declared' | 'name' | 'description' | null {
  if (chosenCategory(agent) === category) return 'declared';
  const { tags, name, text } = corpusFor(agent);
  const { strong, weak } = SIGNALS[category];
  const terms = [...strong, ...weak];
  if (terms.some((term) => tags.includes(term))) return 'declared';
  if (terms.some((term) => name.includes(term))) return 'name';
  if (terms.some((term) => text.includes(term))) return 'description';
  return null;
}

/**
 * The publisher's choice decides, and the evidence decides when there is none.
 *
 * `scoreCategories` is left out of it on purpose: a listing ranks by that
 * score, so choosing a category puts an agent on its shelf without moving it
 * up there.
 */
export function classify(agent: ClassifiableAgent): Classification {
  const chosen = chosenCategory(agent);
  if (chosen) return chosen;
  const [best] = scoreCategories(agent);
  if (!best || best.confidence < CLASSIFY_THRESHOLD) return 'unclassified';
  return best.category;
}
