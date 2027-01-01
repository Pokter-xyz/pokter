import type { ComponentType } from 'react';

import type { BlogPost } from '@/lib/blog/catalogue';

import { DoBuyersComeBack } from './DoBuyersComeBack';
import { PayWithTheCoinYouHave } from './PayWithTheCoinYouHave';
import { SixAgentTemplates } from './SixAgentTemplates';

/** What each post says. A post in the list with no entry here does not compile. */
export const POST_BODY: Record<BlogPost['slug'], ComponentType> = {
  'pay-with-the-coin-you-have': PayWithTheCoinYouHave,
  'do-buyers-come-back': DoBuyersComeBack,
  'six-agent-templates': SixAgentTemplates,
};
