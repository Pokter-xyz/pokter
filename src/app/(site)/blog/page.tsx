import type { Metadata } from 'next';
import Link from 'next/link';

import { Picture } from '@/features/blog/Picture';
import { PostMeta } from '@/features/blog/Post';
import { POSTS } from '@/lib/blog/catalogue';
import { shareMetadata } from '@/lib/og/share';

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
    <div className="frame pb-24 pt-10 sm:pt-16">
      <header className="mb-10 flex max-w-3xl flex-col gap-3 sm:mb-14">
        <h1 className="t-h1">Blog</h1>
        <p className="t-lede">What’s new on Pokter, and what we learn by measuring agents.</p>
      </header>

      <Link href={latest.href} className="group grid items-center gap-6 md:grid-cols-[1.25fr_1fr] md:gap-12">
        <Picture slug={latest.slug} className="aspect-[3/2] p-[4%]" />
        <div className="flex flex-col gap-3">
          <PostMeta post={latest} />
          <h2 className="t-h1 group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">{latest.title}</h2>
          <p className="t-lede">{latest.summary}</p>
        </div>
      </Link>

      <ul className="mt-14 grid gap-x-12 gap-y-14 sm:mt-20 sm:grid-cols-2">
        {earlier.map((post) => (
          <li key={post.slug}>
            <Link href={post.href} className="group flex flex-col gap-3">
              <Picture slug={post.slug} className="mb-1 aspect-[3/2] p-[4%]" />
              <PostMeta post={post} />
              <h2 className="text-[20px] font-semibold leading-snug tracking-[-0.02em] group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">{post.title}</h2>
              <p className="text-[15px] leading-relaxed text-ink-2">{post.summary}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
