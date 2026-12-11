// Classify before decoding: unrelated producers cannot invalidate an Ask card.
export function requestBatchKind(entry, item) {
  const id = entry?.requestId;
  if (typeof id !== 'string') return 'ignore';
  const prefix = 'urn:aegis:deck:ask:';
  if (id.startsWith(prefix)) {
    const key = id.slice(prefix.length);
    return key && item === item.slice(0, item.lastIndexOf('/') + 1) + key ? 'ask' : 'ignore';
  }
  return id.startsWith('urn:aegis:deck:scratch:') ? 'scratch' : 'ignore';
}
