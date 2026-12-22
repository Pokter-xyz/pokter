import { LoadingRegion, Skeleton } from '@/ui/Feedback';

/**
 * Agent-profile-shaped, because the profile runs a live check of the agent's
 * endpoint before it renders, and that can take several seconds. The steps
 * named are the ones actually happening on the server.
 *
 * The page shows it to people, not to crawlers: see `AgentPage`.
 */
export function AgentProfileLoading() {
  return (
    <LoadingRegion label="Checking this agent">
      <div className="frame flex min-h-12 items-center py-3">
        <Skeleton className="h-4 w-48" />
      </div>
      <div className="frame-split">
      <div className="min-w-0">
      <div className="border-y border-rule bg-raised lg:overflow-hidden lg:rounded-[16px] lg:border-x">
        <div className="frame flex gap-5 py-5 lg:px-6 lg:py-6">
          <Skeleton className="size-[76px] rounded-[16px]" />
          <div className="flex flex-1 flex-col gap-3">
            <Skeleton className="h-9 w-72 max-w-full" />
            <Skeleton className="h-4 w-60" />
            <div className="flex gap-2">
              <Skeleton className="h-7 w-24 rounded-full" />
              <Skeleton className="h-7 w-36 rounded-full" />
            </div>
          </div>
        </div>
        <div className="border-t border-rule">
          <div className="frame py-5 lg:px-6">
            <Skeleton className="h-5 w-full max-w-2xl" />
          </div>
        </div>
      </div>
      <div className="frame pt-10">
        <div className="flex flex-col gap-6">
          <ol className="flex flex-col gap-2 rounded-[12px] border border-rule bg-raised p-5 text-[13px] text-ink-3">
            {['Reading its ERC-8004 identity', 'Probing its endpoint', 'Loading its probe history', 'Retrieving published evidence'].map((step, i) => (
              <li key={step} className="flex items-center gap-3">
                <span className="size-1.5 rounded-full bg-ink-3 pulse" style={{ animationDelay: `${i * 200}ms` }} aria-hidden />
                {step}
              </li>
            ))}
          </ol>
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </div>
      </div>
      {/* Where the three cards land: beside the agent's, down to the foot of the window. */}
      <div className="max-lg:hidden">
        <div className="agent-side flex flex-col gap-3">
          <Skeleton className="h-[370px] w-full shrink-0 rounded-[16px]" />
          <Skeleton className="w-full flex-1 rounded-[16px]" />
          <Skeleton className="h-[58px] w-full shrink-0 rounded-[16px]" />
        </div>
      </div>
      </div>
    </LoadingRegion>
  );
}
