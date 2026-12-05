# Spend panel

Spend is a source-only, disabled Today layout slot (`spend`). Its reader accepts
one work item IRI and an explicit UTC window of at most one day. There is no
polling, URL activation switch, raw SPARQL fallback or writer. Activation requires
separate registration, source-coverage proof, ten served-plan cost measurements,
a read-cost receipt, a tested source revision and rollback. Existing layout
records need the new slot before they can reorder the complete Today population;
older records fall back to built-in order.

The reader makes one same-origin `/ask` call, with a 64 KiB response cap and a
five-second deadline. Query name and rendered template must match the admitted
local definition. A 64-row boundary is Unavailable because completeness is
unknown. Empty, failed, timed-out, truncated, partial or malformed responses show
Unavailable with a reason, without a token total. A measured zero requires
explicit token evidence and at least one item-attributed request.

A complete response with unattributed requests is labeled **partial**. This is
attribution coverage, distinct from an incomplete query response (Unavailable).
Coverage shows item-attributed, unattributed and attributed-elsewhere request
counts over exactly the same source/harness/model groups and half-open window.
Tokens sum only item-attributed requests. Unattributed requests remain
unattributed. Unknown harness/model labels must be explicit, never guessed.
USD is optional: all disjoint rows must include `usd` and the same nonempty
versioned `catalogue` identifier. Otherwise the view shows tokens only.

## Query proposal

`queries/rikuy-work-item-spend-v1.json` is a proposal, **not registered or approved**.
The existing item token sum cannot establish request coverage or its source
window by itself. The proposal combines both measures in one bounded stored
query, rather than joining independent snapshots in the browser. Its example
fixed graph and `r:SpendRequest` vocabulary describe a proposed normalized view;
they do not assert a currently published producer schema. No producer or store
changes are included here. A deployment must review the mapping against its
request evidence and revalidate the exact definition and served plan before
registration. Row bounds alone do not bound aggregate scan cost.

Required normalized-view invariants:

- One record per disjoint observed request; no overlapping usage totals or retry
  duplication. At most one source, harness, model, timestamp, token count and
  optional work-item attribution per record.
- Request sources must be independently proven complete for the requested window;
  missing records cannot be discovered from a sum. No synthetic zero rows.
- Missing harness/model metadata uses explicit `UNKNOWN` labels. A token count
  must be a nonnegative integer; invalid or missing token evidence invalidates
  the entire response. `missingTokens` must be zero on every row.
- Counts partition requests into this item, other items and unattributed requests.
  All groups in the fixed source graph participate, including groups with no
  requests attributed to this item. Missing source coverage cannot be treated as
  zero, and partial execution must carry an explicit failure/partial result.
- An optional price projection must cover every token group, retain the same
  grouping/window and cite its immutable catalogue version. The proposal itself
  does not price tokens.

## Synthetic demonstration

Run `npm run demo`, then open `/today/demo-spend/`. Three synthetic example items
show measured, partial attribution coverage and absent/Unavailable states.
The production reader stays disabled. Unit tests cover those cases, malformed
coverage, row caps, optional pricing, admission gates and timeout; the browser
check blocks nonlocal requests and verifies the visible states and escaped text.
