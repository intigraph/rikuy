// Fresh process: no original Database, query result, or in-memory frame state.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const {Database} = require(process.argv[2]);
const record = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const db = Database.replicaOpenSnapshot(Uint8Array.from(Buffer.from(record.bytes, 'base64')), record.receipt, record.expected, record.maxBytes);
try {
  const result = JSON.parse(db.invoke('quipu_query', JSON.stringify({query: 'SELECT ?s ?title WHERE { ?s <urn:title> ?title } ORDER BY ?s'})));
  assert.equal(result.count, 1);
  assert.equal(result.rows[0].title, 'one');
  const freshness = JSON.parse(db.replicaFreshness(0));
  assert.equal(freshness.last_frame_age_ms, null);
  assert.equal(freshness.bounded, false);
  process.stdout.write(JSON.stringify({result, freshness}));
} finally {db.free();}
