import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {releases} from '../scripts/forge/releases.mjs';

test('the pinned replica manifest resolves through its declared forge', async () => {
  const manifest = JSON.parse(await readFile(new URL('../docs/replica/source-assets.json', import.meta.url)));
  assert.equal(releases(manifest.forge).assetUrl(manifest.repository, manifest.tag, 'a.tar.gz'),
    'https://github.com/intigraph/quipu/releases/download/quipu-ai-v0.19.7/a.tar.gz');
});
test('unsupported or undeclared forges are refused', () => {
  for (const forge of ['forgejo', 'gitlab', 'GitHub', '', undefined, 'constructor'])
    assert.throws(() => releases(forge), /Unsupported release forge/);
});
