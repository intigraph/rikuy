import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync,symlinkSync,utimesSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {archiveName,buildRelease,compose,encodeArchive,readSource,releaseName,rollbackTarget,verifyFiles,verifyLock,verifyRelease} from '../scripts/package-theme.mjs';

const script=resolve(import.meta.dirname,'../scripts/package-theme.mjs'),realTheme=resolve(import.meta.dirname,'../web/theme');
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
// Synthetic package: made-up values and fake font bytes, not a real theme.
const PLAIN={
  'tokens.css':':root{--c-example:#123456}\n',
  'tokens.json':'{"tokens":{"c-example":"#123456"}}\n',
  'tokens-alt.css':':root{--c-example:#fedcba}\n',
  'theme.css':'@import "./tokens.css";\n/* it\'s url(anything) in a comment */\n.rk-panel{color:var(--c-example);content:"plain text"}\n',
};
const FONTS={
  'fonts.css':'@font-face{font-family:"Example";src:local("Example"),url("./fonts/Example.woff2") format("woff2")}\n',
  'fonts/Example.woff2':'wOF2 synthetic bytes, not a font',
  'fonts/LICENSE.txt':'Synthetic licence text for a test.\n',
};
function scratch(t){
  const root=mkdtempSync(join(tmpdir(),'theme-release-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return root;
}
function write(directory,files){
  for(const [path,value] of Object.entries(files)){mkdirSync(dirname(join(directory,path)),{recursive:true});writeFileSync(join(directory,path),value);}
  return directory;
}
const asMap=files=>new Map(Object.entries(files).map(([path,value])=>[path,Buffer.from(value)]));
const pinOf=release=>({version:release.manifest.version,bundle:release.manifest.bundle});
function setup(t,files=PLAIN,version='1.0.0'){
  const root=scratch(t),source=write(join(root,'source'),files),out=join(root,'out');
  const built=buildRelease({source,out,version});
  return {root,source,out,...built,pin:pinOf(built.release)};
}
const run=(...args)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8'});

test('a release has version and digest in its path, exact lengths and hashes, and ordered styles',t=>{
  const {directory,archive,pin,archiveSha256}=setup(t,{...PLAIN,...FONTS});
  const manifest=JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8'));
  assert.equal(basename(directory),`1.0.0-${manifest.bundle.slice(0,12)}`);
  assert.equal(basename(archive),`rikuy-theme-1.0.0-${manifest.bundle.slice(0,12)}.tar`);
  assert.deepEqual(manifest.styles,['fonts.css','tokens.css','theme.css']);
  const paths=manifest.files.map(file=>file.path);
  assert.deepEqual(paths,['fonts.css','fonts/Example.woff2','fonts/LICENSE.txt','theme.css','tokens-alt.css','tokens.css','tokens.json']);
  for(const file of manifest.files){
    const bytes=readFileSync(join(directory,file.path));
    assert.deepEqual([file.bytes,file.sha256],[bytes.length,sha256(bytes)],file.path);
  }
  // The digest rule from the document, written out here instead of imported.
  const canonical='{"files":['+manifest.files.map(f=>`{"bytes":${f.bytes},"path":"${f.path}","sha256":"${f.sha256}"}`).join(',')+'],"styles":["fonts.css","tokens.css","theme.css"]}';
  assert.equal(manifest.bundle,sha256(canonical));
  assert.equal(archiveSha256,sha256(readFileSync(archive)));
  assert.equal(verifyRelease(directory,pin).name,basename(directory));
  assert.equal(verifyRelease(archive,pin).name,basename(directory));
});

test('the same source gives the same bytes from another folder, at another time, in another write order',t=>{
  const first=setup(t),root=scratch(t);
  const source=write(join(root,'elsewhere'),Object.fromEntries(Object.entries(PLAIN).reverse()));
  for(const name of Object.keys(PLAIN))utimesSync(join(source,name),1e9,1e9);
  const second=buildRelease({source,out:join(root,'out'),version:'1.0.0'});
  assert.deepEqual(readFileSync(second.archive),readFileSync(first.archive));
  assert.deepEqual(readFileSync(join(second.directory,'manifest.json')),readFileSync(join(first.directory,'manifest.json')));
  // Repeating a build keeps the release that is there and leaves no work files.
  buildRelease({source:first.source,out:first.out,version:'1.0.0'});
  assert.deepEqual(readdirSync(first.out).sort(),[basename(first.directory),basename(first.archive)].sort());
});

test('a standard tar unpacks the archive to the same directory',t=>{
  const {root,archive,directory,pin}=setup(t,{...PLAIN,...FONTS}),to=join(root,'unpacked');
  mkdirSync(to);
  execFileSync('tar',['-xf',archive,'-C',to]);
  assert.deepEqual(readdirSync(to),[basename(directory)]);
  verifyRelease(join(to,basename(directory)),pin);
});

test('changed bytes get a fresh path, and one version never has two contents',t=>{
  const {source,out,directory}=setup(t),before=readFileSync(join(directory,'tokens.css'));
  writeFileSync(join(source,'tokens.css'),':root{--c-example:#abcdef}\n');
  assert.throws(()=>buildRelease({source,out,version:'1.0.0'}),/already exists with other bytes/);
  const next=buildRelease({source,out,version:'1.1.0'});
  assert.notEqual(basename(next.directory).split('-')[1],basename(directory).split('-')[1]);
  assert.deepEqual(readFileSync(join(directory,'tokens.css')),before,'the earlier release is unchanged');
});

test('a build does not repair or replace a damaged release',t=>{
  const {source,out,directory}=setup(t);
  writeFileSync(join(directory,'theme.css'),'.rk-panel{color:red}\n');
  assert.throws(()=>buildRelease({source,out,version:'1.0.0'}),/theme\.css/);
  assert.equal(readFileSync(join(directory,'theme.css'),'utf8'),'.rk-panel{color:red}\n');
});

test('files beside the package stay out, and any other file is refused',t=>{
  const root=scratch(t),source=write(join(root,'source'),{...PLAIN,'README.md':'x','starter.html':'x','gallery/index.html':'x','releases/old/x':'x'});
  assert.deepEqual([...readSource(source).keys()].sort(),Object.keys(PLAIN).sort());
  for(const extra of ['extra.css','.hidden','manifest.json','theme.js','fonts/Example.ttf','fonts/deep/a.woff2','img/a.png']){
    const bad=write(join(root,`bad-${extra.replaceAll('/','_')}`),{...PLAIN,[extra]:'x'});
    assert.throws(()=>readSource(bad),/unexpected file/,extra);
  }
  for(const name of Object.keys(PLAIN)){
    const files=asMap(PLAIN);files.delete(name);
    assert.throws(()=>compose('1.0.0',files),/missing file/,name);
  }
});

test('links are refused in the source, in a release and as the release',t=>{
  const {root,source,directory,archive,pin}=setup(t,{...PLAIN,...FONTS}),outside=write(join(root,'outside'),{...PLAIN,...FONTS});
  const swap=(path,target)=>{rmSync(path,{recursive:true});symlinkSync(target,path);};
  swap(join(source,'theme.css'),join(outside,'theme.css'));
  assert.throws(()=>readSource(source),/theme\.css is a link/);
  swap(join(directory,'tokens.css'),join(outside,'tokens.css'));
  assert.throws(()=>verifyRelease(directory,pin),/tokens\.css is a link/);
  const fonts=write(join(root,'linked-fonts'),{...PLAIN,'fonts.css':FONTS['fonts.css']});
  symlinkSync(join(outside,'fonts'),join(fonts,'fonts'));
  assert.throws(()=>readSource(fonts),/not a real directory/);
  const other=join(root,'other');mkdirSync(other);
  symlinkSync(archive,join(other,basename(archive)));
  assert.throws(()=>verifyRelease(join(other,basename(archive)),pin),/is a link/);
  symlinkSync(outside,join(other,'source'));
  assert.throws(()=>readSource(join(other,'source')),/not a real directory/);
  assert.throws(()=>buildRelease({source:outside,out:join(other,'source'),version:'1.0.0'}),/not a real directory/);
});

test('CSS can load only files of the same release',()=>{
  const refused={
    'a remote import':'@import "https://example.test/x.css";',
    'an import by url()':'@import url("./tokens.css");',
    'an import with a condition':'@import "./tokens.css" print;',
    'an import outside the release':'@import "../tokens.css";',
    'a missing import':'@import "./other.css";',
    'an upper-case import':'@IMPORT "//example.test/x.css";',
    'a remote url':'a{background:url("https://example.test/x.woff2")}',
    'an unquoted url':'a{background:url(//example.test/x)}',
    'an upper-case url':'a{background:URL("//example.test/x")}',
    'a data url':'a{background:url("data:image/png;base64,AAAA")}',
    'a parent path':'a{src:url("./fonts/../../x.woff2")}',
    'an absolute path':'a{src:url("/fonts/Example.woff2")}',
    'a query':'a{src:url("./fonts/Example.woff2?v=1")}',
    'a file that is not a font':'a{src:url("./tokens.css")}',
    'an escape':'a{background:u\\72l("//example.test/x")}',
    'image-set':'a{background:image-set("//example.test/x.png" 1x)}',
    'src()':'a{background:src("//example.test/x.png")}',
    'a comment that hides a url':'a{b:url(/*)}c{d:url("//example.test/x")/**/}',
    'an unclosed string':'a{content:"x}\nb{c:url("//example.test/x")}',
    'an unclosed comment':'a{} /* b',
    'a character set':'@charset "utf-16";',
  };
  for(const [what,css] of Object.entries(refused))
    assert.throws(()=>compose('1.0.0',asMap({...PLAIN,...FONTS,'theme.css':css})),{name:'Error',message:/^theme\.css /},what);
  assert.throws(()=>compose('1.0.0',asMap({...PLAIN,'theme.css':Buffer.from([0x61,0xff])})),/not UTF-8/);
  assert.throws(()=>compose('1.0.0',asMap({...PLAIN,'tokens.json':'{'})),/not JSON/);
  assert.throws(()=>compose('1.0.0',asMap({...PLAIN,'tokens-alt.css':'\n'})),/empty/);
});

test('fonts need a licence, a use and the right format',()=>{
  const fonts={...PLAIN,...FONTS};
  const without=name=>Object.fromEntries(Object.entries(fonts).filter(([path])=>path!==name));
  assert.throws(()=>compose('1.0.0',asMap(without('fonts/LICENSE.txt'))),/licence/);
  assert.throws(()=>compose('1.0.0',asMap({...fonts,'fonts/LICENSE.txt':' \n'})),/empty/);
  assert.throws(()=>compose('1.0.0',asMap(without('fonts.css'))),/not used/);
  assert.throws(()=>compose('1.0.0',asMap(without('fonts/Example.woff2'))),/not a font in the release/);
  assert.throws(()=>compose('1.0.0',asMap({...fonts,'fonts/Example.woff2':'<html>'})),/not a WOFF2/);
  assert.throws(()=>compose('1.0.0',asMap({...fonts,'fonts/license.txt':'x'})),/only by case/);
});

test('only plain X.Y.Z is a version, and there is no default',()=>{
  for(const version of [undefined,null,'','1','1.0','v1.0.0','01.0.0','1.0.0-rc.1','1.0.0\n','../1.0.0','latest',100])
    assert.throws(()=>compose(version,asMap(PLAIN)),/version must be/,String(version));
});

test('a tampered or incomplete release directory is refused',t=>{
  const {root,directory,pin}=setup(t);let count=0;
  const damaged=change=>{
    const copy=join(root,`copy-${count++}`,basename(directory));
    cpSync(directory,copy,{recursive:true});change(copy);
    return ()=>verifyRelease(copy,pin);
  };
  damaged(()=>{})();
  assert.throws(damaged(d=>writeFileSync(join(d,'tokens.css'),PLAIN['tokens.css'].replace('123456','123457'))),/tokens\.css does not match its sha256/);
  assert.throws(damaged(d=>writeFileSync(join(d,'tokens.css'),'a{}')),/tokens\.css has 3 bytes/);
  for(const name of [...Object.keys(PLAIN),'manifest.json'])assert.throws(damaged(d=>rmSync(join(d,name))),/missing file/,name);
  assert.throws(damaged(d=>writeFileSync(join(d,'extra.css'),'a{}')),/unexpected file/);
  assert.throws(damaged(d=>writeFileSync(join(d,'fonts.css'),'a{}')),/"fonts\.css" is not in the manifest/);
  assert.throws(damaged(d=>mkdirSync(join(d,'fonts'))),/fonts is empty/);
  assert.throws(damaged(d=>{rmSync(join(d,'theme.css'));mkdirSync(join(d,'theme.css'));}),/not a regular file/);
  const renamed=join(root,'1.0.0-000000000000');cpSync(directory,renamed,{recursive:true});
  assert.throws(()=>verifyRelease(renamed,pin),/release is named/);
  assert.throws(()=>verifyRelease(join(root,'absent'),pin),/does not exist/);
});

test('a malformed manifest is refused, whatever it says',()=>{
  const release=compose('1.0.0',asMap(PLAIN)),pin=pinOf(release);
  const withManifest=value=>()=>verifyFiles(release.name,new Map([...release.files,['manifest.json',Buffer.from(value)]]),pin);
  const edit=change=>{const copy=structuredClone(release.manifest);change(copy);return withManifest(JSON.stringify(copy,null,2)+'\n');};
  edit(()=>{})();
  assert.throws(withManifest('{'),/not JSON/);
  assert.throws(withManifest(''),/empty/);
  for(const value of ['null','[]','7','{}'])assert.throws(withManifest(value),/missing or unknown fields/);
  assert.throws(edit(m=>{m.extra=1;}),/missing or unknown fields/);
  assert.throws(edit(m=>{m.schema='rikuy-theme/2';}),/not a rikuy-theme\/1/);
  assert.throws(edit(m=>{m.version='1.0.1';}),/not the pinned/);
  assert.throws(edit(m=>{m.bundle='0'.repeat(64);}),/not the pinned bundle/);
  assert.throws(edit(m=>{m.styles.reverse();}),/styles must be/);
  assert.throws(edit(m=>{m.styles.push('tokens-alt.css');}),/styles must be/);
  assert.throws(edit(m=>{m.files='x';}),/malformed/);
  assert.throws(edit(m=>{m.files[0].mode=1;}),/malformed/);
  assert.throws(edit(m=>{m.files.push(m.files[0]);}),/twice/);
  assert.throws(edit(m=>{m.files[0].path='../theme.css';}),/not in the manifest/);
  assert.throws(edit(m=>{m.files.push({path:'../x.css',bytes:1,sha256:'0'.repeat(64)});}),/missing file/);
  assert.throws(edit(m=>{m.files[0].bytes=String(m.files[0].bytes);}),/the manifest says/);
  assert.throws(edit(m=>{m.files.reverse();}),/one accepted form/);
  assert.throws(withManifest(JSON.stringify(release.manifest)),/one accepted form/);
  assert.throws(withManifest(JSON.stringify(release.manifest,null,2).replace('{','{\n  "version": "9.9.9",')+'\n'),/one accepted form/);
});

test('a consistent release that is not the pinned one is refused',t=>{
  const {pin}=setup(t),other=setup(t,{...PLAIN,'tokens.css':':root{--c-example:#000000}\n'});
  assert.throws(()=>verifyRelease(other.directory,pin),/not the pinned bundle/);
  assert.throws(()=>verifyRelease(other.directory,{...other.pin,version:'2.0.0'}),/not the pinned 2\.0\.0/);
  for(const bundle of [undefined,'',other.pin.bundle.slice(0,12),other.pin.bundle.toUpperCase()])
    assert.throws(()=>verifyRelease(other.directory,{version:'1.0.0',bundle}),/bundle must be/);
});

test('an archive with any other byte, entry or path is refused',t=>{
  const {root,release,archive,pin}=setup(t),good=readFileSync(archive);let count=0;
  const attempt=bytes=>{
    const path=join(root,`tar-${count++}`,basename(archive));
    mkdirSync(dirname(path));writeFileSync(path,bytes);
    return ()=>verifyRelease(path,pin);
  };
  const edit=change=>{const copy=Buffer.from(good);return attempt(change(copy)??copy);};
  attempt(good)();
  // One changed bit in each block: headers, contents, padding and the end mark.
  for(let at=0;at<good.length;at+=128)assert.throws(edit(b=>{b[at]^=1;}),{name:'Error'},`byte ${at}`);
  assert.throws(edit(b=>{b[156]=0x32;}),/not a regular file/);
  assert.throws(edit(b=>b.subarray(0,700)),/cut short/);
  assert.throws(edit(b=>Buffer.concat([b,Buffer.alloc(512)])),/one accepted form/);
  assert.throws(edit(b=>Buffer.concat([b.subarray(0,-1024),b])),/twice/);
  assert.throws(attempt(Buffer.alloc(0)),/missing file "manifest\.json"/);
  for(const path of ['../escape.css','fonts/../../escape.txt','/etc/x.css'])
    assert.throws(attempt(encodeArchive({name:release.name,files:new Map([...release.files,[path,Buffer.from('x')]])})),/unexpected file/,path);
  const elsewhere=encodeArchive({name:'..',files:release.files});
  assert.throws(attempt(elsewhere),/release is named/);
  const renamed=join(root,'theme.tar');writeFileSync(renamed,good);
  assert.throws(()=>verifyRelease(renamed,pin),/archive must be named/);
});

function page(t){
  const root=scratch(t),source=write(join(root,'source'),PLAIN),theme=join(root,'theme'),path=join(root,'theme.lock.json');
  const old=buildRelease({source,out:theme,version:'1.0.0'});
  writeFileSync(join(source,'tokens.css'),':root{--c-example:#abcdef}\n');
  const current=buildRelease({source,out:theme,version:'1.1.0'});
  const lock={schema:'rikuy-theme-lock/1',tag:'rikuy-v9.9.9',commit:'0123456789'.repeat(4),...pinOf(current.release),previous:pinOf(old.release)};
  const save=change=>{writeFileSync(path,JSON.stringify({...lock,...change}));return {lock:path,theme};};
  return {old,current,lock,save,theme,path};
}

test('rollback goes to the previous release the lock names, and only after it verifies',t=>{
  const {old,current,save,theme,path,lock}=page(t),pins=save({});
  const both=verifyLock(pins);
  assert.deepEqual([both.current.name,both.previous.name],[old,current].reverse().map(b=>b.release.name));
  const before=readFileSync(path);
  assert.equal(rollbackTarget(pins).name,old.release.name);
  assert.deepEqual(readFileSync(path),before,'the check changes nothing');
  // After the page's change is reverted, its old lock verifies on its own.
  assert.equal(verifyLock(save({...lock.previous,previous:null})).current.name,old.release.name);
  // A damaged current release must not stop a rollback.
  save({});writeFileSync(join(current.directory,'theme.css'),'a{}');
  assert.throws(()=>verifyLock(pins),/theme\.css/);
  assert.equal(rollbackTarget(pins).name,old.release.name);
  // With no pin, or a bad previous release, nothing else is chosen instead.
  assert.throws(()=>rollbackTarget(save({previous:null})),/nothing to roll back to/);
  save({});writeFileSync(join(old.directory,'tokens.css'),'a{}');
  assert.throws(()=>rollbackTarget(pins),/tokens\.css/);
  renameSync(old.directory,join(theme,'gone'));
  assert.throws(()=>rollbackTarget(pins),/does not exist/);
});

test('a malformed lock is refused',t=>{
  const {lock,save,path,theme}=page(t);
  const bad=[{schema:'x'},{tag:'v1.0.0'},{tag:'rikuy-v1'},{tag:null},{commit:'main'},{commit:lock.commit.slice(1)},{version:'latest'},{version:'../1.0.0'},{bundle:lock.bundle.slice(0,12)},
    {previous:undefined},{previous:'1.0.0'},{previous:{version:'1.0.0'}},{previous:{...lock.previous,extra:1}},{previous:{version:lock.version,bundle:lock.bundle}},{extra:1}];
  for(const change of bad)assert.throws(()=>verifyLock(save(change)),/^Error: (?:lock|version|bundle) /,JSON.stringify(change));
  writeFileSync(path,'{');
  assert.throws(()=>verifyLock({lock:path,theme}),/lock is not JSON/);
});

test('the command line needs every input spelled out and fails with a non-zero code',t=>{
  const root=scratch(t),source=write(join(root,'source'),PLAIN),out=join(root,'out');
  for(const args of [[],['publish'],['constructor'],['build'],['build','--source',source,'--out',out],['build','--source',source,'--out',out,'--version','1.0.0','--force']]){
    const result=run(...args);
    assert.equal(result.status,2,args.join(' '));assert.match(result.stderr,/usage:/);
  }
  assert.equal(existsSync(out),false);
  const built=run('build','--source',source,'--out',out,'--version','1.0.0');
  assert.equal(built.status,0,built.stderr);
  const {directory,archive,bundle,release}=JSON.parse(built.stdout);
  assert.equal(release,releaseName('1.0.0',bundle));assert.equal(basename(archive),archiveName(release));
  const verify=(...more)=>run('verify','--release',directory,'--version','1.0.0','--bundle',bundle,...more);
  assert.equal(JSON.parse(verify().stdout).reproducedFromSource,false);
  assert.equal(JSON.parse(verify('--source',source).stdout).reproducedFromSource,true);
  assert.equal(run('verify','--release',directory,'--version','1.0.0').status,2,'no pin, no answer');
  writeFileSync(join(source,'tokens-alt.css'),':root{--c-example:#000000}\n');
  const changed=verify('--source',source);
  assert.equal(changed.status,1);assert.match(changed.stderr,/source does not reproduce/);assert.equal(changed.stdout,'');
});

test('the packager uses only Node itself and reads no environment or network',()=>{
  const code=readFileSync(script,'utf8');
  for(const [,name] of code.matchAll(/\bfrom '([^']+)'/g))assert.match(name,/^node:(?:fs|crypto|path|url|util)$/);
  assert.doesNotMatch(code,/process\.env|process\.cwd|\bfetch\(|import\(|child_process/);
});

test('the theme in this repository can be packaged',{skip:existsSync(join(realTheme,'theme.css'))?false:'web/theme is not here yet'},()=>{
  // 0.0.0 is a test label: this builds in memory and writes no release.
  const release=compose('0.0.0',readSource(realTheme));
  verifyFiles(release.name,release.files,pinOf(release));
});

test('starter copies verified bytes, ordered local styles and a first lock from either input',t=>{
  const {root,directory,archive,release,pin}=setup(t,{...PLAIN,...FONTS});
  const commit='b'.repeat(40),tag='rikuy-v2.0.0';
  for(const [name,input] of [['folder',directory],['tar',archive]]){
    const out=join(root,name),theme=join(out,'theme'),lock=join(out,'theme.lock.json');
    const args=['starter','--release',input,'--out',out,'--version',pin.version,'--bundle',pin.bundle,'--tag',tag,'--commit',commit];
    const result=run(...args);
    assert.equal(result.status,0,result.stderr);
    const html=readFileSync(join(out,'index.html'),'utf8'),prefix='./theme/'+release.name+'/';
    assert.deepEqual([...html.replace(/<!--[\s\S]*?-->/g,'').matchAll(/rel="stylesheet" href="([^"]+)"/g)].map(m=>m[1]),
      ['fonts.css','tokens.css','theme.css'].map(file=>prefix+file));
    assert.ok(html.includes(prefix+'tokens-alt.css'));
    assert.deepEqual(JSON.parse(readFileSync(lock,'utf8')),{schema:'rikuy-theme-lock/1',tag,commit,...pin,previous:null});
    assert.deepEqual(verifyLock({lock,theme}).current.files,release.files);
    writeFileSync(join(out,'index.html'),'my page');
    assert.equal(run(...args).status,1);
    assert.equal(readFileSync(join(out,'index.html'),'utf8'),'my page');
  }
});

test('starter refuses incorrect pins or changed files before creating the page',t=>{
  const {root,directory,pin}=setup(t),out=join(root,'page');
  const start=(bundle,commit)=>run('starter','--release',directory,'--out',out,'--version',pin.version,
    '--bundle',bundle,'--tag','rikuy-v1.0.0','--commit',commit);
  assert.equal(start('0'.repeat(64),'a'.repeat(40)).status,1);
  assert.equal(start(pin.bundle,'main').status,1);
  writeFileSync(join(directory,'theme.css'),'changed');
  assert.equal(start(pin.bundle,'a'.repeat(40)).status,1);
  assert.equal(existsSync(out),false);
});
