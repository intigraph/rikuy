// Optional. Without this file the page looks the same in the first palette, and
// the first tab stays marked.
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

  // The open tab follows the address, also for a link to a part inside a view.
  const tabs = [...document.querySelectorAll('nav[aria-label="Gallery"] a')];
  const mark = () => {
    const target = document.getElementById(location.hash.slice(1));
    const open = tabs.find(tab => target && document.querySelector(tab.hash).contains(target)) ?? tabs[0];
    for (const tab of tabs) tab === open ? tab.setAttribute('aria-current', 'page') : tab.removeAttribute('aria-current');
  };
  addEventListener('hashchange', mark);
  mark();

  // Browsers without command buttons still open the confirm sheets.
  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    for (const button of document.querySelectorAll('[commandfor]')) {
      button.addEventListener('click', () => document.getElementById(button.getAttribute('commandfor')).showModal());
    }
  }
})();
