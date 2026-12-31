// Helpers that the tests put into the window
// Only the tab that is shown counts
window.$$ = s => [...document.querySelectorAll(s)].filter(e => !e.closest('.off')); window.$ = s => $$(s)[0] || null; window.wt = ms => new Promise(r => setTimeout(r, ms));
window.until = async (f, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms;) { const v = f(); if (v) return v; await wt(60); } throw new Error('waited too long: ' + f); };
window.settle = () => until(() => !$('.host .wait:not(.bad)') && !($('main .wait')?.textContent || '').startsWith('Opening'));
window.press = t => { const b = $$('dialog button,button').filter(b => b.offsetParent !== null).find(b => b.textContent.trim() === t || b.title === t || b.getAttribute('aria-label') === t) || t === 'Start' && $$('[data-start]').find(b => b.offsetParent && !b.disabled); if (!b) throw new Error('no button ' + t); b.click(); };
// Chooses in a list of choices, however it is drawn: opt('format', 'png')
window.opt = (id, v) => { const f = $$(`[data-f="${id}"]`).find(x => !x.hidden) || $(`[data-f="${id}"]`); if (!f) throw new Error('no option ' + id); const s = f.querySelector('select'); if (s) type(s, v); else { const b = f.querySelector(`[data-v="${v}"]`); if (!b) throw new Error('no choice ' + v); b.click(); } };
window.ev = (el, type, x, y, o) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, pointerId: 1, ...o }));
window.drag = async (el, x0, y0, x1, y1) => { const to = () => el.isConnected ? el : window; ev(el, 'pointerdown', x0, y0); for (let i = 1; i <= 4; i++) { ev(to(), 'pointermove', x0 + (x1 - x0) * i / 4, y0 + (y1 - y0) * i / 4); await wt(10); } ev(to(), 'pointerup', x1, y1); await wt(30); };
window.type = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
// Every test starts from one tab. `asked`: the page before was not saved, so it kept its tab
const g0 = window.g0 = abzar.go; abzar.go = async (id, f = []) => { localStorage.removeItem('draft'); await native.call('dropped', f); await g0(id, f); window.asked = abzar.tabs.length > 1; for (const t of [...abzar.tabs]) if (t !== abzar.tab()) await abzar.close(t, true); };
window.D = () => abzar.page().debug(); window.edf = async (...f) => { await native.call('dropped', f); const l = []; for (const x of f) l.push(await D().add(x)); return l; };
