import type { AgentDay, RunSpan } from '@/lib/wrapped/query';
import { along, calendar, callCells, dissolve, fitGrid, type CallCell, type DayState } from '@/lib/wrapped/shape';

import { Col, INNER, Row, Shape, T, shortDate, type Kit, type Tone } from './kit';

/**
 * What the cards draw with: each figure's own picture, made of the record
 * rather than laid over it. Nothing here is ornament — a square is a call
 * or a day, a bar is a measured time — so a card can be read without its
 * sentence and still say the same thing.
 */

/** Past this a square stands for several calls, and the card says how many. */
const MAX_CALL_CELLS = 640;

export function callField(days: AgentDay[]) {
  return callCells(days, MAX_CALL_CELLS);
}

/** One square per call, in the order they were made. */
export function Mosaic({
  cells,
  height,
  colors,
  maxCell = 64,
  className = 'wr-sweep',
}: {
  cells: CallCell[];
  height: number;
  colors: Record<CallCell, string>;
  maxCell?: number;
  className?: string;
}) {
  const { cols, rows, cell } = fitGrid(cells.length, INNER, height, maxCell);
  const gap = Math.max(2, Math.round(cell * 0.16));
  const box = cell - gap;

  const radius = Math.min(8, box * 0.16);

  /*
   * One drawing rather than a box per square: the image renderer lays out
   * every box it is given, and several hundred of them cost seconds a card.
   */
  return (
    <Col className={className}>
      <svg width={cols * cell} height={rows * cell} viewBox={`0 0 ${cols * cell} ${rows * cell}`}>
        {cells.map((state, i) => (
          <rect key={i} x={(i % cols) * cell} y={Math.floor(i / cols) * cell} width={box} height={box} rx={radius} fill={colors[state]} />
        ))}
      </svg>
    </Col>
  );
}

/** Every day on the record as a square, a column to the week, the longest run picked out. */
export function Heat({ days, run, kit, tone, maxHeight }: { days: AgentDay[]; run: RunSpan | null; kit: Kit; tone: Tone; maxHeight: number }) {
  const { weeks, months } = calendar(days, run);
  const cell = Math.min(74, INNER / Math.max(1, weeks.length), maxHeight / 7);
  const gap = Math.max(2, Math.round(cell * 0.14));
  const box = cell - gap;
  const fill: Record<DayState, string> = {
    run: tone.accent,
    all: 'rgba(241,246,245,0.62)',
    some: 'rgba(241,246,245,0.3)',
    none: '#07302c',
    quiet: 'transparent',
    out: 'transparent',
  };

  return (
    <Col className="wr-in wr-in-4">
      <Row s={{ position: 'relative', height: 30, ...kit.mono, fontSize: 19, letterSpacing: 0.6, color: tone.soft }}>
        {months.map((month, i) =>
          /* Two labels closer than their own width would print over each other. */
          i > 0 && month.col - months[i - 1]!.col < 54 / cell ? null : (
            <T key={`${month.label}${month.col}`} s={{ position: 'absolute', left: month.col * cell, top: 0 }}>
              {month.label.toUpperCase()}
            </T>
          ),
        )}
      </Row>
      <Row>
        {weeks.map((week, w) => (
          <Col key={w} s={{ width: cell }}>
            {week.map((state, d) => (
              <Shape
                key={d}
                s={{
                  width: box,
                  height: box,
                  marginBottom: gap,
                  borderRadius: Math.min(10, box * 0.18),
                  backgroundColor: fill[state],
                  border: state === 'quiet' ? `2px solid ${tone.rule}` : undefined,
                }}
              />
            ))}
          </Col>
        ))}
      </Row>
    </Col>
  );
}

/** A hundred squares for a hundred agents: the ones answered more often than, this one, and the rest. */
export function Waffle({ beaten, tone }: { beaten: number; tone: Tone }) {
  const cols = 20;
  const gap = 9;
  const box = (INNER - gap * (cols - 1)) / cols;
  const mine = Math.min(99, Math.max(0, Math.round(beaten)));

  return (
    <Col className="wr-sweep">
      {Array.from({ length: 5 }, (_, row) => (
        <Row key={row} s={{ marginBottom: gap }}>
          {Array.from({ length: cols }, (_, col) => {
            const i = row * cols + col;
            return (
              <Shape
                key={col}
                s={{
                  width: box,
                  height: box,
                  marginRight: col === cols - 1 ? 0 : gap,
                  borderRadius: 7,
                  backgroundColor: i === mine ? tone.accent : i < mine ? 'rgba(238,241,248,0.2)' : 'rgba(238,241,248,0.78)',
                }}
              />
            );
          })}
        </Row>
      ))}
    </Col>
  );
}

/** The record as a rail, from the day Pokter started calling anyone to the last call, with the first call to this agent marked on it. */
export function Rail({ from, first, last, kit, tone }: { from: string; first: string; last: string; kit: Kit; tone: Tone }) {
  const at = along(from, last, first) * INNER;
  const marker = 52;
  /* Kept on the sheet at either end, where half a marker would hang off it. */
  const x = Math.min(INNER - marker, Math.max(0, at - marker / 2));

  return (
    <Col className="wr-in wr-in-4">
      <Row s={{ position: 'relative', height: marker, alignItems: 'center' }}>
        <Shape s={{ position: 'absolute', left: 0, top: marker / 2 - 7, width: INNER, height: 14, borderRadius: 7, backgroundColor: tone.rule }} />
        <Shape s={{ position: 'absolute', left: x, top: marker / 2 - 7, width: INNER - x, height: 14, borderRadius: 7, backgroundColor: tone.ink }} />
        <Shape s={{ position: 'absolute', left: x, top: 0, width: marker, height: marker, borderRadius: 12, backgroundColor: '#f0b90b', border: `5px solid ${tone.ink}` }} />
      </Row>
      <Row s={{ justifyContent: 'space-between', marginTop: 18, ...kit.mono, fontSize: 20, letterSpacing: 0.4, color: tone.soft }}>
        <T>{`${shortDate(from).toUpperCase()} · OUR RECORD STARTS`}</T>
        <T>{`LAST CALL · ${shortDate(last).toUpperCase()}`}</T>
      </Row>
    </Col>
  );
}

/** Two measured times against each other, to the same scale. */
export function Bars({ mine, median, kit, tone }: { mine: number; median: number; kit: Kit; tone: Tone }) {
  const scale = Math.max(mine, median, 1);
  const bar = (label: string, ms: number, color: string, ink: string) => (
    <Col s={{ marginTop: 22 }}>
      <Row s={{ justifyContent: 'space-between', ...kit.mono, fontSize: 22, letterSpacing: 0.4, color: tone.soft }}>
        <T>{label}</T>
        <T s={{ color: ink }}>{`${ms.toLocaleString('en-US')} ms`}</T>
      </Row>
      <Row s={{ marginTop: 12, height: 46, borderRadius: 10, backgroundColor: tone.rule }}>
        <Shape className="wr-grow" s={{ width: Math.max(14, (ms / scale) * INNER), height: 46, borderRadius: 10, backgroundColor: color }} />
      </Row>
    </Col>
  );

  return (
    <Col className="wr-in wr-in-4">
      {bar('YOU', mine, tone.accent, tone.ink)}
      {bar('THE MEDIAN AGENT WE REACH', median, 'rgba(238,236,229,0.5)', tone.ink)}
    </Col>
  );
}

/** One stub per delivered job, the ones an outside wallet paid for filled in. */
export function Stubs({ delivered, outside, kit, tone }: { delivered: number; outside: number; kit: Kit; tone: Tone }) {
  const shown = Math.min(delivered, 12);
  const more = delivered - shown;
  const gap = 24;
  const width = (INNER - gap * 5) / 6;

  return (
    <Row className="wr-in wr-in-4" s={{ flexWrap: 'wrap' }}>
      {Array.from({ length: shown }, (_, i) => {
        const last = more > 0 && i === shown - 1;
        const paid = !last && i < outside;
        return (
          <Col
            key={i}
            s={{
              width,
              height: 96,
              marginRight: i % 6 === 5 ? 0 : gap,
              marginBottom: gap,
              padding: '12px 14px',
              justifyContent: 'space-between',
              borderRadius: 14,
              backgroundColor: paid ? tone.accent : 'transparent',
              border: `3px solid ${paid ? tone.accent : tone.rule}`,
              color: paid ? '#16171a' : tone.soft,
              ...kit.mono,
            }}
          >
            <T s={{ fontSize: 17, letterSpacing: 0.6 }}>{last ? 'AND' : `JOB ${String(i + 1).padStart(2, '0')}`}</T>
            <T s={{ fontSize: 19, letterSpacing: 0.4, color: paid ? '#16171a' : tone.ink }}>{last ? `+${more + 1} MORE` : paid ? 'OUTSIDE' : 'POKTER'}</T>
          </Col>
        );
      })}
    </Row>
  );
}

/** The site's footer edge: squares of one colour thinning upward into the ground. */
export function Dissolve({ seed, cols, rows, color }: { seed: number; cols: number; rows: number; color: string }) {
  const cell = INNER / cols;
  const grid = dissolve(seed, cols, rows);
  return (
    <Col className="wr-sweep-up">
      {/* Each square overlaps its neighbours by a hair, which closes the seams scaling would open between them. */}
      <svg width={INNER} height={rows * cell} viewBox={`0 0 ${INNER} ${rows * cell}`}>
        {grid.flatMap((row, r) => row.map((on, c) => (on ? <rect key={`${r}.${c}`} x={c * cell - 0.5} y={r * cell - 0.5} width={cell + 1} height={cell + 1} fill={color} /> : null)))}
      </svg>
    </Col>
  );
}
