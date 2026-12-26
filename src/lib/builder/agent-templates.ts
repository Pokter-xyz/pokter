import type { Category } from '@/lib/agents/categories';

/*
 * The working agents in Pokter's public templates repository, as a builder
 * chooses between them here. Each is a whole agent that has been through a
 * rehearsed hire, so this page can say "copy it and it runs", which the
 * listing drafts beside it cannot.
 */
export const AGENT_TEMPLATES_REPO = 'https://github.com/Pokter-xyz/agent-templates';
export const AGENT_TEMPLATES_COMMAND = 'npx github:Pokter-xyz/agent-templates my-agent';

export interface AgentTemplate {
  /** Its folder in the repository, and what `--template` takes. */
  id: string;
  title: string;
  what: string;
  category: Category | 'token-safety' | null;
}

export const AGENT_TEMPLATES: readonly AgentTemplate[] = [
  { id: 'starter', title: 'Starter', what: 'A whole agent in one short file. Replace what it does with your idea.', category: null },
  { id: 'health-factor', title: 'Loan health', what: 'How close a Venus loan is to liquidation, and what brings it back.', category: 'health-factor' },
  { id: 'yield', title: 'Stablecoin yield', what: 'Where a stablecoin earns the most on Venus, after the cost of moving it.', category: 'yield' },
  { id: 'liquidity', title: 'Liquidity positions', what: 'Which PancakeSwap v3 positions still earn, and how to bring back those that don’t.', category: 'rebalancing' },
  { id: 'grid-trading', title: 'Grid plan', what: 'A grid sized from a week of real price movement, with every order and fee.', category: 'grid-trading' },
  { id: 'token-safety', title: 'Token check', what: 'Tests a token with a practice buy and sell before anyone spends money on it.', category: 'token-safety' },
];

export function agentTemplateUrl(id: string): string {
  return `${AGENT_TEMPLATES_REPO}/tree/main/templates/${id}`;
}
