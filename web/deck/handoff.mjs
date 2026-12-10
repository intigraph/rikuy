import {readRequest} from './model.mjs';
import {iri} from './value.mjs';
import {DeckRefusal} from './reason.mjs';

const keys = ['request', 'revision', 'seed', 'itemRevision', 'target', 'targetRevision', 'expiresAt'];
// A request without settlement selects by these five keys; settlement adds target and targetRevision.
const unsettled = ['request', 'revision', 'seed', 'itemRevision', 'expiresAt'];
const refused = (code = 'changed', details) => new DeckRefusal(code, details);
const selectionOf = r => ({request: r.id, revision: r.revision, seed: r.seed, itemRevision: r.itemRevision, ...(r.settlement ? {target: r.settlement.target, targetRevision: r.settlement.targetRevision} : {}), expiresAt: r.expiresAt});
export function readSelection(url) {
  const params = new URL(url).searchParams;
  const expected = params.has('target') || params.has('targetRevision') ? keys : unsettled;
  if (params.size !== expected.length || expected.some(k => params.getAll(k).length !== 1 || !params.get(k))) throw refused('malformed');
  const result = Object.fromEntries(expected.map(k => [k, params.get(k)]));
  const numeric = ['revision', 'itemRevision', 'targetRevision', 'expiresAt'].filter(k => expected.includes(k));
  for (const key of numeric) {
    if (!/^(0|[1-9][0-9]*)$/.test(result[key]) || !Number.isSafeInteger(Number(result[key]))) throw refused('malformed');
    result[key] = Number(result[key]);
  }
  try {for (const key of ['request', 'seed', 'target'].filter(k => expected.includes(k))) iri(result[key]);}
  catch {throw refused('malformed');}
  if (numeric.some(key => result[key] < 1)) throw refused('malformed');
  return Object.freeze(result);
}
export function checkSelection(selection, request, now = Math.floor(Date.now() / 1000)) {
  if (!request) throw refused('missing');
  if (request.id === selection.request && request.revision > selection.revision) throw refused('superseded', {selectedRevision: selection.revision, request});
  if (now >= request.expiresAt) throw refused('expired', {request});
  const actual = selectionOf(request);
  if (keys.some(k => selection[k] !== actual[k])) throw refused();
  return request;
}
export function cardRequest(requestRow, boundary, row) {
  const r = readRequest(requestRow, boundary);
  if (r.seed !== row.item) throw refused('changed', {reason: `Decision refused · request is for seed ${r.seed}, item is ${row.item}`});
  if (r.itemRevision !== Number(row.revision)) throw refused('changed', {reason: `Decision refused · request is for item revision ${r.itemRevision}, item is at ${row.revision}`});
  if (r.settlement && r.settlement.target !== row.unblocks) throw refused('changed', {reason: `Decision refused · request settlement target is ${r.settlement.target}, card target is ${row.unblocks}`});
  return checkSelection(selectionOf(r), r);
}
export function handoffUrl(origin, request, now) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password) throw refused();
  url.pathname = '/deck/';
  const selection = selectionOf(request);
  for (const key of keys) if (key in selection) url.searchParams.set(key, selection[key]);
  checkSelection(readSelection(url), request, now);
  return url.href;
}
