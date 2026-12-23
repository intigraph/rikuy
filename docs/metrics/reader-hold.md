# Checking a 24-hour reader hold

A deployment can probe Today every 15 minutes and export the result as
`brief_reader_*` gauges. `scripts/check-reader-hold.mjs` decides, offline, whether
an exported history is a full day with every reader live. It makes no request and
activates nothing.

Export one probe's range response covering more than 24 hours, for the selector
`{__name__=~"brief_reader_.*"}`, at the scrape interval. Then run:

```sh
node scripts/check-reader-hold.mjs range.json
node scripts/check-reader-hold.mjs range.json --at 2026-01-06T00:14:00Z  # an archived export
```

| Verdict | Exit | Meaning |
|---|---|---|
| `PASS` | 0 | At least 96 consecutive observations, over at least 24 elapsed hours, each 4/4 live with 0 Unavailable |
| `FAIL` | 1 | The day is incomplete because an observation was below 4/4 or showed an Unavailable panel |
| `UNKNOWN` | 2 | Too little history, a failed probe, a gap over 20 minutes, a last observation 20 minutes old or more, or an unreadable export |

Every break restarts the day, so only the latest clean run counts. The output
names that run and the last break.

Repeated scrapes of one attempt count once. If a probe publishes `success=0`
while it is still running, those scrapes are reported as in flight: they are not
an outage, but they keep the verdict `UNKNOWN` until the probe publishes
completed results only.

The check trusts the probe's counts. Panels the probe does not open are not
covered. Keep real exports out of this repository.
