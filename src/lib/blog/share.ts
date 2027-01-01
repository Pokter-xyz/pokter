/** Where each share button sends a post: the other site's own page for it, with nothing loaded from that site until it is pressed. */
export function shareLinks({ url, title }: { url: string; title: string }) {
  return {
    x: `https://x.com/intent/post?${new URLSearchParams({ text: title, url })}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?${new URLSearchParams({ url })}`,
    telegram: `https://t.me/share/url?${new URLSearchParams({ url, text: title })}`,
  };
}
