// Pure: turn an Ask's text into the choices a decision card offers.
// Sources, in order: the seed's OPTIONS excerpt, a parenthesized title list,
// then Yes / No only when nothing suggests that a list was supplied. A list that
// is clipped, incomplete or ambiguous offers no choices at all.
// REC marks a choice only by its explicit key or label, never by a word in prose.
// Nothing here reads, writes or signs. Labels are plain text for textContent.
// A choice writer must run these exact bytes on the same excerpts; the shared
// cases are in tests/fixtures/ask-choice-cases.json.

const MAX_CHOICES = 8, MAX_LABEL = 120, MAX_WHY = 200;
const clean = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
const clip = (value, max) => value.length > max ? value.slice(0, max - 1).trimEnd() + '…' : value;
const slug = value => value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'choice';

const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "(1) a (2) b", "1) a 2) b", "(a) x (b) y", "A) x B) y", "A: x B: y", "A. x B. y",
// "A — x B — y". Markers must run in sequence from the first (1, 2, 3 or a, b, c)
// so that ordinary prose such as "(see below)" is not mistaken for a choice list.
// null means that the text is not a marked list; [] means that it cannot be read.
function markedList(text) {
  const pattern = /(?:^|[\s;,|])\(?(\d+|[a-z])(?:(?:\)|:|\.(?=\s))|(\s+—))(?=\s|$)/gi;
  const found = [...text.matchAll(pattern)];
  if (!found.length) return null;
  const [lead] = found, spaced = mark => mark[2] !== undefined, digit = mark => /\d/.test(mark[1]);
  const first = lead[1].toLowerCase();
  if (!['1', 'a'].includes(first) || lead.index !== 0) {
    // "Plan B — go | Plan C — stop" is a separated list with dashes in its labels.
    const inLabels = found.every(mark => spaced(mark) && !/(?:^|[\n|;/])\s*$/.test(text.slice(0, mark.index + 1)));
    const separated = /[|;\n]|\s\/|\/\s/.test(text) || !found.some(mark => /^[1a]$/i.test(mark[1]));
    return inLabels && separated ? null : [];
  }
  // Other punctuation inside a dash-marked label belongs to the label.
  const marks = spaced(lead) ? found.filter(mark => spaced(mark) && digit(mark) === digit(lead)) : found.filter(mark => !spaced(mark));
  const ownLines = marks.slice(1).every(mark => /\n[^\S\n]*$/.test(text.slice(0, mark.index + 1)));
  const list = [];
  for (const [i, mark] of marks.entries()) {
    const key = mark[1].toLowerCase();
    if (key !== nextKey(first, i)) return [];
    const label = text.slice(mark.index + mark[0].length, marks[i + 1]?.index);
    // The next key in another style may be a choice that the label would hide.
    const last = i === marks.length - 1;
    const next = nextKey(lead[1], i + 1);
    if (hasKey(label, next)) return [];
    // "B — Hold C" stops at a key without its label.
    if (last && (ownLines || !digit(lead)) && new RegExp(`${ownLines ? '\\n[^\\S\\n]*' : '\\s'}${escape(next)}\\.?\\s*$`).test(label)) return [];
    list.push({key, label: clean((last ? firstParagraph(label) : label).replace(/(?:[;,|]|\s\/)\s*$/, ''))});
  }
  return list;
}
const nextKey = (first, count) => String.fromCharCode(first.charCodeAt(0) + count);
const hasKey = (text, key) => new RegExp(`(?:^|[\\s;,|(])${escape(key)}(?:\\)|:(?![\\d\\\\])|\\.\\s|\\s*[—–](?!\\d)|\\s+-\\s)`).test(text);
const unmarked = parts => parts.map(label => ({key: null, label: clean(label)}));
// The list ends at "REC:" or at a bare "REC A".
function splitRec(options) {
  const end = options.match(/\b(?:REC|RECOMMENDATION)\s*:/i);
  const bare = options.match(/(?<=^|\s)REC\s+(?=(?:option\s+)?\(?(?:[A-H]|[1-8])\)?(?:$|[\s:.,;—–]))/);
  const at = bare && (!end || bare.index < end.index) ? bare : end;
  return at ? {body: options.slice(0, at.index), rest: options.slice(at.index + at[0].length), bare: at === bare} : {body: options};
}
function fromOptions(options) {
  if (typeof options !== 'string') return [];
  // Both stored reads stop at 280 characters. Without a terminator the
  // last label or another option may be missing at that boundary.
  const {body, rest, bare} = splitRec(options);
  if (rest === undefined && Array.from(options).length >= 280) return [];
  const text = body.trim();
  if (/(?:…|\.{3})$/.test(text)) return [];
  const marked = markedList(text);
  if (marked) {
    // A choice recorded after REC would otherwise be lost without notice.
    const next = marked.length && nextKey(text.match(/[1a]/i)[0], marked.length);
    if (next && rest !== undefined && hasKey(bare ? rest : rest.split('\n').slice(1).map(line => line.trim().slice(0, 4)).join('\n'), next)) return [];
    return marked;
  }
  const lines = text.split(/\r?\n/);
  if (lines.every(line => /^\s*[-*•]\s+/.test(line))) return unmarked(lines.map(line => line.replace(/^\s*[-*•]\s+/, '')));
  const separators = [/\|/, /;/, /\n/].filter(re => re.test(text));
  if (separators.length > 1) return [];
  if (separators.length) {
    if (/\s\/|\/\s/.test(text)) return [];
    return unmarked(text.split(separators[0]));
  }
  if (text.includes('/')) {
    if (text.includes(',') || /:\/\/|\\|\.\w+\b/.test(text)) return [];
    return unmarked(text.split('/'));
  }
  return unmarked(text.split(','));
}
// Avoid interpreting a path, count or "and/or" as a list in a title.
function fromTitle(title) {
  const lists = [], text = clean(title);
  const dashed = value => /(?:^|[\s(])(?:A\s+—\s.*\sB|1\s+—\s.*\s2)\s+—(?:\s|$)/.test(value);
  for (const [, body] of text.matchAll(/\(([^()]*)\)/g)) {
    const compact = body.split('/');
    const namedList = compact.length >= 3 && /\s/.test(body) && compact.every(label => /^\p{L}[\p{L} -]*$/u.test(label.trim()));
    if (namedList || dashed(body) || /\s\/|\/\s|\||\byes\s*[,/]\s*no\b/i.test(body)) lists.push(fromOptions(body));
  }
  // A list outside parentheses, or cut before its closing one, is not Yes / No.
  if (!lists.length && (dashed(text) || /\([^()]*(?:\s\/|\/\s|\||\s—\s)[^()]*$/.test(text))) return [];
  return lists.length > 1 ? [] : lists[0];
}
function usable(list) {
  if (list.length < 2 || list.length > MAX_CHOICES) return false;
  const seen = new Set(['later', 'comment']);
  for (const {label} of list) {
    const folded = label.toLowerCase();
    if (!label || label.length > MAX_LABEL || seen.has(folded)) return false;
    seen.add(folded);
  }
  return true;
}
// The REC text and the last label end at a blank line or at the next recorded field.
export function firstParagraph(value) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\r\n?/g, '\n');
  if (/^[^\S\n]*\n[^\S\n]*\n/.test(text)) return '';
  return text.trim().split(/\n[^\S\n]*\n|\n\s*(?:(?:default|if unanswered|options|expires|reply by|unblocks)\b[^\n:]*:|options\s*(?:\n|$))/i)[0].trim();
}
// An explicit reference is a key or label followed by the end, punctuation or a
// reason: "B", "(2) it…", "option A", "A — because…", "A for now", "Split, because…".
// "A rollback…", "No publication…" and "2 weeks…" are prose, not references.
const REASON = 'because|since|as|for|if|unless|when|while|until';
const KEY_REASON = REASON + '|with|to|after|before|once|now|only|so';
const PRAISE = 'is\\s+(?:safer|preferred|recommended)(?=$|[.,;:—–]|\\s+(?:' + REASON + ')\\b)';
const KEY = /^(?:option\s+)?\(?([a-h]|[1-9])\)?/i;
const keyEnd = new RegExp(`^(?:$|\\s*\\n|[,;—–/]|[.:](?!\\d)|\\s+[—–(+&/-]|\\s+(?:${KEY_REASON}|is|and|or|then)\\b(?!-))`, 'i');
const labelEnd = new RegExp(`^(?:$|\\s*\\n|[,;—–]|[.:](?!\\s*\\d)|\\s+[—–(-]|\\s+(?:${REASON})\\b(?!-)|\\s+${PRAISE})`, 'i');
const labelPattern = label => escape(label).replace(/ /g, '\\s+');
function keyReference(text) {
  const match = text.match(KEY);
  if (!match) return null;
  // "(1) the evidence…" is explicit: its bracket ends the key as a colon would.
  const rest = text.slice(match[0].length), after = match[0].endsWith(')') && /^\s/.test(rest) ? ':' + rest : rest;
  return keyEnd.test(after) ? {key: match[1].toLowerCase(), after} : null;
}
// True when the words after a reference take it back or name a second choice.
function qualified(after, own, choices) {
  const sentence = after.split(/[.!?](?:\s|$)/)[0];
  if (/^\s*[,;—–:]?\s*(?:[/&+]|(?:and|or|then)\b)/i.test(after)) return true;
  if (/^:?\s+is\b/i.test(after) && !new RegExp('^:?\\s+' + PRAISE, 'i').test(after)) return true;
  // "A, not B" supports A; "A — not yet" does not. "No, not yet" still means No.
  const taken = after.replace(/\bnot\s+(?:option\s+)?\(?(?:[A-H]\b|[1-8](?=\)?\s*(?:$|[.,;:])))/g, '');
  if (!/^(?:no|not|never|don['’]t|do not)\b/i.test(own.label) &&
    /^[\s,;:—–(-]*[,;:—–(-]\s*(?:not|never|avoid|reject|do not|don['’]t|no(?=\s*(?:$|[.,;:—–])))(?![\w'’])/i.test(taken)) return true;
  if (/\bnot recommended\b|\brecommend(?:ed)? against\b/i.test(sentence)) return true;
  const other = new RegExp(`(?:[,;/&+—–]|\\b(?:or|and|else|otherwise|then|alternatively))\\s*(?:option\\s+)?\\(?([A-H]|[1-8])\\)?(?=$|\\s*[.,;:)—–]|\\s+(?:${KEY_REASON}|is|otherwise)\\b)`, 'g');
  return [...sentence.matchAll(other)].some(match => match[1].toLowerCase() !== own.key && choices.some(c => c.key === match[1].toLowerCase()));
}
function recommend(rec, choices) {
  const text = firstParagraph(rec), none = {index: -1, why: clean(text)};
  if (!text) return none;
  const reference = choices[0].key === null ? null : keyReference(text);
  if (reference) {
    const {key, after} = reference, index = choices.findIndex(c => c.key === key);
    if (index < 0 || qualified(after, choices[index], choices)) return none;
    // "A — Hold" contradicts itself when Hold is the label of B.
    const named = longestLabel(after.replace(/^[\s:.,;()—–-]+/, ''), choices);
    if (named >= 0 && named !== index) return none;
    return {index, why: clean(after.replace(/^[\s:.,;—–-]+/, ''))};
  }
  const index = longestLabel(text, choices);
  if (index < 0) return none;
  const after = text.slice(text.match(new RegExp('^' + labelPattern(choices[index].label), 'i'))[0].length);
  const sentence = after.split(/[.!?](?:\s|$)/)[0];
  const second = choices.some((c, i) => i !== index && new RegExp('(?:^|\\W)' + labelPattern(c.label) + '(?=$|\\W)', 'i').test(sentence));
  return second || qualified(after, choices[index], choices) ? none : {index, why: none.why};
}
// "Yes, later" is not a reference to "Yes": the longest label at the start decides.
function longestLabel(text, choices) {
  let best = -1, size = 0;
  for (const [i, {label}] of choices.entries()) {
    const match = text.match(new RegExp('^' + labelPattern(label) + '(?=$|\\W)', 'i'));
    if (!match || label.length <= size) continue;
    size = label.length;
    best = /[.!?)]$/.test(label) || labelEnd.test(text.slice(match[0].length)) ? i : -1;
  }
  return best;
}

// The stored reads fill the REC field only from "REC:". A bare "REC A" is read from
// a whole OPTIONS excerpt. If both mark a choice, they must mark the same one.
function recorded(rec, options, list) {
  const {rest, bare} = typeof options === 'string' ? splitRec(options) : {};
  const field = recommend(rec, list);
  if (rest === undefined) return field;
  const inline = recommend(rest, list);
  if (!firstParagraph(rec)) return bare && Array.from(options).length < 280 ? inline : field;
  return field.index >= 0 && inline.index >= 0 && field.index !== inline.index ? {index: -1, why: clean(firstParagraph(rec))} : field;
}

export function askChoices({title = '', options = '', rec = '', default: fallbackDefault = ''} = {}) {
  let source = options === '' ? 'title' : 'options';
  let list = source === 'title' ? fromTitle(title) : fromOptions(options);
  // A REC that names a key refers to a list that this text does not hold.
  if (!list && !keyReference(firstParagraph(rec))) {source = 'fallback'; list = unmarked(['Yes', 'No']);}
  if (!list || !usable(list)) return Object.freeze({source: 'unknown', choices: Object.freeze([]), recommended: null, why: Object.freeze([])});
  const {index, why} = recorded(rec, options, list);
  const choices = list.map((c, i) => Object.freeze({id: `choose-${i + 1}-${slug(c.label)}`, action: 'choose', label: c.label, recommended: i === index}));
  const reasons = [why && (index < 0 ? 'Recommendation: ' : 'Recommended: ') + clip(why, MAX_WHY), clean(fallbackDefault) && 'If unanswered: ' + clip(clean(fallbackDefault), MAX_WHY)].filter(Boolean).slice(0, 2);
  return Object.freeze({
    source,
    choices: Object.freeze([...choices,
      Object.freeze({id: 'later', action: 'later', label: 'Later', recommended: false}),
      Object.freeze({id: 'comment', action: 'comment', label: 'Comment', recommended: false})]),
    recommended: index >= 0 ? choices[index].id : null,
    why: Object.freeze(reasons)
  });
}
