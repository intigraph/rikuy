# Retained native replica (source only)

Rikuy pins Quipu `quipu-ai-v0.19.7` at
`03a35031ca3fa45be038a7ca54f7cd7b3de6fdfb`. `source-assets.json` records the
release archive SHA256 digests and the byte hashes of the unmodified browser
bindings, WASM, declarations, and license in `web/today/replica-pkg`.
The older legacy/offline explorer remains unchanged. No page imports the new
bundle automatically, and reader and decision switches remain disabled.

`ReplicaStorage.open(expected, maxBytes)` opens IndexedDB for one explicit
`{store_id, log_epoch, scope}` identity. Use a canonical, deployment-owned scope
that describes the admitted feed; a browser-chosen label is not authorization.
`session.persist(storage)` queues behind frame application and exports the
existing Database through `replicaExportSnapshot`. Bytes, lossless receipt
text, and expected identity are written in one IndexedDB transaction. Native
code validates the image and its receipt. The client stores no separate facts
or cursor, and uses no service-worker fact cache. The explicit allocation
limit may not exceed the native 64 MiB ceiling.

`makeReplicaReader({Database, storage, query, networkRead, onState})` reopens
through the native static `replicaOpenSnapshot`. It queries the reopened
Database through the same adapter as `SyncSession`. The caller must provide
a visible status handler and the existing admitted network point reader.
Missing or refused images use that network reader. Refusal reports a reason
and leaves the record available through `storage.load()` for inspection;
there is no automatic deletion. A later invalidation also selects the network
reader. Close the storage and free the session Database when unmounting.
A failed save leaves the previous atomic record intact.

Reload reports stale data with unknown frame age, and never claims freshness.
Catch-up frames restore a measured frame age, but **not a freshness bound**:
the released API keeps `bounded: false` without a freshness challenge.
Connected transport alone does not prove coverage. Scope revocation and
unsupported controls continue to withhold local reads.

## Reproduce

On Linux x86_64, with Node 22 or newer:

```sh
npm ci --ignore-scripts
node scripts/prepare-replica-release.mjs
node scripts/test-replica-persistence.mjs
just ci
```

Provision Playwright Chromium separately, or set `RIKUY_BROWSER_EXECUTABLE` to
an installed Chromium browser. The preparation command verifies both pinned
archive digests and published sidecars, then extracts under ignored
`artifacts/`. It adds a CommonJS package marker beside the Node loader without
modifying generated bindings. CI runs the same native persistence check.

The test starts the released native server on loopback with a temporary
synthetic database. Actual `/changes` frames reach the released Node WASM;
actual local queries answer before export and in a fresh process after reopen.
Further frames add a second fact. Native negative controls refuse wrong scope,
truncated bytes, a mismatched receipt, and an insufficient byte budget.
The separately pinned browser build also applies actual source frames, saves
to real IndexedDB, reloads, queries, catches up, and retains a refused image.
Every browser request is intercepted; nonfixture requests are blocked.

This is local source acceptance only. It does not register production queries,
provide a served replication route, enroll a signer, enable readers or signing,
or prove a served scratch decision. Those remain separate deployment gates.
