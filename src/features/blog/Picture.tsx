import type { BlogPost } from '@/lib/blog/catalogue';
import { cn } from '@/lib/ui/cn';

import { drawPost, ON_PAGE } from './art';

/**
 * A post's picture on the site. Yellow is for the one post a page is about,
 * the newest or the one being read; the rest stand on quiet paper. Decoration:
 * the title beside it says what it shows.
 */
export function Picture({ slug, lead = false, className }: { slug: BlogPost['slug']; lead?: boolean; className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        'flex items-center justify-center overflow-hidden rounded-[20px] [&>svg]:h-full [&>svg]:w-auto [&>svg]:max-w-full [&>svg]:transition-transform [&>svg]:duration-300 [&>svg]:ease-out motion-safe:group-hover:[&>svg]:-translate-y-1.5',
        lead ? 'bg-[light-dark(var(--signal-wash),#28251b)]' : 'bg-sunken',
        className,
      )}
    >
      {drawPost(slug, 600, ON_PAGE)}
    </div>
  );
}
