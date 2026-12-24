# Daily observations for Today

The public build has no history configured. The [phone brief](brief-vision.md)
can show seven UTC dates on first load when a trusted deployment supplies
observations in its existing same-origin `today/reader-config.mjs`. This
requires no additional module, startup request, browser storage or write.
The deployment is the trust boundary. Validation checks consistency and
bounds but cannot authenticate a publisher or prove an omitted row existed.

## Capture and publish

1. Arrange a daily UTC capture outside the browser. Reuse a fresh, separately
   admitted Needs you cycle from `web/today/asks/model.mjs` (`asksReader`
   including source control, then `asks(body,definitions,checkedAt)` with
   the matching definitions from Today). Use the completion time of the
   successful read in integer Unix milliseconds for `checkedAt`. Never
   relabel a cached read, round a timestamp to a scheduled slot or backfill
   from current records. If a cycle is unavailable, leave a gap. This change
   provisions no scheduler or read admission.
2. In the deployment process import the pure functions below from the same
   build. Keep only the returned sample in a private store keyed by UTC date.
   Discard raw responses and decoded cards. Reject duplicate captures.
   At each UTC midnight remove entries before the new date minus six days
   and regenerate the series, even when the next capture fails. Regenerate
   again on capture. Never include a future check.

   ```js
   import {captureDaily, dailySeries} from './dist/today/trends/model.mjs'
   const sample = captureDaily(decodedAsks, checkedAt)
   const series = dailySeries([...retainedSamples, sample])
   const declaration = 'export const dailyTrends = ' + JSON.stringify(series) + ';\n'
   ```

3. After build, append the generated declaration once to a clean copy of
   the authorized reader configuration and atomically replace the served
   module. Keep all admission switches unchanged. Restrict access to the
   same audience as the source records, use private no-store responses
   and exclude this file from offline and shared caches. Never commit the
   generated module or snapshots. On validation failure omit the series.
   For rollback restore the clean configuration, purge generated copies
   and reload. Delete retained history when retiring capture.

## Evidence and comparison

Version 1 uses scope `needs-you/v1` and at most seven samples. Each
`at` is both the observation and check instant. `agePartial` and
`riskPartial` preserve independent coverage over the original read.
At most 425 distinct contributors carry ID, revision, modification time,
creation time, status, due date and oldest tie membership. No titles,
answers, options or supplied totals are consumed. The shared model
recomputes elapsed hours and counts blocked or overdue work once.
An invalid series, including a repeated UTC date or an expired entry,
is discarded as a unit. Missing days remain UNKNOWN. Complete empty
results are zero. Partial counts and stale page reads cannot establish change.

The panel sits directly below the featured questions. Each graph leads with
today's value, its change and its coverage. Each day has exactly one state:
complete (solid bar), zero (flat mark and `0`), partial (outlined bar and the
word), stale (striped bar and the word) or no sample (hatched column and `?`,
no bar). A partial or stale headline carries the same word. When change is
UNKNOWN, the line names the first gap, such as `no sample 2026-01-06`,
`2026-01-07 stale` or `samples 25 h 1 min apart, over 25 h`. The key,
definitions, full coverage counts and exact check times are in one disclosure.

## Risk owners

One line below the risk graph names who holds the at-risk work, with a count
each. Selecting it lists the items. It uses only the current Needs you read:
daily samples carry no owner, and none is added to them. The line always shows
its own check time, because that read can be newer than today's sample. Items
with no recorded assignee are `unassigned` and come first. An assignee that
cannot be read is `owner UNKNOWN`. A partial or stale read says so, a complete
read with nothing at risk says `none, nothing at risk`, and without a verified
read the owners are UNKNOWN. An earlier owner is never carried forward.

A scheduled point takes precedence over page reads on its date, keeping
the daily comparison and its inspectable evidence aligned. A page read
can fill today only. Reload discards those page reads. The update label
shows the last actual observation, which may predate the current cards.

Only an individually scoped server response with a verified previous
load time may also export `previousVisitAt` in Unix milliseconds. Omit it
in shared static deployments. A supplied visit needs a matching earlier
sample or change is UNKNOWN. Without a visit, Last 24 hours compares today's
complete, fresh point with the complete point nearest to 24 hours earlier.
The real gap must be from 23 to 25 hours, both ends included. Elapsed time
decides, not the date, so checks either side of UTC midnight can use a point
two dates back. Each graph chooses its own baseline and shows both check
times and the real gap. If no complete point is in range, or today's is
partial, stale or missing, change is UNKNOWN with the reason. Values are
never interpolated or scaled to 24 hours.
