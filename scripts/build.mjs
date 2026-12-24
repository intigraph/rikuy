import {cp,mkdir,rm,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
const root=resolve(import.meta.dirname,'..'),out=resolve(root,'dist');
await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});
const filter=p=>!p.endsWith('/pendant.json')&&!p.endsWith('/snapshot-assets.json')&&!p.endsWith('.test.mjs')&&!p.includes('/fixtures')&&!p.endsWith('/demo.mjs');
await cp(resolve(root,'web/legacy'),out,{recursive:true,filter});
await cp(resolve(root,'web/legacy'),resolve(out,'legacy'),{recursive:true,filter});
for(const name of ['knowledge','offline','enroll','deck','today','economics'])await cp(resolve(root,'web',name),resolve(out,name),{recursive:true,filter});
await cp(resolve(root,'web/today/home.html'),resolve(out,'today/index.html'));
// Publish only the shared styles, keeping the relative token import intact.
await mkdir(resolve(out,'theme'),{recursive:true});
// Offline needs flat cache entries. Deck and enrollment cannot serve /theme/.
for (const dir of ['theme', 'offline', 'deck', 'enroll']) {
  for (const file of ['tokens.css', 'theme.css']) {
    await cp(resolve(root, 'web/theme', file), resolve(out, dir, file));
  }
}
// One token source: Today wears the console tokens proved on the demo.
await cp(resolve(root,'web/console/tokens.css'),resolve(out,'today/tokens.css'));
await writeFile(resolve(out,'index.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=./today/"><title>Rikuy</title><a href="./today/">Open Today</a> · <a href="./legacy/">Legacy brief</a></html>\n');
const revision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
await writeFile(resolve(out,'source.json'),JSON.stringify({project:'rikuy',revision,activation:'deployment-owned; experimental readers OFF'},null,2)+'\n');
console.log('Built static Rikuy assets; experimental readers remain disabled.');
if(process.env.RIKUY_READER_MODE==='split'){
  await writeFile(resolve(out,'today/reader-mode.mjs'),'export const split=true;\n');
}
