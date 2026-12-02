# Acknowledgement reader (source preview)

Answered cards have a separate delivery mark: **Sent** after a complete empty
acknowledgement read, **Heard** with the earliest delivery time, or **Unknown**
after a failed, timed out or truncated read. Unknown displays the elapsed
seconds since the last successful read for that operation, or says that no
successful read exists. Previous Heard evidence never survives a failed read.
Only operations from answers admitted by the existing verified-receipt reader
are passed to this reader. Unrelated acknowledgements are ignored.

`shapes/acknowledgement.shapes.ttl` defines the four required fields as data.
The producer must separately enforce verified-answer membership and writer
scope. This source neither installs shapes nor grants writer authority.

`acknowledgementDefinition(graph)` in `web/deck/acknowledgement.mjs` returns
the stored query definition. It uses twenty typed IRI parameters, matching the
Deck answer population bound; unused slots repeat the first operation. It
selects distinct acknowledgement fields and returns at most 100 rows. A
saturated reply is Unknown even if the server reports no truncation. Multiple
notices for one operation use the earliest instant across timezone offsets.

A deployment may supply an `AcknowledgementReader` as `acknowledgementReader`
to the Deck view or the Today Ask decision adapter. Its default is OFF. Admission
requires explicit `enabled: true`, an HTTPS origin, the acknowledgement graph's
creation receipt, the SHA-256 of the exact JSON query definition and the existing
`readerTransport` bounded transport. Graph identity and the echoed stored query
are verified on each cycle. Each cycle has a six-second maximum deadline, a
128 KiB response cap and no retry. The cache retains at most 100 operation read
times. No production endpoint or reader is configured by the public build.
Query registration, cost approval, signing enrollment and activation remain
separate operator actions.

Run the synthetic browser demo with:

```sh
npm ci --ignore-scripts
RIKUY_BROWSER_EXECUTABLE=/path/to/chrome node scripts/test-acknowledgement-browser.mjs
```

An optional `RIKUY_ACK_DEMO_DIR` pointing to an existing directory saves the
three phone screenshots. The demo injects synthetic acknowledgement rows,
blocks all other requests, and checks 390px width, an AA text contrast pair
and reduced motion. It is also included in `just ci`.
