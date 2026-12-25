import type { HouseAgentDefinition } from './types';

/**
 * The ways to ask what an agent charges, and nothing else.
 *
 * Each matches a whole question. Matching only its first words priced real
 * jobs as if they were enquiries: "How much would I lose swapping my
 * slisBNB?" was signed without a check, so a buyer could fund a job the
 * agent then refused.
 */
const PRICE_QUESTIONS = [
  /\bstandard deliverable\b/i,
  /^(?:please )?(?:(?:send|give) (?:me )?)?(?:a |your |the )?(?:quote|price|fee|rate)(?: me)?(?: a price)?(?: for (?:this|your) (?:agent|service|work))?(?: please)?$/i,
  /^(?:what(?:'s| is| are)|how much (?:is|are)) (?:your|the) (?:price|fee|rate)s?$/i,
  /^(?:what|how much)(?: (?:do|does|would|will) (?:you|it|this|a job|one job) (?:cost|charge))$/i,
  /^how much(?: for (?:a|an|one|your) (?:answer|check|job|plan|quote|report))?$/i,
];

/**
 * A request for the agent's price, not a job.
 *
 * Pokter's own price check, its catalogue and its listing diagnostic all
 * ask "Quote your standard deliverable…", and other marketplaces ask much
 * the same. Refusing that because it names no wallet would list the agent
 * as having no price at all. A price enquiry gets the standard price; a
 * job brief is still checked, and Pokter's hire flow always negotiates
 * with the buyer's real brief, so a job the agent cannot answer is still
 * refused before it is funded.
 */
export function isPriceEnquiry(brief: string): boolean {
  const text = brief
    .trim()
    .replace(/[\s.?!]+$/, '')
    .replace(/\s+/g, ' ')
    .replaceAll('’', "'");
  return !text || PRICE_QUESTIONS.some((question) => question.test(text));
}

/** Why an agent will not price a brief, or null when it will: a price enquiry, or a job it can do. */
export function refusalToPrice(agent: Pick<HouseAgentDefinition, 'check'>, brief: string): ReturnType<HouseAgentDefinition['check']> {
  return isPriceEnquiry(brief) ? null : agent.check(brief);
}
