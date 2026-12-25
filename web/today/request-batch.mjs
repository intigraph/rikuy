export const ASK_REQUEST_PREFIX = 'urn:aegis:deck:ask:';
// Classify before decoding: unrelated producers cannot invalidate an Ask card.
export function requestBatchKind(entry, item) {
  const id = entry?.requestId;
  if (typeof id !== 'string') return 'ignore';
  if (id.startsWith(ASK_REQUEST_PREFIX)) {
    const key = id.slice(ASK_REQUEST_PREFIX.length);
    return key && item.endsWith('/' + key) ? 'ask' : 'ignore';
  }
  return id.startsWith('urn:aegis:deck:scratch:') ? 'scratch' : 'ignore';
}
