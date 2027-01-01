import type { Metadata } from 'next';
import Link from 'next/link';

import { Picture } from '@/features/blog/Picture';
import { PostMeta } from '@/features/blog/Post';
import { SheetColumns } from '@/features/landing/Sheet';
import { POSTS } from '@/lib/blog/catalogue';
import { shareMetadata } from '@/lib/og/share';
import { Icon } from '@/ui/icons';

const DESCRIPTION = 'What is new on Pokter, and what we learn by measuring AI agents on BNB Chain.';

export const metadata: Metadata = {
  title: 'Blog',
  description: DESCRIPTION,
  alternates: { canonical: '/blog', types: { 'application/rss+xml': '/blog/rss.xml' } },
  ...shareMetadata({ title: 'Blog · Pokter', description: DESCRIPTION }),
};

/** The newest post large, the rest beneath it. */
export default function BlogPage() {
  const [latest, ...earlier] = POSTS;
  return (
    <div className="relative">
      <SheetColumns className="h-[26rem] [mask-image:linear-gradient(to_bottom,black_40%,transparent)]" />
      <div className="frame relative pb-28 pt-10 sm:pt-16">
        <h1 className="text-[clamp(2.3rem,1.5rem+3.2vw,4rem)] font-[580] leading-[1.02] tracking-[-0.035em] text-balance [font-variation-settings:'wdth'_88]">
          What’s new on Pokter.
          <span className="block text-balance text-ink-3">And what the numbers say.</span>
        </h1>

        <Link href={latest.href} className="group mt-10 grid gap-7 sm:mt-14 lg:grid-cols-[1fr_1.45fr] lg:items-stretch lg:gap-14">
          <Picture slug={latest.slug} first sizes="(min-width: 1240px) 660px, (min-width: 1024px) 55vw, 100vw" className="aspect-[3/2] lg:order-last" />
          <div className="flex flex-col gap-4 lg:py-3">
            <PostMeta post={latest} />
            <h2 className="t-h1">{latest.title}</h2>
            <p className="t-lede">{latest.summary}</p>
            <span className="mt-1 inline-flex items-center gap-2 text-[15px] font-medium lg:mt-auto">
              Read it <Icon.Arrow size={16} className="transition-transform group-hover:translate-x-1" />
            </span>
          </div>
        </Link>

        <ul className="mt-16 grid gap-x-8 gap-y-14 sm:mt-24 sm:grid-cols-2 lg:grid-cols-3">
          {earlier.map((post) => (
            <li key={post.slug}>
              <Link href={post.href} className="group flex flex-col gap-3">
                <Picture slug={post.slug} sizes="(min-width: 1024px) 370px, (min-width: 640px) 50vw, 100vw" className="mb-3 aspect-[3/2]" />
                <PostMeta post={post} />
                <h2 className="text-[22px] font-semibold leading-snug tracking-[-0.022em]">{post.title}</h2>
                <p className="max-w-[46ch] text-[15.5px] leading-relaxed text-ink-2">{post.summary}</p>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
