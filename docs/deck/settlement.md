# When an Ask counts as answered

**Status: built, switched off.** Public Today cards stay read-only until a
deployment supplies an admitted signer and readers. The tests use synthetic
receipts. They are not a human ceremony or production acceptance.

**In short.** A signed answer is a fact in Quipu, and it counts from the moment
it is signed. Nothing writes it back, and no second step makes it valid. The
status of the Ask in Seeds is a separate fact.

Background: [Signed decisions](../book/src/signed-decisions.md) and the
[request and answer contract](contract.md).

## The rule

An Ask is answered when the answer graph holds a verified Decision that names:

- this exact Ask;
- the revision the Ask has now;
- an option that the curated request offered.

Verified means that the reader rebuilt the signed proposal from the curated
request and matched it with a native receipt from the enrolled signer. See
[Verifying an answer](contract.md#verifying-an-answer).

Linked work is optional. An Ask without a second target is complete: the Ask is
the task, and the Decision names it. The Brief offers and shows a decision for it
like any other Ask.

## The states

`readStatus` in `web/deck/answer-status.mjs` decides the state. The Deck and the
Brief card both use it.

| State | When | What the person sees |
|---|---|---|
| ANSWERED | A verified choice for the current revision | "Answered: Yes", with the signer and the time |
| LATER | A verified Later for the current revision | "Saved for later". The question stays open. |
| HISTORY | A verified decision for an earlier revision | "Earlier answer: Yes", the version that was signed, and the version the Ask has now |
| WAITING | A complete read with no decision | The choices on the Deck, or the signing link on the Brief |
| UNKNOWN | Anything else | That the answer could not be verified. No choices and no link. |

Closing or editing an Ask gives it a new revision. So a closed Ask shows its
signed answer as history, with the version that was signed.

The request has its own revision number. It never stands in for the Ask's. The
Ask's revision must be the same in the curated manifest and in the condition that
was signed. The signer, the actor and the graphs come from the deployment's
configuration, never from the rows that were read.

These are UNKNOWN, never "not answered":

- an incomplete, cut-short or failed read;
- an item read that is older than the request;
- a Brief card and an answer read that show different revisions;
- two decisions for one request;
- a receipt that is missing, unverified, or for another signer or Ask;
- a changed or closed Ask that has no verified decision.

## What an answer does not say

- It does not close the Ask. A closed Ask is not an answer either.
- It does not show that the work was done. See
  [Decision outcomes](../design/decision-outcomes.md).

The cards say this in plain words. If a deployment wants the Ask's status to
follow the answer, that is an ordinary reaction to the new fact, outside this
repository. Signing never waits for it.

## The pending intent

The browser keeps a signed intent until the receipt and the written facts are
read back and the answer appears in the current view. Then it lets go. It does
not wait for a change to the Ask.

| Situation | What happens |
|---|---|
| The commit's outcome is uncertain | The intent stays, and the choices stay off |
| The person presses *Check status* | A read-only check runs. Nothing is signed or sent again. |
| The evidence is absent | Absence is never treated as permission to sign again |

An expired request takes no new answer. An answer signed in time stays readable
after the request expires.

## Showing answers on the Brief

On the Brief's own origin a card can only link to the Deck. To show answers
there, the deployment gives `makeAskDecisionAdapter` a `readAnswers` function:

```text
readAnswers: async requestIds => Map of request ID to its DeckReader bundle
```

- Without it, a card offers the link and claims nothing about an answer.
- Cards drawn together share one call, with at most 50 request IDs. The
  deployment must answer it with bounded batch reads, not one read per Ask, and
  must admit that cost first.
- A request that is missing from the reply is UNKNOWN.
- A card is checked when it is drawn. It is not checked again until its row
  changes, the person presses *Check again*, or the page reloads.
- A private card says only that a decision is recorded. It never shows the option.

**Still owed:** one shared stored query that answers this for many Asks at once,
for the Brief and for the other tools that show Asks. Its name and columns are
not agreed, so nothing here depends on them. This source registers no query.

## Requests with linked work

A curated request can still include `settlement: {target, targetRevision}`. The
signed proposal then carries the target's IRI and revision, with a sixth
condition: the target is still at that revision. This limits what a *new*
signature can authorize. Once the answer is signed, a later change to the target
does not change the answer.

Requests without it keep the five-condition contract.

## The historical adapter

`web/deck/settlement.mjs` came from an earlier design, in which a choice also
closed the Ask through a native Seeds port. **It stays off.** The Deck, the Brief
and their adapter do not import it or accept its port. Only its own tests and the
[source rehearsal](admission/README.md#rehearsing-settlement-from-source) use it.
