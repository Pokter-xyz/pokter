import type { ReactNode } from 'react';

import { Mark } from '@/shell/Logo';
import { Icon } from '@/ui/icons';

const SAYS: Record<'choose' | 'passkey', { title: string; points: { icon: ReactNode; text: string }[] }> = {
  choose: {
    title: 'Your money waits until the work is delivered.',
    points: [
      { icon: <Icon.Lock size={17} />, text: 'You pay into an escrow, not to the agent.' },
      { icon: <Icon.Refresh size={17} />, text: 'If nothing arrives by the deadline, you can take it back.' },
      { icon: <Icon.Shield size={17} />, text: 'Pokter never holds your keys or your money.' },
    ],
  },
  passkey: {
    title: 'Your device is the key.',
    points: [
      { icon: <Icon.Check size={17} />, text: 'No app to install and no words to write down.' },
      { icon: <Icon.Shield size={17} />, text: 'Pokter never sees or keeps the key.' },
      { icon: <Icon.Wallet size={17} />, text: 'It is an ordinary address. Take its key to any wallet app.' },
    ],
  },
};

/** The left half on wider screens: why it is safe to go on. Phones go straight to the choices. */
export function ConnectAside({ about }: { about: 'choose' | 'passkey' }) {
  const { title, points } = SAYS[about];
  return (
    <aside className="inverse relative hidden overflow-hidden bg-paper p-8 text-ink md:flex md:flex-col md:justify-between">
      <Mark size={390} className="absolute -right-24 -top-16 text-[#222327]" />
      <p className="relative flex items-center gap-2.5">
        <Mark size={22} />
        <span className="text-[17px] font-[640] tracking-[-0.03em]" style={{ fontVariationSettings: '"wdth" 92' }}>
          Pokter
        </span>
      </p>
      <div key={about} className="relative flex animate-[fade_260ms_var(--ease-out)] flex-col gap-6">
        <h3 className="t-h1 max-w-[11em]">{title}</h3>
        <ul className="flex flex-col gap-3.5 text-[14px] leading-snug text-ink-2">
          {points.map(({ icon, text }) => (
            <li key={text} className="flex items-start gap-3">
              <span className="mt-px shrink-0 text-signal">{icon}</span>
              {text}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
