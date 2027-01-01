import { useId } from 'react';

import { cn } from '@/lib/ui/cn';

/**
 * A payment token's own logo, as a small round coin.
 *
 * The symbol comes from Pokter's list of tokens (`network/tokens.ts`), never
 * from a contract, so a token that calls itself USDT cannot borrow the mark.
 * Drawn here rather than fetched: a logo that loads late, or from someone
 * else's server, has no place beside a payment. Always decoration, because
 * the symbol is written next to it.
 */
export function Coin({ symbol, size = 26, className }: { symbol: string; size?: number; className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden data-coin={symbol} className={cn('shrink-0 rounded-full', className)}>
      {coinFace(symbol, id)}
      {/* A hairline edge, so the black coin still reads as one on a dark page. */}
      <circle cx="16" cy="16" r="15.5" fill="none" stroke="#fff" strokeOpacity="0.28" />
    </svg>
  );
}

/**
 * The logo itself, in a 32 by 32 box, for a picture that holds several. `id`
 * keeps one coin's gradients from another's. Groups, not fragments: a share
 * card draws only real SVG elements.
 */
export function coinFace(symbol: string, id: string) {
  switch (symbol) {
    case '$U':
      return (
        <g>
          <defs>
            <linearGradient id={`${id}-gold`} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#9b8539" />
              <stop offset="1" stopColor="#e6d57f" />
            </linearGradient>
            <linearGradient id={`${id}-silver`} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#dcdcdc" />
              <stop offset="1" stopColor="#9b9a9f" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="16" fill="#000" />
          <g transform="translate(8.2 7.7) scale(0.12)">
            <path fill={`url(#${id}-gold)`} d="M0 0h39v80a26 26 0 0 0 52 0h39a65 65 0 0 1-130 0z" />
            <path fill={`url(#${id}-silver)`} d="M91 0h39v80a45.5 45.5 0 0 1-91 0 26 26 0 0 0 52 0z" />
          </g>
        </g>
      );
    case 'USDT':
      return (
        <g>
          <circle cx="16" cy="16" r="16" fill="#26a17b" />
          <path
            fill="#fff"
            d="M17.922 17.383v-.002c-.11.008-.677.042-1.942.042-1.01 0-1.721-.03-1.971-.042v.003c-3.888-.171-6.79-.848-6.79-1.658 0-.809 2.902-1.486 6.79-1.66v2.644c.254.018.982.061 1.988.061 1.207 0 1.812-.05 1.925-.06v-2.643c3.88.173 6.775.85 6.775 1.658 0 .81-2.895 1.485-6.775 1.657m0-3.59v-2.366h5.414V7.819H8.595v3.608h5.414v2.365c-4.4.202-7.709 1.074-7.709 2.118 0 1.044 3.309 1.915 7.709 2.118v7.582h3.913v-7.584c4.393-.202 7.694-1.073 7.694-2.116 0-1.043-3.301-1.914-7.694-2.117"
          />
        </g>
      );
    case 'USDC':
      return (
        <g>
          <circle cx="16" cy="16" r="16" fill="#2775ca" />
          <path
            fill="#fff"
            d="M20.022 18.124c0-2.124-1.28-2.852-3.84-3.156-1.828-.243-2.193-.728-2.193-1.578 0-.85.61-1.396 1.828-1.396 1.097 0 1.707.364 2.011 1.275a.458.458 0 0 0 .427.303h.975a.416.416 0 0 0 .427-.425v-.06a3.04 3.04 0 0 0-2.743-2.489V9.142c0-.243-.183-.425-.487-.486h-.915c-.243 0-.426.182-.487.486v1.396c-1.829.242-2.986 1.456-2.986 2.974 0 2.002 1.218 2.791 3.778 3.095 1.707.303 2.255.668 2.255 1.639 0 .97-.853 1.638-2.011 1.638-1.585 0-2.133-.667-2.316-1.578-.06-.242-.244-.364-.427-.364h-1.036a.416.416 0 0 0-.426.425v.06c.243 1.518 1.219 2.61 3.23 2.914v1.457c0 .242.183.425.487.485h.915c.243 0 .426-.182.487-.485V21.34c1.829-.303 3.047-1.578 3.047-3.217z"
          />
          <path
            fill="#fff"
            d="M12.892 24.497c-4.754-1.7-7.192-6.98-5.424-11.653.914-2.55 2.925-4.491 5.424-5.402.244-.121.365-.303.365-.607v-.85c0-.242-.121-.424-.365-.485-.061 0-.183 0-.244.06a10.895 10.895 0 0 0-7.13 13.717c1.096 3.4 3.717 6.01 7.13 7.102.244.121.488 0 .548-.243.061-.06.061-.122.061-.243v-.85c0-.182-.182-.424-.365-.546zm6.46-18.936c-.244-.122-.488 0-.548.242-.061.061-.061.122-.061.243v.85c0 .243.182.485.365.607 4.754 1.7 7.192 6.98 5.424 11.653-.914 2.55-2.925 4.491-5.424 5.402-.244.121-.365.303-.365.607v.85c0 .242.121.424.365.485.061 0 .183 0 .244-.06a10.895 10.895 0 0 0 7.13-13.717c-1.096-3.46-3.778-6.07-7.13-7.162z"
          />
        </g>
      );
    case 'USD1':
      return (
        <g>
          <defs>
            <linearGradient id={`${id}-face`} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#b97c2a" />
              <stop offset="1" stopColor="#945b1e" />
            </linearGradient>
            <linearGradient id={`${id}-one`} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#fdf6bd" />
              <stop offset="1" stopColor="#f6d95d" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="16" fill="#e2b040" />
          <circle cx="16" cy="16" r="13.4" fill={`url(#${id}-face)`} />
          <path fill="#c68f38" d="M2.8 14.6l6 .9-3.4-5.2 6.4 3.6L11 8l5 5.4 4.6-1.2c3 .3 5.2 2.4 5.6 6.4-1.6-1.2-3-1.5-4.8-1.3-2.2 3-5.4 3.8-8.6 5.4L6.6 27l1.6-3-3.8 1.4 1.6-2.8-2.6.4 3-3.6z" opacity="0.65" />
          <path fill={`url(#${id}-one)`} d="M14.9 24.9V10.7c-1.1.9-2.4 1.4-4 1.6V9.9c2-.5 3.5-1.6 4.4-3.5h2.5v18.5z" />
        </g>
      );
    case 'BNB':
    case 'tBNB':
      return (
        <g>
          <circle cx="16" cy="16" r="16" fill="#f0b90b" />
          <path
            fill="#fff"
            d="M12.116 14.404L16 10.52l3.886 3.886 2.26-2.26L16 6l-6.144 6.144zM6 16l2.26-2.26L10.52 16l-2.26 2.26zm6.116 1.596L16 21.48l3.886-3.886 2.26 2.259L16 26l-6.144-6.144-.003-.003zM21.48 16l2.26-2.26L26 16l-2.26 2.26zm-3.188-.002h.002V16L16 18.294l-2.291-2.29-.004-.004L16 13.706z"
          />
        </g>
      );
    default:
      /* A token added before its logo was drawn still gets a coin, with its first letter. */
      return (
        <g>
          <circle cx="16" cy="16" r="16" fill="#6b6f76" />
          <text x="16" y="21.5" textAnchor="middle" fontSize="16" fontWeight="600" fill="#fff">{symbol.replace(/^\$/, '').charAt(0)}</text>
        </g>
      );
  }
}
