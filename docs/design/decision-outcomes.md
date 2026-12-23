# Last decision on Today

Open **Last decision** under Needs you. Open the resulting work to inspect
its status, then follow its owner when the record has a unique outgoing
agent relationship. **Back to receipt** restores focus to the work button.
These actions use the existing record reader on the same origin. Opening
the receipt itself sends no requests.

Coverage is partial. The page compares recording times among available
plain writer comments, confirmed choice replies and admitted Deck answers.
A tie between different decisions is UNKNOWN. Reload reconstructs evidence
from current reads. A closed Ask may drop out of coverage. The browser
does not save a receipt for later visits. The revision beside a writer
comment is the observed Ask revision. A direct reply or a signed answer
identifies the revision used for the decision.

## Execution authority

Execution defaults to UNKNOWN. A signature, delivery acknowledgement,
settlement or closed record cannot prove execution. A writer comment lacks
the receipt reference needed to match an execution result.

Only a deployment with separately admitted writer evidence can enable
`outcomesEnabled` and supply `verifiedExecution(receipt)`. This synchronous
lookup must return the unique latest verified fact from an already bounded,
same-origin projection. It must never fetch, sign, write, or use browser
storage or unverified page data. Return no value for uncertain provenance
or ambiguous results. The public build has no provider.

The fact must bind `receipt`, `item`, `itemRevision` and `target` to the
decision. Supply the work `revision`, `source`, UTC observation time `at`,
UTC freshness deadline `validUntil`, `complete: true`, `stale: false` and
one explicit `state` of `pending`, `succeeded` or `failed`. The view drops
the result at expiry. Work and owner identifiers are query subjects only.

## Building the provider

A deployment builds `verifiedExecution` with `makeVerifiedExecution` from
`web/today/outcome/execution-projection.mjs`. It passes the page origin, the
one named graph that holds execution results, the admitted executor
principals and one projection it already read on the same origin. The
projection carries one snapshot identifier, its UTC read time `checkedAt`,
`complete: true`, `stale: false` and at most 256 rows. The factory copies
the projection once and never reads, writes or stores anything.

Each row names `receipt`, `item`, `itemRevision`, `target`, the work
`revision`, `state`, `at`, `validUntil`, `transaction`, an authenticated
`principal` from the admitted list and a short `source`. Any row that fails
these checks refuses the whole snapshot. For each receipt the latest result
wins only when all rows agree on item, item revision and target, the work
revision never moves backwards and no other result shares its time. The
lookup returns nothing after `validUntil` or once the snapshot is older than
`maxAgeMs`, five minutes by default. Rows have no field for closure,
signatures or settlement, so none of them can stand in for execution.

The public reader config keeps `outcomesEnabled` false. Enabling it needs the
executor that records results, its authentication and the principal list to
be admitted, and the projection read to be registered and authorized.

## Offline plain-choice experiment

Run `node --test tests/plain-execution.test.mjs` to exercise the separate
projection in `tests/fixtures/plain-execution.mjs`. It stays outside the
browser build. The test uses synthetic Deck receipt evidence and simulates
an authenticated operator and a complete writer transaction. It performs
no signature verification or live lookup.

The signed seed is the target. Its item revision comes from the choice
precondition. The request revision identifies a different object. The
receipt nonce selects one DecisionExecution subject, with the exact
predicate `https://schema.org/keywords`. The fixture checks the execution
time against the receipt and snapshot, then expires the read at its
deadline or five minutes, whichever comes first.

| Explicit outcome | Required result revision |
| --- | --- |
| succeeded | Signed item revision plus one |
| failed | Unchanged, with a definite refusal |
| refused-stale-revision | Any higher revision |

The transaction fixture models definite refusal separately from the
record fields. A timeout cannot establish failure. Repeating the lookup
returns the same result while fresh. Multiple records, missing evidence,
settlements and inconsistent bindings return UNKNOWN. The deployed
reader and its linked-work behavior remain unchanged.
