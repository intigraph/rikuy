// Classify before decoding: unrelated producers cannot invalidate an Ask card.
export function requestBatchKind(entry, item) {
  const id = entry?.requestId;
  if (typeof id !== 'string') return 'ignore';
  const prefix = 'urn:aegis:deck:ask:';
  if (id.startsWith(prefix)) {
    const key = id.slice(prefix.length);
    return key && item.endsWith('/' + key) ? 'ask' : 'ignore';
  }
  return id.startsWith('urn:aegis:deck:scratch:') ? 'scratch' : 'ignore';
}

// An open Ask whose request is missing, expired or for an earlier version waits
// for the curator. That says nothing about answers, and it offers no control.
// `request` is null only after a complete read found none.
export const awaitsRequest = (row, request, now = Date.now() / 1000) => row.status === 'open' &&
  (request === null || request.itemRevision < Number(row.revision) || request.itemRevision === Number(row.revision) && request.expiresAt <= now);
export const preparing = row => Object.assign(new Error('No current signing request'), {code: 'preparing',
  reason: `Being prepared · version ${row.revision} of this question has no signing request yet`});
