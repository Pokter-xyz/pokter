import type { ReactNode } from 'react';
import Link from 'next/link';

import { POSTS, publishedOn, type BlogPost } from '@/lib/blog/catalogue';
import { siteUrl } from '@/lib/site';
import { Icon } from '@/ui/icons';

import { FollowPokter } from './FollowPokter';
import { Picture } from './Picture';
import { SharePost } from './SharePost';

export function PostMeta({ post }: { post: BlogPost }) {
  return (
    <p className="text-[14px] text-ink-3">
      <span className="font-medium text-ink">{post.kind}</span> · <time dateTime={post.published}>{publishedOn(post)}</time> · {post.minutes} min read
    </p>
  );
}

/** One post, in a single column wide enough to read and no wider. */
export function Post({ post, children }: { post: BlogPost; children: ReactNode }) {
  const share = { title: post.title, url: `${siteUrl()}${post.href}` };
  const others = POSTS.filter((other) => other.slug !== post.slug).slice(0, 2);
  return (
    <div className="frame pb-28 pt-8 sm:pt-12">
      <article>
        <header className="mx-auto flex max-w-[700px] flex-col gap-4">
          <Link href="/blog" className="inline-flex min-h-11 items-center gap-1.5 self-start text-[14px] text-ink-3 hover:text-ink">
            <Icon.Arrow size={14} className="rotate-180" /> Blog
          </Link>
          <PostMeta post={post} />
          <h1 className="t-h1 sm:text-[3rem]">{post.title}</h1>
          <p className="t-lede">{post.summary}</p>
          <SharePost {...share} className="mt-2 lg:hidden" />
        </header>
        <Picture slug={post.slug} first sizes="(min-width: 1060px) 980px, 100vw" className="mx-auto mt-9 aspect-[3/2] max-w-[980px] sm:mt-12 sm:aspect-[16/9]" />
        <div className="relative mx-auto mt-10 max-w-[980px] sm:mt-14">
          <div className="mx-auto flex max-w-[700px] flex-col gap-5 text-[17px] leading-[1.7] text-ink-2 [&_strong]:font-semibold [&_strong]:text-ink">{children}</div>
          <div className="absolute inset-y-0 right-0 max-lg:hidden">
            <SharePost {...share} className="sticky top-28 flex-col" />
          </div>
        </div>
      </article>

      <FollowPokter />

      <section aria-labelledby="more-posts" className="mx-auto mt-24 max-w-[980px]">
        <h2 id="more-posts" className="t-h2">More from the blog</h2>
        <ul className="mt-6 grid gap-x-8 gap-y-10 sm:grid-cols-2">
          {others.map((other) => (
            <li key={other.slug}>
              <Link href={other.href} className="group flex flex-col gap-2">
                <Picture slug={other.slug} sizes="(min-width: 640px) 475px, 100vw" className="mb-2 aspect-[3/2]" />
                <PostMeta post={other} />
                <span className="text-[18px] font-semibold leading-snug tracking-[-0.018em]">{other.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
