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
