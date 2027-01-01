import type { ReactNode } from 'react';
import Link from 'next/link';

import { POSTS, publishedOn, type BlogPost } from '@/lib/blog/catalogue';
import { LinkButton } from '@/ui/Button';
import { Icon } from '@/ui/icons';

import { Picture } from './Picture';

export function PostMeta({ post }: { post: BlogPost }) {
  return (
    <p className="text-[13.5px] text-ink-3">
      {post.kind} · <time dateTime={post.published}>{publishedOn(post)}</time>
    </p>
  );
}

/** One post, in a single column wide enough to read and no wider. */
export function Post({ post, children }: { post: BlogPost; children: ReactNode }) {
  const others = POSTS.filter((other) => other.slug !== post.slug).slice(0, 2);
  return (
    <div className="frame pb-24 pt-8 sm:pt-12">
      <article className="mx-auto max-w-[700px]">
        <Link href="/blog" className="inline-flex min-h-11 items-center gap-1.5 text-[14px] text-ink-3 hover:text-ink">
          <Icon.Arrow size={14} className="rotate-180" /> Blog
        </Link>
        <header className="mt-4 flex flex-col gap-4">
          <PostMeta post={post} />
          <h1 className="t-h1">{post.title}</h1>
          <p className="t-lede">{post.summary}</p>
        </header>
        <Picture slug={post.slug} className="mt-8 aspect-[2/1] p-[3%] sm:mt-10" />
        <div className="mt-10 flex flex-col gap-5 text-[17px] leading-[1.7] text-ink-2 [&_strong]:font-semibold [&_strong]:text-ink">{children}</div>
      </article>

      <section aria-labelledby="more-posts" className="mx-auto mt-20 max-w-[700px]">
        <h2 id="more-posts" className="t-h3">More from the blog</h2>
        <ul className="mt-5 grid gap-8 sm:grid-cols-2">
          {others.map((other) => (
            <li key={other.slug}>
              <Link href={other.href} className="group flex flex-col gap-2.5">
                <Picture slug={other.slug} className="aspect-[2/1] p-[3%]" />
                <PostMeta post={other} />
                <span className="text-[17px] font-semibold leading-snug tracking-[-0.015em] group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">{other.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  return <h2 className="t-h2 mt-7 text-ink">{children}</h2>;
}

export function Steps({ steps }: { steps: Array<{ title: string; body: ReactNode }> }) {
  return (
    <ol className="flex flex-col gap-5">
      {steps.map((step, index) => (
        <li key={step.title} className="grid grid-cols-[1.75rem_minmax(0,1fr)]">
          <span aria-hidden className="t-readout text-ink-3">{index + 1}</span>
          <div>
            <strong>{step.title}</strong>
            <div>{step.body}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Points({ children }: { children: ReactNode }) {
  return <ul className="flex list-disc flex-col gap-3 pl-5 marker:text-ink-3">{children}</ul>;
}

/** Where a reader goes next: one thing to do, and at most one other. */
export function Next({ href, label, other }: { href: string; label: string; other?: { href: string; label: string } }) {
  return (
    <div className="mt-6 flex flex-wrap gap-3">
      <LinkButton href={href}>{label}</LinkButton>
      {other && <LinkButton href={other.href} intent="secondary">{other.label}</LinkButton>}
    </div>
  );
}

/** A link out of a post: to another page here, or to another site in its own tab. */
export function A({ href, children }: { href: string; children: ReactNode }) {
  return href.startsWith('/')
    ? <Link href={href} className="link text-ink">{children}</Link>
    : <a href={href} target="_blank" rel="noreferrer noopener" className="link text-ink">{children}</a>;
}
