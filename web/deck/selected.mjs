import {mount} from './view.mjs';
import {readRequest} from './model.mjs';
import {readSelection, checkSelection} from './handoff.mjs';

// The URL selects evidence; it never supplies request content or writer authority.
// An admitted read may use the selection to choose one bounded request bundle.
export async function mountDeck(root, config, url) {
  if (config?.enabled !== true) return mount(root, config);
  if (!new URL(url).search) {
    const status = root.ownerDocument.createElement('p');
    status.textContent = 'No decision selected · open a decision from the brief.';
    status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    root.replaceChildren(status);
    return;
  }
  try {
    const selection = readSelection(url);
    const read = async () => {
      const bundle = await config.read(selection);
      checkSelection(selection, readRequest(bundle?.requestRow, config.boundary), config.now?.());
      return bundle;
    };
    const first = await read(); let initial = true;
    return await mount(root, {...config, read: async () => {
      if (initial) {initial = false; return first;}
      return read();
    }});
  } catch (error) {
    root.textContent = error?.reason || 'Signing handoff refused · admitted request evidence unavailable.';
  }
}
