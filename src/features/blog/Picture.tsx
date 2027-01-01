import type { BlogPost } from '@/lib/blog/catalogue';
import { cn } from '@/lib/ui/cn';

import { drawPost, GROUND } from './art';

/** A post's picture on the site. Decoration: the title beside it says what it shows. */
export function Picture({ slug, className }: { slug: BlogPost['slug']; className?: string }) {
  return (
    <div aria-hidden className={cn('flex items-center justify-center overflow-hidden rounded-[16px] [&>svg]:h-full [&>svg]:w-auto [&>svg]:max-w-full', className)} style={{ background: GROUND[slug].back }}>
      {drawPost(slug, 600)}
    </div>
  );
}
