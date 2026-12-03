import {config} from './config.mjs';
import {mountDeck} from './selected.mjs';
// No production adapter is selected by this source preview.
mountDeck(document.querySelector('main'), config, location.href).catch(() => {
  document.querySelector('main').textContent = 'UNKNOWN · admitted adapters unavailable.';
});
