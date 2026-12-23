# What changed since I last looked?

Implementation spec for [Brief vision, gap 3](brief-vision.md). On Today, a
phone reader should be able to say how long the oldest decision has waited,
which work newly appears at risk and how reliable that comparison is.

## What appears below the top decision

Keep the two existing seven-day charts in one column. Put the comparison
period and actual observation time above them. Lead each chart with a short
sentence that works without reading the bars. For the example below the
screen reads

> **Last 24 hours** · Checked Jan 7 at 12:00 UTC\
> **Oldest unanswered decision** · 36 h, up 24 h\
> Still waiting on demo-a\
> **At-risk work** · 2, unchanged\
> 1 newly at risk · 1 no longer listed at risk\
> New · demo-d · past due\
> **See changes**

“Unchanged” describes the count only. Always show both movement counts,
even at net zero. Show the first new ID in ascending ID order and the
observed reason (blocked, past due, or both). Use “Same items” only when
both differences are empty. For a complete empty age set say “No unanswered
decisions”. If the oldest IDs changed, say “Oldest changed” and show the
current ID or tie count. Never imply the same person waited longer from
an increase in the maximum alone.

**See changes** opens an accessible sheet with both check times, counts,
and two lists sorted by ID. Show new contributors from the later point
and departed contributors from the earlier one. Include observed revision,
status and due time if present. A departure could mean a scope change.
Do not infer resolution, signing or the moment a transition occurred.
Keep evidence readable when titles are absent. A separate, explicit
record action may open the existing current record view. Label it current.
Closing returns focus to the trigger and preserves scroll position.

Keep the coverage count, key and seven dated tap targets per chart.
Tapping any day shows its UTC check time, units, source, coverage and
contributing IDs with observed revisions, including all oldest ties.
Missing days explain the gap. A known zero has an explicit zero mark.
Partial, stale and missing remain distinct in text and shape.

## Data and comparison rules

Reuse the Needs you cycle in [home.mjs](../../web/today/home.mjs) and
[asksReader](../../web/today/asks/model.mjs). The primary stored query
is `daily_brief_asks_v6`. Require `daily_brief_source_control_v3` first,
`daily_brief_ask_titles_v2` for coverage and `daily_brief_ask_items_v4`
for batched detail and answer checks. Keep their existing empty params,
limits, timeouts and decoder. Add no calls on load, comparison or inspection.
Weekly creation and closure totals cannot establish membership changes.

Use [daily observations](daily-trends.md) and the existing
[trend model](../../web/today/trends/model.mjs). The queries describe
the present. History comes from deployment-supplied `dailyTrends`
(`needs-you/v1`) in the existing reader configuration. A scheduled sample
wins over a page read for its date. A fresh page read can fill today only.
Never retain visits locally, backfill history or interpolate. Without history,
show today's available evidence and explain why comparison is UNKNOWN.

Share the existing comparison gate between numbers and membership.
For each metric independently require fresh, complete endpoints ending
today. Use the exact earlier server-supplied `previousVisitAt` sample
when present. Otherwise label “Last 24 hours” and use the complete sample
nearest to 24 hours earlier, if the gap is from 23 to 25 hours. Show both
check times and the real gap. A supplied but unmatched visit gives
UNKNOWN. Never silently substitute another sample for a visit. Show the
specific gap reason, suppress unsupported movement and keep valid points
inspectable.

* Age is elapsed hours since creation of the earliest open item with
  checked, absent answer. Compare unrounded maxima, render to the existing
  precision. Compare the full tied ID sets to describe continuity.
* Risk is the distinct set of Needs you IDs blocked or strictly past due
  at each observation. Date-only deadlines start at UTC midnight.
  Use later minus earlier for entries and earlier minus later for exits.
  Compare IDs across revisions. Count a blocked overdue item once.
  Only compare the metric's own contributors, never all retained rows.

## Synthetic fixtures

Freeze the clock at 2026-01-07 12:00 UTC. Use the existing decoded-row
builders and `captureDaily` and `dailySeries`. Map demo-a through demo-d to
fixture IDs 1–4 with the required graph prefix and matching item URLs.
Set `facts` to row count. Give each item a valid modification
instant at or before capture and an integer revision. Use complete reads
unless specified. Supply Jan 1–5 noon UTC as complete empty reads.

| ID | Jan 6 noon UTC | Jan 7 noon UTC |
| --- | --- | --- |
| demo-a | Open, created Jan 6 00:00 UTC, answer checked and absent | Same |
| demo-b | Blocked and overdue, revision 1 | Still both, revision 2 |
| demo-c | Blocked | Absent |
| demo-d | In progress, due Jan 7 00:00 UTC | Same, now overdue |

Expect the screen above, seven complete points, new D and departed C.
Also verify the following independent variations.

| Variation | Expected result |
| --- | --- |
| Jan 5 noon is the verified previous visit | Since last visit, 0 to 36 h and 0 to 2, new B and D |
| Visit has no matching point, or no visit and Jan 6 is 61 minutes early or late | UNKNOWN with the relevant reason, no difference lists |
| Remove Jan 6, then repeat with a complete empty Jan 6 | Missing baseline gives UNKNOWN, empty gives two entries |
| Age coverage partial today, risk complete | Age change UNKNOWN, risk movement still visible |
| No scheduled point today and stale page read | Stale evidence labelled, both changes UNKNOWN |
| Add an equally old unanswered item today | Both IDs inspectable, oldest set changed despite the same maximum |
| Duplicate a UTC date or supply a future capture | Reject invalid history as a unit, allow independent fresh page evidence |

## Acceptance and handoff

1. Model tests cover every row above, a deadline exactly at capture,
   genuine unchanged membership and an empty current age set. For each
   valid pair, entries minus exits equals the risk count delta.
2. In the synthetic Today browser suite, cold-load at 390 × 844 and
   412 × 915 with nonlocal traffic blocked. Verify both summaries, all
   fourteen day controls, the two difference lists, keyboard activation,
   focus return and refresh. At enlarged text allow wrapping and vertical
   scrolling without clipped values or horizontal page overflow. Confirm
   accessible names include metric, date, state and value or reason.
3. Compare request logs with the unchanged fixture baseline. Require zero
   extra reads and no writes. Attach screenshots for equal-count turnover
   and a missing baseline, plus model and browser results. Run `just ci`
   on Node 22 or newer. Report any failing performance check separately.
4. Keep capture, reader admission and deployment separate. For a later
   live check record the serving revision and compare both displayed
   endpoints with authorized observations on the phone. Without admitted
   history mark live comparison unverified.

The implementation splits at the model boundary. First expose the
validated endpoint pair and contributor differences with fixture tests.
Then consume that result in [the chart view](../../web/today/trends/view.mjs)
and add the phone checks. Keep all admission defaults unchanged.
