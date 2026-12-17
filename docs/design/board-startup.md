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

The eight-page test in `web/today/projection-metrics.test.mjs` counts Board
requests. The startup model adds four weekly and 18 other POSTs to each
count. The first changed request is numbered within Board stats alone.
The cursor path stays identical and the new transaction remains stable.

| First changed request | Board without proof | Board with matching proof | Startup without proof | Startup with matching proof |
| --- | ---: | ---: | ---: | ---: |
| None | 11 | 11 | 33 | 33 |
| 3 | 13 | 11 | 35 | 33 |
| 4 | 14 | 11 | 36 | 33 |
| 5 | 15 | 11 | 37 | 33 |
| 11 (last page) | 21 | 11 | 43 | 33 |

The browser race test cycles through requests 3, 4 and 5. The last-page
case illustrates why 38 is still no universal bound. Without proof, ten
reads belong to the old transaction. Even if the last page can be reused,
the reader must prove the new prefix and all three aggregates. A changed
cursor also requires a new page.

Projection validity is optional and off by default on the server. Within
one Board attempt, the endpoint, projection and ordered graph list are
fixed. If transactions differ, every page and all three aggregates must
carry exactly the same nonblank opaque `validity` string. An unrelated
write can then leave all eleven responses usable without a separate check.
The displayed transaction is the highest observed for those equivalent
rows. A single transaction still needs no token.

A projected write changes the token. Missing, malformed or unequal proof
across transactions restarts the whole bundle, even if the gap occurred
before the transaction changed. All three attempts share one five-second
deadline. Page count, unrelated traffic and retries still affect startup.
