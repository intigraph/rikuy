// Optional. Without this file the page looks the same in the first palette.
// The second palette is one more stylesheet that holds token values only.
(() => {
  const alt = document.getElementById('palette-alt');
  const buttons = [...document.querySelectorAll('[data-palette]')];
  const show = name => {
    alt.media = name === 'daylight' ? 'all' : 'not all';
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.palette === name));
  };
  for (const button of buttons) button.addEventListener('click', () => show(button.dataset.palette));
  show(new URLSearchParams(location.search).get('palette') === 'daylight' ? 'daylight' : 'navy');

  // Browsers without command buttons still open the confirm sheets.
  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    for (const button of document.querySelectorAll('[commandfor]')) {
      button.addEventListener('click', () => document.getElementById(button.getAttribute('commandfor')).showModal());
    }
  }
})();
