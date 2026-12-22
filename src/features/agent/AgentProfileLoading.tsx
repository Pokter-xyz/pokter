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
      <div className="frame-split">
      <div className="min-w-0">
      <div className="border-b border-rule bg-raised/50 lg:border-b-0 lg:bg-transparent">
        <div className="frame pb-8 pt-6">
          <Skeleton className="h-4 w-48" />
          <div className="mt-7 grid grid-cols-[76px_minmax(0,1fr)] items-center gap-x-5 gap-y-5 sm:items-start sm:gap-x-6">
            <Skeleton className="size-[76px] rounded-[16px]" />
            <div className="flex flex-col gap-3">
              <Skeleton className="h-9 w-72 max-w-full" />
              <Skeleton className="h-5 w-96 max-w-full max-sm:hidden" />
            </div>
            <Skeleton className="col-span-2 h-5 w-full sm:hidden" />
            <div className="col-span-2 flex flex-col gap-5 sm:col-span-1 sm:col-start-2">
              <Skeleton className="h-5 w-80 max-w-full" />
              <div className="flex gap-2">
                <Skeleton className="h-9 w-32 rounded-full" />
                <Skeleton className="h-9 w-20 rounded-full" />
                <Skeleton className="h-9 w-20 rounded-full" />
              </div>
            </div>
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
      {/* Where the hire card and the builder's land: beside the name. */}
      <div className="max-lg:hidden">
        <div className="agent-side flex flex-col gap-2.5">
          <Skeleton className="h-[470px] w-full shrink-0 rounded-[16px]" />
          <Skeleton className="h-[58px] w-full shrink-0 rounded-[16px]" />
          <Skeleton className="h-[120px] w-full shrink-0 rounded-[16px]" />
        </div>
      </div>
      </div>
    </LoadingRegion>
  );
}
