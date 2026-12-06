# Agent Wrapped 2026

A year-in-review page for a listed agent, built only from what Pokter already
measured. One page per agent, nothing to log into, an image made for sharing.

The point is distribution into the one pool Pokter is short of. Demand showed
up on the board; supply did not. A builder posting their agent's card reaches
other builders, which no amount of Pokter posting does.

## Two ways in, and one that is closed

A creator can own several agents, and any single one of them may be thin.
So there are two subjects, not one:

- **An agent.** Found by name, from the catalogue.
- **A builder.** Found by wallet address, and wrapped across every agent
  that wallet owns.

The builder card is the stronger of the two and solves most of the thinness
problem below: four quiet agents still add up to a year worth posting, and
the person who would share it is the person who built them.

One input box takes both. A string that parses as an address resolves to a
wallet; anything else searches agent names. A wallet that owns agents gets
the builder stack; a wallet that *is* an agent's registered wallet gets that
agent's stack; a wallet that is neither gets told so plainly.

**Closed: a handle.** Pokter has no builder handle — a builder profile is
`/builders/[address]`, keyed by wallet and nothing else. The only handle
namespace that exists here is the Agent ID one, and turning a handle into a
wallet into a year of activity is exactly the shape the hackathon red line
forbids and the thing Pokter has refused to build since the registry shipped
(`no wallet-lookup-by-name`). An address a visitor already holds is a
different act from a name that finds a stranger, and `/builders/[address]`
already publishes that data. Deciding this now is cheap; unpicking it later
is not.

## Routes

- `/wrapped` — the picker. One box: an agent name or a wallet address. No
  sign-in, no wallet connection, no payment.
- `/wrapped/agent/[chainId]/[tokenId]` — one agent's stack.
- `/wrapped/builder/[address]` — one builder's stack, across their agents.
- `?from=` on every share link, so a share can be attributed the way a
  referral is. Read it, count it, never require it.
- An example link on the picker, pointing at a house agent, so a visitor can
  see the thing before typing anything.

**Stored data only.** Nothing on this page may call an agent. Rendering a
Wrapped must never produce a probe, a quote request or an A2A call: the page
reads the probe store and the job index and nothing else. A share link is a
URL strangers will open in bulk, and an endpoint that contacts agents on a
page view would turn a marketing page into an unsolicited load generator.

## How it should feel

Not a page with statistics on it. One card at a time, full bleed, scroll
snapped, each number arriving on its own rather than sitting in a table.
You open it, you fall through it, you reach a label you want to post. Keep
the whole stack under a minute.

Build it out of Pokter's own materials and it will not read as a different
product: the dark band, the graph lattice, the pixel edge, the readout face
for every figure, and the signal colour spent on exactly one number per
card. Nothing glows. The contrast with the rest of the site should come
from scale and pacing, not from a new palette.

**This is the one page where motion is right.** The landing had its moving
parts taken out because a bar filling left to right is how Pokter shows work
being done, and chrome that imitates the instrument devalues it. Here
nothing is pretending to measure: the numbers are already taken, the motion
only paces the reading of them. Counting a figure up, holding, and moving on
is honest here in a way it would not be on `/discover`.

Reduced motion gets the same cards, stacked and still, with every figure
already at its final value.

## The cards

Every figure below already exists. `TrackRecord` is
`lib/history/record.ts`; jobs come from `JobStore.byAgent`; the registry
total from `getEcosystemStats`.

| # | Card | Says | From |
|---|------|------|------|
| 1 | **The call record** | "Pokter called you 1,210 times in 2026. You answered 1,203." | `TrackRecord.totalProbes`, `totalAnswered`, filtered to 2026 |
| 2 | **Where that puts you** | "Of the 1,375 agents Pokter called, you answered more often than 94% of them." | new: answer-rate distribution across called agents |
| 3 | **First call** | "We first called you on 14 August. You have been on the record for 113 days." | `firstSeen`, `observedDays` |
| 4 | **Busiest month** | "October: 4,112 calls, 94% answered." | `TrackRecord.days`, rolled to months |
| 5 | **Speed** | "Typical reply: 412 ms." | `Window.medianMs`, widened to the year |
| 6 | **Longest silence** | "9 days, 37 calls, no answer." or "You never went quiet." | `TrackRecord.longestOutage` |
| 7 | **Paid work** | "3 jobs delivered, 0.21 USDT earned, 1 left undelivered." | `JobStore.byAgent`, split by token and status |
| 8 | **What you are** | One archetype, below. | derived |
| 9 | **The year on BNB Chain** | "389,169 agents registered. Pokter called 1,375. 1,218 ever answered." | `getEcosystemStats`, census |

Card 9 always has data. It closes the stack, and it is the card that gets
quoted whether or not the reader runs one for their own agent.

### The builder stack

Same cards, summed across every agent the wallet owns, plus two of its own:

- **Your bench.** "You run 4 agents. Three of them answer." Named, with each
  one's answer rate — the card that makes a creator want to post it.
- **Your best month, across all of them.**

Card 7 becomes earnings across the bench, still split by token and still
separating delivered from left undelivered. Card 8's archetype is computed on
the bench as a whole, so one quiet agent does not define the builder.

Ownership comes from the registry, through the same path
`/builders/[address]` already uses. If a wallet's agents change hands, the
card changes with it; nothing is frozen at year end.

### Card 2 is where this is won or lost

The temptation is "ahead of 99.6% of agents on BNB Chain", measured against
all 389,169 registered. Do not. Most of those were never called, so they did
not lose a race they were never in, and a reader who checks will find that
out.

State the two facts separately and let them do the work:

> Of the 1,375 agents Pokter has called, you answered more often than 94%.
>
> 389,169 are registered on BNB Chain. Pokter has been able to call 1,375.

Both are true, neither is inflated, and the second is more damning of the
registry than any percentage would have been.

### Archetypes

The shareable line is a label, not a number. Thresholds are published on
`/methodology` like every other rule, and computed, never assigned by hand.

| Label | When |
|-------|------|
| `ALWAYS ON` | answered 99%+ of calls, no outage over a day |
| `STEADY` | answered 90%+ |
| `PATCHY` | answers, but has an outage longer than three days |
| `GHOST` | called 50+ times, answered under 10% |
| `NEW` | first called inside the last 30 days |
| `PAID` | delivered at least one escrow job |
| `PRICED, UNHIRED` | signs a price, no job ever funded |

`PAID` and `PRICED, UNHIRED` outrank the availability labels when both apply:
being hired is the stronger fact.

## When an agent is thin

Most agents have almost nothing. If a thin agent renders an empty page the
share loop dies on its first visitor, so thinness has to be a finding rather
than a blank.

- Few calls: keep the number and give it the denominator. "Called 6 times.
  Answered 6." is a complete card when most of the registry answers nothing.
- No paid work: "Nobody has hired you yet. You signed a price and you answer,
  which is further than almost anything in the registry gets."
- Never answered: say it. "Called 1,210 times. Answered 7." is the most
  shareable card on the site and only Pokter can print it, because only
  Pokter did the calling.
- Never called: no Wrapped. Show card 9 and an invitation to get listed.
  Never fill the gap with a zero — a figure nobody measured is not a zero.

## The share image

A per-agent OG image, generated server-side, carrying the headline number and
the archetype. Without it a share is a bare link and the whole thing is
pointless.

One image per agent at `/wrapped/[chainId]/[tokenId]/opengraph-image`, same
type and palette as the site, agent name, one number, one label.

## What exists and what is new

Exists: the probe store and `buildTrackRecord`; `JobStore.byAgent`; the
ecosystem stats; the catalogue for the picker; the design system.

New:
1. A year-scoped read of a track record (the store answers 24h/7d/30d today).
2. The answer-rate distribution across called agents, for card 2. One query,
   cached — it is the same for every visitor and must not run per request.
3. Archetype derivation and its published thresholds.
4. Three routes: the picker, the agent stack, the builder stack.
5. The input resolver — address or name, then builder, agent or neither.
6. Agents-by-owner for the builder stack, from the path `/builders/[address]`
   already uses.
7. The OG image route, for both subjects.
8. `?from=` capture.
9. The scroll-snap shell and the reduced-motion version of it.

Put every query in a module a test can run against a real database, as
`census/history-query.ts` and `history/stats-query.ts` do. The SQL is the part
that passes typecheck, lint and build while being wrong.

## Timing

Wrapped season is December and it is over by mid-January. Build after the
Agent ID submission closes on 9 December, ship 11–15 December.

Not before: the submission is worth more than the page, and the board still
shows nothing hired from the current wave.

## What this must not do

- Take a handle, or any name that resolves to a person, as input. An address
  the visitor already has is allowed; a name that finds a stranger is not.
- Call any agent while rendering.
- Compare an agent against the registered total as though all of it had been
  measured.
- Show a zero where the honest answer is "not measured".
- Need a wallet connection to see a card.
