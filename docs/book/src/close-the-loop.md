# Closing the loop

> Design for review. Nothing on this page is built yet. It depends on
> [signed decisions](signed-decisions.md) being switched on.

When the operator answers a card, someone has to hear it. This page covers
how the administrator is told, how the operator sees that they were heard,
and how the phone is told about new work. The browser plays no part in
delivery: it never calls a crew tool and never holds a credential. The
answer itself is the signal, as a graph fact.

## The chain

1. **The answer is committed.** Quipu writes the signed answer into the
   answer graph and records a receipt (steps 6 and 7 of
   [signed decisions](signed-decisions.md)). Each answer has a stable
   operation ID.
2. **A reaction rule fires.** A rule in the reaction engine watches the
   answer graph for new answers whose receipt is verified. It reads the
   operation ID, the request and the chosen action.
3. **The administrator is notified.** The rule sends one durable message to
   the configured administrator's inbox. The message names the request, the
   action and the operation IDs it covers.
4. **The delivery is acknowledged.** When the inbox confirms delivery, the
   rule writes an *acknowledgement* fact for each operation ID it covered.
5. **The card shows "heard".** The page reads the acknowledgement and marks
   the answered card as heard.

## The acknowledgement fact

An acknowledgement records that a notice about a signed answer reached its
reader. It lives in its own graph, so the answer graph stays write-once and
the attested-write conditions are unchanged.

| Field | Meaning |
|---|---|
| operation | The answer's operation ID (an IRI). Exactly one. |
| notice | The delivery receipt ID returned by the inbox. Exactly one. |
| heardBy | The principal the notice was delivered to. Exactly one. |
| heardAt | The delivery time, `xsd:dateTime` with a timezone. Exactly one. |

The shape is loaded as data with the rest of Rikuy's vocabulary; Quipu
itself stays free of any notion of answers or notices. The rule's writer
principal may write only to the acknowledgement graph, and only these four
fields.

An acknowledgement for an operation ID that has no verified answer is
refused. A second acknowledgement for the same operation is allowed (for a
re-delivery) and the earliest `heardAt` counts.

## The reaction rule

| Setting | Value |
|---|---|
| Trigger | A new answer in the answer graph whose receipt verifies |
| Debounce | Answers that arrive within 60 seconds of the first one share one notice |
| Ceiling | One notice at most 120 seconds after the first answer, even under a stream of answers |
| Delivery | The administrator's durable inbox |
| Idempotency key | The sorted set of operation IDs in the notice |
| On delivery failure | Retry with backoff; never write an acknowledgement without a delivery receipt |

The debounce exists because answering several cards in a row is normal: five
answers inside a minute make one notice that lists five operations, not five
notices. The ceiling keeps the debounce from delaying a notice past the
two-minute target.

A lost reply from the inbox is treated like a lost commit reply: the rule
looks the delivery up by its idempotency key before it sends again.

## The "heard" mark

| State | Shown when |
|---|---|
| Sent | The answer has a verified receipt and no acknowledgement |
| Heard | An acknowledgement exists for the operation |
| Unknown | The acknowledgement read failed, timed out or was truncated |

A failed read never shows *Heard*, and never shows *Sent* as if it were
fresh: it shows *Unknown* with the age of the last successful read, the same
way the Today panels mark stale data.

## Web push

Push tells the installed phone app that something needs attention. It is
sent by an always-on service outside the browser; the page only registers
for it.

| Trigger | Sent when |
|---|---|
| New Ask | A request is published and no push for it has been sent |
| Expiring Ask | An open Ask is within its warning window before its default applies |
| Unheard answer | An answer has had no acknowledgement for longer than the ceiling |

Defaults until the operator rules otherwise:

- The lock screen shows a count only ("2 cards need you"), never a question,
  an option or a name.
- No quiet hours.
- Pushes for the same trigger within a minute merge into one.

Install Brief from Today using **Install Brief** or the browser’s Add to Home Screen command. Today uses its own app identity and scope. The separate Offline preview keeps its own launch URL.

The client is shipped off: `notificationsEnabled=false` and an empty
`pushVapidPublicKey` in Today’s deployment-owned `reader-config.mjs`. Admitting
notifications requires a public, uncompressed P-256 VAPID key in base64url form.
In Today settings, an explicit Enable notifications tap requests permission,
activates the local notification worker and exports a copyable subscription JSON
packet for manual registration by default. When the deployment also sets
`pushRegistrationEnabled=true`, the explicit tap sends that packet to the
same-origin `/today/push/subscriptions` endpoint instead. A 204 response means
the sender accepted the registration and test. Check for “Brief notifications
are on” before relying on delivery. Turn off notifications removes the registration
and unsubscribes the browser. Permission alone does not prove sender registration or phone delivery.

The worker accepts at most 2 KiB of JSON with `kind` (`new-ask`, `expiring-ask`,
`unheard`), a positive integer `count` (at most 1,000,000), and a same-origin `url`.
Only the count appears in the notification title. Invalid, unknown or oversized
payloads show “Cards need you” and open Today. Click targets are checked again
before opening. The deployment owns the sender, private VAPID key and activation.

## Acceptance probes

Each probe runs on the served system, after signed decisions are on.

| Probe | Pass |
|---|---|
| Latency | Three real answers; each notice arrives at most 120 s after its answer's receipt time |
| Debounce | Five answers inside one minute produce exactly one notice that lists all five operations |
| Heard | A card shows *Heard* only after its acknowledgement exists; with the acknowledgement withheld it stays *Sent* |
| Refusal | An acknowledgement for an operation with no verified answer is refused, and nothing is written |
| Push | A new Ask, an expiring Ask and an unheard answer each produce one push on the installed app |

## Open decisions

| Question | Recommended default |
|---|---|
| Which administrator receives the notice? | One configured principal; no fan-out |
| What may the lock screen show? | A count only |
| Quiet hours? | None until asked for |
| How long is the expiring-Ask warning window? | One hour before the default applies |
| Should *Later* and comments notify, or only choices? | All three; the notice names the action |
