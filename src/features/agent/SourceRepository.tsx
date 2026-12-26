import { Suspense } from 'react';

import { lookUpRepository, parseGitHubRepository, type RepositoryRef } from '@/lib/github/repository';
import { repositoryLine } from '@/lib/github/wording';

function SourceLink({ href }: { href: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener nofollow" className="link">
      {href.replace(/^https:\/\//, '')}
    </a>
  );
}

async function GitHubLine({ listed }: { listed: RepositoryRef }) {
  const line = repositoryLine(listed, await lookUpRepository(listed));
  return line && <span className="mt-1 block text-[12.5px] leading-snug text-ink-3">{line}</span>;
}

/**
 * The agent page's Source row: the link its builder listed, and what GitHub
 * says about it. The link renders with the page; GitHub's line streams in
 * after it, so a slow or failed answer leaves the link as it was.
 */
export function sourceRow(href: string) {
  const listed = parseGitHubRepository(href);
  if (!listed) return { label: 'Source', value: <SourceLink href={href} /> };
  return {
    label: 'Source',
    hint: 'A link doesn’t prove who owns the code, or that the agent uses it',
    value: (
      <>
        <SourceLink href={href} />
        <Suspense fallback={null}>
          <GitHubLine listed={listed} />
        </Suspense>
      </>
    ),
  };
}
