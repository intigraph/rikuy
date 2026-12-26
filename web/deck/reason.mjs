export class DeckRefusal extends Error {
  constructor(code, details = {}) {
    super('Signing handoff refused');
    this.code = code; Object.assign(this, details);
  }
}
export function reasonCode(error) {
  if (error?.kind === 'storage-blocked') return 'storage-blocked';
  return error instanceof DeckRefusal ? error.code : error?.kind === 'transport' ? 'unreachable' : 'unverified';
}
export function showReason(status, code, details = {}) {
  const messages = {
    'storage-blocked': 'Close other tabs with this page, then reload',
    none: 'No decision selected — open a decision from the brief.',
    malformed: 'This link is incomplete or damaged — open the decision again from the brief.',
    foreign: "This link isn't for a decision on this Deck — open today's decision from the brief.",
    missing: "This decision isn't available — open today's decision from the brief.",
    superseded: `This link opens version ${details.selectedRevision} — use version ${details.request?.revision} instead.`,
    expired: `This decision expired at ${new Date(details.request?.expiresAt * 1000).toLocaleString()} — open today's decision from the brief.`,
    changed: 'The work behind this decision changed after the link was made — open the decision again from the brief.',
    unreachable: "Can't reach the decision service — try again later.",
    unverified: 'UNKNOWN — do not sign because Deck could not verify this decision.'
  };
  status.setAttribute('data-reason', code);
  status.textContent = code === 'foreign' && typeof details.retired === 'string' ? details.retired : messages[code];
}
