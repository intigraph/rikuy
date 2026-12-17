# Record relationships

Today still uses the two existing board point reads. Only resource-valued
item links are traversable. An owner label alone supplies no reverse fact.
The observation time is the client read time, distinct from a record edit
time. The reads have no shared watermark. Incoming and cross-graph coverage
remain UNKNOWN in this mode.

## Optional reader

No live adapter is registered. For synthetic use, pass the result of
`makeRelationshipReader({read})` as the reader to `mountRecord`. This is a
relationship-only projection. It does not load item comments or metadata.

Each selection calls `read({entity, limit: 101})` once. A key is a board item
IRI or `urn:record:<kind>:<key>` for decision, service, host, crew or owner.
Keys are opaque local identifiers of up to 128 ASCII letters, digits, dots,
underscores or hyphens, starting with a letter or digit. Never dereference
keys, predicates or source labels.

Return the selected `entity`, its `title`, UTC observation time `at`, boolean
`stale` and `truncated`, and `count` matching the length of `rows`. Each row
is an explicit assertion with these fields.

- `subject` identifies the supporting record containing the assertion.
- `predicate` and `object` retain the recorded direction. Exactly one endpoint
  must equal the selection. Optional `label` names the opposite endpoint.
- `source` identifies the dataset or graph and `at` gives the UTC observation
  time for that assertion. Times use ISO 8601 with a trailing Z.

Return a stable order and flag incomplete coverage. The extra row detects
overflow beyond 100 links. A rejected read leaves coverage UNKNOWN. A failed
refresh marks retained evidence stale. An empty selection cannot establish
absence. Graph and List share every projected edge and its evidence dialog.

## Before activation

Register and cost-review a bounded, parameterized one-hop read with a fixed
allowlist of graphs, node mappings and predicates. Require explicit resource
bindings, exact selection identity and per-assertion provenance. Approve
incoming lookup costs, response byte and time limits, freshness policy and
authorization for each dataset before wiring the adapter into Today. Reject
unmapped keys and incomplete provenance. Keep the existing read-only transport
and avoid recursive expansion. The synthetic browser check exercises the
contract without granting any production access.
