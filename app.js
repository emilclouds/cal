'use strict';
/* זימון קולי - ממשק סטטי. כתובת השרת וה-PIN נשמרים רק ב-localStorage של המכשיר. */

const $ = id => document.getElementById(id);
const URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
const MAX_REC_MS = 60000;
const MIN_REC_MS = 800;

let SERVER = '', PIN = '', CODES = [], REM = 30, reqId = '';
const selected = new Set();

/* ---------- עזרים ---------- */
function lsGet(k) { try { return localStorage.getItem(k) || ''; } catch (_) { return ''; } }
function lsSet(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (_) { /* חסום */ } }
function say(t, cls) { const m = $('msg'); m.textContent = t || ''; m.className = cls || ''; }
function uuid() {
  try { return crypto.randomUUID(); } catch (_) { /* לא סביבה מאובטחת */ }
  return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  Object.entries(props || {}).forEach(([k, v]) => {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e[k] = v;
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  });
  kids.flat().forEach(k => { if (k !== '' && k != null) e.append(k); });
  return e;
}
function busy(b) { document.querySelectorAll('#card button, #prep, #manual, #rec').forEach(x => { x.disabled = b; }); }

async function call(fn, ...args) {
  if (!URL_RE.test(SERVER)) return { ok: false, code: 'CONFIG', message: 'כתובת השרת לא תקינה. בדקו בהגדרות.' };
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 90000);
  try {
    // text/plain כדי שהבקשה תהיה "פשוטה" ולא תצריך preflight (Apps Script לא תומך בו)
    const res = await fetch(SERVER, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ fn: fn, pin: PIN, args: args }), signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer'
    });
    return await res.json();
  } catch (e) {
    return { ok: false, code: 'NET', message: 'תקלת תקשורת. בדקו אינטרנט, ושכתובת השרת נכונה ופרוסה כ"Anyone".' };
  } finally { clearTimeout(to); }
}

function fail(r) {
  // רק קוד שגוי מוחק את ה-PIN השמור. נעילה זמנית (ניסיונות של אחרים) לא מאלצת הקלדה מחדש.
  if (r.code === 'AUTH') { PIN = ''; lsSet('vc_pin', ''); showSetup(r.message); return; }
  if (r.code === 'LOCKED' || r.code === 'CONFIG') { showSetup(r.message); return; }
  say(r.message || 'שגיאה', 'err');
}

/* ---------- הגדרה וכניסה ---------- */
function showSetup(m) {
  $('mainView').hidden = true; $('setupView').hidden = false;
  $('urlIn').value = SERVER || $('urlIn').value; $('pinIn').value = '';
  say(m || '', m ? 'err' : '');
}
$('saveBtn').onclick = () => {
  const u = $('urlIn').value.trim(), p = $('pinIn').value.trim();
  if (!URL_RE.test(u)) { say('הכתובת צריכה להיות מהצורה https://script.google.com/macros/s/.../exec', 'err'); return; }
  if (p.length < 8) { say('הקוד צריך להיות באורך 8 ומעלה.', 'err'); return; }
  SERVER = u; PIN = p; lsSet('vc_url', u); lsSet('vc_pin', p); init();
};
$('settingsBtn').onclick = () => showSetup('');

async function init() {
  say('מתחבר...');
  const r = await call('getInit');
  if (!r.ok) { fail(r); return; }
  CODES = r.codes; REM = r.reminderMin; $('who').textContent = '(' + r.who + ')';
  $('setupView').hidden = true; $('mainView').hidden = false; say('');
  if (lsGet('vc_pin') !== PIN) say('שימו לב: הדפדפן לא שומר את ההגדרות, ויתבקש להזין אותן בכל פתיחה.', 'err');
}

function boot() {
  SERVER = lsGet('vc_url'); PIN = lsGet('vc_pin');
  // קישור הקמה: #u=<כתובת שרת>. ה-hash לא נשלח לשרת, והמשתמש חייב לאשר ידנית.
  const m = /[#&]u=([^&]+)/.exec(location.hash);
  if (m) {
    let u = '';
    try { u = decodeURIComponent(m[1]); } catch (_) { /* ריק */ }
    history.replaceState(null, '', location.pathname + location.search);
    showSetup('');
    $('urlIn').value = u;
    say('בדקו שהכתובת היא של השרת שלכם, הזינו קוד ולחצו שמירה.');
    return;
  }
  if (!SERVER || !PIN) { showSetup(''); return; }
  init();
}

/* ---------- הקלטה ---------- */
let recorder = null, stream = null, chunks = [], recTimer = null, recStart = 0, recTick = null;

function recLabel(on) {
  const b = $('rec');
  b.classList.toggle('on', on);
  if (!on) b.textContent = '🎤 הקישו ודברו';
}

async function startRec() {
  if (!navigator.mediaDevices || !window.MediaRecorder) {
    say('הדפדפן לא תומך בהקלטה. כתבו או הכתיבו בתיבה למטה.', 'err'); return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    say('אין הרשאה למיקרופון. אפשר לאשר בהגדרות הדפדפן, או לכתוב/להכתיב בתיבה למטה.', 'err'); return;
  }
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  const type = types.find(t => MediaRecorder.isTypeSupported(t)) || '';
  chunks = [];
  recorder = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream);
  recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  recorder.onstop = onRecStopped;
  recorder.start();
  recStart = Date.now();
  say('');
  recLabel(true);
  const tick = () => {
    const s = Math.floor((Date.now() - recStart) / 1000);
    $('rec').textContent = '⏹ מקליט... ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' (הקישו לסיום)';
  };
  tick(); recTick = setInterval(tick, 500);
  recTimer = setTimeout(stopRec, MAX_REC_MS);
}

function stopRec() {
  clearTimeout(recTimer); clearInterval(recTick);
  if (recorder && recorder.state !== 'inactive') recorder.stop();
}

async function onRecStopped() {
  const dur = Date.now() - recStart;
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; recLabel(false);
  if (dur < MIN_REC_MS || !chunks.length) { say('ההקלטה קצרה מדי. הקישו, דברו, והקישו שוב לסיום.', 'err'); return; }
  const blob = new Blob(chunks, { type: (recorder && recorder.mimeType) || 'audio/webm' });
  say('מעבד הקלטה...'); busy(true);
  let b64;
  try { b64 = await wavBase64(blob); }
  catch (e) { busy(false); say('לא הצלחתי לעבד את ההקלטה בדפדפן הזה. כתבו או הכתיבו בתיבה למטה.', 'err'); return; }
  say('מבין את ההודעה...');
  const r = await call('previewAudio', b64, 'audio/wav');
  busy(false);
  handlePreview(r);
}

$('rec').onclick = () => { (recorder && recorder.state === 'recording') ? stopRec() : startRec(); };

// המרה ל-WAV מונו 16kHz: פורמט ש-Gemini תומך בו בוודאות, וגם קטן (כ-2MB לדקה)
async function wavBase64(blob) {
  const buf = await blob.arrayBuffer();
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  let audio;
  try { audio = await new Promise((res, rej) => { const p = ctx.decodeAudioData(buf, res, rej); if (p && p.catch) p.catch(rej); }); }
  finally { if (ctx.close) ctx.close(); }
  const rate = 16000;
  const OCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const off = new OCtx(1, Math.max(1, Math.ceil(audio.duration * rate)), rate);
  const src = off.createBufferSource(); src.buffer = audio; src.connect(off.destination); src.start();
  const rendered = await new Promise((res, rej) => {
    off.oncomplete = e => res(e.renderedBuffer);
    const p = off.startRendering(); if (p && p.then) p.then(res, rej);
  });
  const pcm = rendered.getChannelData(0);
  const out = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(out);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) { const x = Math.max(-1, Math.min(1, pcm[i])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
  return await new Promise((res, rej) => {
    const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej;
    fr.readAsDataURL(new Blob([out], { type: 'audio/wav' }));
  });
}

/* ---------- הבנת הודעה ---------- */
$('prep').onclick = async () => {
  const text = $('text').value.trim();
  if (!text) { say('הקלידו או הכתיבו משהו קודם, או הקישו על המיקרופון.', 'err'); return; }
  say('מבין את ההודעה...'); $('card').textContent = ''; busy(true);
  const r = await call('previewCommand', text);
  busy(false);
  handlePreview(r);
};
$('manual').onclick = () => { say(''); selected.clear(); showCreateForm(defaultEvent($('text').value.trim()), ''); };

function handlePreview(r) {
  $('card').textContent = '';
  if (!r.ok) { fail(r); return; }
  say('');
  if (r.transcript) $('text').value = r.transcript;
  if (r.action === 'create') {
    selected.clear(); (r.invitees || []).forEach(n => selected.add(n));
    showCreateForm(r.event, r.transcript, r.unknown);
  } else if (r.action === 'cancel') showCancel(r.target, r.transcript);
  else showUpdate(r);
}

function defaultEvent(text) {
  const t = new Date(Date.now() + 3600000);          // בעוד שעה (גם אחרי 23:00 התאריך נשאר נכון)
  const z = n => String(n).padStart(2, '0');
  const d = t.getFullYear() + '-' + z(t.getMonth() + 1) + '-' + z(t.getDate());
  return { title: text.slice(0, 100), allDay: false, start: d + 'T' + z(t.getHours()) + ':00:00', durationMin: 60,
           location: '', reminderMin: REM, meet: false, recurrence: null };
}

function heardBox(t) { return t ? el('div', { class: 'heard' }, 'שמעתי: ' + t) : ''; }

/* ---------- טופס יצירה ---------- */
function showCreateForm(ev, heard, unknown) {
  reqId = uuid();
  const rec = ev.recurrence || null;
  const f = {
    title: el('input', { type: 'text', maxlength: 100, value: ev.title || '' }),
    allDay: el('input', { type: 'checkbox' }),
    date: el('input', { type: 'date', value: (ev.start || '').slice(0, 10) }),
    time: el('input', { type: 'time', value: ev.allDay ? '09:00' : (ev.start || '').slice(11, 16) }),
    dur: el('input', { type: 'number', min: 5, max: 1440, value: ev.durationMin || 60 }),
    loc: el('input', { type: 'text', maxlength: 200, value: ev.location || '' }),
    rem: el('input', { type: 'number', min: 0, max: 40320, value: ev.reminderMin != null ? ev.reminderMin : REM }),
    meet: el('input', { type: 'checkbox' }),
    freq: el('select', {},
      ...[['', 'ללא חזרה'], ['DAILY', 'כל יום'], ['WEEKLY', 'כל שבוע'], ['MONTHLY', 'כל חודש'], ['YEARLY', 'כל שנה']]
        .map(([v, t]) => el('option', { value: v }, t))),
    count: el('input', { type: 'number', min: 1, max: 365, placeholder: 'מספר חזרות (ריק = 12)' })
  };
  f.allDay.checked = !!ev.allDay; f.meet.checked = !!ev.meet;
  if (rec) { f.freq.value = rec.freq; if (rec.count) f.count.value = rec.count; }
  const syncFreq = () => { f.count.hidden = !f.freq.value; };
  f.freq.onchange = syncFreq; syncFreq();

  // היום בשבוע ליד התאריך: הדרך הכי טובה לתפוס טעות של "יום שישי הקרוב"
  const wd = el('span', { class: 'wd' });
  const showWd = () => { wd.textContent = f.date.value ? new Date(f.date.value + 'T12:00:00').toLocaleDateString('he-IL', { weekday: 'long' }) + ' ' : ''; };
  f.date.oninput = showWd; f.date.onchange = showWd; showWd();

  const timeBox = el('div', {}, el('label', {}, 'שעה', f.time), el('label', {}, 'משך (דקות)', f.dur));
  const syncAllDay = () => { timeBox.hidden = f.allDay.checked; };
  f.allDay.onchange = syncAllDay; syncAllDay();
  const recHint = rec && rec.until && !rec.count
    ? el('div', { class: 'small' }, 'חוזר עד ' + rec.until.split('-').reverse().join('/') + ' (השאירו את מספר החזרות ריק כדי לשמור)') : '';

  // מוזמנים: מסומנים מראש לפי מה שנאמר, וניתנים לשינוי
  const hint = el('div', { class: 'small' });
  const chipBox = el('div', { class: 'chips' });
  const syncHint = () => { hint.textContent = selected.size ? '' : 'ללא מוזמנים: האירוע יופיע רק ביומן של החשבון הייעודי.'; };
  CODES.forEach(n => {
    const c = el('div', { class: 'chip' + (selected.has(n) ? ' sel' : ''), role: 'button', tabindex: '0' }, n);
    c.onclick = () => { selected.has(n) ? selected.delete(n) : selected.add(n); c.classList.toggle('sel'); syncHint(); };
    chipBox.append(c);
  });
  syncHint();

  const unknownBox = (unknown && unknown.length)
    ? el('div', { class: 'err' }, '⚠️ לא מצאתי ברשימה: ' + unknown.join(', ') + '. אפשר לסמן ידנית.') : '';
  const dupBox = el('div', {});
  const build = () => {
    const allDay = f.allDay.checked;
    let recurrence = null;
    if (f.freq.value) {
      const cnt = f.count.value ? Number(f.count.value) : null;
      recurrence = { freq: f.freq.value, byday: rec ? rec.byday : null, count: cnt, until: cnt ? null : (rec ? rec.until : null) };
    }
    return { title: f.title.value, allDay: allDay,
             start: allDay ? f.date.value : f.date.value + 'T' + (f.time.value || '09:00') + ':00',
             durationMin: Number(f.dur.value) || 60, location: f.loc.value, description: ev.description || '',
             reminderMin: f.rem.value === '' ? null : Number(f.rem.value), meet: f.meet.checked, recurrence: recurrence };
  };
  const send = async force => {
    say('יוצר אירוע...'); busy(true);
    const r = await call('createEvent', build(), [...selected], reqId, !!force);
    busy(false);
    if (r.ok) { showDone(r); return; }
    if (r.code === 'DUP') {
      say(r.message, 'err'); dupBox.textContent = '';
      dupBox.append(el('div', { class: 'row' }, el('button', { class: 'danger', onclick: () => send(true) }, 'צור בכל זאת')));
      return;
    }
    fail(r);
  };

  const card = $('card'); card.textContent = '';
  card.append(el('div', { class: 'card' },
    heardBox(heard),
    el('b', {}, 'תצוגה מקדימה - בדקו ואשרו'),
    el('label', {}, 'כותרת', f.title),
    el('label', {}, 'תאריך: ', wd, f.date),
    el('label', { class: 'inline' }, f.allDay, 'כל היום'),
    timeBox,
    el('label', {}, 'מיקום', f.loc),
    el('label', {}, 'תזכורת (דקות לפני)', f.rem),
    el('label', { class: 'inline' }, f.meet, 'הוסף קישור Meet'),
    el('label', {}, 'חזרה', f.freq), f.count, recHint,
    el('div', { class: 'small mt' }, 'מוזמנים:'), unknownBox, chipBox, hint,
    el('div', { class: 'row' },
      el('button', { class: 'primary', onclick: () => send(false) }, 'אשר ושלח'),
      el('button', { onclick: () => { card.textContent = ''; say(''); } }, 'בטל')),
    dupBox));
}

/* ---------- סיום + ביטול מיידי ---------- */
function showDone(r) {
  const card = $('card'); card.textContent = ''; $('text').value = ''; selected.clear();
  say('✅ נוצר: ' + r.title + ' | ' + r.when + (r.guests && r.guests.length ? ' | מוזמנים: ' + r.guests.join(', ') : '') +
      (r.meetLink ? '\nקישור Meet: ' + r.meetLink : ''), 'ok');
  let armed = false;
  const b = el('button', { class: 'danger' }, 'בטל את האירוע הזה');
  b.onclick = async () => {
    if (!armed) { armed = true; b.textContent = 'לחצו שוב לאישור - תישלח הודעת ביטול למוזמנים'; return; }
    b.disabled = true;
    const c = await call('cancelEvent', r.eventId);
    if (c.ok) { card.textContent = ''; say('🗑️ האירוע "' + c.title + '" בוטל.', 'ok'); } else { b.disabled = false; fail(c); }
  };
  card.append(el('div', { class: 'card' }, b));
}

/* ---------- ביטול / עדכון בקול ---------- */
function targetBox(t) {
  return el('div', {}, el('b', {}, t.title), el('div', { class: 'small' },
    (t.recurring ? 'סדרה חוזרת שהחלה ב-' + t.when : t.when) + (t.guests ? ' | ' + t.guests + ' מוזמנים' : '')));
}
function showCancel(t, heard) {
  const card = $('card'); card.textContent = '';
  card.append(el('div', { class: 'card' }, heardBox(heard), el('b', {}, 'לבטל את האירוע הבא?'), targetBox(t),
    t.recurring ? el('div', { class: 'err' }, '⚠️ זהו אירוע חוזר: יבוטלו כל המופעים שלו, לא רק המופע הקרוב.') : '',
    el('div', { class: 'small' }, 'תישלח הודעת ביטול למוזמנים.'),
    el('div', { class: 'row' },
      el('button', { class: 'danger', onclick: async () => {
        busy(true); const r = await call('cancelEvent', t.id); busy(false);
        if (r.ok) { card.textContent = ''; $('text').value = ''; say('🗑️ האירוע "' + r.title + '" בוטל.', 'ok'); } else fail(r);
      } }, 'אשר ביטול'),
      el('button', { onclick: () => { card.textContent = ''; } }, 'לא'))));
}
function showUpdate(r) {
  const card = $('card'); card.textContent = '';
  card.append(el('div', { class: 'card' }, heardBox(r.transcript), el('b', {}, 'לעדכן את האירוע?'), targetBox(r.target),
    el('div', { class: 'mt' }, '⬇️ אחרי העדכון:'),
    el('div', {}, r.after.title + ' | ' + r.after.when + (r.after.location ? ' | ' + r.after.location : '')),
    el('div', { class: 'small' }, 'המוזמנים יקבלו הודעת עדכון.'),
    el('div', { class: 'row' },
      el('button', { class: 'primary', onclick: async () => {
        busy(true); const x = await call('updateEvent', r.target.id, r.changes); busy(false);
        if (x.ok) { card.textContent = ''; $('text').value = ''; say('✅ עודכן: ' + x.title + ' | ' + x.when, 'ok'); } else fail(x);
      } }, 'אשר עדכון'),
      el('button', { onclick: () => { card.textContent = ''; } }, 'לא'))));
}

/* ---------- התקנה כאפליקציה ---------- */
if ('serviceWorker' in navigator) { navigator.serviceWorker.register('sw.js').catch(() => { /* לא קריטי */ }); }
boot();
