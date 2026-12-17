# Board reads during startup

Run `just build` and then
`RIKUY_BROWSER_HEADED=1 node scripts/test-today-browser.mjs --board-race`
with the browser test dependencies installed. Ten synthetic phone opens
each observe 12 seconds of traffic. The fixture has 18 other POSTs, one
feed watermark GET counted separately, and eight 1,000-row validity pages.
It holds source control open until three callers join. Different timing,
additional held work and HTTP retries can all increase the total.

The four weekly requests cover two graphs separately with a different
window, filters and certificate requirements. They cannot replace any of
the three Board aggregates or prove validity of the underlying rows.
The page limiter shares identical in-flight reads. A snapshot restart
happens after the pair has drained, so in-flight sharing alone cannot
eliminate the repeat.

The table adds four weekly POSTs to the model test counts for Board
stats. The first changed request is numbered within Board stats alone.
These cases assume the cursor path stays identical and the new transaction
remains stable.

| First changed request | Before | After | After with 18 other POSTs |
| --- | ---: | ---: | ---: |
| None | 15 | 15 | 33 |
| 3 | 19 | 17 | 35 |
| 4 | 19 | 18 | 36 |
| 5 | 21 | 19 | 37 |
| 11 (last page) | 26 | 25 | 43 |

The browser race test cycles through requests 3, 4 and 5. The last-page
case is a model counterexample to a universal limit below 38. Ten reads
already belong to the old transaction. Even if the last page can be reused,
the reader must prove the new prefix and all three aggregates. A changed
cursor also requires a new page. Reusing the old prefix could miss an
insertion, deletion or invalid row.

To remove this retry cost the projection service would need to pin a
snapshot across both graphs, all three aggregates and every continuation
for the five-second read budget, including the first concurrent pair.
An alternative is one atomic response with the aggregates and an equivalent
complete validity proof. Neither is requested by this client. Even with
pinning, the total also depends on page count and other startup reads.
