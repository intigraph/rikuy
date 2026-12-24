import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const read=name=>readFileSync(resolve(import.meta.dirname,'../web/theme',name),'utf8');
const strip=css=>css.replace(/\/\*[\s\S]*?\*\//g,'');
const files={tokens:strip(read('tokens.css')),alt:strip(read('tokens-alt.css')),theme:strip(read('theme.css'))};
const json=JSON.parse(read('tokens.json'));

// Split on a separator that is outside every bracket and string.
function split(text,separator){
  const parts=[];let depth=0,quote='',part='';
  for(const c of text){
    if(quote){if(c===quote)quote='';}
    else if(c==='"'||c==="'")quote=c;
    else if('(['.includes(c))depth++;
    else if(')]'.includes(c))depth--;
    if(c===separator&&!depth&&!quote){parts.push(part);part='';}else part+=c;
  }
  return [...parts,part].map(p=>p.trim()).filter(Boolean);
}
// Flat list of {selector, media, declarations}; keyframe steps are left out.
function rules(css,media=''){
  const found=[];let at=0;
  while(at<css.length){
    const open=css.indexOf('{',at);if(open<0)break;
    const head=css.slice(at,open).replace(/@import[^;]*;/g,'').trim();
    let depth=1,end=open+1;for(;depth;end++){assert.ok(end<css.length,`unclosed block: ${head}`);if(css[end]==='{')depth++;if(css[end]==='}')depth--;}
    const body=css.slice(open+1,end-1);at=end;
    if(head.startsWith('@media'))found.push(...rules(body,head));
    else if(head.startsWith('@keyframes'))found.push({keyframes:head,media,selector:'',declarations:[]});
    else{assert.ok(!head.startsWith('@'),`unexpected at-rule ${head}`);found.push({selector:head,media,declarations:split(body,';').map(d=>{const i=d.indexOf(':');return [d.slice(0,i).trim(),d.slice(i+1).trim()];})});}
  }
  return found;
}
const theme=rules(files.theme),styled=theme.filter(r=>!r.keyframes);
const tokensOf=css=>{const all=rules(css);assert.deepEqual(all.map(r=>r.selector),[':root']);return Object.fromEntries(all[0].declarations.map(([k,v])=>[k.replace(/^--/,''),v]));};
const base=tokensOf(files.tokens),alt=tokensOf(files.alt);
const palettes={console:base,alt:{...base,...alt}};
const surfaces=['c-field','c-panel','c-hatch'],inks=['c-cord','c-dim','c-live','c-ask','c-fail','c-quiet'];
const chart=Object.keys(base).filter(n=>n.startsWith('c-chart-'));
const states=['ready','waiting','failed','stale','unknown'];

const channels=hex=>[1,3,5].map(i=>{const c=parseInt(hex.slice(i,i+2),16)/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;});
const luminance=hex=>{const [r,g,b]=channels(hex);return .2126*r+.7152*g+.0722*b;};
const ratio=(a,b)=>{const [x,y]=[luminance(a),luminance(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05);};
function check(palette,ink,surface,minimum,where){
  const p=palettes[palette];assert.ok(p[ink]&&p[surface],`${ink} or ${surface} is not a token (${where})`);
  const r=ratio(p[ink],p[surface]);assert.ok(r>=minimum,`${palette}: ${ink} on ${surface} is ${r.toFixed(2)}:1, needs ${minimum}:1 (${where})`);
}

test('tokens.json holds exactly the CSS tokens of both palettes',()=>{
  assert.deepEqual(Object.fromEntries(Object.entries(json.tokens).map(([k,t])=>[k,t.value])),base);
  assert.deepEqual(json.palettes,{alt});
  for(const [name,token] of Object.entries(json.tokens)){
    assert.ok(token.use,`${name} says what it is for`);
    assert.equal(token.type==='color',name.startsWith('c-'),`${name} type`);
  }
});

test('the console token names and values are kept',()=>{
  const consoleTokens=tokensOf(strip(readFileSync(resolve(import.meta.dirname,'../web/console/tokens.css'),'utf8')));
  for(const [name,value] of Object.entries(consoleTokens))assert.equal(base[name],value,name);
});

test('the second palette changes every colour and nothing but colour',()=>{
  const colours=Object.keys(base).filter(n=>n.startsWith('c-'));
  assert.deepEqual(Object.keys(alt).sort(),[...colours,'color-scheme'].sort());
  for(const name of colours){assert.match(alt[name],/^#[0-9a-f]{6}$/);assert.notEqual(alt[name],base[name],name);}
});

test('every ink is AA on every surface in both palettes',()=>{
  for(const palette of Object.keys(palettes)){
    for(const ink of inks)for(const surface of surfaces){
      if(ink==='c-fail'&&surface==='c-hatch')continue; // Not used: see the next test.
      check(palette,ink,surface,4.5,'text');
    }
    // Text on a filled rail, choice or confirm button, and component edges.
    for(const fill of ['c-cord','c-live','c-ask','c-fail','c-quiet'])check(palette,'c-field',fill,4.5,'text on a fill');
    for(const edge of ['c-dim','c-ask',...chart])for(const surface of ['c-field','c-panel'])check(palette,edge,surface,3,'edge or mark');
  }
});

test('a status brings its own surface, so coral never sits on a hatch',()=>{
  const status=styled.find(r=>r.selector==='.rk-status');
  assert.ok(status.declarations.some(([k,v])=>k==='background'&&v==='var(--c-panel)'));
  for(const {selector,declarations} of styled){
    const hatched=declarations.some(([k,v])=>k==='background'&&/--(rk|c)-hatch/.test(v));
    if(!hatched)continue;
    assert.doesNotMatch(selector,/data-state="failed"/);
    assert.ok(!declarations.some(([k,v])=>k==='color'&&v.includes('--c-fail')),selector);
  }
});

test('each state sets its own tone, and tone pairs written in one rule are AA',()=>{
  const tone={};
  for(const {selector,declarations} of styled)for(const [k,v] of declarations)if(k==='--rk-tone'){
    const state=/data-state="([a-z]+)"/.exec(selector)?.[1];
    if(state)tone[state]=/var\(--(c-[a-z]+)\)/.exec(v)[1];
  }
  assert.deepEqual(tone,{ready:'c-live',waiting:'c-ask',failed:'c-fail',stale:'c-quiet',unknown:'c-dim'});
  let pairs=0;
  for(const {selector,declarations,media} of styled){
    if(media.includes('forced-colors'))continue;
    const get=k=>declarations.find(d=>d[0]===k)?.[1];
    const ink=/^var\(--(c-[\w-]+)\)$/.exec(get('color')??'')?.[1],surface=/var\(--(c-[\w-]+)\)$/.exec(get('background')??'')?.[1];
    if(!ink||!surface)continue;
    pairs++;for(const palette of Object.keys(palettes))check(palette,ink,surface,4.5,selector);
  }
  assert.ok(pairs>=8,`only ${pairs} written pairs found`);
});

test('colours come from tokens, and every token is used',()=>{
  for(const {selector,declarations,media} of styled)for(const [property,value] of declarations){
    const where=`${selector} ${property}`;
    if(property==='content')continue;
    assert.doesNotMatch(value,/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch|lab|color)a?\(/i,where);
    if(/^(color|fill|stroke|border.*color|accent-color)$/.test(property)&&!media.includes('forced-colors'))
      assert.match(value,/^(var\(--(c|rk)-[\w-]+\)|currentColor|inherit|transparent|none)$/,where);
    for(const [,name] of value.matchAll(/var\(--([\w-]+)/g))if(!name.startsWith('rk-'))assert.ok(name in base,`${where} uses unknown token ${name}`);
  }
  for(const name of Object.keys(base))if(name!=='color-scheme')assert.ok(files.theme.includes(`var(--${name})`),`${name} is unused`);
});

test('chart colours stay apart from each other and from states, also for colour-blind readers',()=>{
  const machado={
    protan:[[.152286,1.052583,-.204868],[.114503,.786281,.099216],[-.003882,-.048116,1.051998]],
    deutan:[[.367322,.860646,-.227968],[.280085,.672501,.047413],[-.01182,.04294,.968881]],
  };
  const lab=(hex,kind)=>{
    let rgb=channels(hex);if(kind)rgb=machado[kind].map(row=>Math.min(1,Math.max(0,row.reduce((s,w,i)=>s+w*rgb[i],0))));
    const [r,g,b]=rgb,l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
    return [.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s];
  };
  const distance=(a,b,kind)=>{const [x,y]=[lab(a,kind),lab(b,kind)];return 100*Math.hypot(...x.map((v,i)=>v-y[i]));};
  assert.equal(chart.length,5);
  for(const [palette,p] of Object.entries(palettes)){
    chart.forEach((a,i)=>{
      for(const b of chart.slice(i+1)){
        assert.ok(distance(p[a],p[b])>=15,`${palette}: ${a} and ${b} look alike`);
        for(const kind of Object.keys(machado))assert.ok(distance(p[a],p[b],kind)>=8,`${palette}: ${a} and ${b} look alike (${kind})`);
      }
      for(const state of ['c-live','c-ask','c-fail','c-quiet'])assert.ok(distance(p[a],p[state])>=12,`${palette}: ${a} looks like ${state}`);
    });
  }
});

test('every selector starts at an rk- class, with no page, id or bare element',()=>{
  // Alternatives of the leftmost compound, opening a leading :where() or :is().
  const starts=selector=>split(selector,',').flatMap(one=>{
    const head=split(one.replace(/\s*[>+~]\s*/g,' '),' ')[0];
    const wrapped=/^:(?:where|is)\((.*?)\)(?=$|[[:.])/.exec(head);
    return wrapped?starts(wrapped[1]):[head];
  });
  for(const {selector} of styled){
    for(const start of starts(selector))assert.match(start,/^[a-z]*(\.rk-[a-z]+|\[class(\^="| ?\*=" )rk-"\])/,selector);
    assert.doesNotMatch(selector.replace(/"[^"]*"/g,''),/#|\*(?!=)(?!\))/,selector);
    for(const [,name] of selector.matchAll(/\.([a-z][\w-]*)/gi))assert.match(name,/^rk-/,selector);
  }
});

test('nothing loads from a network and nothing needs a script',()=>{
  assert.deepEqual([...files.theme.matchAll(/@import[^;]*;/g)].map(m=>m[0]),['@import "./tokens.css";']);
  for(const [name,css] of Object.entries(files)){
    assert.doesNotMatch(css,/url\(|https?:|\/\/|@font-face|image-set|expression\(/i,name);
    if(name!=='theme')assert.doesNotMatch(css,/@import/,name);
  }
  assert.doesNotMatch(read('tokens.json')+read('README.md'),/https?:|<script/i);
  assert.match(base.display,/^"Saira Extra Condensed",.*sans-serif$/);
  assert.match(base.body,/^"Saira",.*system-ui,sans-serif$/);
});

test('every contracted part, state and choice mark is styled and documented',()=>{
  const readme=read('README.md'),selectors=styled.map(r=>r.selector).join('\n');
  for(const part of ['frame','cord','elbow','rail','panel','metric','ask','choice','sheet','tabs','table','chart','status']){
    assert.match(selectors,new RegExp(`\\.rk-${part}(?![\\w-])`),part);
    assert.match(readme,new RegExp(`class="[^"]*\\brk-${part}\\b`),`${part} example`);
  }
  for(const [,classes] of readme.matchAll(/class="([^"]*)"/g))for(const name of classes.split(' '))assert.ok(selectors.includes(`.${name}`),`README uses ${name}`);
  for(const state of states){assert.ok(selectors.includes(`.rk-status[data-state="${state}"]:empty::after`),`${state} has a word`);assert.ok(readme.includes(`| \`${state}\` |`),state);}
  const rule=(part,property)=>styled.find(r=>r.selector===part)?.declarations.find(d=>d[0]===property)?.[1];
  assert.match(rule('.rk-choice[data-recommended="true"]','border-left'),/8px solid var\(--c-ask\)/);
  assert.equal(rule('.rk-choice[data-recommended="true"]','background'),undefined);
  assert.equal(rule('.rk-choice:is([aria-pressed="true"],:has(:checked))','background'),'var(--c-cord)');
  assert.equal(rule('.rk-metric[data-state="unknown"]','background'),'var(--rk-hatch)');
});

test('controls are 48px, focus is visible and motion is opt-in',()=>{
  assert.equal(base.control,'48px');
  for(const part of ['.rk-choice','.rk-tabs>:is(a,button)']){
    const height=styled.find(r=>r.selector===part).declarations.find(d=>d[0]==='min-height');
    assert.equal(height?.[1],'var(--control)',part);
  }
  for(const {selector,declarations} of styled)for(const [k,v] of declarations){
    if(k==='min-height'&&/\.rk-(choice|tabs)/.test(selector))assert.ok(v==='var(--control)'||parseFloat(v)>=48,selector);
    if(k==='outline'&&v==='none')assert.equal(selector,'.rk-choice input:focus-visible'); // Its label takes the ring.
  }
  assert.ok(styled.some(r=>r.selector.includes(':focus-visible')&&r.declarations.some(([k,v])=>k==='outline'&&v==='3px solid var(--c-ask)')));
  for(const {selector,media,declarations} of styled)for(const [k] of declarations)
    if(/^(animation|transition)/.test(k))assert.match(media,/prefers-reduced-motion:no-preference/,selector);
  assert.ok(styled.some(r=>r.media.includes('max-width:600px')&&r.selector==='.rk-frame'));
});
