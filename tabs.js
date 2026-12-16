'use strict';
/* מעטפת של שתי לשוניות. כל אפליקציה נטענת פעם אחת, כך שמעבר בין לשוניות לא מאבד טיוטה או הקלטה. */
const TABS = ['tasks', 'zimun'], $ = id => document.getElementById(id);
function show(name, hash) {
  for (const t of TABS) { const on = t === name; $(t).hidden = !on; $('tab-' + t).setAttribute('aria-selected', String(on)); $('tab-' + t).tabIndex = on ? 0 : -1; }
  const f = $(name);
  if (!f.src || hash) f.src = name + '/index.html' + (hash ? '?' + Date.now() + hash : '');
  try { localStorage.setItem('tab', name); } catch (_) { /* חסום */ }
}
TABS.forEach((t, i) => {
  $('tab-' + t).onclick = () => show(t);
  $('tab-' + t).onkeydown = e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const n = TABS[1 - i]; show(n); $('tab-' + n).focus(); } };
});
// קישור כניסה: עם k= הוא של המשימות, ובלי k= הוא קישור ההקמה של הזימון. ה-hash לא נשלח לשרת.
function route() {
  const h = location.hash;
  if (/[#&]u=/.test(h)) { history.replaceState(null, '', location.pathname); show(/[#&]k=/.test(h) ? 'tasks' : 'zimun', h); return; }
  let last = ''; try { last = localStorage.getItem('tab'); } catch (_) { /* חסום */ }
  show(TABS.includes(last) ? last : 'tasks');
}
window.addEventListener('hashchange', () => { if (/[#&]u=/.test(location.hash)) route(); });
route();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* לא קריטי */ });
