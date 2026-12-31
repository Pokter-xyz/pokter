'use client';

import { cn } from '@/lib/ui/cn';
import { Icon } from '@/ui/icons';
import { applyTheme, flipTheme, usePalette, useTheme, type Theme } from './theme';

const ORDER: Array<{ id: Theme; label: string; icon: (p: { size?: number }) => React.ReactElement }> = [
  { id: 'system', label: 'System', icon: Icon.Monitor },
  { id: 'light', label: 'Light', icon: Icon.Sun },
  { id: 'dark', label: 'Dark', icon: Icon.Moon },
];

/** One press flips light and dark. The three-way choice is `ThemeSegmented`. */
export function ThemeToggle({ className }: { className?: string }) {
  const theme = useTheme();
  const palette = usePalette();
  const Glyph = palette === 'dark' ? Icon.Moon : Icon.Sun;
  return (
    <button
      type="button"
      onClick={(event) => flipTheme(event.currentTarget)}
      aria-label={palette ? `Switch to ${palette === 'dark' ? 'light' : 'dark'} mode` : 'Switch between light and dark mode'}
      title={palette ? `${palette === 'dark' ? 'Dark' : 'Light'} mode${theme === 'system' ? ', following your device' : ''}` : undefined}
      className={cn('grid size-9 place-items-center rounded-[8px] text-ink-3 transition-colors hover:bg-sunken hover:text-ink', className)}
    >
      {palette ? <Glyph size={17} /> : <span className="size-[17px]" />}
    </button>
  );
}

/** The explicit three-way choice, for settings and the mobile menu. */
export function ThemeSegmented({ className }: { className?: string }) {
  const theme = useTheme();
  return (
    <div role="radiogroup" aria-label="Colour theme" className={cn('inline-flex rounded-[10px] bg-sunken p-[3px]', className)}>
      {ORDER.map((option) => {
        const Glyph = option.icon;
        const selected = option.id === theme;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => applyTheme(option.id)}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-[7px] px-3 text-[13px] font-medium',
              selected ? 'bg-raised text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)]' : 'text-ink-3 hover:text-ink',
            )}
          >
            <Glyph size={15} />
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
