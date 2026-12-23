// Explicit dependency provisioning, never run by a test or browser read.
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {releases} from './forge/releases.mjs';
const manifest = JSON.parse(await readFile(new URL('../docs/replica/source-assets.json', import.meta.url)));
const forge = releases(manifest.forge);
const dest = resolve('artifacts/replica-release');
await mkdir(dest, {recursive: true});
for (const [name, sha] of Object.entries(manifest.archives)) {
  const url = forge.assetUrl(manifest.repository, manifest.tag, name);
  const sidecar = await fetch(url + '.sha256');
  if (!sidecar.ok || (await sidecar.text()).trim().split(/\s+/)[0] !== sha) throw Error('Release sidecar differs from pinned digest: ' + name);
  const response = await fetch(url);
  if (!response.ok) throw Error('Release download failed: ' + name);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== sha) throw Error('Release digest mismatch: ' + name);
  const archive = resolve(dest, name);
  await writeFile(archive, bytes);
  execFileSync('tar', ['-xzf', archive, '-C', dest]);
}
await writeFile(resolve(dest, 'quipu-quipu-ai-v0.19.7-wasm-node/package.json'), JSON.stringify({type: 'commonjs'}));
for (const [name, sha] of Object.entries(manifest.browserFiles)) {
  const bytes = await readFile(new URL('../web/today/replica-pkg/' + name, import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== sha) throw Error('Vendored browser file differs: ' + name);
}
console.log('Pinned browser, Node and native replica release verified.');
