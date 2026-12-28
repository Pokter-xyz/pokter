import { cn } from '@/lib/ui/cn';

/**
 * Mainnet to the right in green, Testnet to the left in yellow, the word
 * inside. It shows the network the wallet reports, so the knob moves when
 * the wallet has agreed and not when it is pressed.
 */
export function NetworkToggle({ chainId, onChange, busy }: { chainId: 56 | 97; onChange: (chainId: 56 | 97) => void; busy: boolean }) {
  const mainnet = chainId === 56;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={mainnet}
      aria-label={mainnet ? 'Mainnet' : 'Mainnet, now on Testnet'}
      aria-disabled={busy || undefined}
      onClick={() => !busy && onChange(mainnet ? 97 : 56)}
      className={cn(
        'relative flex h-8 w-[100px] shrink-0 items-center rounded-full text-[12.5px] font-semibold transition-colors duration-200 motion-reduce:transition-none',
        mainnet ? 'justify-start bg-ok pl-3 text-paper' : 'justify-end bg-signal pr-3 text-signal-ink',
        busy && 'cursor-progress opacity-60',
      )}
    >
      {mainnet ? 'Mainnet' : 'Testnet'}
      <span
        aria-hidden
        className={cn(
          'absolute left-1 top-1 size-6 rounded-full bg-white shadow-sm transition-transform duration-200 motion-reduce:transition-none',
          mainnet && 'translate-x-[68px]',
        )}
      />
    </button>
  );
}
