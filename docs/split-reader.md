# Split brief reads

The default build and `briefReader()` keep the single-store routes. The factory returns
`null` in legacy mode. No server code or credential goes into the static build.

For an isolated split deployment, build with `RIKUY_READER_MODE=split` and mount
`briefReader({mode:'split', origin, token, boundary, knowledge})` from
`scripts/brief-reader.mjs` behind the existing brief access controls. It takes a
Fetch Request and returns a Promise of a Response. Supply the HTTPS store origin
without a trailing slash and a dedicated reader secret on the server. Check read
scope and mutation denial separately. Do not serve the server module or its settings.
The mode switch does not enable experimental readers or grant query admission.

Route the following POSTs at the configured brief origin to this handler.

- Route Today asks, titles, items, manifests, source control, changes, later,
  priorities, deferrals, held head and titles, pace and the split board names
  to `/ask`. The split build sends held work and both metrics windows as named
  reads. Reject local projection fallback for those sources.
- Route the six knowledge panel names to `/ask`. Supply the exact reviewed
  panel definitions staged with the client as `knowledge`. The bundled demo
  catalog only covers the demo. Registry proof remains a separate client check.
- For deck request and item lookups supply the reviewed deck `boundary` and
  route those two names to `/ask`, including curator reads. Keep receipt,
  answer and other unrelated routes on their separately admitted paths.
- Route record facts and comments to `/query`. Only the two exact point
  queries rebuilt from a validated item identity are accepted.

Never retry a refused request on a legacy route. The handler sends one explicit
SELECT to the store, plus a populated control when needed. Board validity and
group counts share one statement per panel. There is no transaction pin or
claim of an atomic snapshot across panels. Weekly totals remain UNKNOWN if
both graphs contain actions. Held work refuses overflow beyond 100 rows.
Review these new queries and their cost before activation.

Keep ROOT watches on their existing path pending catalog verification. Leave
subscriptions off until the feed owner is proven. The reader has no update route.
Deck publication still requires the original single guarded update. Keep it off
where the store cannot check the item and change the request atomically.

Roll back the handler routing and static build together to restore legacy reads.
