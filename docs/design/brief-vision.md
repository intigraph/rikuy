# A brief that helps me decide

**Draft for review.** Should decisions come first, followed by trends? Which
question or priority below would you change before we build the wider brief?

I open Today on my phone between tasks. In ten seconds I want to know what
needs me, what can wait and whether my last decision helped.

1. What needs a decision now, and what will each option unblock?
2. What has improved or worsened since my last visit?
3. Which work or services are at risk, and who is handling them?
4. What happened after my last decision?
5. How fresh is each answer, and where can I check it?

## The first screen

**Decide.** Put the most urgent question first. Show the deadline, the
recommended choice, its cost and who is waiting. For example, “Reserve this
address? The service can restart once it has a stable address. Waiting delays
the restart.” Let me compare options before I confirm a plain choice or review
and sign a request. Explain why a signature is required. Give me a receipt
I can reopen to check whether the restart actually happened.

**Spot a change.** Below the top decision, graph urgent blockers and the age
of the oldest unanswered decision over seven days. Label counts, hours, last
update and coverage. Leave gaps marked UNKNOWN for missing samples. If the
blocker count doubles, let me tap the point to see which items joined the
queue and whether the same service keeps failing.

**Follow the evidence.** From a blocker, follow the affected service to its
host or the item to its owner. Show a small graph and an equivalent list
with links like “runs on” and “owned by”. Each link opens its supporting
record. Flag incomplete coverage and let me return to the selected day and
card without starting over.

## Where Today falls short

The reported phone experience stopped at “Checking signing admission…”
with all four options disabled. The [412 px demo](../demos/today-phone/README.md)
fits three sets of choices on screen, but its synthetic choices are disabled.
That capture shows how much fits. It cannot show whether a decision works.

The [current card](../../web/today/home-view.mjs) gives coverage and signing
checks a shared six-second deadline and offers **Check again** on timeout.
A plain choice requires verified absence of a curated request and an eligible
item. A failed signing check cannot authorize a downgrade. Recovery still
needs verification on the live phone path.

## Today vs the vision

Today put **Needs you** first, but I still couldn't tell what needed a
decision. Two of four sources were available. **Needs you** reported
“Invalid rank” and **Priority work** reported an interrupted connection.
Neither panel offered a visible retry. I could see deployment and recent
closure summaries farther down the screen.

Board showed one of four sources available. Its 31-day table had headings
but no verified snapshot because the statistics read exceeded five seconds.
I couldn't compare days or follow a change to the work behind it.

| Today · 00:39:19 UTC | Board drill-down · 00:39:32 UTC |
| --- | --- |
| ![Today shows two of four sources available, an invalid rank and an interrupted priority read.](brief-vision/today.png) | ![Board reports a five-second statistics timeout above an empty 31-day table.](brief-vision/board.png) |

Captured on 2026-12-13 in Chrome at 390 × 844 CSS pixels. Both live routes
(`/today/` and `/today/#board`) returned HTTP 200. The served `/source.json`
revision was `2a94478bd73f07c3ad5890add5ebc700cb5ead8a` before and after
each capture.

**Capture limit.** I opened the URLs directly, allowed same-origin GETs
and read-only POSTs to `/ask` and `/projections`, and pressed no buttons.
The only blocked requests were WebSocket connections to `/feed/ws` (four
attempts per view). No POST was blocked. The browser recorded read
timeouts on both pages and two HTTP 429 responses on Board. The gaps
were visible with reads enabled. These captures cannot establish their
cause or verify decision recovery.

For privacy, solid blocks cover service names, deployment counts and
recent work details in Today. Both images have their metadata stripped.
All failure messages remain visible.

## Ranked gaps and phone acceptance checks

Use the same service route as the phone for every check. Compare the
stalled card with recovery and a receipt, then capture the evidence and
relationship journeys for review.

1. **Finish a decision.** Within six seconds, offer signing, an authorized
   plain choice or a reason with usable recovery. Test slow and refused
   reads. After a lost response, check the recorded state before resubmitting.
   Verify one decision, its receipt and the resulting work state.
2. **Explain every number.** Tap each first-screen count and a graph point.
   Inspect contributing records, revision, timestamps and coverage. Return
   to the same selection. Partial evidence stays visibly partial.
3. **Show change over time.** Read both seven-day graphs and inspect a
   point. Distinguish zero, stale data and missing samples.
4. **Trace responsibility.** Follow decision → item → service → host and
   item → owner, then back, using both graph and list. Verify each link's
   source. Missing relationships remain UNKNOWN.
5. **Show the outcome.** Reopen a receipt. Distinguish a plain record from
   a signature and pending work from success, failure or UNKNOWN. Open
   the resulting work and its owner.
