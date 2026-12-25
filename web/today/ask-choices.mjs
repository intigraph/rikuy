// The parser lives beside the Deck, because the signing origin serves only /deck/.
// A choice writer that copies its bytes must copy ../deck/ask-choices.mjs.
export * from '../deck/ask-choices.mjs';
