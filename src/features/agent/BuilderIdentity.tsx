import Link from 'next/link';

import { listedAgentsBy } from '@/lib/marketplace';
import { explorerBaseFor } from '@/lib/network/presentation';
import { operatorRecord } from '@/lib/profiles/evidence';
import { avatarSrc, profilePath } from '@/lib/profiles/model';
import { getProfileStore } from '@/lib/profiles/store';
import { getServiceStore } from '@/lib/services/store';
import { avatarUrl } from '@/lib/ui/avatar-art';
import { AvatarImage } from '@/ui/AvatarImage';
import { Icon } from '@/ui/icons';

/**
 * Who built the agent: the last card beside the page, under how to hire it.
 *
 * Two kinds of fact, never mixed. The name and the line under it are what
 * the builder wrote about themselves, signed and published. The figures are
 * Pokter's: how many agents this wallet has listed, and the mainnet jobs it
 * took on as the owner at the time (`operatorRecord`), so a builder who
 * bought an agent is not credited with its past. A figure that could not be
 * read is left out rather than shown as nothing.
 */
export async function BuilderIdentity({ owner, chainId, tokenId }: { owner: string; chainId: number; tokenId: string }) {
  const profile = getProfileStore().get(owner);
  const published = profile?.published ? profile : null;
  const services = published ? getServiceStore().byBuilder(owner).filter((service) => service.status === 'active' && service.chainId === chainId && service.tokenId === tokenId) : [];
  const short = `${owner.slice(0, 6)}…${owner.slice(-4)}`;
  const name = published?.displayName || (published?.handle ? `@${published.handle}` : short);
  const listed = await listedAgentsBy(owner);
  const taken = operatorRecord(owner);
  const says = published?.tagline || published?.bio;
  const href = profilePath(owner, published?.handle);

  return (
    <section aria-label="Builder identity" data-scout-avoid className="flex shrink-0 flex-col gap-3 rounded-[16px] border border-rule bg-raised px-5 py-3">
      <Link href={href} aria-label={`${name}: view builder and services`} className="group flex items-center gap-3">
        <AvatarImage src={avatarSrc(published?.avatar ?? '')} fallback={avatarUrl(owner.toLowerCase())} name={name} size={40} className="shrink-0 rounded-full" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-label">Built by</span>
          <span className="truncate text-[14.5px] font-semibold text-ink group-hover:underline">{name}</span>
        </span>
        <Icon.ChevronRight size={16} className="shrink-0 text-ink-3 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
      </Link>
      <p className="side-more side-bio line-clamp-2 text-[12.5px] leading-snug text-ink-2">{says || (published ? 'The name is self-provided; this wallet owns the agent in the registry.' : 'Registry owner. No public builder profile yet.')}</p>
      <dl className="side-facts flex justify-between gap-3 text-[12px]">
        {listed !== null && listed > 0 && (
          <div className="flex flex-col">
            <dt className="whitespace-nowrap text-ink-3">Agents listed</dt>
            <dd className="text-[13.5px] font-semibold tabular-nums text-ink">{listed}</dd>
          </div>
        )}
        {taken.since !== null && (
          <div className="flex flex-col" title="Mainnet jobs delivered, of those funded by buyers outside Pokter while this wallet owned the agent">
            {/* Not "Jobs delivered": the agent's own count beside it takes in every paid job, and the two read as a contradiction. */}
            <dt className="whitespace-nowrap text-ink-3">Outside jobs</dt>
            <dd className="whitespace-nowrap text-[13.5px] font-semibold tabular-nums text-ink">{taken.mainnet.funded === 0 ? 'None yet' : `${taken.mainnet.submitted} of ${taken.mainnet.funded} done`}</dd>
          </div>
        )}
        <div className="flex flex-col">
          <dt className="whitespace-nowrap text-ink-3">Owner wallet</dt>
          <dd>
            <a href={`${explorerBaseFor(chainId)}/address/${owner}`} target="_blank" rel="noreferrer noopener" className="t-readout inline-flex items-center gap-0.5 whitespace-nowrap text-[12.5px] text-ink hover:underline">
              {short} <Icon.ArrowUpRight size={11} aria-hidden />
            </a>
          </dd>
        </div>
      </dl>
      {/* One line however many there are: the builder's own page, one press above, has them all. */}
      {services.length > 0 && (
        <p className="side-services truncate text-[12.5px] text-ink-3">
          Offers{' '}
          <Link href={`/services/${services[0].id}`} className="font-medium text-ink hover:underline">
            {services[0].title}
          </Link>
          {services.length > 1 && ` and ${services.length - 1} more`}
        </p>
      )}
    </section>
  );
}
