/**
 * Scout's winter cap, drawn in the mark's own flat shapes.
 *
 * A group rather than an `<svg>`, so it sits inside whatever is wearing it.
 * Its origin is the middle of the trim's lower edge; the trim is 400 wide
 * and the tip falls to the right. The white parts carry a hairline in the
 * theme's rule colour, without which they vanish into a light page.
 */
export function SantaCap({ transform, edge = 7 }: { transform: string; edge?: number }) {
  return (
    <g transform={transform} data-winter-cap>
      <path d="M-172 -44C-168 -178 -96 -322 34 -334C150 -344 226 -262 244 -160C206 -204 160 -214 128 -192C156 -142 168 -96 172 -44Z" fill="#e0283c" />
      <path d="M128 -192C160 -214 206 -204 244 -160C234 -218 206 -268 164 -300C178 -258 164 -218 128 -192Z" fill="#b3182b" />
      <g fill="#fff" stroke="var(--rule-strong)" strokeWidth={edge}>
        <circle cx="250" cy="-138" r="48" />
        <rect x="-200" y="-88" width="400" height="92" rx="46" />
      </g>
    </g>
  );
}
