# A brief that helps me decide

**Adopted on 2026-12-14.** The first build is the decision card. The
following are working assumptions we can revise as we observe people using
the brief. Test at 390 × 844 CSS pixels first, then on desktop. Keep the
first screen in the order below.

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

**Spot a change.** Compare with the previous server-recorded load of the
brief. If that time is unavailable, label the comparison “Last 24 hours”.
If the baseline itself is missing, show UNKNOWN. Below the top decision,
show two seven-day graphs, the age of the oldest open decision in hours
and the count of at-risk work items. Label the last update and coverage.
Leave gaps marked UNKNOWN for missing samples. Tap any point to inspect
the contributing records for that day.

**Find who can help.** Name the work or service at risk and who is handling
it. Follow decision ↔ item ↔ service ↔ host ↔ crew from any node, or go
directly from an item to its owner. Offer the same paths in a graph and a
list. Label each relationship and link to its supporting record.

**Check the outcome.** Show my last choice beside the latest verified state
of the work it unblocked. “Restart pending” tells me more than “Recorded”.

**Follow the evidence.** Give every answer a timestamp and a way to inspect
its source. Return me to the selected card and day after I check a number.

## Product review of main

Source review on 2026-12-14 through [the weekly metrics change](https://github.com/intigraph/rikuy/pull/106).
The earlier phone captures below are a baseline. Deployment and recovery on
a phone remain UNKNOWN.

1. **Finish a decision — partial.** The [card](../../web/today/home-view.mjs)
   orders asks and puts the deadline and linked work inside details. It
   budgets six seconds for request coverage and signing together. The
   [browser test](../../scripts/test-ask-choice-browser.mjs) checks that a
   timeout leaves **Check again** enabled and that a fresh read can restore
   choices. In the original review, the timer could expire without a
   recovery action while plain options loaded.

   **December 16 follow-up.** At 390 × 844, the synthetic phone test now
   checks that a stalled options read offers **Check again** at six seconds.
   A refused read offers the same action immediately. Retrying checks both
   coverage and options, ignores a late answer and writes nothing. An
   incomplete card points to **Open record** and names the fields to check.
   A live receipt and the subsequent work state remain unverified.
2. **Explain every number — partial.** In
   [renderAsks](../../web/today/home-view.mjs), the remaining count jumps
   to the list and individual cards open records. The count itself lacks a
   view of which revisions were counted, when and with what coverage.
3. **Show change over time — missing on Today.** The
   [recent closes reader](../../web/today/changes/model.mjs) uses a fixed
   24-hour window. [Metrics](../../web/today/metrics/view.mjs) charts
   weekly creations and closures with a table. Neither answers how long
   decisions have waited or which items entered risk since the last visit.
4. **Trace responsibility — partial.** The
   [record reader](../../web/today/record-reader.mjs) follows outgoing facts.
   The [record view](../../web/today/record-view.mjs) lists links and draws
   up to twelve neighbours with unlabelled lines. Starting at a host, I
   cannot reliably retrace the incoming service link to a waiting decision.
5. **Show the outcome — partial.** The
   [plain receipt](../../web/today/ask-choice-view.mjs) shows the choice
   and time. The [signed adapter](../../web/today/ask-decision-adapter.mjs)
   requires receipt and readback support. Neither gives me a last-decision
   view that follows the linked work through completion.

## First build — finish one decision

Start the clock when the card appears. Keep the question, reply deadline,
recommendation, cost, waiting owner and consequence of each option visible
before confirmation. Mark missing details UNKNOWN. Keep **Open record**
available throughout. By six seconds every unresolved card must have an
enabled next action, including when options are still loading.

| Verified state | What I can do |
| --- | --- |
| A curated request is ready | Review the request and why it needs a signature, then sign. |
| No curated request, eligible open item, complete metadata and verified choices with no prior decision | Select a plain choice, review its effect and confirm or cancel. |
| Signing unavailable, coverage uncertain, read refused or deadline reached | See the reason and **Check again**. Offer a plain choice only if a fresh check independently satisfies the row above. |
| Incomplete or stale item | Open the record to see what needs correction and refresh before acting. |
| Decision already recorded | Open the receipt and linked work. Suppress duplicate submission. |

Use one deadline for all reads needed to enable a choice. Retry once per
tap with fresh data for the current revision. Ignore late replies from
older attempts. A timeout never grants permission to record a plain choice.

Extend the synthetic [phone flow](../../scripts/test-ask-choice-browser.mjs)
at 390 × 844 with a stalled options read after fast coverage, a slow signer,
a refusal and a late success after retry. Check the enabled action at
6,000 ms and zero writes before confirmation. Double-tap confirm and lose
the response. Verify one write, reconcile before any resubmission, then
reload and check the same receipt, choice type and linked item state.
If readback fails, keep the outcome UNKNOWN and offer a status check.

## Earlier phone observations

The reported phone experience stopped at “Checking signing admission…”
with all four options disabled. The [412 px demo](../demos/today-phone/README.md)
shows layout with synthetic disabled choices. It cannot verify recovery.

The [rank fix](https://github.com/intigraph/rikuy/pull/102) on main now
accepts signed decimal ranks and flags unreadable ranks on cards. The
captures predate that change and do not identify the cause of the failure.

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

Build in this order, shipping the decision card first. Use the same
service route as the phone for every check. Compare the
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
4. **Trace responsibility.** Follow decision ↔ item ↔ service ↔ host ↔ crew
   and item ↔ owner from each node, using both graph and list. Verify each link's
   source. Missing relationships remain UNKNOWN.
5. **Show the outcome.** Reopen a receipt. Distinguish a plain record from
   a signature and pending work from success, failure or UNKNOWN. Open
   the resulting work and its owner.
