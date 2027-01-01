/** The signs the templates carry in their repository, in a 980 by 980 box. */
export const TEMPLATE_SIGNS: Record<string, string> = {
  starter: 'M490 270V710M270 490H710',
  'health-factor': 'M210 640A290 290 0 1 1 770 640M490 560L640 400',
  yield: 'M250 700V580M490 700V430M730 700V280',
  liquidity: 'M330 290H240V690H330M650 290H740V690H650M460 490H520',
  'grid-trading': 'M250 650L410 330L570 650L730 330',
  'token-safety': 'M220 490a270 270 0 1 0 540 0a270 270 0 1 0 -540 0M375 500L458 583L615 415',
};

export function TemplateIcon({ id, className }: { id: string; className?: string }) {
  return (
    <svg viewBox="0 0 980 980" width={44} height={44} aria-hidden className={className}>
      <rect width="980" height="980" rx="214" fill="var(--sunken)" />
      <path d={TEMPLATE_SIGNS[id]} fill="none" stroke="var(--ink)" strokeWidth="56" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
