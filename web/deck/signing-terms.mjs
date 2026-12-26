import {Unknown, exact, integer, sha256, utf8} from './value.mjs';
import {scope, request, requestPublication} from './model.mjs';
import {identity} from './evidence.mjs';
import {askChoices} from './ask-choices.mjs';

// What a person should know before the first tap: the recommended option and the
// time by which to sign. Each comes from evidence bound to this exact request.
// Nothing here is read from the URL, assumed from a usual lifetime, or signed,
// and none of it is authority: the server checks its own grant again on a commit.

// `value` is the item text that DeckReader read at the request's item revision.
// The recommendation counts only if that text still gives exactly the options
// that the request offers.
export function recommendation(value, ask, boundary) {
  const b = scope(boundary), r = request(ask, b);
  try {
    exact(value, ['graph', 'seed', 'revision', 'options', 'rec']);
    if (value.graph !== b.itemGraph || value.seed !== r.seed || value.revision !== r.itemRevision ||
        typeof value.options !== 'string' || typeof value.rec !== 'string') throw new Unknown('Foreign item text');
    const choices = askChoices({title: r.title, options: value.options, rec: value.rec}).choices.filter(c => c.action === 'choose');
    if (JSON.stringify(choices.map(c => c.label)) !== JSON.stringify(r.options)) throw new Unknown('Item options differ from the request');
    const found = choices.find(c => c.recommended);
    return Object.freeze(found ? {state: 'recommended', option: found.label} : {state: 'none'});
  } catch {return Object.freeze({state: 'unavailable'});}
}

// The grant that lets the signing gateway take an answer to one request.
// A deployment may supply `readGrant(query)`, an admitted read that returns
// exactly these fields, or null after a complete read found no grant. The query
// holds the first seven. Times are Unix seconds from the stored grant.
// No reader ships here. Without one, or when it fails, the time is unavailable.
const BOUND = ['requestGraph', 'requestId', 'requestRevision', 'manifestSha256', 'answerGraph', 'audience', 'signer'];
const GRANT_MS = 2000;
export async function grantQuery(ask, boundary, operator) {
  const b = scope(boundary), r = request(ask, b), who = identity(operator);
  return Object.freeze({requestGraph: b.requestGraph, requestId: r.id, requestRevision: r.revision,
    manifestSha256: await sha256(utf8(requestPublication(r, b).datums[1].o.value)),
    answerGraph: b.answerGraph, audience: who.audience, signer: who.signer});
}

// state: bound        signBy is the earlier of the two ends
//        unavailable  no grant evidence; signBy is unknown, so none is given
//        none, early, ended, revoked, mismatch   signing is refused here
export function signingTerms(grant, query, ask, now) {
  if (grant === undefined) return Object.freeze({state: 'unavailable', blocked: false, until: ask.expiresAt});
  if (grant === null) return Object.freeze({state: 'none', blocked: true});
  try {
    exact(grant, [...BOUND, 'validFrom', 'validUntil', 'revoked']);
    if (BOUND.some(key => grant[key] !== query[key]) || typeof grant.revoked !== 'boolean' ||
        integer(grant.validFrom) >= integer(grant.validUntil)) throw new Unknown('Grant is for another request');
  } catch {return Object.freeze({state: 'mismatch', blocked: true});}
  if (grant.revoked) return Object.freeze({state: 'revoked', blocked: true});
  if (now >= grant.validUntil) return Object.freeze({state: 'ended', blocked: true, at: grant.validUntil});
  if (now < grant.validFrom) return Object.freeze({state: 'early', blocked: true, at: grant.validFrom});
  const signBy = Math.min(ask.expiresAt, grant.validUntil);
  return Object.freeze({state: 'bound', blocked: false, signBy, until: signBy});
}

export async function readTerms(readGrant, ask, boundary, operator, now) {
  const query = await grantQuery(ask, boundary, operator);
  let grant, timer;
  if (typeof readGrant === 'function') {
    try {
      grant = await Promise.race([Promise.resolve().then(() => readGrant(query)),
        new Promise((_, reject) => {timer = setTimeout(() => reject(new Unknown('Grant read timed out', 'transport')), GRANT_MS);})]);
      // Only null says that there is no grant. Nothing at all is a malformed reply.
      if (grant === undefined) throw new Unknown('Grant reply is missing');
    } catch (error) {
      // An unverified reply is not the same as no reply.
      if (error instanceof Unknown && error.kind !== 'transport') return Object.freeze({state: 'mismatch', blocked: true});
    } finally {clearTimeout(timer);}
  }
  return signingTerms(grant, query, ask, now());
}

// Always names the time zone, because the date can differ between two zones.
export const zonedTime = seconds => new Date(seconds * 1000).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'long'});

// [before the time, time in seconds, after the time]
export function termsWords(terms, ask) {
  return {
    bound: ['Sign by ', terms.signBy, '.'],
    unavailable: ['Sign-by time unavailable. The request ends ', ask.expiresAt, ', but signing can close sooner and this page can’t read when.'],
    none: ['Signing isn’t open for this version of the question.'],
    early: ['Signing opens ', terms.at, '.'],
    ended: ['Signing closed ', terms.at, '. This question needs a new signing window.'],
    revoked: ['Signing was withdrawn for this question.'],
    mismatch: ['UNKNOWN — do not sign. The signing permission could not be matched to this question.']
  }[terms.state];
}
export const recommendationWords = value => ({
  recommended: `Recommended: ${value.option}`,
  none: 'No option is marked as recommended.',
  unavailable: 'Recommendation unavailable. This page could not read one for this version of the question.'
})[value.state];
export function passkeyWords(actions) {
  const names = [actions.includes('choose') && 'a choice', actions.includes('later') && 'Later', actions.includes('comment') && 'Add comment'].filter(Boolean);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0];
  return `Tapping ${list} starts signing with your existing passkey. Nothing is signed until you confirm on your device.`;
}
