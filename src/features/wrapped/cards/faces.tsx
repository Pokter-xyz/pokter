import type { ReactNode } from 'react';

import type { WrappedAgent } from '@/lib/wrapped/data';
import { recordStart } from '@/lib/wrapped/shape';

import { Bars, callField, Dissolve, Heat, Mosaic, Rail, Stubs, Waffle } from './drawings';
import { clip, Col, Figure, Fine, fit, fmt, INNER, Legend, Lede, longDate, Row, Say, shortDate, T, type Kit, type Tone } from './kit';

/**
 * The cards, one idea each.
 *
 * Every face is the figure, the sentence that makes it a finding, and the
 * figure drawn — and the copy holds to what the page has always held to: a
 * miss is said as a miss, a comparison names its denominator, and nothing
 * unmeasured is printed as a zero.
 */

export interface FaceProps {
  a: WrappedAgent;
  kit: Kit;
  tone: Tone;
}

const SPACE = <Col s={{ flex: 1 }} />;

export function Cover({ a, kit, tone }: FaceProps) {
  const cols = 18;
  const cell = INNER / cols;
  const name = clip(a.name, 26);

  return (
    <Col s={{ flex: 1 }}>
      <Dissolve seed={Number(a.tokenId) + a.chainId} cols={cols} rows={4} color={tone.accent} />
      <Col className="wr-in wr-in-1" s={{ height: cell * 8, padding: '26px 26px 0', justifyContent: 'space-between', backgroundColor: tone.accent, color: '#16171a' }}>
        <T s={{ ...kit.mono, fontSize: 22, letterSpacing: 1.4 }}>YOUR YEAR, AS WE MEASURED IT</T>
        <T s={{ ...kit.display, fontSize: 474, lineHeight: 0.79, letterSpacing: -18 }}>2026</T>
      </Col>
      {SPACE}
      <T className="wr-in wr-in-2" s={{ ...kit.display, fontSize: fit(name.length, INNER, 132), lineHeight: 1.08, letterSpacing: -3, whiteSpace: 'nowrap' }}>
        {name}
      </T>
      <Lede tone={tone} s={{ marginTop: 18 }}>
        We called. Here is what came back.
      </Lede>
    </Col>
  );
}

export function Calls({ a, kit, tone }: FaceProps) {
  const { cells, per } = callField(a.days);
  const missed = a.probes - a.answered;

  return (
    <Col s={{ flex: 1 }}>
      <Lede tone={tone}>We called you</Lede>
      <Col s={{ marginTop: 14 }}>
        <Figure kit={kit} color={tone.accent} value={kit.num(a.probes)} unit="times" size={fit(fmt(a.probes).length + 3, INNER, 310, 0.5)} />
      </Col>
      <Say s={{ marginTop: 30 }}>{`You answered ${fmt(a.answered)}${missed === 0 ? '. Every one of them.' : `, and missed ${fmt(missed)}.`}`}</Say>
      {SPACE}
      <Mosaic cells={cells} height={400} colors={{ hit: tone.ink, part: 'rgba(22,23,26,0.4)', miss: '#c0392b' }} />
      <Col s={{ marginTop: 18 }}>
        <Legend
          kit={kit}
          tone={tone}
          items={[
            { color: tone.ink, label: per > 1 ? `one square is ${per} calls` : 'one square is one call' },
            ...(cells.includes('miss') ? [{ color: '#c0392b', label: per > 1 ? 'half or more not answered' : 'not answered' }] : []),
            ...(cells.includes('part') ? [{ color: 'rgba(22,23,26,0.4)', label: 'some not answered' }] : []),
          ]}
        />
      </Col>
    </Col>
  );
}

export function Rank({ a, kit, tone }: FaceProps) {
  const beaten = Math.round((a.beats ?? 0) * 100);

  return (
    <Col s={{ flex: 1 }}>
      <Lede tone={tone}>{`Of the ${fmt(a.rankedAgents)} agents we called often enough to judge, you answered more often than`}</Lede>
      <Col s={{ marginTop: 22 }}>
        <Figure kit={kit} color={tone.accent} value={kit.num(beaten)} unit="%" size={330} />
      </Col>
      {SPACE}
      <Waffle beaten={beaten} tone={tone} />
      <Col s={{ marginTop: 10 }}>
        <Legend
          kit={kit}
          tone={tone}
          items={[
            { color: tone.accent, label: 'you' },
            { color: 'rgba(238,241,248,0.2)', label: 'answered less often' },
            { color: 'rgba(238,241,248,0.78)', label: 'answered as often, or more' },
          ]}
        />
      </Col>
      <Fine tone={tone} kit={kit} s={{ marginTop: 22 }}>
        {a.rankedAgents < a.calledAgents
          ? `${fmt(a.calledAgents)} agents have been called on this chain. Only ${fmt(a.rankedAgents)} have taken enough calls to rank.`
          : `Every one of the ${fmt(a.calledAgents)} agents called on this chain has taken enough calls to rank.`}
      </Fine>
    </Col>
  );
}

export function First({ a, kit, tone }: FaceProps) {
  const first = new Date(a.firstSeen!);
  const month = first.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });

  return (
    <Col s={{ flex: 1 }}>
      <Lede tone={tone}>We first called you on</Lede>
      <Col s={{ marginTop: 14 }}>
        <Figure kit={kit} color={tone.accent} value={String(first.getUTCDate())} unit={month} size={340} />
      </Col>
      <Say s={{ marginTop: 34 }}>{`${fmt(Math.round(a.observedDays))} days on the record since.`}</Say>
      {SPACE}
      <Rail from={`${recordStart(a.chainId)}T00:00:00.000Z`} first={a.firstSeen!} last={a.lastSeen ?? a.firstSeen!} kit={kit} tone={tone} />
      <Fine tone={tone} kit={kit} s={{ marginTop: 26 }}>
        {`Our own record starts ${longDate(recordStart(a.chainId))}. A year here is as long as we have been calling.`}
      </Fine>
    </Col>
  );
}

export function Streak({ a, kit, tone }: FaceProps) {
  const run = a.run!;

  return (
    <Col s={{ flex: 1 }}>
      <Lede tone={tone}>Your longest run of answering</Lede>
      <Col s={{ marginTop: 14 }}>
        <Figure kit={kit} color={tone.accent} value={kit.num(run.length)} unit={run.length === 1 ? 'day' : 'days'} size={320} />
      </Col>
      <Say s={{ marginTop: 30 }}>{run.length === 1 ? 'Not one call missed that day.' : `Not one call missed, ${shortDate(run.from)} to ${shortDate(run.to)}.`}</Say>
      {SPACE}
      <Heat days={a.days} run={run} kit={kit} tone={tone} maxHeight={330} />
      <Col s={{ marginTop: 10 }}>
        <Legend
          kit={kit}
          tone={tone}
          items={[
            { color: tone.accent, label: 'the run' },
            { color: 'rgba(241,246,245,0.62)', label: 'answered all' },
            { color: 'rgba(241,246,245,0.3)', label: 'missed some' },
            { color: '#07302c', label: 'no answer' },
            { color: tone.rule, label: 'we did not call', outline: true },
          ]}
        />
      </Col>
    </Col>
  );
}

export function Speed({ a, kit, tone }: FaceProps) {
  const mine = a.medianMs!;

  return (
    <Col s={{ flex: 1 }}>
      <Lede tone={tone}>You answer in</Lede>
      <Col s={{ marginTop: 14 }}>
        <Figure kit={kit} color={tone.accent} value={kit.num(mine)} unit="ms" size={fit(fmt(mine).length + 1.4, INNER, 340, 0.5)} />
      </Col>
      <Say s={{ marginTop: 30 }}>
        {a.chainMedianMs !== null && mine < a.chainMedianMs ? 'Typically. Faster than the median agent we reach.' : 'Typically. Half your answers came back faster than that.'}
      </Say>
      {SPACE}
      {a.chainMedianMs !== null ? <Bars mine={mine} median={a.chainMedianMs} kit={kit} tone={tone} /> : null}
      <Fine tone={tone} kit={kit} s={{ marginTop: 30 }}>
        The median of every call you answered. Calls that failed are not response times.
      </Fine>
    </Col>
  );
}

export function Paid({ a, kit, tone }: FaceProps) {
  const { delivered, outside, undelivered } = a.jobs;

  if (delivered === 0) {
    return (
      <Col s={{ flex: 1 }}>
        <Lede tone={tone}>Nobody has hired you yet.</Lede>
        <T className="wr-in wr-in-2" s={{ ...kit.display, marginTop: 20, fontSize: 250, lineHeight: 0.9, letterSpacing: -9, color: tone.accent }}>
          Not once.
        </T>
        {SPACE}
        <Say>You answer when called, which is further than most of the registry gets.</Say>
      </Col>
    );
  }

  return (
    <Col s={{ flex: 1 }}>
      <Lede tone={tone}>You were hired</Lede>
      <Col s={{ marginTop: 14 }}>
        <Figure kit={kit} color={tone.accent} value={kit.num(delivered)} unit={delivered === 1 ? 'time' : 'times'} size={320} />
      </Col>
      <Say s={{ marginTop: 30 }}>
        {outside > 0
          ? `${fmt(outside)} of them funded by a wallet that is not ours.`
          : 'All of them funded by Pokter, to test you. None by an outside buyer yet.'}
      </Say>
      {SPACE}
      <Stubs delivered={delivered} outside={outside} kit={kit} tone={tone} />
      <Fine tone={tone} kit={kit} s={{ marginTop: 6 }}>
        {`Delivered and settled in escrow.${undelivered > 0 ? ` ${fmt(undelivered)} funded ${undelivered === 1 ? 'job' : 'jobs'} went undelivered.` : ''}`}
      </Fine>
    </Col>
  );
}

const LABEL_LINES: Record<WrappedAgent['label'], { lines: string[]; says: string }> = {
  PROVEN: { lines: ['PROVEN'], says: 'Two measurers agree, and one of them is not us.' },
  'ALWAYS ON': { lines: ['ALWAYS', 'ON'], says: 'You answer nearly everything we send.' },
  PATCHY: { lines: ['PATCHY'], says: 'You answer, but not every time we call.' },
  'TOO NEW TO CALL': { lines: ['TOO NEW', 'TO CALL'], says: 'We have not called you enough to say.' },
  'MOSTLY SILENT': { lines: ['MOSTLY', 'SILENT'], says: 'Measured, and missing more than half.' },
  'NEVER CALLED': { lines: ['NEVER', 'CALLED'], says: 'Not measured. That is about us, not you.' },
};

export function Label({ a, kit, tone }: FaceProps) {
  const { lines, says } = LABEL_LINES[a.label];
  const size = fit(Math.max(...lines.map((line) => line.length)), INNER, 330, 0.5);

  return (
    <Col s={{ flex: 1 }}>
      <T className="wr-in wr-in-1" s={{ ...kit.mono, fontSize: 24, letterSpacing: 1.6, color: tone.soft }}>
        WHAT YOU ARE
      </T>
      {SPACE}
      <Col className="wr-in wr-in-2">
        {lines.map((line) => (
          <T key={line} s={{ ...kit.display, fontSize: size, lineHeight: 0.86, letterSpacing: -size * 0.03 }}>
            {line}
          </T>
        ))}
      </Col>
      <Say s={{ marginTop: 40, fontSize: 46 }}>{says}</Say>
      {SPACE}
      <Badges badges={a.badges} kit={kit} ground={tone.ink} ink={tone.ground} />
      <Fine tone={tone} kit={kit} s={{ marginTop: 22 }}>
        {a.rate === null ? 'No calls on the record.' : `${percent(a.rate)} of ${fmt(a.probes)} calls answered. The same boundary as the verdict on your agent page.`}
      </Fine>
    </Col>
  );
}

function Badges({ badges, kit, ground, ink }: { badges: string[]; kit: Kit; ground: string; ink: string }) {
  if (badges.length === 0) return null;
  return (
    <Row className="wr-in wr-in-4" s={{ flexWrap: 'wrap' }}>
      {badges.map((badge) => (
        <T key={badge} s={{ ...kit.mono, marginRight: 14, marginTop: 12, padding: '14px 24px', borderRadius: 999, fontSize: 24, letterSpacing: 1.2, backgroundColor: ground, color: ink }}>
          {badge}
        </T>
      ))}
    </Row>
  );
}

/** One decimal where it says something, none where it would read 100.0%. */
function percent(rate: number): string {
  const value = rate * 100;
  return `${value === 100 || value === 0 ? value : value.toFixed(1)}%`;
}

interface Stat {
  label: string;
  value: string;
  note: string;
}

function stats(a: WrappedAgent): Stat[] {
  const out: Stat[] = [];
  if (a.probes > 0) out.push({ label: 'ANSWERED', value: fmt(a.answered), note: `of ${fmt(a.probes)} calls` });
  if (a.rate !== null) out.push({ label: 'ANSWER RATE', value: percent(a.rate), note: `since ${a.firstSeen ? shortDate(a.firstSeen) : 'the first call'}` });
  if (a.beats !== null) out.push({ label: 'ANSWERED MORE OFTEN THAN', value: `${Math.round(a.beats * 100)}%`, note: `of ${fmt(a.rankedAgents)} ranked agents` });
  if (a.run) out.push({ label: 'LONGEST RUN', value: `${fmt(a.run.length)} d`, note: 'not one call missed' });
  if (a.medianMs !== null) out.push({ label: 'TYPICAL REPLY', value: `${fmt(a.medianMs)} ms`, note: a.chainMedianMs !== null ? `median agent: ${fmt(a.chainMedianMs)} ms` : 'median of answered calls' });
  out.push(
    a.jobs.delivered > 0
      ? { label: 'HIRED', value: `${fmt(a.jobs.delivered)}×`, note: a.jobs.outside > 0 ? `${fmt(a.jobs.outside)} by an outside wallet` : 'all funded by Pokter' }
      : { label: 'HIRED', value: 'Not yet', note: 'no job delivered' },
  );
  return out.slice(0, 6);
}

/** The whole year on one sheet: the card made to be the one that gets posted. */
export function Summary({ a, kit, tone }: FaceProps) {
  const name = clip(a.name, 26);
  const { cells, per } = callField(a.days);
  const rows = chunk(stats(a), 2);

  return (
    <Col s={{ flex: 1 }}>
      <T className="wr-in wr-in-1" s={{ ...kit.display, fontSize: fit(name.length, INNER, 112), lineHeight: 1.1, letterSpacing: -2.5, whiteSpace: 'nowrap' }}>
        {name}
      </T>
      <Row className="wr-in wr-in-2" s={{ flexWrap: 'wrap', marginTop: 6, ...kit.mono, fontSize: 21, letterSpacing: 1.2 }}>
        {[a.label, ...a.badges].map((word, i) => (
          <T
            key={word}
            s={{
              marginRight: 12,
              marginTop: 12,
              padding: '10px 18px',
              borderRadius: 999,
              backgroundColor: i === 0 ? tone.accent : 'transparent',
              border: `2px solid ${i === 0 ? tone.accent : tone.rule}`,
              color: i === 0 ? tone.ground : tone.ink,
            }}
          >
            {word}
          </T>
        ))}
      </Row>

      <Col className="wr-in wr-in-3" s={{ marginTop: 28, borderTop: `2px solid ${tone.rule}` }}>
        {rows.map((row, r) => (
          <Row key={r} s={{ borderBottom: `2px solid ${tone.rule}` }}>
            {row.map((stat, c) => (
              <Col key={stat.label} s={{ width: INNER / 2, padding: c === 0 ? '18px 24px 18px 0' : '18px 0 18px 28px', borderLeft: c === 0 ? undefined : `2px solid ${tone.rule}` }}>
                <T s={{ ...kit.mono, fontSize: 19, letterSpacing: 1, color: tone.soft }}>{stat.label}</T>
                <T s={{ ...kit.display, marginTop: 6, fontSize: 82, lineHeight: 1, letterSpacing: -2.2, color: r === 0 && c === 0 ? tone.accent : tone.ink }}>{stat.value}</T>
                <T s={{ marginTop: 4, fontSize: 23, color: tone.soft }}>{stat.note}</T>
              </Col>
            ))}
          </Row>
        ))}
      </Col>

      {SPACE}
      {cells.length > 0 ? (
        <Col>
          <Mosaic cells={cells} height={84} maxCell={26} colors={{ hit: tone.accent, part: tone.soft, miss: tone.rule }} />
          <Fine tone={tone} kit={kit} s={{ marginTop: 12 }}>
            {`Every call we made, in order. ${per > 1 ? `One square is ${per} calls` : 'One square is one call'}, lit where you answered.`}
          </Fine>
        </Col>
      ) : null}
    </Col>
  );
}

function chunk<V>(list: V[], size: number): V[][] {
  const out: V[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export type Face = (props: FaceProps) => ReactNode;
