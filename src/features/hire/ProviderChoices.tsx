import type { ProviderChoice } from '@/lib/hire/useHire';
import { cn } from '@/lib/ui/cn';

/**
 * Who delivers, for the few agents that can be delivered more than one way.
 * The one that will is already chosen; this is where a buyer changes it, and
 * where the others say why they are not the default.
 */
export function ProviderChoices({ providers, selected, onSelect }: { providers: ProviderChoice[]; selected: string; onSelect: (address: string) => void }) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-[13.5px] font-medium text-ink">Who delivers</legend>
      {providers.map((p) => (
        <label key={p.address} className={cn('-mx-3 flex items-start gap-3 rounded-[12px] px-3 py-2', p.reachable ? 'cursor-pointer hover:bg-sunken/55' : 'cursor-default opacity-60', selected === p.address && 'bg-sunken')}>
          <input type="radio" name="provider" className="mt-1 size-[17px] shrink-0 accent-ink" checked={selected === p.address} onChange={() => onSelect(p.address)} disabled={!p.reachable} />
          <span className="flex flex-col gap-0.5">
            <span className="text-[13.5px] font-medium text-ink">
              {p.label} {!p.reachable && <span className="font-normal text-ink-3">· not available for this hire</span>}
            </span>
            <span className="text-[12.5px] leading-snug text-ink-3">{p.note}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
