# Reference

## Configuration

Each page has a config file. Every flag ships set to off. A deployment
edits its own copy; nothing in a URL or in browser storage can change these
values.

| File | Flags | What it controls |
|---|---|---|
| `web/today/reader-config.mjs` | `enabled`, `liveFeed`, `askDecisionsEnabled`, `controlledAsks`, `heldTitleBatch`, `heldHost`, `readerOrigin` | Today's live reads, its change feed, its answer buttons and batched held-work titles. `heldTitleBatch` stays off until `daily_brief_held_titles_v1` is registered. `heldHost` is the host name that the lifecycle writer records; while it is empty, held work shows UNKNOWN. `readerOrigin` is the page's own origin. |
| `web/legacy/config.mjs` | `enabled`, `endpoint`, `graph`, `transport`, `registration` | The retained brief: the server, the graph and how it polls |
| `web/knowledge/config.mjs` | `enabled`, `prFlow.enabled`, `watches.enabled`, plus a receipt for each | Knowledge, pull requests and watches |
| `web/deck/config.mjs` | `enabled` | The decision card |
| `web/enroll/config.mjs` | `enabled`, `origin`, `rpId` | Passkey enrollment. `origin` must be one exact HTTPS origin, and `rpId` its hostname. |
| `web/offline/config.mjs` | `enabled`, `installCache` | Offline decisions and the installable app |

Three Today panels have a further gate beside their code:
`web/today/changes/admission.json` and `web/today/watches/admission.json`
(`enabled`, plus registration and read-cost receipts; for watches the read-cost
receipt is a passing [reader packet](https://github.com/intigraph/rikuy/blob/main/docs/metrics/reader-admission.md)), and
`web/today/recently-deferred/coverage.json` (`since` and
`installationReceipt`). Each ships off or empty.

Query definitions sit beside the code that uses them, for example
`web/today/asks/query.json`. Each holds the query's name, its text and its row
cap. Register them in Quipu exactly as written.

The deployment owner supplies everything specific to an installation: the
server address, the graph, the registered queries, the accepted read cost, any
snapshot and the signing enrollment. None of it belongs in this repository.

## Commands

| Command | What it does |
|---|---|
| `just demo` | Builds the site and serves the sample brief on `http://127.0.0.1:4173` |
| `just build` | Writes the static site to `dist/` |
| `just test` | Runs the unit tests |
| `just ci` | Runs tests, the build, the README check and the browser checks |
| `just book` | Builds this book with mdBook |
| `just installer-check` | Checks the installer against private release fixtures |

Scripts that test against a real local Quipu server are run by hand. They are
described in the document for the part they qualify:
[contract](https://github.com/intigraph/rikuy/blob/main/docs/deck/contract.md#qualification-and-remaining-acceptance),
[curator](https://github.com/intigraph/rikuy/blob/main/docs/deck/curator.md#repeatable-qualification),
[reader](https://github.com/intigraph/rikuy/blob/main/docs/deck/reader.md) and
[admission](https://github.com/intigraph/rikuy/blob/main/docs/deck/admission/README.md).

## Installing and removing

Rikuy is distributed as source. There is no prebuilt package with a checksum
yet.

### Install

```sh
curl -fsSL https://raw.githubusercontent.com/intigraph/rikuy/main/install.sh | sh
```

You need Node 22+, npm, Python 3 and Git. Download and read `install.sh`
before you run it.

The installer does four things:

1. Clones the public `main` branch.
2. Runs `npm run build`.
3. Copies only `dist` into `PREFIX/share/rikuy/SOURCE_REVISION`. The default
   `PREFIX` is `~/.local`.
4. Writes `.source.json` there, recording the source revision and the package
   version.

It does not start a web server, and it sets up no credentials, no Quipu
address and no live reader.

| Option | How |
|---|---|
| Choose another prefix | Set `STACK_INSTALL_ROOT` in the shell that runs the installer |
| Pin a version | Not supported by the installer. Build by hand instead. |

Running the installer again for a revision that is already installed checks
every file, its mode and the source record. If anything differs, it stops
instead of overwriting.

`.source.json` says which source was built. It is not a release checksum, and
it does not show that anything is being served.

### Build a chosen revision by hand

Clone the repository, check out the revision you want, and run
`npm run build`. Deploy `dist` the way you deploy any static site.

### Remove

1. Stop pointing your web server at the installed files.
2. Delete that revision's folder, `PREFIX/share/rikuy/SOURCE_REVISION`.

Keep any other revisions you still use. Removing the files does not touch
Quipu data or your web server's configuration.

### Ask signing handoff

A deployment may supply `askDecisionAdapter` together with
`askDecisionsEnabled: true`. `makeAskDecisionAdapter` uses the enrolled identity's
HTTPS origin as the signing destination. On another secure origin it requires an
admitted curator read and boundary, validates the displayed card against that
request, then returns `{handoff: {url}}`. Today renders **Sign on the Deck** as a
link; evaluating or rendering the adapter never navigates or signs. The published
request decides this, not the item type: a task with a current request gets the
link, and an item without one keeps its ordinary card.
The factory's deployment config accepts an optional `availabilityNote` string,
returned as `handoff.availabilityNote` and displayed as plain text beside the
handoff link (for example, "Signing opens when a window is announced"). Omit it
for the existing link-only behavior. The note grants no signing authority.

Opening an enabled Deck without a URL selection shows "No decision selected ·
open a decision from the brief." and does not call the evidence reader.
Each status exposes `data-reason` for probes. Selection refusals state an action:

| Code | Evidence and next step |
| --- | --- |
| `none` | No query string. Open a decision from the brief. |
| `malformed` | Missing, duplicate or invalid selection fields. Open the decision again from the brief. |
| `foreign` | The configured request space rejects the request IRI before any read. Open today's decision from the brief. |
| `missing` | An admitted, complete request read returns zero rows. The decision was withdrawn or is not published; open today's decision. |
| `superseded` | The same admitted request has a newer revision. Shows both revision numbers and a link to the admitted current revision. |
| `expired` | The admitted expiry has passed and no verified answer exists. Shows local expiry time; open today's decision. |
| `changed` | Selected seed, item revision, target, target revision or other selection fields differ. Open the decision again from the brief. |
| `unreachable` | Fetch, HTTP or timeout failure. Nothing was signed; try again. |
| `signing-closed` | The signing grant is missing, revoked, ended or not open yet. The choices are off and the card says which. |
| `unverified` | Query identity, bounds or receipt verification fails. UNKNOWN; do not sign. |

`config.requestSpace(iri)` is an optional deployment-owned predicate. If omitted,
there is no pre-read request-space filter; the existing admitted read still
validates the selection. `config.retired` may map exact rejected request IRIs to
plain-text explanatory sentences with a next step. Rikuy ships no retired entries.
Neither hook accepts content or authority from URL fields.

Missing requests use the explicit admitted bundle
`{complete: true, requestRow: null, rows: []}`. Missing or malformed bundle fields
remain unverified. Comparison precedence is missing, superseded, expired, changed.
Transport errors carry `Unknown.kind = 'transport'`; integrity errors carry
`'integrity'` (the default). Pending-receipt and durable-storage uncertainty retain
their existing UNKNOWN messages. Readers remain bounded and disabled by default.

The `/deck/` URL contains `request`, `revision`, `seed`, `itemRevision`, `target`,
`targetRevision`, and `expiresAt`. These fields select evidence, not authority.
The destination's admitted `config.read(selection)` must return one bounded
request/answer bundle. Deck validates every field against the curated request,
including expiry, before displaying controls and on every subsequent read.
The bundle includes the Ask's current revision and status as `freshItem`.
It can include `itemText`, and the configuration can include `readGrant`, for the
[recommendation and the sign-by time](https://github.com/intigraph/rikuy/blob/main/docs/deck/contract.md#what-the-page-says-before-a-tap).
It retains its own signer, transport and storage admission. A verified answer needs
no settlement; [When an Ask counts as answered](https://github.com/intigraph/rikuy/blob/main/docs/deck/settlement.md)
gives the rule and the optional `readAnswers` reader for cards.
A malformed, mismatched or expired selection is refused with a reason.

Both public configs remain disabled. Deploy the destination support and its
admitted configuration before opting Today into handoff. Deployment configuration
and live browser acceptance are separate from this source change. Roll back the
opt-in by restoring the previous reader config (in particular
`askDecisionsEnabled: false` and no adapter); choices again show their existing
disabled reasons. No production query registration or signing enrollment is
performed by this source change.

### Controlled Asks

A deployment may list sources in `controlledAsks` that must stay private on Today
and that only the signed path may answer. The public list is empty, which leaves
every card as it was.

```js
export const controlledAsks = [{
  item: 'https://example.test/item/sample', // exact item IRI
  revision: 3,                              // the only revision that may be signed
  label: 'Private approval',                // optional, shown instead of the title
  group: 'release',                         // optional key for related cards
  groupLabel: 'Release approvals',          // optional group heading
  held: false                               // true keeps the card with no link
}];
```

Labels are shown to anyone who can open Today, so keep them neutral. The item ID,
owner, priority, status and age stay visible.

- **Privacy.** Rows are redacted as they arrive. The title, options,
  recommendation, default, recorded answer and close reason do not reach a panel,
  dialog or accessible name. **Open record** is unavailable for the source, and
  other records that link to it show the label. Redaction applies at every
  revision, including after the item changes.
- **Signing.** The card never shows Yes / No, recorded options or a plain choice.
  It shows **Sign on the Deck** only when the existing adapter returns a verified
  handoff. The source must also be the designated revision, a complete Ask, `open`
  or `in_progress`, before its reply-by time, with an answer check that found no
  earlier answer. The request may not outlive the Ask. Otherwise the card stays
  visible and says why it is held or expired.
- **Freshness.** Each source read checks the card again. A failed read withdraws
  the link, and a tap checks the expiry once more.
- **Groups.** Today features the most urgent question. The count beside it
  takes you to the remaining decisions. Related cards share a group label and
  total across both lists. In the remaining list, related cards stay together
  at the position of the first group member. Each has its own source, request
  and signing link.
- **Mistakes.** An entry with a bad field, or a source listed twice, stays private
  and held. An entry with no usable item IRI stops Today from starting any reader.

This setting grants nothing. It does not change the signer, the curator, the Deck
or the server. In particular:

- The choice endpoint still accepts a plain answer for these items if something
  other than Today sends one. Refuse designated items there as well.
- Today withholds the body, comments and technical details of records that
  reference a designated item. Legacy and Knowledge exclude matching rows
  after validation and before retaining the view. These checks match complete
  board IDs in nested values, including links and prose, across revisions.
- A quotation without a source ID needs producer review. List the quoting
  record's item IRI in `quoteSources` in the same reader configuration. This
  list defaults to empty. Never put the quoted text in client configuration.
- Either list blocks both arbitrary-query explorers and the offline application
  before graph import, cache installation or opening prior decisions. The build
  omits deployment pendant and snapshot metadata files.
- Browser checks cannot protect a directly served file, a query response or an
  older installed cache. Before enabling a deployment, exclude the sources,
  comments and quoting records from generated data, verify the staged files
  and retire unsafe cached copies. Unidentified quotations remain UNKNOWN.
- Signing inside the card is refused for these sources, because it would print the
  question on Today. Use a separate signing origin.
