// Runs before miniPaint. Pages of this app have no cookies, so its settings are kept in the storage of the window.
(() => {
  const KEY = 'cookies', read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }, theme = new URLSearchParams(location.search).get('theme') === 'light' ? 'light' : 'dark', jar = read();
  Object.defineProperty(document, 'cookie', { configurable: true, get: () => Object.entries(read()).map(([k, v]) => `${k}=${v}`).join('; '), set: c => { const [k, ...v] = String(c).split(';')[0].split('='), j = read(); j[k.trim()] = v.join('='); localStorage.setItem(KEY, JSON.stringify(j)); } });
  try { const c = JSON.parse(jar.config || '{}'); c.theme = theme; jar.config = JSON.stringify(c); localStorage.setItem(KEY, JSON.stringify(jar)); } catch { /* starts with its own colours */ }
  addEventListener('DOMContentLoaded', () => document.body.classList.add('theme-' + theme));
  // Its menu entries are links to nowhere, which the rules for this page would report as errors
  addEventListener('click', e => { if (e.target.closest?.('a[href^="javascript:"]')) e.preventDefault(); }, true);
  // Files are chosen and saved through the windows of Abzar
  delete window.showSaveFilePicker; delete window.showOpenFilePicker;
})();
