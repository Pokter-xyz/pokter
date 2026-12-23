/**
 * The hero's log, in the frame's top-left corner on wide screens: what the
 * checking has found, in the record's own scope. The two figures are the
 * record's own, agents called on BNB Chain and agents that can be hired
 * today, each counted once; neither is drawn as a share of the other.
 */
export function HeroLog({ called, hireable }: { called: number; hireable: number }) {
  const agents = called.toLocaleString('en-US');
  const ready = hireable.toLocaleString('en-US');
  return (
    <div className="frame pointer-events-none absolute inset-x-0 top-0 hidden lg:block">
      <p className="sr-only">
        Pokter has called {agents} agents; {ready} can be hired today.
      </p>
      <div aria-hidden className="t-readout mt-7 flex flex-col gap-1.5 text-[11.5px] leading-none">
        <span className="text-ink-3">&gt; ask every agent we list</span>
        <span className="text-ink-2">
          {agents} called · {ready} hireable today
        </span>
      </div>
    </div>
  );
}
