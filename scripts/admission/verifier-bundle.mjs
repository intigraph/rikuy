// Every source file that the staged answer verifier loads, entry point first.
// The program that starts the verifier pins each one by hash, so a new import in
// any of them belongs here, and changes the deployment's pins.
export const VERIFIER_BUNDLE = Object.freeze([
  'scripts/verify-seeds-answer.mjs',
  'scripts/admission/verify-seeds-answer.mjs',
  'web/deck/value.mjs',
  'web/deck/model.mjs',
  'web/deck/evidence.mjs',
  'web/deck/reader.mjs',
  'web/deck/answer-status.mjs',
  'web/deck/settlement.mjs'
]);
