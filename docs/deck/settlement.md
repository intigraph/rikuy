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

The Deck decides the state with `readStatus` in `web/deck/answer-status.mjs`. A
Brief card uses `signedAnswersReader` in `web/today/signed-answers.mjs`. Both
apply this table and use the same words.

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
- a Brief card and an answer read that show different revisions, whichever is
  newer. This also holds for a card on the signing origin;
- two choices for one revision, or two decisions for one request;
- a receipt for a choice or a Later that is missing, unreadable, unverified, or
  for another signer or Ask;
- a changed or closed Ask that has no verified decision.

## Being prepared

An open Ask can also wait for its signing request. This is about the request, not
the answer. The Brief card says "Being prepared", and names the version, when a
complete read finds:

- no request for the Ask;
- a request for an earlier version only; or
- a request that has expired.

The card offers no choice in this state, and shows an earlier answer beside it.
It is drawn again after each new read of the Asks, so the link appears by itself.
If the answer read failed, the card says that too.
A failed or unreadable request read is UNKNOWN, not "being prepared". This does
not publish anything: the [curator](curator.md) does that.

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
there, the deployment gives `makeAskDecisionAdapter` a `readAnswers` function
from `signedAnswersReader`. It reads with one shared stored query,
`ask_signed_answers_v1`, that the other tools which show Asks can use too.

The deployment supplies all of the trust. None of it comes from a returned row:

| Setting | What it holds |
|---|---|
| `endpoint`, `request` | The Quipu origin and a bounded transport such as `readerTransport`. Another transport must also refuse a reply that repeats a key or holds a number with a fraction or exponent. |
| `definition` | The admitted query: its name, 53 IRI parameters and template. The first Ask parameter is always sent. Each of the other 49 carries a `default`: the value that means "no question in this slot". |
| `boundary` | The item, request and answer graphs, and the open status |
| `operators` | Every enrolled signer and actor whose answers count. Keep a retired one, so that its history stays readable. |
| `answersGraph` | The pinned number and creation record of the answer graph |
| `control` | One Ask that already has a signed choice, preferably a closed one: `{ask, option, signed_revision, attestation}` |
| `evidence` | Where the operator recorded two proofs: `{attested_only, reader_scope}` |

The last two are required. If one is missing, empty or malformed, no request is
sent and every Ask is UNKNOWN.

**The reader cannot check the two proofs itself.** It only checks that they are
named. An operator makes both before this is turned on:

- `attested_only`: the answer graph accepts attested writes and nothing else. No
  reply shows this. An ordinary graph would take hand-made attestation facts.
- `reader_scope`: this page may read the item, request and answer graphs. Quipu
  gives no rows, and no error, for a graph that a reader may not see.

The control tests the second proof on every call. Its exact choice must be in the
reply, as the answer or as history, and its Ask must pass every check below.
Otherwise every Ask in that call is UNKNOWN, never "not answered". Other readers of
this query use the same names and fields, so a deployment writes these facts in
one form.

How it reads:

- One call has 50 places, and the control always takes one. So it covers up to 49
  other Asks, or 50 when the control is asked for itself. Cards drawn together
  share calls of up to 49. A longer list is refused, never cut off.
- The answer graph is checked against its pin once per page. Quipu returns no
  rows, and no error, for a graph that it does not know.
- Every Ask must have a row, even without an answer. A missing row is UNKNOWN.
- The query leaves out ordinary comments only. A comment is not an answer, and
  this reader does not show it. If a comment row arrives anyway, its Ask is
  UNKNOWN, even beside a valid answer. The Deck reads comments itself.
- Every other record that points at the Ask gives a row, also without its type or
  another detail. A decision counts only if its type is Decision, its attestation
  is an attested write and its `seed` is this Ask. Anything else is UNKNOWN. So is
  a reply without these three columns.
- The signed conditions must name the decision: its IRI had no type, and this
  request revision had no decision, each exactly once. The receipt must hold the
  type as well.
- The signed conditions of a choice also name its linked work and the revision of
  that work. The manifest must name the same, or none if none was signed. This
  holds for an earlier answer too. The receipt of a current answer must hold the
  same linked work in its facts.
- Signed conditions and replies are strict JSON. A repeated key, at any depth and
  also with equal values, or a number with a fraction or exponent is UNKNOWN.
- The value for an unused slot is the `default` in the supplied definition. This
  repository names none. If one is missing, is not an IRI or could name an item,
  no request is sent and every Ask is UNKNOWN.
- A reply that is cut short, changed or late makes all of its Asks UNKNOWN. A
  decision that fails a check makes only its own Ask UNKNOWN.
- One reply holds at most 500 rows and 256 KB, history included. A larger reply
  makes every Ask in that call UNKNOWN, with no link, and each card names the
  limit.
- A current choice or Later also needs its verified native receipt, so it adds
  one small read. Without that receipt it is UNKNOWN: it is not shown as signed or
  saved, and it does not count as using up its request.
- An earlier answer adds no receipt read. It rests on the pinned answer graph,
  which takes only attested writes, and on the checks above.

A missing, repeated or changed fact reads UNKNOWN, except for the changes in this
table. The rows cannot show them. The manifest is one fact that holds the whole
request, so its fields have their own lines:

| Fact | Change | Current answer | Earlier answer |
|---|---|---|---|
| `seed` | Missing, not an IRI, or another Ask | Not answered | Not shown |
| `option` | Another option of the same request | UNKNOWN, from the receipt | Shown with that option |
| `signer` | Another enrolled signer with the same actor | UNKNOWN, from the receipt | Shown |
| `recorded_at` | Another time before the request expires | UNKNOWN, from the receipt | Shown with that time |
| `decision_type`, `request`, `attestation_type` | A text with the same characters as the IRI | Answered | Shown |
| `attest_graph`, `actor` | An IRI with the same characters as the text | Answered | Shown |
| `manifest`: `title` | Another title | Answered | Shown |
| `manifest`: `options` | Other options that still include the signed one | Answered | Shown |
| `manifest`: `expiresAt` | Another time that is still after the answer was recorded | Answered | Shown |
| `manifest`: `actions` | Other actions that still include the signed one | Answered | Shown |
| `manifest`: `settlement` | Linked work of a Later added, changed or removed | Saved for later | Shown |

Quipu writes all facts of one signed answer together, and the attested-only graph
takes nothing else. That graph is the protection for every line except the
manifest lines. If a `seed` names another Ask, that other Ask is UNKNOWN.

The manifest is in the request graph, which is an ordinary graph. The signature
names the request and its revision, but not the text of the manifest. So the
reader cannot see the changes in the manifest lines. The protection is the
[curator](curator.md)'s rule that a published revision never changes. The reader
still checks the manifest against the answer. If the signed option or action is
no longer in it, or if it had expired when the answer was recorded, the Ask is
UNKNOWN. So is a choice whose linked work was added, changed or removed in the
manifest after signing, because the signed conditions name that work. A Later
signs its linked work too, but the reader does not compare it: no card shows it.

Why history shares the limit: the version that was signed is inside the signed
conditions, not in a column of its own. So the query cannot keep only current
answers without reading and unpacking every decision. A second query for history
would need its own text, cost check and admission. If the limit is reached in
use, the owner of the query can return the signed version as a column and split
the two reads.

How the card shows it:

- Without `readAnswers`, a card offers the link and claims nothing about an answer.
- An earlier answer stays visible beside the link for a new request.
- Any other card is checked when it is drawn. It is not checked again until its
  row changes, the person presses *Check again*, or the page reloads.
- A private card says only that a decision is recorded. It never shows the option.

**Still owed:** the query is not registered, and its text belongs to another
repository. Its read cost, the pins, the operator list, the control and both proofs
need admission first. Until then `readAnswers` stays unset.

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
