import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { POST_BODY } from '../src/features/blog/posts';
import { BUYERS_2026 } from '../src/lib/blog/buyers-2026';
import { postBySlug, POSTS, publishedOn } from '../src/lib/blog/catalogue';
import { rssFeed } from '../src/lib/blog/feed';
import { shareLinks } from '../src/lib/blog/share';
import { llmsText } from '../src/lib/discovery/llms';

test('posts are listed newest first, each at its own address with a real date', () => {
  assert.equal(new Set(POSTS.map((post) => post.slug)).size, POSTS.length);
  assert.deepEqual(POSTS.map((post) => post.published), POSTS.map((post) => post.published).toSorted().reverse());
  for (const post of POSTS) {
    assert.equal(post.href, `/blog/${post.slug}`);
    assert.equal(new Date(`${post.published}T00:00:00Z`).toISOString().slice(0, 10), post.published, `${post.slug} has a date that exists`);
    assert.equal(postBySlug(post.slug), post);
  }
  assert.equal(postBySlug('nothing-here'), null);
});

test('a post’s date reads the same for every reader', () => {
  assert.equal(publishedOn({ published: '2027-01-01' }), '1 January 2027');
});

test('each post says how long it takes to read', () => {
  for (const { slug, minutes } of POSTS) {
    const words = renderToStaticMarkup(createElement(POST_BODY[slug])).replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
    assert.equal(minutes, Math.max(1, Math.round(words / 220)), `${slug} has ${words} words`);
  }
});

test('a share button sends the post’s whole title and address', () => {
  const post = { url: 'https://pokter.xyz/blog/a-post', title: 'Gas & fees: 50% of what?' };
  const { x, linkedin, telegram } = shareLinks(post);
  assert.deepEqual([new URL(x).searchParams.get('text'), new URL(x).searchParams.get('url')], [post.title, post.url]);
  assert.equal(new URL(linkedin).searchParams.get('url'), post.url);
  assert.deepEqual([new URL(telegram).searchParams.get('text'), new URL(telegram).searchParams.get('url')], [post.title, post.url]);
});

test('the repeat buyers post’s months add up to its totals', () => {
  const { wallets, cameBack, decemberSellers, months } = BUYERS_2026;
  assert.equal(months.reduce((sum, month) => sum + month.first, 0), wallets, 'every wallet is new once');
  assert.ok(cameBack <= months.reduce((sum, month) => sum + month.returning, 0), 'a wallet that came back did so in some month');
  assert.ok(decemberSellers <= months.at(-1)!.returning);
});

test('the feed and llms.txt carry every post, and the feed escapes what XML cannot hold', () => {
  const feed = rssFeed('https://pokter.xyz');
  const llms = llmsText({ base: 'https://pokter.xyz', api: 'https://pokter.xyz/api/v1', escrows: [] });
  for (const post of POSTS) {
    assert.ok(feed.includes(`<link>https://pokter.xyz${post.href}</link>`), post.slug);
    assert.ok(llms.includes(`](https://pokter.xyz${post.href})`), post.slug);
  }
  const odd = rssFeed('https://pokter.xyz', [{ ...POSTS[0], title: 'Yield & <risk>' }]);
  assert.ok(odd.includes('<title>Yield &amp; &lt;risk&gt;</title>'));
});
