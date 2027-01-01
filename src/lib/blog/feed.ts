import { POSTS, type BlogPost } from './catalogue';

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The blog as RSS 2.0: each post's title, summary, date and address. */
export function rssFeed(base: string, posts: readonly BlogPost[] = POSTS): string {
  const items = posts.map((post) => `    <item>
      <title>${escape(post.title)}</title>
      <link>${base}${post.href}</link>
      <guid isPermaLink="true">${base}${post.href}</guid>
      <category>${post.kind}</category>
      <pubDate>${new Date(`${post.published}T00:00:00Z`).toUTCString()}</pubDate>
      <description>${escape(post.summary)}</description>
    </item>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Pokter blog</title>
    <link>${base}/blog</link>
    <atom:link href="${base}/blog/rss.xml" rel="self" type="application/rss+xml" />
    <description>What is new on Pokter, and what we learn by measuring AI agents on BNB Chain.</description>
    <language>en</language>
${items.join('\n')}
  </channel>
</rss>
`;
}
