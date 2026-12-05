import { EDGE_CELL, EDGE_ROWS, pixelEdge } from '@/lib/ui/pixel-edge';

const SQUARES = pixelEdge();

/**
 * The footer's top edge, a dissolve of the band's squares into the paper
 * above it (`pixel-edge.ts` decides which). CSS only, and still under
 * reduced motion: the squares that would move just stay, or stay away.
 *
 * The squares also fade as they climb. Density alone carried the dissolve
 * while the band was yellow, a short step in value from the paper; the
 * band's colour is the longest step there is, and without the fade the
 * same squares read as torn paper rather than a dissolve.
 */
export function PixelEdge() {
  return (
    <div aria-hidden className="pointer-events-none relative overflow-hidden [mask-image:linear-gradient(to_top,black_30%,transparent_100%)]" style={{ height: EDGE_ROWS * EDGE_CELL }}>
      {SQUARES.map((square) => (
        <span
          key={`${square.col}:${square.row}`}
          className="edge-square absolute bg-[var(--band)]"
          data-kind={square.kind}
          style={{
            left: square.col * EDGE_CELL,
            bottom: square.row * EDGE_CELL,
            width: EDGE_CELL,
            height: EDGE_CELL,
            ['--d' as string]: `${square.duration.toFixed(2)}s`,
            ['--o' as string]: `${square.offset.toFixed(2)}s`,
          }}
        />
      ))}
    </div>
  );
}
