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

### Archetypes: no new taxonomy

Pokter already classifies every agent twice — a verdict (`proof/engine.ts`)
and a five-rung ladder (`agents/maturity.ts`), both with published constants
and both on the agent's own page. A third set of labels would let the same
agent read `Reliable` in one place and `Patchy` in another, and the first
person to notice would be right to stop trusting all three.

**So the Wrapped label is the verdict, said in a word somebody would post.**
Same boundary, same constant, no new number. The card shows the big word,
and under it the verdict with its provenance chip, so anyone cross-checking
the agent page finds agreement rather than a contradiction.

| Verdict | Boundary, unchanged | Wrapped word | Line |
|---------|--------------------|--------------|------|
| `proven` | `PROVEN_MIN_PROBES` 40, `PROVEN_MIN_MEASURERS` 2, `PROVEN_MIN_WINDOW_DAYS` 1, `PROVEN_MIN_SCORE` 0.9 | **PROVEN** | Two measurers agree, and one of them is not us. |
| `reliable` | score ≥ `PROVEN_MIN_SCORE`, only Pokter measuring | **ALWAYS ON** | You answer nearly everything we send. |
| `emerging` | measured, between `FAILING_MAX_SCORE` and `PROVEN_MIN_SCORE` | **PATCHY** | You answer, but not every time we call. |
| `observed` | under `PROVEN_MIN_PROBES`, or too short a window | **TOO NEW TO CALL** | We have not called you enough to say. |
| `failing` | score ≤ `FAILING_MAX_SCORE` 0.5 | **MOSTLY SILENT** | Measured, and missing more than half. |
| `unproven` | nothing measured | **NEVER CALLED** | Not measured. That is about us, not you. |

### Badges, which are facts

Stacked under the label — `ALWAYS ON · PAID · NEVER DARK`. A fact cannot
contradict a classification, so these are safe to add where a label is not.

| Badge | Earned when | New number? |
|-------|-------------|-------------|
| `PAID BY A STRANGER` | at least one escrow job delivered and settled, funded by a wallet that is neither a team wallet nor the agent's own | no — one is the bar |
| `NEVER DARK` | no observed outage of a day or more, across at least `RELIABLE_OBSERVED_DAYS` 30 observed days | no — reuses the ladder's constant |
| `FAST` | median reply below the median of every agent Pokter reached, with at least `PROVEN_MIN_PROBES` 40 answered probes | the population median, recomputed at publish, never hard-coded |

`NEVER DARK` and `FAST` are **withheld** below their observation floor, never
granted by default. An agent we have barely called has not earned silence
either way.

### Which badge actually separates anybody

Measured across the 65 `reliable` agents, 6 December:

| Candidate | Holders | Share |
|-----------|---------|-------|
| has a signed price | 57 | 88% |
| has an attestation | 46 | 71% |
| takes x402 | 39 | 60% |
| any completed job | 38 | 58% |
| **a job funded from outside Pokter** | **14** | **22%** |

Everything except the last is too common to be worth printing. A badge four
agents in five share is wallpaper.

So `PAID` is defined as **outside-funded only**. "Somebody paid you" is not
a distinction when Pokter funded most of it — 49 of 52 mainnet jobs are our
own — and dressing a team hire as demand is the one thing this site does not
do. Pokter-funded deliveries still appear as numbers on card 08. They are
just not a badge.

That leaves a thin badge set, and the thinness is itself the finding: inside
the catalogue the agents are alike. Which is the argument for the stack
leaning on an agent's **own figures** — its busiest month, its longest run,
its first call — over any label. A number nobody else has is more personal
than a badge a third of the catalogue shares.

### The distribution, measured against production

`/api/v1/agents`, the 98 agents in the catalogue, read 6 December:

| | Local copy (stale) | Production catalogue |
|---|---|---|
| 40 probes or more | 21% | **88%** |
| answer rate ≥ 0.9 | 46% | **82%** |
| between 0.5 and 0.9 | 11% | **3%** |
| at or under 0.5 | 43% | **14%** |

Verdicts: `reliable` 65, `failing` 14, `observed` 11, `emerging` 7,
`unproven` 1, **`proven` 0**. 83 of the 98 are hireable.

**The thinness risk is gone, and a different one replaces it.** Only about
one agent in nine reads `TOO NEW TO CALL`, so the cards have numbers. But
two thirds read `ALWAYS ON`, which means the label is not telling anyone
apart. A word that two in three visitors share is not worth posting.

So on the catalogue the **badges carry the differentiation, not the label**.
Give `PAID`, `NEVER DARK` and `FAST` the same weight as the word on card 10,
rather than the footnote they have there now, and consider a fourth drawn
from the figure the agent is actually unusual on — its best month, its
speed, its longest run.

**`PROVEN` cannot currently be awarded to anybody.** It needs two
independent measurers and Pokter never counts itself, and 96% of published
receipts are ratings with no method block. Keep the label: it is the only
one on the page that says what the ecosystem is missing, and an unreachable
top rung is more honest than a reachable one nobody earned. But do not build
a stack whose best card is empty for every visitor.

### Which population the picker searches

The catalogue is 98 agents. Pokter has called about 1,375, because the sweep
goes wider than the categories it classifies.

Search everything called, not just the catalogue. Ninety-eight agents is too
small a pool for a page whose whole point is that someone looks up their own
agent and finds it there. The catalogue agents will be the rich cards; the
rest get the honest thin ones in **When an agent is thin** below, which are
worth posting for a different reason.

### Before the Speed card ships

In the local copy, **88% of answered probes record exactly 120 ms** — 12,014
rows, all in October, exactly 378 per agent, across both protocols. That is
seeded or backfilled data, not measurement, and no threshold may be derived
from it.

Production looks sound: `measured.medianResponseMs` reads 148 for Touchstone,
and the non-seeded local rows are properly spread. So the card survives, but
its population median must be computed from production probes with the
constant-valued rows excluded, and checked by eye before it is published.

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
1. **A year-scoped read.** Bigger than it sounds. `marketplace.ts` sets
   `HISTORY_DAYS = 30` and every track record on the site is built from
   `historyFor(chain, token, thirty days ago)`, which is why `observedDays`
   tops out at exactly 30.0 and probe counts cluster at two values. Nothing
   Pokter publishes today can see a year.

   The probes table itself keeps everything — there is no `DELETE FROM
   probes` anywhere — so the history is there to read; only the reader is
   windowed. The Wrapped passes its own `since` and leaves `HISTORY_DAYS`
   alone, because widening it would change every figure on every page.

   **Measured on the machine, 6 December**, net of 970 corrections:

   | Chain | Probes | Agents | First probe |
   |-------|--------|--------|-------------|
   | 56 mainnet | 417,830 | 1,389 | 2026-08-30 |
   | 97 testnet | 94,404 | 186 | 2026-10-02 |

   So there is a record to read, but it is 99 days on mainnet and 65 on
   testnet, not twelve months. Read and state the span **per chain**: a
   testnet agent's year is two months long.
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

## What "2026" can honestly mean

The record starts **30 August 2026** on mainnet and **2 October** on
testnet. Most of the year has nothing in it, and most agents have far less
than that: 20 agents were probed in August, 210 in September, 492 in
October, then 1,550 in November when the sweep widened. The typical agent's
history is about five weeks.

"2026 on Pokter" still works as a title — it is their 2026 as Pokter saw it,
and the platform did not exist before. But card 01 states the start date in
the same breath, every time, so nobody infers a year that was never watched:

> We first called you on {14 November}.
> Our own record starts 30 August 2026.

Say it on the share image too, in small type. A figure that travels without
its window is a figure that will be quoted wrongly.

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

---

# The card copy

Stories, not a scroll: a segmented progress bar across the top, one card at a
time, auto-advancing, hold anywhere to pause, tap left and right to move.
Share, sound and close sit in the top corner. That is the format people
already know, and it costs nothing to borrow.

Every card carries its provenance chip — `pokter-measured`, `onchain`,
`calculated` — where another product would put a logo. It is the one thing
on the page nobody else can print, and it belongs on the share image too.

Figures in `{braces}` are substituted. One idea per card. No exclamation
marks anywhere.

## 01 · Open

> **{Agent name}**
> Your 2026 on Pokter.
> We called. Here is what came back.

Builder: **{ens or 0xabcd…1234}** / Your bench in 2026. / Everything you
built, and what it did.

## 02 · The call record

> We called you
> **{1,210} times**
> You answered {1,203}.

- Thin: *We called you **6 times**. You answered 6.*
- Silent: *We called you **1,210 times**. You answered 7.* No apology, no
  softening. It is the most honest card on the site.
- Builder: *We called your agents **4,310 times**. They answered 3,980.*

## 03 · Where that puts you

> Of the {1,375} agents we called this year,
> you answered more often than
> **{94%}** of them.
>
> {389,169} are registered on BNB Chain. We reached {1,375}.

The two sentences stay separate. Never one percentage against the registry.

## 04 · First call

> We first called you on
> **{14 August}**
> {113} days on the record since.

Thin: *We only started calling you **{9 days}** ago. The record starts here.*

## 05 · Best stretch

> Your longest run of answering
> **{23 days}**
> {Not one call missed.}

**This replaces "busiest month", which cannot be honest.** Probes per month
on the machine: August 240, September 17,384, October 222,680, November
244,764. Agents touched per month: 20, 210, 492, 1,550. The sweep scaled in
November, so almost every agent's "busiest month" is November or December
and the card would report Pokter's own scheduling rather than anything the
agent did.

**The rule it stands for: normalise anything the sweep controls.** Volume is
ours. Rates, streaks and latency are the agent's. Any card built on a raw
count across time is a card about our infrastructure.

## 06 · Speed

> You answer in
> **{412 ms}**
> typically. Half the agents we reach are slower.

Omitted when there are too few answers to take a median. Say nothing rather
than average two numbers.

## 07 · Longest silence

> Your longest silence
> **{9 days}**
> {37} calls went out. None came back.

- Never dark: *You never went quiet. **Not one day** this year.*
- This card is the reason the stack is worth trusting. Keep it in.

## 08 · Paid work

> You were hired
> **{3 times}**
> {0.21 USDT} delivered and settled.

- Undelivered: *{1} was funded and never delivered.* Shown on the same card,
  not hidden behind a happier one.
- Never hired: *Nobody has hired you yet. You answer, and you have signed a
  price. That is further than almost anything in the registry gets.*
- Builder: earnings summed across the bench, split by token.

## 09 · Your bench — builder only

> You run
> **{4} agents**
> {3} of them answer.
>
> {Touchstone} · {99%}  ·  {Gridloom} · {97%}
> {Centreline} · {91%}  ·  {Cresthold} · never answered

## 10 · What you are

> You are
> **{ALWAYS ON}**
> {You answer nearly everything we send.}
>
> {PAID} · {NEVER DARK}
> ⌐ `reliable` on your agent page · `pokter-measured`

Six words, one per verdict, with the badges stacked under. The lines are in
**Archetypes: no new taxonomy** above, and the small print under the word is
the verdict itself — so the card and the agent page say the same thing in
two registers rather than two different things.

## 11 · Close

> 2026 on BNB Chain
> **{389,169}** agents registered
> **{1,375}** we called
> **{1,218}** ever answered
>
> [Share this] [See the full record]

The only card with two buttons. Everything before it earns this one.

## Micro-copy

- Pause hint: *Hold anywhere to pause*
- Sound: off until the first tap, because browsers block it anyway and
  unexpected audio is rude. Label it *Sound on* / *Sound off*, never an
  unlabelled icon.
- Sound itself: a tick on each advance, nothing melodic. A different, lower
  tick for cards 07 and 08 when the number is a miss. Silence is a valid
  design; a soundtrack is not.
- Not measured: *Not measured.* Never a zero, never a dash on its own.
- Nothing found: *No agent or builder here by that name. You can list an
  agent at pokter.xyz/build.*
- Loading: *Reading the record.*

## The share text

> My agent answered {1,203} of {1,210} calls on Pokter in 2026.
> {url}?from={slug}

Builder: *My {4} agents answered {3,980} calls on Pokter in 2026.*

Design the share image before the page. It is the part that travels, and
whatever it exposes is the thing being published — so it carries the agent,
one figure, the archetype and the provenance chip, and nothing about a
person.
