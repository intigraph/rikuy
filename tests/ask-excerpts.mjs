// Evaluate the shipped OPTIONS/REC expressions over synthetic text, so a test
// covers the stored query as well as the card. Only the string functions used
// by those four BINDs exist here; any other one throws.
const functions = {
  CONCAT: (...parts) => parts.join(''),
  COALESCE: (...values) => values.find(value => value !== undefined),
  LCASE: value => value.toLowerCase(),
  CONTAINS: (value, part) => value.includes(part),
  STRBEFORE: (value, part) => value.slice(0, Math.max(0, value.indexOf(part))),
  STRLEN: value => [...value].length,
  SUBSTR: (value, start, length) => [...value].slice(start - 1, start - 1 + length).join(''),
  IF: (test, yes, no) => test ? yes : no
};
export function askExcerpts(template, {desc, notes} = {}) {
  const scope = {desc, notes};
  for (const name of ['text', 'low', 'options', 'rec']) {
    const found = [...template.matchAll(new RegExp(`BIND\\(((?:(?!BIND\\().)+?) AS \\?${name}\\)`, 'g'))];
    if (found.length !== 1) throw Error('Expected one expression for ' + name);
    const names = [...Object.keys(functions), ...Object.keys(scope)];
    scope[name] = new Function(...names, 'return ' + found[0][1].replace(/\?(?=[a-z])/g, ''))(...Object.values(functions), ...Object.values(scope));
  }
  return {options: scope.options, rec: scope.rec};
}
// The stored shape that lost its third choice: a bare heading, dotted letters,
// blank lines and a REC that repeats a letter. All wording is invented.
export const headingAsk = `Plain question: may the sample tests run?

OPTIONS
A. Merge the sample change after its parent lands (recommended).
B. Don't merge; the sample tests then run only by hand.
C. Ask for changes.

REC: A. The change only adds test steps.
Default if unanswered: B (nothing merges).
`;
export const headingLabels = ['Merge the sample change after its parent lands (recommended).', "Don't merge; the sample tests then run only by hand.", 'Ask for changes.'];
