import type { RepositoryLookup, RepositoryRef } from './repository';

const LICENSE = { none: 'No license listed', unidentified: 'License not identified' } as const;

/**
 * What the Source row says under the link, one fact at a time, or null to
 * leave the link alone.
 *
 * Only GitHub's own "not found" is worded as a missing repository. A check
 * that did not finish says nothing, because it learned nothing.
 */
export function repositoryNotes(listed: RepositoryRef, lookup: RepositoryLookup): string[] | null {
  if (lookup.state === 'unavailable') return null;
  if (lookup.state === 'missing') return ['GitHub shows no public repository at this address'];
  const { fullName, pushedAt, license, archived, fork } = lookup.facts;
  const day = pushedAt && new Date(pushedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return [
    archived && 'Archived',
    fork && 'Fork of another repository',
    fullName.toLowerCase() !== `${listed.owner}/${listed.repo}`.toLowerCase() && `Now at ${fullName}`,
    day && `Last push ${day}`,
    license.state === 'named' ? `${license.id} license` : LICENSE[license.state],
    'Read from GitHub',
  ].filter((note): note is string => Boolean(note));
}
