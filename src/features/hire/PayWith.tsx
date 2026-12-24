import { costLabel, heldLabel, type PayOption, type PaySourceId } from '@/lib/hire/pay-with';
import { cn } from '@/lib/ui/cn';

/**
 * What to pay with when the wallet is short of the agent's token.
 *
 * Only what this wallet holds enough of, each with the most it can cost. One
 * choice is shown the same way as several, so the buyer always sees what is
 * about to be spent.
 */
export function PayWith({ options, chosen, missing, onChoose }: {
  options: readonly PayOption[];
  chosen: PayOption;
  /** What is missing, in the agent's token: "0.1 $U". */
  missing: string;
  onChoose: (source: PaySourceId) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-sm font-medium">Pay with</legend>
      <p className="mb-1 text-[12.5px] text-ink-3">You need {missing} more. Pokter swaps only that much on PancakeSwap, then funds the job.</p>
      {options.map((option) => {
        const on = option.source === chosen.source;
        return (
          <label key={option.source} className={cn('-mx-2 flex cursor-pointer items-center gap-3 rounded-[10px] px-2 py-2 text-sm', on ? 'bg-paper' : 'hover:bg-paper')}>
            <input type="radio" name="pay-with" value={option.source} checked={on} onChange={() => onChoose(option.source)} className="size-4 shrink-0 accent-ink" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={cn(on && 'font-medium')}>{option.name}</span>
              <span className="text-[12px] text-ink-3">You have {heldLabel(option)}</span>
            </span>
            <span className="flex shrink-0 flex-col text-right">
              <span className="t-readout">{costLabel(option.maxIn, option)} {option.symbol}</span>
              <span className="text-[12px] text-ink-3">at most</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
