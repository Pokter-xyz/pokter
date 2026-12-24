import { Mark } from '@/shell/Logo';
import { LoadingRegion, Skeleton } from '@/ui/Feedback';

/** The hire page re-checks the agent live before offering terms. Drawn to the checkout's own measurements, so nothing jumps when it arrives. */
export default function HireLoading() {
  return (
    <LoadingRegion label="Checking the agent before you hire">
      <div className="@container">
        <div className="mx-auto flex h-14 max-w-[1208px] items-center gap-2.5 px-4 sm:px-6 @[56rem]:h-16">
          <Mark size={20} />
          <span className="text-[15px] font-semibold">Checkout</span>
        </div>
        <div className="mx-auto grid max-w-[1208px] items-start gap-9 px-4 pt-3 sm:px-6 @[56rem]:grid-cols-[minmax(0,1fr)_340px] @[56rem]:gap-14 @[56rem]:pt-6">
          <div className="flex max-w-[680px] flex-col gap-4">
            <Skeleton className="h-9 w-72 max-w-full" />
            <p className="text-[14.5px] text-ink-3">Checking that the agent answers and who would be paid…</p>
            <Skeleton className="mt-6 h-5 w-40" />
            <Skeleton className="h-[7.5rem] w-full rounded-[12px]" />
            <Skeleton className="mt-6 h-5 w-24" />
            <Skeleton className="h-14 w-full rounded-[12px]" />
          </div>
          <Skeleton className="h-[26rem] w-full rounded-[14px]" />
        </div>
      </div>
    </LoadingRegion>
  );
}
