import { ImageResponse } from 'next/og';

import { drawPost, GROUND } from '@/features/blog/art';
import { postBySlug, POSTS } from '@/lib/blog/catalogue';
import { contentType, INK, Mark, SIGNAL, size } from '@/lib/og/card';

export const alt = 'The title and picture of a post on the Pokter blog';
export { contentType, size };

/** A post's card: its title, large enough to read in a feed, beside its picture. */
export default async function PostCard({ params }: { params: Promise<{ slug: string }> }) {
  const post = postBySlug((await params).slug) ?? POSTS[0];
  const ground = GROUND[post.slug];
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: ground.back, color: ground.ink, padding: '60px 48px 60px 64px', gap: 36 }}>
        <div style={{ display: 'flex', flexDirection: 'column', width: 500 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 28, fontWeight: 600 }}>
            <Mark size={38} ink={ground.ink} tile={ground.back === '#f7e7ad' ? INK : SIGNAL} />
            Pokter
          </div>
          <div style={{ display: 'flex', marginTop: 'auto', fontSize: 62, fontWeight: 700, letterSpacing: -2.6, lineHeight: 1.06 }}>{post.title}</div>
          <div style={{ display: 'flex', marginTop: 24, fontSize: 24, color: ground.quiet }}>pokter.xyz/blog</div>
        </div>
        <div style={{ display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'center' }}>{drawPost(post.slug, 540)}</div>
      </div>
    ),
    size,
  );
}
