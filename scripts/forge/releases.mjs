// Release asset locations per forge. Callers never build a forge URL themselves.
const providers = new Map([
  ['github', {
    assetUrl: (repository, tag, name) => `https://github.com/${repository}/releases/download/${tag}/${name}`,
  }],
]);
export function releases(forge) {
  const provider = providers.get(forge);
  if (!provider) throw Error('Unsupported release forge: ' + JSON.stringify(forge));
  return provider;
}
