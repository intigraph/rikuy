import {mount} from './view.mjs';
import {Unknown} from './value.mjs';
import {readRequest} from './model.mjs';
import {readSelection, checkSelection, handoffUrl} from './handoff.mjs';
import {DeckRefusal, reasonCode, showReason} from './reason.mjs';

// The URL selects evidence; it never supplies request content or writer authority.
// An admitted read may use the selection to choose one bounded request bundle.
export async function mountDeck(root, config, url) {
  if (config?.enabled !== true) return mount(root, config);
  const report = error => {
    const status = root.ownerDocument.createElement('p');
    status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    const code = reasonCode(error);
    showReason(status, code, error);
    if (code === 'superseded') {
      const link = root.ownerDocument.createElement('a');
      // Revision navigation is still useful when the current request has expired.
      link.href = handoffUrl(new URL(url).origin, error.request, 0);
      link.textContent = 'Open current decision'; status.textContent += ' '; status.append(link);
    }
    root.replaceChildren(status);
  };
  if (!new URL(url).search) {report(new DeckRefusal('none')); return;}
  try {
    const selection = readSelection(url);
    if (config.requestSpace && !config.requestSpace(selection.request)) throw new DeckRefusal('foreign', {retired: Object.hasOwn(config.retired ?? {}, selection.request) ? config.retired[selection.request] : undefined});
    const read = async () => {
      let bundle;
      try {bundle = await config.read(selection);}
      catch (error) {
        if (error instanceof TypeError || error?.name === 'AbortError') throw new Unknown('Decision transport unavailable', 'transport');
        throw error;
      }
      if (bundle?.complete !== true || !Array.isArray(bundle.rows) || bundle.rows.length > 100 || bundle.requestRow === null && bundle.rows.length !== 0) throw new Unknown('Incomplete admitted read');
      const request = bundle.requestRow === null ? null : readRequest(bundle.requestRow, config.boundary);
      if (request && request.id !== selection.request) throw new Unknown('Selected request binding mismatch');
      // An answer stays readable after its request expires. The view verifies the
      // rows and still refuses an expired request that holds no verified decision.
      checkSelection(selection, request, bundle.rows.length ? 0 : config.now?.());
      return bundle;
    };
    const first = await read(); let initial = true;
    return await mount(root, {...config, onReadRefusal: report, read: async () => {
      if (initial) {initial = false; return first;}
      return read();
    }});
  } catch (error) {report(error);}
}
