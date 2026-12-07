import {ask, boundary, who} from './deck-fixture.mjs';
import {requestPublication, revisionIri} from '../web/deck/model.mjs';
import {handoffUrl} from '../web/deck/handoff.mjs';
import {Unknown} from '../web/deck/value.mjs';
export const reasonCases = {
  none: 'No decision selected', malformed: 'incomplete or damaged', foreign: "isn't for a decision on this Deck",
  missing: "isn't available", superseded: 'revision 2 is current', expired: 'expired at',
  changed: 'work behind this decision changed', unreachable: "Can't reach the decision service", unverified: 'could not verify'
};
export function reasonFixture(code) {
  const request = {...ask, revision: 1, settlement: {target: boundary.itemPrefix + 'linked', targetRevision: 4}};
  const url = new URL(handoffUrl(who.origin, request));
  let admitted = request;
  if (code === 'none') url.search = '';
  if (code === 'malformed') url.searchParams.delete('seed');
  if (code === 'foreign') url.searchParams.set('request', 'urn:other:decision');
  if (code === 'superseded') admitted = {...request, revision: 2, title: 'Current admitted title'};
  if (code === 'changed') url.searchParams.set('targetRevision', '99');
  let reads = 0;
  const config = {enabled: true, boundary, identity: who, requestSpace: iri => iri === request.id,
    now: () => code === 'expired' ? request.expiresAt : request.expiresAt - 1,
    read: async () => {
      reads++;
      if (code === 'unreachable') throw new Unknown('Synthetic timeout', 'transport');
      if (code === 'unverified') throw new Unknown('Synthetic query identity mismatch');
      return {complete: true, requestRow: code === 'missing' ? null : {graph: boundary.requestGraph, requestId: admitted.id, currentRevision: admitted.revision, revisionIri: revisionIri(admitted), manifest: requestPublication(admitted, boundary).datums[1].o.value, complete: true}, rows: []};
    }};
  return {url: url.href, config, request, admitted, reads: () => reads};
}
