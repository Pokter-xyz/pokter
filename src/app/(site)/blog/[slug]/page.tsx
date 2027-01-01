import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { Post } from '@/features/blog/Post';
import { POST_BODY } from '@/features/blog/posts';
import { postBySlug, POSTS } from '@/lib/blog/catalogue';
import { shareMetadata } from '@/lib/og/share';
import { siteUrl } from '@/lib/site';

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return POSTS.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = postBySlug((await params).slug);
  if (!post) return {};
  const shared = shareMetadata({ title: post.title, description: post.summary });
  return {
    title: post.title,
    description: post.summary,
    alternates: { canonical: post.href },
    ...shared,
    openGraph: { ...shared.openGraph, type: 'article', publishedTime: post.published },
  };
}

export default async function BlogPostPage({ params }: Props) {
  const post = postBySlug((await params).slug);
  if (!post) notFound();
  const Body = POST_BODY[post.slug];
  const publisher = { '@type': 'Organization', name: 'Pokter', url: siteUrl() };
  const article = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.summary,
    datePublished: post.published,
    url: `${siteUrl()}${post.href}`,
    author: publisher,
    publisher,
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(article).replace(/</g, '\\u003c') }} />
      <Post post={post}><Body /></Post>
    </>
  );
}
