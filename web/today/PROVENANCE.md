Today source imported from Aegis `b377ca42896210221c1bf72da4305b5e45dc98c4`, `web/daily-brief/`.

Query definitions are source; live admissions, reader configuration, deferral installation coverage and operator snapshots are deployment-owned. Disabled templates replace those values; no active admission is copied. The default build starts no live readers. Existing Rikuy knowledge/offline/enrollment/deck surfaces remain separate.

Today Ask cards read `asks/items.json` (`daily_brief_ask_items_v4`) once per
reader cycle, including active titled Asks. The query derives membership in the
store and returns bounded OPTIONS/REC excerpts. Its decision lookup selects
comments by writer before joining them to parent items and reading timestamps
and bodies. This keeps the existing writer suffix and latest-decision rules.
Keep the v3 batch and v4 point read registered for rollback. Missing or changed batch rows
keep the card's choices off; unavailable registration never starts point reads.
`OPTIONS:` and a line holding only `OPTIONS` both start the list. Any other line
opening with "options", or both forms together, returns a blank excerpt so the
card says that the options could not be read, with Refresh, instead of a guessed Yes / No.
`../deck/ask-choices.mjs` is the only parser of those excerpts. A clipped, incomplete or
ambiguous list offers no choices, and REC marks a choice only by its explicit key
or label. A choice writer must use the same parser bytes and excerpt expressions
and pass `tests/fixtures/ask-choice-cases.json` before this version is activated.
The overflow sentinel is included in the query LIMIT and refused by the decoder.

`asks/requests.json` (`daily_brief_deck_requests_v1`) supplies current request
heads and manifests for Today signing handoffs. The adapter checks the graph,
request manifest and exact card revision/expiry through the existing Deck
validators. The Deck signing page retains its exact-request reader. Deployment
adapters must forward the Today context argument to `makeAskDecisionAdapter`.
Both query definitions require separate registry and read-cost admission through
the normal infrastructure role before activation. Source delivery does not
register queries, enroll signers or change default reader admission.

The decided-state templates use new registry identities: `daily_brief_ask_item_v5`
and `daily_brief_ask_items_v4`. Deploy both exact shipped definitions through
the registry and read-cost approval path before activating this reader version.
The reader checks the exact expanded template and query name; older identities
must retain their original templates for rollback. Missing registration or an
identity mismatch remains unavailable/UNKNOWN. Source delivery does not update
the registry or activate readers.
