# Today reader admission packet

Before a deployment turns the Today readers on, it needs proof that each stored
query is registered, fast enough and reversible. This check builds that packet
from recorded timings:

```sh
node scripts/admission/reader-packet.mjs samples.json
```

It opens local files only. It sends no request, registers nothing and does not
change a reader flag.

## Current evidence

**No measured packet is recorded in this repository: every reader is UNKNOWN
here.** Registration, rollback and real timings are private deployment evidence.
Keep them in the deployment's own work record, not in this public repository.

The file `tests/fixtures/reader-samples-synthetic.json` holds invented numbers
that exercise the check. They say nothing about a real query.

## Required readers

These are the 14 stored queries the Today page can send. A test compares this
list in the script with `web/today/home.mjs`, so a renamed query fails the tests
until the list is updated.

| Panel | Stored queries |
| --- | --- |
| Needs you | `daily_brief_asks_v6`, `daily_brief_ask_titles_v2`, `daily_brief_ask_item_v5`, `daily_brief_ask_items_v4`, `daily_brief_deck_requests_v1`, `daily_brief_source_control_v3` |
| Next | `daily_brief_priorities_v4` |
| Later | `daily_brief_later_v1` |
| Pace and deploy log | `daily_brief_deploys_v1` |
| Recently closed work | `daily_brief_changes_v1` |
| Recently deferred | `daily_brief_recently_deferred_v1`, `daily_brief_source_control_v3` |
| Work held by stopped agents | `daily_brief_held_head_v1`, `daily_brief_held_titles_v1`, `daily_brief_ask_item_v5`, `daily_brief_source_control_v3` |
| Watches | `daily_brief_watch_semweb_v2` |

Held titles come from `daily_brief_held_titles_v1` when `heldTitleBatch` is on,
and from `daily_brief_ask_item_v5` otherwise. Both are required.

The packet does not cover:

- projection reads, which the Board and held work use. They are not stored queries.
- the Metrics tab, which has [its own checklist](admission.md).
- the layout and job-cost readers, which have their own switches.

## Record the samples

`node scripts/admission/reader-packet.mjs --template` prints an input file with
every current name and no evidence. For each reader, fill in:

| Field | Value |
| --- | --- |
| `servedRevision` | Full commit SHA of the Rikuy build that was measured |
| `measuredAt` | UTC time, such as `2026-01-31T09:00:00Z` |
| `registration` | `tag` and the full commit `sha` that registered the query |
| `rollback` | How to undo the registration, and which earlier query stays registered. Name the rollback tag (`...-rollback`), or say in a sentence what to revert, remove or restore. A placeholder such as `x` or `TBD` counts as missing |
| `samples` | Exactly ten runs, in order, including any that failed |

Each sample has the HTTP `status`, the elapsed `seconds` for the whole response,
and the response's own `truncated` value. Leave `templateSha256` as printed; it
ties the timings to the query text in this checkout. Measure with the exact
parameters the page sends. Never retry a failed run or replace it.

### Measure the Watches query

`daily_brief_watch_semweb_v2` asks for the same rows as
`daily_brief_watch_semweb_v1`, but closes the 30-day window before any join and
keeps its two time values in single quotes, the only form Quipu escapes. It
was compared with v1 on synthetic data only, so measure it before a deployment
serves this version:

1. Register v2 beside v1. The registry file must be the bytes of
   `tests/fixtures/watch-semweb-v2-registration.json`. Its SHA-256 is recorded in
   `web/today/watches/model.mjs`; the deployment's own Watches admission file must
   give it as `registrationSHA`. The file shipped here is off and gives none.
2. Run `node scripts/admission/measure-watch.mjs ORIGIN NEW_OUTPUT.json`. It sends
   20 reads in ten sequential pairs. Each pair reads v1 then v2 for the same
   30-day window. Save stdout for both timings and the comparison for each pair.
   The JSON file contains only v2 samples.
3. Use the file only if all ten pairs report `same` (exit 0). A response over
   262144 bytes makes the pair `UNKNOWN`. Stop on `UNKNOWN` or `DIFFERENT`.
   Fill in `servedRevision`, `registration` and `rollback`, then build the packet.
   This file holds one reader, so the packet as a whole stays UNKNOWN; Watches
   needs only its own row to be PASS.

To go back, serve the earlier Rikuy build with its own admission file; it asks for
v1. Then remove the v2 registration.

## Results

| State | Exit code | Meaning |
| --- | --- | --- |
| PASS | 0 | Every reader has ten complete HTTP 200 runs, p50 and max are each under 1 second, and registration and rollback are recorded |
| FAIL | 1 | A run failed or was truncated, a duration is invalid, p50 or max is 1 second or more, there are more than ten runs, or the query text differs |
| UNKNOWN | 2 | Evidence is missing, the input is synthetic, or the file cannot be read |

p50 is the mean of the fifth and sixth fastest runs. Neither p50 nor max is
reported unless all ten runs succeeded.

## Use the packet as the read-cost receipt

The Watches panel and the Knowledge page take the printed packet itself, as JSON,
for `readCostReceipt`. Text such as an approval note is refused. Before the first
request, the reader checks that the packet is `measured` and has exactly one row
for its query: PASS, ten runs, p50 and max under 1 second. A failed row for
another query does not matter.

- **Watches** reads `daily_brief_watch_semweb_v2`. It also hashes the query it is
  about to send and refuses if that differs from the recorded registration SHA.
- **Knowledge** needs a row for every query in
  `web/knowledge/query-definitions.json`. This script does not list those queries,
  so no packet it prints can turn that page on yet.

Without a passing row, Watches sends no request and says why in plain words:

- A FAIL row in a `measured` packet reads as too slow and being made faster only
  when all ten runs are valid, p50 or max is 1 second or more, and the row gives no
  other cause.
- Any other FAIL row gives its own cause, such as a run that got no proper answer or
  a different query text. If the cause is not known, it reads as "its last check
  failed". The packet's own `reasons` text is never shown.
- Anything else, such as a text receipt or no row, reads as off because its speed has
  not been proven.

Each one shows when the check was last right on that device.

## Limits

The check trusts what the file says. It cannot tell whether a file labelled
`measured` came from a real run, or whether a registration was applied, so a
reviewer must confirm both. PASS does not approve or activate a reader.
