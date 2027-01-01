import assert from 'node:assert/strict';
import test from 'node:test';

import { drawPost, ON_CARD } from '../src/features/blog/art';
import { BUYERS_2026 } from '../src/lib/blog/buyers-2026';
import { postBySlug, POSTS, publishedOn } from '../src/lib/blog/catalogue';
import { rssFeed } from '../src/lib/blog/feed';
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

/* A share card's renderer throws on anything inside an SVG that is not a real element, and the link then shows no picture. */
test('every post has a picture made only of SVG elements', () => {
  const walk = (node: unknown): Array<{ type: string; fill?: string }> => {
    if (Array.isArray(node)) return node.flatMap(walk);
    if (!node || typeof node !== 'object') return [];
    const { type, props } = node as { type: unknown; props: { children?: unknown; fill?: string } };
    assert.equal(typeof type, 'string', `a ${String(type)} cannot be drawn on a card`);
    return [{ type: type as string, fill: props.fill }, ...walk(props.children)];
  };
  for (const post of POSTS) assert.ok(walk(drawPost(post.slug, 540, ON_CARD)).length > 10, `${post.slug} draws something`);
  const dots = walk(drawPost('do-buyers-come-back', 540, ON_CARD)).filter((mark) => mark.type === 'circle');
  assert.equal(dots.length, BUYERS_2026.wallets, 'one dot for each wallet');
  assert.equal(dots.filter((dot) => dot.fill !== ON_CARD.line).length, BUYERS_2026.cameBack, 'in colour for each that came back');
});
