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
 * Who built the agent, at the foot of the panel it is hired from.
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
    <section aria-label="Builder identity" data-scout-avoid className="flex flex-col border-t border-rule py-3">
      <Link href={href} aria-label={`${name}: view builder and services`} className="group flex items-center gap-3">
        <AvatarImage src={avatarSrc(published?.avatar ?? '')} fallback={avatarUrl(owner.toLowerCase())} name={name} size={40} className="shrink-0 rounded-full" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-label">Built by</span>
          <span className="truncate text-[14.5px] font-semibold text-ink group-hover:underline">{name}</span>
        </span>
        <Icon.ChevronRight size={16} className="shrink-0 text-ink-3 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
      </Link>
      <p className="rail-note mt-2 line-clamp-2 text-[12.5px] leading-snug text-ink-2">{says || (published ? 'The name is self-provided; this wallet owns the agent in the registry.' : 'Registry owner. No public builder profile yet.')}</p>
      <dl className="rail-facts mt-2.5 flex justify-between gap-3 text-[12px]">
        {listed !== null && listed > 0 && (
          <div className="flex flex-col">
            <dt className="text-ink-3">Agents listed</dt>
            <dd className="t-readout text-[13px] text-ink">{listed}</dd>
          </div>
        )}
        {taken.since !== null && (
          <div className="flex flex-col" title="Mainnet jobs funded by buyers outside Pokter while this wallet owned the agent">
            <dt className="text-ink-3">Jobs delivered</dt>
            <dd className="text-[13px] text-ink">{taken.mainnet.funded === 0 ? 'None yet' : <span className="t-readout">{taken.mainnet.submitted} of {taken.mainnet.funded}</span>}</dd>
          </div>
        )}
        <div className="flex flex-col">
          <dt className="text-ink-3">Owner wallet</dt>
          <dd>
            <a href={`${explorerBaseFor(chainId)}/address/${owner}`} target="_blank" rel="noreferrer noopener" className="t-readout inline-flex items-center gap-1 text-[13px] text-ink hover:underline">
              {short} <Icon.ArrowUpRight size={12} aria-hidden />
            </a>
          </dd>
        </div>
      </dl>
      {services.length > 0 && (
        <div className="mt-3 border-t border-rule pt-3">
          <span className="t-label">Published services for this agent</span>
          <ul className="mt-2 flex flex-col gap-2">
            {services.map((service) => (
              <li key={service.id}>
                <Link href={`/services/${service.id}`} className="text-[13px] font-medium hover:underline">
                  {service.title} →
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
