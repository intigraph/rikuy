# A brief that helps me decide

Proposed vision — awaiting operator approval. This is a product proposal, not an
implementation approval or evidence that the live service meets it.

I open the brief on my phone to understand what changed, decide what needs me,
and see whether my decision actually moved work forward. Within ten seconds I
should be able to answer:

1. What needs my decision now, and what will each choice unblock?
2. What is getting worse or better since my last visit?
3. Which services or work are at risk, and who is handling them?
4. What happened after my last decision?
5. Can I trust this answer, and where is its evidence?

The first screen should contain a short, ranked decision queue and a small set of
meaningful trends. Each decision explains the question, options, recommendation,
consequences and urgency in ordinary language. A plain choice asks for confirmation
and shows a recorded receipt. A signed decision explains why a signature is needed,
checks admission within a visible deadline, and opens signing only when verified.
If signing is unavailable, offer a plain choice only when that action is explicitly
permitted; otherwise show the reason and a usable recovery action. Never leave an
unanswered card indefinitely checking admission with every control disabled. Never
present a plain record as a signature or a recorded choice as completed execution.

Graphs answer questions: are urgent blockers accumulating, is decision age falling,
and are service failures recurring? Show a named time window, units, freshness and
coverage alongside every trend. Missing samples produce gaps and UNKNOWN, never a
zero or an invented line. Tapping a point or number opens the exact contributing
records, their timestamps and source evidence, with a route back to the same view.

Relationships should be navigable sentences and a small local graph: this decision
unblocks this item; this item concerns this service; this service runs on this host;
this crew member owns this work. Selecting an edge explains its source. Selecting a
node opens its record and immediate neighbours without losing the starting point.
Bounded or missing relationships are labelled; an empty neighbourhood is not proof
that nothing depends on the node. A graph supports navigation, while a readable list
provides the same route on a narrow screen and with assistive technology.

## What the current evidence shows

The repository's [phone comparison](../demos/today-phone/README.md) demonstrates
compact cards and readable expanded reasons at 412 px using synthetic data. It
explicitly documents disabled choices in that capture. These are local demo images,
**not screenshots of the live service**. The current Today renderer starts with
“Checking signing admission…” and waits for curated-coverage and signing promises;
there is no deadline at that presentation boundary. A failed coverage read displays
UNKNOWN but offers no retry there. The plain-choice path already requires verified
absence of a curated request, so making every curated card plain would bypass an
existing boundary. These source observations do not establish the live root cause.

The missing review evidence is a phone-sized capture through the actual service,
including the failed decision, a number-to-evidence journey and a relationship
journey. Do not substitute the demo screenshots for that acceptance evidence.

## Ranked gaps and proposed acceptance

| Rank | Gap | Done when, through the same service path as the phone |
| --- | --- | --- |
| 1 | Decisions cannot strand the operator | An unanswered signed card reaches usable signing or an explicitly permitted plain choice within a declared deadline. Unavailable or UNKNOWN admission has an enabled retry/recovery control. Slow, refused and lost-response cases cannot duplicate a decision. A phone capture includes the receipt and subsequent work state. |
| 2 | Numbers lack a complete evidence journey | Tap each first-screen count and one graph point; see the contributing source records, revision, freshness and coverage, then return without losing context. Partial evidence remains visibly partial. |
| 3 | Change over time is hard to judge | Decision age and urgent-blocker trends show a stated window and units; select a point to inspect its inputs. Missing and stale samples are distinguishable from zero on a phone. |
| 4 | Relationships do not form a useful journey | Navigate decision → item → service → host and item → owner, then back, with evidence for each edge and an accessible list equivalent. Missing edges remain UNKNOWN. |
| 5 | A recorded choice does not explain its outcome | Reopen a decided card and distinguish recorded, signed, execution pending, succeeded and failed using verified evidence; follow the resulting work and its owner. |

Approval should settle the five questions, the first-screen balance and this gap
order before the broader build. Each approved gap needs its own tracked child and
service-path acceptance evidence. This proposal does not claim those children,
operator approval, live screenshots, deployment or successful live decisions exist.
