import type { StaticImageData } from 'next/image';

import type { BlogPost } from '@/lib/blog/catalogue';

import buyersCard from './do-buyers-come-back-card.jpg';
import buyersSmall from './do-buyers-come-back-small.webp';
import buyers from './do-buyers-come-back.webp';
import coinCard from './pay-with-the-coin-you-have-card.jpg';
import coinSmall from './pay-with-the-coin-you-have-small.webp';
import coin from './pay-with-the-coin-you-have.webp';
import yearCard from './pokter-in-2026-card.jpg';
import yearSmall from './pokter-in-2026-small.webp';
import year from './pokter-in-2026.webp';
import templatesCard from './six-agent-templates-card.jpg';
import templatesSmall from './six-agent-templates-small.webp';
import templates from './six-agent-templates.webp';

/**
 * Each post's cover, drawn by `scripts/blog-covers/render.mts`: two sizes for
 * the site, and the picture a shared link shows, which has the title on it.
 */
export const COVERS: Record<BlogPost['slug'], { large: StaticImageData; small: StaticImageData; card: StaticImageData }> = {
  'pokter-in-2026': { large: year, small: yearSmall, card: yearCard },
  'pay-with-the-coin-you-have': { large: coin, small: coinSmall, card: coinCard },
  'do-buyers-come-back': { large: buyers, small: buyersSmall, card: buyersCard },
  'six-agent-templates': { large: templates, small: templatesSmall, card: templatesCard },
};
