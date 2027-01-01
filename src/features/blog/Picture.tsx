import type { BlogPost } from '@/lib/blog/catalogue';
import { cn } from '@/lib/ui/cn';

import { COVERS } from './covers';

/**
 * A post's cover on the site. Decoration: the title beside it says what it
 * shows. `sizes` is how wide it is drawn, and `first` is for the one a page
 * opens on, which should not wait for a scroll.
 */
export function Picture({ slug, sizes, first = false, className }: { slug: BlogPost['slug']; sizes: string; first?: boolean; className?: string }) {
  const { large, small } = COVERS[slug];
  return (
    <div className={cn('overflow-hidden rounded-[20px] bg-sunken', className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- both sizes are made ahead of time, so the server has nothing to resize */}
      <img
        src={large.src}
        srcSet={`${small.src} ${small.width}w, ${large.src} ${large.width}w`}
        sizes={sizes}
        width={large.width}
        height={large.height}
        alt=""
        loading={first ? 'eager' : 'lazy'}
        fetchPriority={first ? 'high' : undefined}
        decoding="async"
        className="size-full object-cover transition-transform duration-500 ease-out motion-safe:group-hover:scale-[1.03]"
      />
    </div>
  );
}
