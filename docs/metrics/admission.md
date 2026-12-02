# Metrics source delivery and admission

The Metrics tab ships with `web/today/metrics/config.mjs` disabled and no live
source definitions. It makes no Metrics requests in the public artifact. Source
delivery does not register queries, approve read cost, enroll signing, or activate
a deployment. No production queries were run to test this UI.

## Pending admission packet

All registration and timing evidence below is **UNKNOWN**. This is a packet
checklist, not an activation receipt. Keep the item open for admission and the
served truth check. Record private evidence in the governed work item, never in
this public repository.

| Output | Stored queries | Client row ceiling (overflow is UNKNOWN) | Registration tag / SHA | Ten runs, p50 / max | Rollback |
| --- | --- | --- | --- | --- | --- |
| Deployment frequency; change failure rate | camayoc_dora_deployments | 3 outcome groups | UNKNOWN | UNKNOWN | Disable Metrics reader |
| Lead time | camayoc_dora_change_steps; camayoc_dora_change_deployed | At most 100 changes each, exact matching populations | UNKNOWN | UNKNOWN | Disable Metrics reader |
| Time to restore | camayoc_dora_time_to_restore | At most 100 streaks | UNKNOWN | UNKNOWN | Disable Metrics reader |
| Weekly created vs closed | seeds_board_metrics_v1 | At most 31 daily cohorts; live field bindings UNKNOWN | UNKNOWN | UNKNOWN | Disable Metrics reader |
| Asks | daily_brief_asks_v6 | At most 400 gate rows, deduplicated by item | UNKNOWN | UNKNOWN | Disable Metrics reader |
| Layout | rikuy_metrics_layout_v1 (proposed, registration UNKNOWN) | At most 31 typed slots + overflow sentinel | UNKNOWN | UNKNOWN | Built-in order |

The deployment owns exact stored templates, parameter definitions, parameters,
source coverage, and receipts in `sources`. Query names are fixed by the client;
there is no arbitrary SPARQL transport. The client requires exact returned query
name and rendered SPARQL, matching row count, and a response below the supplied
rowCap. rowCap includes an overflow sentinel and must be 2–1001. A deployment must
set each cap to the approved ceiling above plus one. The transport is same-origin,
read-only `/ask`, at most seven requests once per page load, 128 KiB per response,
with a five-second abort deadline. There is no polling or alternative query path.

Before activation, supply the registration tag and full deployment-repository commit SHA,
ten timed runs with identical parameters (all samples, p50 and max), rows and
source bounds, graph registration/coverage evidence, and rollback for **each**
source. An aggregate's small output is not proof of cheap input. Existing DORA
queries may need separate bounded admission; do not enable them merely because
they appear in a catalog. Validate monthly/staging graph scope and source window
coverage with the admission owner. Board aggregate rows need a reviewed daily
cohort binding; until then weekly output stays UNKNOWN. Do not invent a mapping
from unmeasured live schema.

## Definitions and truth check

Frequency is succeeded deployments divided by window days. Change failure rate
is (failed + rolledback) / all deployments. A zero denominator is UNKNOWN. Lead
time is median hours from change opening to its first commit-linked successful
deployment, joined on change with matching merge time; missing opening, merge or
delivery evidence is UNKNOWN. Time to restore is median minutes from first failure
to restore; an open streak makes the value UNKNOWN. These are service/repository
window metrics, not fleet totals. No merge is inferred from a deployment time.

Weekly counts sum explicit daily cohorts into Monday UTC weeks. Partial weeks
show their observed day count; missing days are not filled with zero. The chart
uses the full observed range, including counts above the dashed 200 cap. The table
is the accessible exact-value equivalent. Asks counts distinct item identifiers,
not gate rows; no operator fields are rendered by this screen.

For the served truth check, record one minute boundary, source revision, exact
query parameters and scope, each hand-run response, each rendered value, and the
comparison (including UNKNOWN reasons). Success is six of six comparisons. The
synthetic tests prove the calculation and display contracts only; production is
currently **0 of 6 verified**, not accepted or activated.

## Layout as data

`shapes/layout.shapes.ttl` declares layouts and positioned slots as data in the
existing Rikuy namespace. The fixed-screen definitions in `queries/` propose
`rikuy_metrics_layout_v1` and `rikuy_today_layout_v1`. Registration and input
read-cost approval remain separate and UNKNOWN. No production reads were run.
Each query returns at most 32 rows; row 32 is an overflow sentinel, so at most
31 complete slots are accepted. Multiple active layouts fail closed.

Metrics panels and Today tabs use the same typed-row validator. All built-in
IDs must appear exactly once, with unique nonnegative integer positions, version
1, matching screen and layout identity, and a current UTC validity interval.
Optional width hints are `full`, `half`, or `third`; they do not alter rendering.
Unknown IDs never create DOM content. Absent, malformed, truncated, inactive or
failed reads restore the entire built-in order and show the reason.

Today layout admission uses `layoutEnabled` (false) and `layoutSource` (null) in
reader-config.mjs, independently of other readers. It has the same receipt,
coverage, identity, same-origin, 128 KiB and five-second bounds as Metrics.
The demo supplies synthetic typed rows for both screens without production reads.
