export class DeckRefusal extends Error {
  constructor(code, details = {}) {
    super('Signing handoff refused');
    this.code = code; Object.assign(this, details);
  }
}
export function reasonCode(error) {
  return error instanceof DeckRefusal ? error.code : error?.kind === 'transport' ? 'unreachable' : 'unverified';
}
export function showReason(status, code, details = {}) {
  const messages = {
    none: 'No decision selected · open a decision from the brief.',
    malformed: 'This link is incomplete or damaged. Open the decision again from the brief.',
    foreign: "This link isn't for a decision on this Deck. Open today's decision from the brief.",
    missing: "This decision isn't available. It was withdrawn or not published yet. Open today's decision from the brief.",
    superseded: `This link is for revision ${details.selectedRevision}; revision ${details.request?.revision} is current. Open the current decision.`,
    expired: `This decision expired at ${new Date(details.request?.expiresAt * 1000).toLocaleString()}. Open today's decision from the brief.`,
    changed: 'The work behind this decision changed after the link was made. Open the decision again from the brief.',
    unreachable: "Can't reach the decision service. Nothing was signed. Try again.",
    unverified: 'UNKNOWN · the decision service returned evidence this Deck could not verify. Do not sign.'
  };
  status.setAttribute('data-reason', code);
  status.textContent = code === 'foreign' && typeof details.retired === 'string' ? details.retired : messages[code];
}
