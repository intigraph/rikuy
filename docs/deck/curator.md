# The curator: publishing requests

**Status: built, switched off.** The curator job and its HTTP adapters are
written and tested against a local Quipu server with a throwaway store.
Nothing here selects a server, a credential, a timer or a production store.

**In short.** The curator is a small server-side job that publishes a question
into the request graph so the page can show it as a card. It writes with one
conditional update, records its intent on disk before sending, sends at most
once, and never resends. If a reply is lost, it recovers by reading.

To keep every open Ask signable without anyone preparing requests by hand, see
[Automatic renewal](#automatic-renewal).

Background: [Signed decisions](../book/src/signed-decisions.md) and the
[request and answer contract](contract.md).

## The write

`publicationPlan` builds one SPARQL `/update` operation.

| Publication | Requires |
|---|---|
| First | No current revision exists. The new revision is 1. |
| Later | The exact previous head and manifest. The revision advances by exactly one. |

A caller with a definitive refusal may advance one extra revision. For
example, with revision 4 still current, pass the refused revision 5 as
`refusal: {state: 'REFUSED', requestGraph, previous: v4, next: v5}` alongside
`previous: v4, next: v6`. The planner checks the graph, previous manifest,
request identity and revision numbers. The same conditional update requires
both revision subjects 5 and 6 to be vacant and writes only the new head
and revision 6 manifest. The plan retains the refusal for custody.

The caller must establish the refusal. The planner cannot authenticate it.
An UNKNOWN custody record, timeout or missing manifest alone cannot establish
a refusal.

The same rule covers a refused *first* publication: `previous` is `null` in both
places, the refused request is revision 1 and the next one is revision 2.

With `unanswered: true`, a later publication also requires that the revision it
replaces holds no decision. The condition is part of the same update, so an
answer signed a moment earlier is never superseded.

All forms also require:

- the new revision subject, which never changes afterward, has no facts yet;
- the work item is at the exact expected revision;
- the work item's status is the open status;
- neither of those two slots holds any extra value.

The update writes only to the request graph. Earlier manifests, answers and
item facts are kept.

## The job

`scripts/deck-curator-job.mjs` provides `CuratorJob`. It takes three adapters
that the caller supplies: inspect, send and read back.

Before it proceeds, the job checks the configured store lineage and the
retained graph-creation identity against an inspection of a registered,
committed graph. This is a separate check. It is not an atomic guard against
the graph being replaced, and it does not prove the server restricts the
credential.

## Custody: writing down the intent first

The job keeps a record of each publication on local disk.

**The directory** must already exist, be owned by the job, have mode `0700`,
and have no symbolic link anywhere in its path. It must stay on the job's
durable volume across restarts. A fresh directory defeats the guarantee.

**The file** is created exclusively with mode `0600`. It holds the complete
plan, the store lineage, the graph pin and their digest. The file and the
directory are synced to disk before the one send.

**The slot** is keyed by store, request graph, request ID and revision. A
different payload or graph pin for the same slot is a conflict. Partial,
corrupt, foreign-owned or symlinked records are refused.

### Rules that never bend

- Every retained file stays UNKNOWN, even after a successful confirmation.
- A later run may read the file and reconcile. It never resends.
- A lost response or a read timeout therefore keeps the exact intent.
- `reconcile` can read the retained intent of a request that has expired.
  `publish` refuses to start a publication for an expired request.
- There is no automatic cleanup and no automatic retry.
- One reply does settle a send: an explicit report of zero changes. The update
  ran and its conditions did not hold, so it can never commit later. The job
  then writes a second file, `<slot>.refused.json`, bound to the intent's
  digest. The intent itself stays UNKNOWN and is still never sent again.
- `retained(requestId, revision)` reads one slot. It returns nothing, UNKNOWN,
  or REFUSED when that second file exists. A timeout, a lost reply or a missing
  manifest never becomes REFUSED.

This is custody local to one job. It is not an exactly-once protocol across
hosts. Two different publications racing each other are also controlled by
Quipu's conditional update.

## What counts as confirmed

A response must describe:

- the exact request graph;
- one positive transaction;
- two assertions;
- zero or one retraction.

A report of zero changes can never be mistaken for a changed transaction.

CONFIRMED also needs a complete, exact read-back of the manifest and current
revision from the pinned store.

Read-only recovery may confirm that the state matches without a transaction
ID. It does not credit that state to this job, and it does not create a signed
receipt. Missing, foreign or changed evidence stays UNKNOWN.

Publishing a request never creates an accepted decision or an answered state.

## The HTTP adapters

`scripts/deck-curator-http.mjs` supplies server-side HTTP adapters for the
three operations. Importing the module makes no request and loads no
credential.

You construct it with all of these, and it chooses none of them for you:

- an explicit HTTPS origin;
- the store lineage;
- a positive graph generation;
- the retained graph-creation registration;
- the boundary;
- the exact hash of the request-query definition;
- a bearer you already hold.

Pass its methods to `CuratorJob`. The job stays responsible for authorizing
the one send and for keeping UNKNOWN custody. Calling the transport directly
is not an exactly-once path.

How each operation behaves:

| Operation | Route | Notes |
|---|---|---|
| Inspect | `/watermark` and the exact `/graphs` entry | |
| Read back | A named `/ask` request, with the same two target checks before and after | Raw `/query` is never used |
| Update | `/update` | The only route that receives the bearer |

Limits on every operation:

- one deadline: three seconds by default, six at most;
- a streamed response limit of 262,144 bytes;
- redirects refused;
- no automatic retry.

A partial, ambiguous, changed or oversized reply stays UNKNOWN. Errors leave
out credentials and response bodies.

These separate checks are not an atomic fence against graph replacement. The
server's binding of the writer to a graph generation is still required when
the write happens.

## Automatic renewal

`scripts/deck-curator-renewal.mjs` provides `CuratorRenewal`. One run reads the
open Asks, works out the request each should have now, and publishes only the
ones that are missing, changed or about to expire. It publishes through
`CuratorJob`, so custody, the single send and the conditional update are the
same as above. It selects no server, credential or schedule.

### What each request contains

- **Which Asks:** every active item of type `ask` in the population that the
  Today page reads.
- **Options:** the exact labels the card shows, from the same parser over the
  same excerpts. The Yes / No that a card falls back to when an Ask records no
  options is refused here, because nobody wrote those options.
- **Revision:** the Ask's current revision, read again just before the send.
- **Expiry:** the Ask's reply-by time. Without one, or once it has passed, the
  request gets the configured `lifetime`. An Ask past its reply-by time is still
  open, so it stays signable until it is answered or closed.
- **Settlement:** with `settlement: true`, each linked Ask is bound to the work
  it unblocks at that item's current revision. A binding that already exists is
  kept with either setting, and is never silently dropped.

### When it publishes

| Situation | What happens |
|---|---|
| No request yet | Revision 1 is published |
| The Ask, its options or its settlement target changed | The next revision is published |
| The request ends within `margin` seconds (900 by default, 300 at least) | The next revision is published |
| Nothing changed | Nothing is sent |
| A newer Ask revision changes the title or ordered options after Choose or Later | Publish a fresh request. The old signature stays with the original revision. |
| Choose or Later still describes the same question, even after a comment | Skipped |
| The Ask records a decision | Skipped |
| The Ask is closed or listed in `held` | Skipped |

### What stops it

- **Authority.** `authorize` must return the caller's own verified evidence:
  `{requestGraph, operation: 'update', validUntil}`. It is checked before the
  first read and again before each send. Missing, foreign or lapsed evidence
  publishes nothing and uses up no revision.
- **The population.** A changed query, a truncated reply or one that fills its
  limit stops the whole run, because "every open Ask" cannot be shown.
- **One bad row.** A malformed Ask, option list, request or answer costs only
  its own Ask. The others continue.
- **An uncertain send.** The run stops publishing after the first one, so an
  outage cannot use up a revision of every Ask. Later runs only read it back.
- **A race.** If an edit lands between the read and the write, the store refuses
  the write and the next run steps over that revision. Two refused revisions in
  a row are not a race: the Ask is BLOCKED until someone looks.

### The report

`run()` returns `{complete, results}`, with one `{item, request, state, reason}`
for each Ask. `complete` is false while any open Ask lacks a usable request.
The report contains no title, option or credential.

| State | Meaning |
|---|---|
| UNCHANGED, PUBLISHED, SKIPPED | Nothing more to do |
| DEFERRED | The next run tries again |
| REFUSED | The Ask must be corrected. `reason` says what: for example NO_OPTIONS, INVALID_OPTIONS, MALFORMED_ASK or NOT_OPEN. |
| UNKNOWN, BLOCKED | Evidence is missing or uncertain. An intent already sent needs a person if later runs cannot read it back. |

`plan()` makes the same reads and returns `{previous, next}` for each due Ask
without authority or a send. Use it for a dry run, or to feed a publisher that
already exists.

### Setting it up

`curatorAdapters` supplies the three extra readers when it is also given
`renewalHashes`: the SHA-256 of each definition from `renewalDefinitions`. They
are the three queries behind the Today Asks panel, and the Deck item and answers
queries. None of these reads carries the bearer.

A deployment still supplies the schedule, the single-publisher fence, `held` for
any Ask that its `controlledAsks` setting holds, and `authorize`. Three limits to
know first:

- The update for a later revision names the answer graph in a read-only
  condition. Confirm that the served writer policy and graph routing admit it.
- Publishing a request grants nobody the right to sign it. If the signing
  gateway needs a grant for each request revision, renewal must be matched there.
- Options are read from a 280-character excerpt. A longer list that is cut off
  is refused, as on the card.

## Still owed for production

- The real server, store and graph pins.
- Registered reader definitions and their cost receipts.
- The sanctioned authenticated write path.
- A dedicated, named credential that the server's admitted policy restricts to
  the request graph.
- Admission of production profile union, and of the assumptions about
  external writers and graph replacement.

Three cautions:

- The generated query targets only one graph, but that is not a security
  boundary for a broad bearer.
- Declared actor and source fields are attribution. They are not verified
  authentication.
- This source grants no credential, graph creation, protection, registration,
  served enablement or enrollment authority.

## Repeatable qualification

### What `just ci` covers

- query construction;
- strict validation of transactions and read-back;
- durable-before-send ordering;
- refusal of a changed payload;
- reconciliation after a restart or a lost response;
- concurrent job instances;
- unsafe custody;
- renewal on a first run, an edit and an expiry, and no send when unchanged;
- skipped answers, refused options, isolated bad rows and lapsed authority.

Negative controls reject missing, replaced and overlay graphs, and a wrong
store lineage. The HTTP adapter controls also cover credential confinement, a
changed query identity, overflow, deadlines and lost-reply reconciliation
through the actual custody job. Those HTTP replies are synthetic. They prove
nothing about a production profile or access.

### The native qualifier

The explicit qualifier starts one loopback native server with a new disposable
store, a private HOME and configuration, and a synthetic test bearer. It opens
no installed store and inherits no production credential or provider setting.

It then:

1. runs the actual generated update over HTTP;
2. checks the native reports and retained manifests;
3. races two distinct publications;
4. loses a reply after a real native commit, then recovers read-only with a
   new job instance;
5. renews synthetic Asks through the shipped population queries: first run,
   unchanged, edit, expiry, a raced edit and a decision that lands before the
   write.

Its positive item facts control the graph-mutation checks. It reaps its child
process and removes the fixture in `finally`, with a 90-second bound on the
server.

```sh
QUIPU_SERVER=/absolute/path/to/pinned/quipu-server \
QUIPU_SERVER_SHA256=<exact-sha256> node scripts/qualify-deck-curator.mjs
```

[curator-native-results.json](curator-native-results.json) records the clean
release/full candidate (a release build with the `full` feature) and the
synthetic controls. That candidate is a source
qualification artifact. It is not a claim about an installed or officially
released server. [renewal-native-results.json](renewal-native-results.json)
records a later candidate and the renewal cases. The fixture's broad synthetic bearer does not demonstrate
least-privilege credential enforcement, real enrollment or production cost.
