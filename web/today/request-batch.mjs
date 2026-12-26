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

// An open Ask whose request is missing, expired or for an earlier version waits
// for the curator. That says nothing about answers, and it offers no control.
// Nothing renews a request for another item type, so no such card says it waits.
// `request` is null only after a complete read found none.
export const awaitsRequest = (row, request, now = Date.now() / 1000) => row.kind === 'ask' && row.status === 'open' &&
  (request === null || request.itemRevision < Number(row.revision) || request.itemRevision === Number(row.revision) && request.expiresAt <= now);
export const preparing = row => Object.assign(new Error('No current signing request'), {code: 'preparing',
  reason: `Being prepared · version ${row.revision} of this question has no signing request yet`});
