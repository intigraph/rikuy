import {readRequest} from './model.mjs';
import {iri} from './value.mjs';
import {DeckRefusal} from './reason.mjs';

const keys = ['request', 'revision', 'seed', 'itemRevision', 'target', 'targetRevision', 'expiresAt'];
const refused = (code = 'changed', details) => new DeckRefusal(code, details);
const selectionOf = r => ({request: r.id, revision: r.revision, seed: r.seed, itemRevision: r.itemRevision, target: r.settlement?.target, targetRevision: r.settlement?.targetRevision, expiresAt: r.expiresAt});
export function readSelection(url) {
  const params = new URL(url).searchParams;
  if (params.size !== keys.length || keys.some(k => params.getAll(k).length !== 1 || !params.get(k))) throw refused('malformed');
  const result = Object.fromEntries(keys.map(k => [k, params.get(k)]));
  for (const key of ['revision', 'itemRevision', 'targetRevision', 'expiresAt']) {
    if (!/^(0|[1-9][0-9]*)$/.test(result[key]) || !Number.isSafeInteger(Number(result[key]))) throw refused('malformed');
    result[key] = Number(result[key]);
  }
  try {for (const key of ['request', 'seed', 'target']) iri(result[key]);}
  catch {throw refused('malformed');}
  if (['revision', 'itemRevision', 'targetRevision', 'expiresAt'].some(key => result[key] < 1)) throw refused('malformed');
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
  if (r.seed !== row.item || r.itemRevision !== Number(row.revision) || r.settlement?.target !== row.unblocks || r.expiresAt !== Date.parse(row.expires) / 1000) throw refused();
  return checkSelection(selectionOf(r), r);
}
export function handoffUrl(origin, request, now) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password) throw refused();
  url.pathname = '/deck/';
  const selection = selectionOf(request);
  for (const key of keys) url.searchParams.set(key, selection[key]);
  checkSelection(readSelection(url), request, now);
  return url.href;
}
