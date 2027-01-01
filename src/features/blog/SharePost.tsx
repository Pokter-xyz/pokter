'use client';

import { useState, useSyncExternalStore } from 'react';

import { shareLinks } from '@/lib/blog/share';
import { cn } from '@/lib/ui/cn';
import { copyText } from '@/lib/ui/copy-text';
import { Icon } from '@/ui/icons';
import { SocialMarks } from '@/ui/SocialMarks';

const BUTTON = 'inline-flex size-11 items-center justify-center rounded-full bg-sunken text-ink-2 transition-colors hover:bg-ink hover:text-paper';

/** A phone's own share menu, which is the only way from a web page into apps such as Instagram. */
const hasShareMenu = () => typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches;

export function SharePost({ title, url, className }: { title: string; url: string; className?: string }) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  const menu = useSyncExternalStore(() => () => {}, hasShareMenu, () => false);
  const links = shareLinks({ url, title });
  const sites = [
    { name: 'X', href: links.x, Mark: SocialMarks.X, size: 16 },
    { name: 'LinkedIn', href: links.linkedin, Mark: SocialMarks.LinkedIn, size: 18 },
    { name: 'Telegram', href: links.telegram, Mark: SocialMarks.Telegram, size: 18 },
  ];
  return (
    <div role="group" aria-label="Share this post" className={cn('flex items-center gap-2', className)}>
      {sites.map(({ name, href, Mark, size }) => (
        <a key={name} href={href} target="_blank" rel="noreferrer noopener" aria-label={`Share on ${name}`} title={`Share on ${name}`} className={BUTTON}>
          <Mark size={size} />
        </a>
      ))}
      <button
        type="button"
        aria-label="Copy the link"
        title="Copy the link"
        className={BUTTON}
        onClick={async () => {
          const copied = await copyText(url);
          setCopy(copied ? 'copied' : 'failed');
          window.setTimeout(() => setCopy('idle'), copied ? 1600 : 4000);
        }}
      >
        {copy === 'copied' ? <Icon.Check size={18} /> : <Icon.Copy size={18} />}
      </button>
      {menu && (
        <button type="button" aria-label="Share in another app" title="Share in another app" className={BUTTON} onClick={() => void navigator.share({ title, url }).catch(() => undefined)}>
          <Icon.Share size={18} />
        </button>
      )}
      <span aria-live="polite" className={copy === 'failed' ? 'text-[13px] text-ink-2' : 'sr-only'}>
        {copy === 'copied' ? 'Link copied' : copy === 'failed' ? 'Copy blocked: use the address bar' : ''}
      </span>
    </div>
  );
}
