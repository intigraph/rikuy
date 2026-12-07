import {readRequest} from './model.mjs';

const keys = ['request', 'revision', 'seed', 'itemRevision', 'target', 'targetRevision', 'expiresAt'];
// A request without settlement selects by these five keys; settlement adds target and targetRevision.
const unsettled = ['request', 'revision', 'seed', 'itemRevision', 'expiresAt'];
const refused = () => Object.assign(Error('Signing handoff refused · request changed, expired, or does not match the selection.'), {reason: 'Signing handoff refused · request changed, expired, or does not match the selection.'});
const selectionOf = r => ({request: r.id, revision: r.revision, seed: r.seed, itemRevision: r.itemRevision, ...(r.settlement ? {target: r.settlement.target, targetRevision: r.settlement.targetRevision} : {}), expiresAt: r.expiresAt});
export function readSelection(url) {
  const params = new URL(url).searchParams;
  const expected = params.has('target') || params.has('targetRevision') ? keys : unsettled;
  if (params.size !== expected.length || expected.some(k => params.getAll(k).length !== 1 || !params.get(k))) throw refused();
  const result = Object.fromEntries(expected.map(k => [k, params.get(k)]));
  for (const key of ['revision', 'itemRevision', 'targetRevision', 'expiresAt'].filter(k => expected.includes(k))) {
    if (!/^(0|[1-9][0-9]*)$/.test(result[key]) || !Number.isSafeInteger(Number(result[key]))) throw refused();
    result[key] = Number(result[key]);
  }
  return Object.freeze(result);
}
export function checkSelection(selection, request, now = Math.floor(Date.now() / 1000)) {
  const actual = selectionOf(request);
  if (keys.some(k => selection[k] !== actual[k]) || now >= request.expiresAt) throw refused();
  return request;
}
export function cardRequest(requestRow, boundary, row) {
  const r = readRequest(requestRow, boundary);
  if (r.seed !== row.item || r.itemRevision !== Number(row.revision) || (r.settlement && r.settlement.target !== row.unblocks) || r.expiresAt !== Date.parse(row.expires) / 1000) throw refused();
  return checkSelection(selectionOf(r), r);
}
export function handoffUrl(origin, request) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password) throw refused();
  url.pathname = '/deck/';
  const selection = selectionOf(request);
  for (const key of keys) if (key in selection) url.searchParams.set(key, selection[key]);
  checkSelection(readSelection(url), request);
  return url.href;
}
