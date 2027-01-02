// A small bottom-up SPARQL evaluator for offline tests. It follows the SPARQL
// 1.1 algebra literally and never optimizes, so it can judge whether a rewrite
// keeps the answer. It covers only what the watch query and its rewrites use:
// basic graph patterns, FILTER with && <= >=, OPTIONAL, nested groups,
// sub-SELECT, ORDER BY and LIMIT. Anything else throws.
//
// Terms are N-Triples strings. A quad is [s,p,o] in the default graph, or
// [s,p,o,g] in a named one. Only the default graph is ever matched.
const XSD = 'http://www.w3.org/2001/XMLSchema#', RDF_TYPE = '<http://www.w3.org/1999/02/22-rdf-syntax-ns#type>';
const TOKEN = /\s*(<[^<>\s]*>|"[^"\\]*"(?:\^\^<[^<>\s]*>)?|'((?:[^'\\]|\\['\\])*)'(\^\^<[^<>\s]*>)?|\?\w+|&&|<=|>=|[A-Za-z][\w-]*:[\w-]*|\w+|[{}().;*])/y;
// 'x' and "x" are the same term; N-Triples writes it with double quotes.
const ntriples = (value, datatype = '') => `"${value.replace(/\\(['\\])/g, '$1').replace(/["\\]/g, '\\$&')}"${datatype}`;

function tokenize(text) {
  const out = [];
  TOKEN.lastIndex = 0;
  while (text.slice(TOKEN.lastIndex).trim()) {
    const at = TOKEN.lastIndex, match = TOKEN.exec(text);
    if (!match) throw Error(`Unsupported SPARQL at: ${text.slice(at, at + 40)}`);
    out.push(match[2] === undefined ? match[1] : ntriples(match[2], match[3]));
  }
  return out;
}

export function parse(text) {
  const tokens = tokenize(text), prefixes = {};
  let i = 0;
  const peek = () => tokens[i];
  const take = expected => {
    const token = tokens[i++];
    if (token === undefined || (expected && token !== expected)) throw Error(`Expected ${expected ?? 'a token'}, got ${token}`);
    return token;
  };
  const term = () => {
    const token = take();
    if (/^[?<"]/.test(token)) return token;
    if (token === 'a') return RDF_TYPE;
    const [prefix, local] = token.split(':');
    if (local === undefined || !(prefix in prefixes)) throw Error(`Unknown term ${token}`);
    return `<${prefixes[prefix]}${local}>`;
  };
  const condition = () => {
    take('(');
    const all = [];
    do {
      const left = term(), op = take();
      if (op !== '>=' && op !== '<=') throw Error(`Unsupported operator ${op}`);
      all.push({left, op, right: term()});
    } while (peek() === '&&' && take());
    take(')');
    return all;
  };
  const select = () => {
    take('SELECT');
    const vars = [], order = [];
    while (peek().startsWith('?')) vars.push(take());
    if (!vars.length) throw Error('Explicit projection required');
    take('WHERE');
    const pattern = group();
    if (peek() === 'ORDER') {
      take(); take('BY');
      for (;;) {
        if (peek() === 'DESC') { take(); take('('); order.push({key: take(), sign: -1}); take(')'); }
        else if (peek()?.startsWith('?')) order.push({key: take(), sign: 1});
        else break;
      }
    }
    let limit = Infinity;
    if (peek() === 'LIMIT') { take(); limit = Number(take()); }
    return {op: 'select', vars, pattern, order, limit};
  };
  // SPARQL 1.1 section 18.2.2: a group's filters apply to the whole group,
  // wherever they are written, and an OPTIONAL's own filter is its condition.
  const group = () => {
    take('{');
    let node = {op: 'bgp', triples: []};
    const filters = [];
    const join = right => { node = {op: 'join', left: node, right}; };
    if (peek() === 'SELECT') node = select();
    else while (peek() !== '}') {
      if (peek() === '.') take();
      else if (peek() === 'FILTER') { take(); filters.push(...condition()); }
      else if (peek() === 'OPTIONAL') {
        take();
        const right = group();
        node = right.op === 'filter' ? {op: 'left', left: node, right: right.inner, on: right.on} : {op: 'left', left: node, right, on: []};
      } else if (peek() === '{') join(group());
      else {
        const s = term(), triples = [];
        do triples.push([s, term(), term()]); while (peek() === ';' && take());
        if (node.op === 'bgp') node.triples.push(...triples); else join({op: 'bgp', triples});
      }
    }
    take('}');
    return filters.length ? {op: 'filter', on: filters, inner: node} : node;
  };
  while (peek() === 'PREFIX') { take(); const name = take().replace(/:$/, ''); prefixes[name] = take().slice(1, -1); }
  const query = select();
  if (i !== tokens.length) throw Error(`Trailing SPARQL: ${peek()}`);
  return query;
}

const instant = term => {
  const match = /^"([^"]*)"\^\^<(.*)>$/.exec(term ?? '');
  const value = match?.[2] === XSD + 'dateTime' ? Date.parse(match[1]) : NaN;
  return Number.isNaN(value) ? null : value;
};
const bind = (row, term) => term.startsWith('?') ? row[term] : term;
// An unbound or non-dateTime operand is a type error, which drops the row.
const holds = (conditions, row) => conditions.every(({left, op, right}) => {
  const a = instant(bind(row, left)), b = instant(bind(row, right));
  return a !== null && b !== null && (op === '>=' ? a >= b : a <= b);
});
const merge = (a, b) => Object.keys(b).every(k => !(k in a) || a[k] === b[k]) ? {...a, ...b} : null;
const compare = (a, b) => {
  if (a === undefined || b === undefined) return (a !== undefined) - (b !== undefined);
  const x = instant(a), y = instant(b);
  if (x !== null && y !== null) return x - y;
  return a < b ? -1 : a > b ? 1 : 0;
};

function evaluate(node, triples) {
  if (node.op === 'bgp') return node.triples.reduce((rows, pattern) => rows.flatMap(row => triples.flatMap(triple => {
    const next = {...row};
    for (let k = 0; k < 3; k++) {
      const want = bind(next, pattern[k]);
      if (want === undefined) next[pattern[k]] = triple[k]; else if (want !== triple[k]) return [];
    }
    return [next];
  })), [{}]);
  if (node.op === 'filter') return evaluate(node.inner, triples).filter(row => holds(node.on, row));
  if (node.op === 'select') {
    const rows = evaluate(node.pattern, triples);
    rows.sort((a, b) => { for (const {key, sign} of node.order) { const c = sign * compare(a[key], b[key]); if (c) return c; } return 0; });
    return rows.slice(0, node.limit).map(row => Object.fromEntries(node.vars.filter(v => v in row).map(v => [v, row[v]])));
  }
  const left = evaluate(node.left, triples), right = evaluate(node.right, triples);
  if (node.op === 'join') return left.flatMap(a => right.map(b => merge(a, b)).filter(Boolean));
  return left.flatMap(a => {
    const matched = right.map(b => merge(a, b)).filter(row => row && holds(node.on, row));
    return matched.length ? matched : [a];
  });
}

const plain = term => term.startsWith('<') ? term.slice(1, -1) : /^"([^"]*)"/.exec(term)[1];

/** Rows as the named-query endpoint returns them: plain strings, unbound keys absent. */
export function run(sparql, quads) {
  const seen = new Set(), triples = [];
  for (const [s, p, o, g] of quads) {
    const key = `${s} ${p} ${o}`;
    if (g === undefined && !seen.has(key)) { seen.add(key); triples.push([s, p, o]); }
  }
  return evaluate(parse(sparql), triples).map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k.slice(1), plain(v)])));
}
