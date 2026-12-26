import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,access,readdir} from 'node:fs/promises';

test('deployment assets omit the synthetic demo entry point and fixture payload',async()=>{
 execFileSync(process.execPath,['scripts/build.mjs']);
 const index=await readFile('dist/index.html','utf8');
 assert.equal(index.includes('./demo.mjs'),false);
 await assert.rejects(access('dist/demo.mjs'));
 await assert.rejects(access('dist/demo-rows.json'));
});

test('online Deck modules publish together with disabled configuration and no test fixtures',async()=>{
 execFileSync(process.execPath,['scripts/build.mjs']);
 for(const name of ['index.html','style.css','app.mjs','config.mjs','value.mjs','model.mjs','evidence.mjs','pending.mjs','sign.mjs','storage.mjs','view.mjs','signing-terms.mjs','ask-choices.mjs']) assert.equal(await readFile('dist/deck/'+name,'utf8'),await readFile('web/deck/'+name,'utf8'));
 assert.match(await readFile('dist/deck/config.mjs','utf8'),/enabled: false/);
 await assert.rejects(access('dist/deck/fixtures'));
 await assert.rejects(access('dist/deck/deck-fixture.mjs'));
});

test('only the shared styles ship from the theme directory, byte for byte',async()=>{
 execFileSync(process.execPath,['scripts/build.mjs']);
 const styles = ['theme.css','tokens.css'];
 assert.deepEqual((await readdir('dist/theme')).sort(),styles);
 for (const name of styles) {
  const source = await readFile('web/theme/'+name);
  for (const dir of ['theme','offline','deck','enroll']) {
   assert.deepEqual(await readFile(`dist/${dir}/${name}`),source);
  }
 }
});

test('enrollment assets are published together and retain the disabled configuration',async()=>{
 execFileSync(process.execPath,['scripts/build.mjs']);
 for(const name of ['index.html','app.mjs','model.mjs','cose.mjs','config.mjs','style.css'])assert.equal(await readFile('dist/enroll/'+name,'utf8'),await readFile('web/enroll/'+name,'utf8'));
 assert.match(await readFile('dist/enroll/config.mjs','utf8'),/enabled:\s*false/);
});

test('Today publishes beside the retained legacy and experimental surfaces with live readers off',async()=>{
 execFileSync(process.execPath,['scripts/build.mjs']);
 assert.match(await readFile('dist/index.html','utf8'),/url=\.\/today\//);
 const today=await readFile('dist/today/index.html','utf8');
 for(const panel of ['Needs you','Recently deferred','Work waiting on stopped agents','Explore'])assert.ok(today.includes(panel),panel);
 for(const name of ['home.mjs','home.css','home-fallback.js','feed.mjs','reader-config.mjs'])assert.equal(await readFile('dist/today/'+name,'utf8'),await readFile('web/today/'+name,'utf8'));
 assert.match(await readFile('dist/today/reader-config.mjs','utf8'),/enabled=false/);
 assert.match(await readFile('dist/today/home.mjs','utf8'),/readerConfig.enabled===true\?main\(\)/);
 assert.match(today,/id="tab-metrics"/);
 for(const name of ['app.mjs','model.mjs','view.mjs','reader.mjs','config.mjs','style.css'])assert.equal(await readFile('dist/today/metrics/'+name,'utf8'),await readFile('web/today/metrics/'+name,'utf8'));
 assert.match(await readFile('dist/today/metrics/config.mjs','utf8'),/enabled=false/);
 await access('dist/legacy/index.html');
 assert.equal(JSON.parse(await readFile('dist/today/changes/admission.json','utf8')).enabled,false);
 await assert.rejects(access('dist/today/home-model.test.mjs'));
 assert.equal(JSON.parse(await readFile('dist/source.json','utf8')).project,'rikuy');
});

test('the demo root serves the brief with the synthetic rows entry point, not the Today redirect',async()=>{
 execFileSync(process.execPath,['scripts/build.mjs']);
 const {spawn}=await import('node:child_process');
 // Port 0 lets the kernel pick a free port. A guessed port can already belong to
 // another test file or browser running at the same time.
 const child=spawn(process.execPath,['scripts/demo.mjs'],{env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit']});
 try{
  const origin=await new Promise((done,fail)=>{
   let text='';
   child.stdout.setEncoding('utf8').on('data',chunk=>{text+=chunk;const found=/^Rikuy demo: (http:\/\/127\.0\.0\.1:[1-9]\d*)$/m.exec(text.slice(0,text.lastIndexOf('\n')+1));if(found)done(found[1]);});
   child.once('error',fail);child.once('exit',()=>fail(Error('demo exited early')));
  });
  const page=await (await fetch(`${origin}/`)).text();
  assert.ok(page.includes('id="demo"'),'brief page with the demo status line');
  assert.ok(page.includes('<script type="module" src="./demo.mjs"></script>'),'demo entry point injected');
  assert.equal(page.includes('http-equiv="refresh"'),false);
  assert.equal((await (await fetch(`${origin}/demo-rows.json`)).json()).length,3);
  assert.match(await (await fetch(`${origin}/today/`)).text(),/Needs you/);
 }finally{child.kill();}
});

function references(path, file) {
  if (path.endsWith('.webmanifest')) {
    const {start_url, icons} = JSON.parse(file);
    return [start_url, ...icons.map(icon => icon.src)];
  }
  const pattern = path.endsWith('.html') ? /\b(?:src|href)\s*=\s*["']([^"']+)["']/gi
    : path.endsWith('.css') ? /(?:@import\s+["']|url\(\s*["']?)([^"')\s]+)/gi
    : /\b(?:from\s*|import\s*\(?\s*)["']([^"']+)["']/g;
  // Prose in a line comment is not an import.
  if (path.endsWith('.mjs')) file = file.replace(/^\s*\/\/.*$/gm, '');
  return Array.from(file.matchAll(pattern), match => match[1]);
}

test('Deck, enrollment and offline assets stay within their served paths', async () => {
  execFileSync(process.execPath, ['scripts/build.mjs']);
  const origin = 'https://example.test';
  for (const page of ['deck', 'enroll', 'offline']) {
    // Offline shares its host with Today and lazy-loads its privacy module.
    const served = page === 'offline'
      ? /^\/(offline\/|today\/[\w-]+\.mjs$|(?:knowledge\/)?index\.html$)/
      : /^\/(deck|enroll)\//;
    const pending = new Set([`/${page}/index.html`]);
    for (const path of pending) {
      const file = await readFile('dist' + path, 'utf8');
      for (const ref of references(path, file)) {
        if (ref.startsWith('#') || ref.startsWith('data:')) continue;
        const url = new URL(ref, origin + path);
        const target = decodeURIComponent(url.pathname);
        const context = path + ' loads ' + ref;
        assert.equal(url.origin, origin, context);
        assert.match(target, served, context);
        assert.ok(!target.split('/').includes('..'), context);
        await access('dist' + target);
        if (/\.(?:css|m?js|webmanifest)$/.test(target)) pending.add(target);
      }
    }
  }
});
