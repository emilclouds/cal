'use strict';
/* משימות הבית: ממשק סטטי. כתובת השרת וקוד הכניסה נשמרים רק במכשיר, ולא מופיעים בקוד. */
const $ = id => document.getElementById(id);
const URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
const MAX_REC = 180000, MIN_REC = 700;
const REP = { '': 'לא חוזרת', daily: 'כל יום', workdays: 'ימים א׳ עד ה׳', weekly: 'כל שבוע', monthly: 'כל חודש', yearly: 'כל שנה' };
const PRI = { high: 'דחוף', normal: 'רגיל', low: 'נמוך' };
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const ls = { get(k) { try { return localStorage.getItem('mb_' + k) || ''; } catch (_) { return ''; } }, set(k, v) { try { v ? localStorage.setItem('mb_' + k, v) : localStorage.removeItem('mb_' + k); } catch (_) { /* חסום */ } } };
let SERVER = '', PIN = '', S = { me: '', people: [], projects: [], tasks: [] }, who = ls.get('who'), seq = 0, pending = 0, openDone = false;

/* ---------- עזרים ---------- */
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) { if (k === 'class') e.className = v; else if (k === 'value') e.value = v; else if (k.startsWith('on')) e[k] = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids.flat().filter(k => k != null && k !== '')); return e;
}
const uid = () => crypto.randomUUID ? crypto.randomUUID() : 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const at = s => { const [y, m, d] = s.split('-'); return new Date(+y, m - 1, +d, 12); };
const plus = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const dateText = s => { if (!s) return ''; const n = Math.round((at(s) - at(plus(0))) / 864e5); if (n === 0) return 'היום'; if (n === 1) return 'מחר'; const d = at(s); return (n > 1 && n < 7 ? 'יום ' + DAYS[d.getDay()] + ' ' : '') + d.getDate() + '.' + (d.getMonth() + 1) + (d.getFullYear() !== new Date().getFullYear() ? '.' + d.getFullYear() : ''); };
const repText = t => t.repeat === 'weekly' && (t.base || t.due) ? 'כל יום ' + DAYS[at(t.base || t.due).getDay()] : t.repeat ? REP[t.repeat] || '' : '';
const proj = id => S.projects.find(p => p.id === id);
let tt, undoF;
function toast(m, undo, label) { $('tmsg').textContent = m; undoF = undo; $('undo').textContent = label || 'בטל'; $('undo').hidden = !undo; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => { $('toast').hidden = true; }, label ? 60000 : undo ? 8000 : 5000); }
$('undo').onclick = () => { $('toast').hidden = true; if (undoF) undoF(); };
document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });

async function call(fn, ...args) {
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), fn === 'understand' || fn === 'quick' ? 100000 : 45000);
  try {
    // text/plain: בקשה "פשוטה", כי Apps Script לא תומך ב-preflight
    const r = await fetch(SERVER, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ fn, pin: PIN, args }), signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    return await r.json();
  } catch (_) { return { ok: false, code: 'NET', message: 'אין חיבור לשרת. בדקו אינטרנט ונסו שוב.' }; }
  finally { clearTimeout(to); }
}
function take(r) { S = { me: r.me, people: r.people, projects: r.projects, tasks: r.tasks }; ls.set('cache', JSON.stringify(S)); $('net').hidden = true; render(); }
// כל שינוי עובר כאן: מציג מיד, שולח, ומחזיר לאחור אם נכשל.
async function change(fn, args, local) {
  const before = S; if (local) { S = { ...S, tasks: local(S.tasks) }; render(); }
  const my = ++seq; pending++;
  const r = await call(fn, ...args); pending--;
  if (!r.ok) { if (r.code === 'AUTH') { logout(r.message); return null; } if (local && my === seq) { S = before; render(); } toast(r.message); if (r.code === 'GONE') sync(); return null; }
  if (my === seq || !pending) take(r); return r;
}
async function sync() {
  if (pending || !SERVER) return; const my = seq, r = await call('sync');
  if (my !== seq || pending) return;
  if (r.ok) take(r); else if (r.code === 'AUTH') logout(r.message); else { $('net').textContent = (S.me ? 'מוצגת הרשימה האחרונה שנשמרה. ' : '') + r.message; $('net').hidden = false; if (!S.me) $('list').replaceChildren(); }
}

/* ---------- כניסה ---------- */
function parseLink(s) { const u = /[#&]u=([^&\s]+)/.exec(s), k = /[#&]k=([\w-]{16,})/.exec(s); try { const url = u && decodeURIComponent(u[1]); return url && URL_RE.test(url) && k ? [url, k[1]] : null; } catch (_) { return null; } }
function logout(m) { SERVER = PIN = ''; ['url', 'pin', 'cache', 'who'].forEach(k => ls.set(k, '')); S = { me: '', people: [], projects: [], tasks: [] }; who = ''; document.querySelectorAll('dialog[open]').forEach(d => d.close()); setup(m); }
function setup(m) { $('app').hidden = true; $('setup').hidden = false; $('smsg').textContent = m || ''; }
$('sform').onsubmit = async e => {
  e.preventDefault(); const p = parseLink($('link').value); if (!p) { $('smsg').textContent = 'זה לא קישור כניסה תקין. העתיקו את הקישור המלא מההודעה.'; return; }
  const b = $('sform').querySelector('button'); b.disabled = true; $('smsg').textContent = 'מתחבר…'; [SERVER, PIN] = p;
  const r = await call('sync'); b.disabled = false;
  if (!r.ok) { SERVER = PIN = ''; $('smsg').textContent = r.message; return; }
  ls.set('url', p[0]); ls.set('pin', p[1]); $('link').value = ''; start(); take(r); restore();
  if (!ls.get('pin')) toast('הדפדפן לא שומר את הכניסה, ותצטרכו להדביק את הקישור בכל פתיחה.');
};
function start() { $('setup').hidden = true; $('app').hidden = false; }
function boot() {
  const link = location.hash.length > 1 && parseLink(location.hash) ? location.href : ''; if (link) history.replaceState(null, '', location.pathname);
  SERVER = ls.get('url'); PIN = ls.get('pin');
  if (link) { const p = parseLink(link); if (p[0] !== SERVER || p[1] !== PIN) { $('link').value = link; setup('הקישור נקלט. לחצו על "כניסה".'); return; } }
  if (!SERVER || !PIN) { setup(); return; }
  try { const c = JSON.parse(ls.get('cache')); if (c && c.me) S = c; } catch (_) { /* אין */ }
  start(); if (S.me) render(); else $('list').replaceChildren(el('p', { class: 'empty' }, 'טוען משימות…')); sync(); restore();
}
setInterval(() => { if (document.visibilityState === 'visible' && !document.querySelector('dialog[open]')) sync(); }, 30000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });

/* ---------- רשימה ---------- */
const key = t => (t.due || '9999') + (t.time || '99') + t.createdAt;
function buckets(list) {
  const g = $('group').value, now = plus(0);
  if (g === 'project') return [...S.projects].sort((a, b) => a.name.localeCompare(b.name, 'he')).map(p => [p.name, list.filter(t => t.project === p.id)]).concat([['ללא פרויקט', list.filter(t => !proj(t.project))]]);
  if (g === 'person') return S.people.map(n => [n, list.filter(t => t.assignee === n)]).concat([['ללא אחראי', list.filter(t => !S.people.includes(t.assignee))]]);
  const w = plus(7), m = plus(1);
  return [['באיחור', list.filter(t => t.due && t.due < now), 'late'], ['היום', list.filter(t => t.due === now)], ['מחר', list.filter(t => t.due === m)], ['בשבוע הקרוב', list.filter(t => t.due > m && t.due <= w)], ['בהמשך', list.filter(t => t.due > w)], ['ללא תאריך', list.filter(t => !t.due)]];
}
function row(t) {
  const done = t.done === '1', late = !done && t.due && t.due < plus(0), p = proj(t.project), g = $('group').value;
  const c = el('input', { type: 'checkbox', id: 'c' + t.id, 'aria-label': 'בוצע: ' + t.title }); c.checked = done; c.onchange = () => toggle(t);
  const when = [dateText(t.due), t.time, repText(t)].filter(Boolean).join(', ');
  return el('div', { class: 't' + (done ? ' done' : '') }, el('label', {}, c),
    el('button', { class: 'b', id: 'b' + t.id, onclick: () => edit(t) }, el('b', {}, t.title), el('span', { class: 'm' },
      el('span', {}, g === 'person' ? '' : t.assignee || ''), el('span', {}, g === 'project' ? '' : p ? p.name : ''),
      el('span', {}, !done && Date.now() - Date.parse(t.createdAt) < 6e5 ? el('span', { class: 'fresh' }, 'חדש ') : '', !done && t.priority === 'high' ? el('span', { class: 'hot' }, 'דחוף ') : '', el('span', { class: late ? 'hot' : '' }, when), done && t.doneBy ? ' סומן על ידי ' + t.doneBy : ''))),
    !done && t.due && t.due <= plus(0) ? el('button', { class: 'later', 'aria-label': 'דחייה למחר: ' + t.title, onclick: () => postpone(t) }, 'למחר') : '');
}
function render() {
  if (!S.me) return; if (who && who !== '-' && !S.people.includes(who)) who = '';
  const focus = document.activeElement && document.activeElement.id, open = S.tasks.filter(t => t.done !== '1');
  const cnt = n => open.filter(t => n === '-' ? !S.people.includes(t.assignee) : !n || t.assignee === n).length;
  $('people').replaceChildren(...[['', 'כולם'], ...S.people.map(n => [n, n === S.me ? n + ' (אני)' : n]), ['-', 'ללא אחראי']].map(([v, n], i) => el('button', { id: 'who' + i, 'aria-pressed': String(who === v), onclick: () => { who = v; ls.set('who', v); render(); } }, n + ' ' + cnt(v))));
  const fp = $('fproj').value; $('fproj').replaceChildren(new Option('הכול', ''), ...S.projects.map(p => new Option(p.name, p.id)), new Option('ללא פרויקט', '-')); $('fproj').value = fp; if ($('fproj').selectedIndex < 0) $('fproj').value = '';
  const f = $('fproj').value, vis = S.tasks.filter(t => (who === '-' ? !S.people.includes(t.assignee) : !who || t.assignee === who) && (f === '-' ? !proj(t.project) : !f || t.project === f));
  const now = plus(0), n = open.filter(t => t.due === now).length, l = open.filter(t => t.due && t.due < now).length;
  $('sub').textContent = new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' }) + (n ? ' · להיום ' + n : '') + (l ? ' · באיחור ' + l : '');
  const todo = vis.filter(t => t.done !== '1').sort((a, b) => key(a) < key(b) ? -1 : 1), done = vis.filter(t => t.done === '1').sort((a, b) => a.doneAt < b.doneAt ? 1 : -1);
  const out = buckets(todo).filter(b => b[1].length).map(([name, list, c]) => el('section', {}, el('h2', { class: c || '' }, name, el('span', {}, String(list.length))), list.map(row)));
  if (Q.length) out.unshift(waiting());
  if (!todo.length && !Q.length) out.push(el('p', { class: 'empty' }, S.tasks.length ? 'אין כאן משימות פתוחות.' : 'עדיין אין משימות. הקישו על "הקלטת משימות" ודברו חופשי.'));
  if (done.length) { const d = el('details', {}, el('summary', {}, 'הושלמו ' + done.length), done.slice(0, 100).map(row)); d.open = openDone; d.ontoggle = () => { openDone = d.open; }; out.push(d); }
  $('list').replaceChildren(...out); if (focus && $(focus) && document.activeElement.id !== focus) $(focus).focus({ preventScroll: true });
}
$('fproj').onchange = render; $('group').value = ls.get('group') || 'date'; $('group').onchange = () => { ls.set('group', $('group').value); render(); };
const patch = (id, o) => l => l.map(t => t.id === id ? { ...t, ...o } : t);
async function toggle(t) {
  const on = t.done !== '1'; const r = await change('toggle', [t.id, on], patch(t.id, { done: on ? '1' : '', doneAt: on ? new Date().toISOString() : '', doneBy: on ? S.me : '' }));
  if (r && on) toast(r.next ? 'הושלמה. הפעם הבאה: ' + dateText(r.next) : 'הושלמה', () => change('toggle', [t.id, false], patch(t.id, { done: '' })));
}
async function postpone(t) { const d = plus(1); if (await change('update', [t.id, { due: d }, 'postpone'], patch(t.id, { due: d }))) toast('נדחתה למחר', () => change('update', [t.id, { due: t.due }, 'postpone'], patch(t.id, { due: t.due }))); }

/* ---------- עריכה ---------- */
function fields(t, full) {
  const sel = (o, v) => { const s = el('select', {}, o.map(([v, n]) => el('option', { value: v }, n))); s.value = v || ''; if (s.selectedIndex < 0) s.selectedIndex = 0; return s; };
  const i = { title: el('input', { value: t.title || '', maxlength: 300, required: true }), assignee: sel([['', 'ללא אחראי'], ...S.people.map(n => [n, n])], t.assignee),
    project: sel([['', 'ללא פרויקט'], ...(t.newProject ? [['+', 'חדש: ' + t.newProject]] : []), ...S.projects.map(p => [p.id, p.name]), ['++', '+ פרויקט חדש']], t.newProject ? '+' : t.project),
    due: el('input', { type: 'date', value: t.due || '' }), time: el('input', { type: 'time', value: t.time || '' }), repeat: sel(Object.entries(REP), t.repeat), priority: sel(Object.entries(PRI), t.priority || 'normal'), notes: el('textarea', { rows: 2, maxlength: 1000 }) };
  i.notes.value = t.notes || '';
  const L = (n, k, w) => el('label', { class: w ? 'w' : '' }, n, i[k]), wd = el('span'), show = () => { wd.textContent = i.due.value ? ' (יום ' + DAYS[at(i.due.value).getDay()] + ')' : ''; }; i.due.oninput = show; show();
  const name = el('input', { maxlength: 60 }), np = el('label', { class: 'w', hidden: true }, 'שם הפרויקט החדש', name); i.project.onchange = () => { np.hidden = i.project.value !== '++'; if (!np.hidden) name.focus(); };
  const box = el('div', { class: 'f' }, L('משימה', 'title', 1), L('אחראי', 'assignee'), L('פרויקט', 'project'), np, el('label', {}, 'תאריך', wd, i.due), L('שעה', 'time'), L('חזרה', 'repeat'), L('עדיפות', 'priority'), full || t.notes ? L('הערות', 'notes', 1) : '');
  return { box, get() { const o = {}; for (const k in i) o[k] = i[k].value.trim(); o.newProject = o.project === '+' ? t.newProject : ''; if (o.newProject) o.project = ''; if (o.project === '++') { o.project = ''; o.open = name.value.trim(); } return o; } };
}
let cur, cf;
function edit(t) { cur = t; cf = fields(t, true); $('editT').textContent = 'עריכת משימה'; $('efields').replaceChildren(cf.box); $('editDlg').showModal(); }
$('eform').onsubmit = async e => { e.preventDefault(); const o = cf.get(), t = cur; if (!o.title) return; $('editDlg').close(); const open = o.open; delete o.open; if (open) { const p = await makeProj(open); if (!p) return; o.project = p.id; } if (await change('update', [t.id, o], patch(t.id, o))) toast('נשמר'); };
$('edel').onclick = async () => { const t = cur; $('editDlg').close(); if (await change('remove', [t.id], l => l.filter(x => x.id !== t.id))) toast('נמחקה', () => change('restore', [t])); };

/* ---------- תור: כל הקלטה או טקסט נשמרים במכשיר, נשלחים ברקע ונכנסים ישר לרשימה ---------- */
let Q = [];
const db = new Promise(y => { try { const r = indexedDB.open('mb_queue', 1); r.onupgradeneeded = () => r.result.createObjectStore('q', { keyPath: 'id' }); r.onsuccess = () => y(r.result); r.onerror = r.onblocked = () => y(null); } catch (_) { y(null); } });
const store = async (how, arg) => { const d = await db; if (!d) return null; return new Promise(y => { try { const r = d.transaction('q', how === 'getAll' ? 'readonly' : 'readwrite').objectStore('q')[how](arg); r.onsuccess = () => y(r.result); r.onerror = () => y(null); } catch (_) { y(null); } }); };
function queue(o, ready) { const q = { id: uid(), at: Date.now(), ...o }; Q.push(q); store('put', { ...q }); q.ready = ready; send(q); }
function forget(q) { Q = Q.filter(x => x !== q); return store('delete', q.id); }
async function send(q) {
  if (q.busy || !SERVER) return; q.busy = true; q.error = ''; q.tries = (q.tries || 0) + 1; clearTimeout(q.timer); render();
  let audio = null;
  if (q.raw) try { audio = await wav(new Blob([q.raw])); } catch (_) { q.busy = false; q.tries = 99; q.error = 'לא הצלחתי לקרוא את ההקלטה.'; render(); return; }
  // אם הסידור כבר הוכן בזמן הדיבור, נשאר רק להוסיף. המזהים קבועים, ולכן שליחה חוזרת לא מכפילה.
  const ready = q.ready && await q.ready; let r;
  if (ready && ready.ok && ready.tasks.length && !(ready.open || []).length) { const l = ready.tasks.map((t, i) => ({ ...t, id: q.id + '-' + i })); r = await call('add', l); if (r.ok) { r.added = l.map(t => t.id); r.first = l[0].title; } }
  else r = await call('quick', q.id, q.text || '', audio);
  q.busy = false;
  if (!r.ok) {
    if (r.code === 'AUTH') { logout(r.message); return; }
    q.error = r.message; if (q.tries < 6) q.timer = setTimeout(() => send(q), r.code === 'WAIT' ? 8000 : 20000); render(); return;
  }
  await forget(q); if (pending) { render(); setTimeout(sync, 2500); } else { ++seq; take(r); }
  const n = r.added.length;
  const made = (r.made || []).join(', ');
  if (made && !n) toast('נפתח פרויקט: ' + made);
  else if (!n && (r.open || []).length) toast('הפרויקט כבר קיים: ' + r.open.join(', '));
  else if (!n) toast(r.again ? 'המשימות כבר ברשימה' : 'לא שמעתי דיבור בהקלטה.');
  else toast((n === 1 ? 'נוספה: ' + r.first : 'נוספו ' + n + ' משימות') + (made ? '. נפתח פרויקט: ' + made : ''), async () => { for (const id of r.added) await change('remove', [id], l => l.filter(x => x.id !== id)); });
}
const resend = () => Q.forEach(q => { if (!q.busy && q.tries < 6) send(q); });
window.addEventListener('online', resend); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resend(); });
async function restore() { for (const q of await store('getAll') || []) if (!Q.some(x => x.id === q.id)) { delete q.busy; delete q.timer; q.tries = 0; Q.push(q); send(q); } }
function waiting() {
  return el('section', {}, el('h2', {}, 'בדרך לרשימה', el('span', {}, String(Q.length))), Q.map(q => el('div', { class: 'q' }, el('b', {}, q.text || 'הקלטה של ' + mmss(q.secs)), el('span', { class: q.error ? 'hot' : '' }, q.busy ? 'מסדר ברקע…' : q.error + (q.tries < 6 ? ' ינסה שוב לבד.' : '')),
    q.busy ? '' : el('div', { class: 'row' }, el('button', { onclick: () => { q.tries = 0; send(q); } }, 'ניסיון חוזר'), el('button', { class: 'danger', onclick: () => { clearTimeout(q.timer); forget(q); render(); } }, 'מחיקה')))));
}
const mmss = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const same = s => s.replace(/[\s.,!?]+/g, ' ').trim();
let early = null;   // תשובה שכבר התבקשה בזמן הפסקה בדיבור
function understand(text) { const p = early && same(early.text) === same(text) ? early.p : null; early = null; queue({ text }, p); }
$('write').onclick = () => { $('textDlg').showModal(); $('text').focus(); };
$('tform').onsubmit = e => { e.preventDefault(); const t = $('text').value.trim(); if (!t) return; $('textDlg').close(); $('text').value = ''; queue({ text: t }); };

/* ---------- זיהוי דיבור בטלפון: הטקסט מופיע תוך כדי דיבור, ורק הוא נשלח ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let ear = null;
// באנדרואיד כל תוצאה חוזרת על הקודמת ומוסיפה לה, ובמחשב כל תוצאה היא קטע חדש.
function joined(results) {
  const out = [];
  for (const r of results) { const t = r[0].transcript.trim(), last = out[out.length - 1]; if (!t) continue; if (last && (t + ' ').startsWith(last + ' ')) out[out.length - 1] = t; else if (!last || !(last + ' ').startsWith(t + ' ')) out.push(t); }
  return out.join(' ');
}
function listen() {
  const e = ear = { done: [], cur: '', fails: 0, sent: 0, over: false }; early = null;
  const text = () => e.done.concat(e.cur).filter(Boolean).join(' ').slice(0, 6000);
  const quit = () => { e.over = true; clearInterval(tick); clearTimeout(e.pause); clearTimeout(e.wait); clearTimeout(e.help); try { e.sr.abort(); } catch (_) { /* כבר נעצר */ } ear = null; $('recDlg').close(); };
  e.cancel = quit;
  e.swap = () => { quit(); ls.set('slow', '1'); record(); };     // מעבר להקלטה רגילה, ונשאר כך במכשיר הזה
  e.finish = () => { const t = text(); if (e.over) return; quit(); if (t) understand(t, null, true); else toast('לא נקלט דיבור.', () => { ls.set('slow', '1'); record(); }, 'הקלטה רגילה'); };
  e.stop = () => { if (e.ending) return; e.ending = true; try { e.sr.stop(); } catch (_) { e.finish(); return; } e.wait = setTimeout(e.finish, 1200); };
  const open = () => {
    const sr = e.sr = new SR(), began = Date.now(); let got = false; sr.lang = 'he-IL'; sr.continuous = true; sr.interimResults = true;
    sr.onresult = v => {
      if (e.over || e.sr !== sr) return; got = true; e.fails = 0; e.cur = joined(v.results); const t = text(); $('live').textContent = t; $('live').scrollTop = 1e6; $('recHint').hidden = true; $('recAlt').hidden = true; clearTimeout(e.help); clearTimeout(e.pause);
      if (!e.ending && e.sent < 3) e.pause = setTimeout(() => { if (!e.over && t && !(early && same(early.text) === same(t))) { e.sent++; early = { text: t, p: call('understand', t, null) }; } }, 900);
    };
    sr.onerror = v => { if (!e.over && e.sr === sr && !['no-speech', 'aborted'].includes(v.error)) { if (text()) e.stop(); else if (['network', 'not-allowed'].includes(v.error)) { quit(); record(); } else e.swap(); } };
    sr.onend = () => {
      if (e.over || e.sr !== sr) return; e.done.push(e.cur); e.cur = ''; if (e.ending) { e.finish(); return; }
      if (!got && Date.now() - began < 1000 && ++e.fails > 2) { if (text()) e.finish(); else e.swap(); return; }
      setTimeout(() => { if (!e.over && !e.ending) open(); else if (e.ending) e.finish(); }, 60);      // הדפדפן עוצר אחרי שקט: ממשיכים להקשיב
    };
    try { sr.start(); } catch (_) { e.swap(); }
  };
  $('live').textContent = ''; $('recHint').hidden = false; $('recAlt').hidden = true; $('recT').textContent = 'מקשיב'; clock(e.stop); $('recDlg').showModal();
  e.help = setTimeout(() => { $('recAlt').hidden = false; }, 5000); open();
}
$('recAlt').onclick = () => { if (ear) ear.swap(); };

/* ---------- הקלטה רגילה: כשאין זיהוי דיבור בדפדפן ---------- */
let recorder, stream, chunks, t0, tick, keep;
function clock(full) {
  t0 = Date.now(); const draw = () => { const s = Math.floor((Date.now() - t0) / 1000); $('clock').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); if (Date.now() - t0 > MAX_REC) full(); }; draw(); tick = setInterval(draw, 250);
}
$('rec').onclick = () => { if (SR && ls.get('slow') !== '1') listen(); else record(); };
async function record() {
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast('הדפדפן הזה לא תומך בהקלטה. אפשר להכתיב דרך "כתיבה".'); return; }
  $('rec').disabled = true;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (_) { toast('אין הרשאה למיקרופון. אשרו אותה בהגדרות הדפדפן, או השתמשו ב"כתיבה".'); return; } finally { $('rec').disabled = false; }
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
  chunks = []; keep = false; recorder = new MediaRecorder(stream, type ? { mimeType: type } : {});
  recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); }; recorder.onstop = recorded; recorder.start();
  $('live').textContent = ''; $('recHint').hidden = false; $('recAlt').hidden = true; $('recT').textContent = 'מקליט'; clock(() => end(true)); $('recDlg').showModal();
}
function end(k) { clearInterval(tick); if (recorder && recorder.state !== 'inactive') { keep = k; recorder.stop(); } }
$('recStop').onclick = () => { if (ear) ear.stop(); else end(true); };
const drop = () => { if (ear) ear.cancel(); else end(false); }; $('recCancel').onclick = drop; $('recDlg').oncancel = e => { e.preventDefault(); drop(); };
async function recorded() {
  const dur = Date.now() - t0, list = chunks, type = recorder.mimeType; stream.getTracks().forEach(t => t.stop()); $('recDlg').close(); if (!keep) return;
  if (dur < MIN_REC || !list.length) { toast('ההקלטה קצרה מדי.'); return; }
  queue({ raw: await new Blob(list, { type }).arrayBuffer(), secs: Math.round(dur / 1000) });
}
// WAV מונו 16kHz: נתמך ב-Gemini, וכ-2MB לדקה
async function wav(blob) {
  const C = window.AudioContext || window.webkitAudioContext, c = new C(); let a; try { a = await c.decodeAudioData(await blob.arrayBuffer()); } finally { c.close(); }
  const rate = 16000, o = new OfflineAudioContext(1, Math.max(1, Math.ceil(a.duration * rate)), rate), s = o.createBufferSource(); s.buffer = a; s.connect(o.destination); s.start();
  const p = (await o.startRendering()).getChannelData(0), v = new DataView(new ArrayBuffer(44 + p.length * 2)), w = (i, t) => { for (let j = 0; j < t.length; j++) v.setUint8(i + j, t.charCodeAt(j)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + p.length * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, p.length * 2, true);
  for (let i = 0; i < p.length; i++) { const x = Math.max(-1, Math.min(1, p[i])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
  return new Promise((y, n) => { const f = new FileReader(); f.onload = () => y(String(f.result).split(',')[1]); f.onerror = n; f.readAsDataURL(new Blob([v])); });
}

/* ---------- תפריט ופרויקטים ---------- */
let pcur;
const named = n => S.projects.find(p => p.name.trim().toLowerCase() === n.trim().toLowerCase());
async function makeProj(n) { return named(n) || (await change('project', ['', n, '']) ? named(n) : null); }
function editProj(p) { pcur = p; $('menuDlg').close(); $('projT').textContent = p ? 'עריכת פרויקט' : 'פרויקט חדש'; $('pname').value = p ? p.name : ''; $('phint').value = p ? p.hint : ''; $('pdel').hidden = !p; $('projDlg').showModal(); }
const mode = () => { $('mode').hidden = !SR; $('mode').textContent = ls.get('slow') === '1' ? 'מעבר לזיהוי מהיר בזמן הדיבור' : 'מעבר להקלטה רגילה (איטית יותר)'; };
$('mode').onclick = () => { ls.set('slow', ls.get('slow') === '1' ? '' : '1'); mode(); };
$('menuBtn').onclick = () => { mode(); $('phead').hidden = !S.projects.length; $('plist').replaceChildren(...S.projects.map(p => el('button', { onclick: () => editProj(p) }, p.name))); $('menuDlg').showModal(); };
$('pnew').onclick = $('padd').onclick = () => editProj(null);
$('pform').onsubmit = async e => { e.preventDefault(); const p = pcur; $('projDlg').close(); if (await change('project', [p ? p.id : '', $('pname').value, $('phint').value])) toast(p ? 'הפרויקט נשמר' : 'הפרויקט נפתח'); };
$('pdel').onclick = async () => { const p = pcur; if ($('pdel').dataset.sure !== p.id) { $('pdel').dataset.sure = p.id; $('pdel').textContent = 'למחוק? המשימות יישארו'; return; } $('projDlg').close(); if (await change('dropProject', [p.id])) toast('הפרויקט נמחק. המשימות שלו נשארו.'); };
$('projDlg').onclose = () => { $('pdel').dataset.sure = ''; $('pdel').textContent = 'מחיקה'; };
$('mail').onclick = async () => { $('menuDlg').close(); toast('שולח…'); const r = await call('email'); toast(r.ok ? 'נשלח אל ' + r.email : r.message); };
$('logout').onclick = () => logout('המכשיר נותק. לכניסה מחדש הדביקו את הקישור האישי.');

if (window.self !== window.top) document.documentElement.classList.add('framed');   // בתוך הלשוניות הכותרת כבר מופיעה למעלה
boot();
