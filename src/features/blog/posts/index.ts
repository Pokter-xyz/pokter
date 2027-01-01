import type { ComponentType } from 'react';

import type { BlogPost } from '@/lib/blog/catalogue';

import { DoBuyersComeBack } from './DoBuyersComeBack';
import { PayWithTheCoinYouHave } from './PayWithTheCoinYouHave';
import { PokterIn2026 } from './PokterIn2026';
import { SixAgentTemplates } from './SixAgentTemplates';

/** What each post says. A post in the list with no entry here does not compile. */
export const POST_BODY: Record<BlogPost['slug'], ComponentType> = {
  'pokter-in-2026': PokterIn2026,
  'pay-with-the-coin-you-have': PayWithTheCoinYouHave,
  'do-buyers-come-back': DoBuyersComeBack,
  'six-agent-templates': SixAgentTemplates,
};
