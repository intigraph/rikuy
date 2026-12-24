// Build and verify offline releases of the shared theme. Every path, version and
// digest is an explicit argument: nothing comes from the environment, a network
// or package.json. See docs/theme-release.md.
import {chmodSync,closeSync,constants,fstatSync,lstatSync,mkdirSync,mkdtempSync,openSync,readFileSync,readdirSync,realpathSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {basename,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const REQUIRED=['tokens.css','tokens.json','tokens-alt.css','theme.css'];
const FONT=/^fonts\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:woff2|txt)$/;
const MANIFEST='manifest.json';
// Present beside the source files, but never part of a release.
const NOT_RELEASED=new Set(['README.md','starter.html','gallery','releases']);
const MAX_BYTES=4*1024*1024;
const VERSION=/^(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})$/;
const HEX64=/^[0-9a-f]{64}$/;

export class ThemeError extends Error{}
const refuse=message=>{throw new ThemeError(message);};
const need=(ok,message)=>{if(!ok)refuse(message);};
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const byPath=(a,b)=>a<b?-1:a>b?1:0;
const show=value=>JSON.stringify(value);
const allowed=path=>REQUIRED.includes(path)||path==='fonts.css'||FONT.test(path);
const hasKeys=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&show(Object.keys(value).sort())===show([...keys].sort());
function checkPin(version,bundle){
  need(typeof version==='string'&&VERSION.test(version),`version must be plain X.Y.Z, got ${show(version)}`);
  need(typeof bundle==='string'&&HEX64.test(bundle),'bundle must be 64 lowercase hex characters');
}

// ---- reading ----------------------------------------------------------------
function stat(path){
  try{return lstatSync(path);}catch(error){if(error.code==='ENOENT')return null;throw error;}
}
function realDirectory(path,what){
  const found=stat(path);
  need(found,`${what} does not exist: ${path}`);
  need(found.isDirectory(),`${what} is not a real directory: ${path}`);
}
// Open without following a link, then check the opened file itself.
function readRegular(path,label=basename(path)){
  let fd;
  try{fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);}
  catch(error){refuse(error.code==='ELOOP'?`${label} is a link`:`${label} cannot be read (${error.code})`);}
  try{
    const found=fstatSync(fd);
    need(found.isFile(),`${label} is not a regular file`);
    need(found.size<=MAX_BYTES*8,`${label} is too large`);
    return readFileSync(fd);
  }finally{closeSync(fd);}
}
function readTree(directory,{extra=[],ignored=new Set()}={}){
  const files=new Map();
  for(const name of readdirSync(directory).sort(byPath)){
    if(ignored.has(name))continue;
    if(name==='fonts'){
      realDirectory(join(directory,name),'fonts');
      const fonts=readdirSync(join(directory,name)).sort(byPath);
      need(fonts.length,'fonts is empty');
      for(const font of fonts){
        const path=`fonts/${font}`;
        need(allowed(path),`unexpected file ${show(path)}`);
        files.set(path,readRegular(join(directory,name,font),path));
      }
    }else{
      need(allowed(name)||extra.includes(name),`unexpected file ${show(name)}`);
      files.set(name,readRegular(join(directory,name),name));
    }
  }
  return files;
}
export function readSource(directory){
  realDirectory(directory,'source');
  return readTree(directory,{ignored:NOT_RELEASED});
}

// ---- content rules ----------------------------------------------------------
function text(bytes,path){
  let value;
  try{value=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{refuse(`${path} is not UTF-8`);}
  need(value.trim(),`${path} is empty`);
  need(!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value),`${path} has a control character`);
  return value;
}
// CSS may load only files of the same release. Anything this reader could
// understand differently from a browser is refused, not interpreted.
function checkCss(path,css,files,fontsUsed){
  need(!css.includes('\\'),`${path} has a backslash escape`);
  const strings=[];
  const code=css.replace(/\/\*[\s\S]*?\*\/|"[^"\r\n]*"|'[^'\r\n]*'/g,part=>part.startsWith('/*')?' ':`\x01${strings.push(part.slice(1,-1))-1}\x01`);
  need(!/["']|\/\*/.test(code),`${path} has an unclosed string or comment`);
  const target=index=>strings[index].replace(/^\.\//,'');
  for(const [start] of code.matchAll(/@import[^;]*;?/gi)){
    const match=/^@import\s*\x01(\d+)\x01\s*;$/i.exec(start);
    need(match,`${path} may only use @import "./file.css";`);
    const name=target(match[1]);
    need(name.endsWith('.css')&&name!==path&&files.has(name),`${path} imports ${show(strings[match[1]])}, which is not in the release`);
  }
  for(const {index} of code.matchAll(/url\(/gi)){
    const match=/^url\(\s*\x01(\d+)\x01\s*\)/i.exec(code.slice(index));
    need(match,`${path} has a url() without a quoted path`);
    const name=target(match[1]);
    need(name.endsWith('.woff2')&&files.has(name),`${path} loads ${show(strings[match[1]])}, which is not a font in the release`);
    fontsUsed.add(name);
  }
  need(!/(?<![\w-])(?:-webkit-)?(?:image-set|image|src)\(/i.test(code),`${path} uses a function that can load a file`);
  need(!/@(?:charset|namespace)/i.test(code),`${path} uses @charset or @namespace`);
}
function checkFiles(files){
  for(const name of REQUIRED)need(files.has(name),`missing file ${show(name)}`);
  const seen=new Set(),fontsUsed=new Set();
  for(const [path,bytes] of files){
    need(allowed(path),`unexpected file ${show(path)}`);
    need(!seen.has(path.toLowerCase()),`${show(path)} differs from another file only by case`);
    seen.add(path.toLowerCase());
    need(bytes.length<=MAX_BYTES,`${path} is larger than ${MAX_BYTES} bytes`);
    if(path.endsWith('.woff2')){need(bytes.subarray(0,4).toString('latin1')==='wOF2',`${path} is not a WOFF2 font`);continue;}
    const value=text(bytes,path);
    if(path.endsWith('.css'))checkCss(path,value,files,fontsUsed);
    if(path.endsWith('.json'))try{JSON.parse(value);}catch{refuse(`${path} is not JSON`);}
  }
  const fonts=[...files.keys()].filter(path=>path.endsWith('.woff2'));
  for(const font of fonts)need(fontsUsed.has(font),`${font} is not used by any stylesheet`);
  if(fonts.length)need([...files.keys()].some(path=>path.endsWith('.txt')),'fonts need their licence as fonts/*.txt');
}

// ---- release ----------------------------------------------------------------
const stylesFor=files=>['fonts.css','tokens.css','theme.css'].filter(name=>files.has(name));
// Keys are written in sorted order, so another tool gets the same digest from
// any JSON writer that sorts keys and adds no spaces.
export const bundleOf=(files,styles)=>sha256(JSON.stringify({
  files:files.map(({path,bytes,sha256})=>({bytes,path,sha256})),styles,
}));
export const releaseName=(version,bundle)=>`${version}-${bundle.slice(0,12)}`;
export const archiveName=name=>`rikuy-theme-${name}.tar`;

/** Release for source files (Map of path to bytes). Pure: same input, same bytes. */
export function compose(version,source){
  need(typeof version==='string'&&VERSION.test(version),`version must be plain X.Y.Z, got ${show(version)}`);
  checkFiles(source);
  const paths=[...source.keys()].sort(byPath),styles=stylesFor(source);
  const listed=paths.map(path=>({path,bytes:source.get(path).length,sha256:sha256(source.get(path))}));
  const bundle=bundleOf(listed,styles),name=releaseName(version,bundle);
  const manifest={schema:'rikuy-theme/1',name:'rikuy-theme',version,bundle,styles,files:listed};
  const files=new Map([...source,[MANIFEST,Buffer.from(JSON.stringify(manifest,null,2)+'\n')]]);
  return {name,manifest,files:new Map([...files].sort(([a],[b])=>byPath(a,b)))};
}

/** Check a release (Map including manifest.json) against an expected pin. */
export function verifyFiles(name,files,{version,bundle}){
  checkPin(version,bundle);
  need(files.has(MANIFEST),'missing file "manifest.json"');
  let manifest;
  try{manifest=JSON.parse(text(files.get(MANIFEST),MANIFEST));}
  catch(error){if(error instanceof ThemeError)throw error;refuse('manifest.json is not JSON');}
  need(hasKeys(manifest,['schema','name','version','bundle','styles','files']),'manifest.json has missing or unknown fields');
  need(manifest.schema==='rikuy-theme/1'&&manifest.name==='rikuy-theme','manifest.json is not a rikuy-theme/1 manifest');
  need(manifest.version===version,`manifest version ${show(manifest.version)} is not the pinned ${version}`);
  need(manifest.bundle===bundle,'manifest bundle is not the pinned bundle');
  need(Array.isArray(manifest.files)&&manifest.files.every(file=>hasKeys(file,['path','bytes','sha256'])),'manifest files are malformed');
  const source=new Map([...files].filter(([path])=>path!==MANIFEST));
  const listed=new Set(manifest.files.map(file=>file.path));
  need(listed.size===manifest.files.length,'manifest lists a file twice');
  for(const path of source.keys())need(listed.has(path),`${show(path)} is not in the manifest`);
  for(const file of manifest.files){
    const bytes=source.get(file.path);
    need(bytes,`missing file ${show(file.path)}`);
    need(bytes.length===file.bytes,`${file.path} has ${bytes.length} bytes, the manifest says ${show(file.bytes)}`);
    need(sha256(bytes)===file.sha256,`${file.path} does not match its sha256`);
  }
  // Rebuild from the files. This also settles order, styles, spacing and
  // duplicate keys, because one release has exactly one manifest.
  const rebuilt=compose(version,source);
  need(show(manifest.styles)===show(rebuilt.manifest.styles),`manifest styles must be ${show(rebuilt.manifest.styles)}`);
  need(rebuilt.manifest.bundle===bundle,'files do not give the pinned bundle');
  need(rebuilt.files.get(MANIFEST).equals(files.get(MANIFEST)),'manifest.json is not in its one accepted form');
  need(name===rebuilt.name,`release is named ${show(name)}, expected ${rebuilt.name}`);
  return rebuilt;
}

// ---- archive: plain ustar, files only, fixed owner, mode and time -------------
export function encodeArchive({name,files}){
  const blocks=[];
  for(const [path,bytes] of files){
    const entry=`${name}/${path}`,header=Buffer.alloc(512);
    need(entry.length<=100,`${path} is too long for the archive`);
    header.write(entry,0);
    header.write('0000644\0',100);
    header.write('0000000\0',108);
    header.write('0000000\0',116);
    header.write(bytes.length.toString(8).padStart(11,'0')+'\0',124);
    header.write('00000000000\0',136);
    header.write(' '.repeat(8),148);
    header.write('0',156);
    header.write('ustar\x0000',257);
    header.write(header.reduce((sum,byte)=>sum+byte,0).toString(8).padStart(6,'0')+'\0 ',148);
    blocks.push(header,bytes,Buffer.alloc((512-bytes.length%512)%512));
  }
  return Buffer.concat([...blocks,Buffer.alloc(1024)]);
}
function decodeArchive(archive){
  const files=new Map();let name=null,at=0;
  while(at+512<=archive.length&&archive[at]!==0){
    const header=archive.subarray(at,at+512),entry=header.subarray(0,100).toString('latin1').split('\0')[0];
    const octal=header.subarray(124,135).toString('latin1'),slash=entry.indexOf('/');
    need(header[156]===0x30,`archive entry ${show(entry)} is not a regular file`);
    need(/^[0-7]{11}$/.test(octal)&&slash>0,'archive header is malformed');
    const size=parseInt(octal,8),path=entry.slice(slash+1),top=entry.slice(0,slash);
    need(at+512+size<=archive.length,'archive is cut short');
    need(path===MANIFEST||allowed(path),`unexpected file ${show(path)}`);
    need(name===null||name===top,'archive holds more than one directory');
    need(!files.has(path),`archive holds ${show(path)} twice`);
    name=top;
    files.set(path,archive.subarray(at+512,at+512+size));
    at+=512+Math.ceil(size/512)*512;
  }
  return {name,files};
}

/** Verify a release directory or .tar against an expected pin, both required. */
export function verifyRelease(path,pin){
  const found=stat(path);
  need(found,`release does not exist: ${path}`);
  if(found.isDirectory())return verifyFiles(basename(resolve(path)),readTree(path,{extra:[MANIFEST]}),pin);
  const archive=readRegular(path),{name,files}=decodeArchive(archive);
  const release=verifyFiles(name,files,pin);
  need(encodeArchive(release).equals(archive),'archive is not in its one accepted form');
  need(basename(path)===archiveName(release.name),`archive must be named ${archiveName(release.name)}`);
  return release;
}

function writeRelease(directory,release){
  const fonts=join(directory,'fonts');
  mkdirSync(directory);chmodSync(directory,0o755);
  for(const [path,bytes] of release.files){
    if(path.startsWith('fonts/')&&!stat(fonts)){mkdirSync(fonts);chmodSync(fonts,0o755);}
    writeFileSync(join(directory,path),bytes,{flag:'wx'});
    chmodSync(join(directory,path),0o644);
  }
}

/** Write <out>/<version>-<digest>/ and its archive. Never changes a release that exists. */
export function buildRelease({source,out,version}){
  const release=compose(version,readSource(source)),archive=encodeArchive(release);
  if(!stat(out))mkdirSync(out);
  realDirectory(out,'output');
  const directory=join(out,release.name),tar=join(out,archiveName(release.name));
  for(const entry of readdirSync(out)){
    const other=/^(?:rikuy-theme-)?(\d+\.\d+\.\d+)-[0-9a-f]{12}(?:\.tar)?$/.exec(entry);
    if(other?.[1]===version)need(entry===release.name||entry===archiveName(release.name),`version ${version} already exists with other bytes (${entry}); use a new version`);
  }
  // Check both before writing either.
  const pin={version,bundle:release.manifest.bundle},haveDirectory=stat(directory),haveArchive=stat(tar);
  if(haveDirectory)verifyRelease(directory,pin);
  if(haveArchive)verifyRelease(tar,pin);
  const staging=mkdtempSync(join(out,'.theme-'));
  try{
    if(!haveDirectory){
      const next=join(staging,release.name);
      writeRelease(next,release);
      verifyRelease(next,pin);
      renameSync(next,directory);
    }
    if(!haveArchive){
      const next=join(staging,archiveName(release.name));
      writeFileSync(next,archive,{flag:'wx'});
      chmodSync(next,0o644);
      renameSync(next,tar);
    }
  }finally{rmSync(staging,{recursive:true,force:true});}
  return {release,directory,archive:tar,archiveSha256:sha256(archive)};
}

// ---- page pins ---------------------------------------------------------------
export function readLock(path){
  let lock;
  try{lock=JSON.parse(text(readRegular(path),'lock'));}
  catch(error){if(error instanceof ThemeError)throw error;refuse('lock is not JSON');}
  return validateLock(lock);
}
function validateLock(lock){
  need(hasKeys(lock,['schema','tag','commit','version','bundle','previous']),'lock has missing or unknown fields');
  need(lock.schema==='rikuy-theme-lock/1','lock is not a rikuy-theme-lock/1 file');
  need(typeof lock.tag==='string'&&lock.tag.startsWith('rikuy-v')&&VERSION.test(lock.tag.slice(7)),'lock tag must be rikuy-vX.Y.Z');
  need(typeof lock.commit==='string'&&/^[0-9a-f]{40}$/.test(lock.commit),'lock commit must be 40 lowercase hex characters');
  checkPin(lock.version,lock.bundle);
  if(lock.previous!==null){
    need(hasKeys(lock.previous,['version','bundle']),'lock previous must be null or {version, bundle}');
    checkPin(lock.previous.version,lock.previous.bundle);
    need(lock.previous.version!==lock.version,'lock previous has the current version');
  }
  return lock;
}
/** Verify the releases a page pins. The previous one is only ever the one named. */
export function verifyLock({lock:path,theme}){
  const lock=readLock(path);
  realDirectory(theme,'theme');
  const check=({version,bundle})=>verifyRelease(join(theme,releaseName(version,bundle)),{version,bundle});
  return {current:check(lock),previous:lock.previous&&check(lock.previous)};
}
/** The verified release to go back to. A damaged current release does not block it. */
export function rollbackTarget({lock:path,theme}){
  const {previous}=readLock(path);
  need(previous,'lock names no previous release, so there is nothing to roll back to');
  realDirectory(theme,'theme');
  return verifyRelease(join(theme,releaseName(previous.version,previous.bundle)),previous);
}

/** Make a first page only. Updates to an existing page need its own review. */
export function createStarter({release:path,version,bundle,tag,commit,out}){
  const pin=validateLock({schema:'rikuy-theme-lock/1',tag,commit,version,bundle,previous:null});
  const release=verifyRelease(path,pin);
  const template=readFileSync(new URL('../web/starter.html',import.meta.url),'utf8');
  const link='<link rel="stylesheet" href="theme/theme.css">';
  need(template.split(link).length===2,'expected one theme link in starter.html');
  const prefix=`./theme/${release.name}/`;
  const links=release.manifest.styles.map(file=>`<link rel="stylesheet" href="${prefix}${file}">`);
  const html=template.replace(link,links.join('\n')).replace('href="theme/tokens-alt.css"',`href="${prefix}tokens-alt.css"`);
  const theme=join(out,'theme'),lock=join(out,'theme.lock.json'),page=join(out,'index.html');
  // Exclusive creation keeps an existing page (including an empty folder) intact.
  mkdirSync(out);
  try{
    mkdirSync(theme);
    writeRelease(join(theme,release.name),release);
    writeFileSync(lock,JSON.stringify(pin,null,2)+'\n',{flag:'wx'});
    verifyLock({lock,theme});
    writeFileSync(page,html,{flag:'wx'});
  }catch(error){rmSync(out,{recursive:true,force:true});throw error;}
  return {page,lock,styles:release.manifest.styles.map(file=>prefix+file)};
}

// ---- command line --------------------------------------------------------------
const USAGE=`usage:
  node scripts/package-theme.mjs build --source DIR --out DIR --version X.Y.Z
  node scripts/package-theme.mjs verify --release DIR|TAR --version X.Y.Z --bundle SHA256 [--source DIR]
  node scripts/package-theme.mjs starter --release DIR|TAR --version X.Y.Z --bundle SHA256 --tag TAG --commit SHA --out NEW_DIR
  node scripts/package-theme.mjs verify-lock --lock FILE --theme DIR
  node scripts/package-theme.mjs rollback --lock FILE --theme DIR`;
const summary=({name,manifest:{version,bundle,styles}})=>({release:name,version,bundle,styles});
const COMMANDS={
  starter:{needs:['release','version','bundle','tag','commit','out'],run:createStarter},
  build:{needs:['source','out','version'],run(options){
    const {release,directory,archive,archiveSha256}=buildRelease(options);
    return {...summary(release),directory,archive,archiveSha256};
  }},
  verify:{needs:['release','version','bundle'],may:['source'],run({release:path,version,bundle,source}){
    const release=verifyRelease(path,{version,bundle});
    if(source!==undefined)need(compose(version,readSource(source)).manifest.bundle===bundle,'source does not reproduce this release');
    return {...summary(release),reproducedFromSource:source!==undefined};
  }},
  'verify-lock':{needs:['lock','theme'],run(options){
    const {current,previous}=verifyLock(options);
    return {current:summary(current),previous:previous&&summary(previous)};
  }},
  rollback:{needs:['lock','theme'],run:options=>({rollbackTo:summary(rollbackTarget(options))})},
};
function main(args){
  let command,values;
  try{
    need(Object.hasOwn(COMMANDS,args[0]??''),'unknown command');
    command=COMMANDS[args[0]];
    const names=[...command.needs,...command.may??[]];
    ({values}=parseArgs({args:args.slice(1),options:Object.fromEntries(names.map(name=>[name,{type:'string'}]))}));
    for(const name of command.needs)need(values[name],`--${name} is required`);
  }catch(error){console.error(`package-theme: ${error.message}\n${USAGE}`);return 2;}
  try{console.log(JSON.stringify(command.run(values),null,2));return 0;}
  catch(error){
    if(!(error instanceof ThemeError)&&!error.code)throw error;
    console.error(`package-theme: ${error.message}`);return 1;
  }
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url))process.exitCode=main(process.argv.slice(2));
