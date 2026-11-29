/* tslint:disable */
/* eslint-disable */

/**
 * A local governed store backed by the shared Rust binding facade.
 *
 * This memory constructor does not promise OPFS durability. Adopt shapes
 * explicitly, inspect capabilities, and use exact native tool names.
 */
export class Database {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Return the actual engine build, storage and operation manifest as JSON.
     */
    capabilities(): string;
    /**
     * Invoke a supported native handler with lossless JSON text in and out.
     * Errors are JSON text including commit state and native validation data.
     */
    invoke(operation: string, input: string): string;
    /**
     * Create an empty memory store with native write validation enabled.
     */
    constructor();
    /**
     * Apply one feed frame (the SSE or WebSocket `event` and `data` text)
     * through the shared applier. The first call makes this store a
     * read-only replica: afterwards only its source's feed writes to it.
     * Returns the outcome as JSON text tagged by `kind`; a protocol refusal
     * is a returned outcome, and only a local store failure throws.
     */
    replicaApplyFrame(event: string, data: string, now_ms: number): string;
    /**
     * Export bytes and a lossless receipt together. Persist the pair atomically.
     * Expected identity is JSON {store_id,log_epoch,scope}; maxBytes is explicit.
     */
    replicaExportSnapshot(expected: string, max_bytes: number): ReplicaSnapshot;
    /**
     * `{source_tx, last_frame_age_ms, bounded}` as JSON text. `bounded` stays
     * false until a freshness challenge exists.
     */
    replicaFreshness(now_ms: number): string;
    /**
     * Reopen locally retained SQLite bytes. Freshness is UNKNOWN after reload;
     * catch up through replicaApplyFrame before claiming current data.
     */
    static replicaOpenSnapshot(bytes: Uint8Array, receipt: string, expected: string, max_bytes: number): Database;
    /**
     * The replica cursor as JSON text (`{store_id, log_epoch, source_tx}`),
     * or `null` while this store is not a replica.
     */
    replicaProgress(): string;
    /**
     * Name the namespace this store mints names under. There is no default:
     * an episode write is refused until a namespace is set.
     */
    setBaseNs(base_ns: string): void;
}

/**
 * A loaded repository pack: an in-memory store plus the provenance a reader
 * needs to check that what they are exploring is the artifact they think.
 */
export class Explorer {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Check a federation's local and remote labels before any network request.
     *
     * The supplied floor applies to this check only; existing query settings
     * are restored on both success and refusal.
     */
    checkFederation(sparql: string, remotes: string, floor: string): void;
    /**
     * The `share-delta/v1` delta from the loaded pack to this tab's state.
     *
     * Returns JSON carrying the delta manifest, the `delta.ru` document, the
     * repository directory it belongs in, and the sizes the page needs in
     * order to choose a PR flow:
     *
     * ```json
     * { "manifest": {...}, "update": "DELETE DATA {...}; INSERT DATA {...};",
     *   "pack_dir": "qpack", "path": "qpack/deltas/<delta_id>.ru",
     *   "empty": false, "update_bytes": 812 }
     * ```
     *
     * REUSES `quipu::share_delta::build_delta` rather than diffing here
     * (aegis-8fdp8d, ruled by sattler). quipu already had exactly one delta
     * format — `share-delta/v1`, one file, `DELETE DATA` before `INSERT DATA`,
     * with `delta_hash` over the whole document so the destructive half is
     * inside the integrity envelope. A second format authored in the page
     * would have been a fork of an artifact the CLI already reads and writes.
     *
     * `pack_dir` comes from the LOADED manifest, never from a constant in this
     * bundle: the page receives its graph as a release asset and has no view of
     * the repository, so a directory compiled in here would send a renamed
     * repo's readers to a path that does not exist.
     *
     * # Errors
     * The result share cannot be built, or the generated update is not valid
     * SPARQL.
     */
    delta(): string;
    /**
     * Every write made in this tab, as JSON — `[{op, tx_id, detail}, ...]`.
     */
    editLog(): string;
    /**
     * Native entity history for ROOT, including retracted facts. This does
     * not claim composed or named-graph audit completeness.
     */
    entityHistory(iri: string): string;
    /**
     * Ingest an episode (`quipu::tool_episode`) — the add-a-node path.
     *
     * The closed-vocabulary gate applies, and that is worth seeing rather than
     * working around: a node whose `type` no shape in this store sanctions is
     * REFUSED and nothing is written. The store's vocabulary here is exactly
     * the one the pack's own shapes brought with it, so what you may add is
     * bounded by what the sender declared.
     *
     * # Errors
     * The episode JSON is invalid, a node's type is ungoverned, or the write
     * is refused.
     */
    episode(episode_json: string): string;
    /**
     * The manifest the next [`Explorer::export_pack`] would carry, as JSON —
     * so the page can show the new share id and graph hash BEFORE downloading
     * several megabytes.
     *
     * # Errors
     * The store cannot be read or the payload exceeds the bound.
     */
    exportManifest(): string;
    /**
     * The current ROOT graph as N-Triples — `export.nt` on its own.
     *
     * Line-oriented and canonically ordered, so `diff` against the pack you
     * started from shows exactly what this tab changed. That is the reviewable
     * artifact; the pack below is the shippable one.
     *
     * # Errors
     * The store cannot be read or the payload exceeds the bound.
     */
    exportNtriples(): string;
    /**
     * The edited store as `.pendant.tar.gz` bytes — a real, importable share.
     *
     * Built with the same `share_payload` the CLI and the REST endpoint use,
     * then tarred and gzipped exactly as the release artifact is, so what
     * comes out of the tab is not a browser-specific format: `quipu import` it,
     * or drop it back into this page.
     *
     * It declares the pack it was derived from as `parent_share`, so the
     * lineage survives the round trip.
     *
     * # Errors
     * The store cannot be read, the payload exceeds the bound, or the archive
     * cannot be written.
     */
    exportPack(): Uint8Array;
    /**
     * Receiver-local assertions and retractions, with valid and transaction time.
     * Producer history absent from the imported RDF is never reconstructed.
     *
     * # Errors
     * A dictionary, fact or transaction read fails.
     */
    factHistory(entity: string): string;
    /**
     * Assert RDF through the native knot handler, including vocabulary,
     * SHACL, governance, named-graph and temporal admission. A result with
     * `conforms: false` is a refusal, not a successful write.
     */
    knot(input: string): string;
    /**
     * Load with observational phase updates. Verification and promotion are unchanged.
     *
     * # Errors
     * Exactly those of [`Explorer::load_pendant`]. A failed UI callback is ignored.
     */
    static loadPendantWithProgress(bytes: Uint8Array, source: string, timestamp: string, progress: Function): Explorer;
    /**
     * Load a pendant (`.pendant.tar.gz`) into a fresh in-memory store.
     *
     * Runs the full receiving ceremony rather than shortcutting to an RDF
     * parse, because the ceremony is the thing worth showing:
     *
     * 1. verify the manifest against the exact payload bytes (RDFC-1.0
     *    canonical hash),
     * 2. ADOPT the bundled shapes explicitly — bundled shapes are evidence,
     *    never authority, so without this step the pack's own vocabulary is
     *    off-vocabulary here and the import quarantines itself,
     * 3. import into a staging graph, then
     * 4. promote that staging graph into ROOT.
     *
     * The returned JSON carries the manifest, the import result and the
     * promotion result, so the page can show the artifact's identity and what
     * the receiver decided about it.
     *
     * # Errors
     * The archive is malformed or oversized, the manifest does not match its
     * payload, or the import is refused.
     */
    static loadPendant(bytes: Uint8Array, source: string, timestamp: string): Explorer;
    /**
     * Deprecated alias for [`Explorer::load_pendant`], kept for one release
     * after the qpack -> pendant rename (aegis-fxpbys.3). Pages built against
     * an older bundle call `loadQpack`; they keep working, and the browser
     * console says what to call instead. Remove in the release after next.
     *
     * # Errors
     * Exactly those of [`Explorer::load_pendant`].
     */
    static loadQpack(bytes: Uint8Array, source: string, timestamp: string): Explorer;
    /**
     * Manifest, import decision and promotion for the loaded pack, as JSON.
     */
    loadReport(): string;
    /**
     * Manage explicitly adopted OWL ontologies through the native tool API.
     *
     * Accepts the same load/list/remove/materialize JSON as `/ontology`.
     * Pack loading does not silently adopt an additional OWL authority.
     */
    ontology(input: string): string;
    /**
     * Run one SPARQL query through `quipu::tool_query` and return its JSON.
     *
     * # Errors
     * The query is invalid or the engine refuses it.
     */
    query(sparql: string): string;
    /**
     * Restore a producer-validated default store, not an arbitrary imported DB.
     *
     * The host MUST first authenticate snapshot, pack and report against its
     * same-release pinned proof. This is deliberately a separate API from
     * loadPendant: a self-asserted report is not validation or authentication.
     * Writes still enforce the adopted shapes and the normal native write gate.
     *
     * # Errors
     * Refuses a missing receiving decision, pack/report mismatch, or invalid DB.
     */
    static restoreVerifiedSnapshot(snapshot: Uint8Array, pack: Uint8Array, source: string, report: string): Explorer;
    /**
     * Retract facts on one entity (`quipu::tool_retract`).
     *
     * Pass `predicate` empty to retract everything on the entity; pass both
     * `predicate` and `value` to retract exactly one statement. Retraction is
     * LOGICAL — the fact is closed, not deleted, so a time-travel query still
     * finds it. That is why the export below is a new share rather than an
     * edited copy of the old one.
     *
     * # Errors
     * The entity or predicate does not exist, or the write is refused.
     */
    retract(entity: string, predicate: string, value: string): string;
    /**
     * Replace every current value of one predicate on one entity
     * (`quipu::tool_set`, the `/set` semantics).
     *
     * `value` is the JSON the REST tool takes, so `{"str": "..."}` states a
     * literal and a bare string goes through the same IRI-shape heuristic it
     * does. Single-valued by definition: this RETRACTS what was there. To add
     * without removing, use [`Explorer::episode`].
     *
     * # Errors
     * The entity does not exist (a `/set` on a typo'd IRI must not mint an
     * orphan), the value JSON is invalid, or the write is refused.
     */
    set(entity: string, predicate: string, value: string): string;
    /**
     * Explicitly manage the shape catalogue through the native tool contract.
     * Merely listing or reading shapes does not add an edit-log entry.
     */
    shapes(input: string): string;
    /**
     * Store-level counts (`quipu stats`), as JSON.
     *
     * # Errors
     * The store cannot be read.
     */
    stats(): string;
    /**
     * Serialize an unedited store after full native import and promotion.
     *
     * # Errors
     * Refuses edits, blocking findings, or an incomplete receiving decision.
     */
    verifiedSnapshot(): Uint8Array;
}

/**
 * A read-only pointer consumer with a separate store and explicit local shapes
 * authority. Loading declarations never downloads or composes pointed packs.
 */
export class PointerExplorer {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Whether this instance already retained an archive. Trust must still be
     * rechecked by useGraph, and cached bytes are reverified there.
     */
    hasCached(graph: string): boolean;
    /**
     * Register archives. `authority` must be selected by the receiving page;
     * it must not come from the downloaded pointer target.
     */
    constructor(declaration: Uint8Array, authority: Uint8Array);
    /**
     * A declared pointer as JSON, without fetching it.
     */
    pointer(graph: string): string;
    /**
     * Query an explicit composed dataset (the JSON from useGraph names it).
     */
    query(sparql: string): string;
    /**
     * Verify supplied bytes (or reuse verified cached bytes) and compose on
     * graph use. The host policy callback receives the declaring share ID and
     * pointer. Only the literal boolean true authorizes loading; exceptions,
     * promises and missing decisions refuse. No foreign shapes enter policy.
     */
    useGraph(graph: string, bytes: Uint8Array, trust: Function, timestamp: string): string;
}

/**
 * Retain this byte image and receipt as ONE atomic persistence record.
 */
export class ReplicaSnapshot {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Owned byte copy for IndexedDB/OPFS. Maximum was checked before export.
     */
    bytes(): Uint8Array;
    /**
     * Native integers remain JSON text, never JavaScript Numbers.
     */
    receipt(): string;
}

/**
 * The `quipu` version and commit this bundle was built from, as JSON.
 *
 * Deliberately `quipu::VERSION` and NOT this crate's own `CARGO_PKG_VERSION`:
 * the explorer crate is unversioned (`0.0.0`, `publish = false`), so reporting
 * its own version would put a meaningless number on the page directly beside
 * the pack's real `producer.version` and invite the reader to compare them.
 * What a reader wants to know is whether the ENGINE reading the artifact is
 * the engine that wrote it, and that is quipu's version.
 */
export function explorerVersion(): string;

/**
 * Validate a locally declared remote label through the native label parser.
 */
export function remoteLabel(endpoint: string): string;

/**
 * Validate Turtle data against supplied shapes using the linked SHACL engine.
 *
 * This exposes the same validator for browser conformance checks and previews;
 * write paths continue to enforce the store's adopted shapes themselves.
 */
export function validateShapes(shapes: string, data: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_database_free: (a: number, b: number) => void;
    readonly __wbg_explorer_free: (a: number, b: number) => void;
    readonly __wbg_pointerexplorer_free: (a: number, b: number) => void;
    readonly __wbg_replicasnapshot_free: (a: number, b: number) => void;
    readonly database_capabilities: (a: number, b: number) => void;
    readonly database_invoke: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly database_new: (a: number) => void;
    readonly database_replicaApplyFrame: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly database_replicaExportSnapshot: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly database_replicaFreshness: (a: number, b: number, c: number) => void;
    readonly database_replicaOpenSnapshot: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly database_replicaProgress: (a: number, b: number) => void;
    readonly database_setBaseNs: (a: number, b: number, c: number, d: number) => void;
    readonly explorerVersion: (a: number) => void;
    readonly explorer_checkFederation: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => void;
    readonly explorer_delta: (a: number, b: number) => void;
    readonly explorer_editLog: (a: number, b: number) => void;
    readonly explorer_entityHistory: (a: number, b: number, c: number, d: number) => void;
    readonly explorer_episode: (a: number, b: number, c: number, d: number) => void;
    readonly explorer_exportManifest: (a: number, b: number) => void;
    readonly explorer_exportNtriples: (a: number, b: number) => void;
    readonly explorer_exportPack: (a: number, b: number) => void;
    readonly explorer_factHistory: (a: number, b: number, c: number, d: number) => void;
    readonly explorer_knot: (a: number, b: number, c: number, d: number) => void;
    readonly explorer_loadPendant: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly explorer_loadPendantWithProgress: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => void;
    readonly explorer_loadQpack: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly explorer_loadReport: (a: number, b: number) => void;
    readonly explorer_ontology: (a: number, b: number, c: number, d: number) => void;
    readonly explorer_query: (a: number, b: number, c: number, d: number) => void;
    readonly explorer_restoreVerifiedSnapshot: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => void;
    readonly explorer_retract: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => void;
    readonly explorer_set: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => void;
    readonly explorer_shapes: (a: number, b: number, c: number, d: number) => void;
    readonly explorer_stats: (a: number, b: number) => void;
    readonly explorer_verifiedSnapshot: (a: number, b: number) => void;
    readonly pointerexplorer_hasCached: (a: number, b: number, c: number, d: number) => void;
    readonly pointerexplorer_new: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly pointerexplorer_pointer: (a: number, b: number, c: number, d: number) => void;
    readonly pointerexplorer_query: (a: number, b: number, c: number, d: number) => void;
    readonly pointerexplorer_useGraph: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => void;
    readonly remoteLabel: (a: number, b: number, c: number) => void;
    readonly replicasnapshot_bytes: (a: number, b: number) => void;
    readonly replicasnapshot_receipt: (a: number, b: number) => void;
    readonly validateShapes: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly ring_core_0_17_14__bn_mul_mont: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly rust_sqlite_wasm_abort: () => void;
    readonly rust_sqlite_wasm_assert_fail: (a: number, b: number, c: number, d: number) => void;
    readonly rust_sqlite_wasm_calloc: (a: number, b: number) => number;
    readonly rust_sqlite_wasm_free: (a: number) => void;
    readonly rust_sqlite_wasm_getentropy: (a: number, b: number) => number;
    readonly rust_sqlite_wasm_localtime: (a: number) => number;
    readonly rust_sqlite_wasm_malloc: (a: number) => number;
    readonly rust_sqlite_wasm_realloc: (a: number, b: number) => number;
    readonly sqlite3_os_end: () => number;
    readonly sqlite3_os_init: () => number;
    readonly __wbindgen_export: (a: number) => void;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export3: (a: number, b: number) => number;
    readonly __wbindgen_export4: (a: number, b: number, c: number, d: number) => number;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
