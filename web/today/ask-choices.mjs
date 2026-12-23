// Pure: turn an Ask's text into the choices a decision card offers.
// Sources, in order: the seed's OPTIONS excerpt, a parenthesized title list,
// then Yes / No only when no list was supplied. A REC
// excerpt marks at most one choice; an ambiguous REC marks none.
// Nothing here reads, writes or signs. Labels are plain text for textContent.

const MAX_CHOICES = 8, MAX_LABEL = 120, MAX_WHY = 200;
const clean = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
const clip = (value, max) => value.length > max ? value.slice(0, max - 1).trimEnd() + '…' : value;
const slug = value => value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'choice';

// "(1) a (2) b", "1) a 2) b", "(a) x (b) y", "A) x B) y", "A: x B: y", "A. x B. y".
// Markers must run in sequence from the first (1, 2, 3 or a, b, c) so that
// ordinary prose such as "(see below)" is not mistaken for a choice list.
function markedList(text) {
  const pattern = /(?:^|[\s;,])\(?(\d+|[a-z])(?:\)|:|\.(?=\s))(?=\s|$)/gi;
  const marks = [...text.matchAll(pattern)];
  if (!marks.length) return null;
  const first = marks[0][1].toLowerCase();
  if (!['1', 'a'].includes(first) || marks[0].index !== 0) return [];
  const list = [];
  for (const [i, mark] of marks.entries()) {
    const key = mark[1].toLowerCase();
    if (key !== String.fromCharCode(first.charCodeAt(0) + i)) return [];
    const label = text.slice(mark.index + mark[0].length, marks[i + 1]?.index);
    list.push({key, label: clean(label.replace(/[;,]\s*$/, ''))});
  }
  return list;
}
const unmarked = parts => parts.map(label => ({key: null, label: clean(label)}));
function fromOptions(options) {
  if (typeof options !== 'string') return [];
  // Both stored reads stop at 280 characters. Without a terminator the
  // last label or another option may be missing at that boundary.
  const [body, rest] = options.split(/\b(?:REC|RECOMMENDATION)\s*:/i);
  if (rest === undefined && Array.from(options).length >= 280) return [];
  const text = body.trim();
  const marked = markedList(clean(text));
  if (marked) return marked;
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
  const lists = [];
  for (const [, body] of clean(title).matchAll(/\(([^()]*)\)/g)) {
    const compact = body.split('/');
    const namedList = compact.length >= 3 && /\s/.test(body) && compact.every(label => /^\p{L}[\p{L} -]*$/u.test(label.trim()));
    if (namedList || /\s\/|\/\s|\||\byes\s*[,/]\s*no\b/i.test(body)) lists.push(fromOptions(body));
  }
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
// REC forms: "B", "(2)", "option A", "A — because…", or the start of a label.
function recommend(rec, choices) {
  const text = clean(rec);
  if (!text) return {index: -1, why: ''};
  const marker = text.match(/^(?:option\s+)?\(?([1-8]|[A-Ha-h])\)?(?=$|[\s:.,;)—–-])/i);
  let hits = [], keyed = false;
  if (marker) {
    const key = marker[1].toLowerCase();
    hits = choices.flatMap((c, i) => c.key === key ? [i] : []);
    if (!hits.length && /^[1-8]$/.test(key) && Number(key) <= choices.length && choices.every(c => c.key === null)) hits = [Number(key) - 1];
    keyed = hits.length > 0;
  }
  const low = text.toLowerCase(), escape = v => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!hits.length) hits = choices.flatMap((c, i) => new RegExp('(?:^|\\W)' + escape(c.label.toLowerCase()) + '(?=$|\\W)').test(low) ? [i] : []);
  // A label contained in another mentioned label ("Yes" in "Yes, later") is not
  // a separate mention. Two independent mentions are ambiguous: mark none.
  hits = hits.filter(i => !hits.some(j => j !== i && choices[j].label.toLowerCase().includes(choices[i].label.toLowerCase())));
  const why = !keyed ? text : clean(text.replace(/^(?:option\s+)?\(?[1-8A-Ha-h]\)?(?=$|[\s:.,;)—–-])/i, '').replace(/^[\s:.,;—–-]+/, ''));
  return {index: hits.length === 1 ? hits[0] : -1, why};
}

export function askChoices({title = '', options = '', rec = '', default: fallbackDefault = ''} = {}) {
  let source = options === '' ? 'title' : 'options';
  let list = source === 'title' ? fromTitle(title) : fromOptions(options);
  if (!list) {source = 'fallback'; list = unmarked(['Yes', 'No']);}
  if (!usable(list)) return Object.freeze({source: 'unknown', choices: Object.freeze([]), recommended: null, why: Object.freeze([])});
  const {index, why} = recommend(rec, list);
  const choices = list.map((c, i) => Object.freeze({id: `choose-${i + 1}-${slug(c.label)}`, action: 'choose', label: c.label, recommended: i === index}));
  const reasons = [why && 'Recommended: ' + clip(why, MAX_WHY), clean(fallbackDefault) && 'If unanswered: ' + clip(clean(fallbackDefault), MAX_WHY)].filter(Boolean).slice(0, 2);
  return Object.freeze({
    source,
    choices: Object.freeze([...choices,
      Object.freeze({id: 'later', action: 'later', label: 'Later', recommended: false}),
      Object.freeze({id: 'comment', action: 'comment', label: 'Comment', recommended: false})]),
    recommended: index >= 0 ? choices[index].id : null,
    why: Object.freeze(reasons)
  });
}
