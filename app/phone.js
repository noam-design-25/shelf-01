'use strict';
/* The page may be opened over plain http on a home network, where the browser has no crypto.subtle, so SHA-256 is here. */
const RK = [], H0 = []; for (let n = 2, c = 0; c < 64; n++) { let p = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) { p = false; break; } if (p) { const f = x => (x - Math.floor(x)) * 4294967296 | 0; if (c < 8) H0.push(f(Math.sqrt(n))); RK.push(f(Math.cbrt(n))); c++; } }
function sha256(b) {
  const len = b.length, n = (len + 72 >> 6) << 6, m = new Uint8Array(n), h = [...H0], w = new Int32Array(64), v = new DataView(m.buffer), rr = (x, k) => x >>> k | x << 32 - k; m.set(b); m[len] = 128; v.setUint32(n - 4, len * 8);
  for (let o = 0; o < n; o += 64) {
    for (let i = 0; i < 64; i++) w[i] = i < 16 ? v.getInt32(o + i * 4) : (rr(w[i - 2], 17) ^ rr(w[i - 2], 19) ^ w[i - 2] >>> 10) + w[i - 7] + (rr(w[i - 15], 7) ^ rr(w[i - 15], 18) ^ w[i - 15] >>> 3) + w[i - 16] | 0;
    let [a, b2, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) { const t = k + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + (e & f ^ ~e & g) + RK[i] + w[i] | 0, u = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + (a & b2 ^ a & c ^ b2 & c) | 0; k = g; g = f; f = e; e = d + t | 0; d = c; c = b2; b2 = a; a = t + u | 0; }
    [a, b2, c, d, e, f, g, k].forEach((x, i) => { h[i] = h[i] + x | 0; });
  }
  const out = new Uint8Array(32); h.forEach((x, i) => new DataView(out.buffer).setInt32(i * 4, x)); return out;
}
const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join(''), unhex = s => Uint8Array.from(s.match(/../g), x => parseInt(x, 16)), join = (a, b) => { const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
function hmac(key, text) { const p = new Uint8Array(64); p.set(key); return hex(sha256(join(p.map(x => x ^ 92), sha256(join(p.map(x => x ^ 54), new TextEncoder().encode(text)))))); }

let pair = null, pc = null, link = null, ch = {}, live = false, ended = true, info = {}, since = 0, timers = [], tries = 0;
const stage = $('stage'), video = $('video'), ctl = m => { if (ch.ctl?.readyState === 'open') ch.ctl.send(JSON.stringify(m)); };
/* Opened from the internet, the page knows several computers and meets each of them through encrypted notes. Opened from the computer itself, it knows only that one. */
const BROKERS = (document.body.dataset.brokers || '').split(' ').filter(Boolean), WIDE = BROKERS.length > 0; let mine = [], meet = null;
const roomFor = p => ({ topic: hmac(unhex(p.key), 'karov-away-room').slice(0, 32), key: hmac(unhex(p.key), 'karov-away-key') }), good = p => p && /^[0-9a-f-]{36}$/.test(p.id) && /^[0-9a-f]{64}$/.test(p.key);
const pack = l => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(l)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), unpack = s => { try { return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))); } catch { return []; } };
function store() { try { localStorage.setItem('lineo', JSON.stringify(mine)); } catch {} history.replaceState(null, '', location.pathname + (mine.length ? '#all.' + pack(mine) : '')); } // in the address too, so a home screen icon carries it
function keep(p) {
  if (WIDE) { const had = mine.find(x => x.id === p.id), it = { id: p.id, key: p.key, name: String(info.name || had?.name || 'מחשב').slice(0, 60), platform: info.platform || had?.platform, hid: info.hid }; pair = it; mine = [it, ...mine.filter(x => x.id !== p.id && !(it.hid && x.hid === it.hid))].slice(0, 20); return store(); }
  pair = p; const s = `#${p.id}.${p.key}`; history.replaceState(null, '', '/' + s); try { localStorage.setItem('karov', s); } catch {} }
function load() {
  if (WIDE) { try { mine = JSON.parse(localStorage.getItem('lineo') || '[]').filter(good); } catch {} const h = location.hash; if (h.startsWith('#all.')) for (const p of unpack(h.slice(5))) if (good(p) && !mine.some(x => x.id === p.id)) mine.push(p); const m = /^#([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(h); store(); pair = m ? { id: m[1], key: m[2] } : mine.length === 1 ? mine[0] : null; return; }
  let s = location.hash; if (!s) try { s = localStorage.getItem('karov') || ''; } catch {} const m = /^#([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(s); pair = m && { id: m[1], key: m[2] }; }
const WHY = { expired: 'הקוד כבר לא בתוקף. במחשב: שליטה מהטלפון, ולסרוק קוד חדש', auth: 'הקוד כבר לא בתוקף. במחשב: שליטה מהטלפון, ולסרוק קוד חדש', fake: 'המחשב לא הוכיח את זהותו, ולכן החיבור נותק', lost: 'אין קשר למחשב. לבדוק ש־Lineo פתוח בו ושהטלפון באותה רשת Wi-Fi', capture: 'המחשב לא מצליח לצלם את המסך. ב־Mac צריך לאשר הקלטת מסך', off: 'מנותק', hours: 'המחשב לא מקבל חיבור עכשיו, לפי השעות שהוגדרו בו' };
function cover(t, again) { $('cover').hidden = false; $('status').textContent = t; $('again').hidden = !again; $('help').hidden = !again || !pair; $('name').textContent = info.name || pair?.name || 'Lineo'; $('mine').hidden = true; $('name').hidden = $('status').hidden = false; $('back').hidden = !again || !WIDE || !mine.length; hushList(); }
function hushList() { meet?.close(); meet = null; clearInterval(hushList.t); }
function home() { // every computer this phone may control, and which of them answers now
  hushList(); pair = null; info = {}; if (!mine.length) { cover('במחשב: שליטה מהטלפון, ולסרוק את הקוד עם המצלמה'); return; } $('cover').hidden = false; $('again').hidden = $('back').hidden = $('help').hidden = true; $('name').hidden = true; $('status').hidden = true; const up = new Map(), rooms = mine.map(p => ({ p, ...roomFor(p) }));
  const draw = () => $('mine').replaceChildren(...mine.map(p => { const li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span'), n = document.createElement('b'), w = document.createElement('small'), x = document.createElement('button'), on = Date.now() - (up.get(p.id) || 0) < 16000; li.className = on ? 'up' : ''; n.textContent = p.name; w.textContent = on ? 'זמין עכשיו' : 'לא עונה כרגע'; s.append(n, w); b.className = 'go'; b.append(icon('monitor'), s); b.onclick = () => { pair = p; connect(); }; x.className = 'del'; x.append(icon('trash')); x.setAttribute('aria-label', `הסרת ${p.name}`); x.onclick = () => { if (x.dataset.sure) { mine = mine.filter(y => y !== p); store(); home(); } else { x.dataset.sure = 1; x.style.color = '#ff8f8f'; w.textContent = 'לחיצה נוספת על הפח מסירה אותו'; setTimeout(() => { if (x.isConnected) draw(); }, 3000); } }; li.append(b, x); return li; }));
  draw(); $('mine').hidden = false; const m = meet = new Meeting(BROKERS, () => {}), ping = () => { for (const r of rooms) { const k = m.rooms.get(roomOf(r.topic, 'v')); if (k) m.send(roomOf(r.topic, 'h'), k.key, { t: 'ping' }); } }; for (const r of rooms) m.join(roomOf(r.topic, 'v'), r.key, x => { if (x.t === 'pong') { const first = !up.has(r.p.id); up.set(r.p.id, Date.now()); if (first) draw(); } }); let n = 0; hushList.t = setInterval(() => { ping(); if (++n % 6 === 0) draw(); }, 1500);
}
function stop(why) {
  if (ended) return; const was = live; ended = true; live = false; timers.forEach(clearTimeout); timers = []; ctl({ t: 'up' }); link?.close(); const p = pc; pc = null; setTimeout(() => p?.close(), 100); video.srcObject = null; $('type').blur();
  if (why === 'lost' && (was || tries) && tries < 20 && document.visibilityState === 'visible') { tries++; cover('החיבור נקטע, מתחבר מחדש…'); setTimeout(() => { if (ended) connect(); }, 1200); return; }
  tries = 0; if (why === 'expired' || why === 'auth') { if (WIDE && pair) { mine = mine.filter(x => x.id !== pair.id); store(); } pair = null; try { localStorage.removeItem('karov'); } catch {} }
  cover(WHY[why] || WHY.off, !!pair);
}
// The same line watcher as on a computer: a weak signal means fewer frames and no sound, so the control itself keeps answering
let roads = null, blink, line = null; const STEPS = ['phone', 'light', 'weak', 'rescue'];
async function watchLine(peer, alive) {
  let was = null; line = new Line(3); const first = lineOf([...(await peer.getStats()).values()]); if (first?.currentRoundTripTime) line.best = first.currentRoundTripTime * 1000;
  const t = setInterval(async () => { if (!alive()) return clearInterval(t); const s = [...(await peer.getStats()).values()], v = s.find(x => x.type === 'inbound-rtp' && x.kind === 'video'), p = lineOf(s); if (!v || !p) return; line.ask(ctl); files.calm(line.lag || 0, Math.min(line.best, 500)); if (was) { const got = v.packetsReceived - was.packetsReceived, lost = Math.max(0, v.packetsLost - was.packetsLost); if (line.feed(line.delay((p.currentRoundTripTime || 0) * 1000), got + lost > 20 ? lost / (got + lost) : 0, 60, false)) ctl({ t: 'settings', quality: STEPS[line.level], codec: 'auto' }); $('bScreen').title = ''; document.body.classList.toggle('weak', line.level > 1); } was = v; }, 1000);
}
function connect() {
  if (!pair) return cover(WHY.expired); ended = false; ch = {}; if (!tries) cover('מתחבר…'); let sid, greeted = false; const queue = [], used = pair, nv = hex(crypto.getRandomValues(new Uint8Array(16)));
  const peer = pc = new RTCPeerConnection({ bundlePolicy: 'max-bundle' }), alive = () => peer === pc && !ended; window.__pc = pc;
  ch.ctl = pc.createDataChannel('ctl'); ch.mouse = pc.createDataChannel('mouse', { ordered: false, maxRetransmits: 0 }); ch.files = pc.createDataChannel('files'); files = new Files(ch.files, { accept: async () => false, progress: sending }); const lane = pc.createDataChannel('lane', { ordered: false }), box = files; lane.onopen = () => box.lane(lane, true); roads?.close(); roads = new Roads(ctl, box, [], true); box.grow = () => roads.open(WIDE ? 10 : 3);
  pc.onicecandidate = e => e.candidate && sid && link.send({ t: 'sig', sid, data: { ice: e.candidate } });
  pc.onconnectionstatechange = () => { if (alive() && peer.connectionState === 'failed') stop('lost'); clearTimeout(blink); if (alive() && peer.connectionState === 'disconnected') blink = setTimeout(() => { if (alive() && peer.connectionState !== 'connected') stop('lost'); }, WIDE ? 10000 : 2500); };
  pc.ontrack = e => { if (!live) return; if ('jitterBufferTarget' in e.receiver) e.receiver.jitterBufferTarget = WIDE ? 20 : 0; if (video.srcObject !== e.streams[0]) { video.srcObject = e.streams[0]; video.play().catch(() => {}); } };
  ch.ctl.onclose = () => { if (alive()) stop('lost'); };
  let c = null, chain = Promise.resolve();
  const proof = role => hmac(unhex(used.key), JSON.stringify(['karov-1', role, c.nh, nv, c.fpHost, c.fpViewer]));
  ch.ctl.onmessage = e => { const m = parse(e.data); if (m.t === 'pong') return line?.answer(m.n); chain = chain.then(() => alive() && message(m)).catch(x => console.error(x)); };
  async function message(m) {
    if (m.t === 'hello' && !greeted) { greeted = true; c = { nh: String(m.nh), fpHost: fingerprint(peer.remoteDescription), fpViewer: fingerprint(peer.localDescription) }; ctl({ t: 'auth', nv, proofs: [], resume: { id: used.id, proof: proof('viewer') }, name: /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'טלפון', settings: { quality: 'phone', codec: 'auto' }, caps: ['fast'] }); }
    else if (m.t === 'wait' && !live) cover('לאשר במחשב…'); else if (m.t === 'no') stop(m.reason);
    else if (m.t === 'ok' && !live && c) { if (m.proof !== proof('host')) return stop('fake'); live = true; tries = 0; info = m.info || {}; files.fast = !!info.extra?.includes('fast'); if (m.pair) keep(m.pair); else keep(used); screens(info.displays); $('meta').textContent = info.platform === 'darwin' ? 'Cmd' : 'Win'; cover('ממתין לתמונה…'); timers.push(setTimeout(() => { if (alive() && !$('cover').hidden) stop('lost'); }, WIDE ? 40000 : 14000)); watchLine(peer, alive); }
    else if (!live) return; else if (m.t === 'lane' || m.t === 'lanes') roads?.heard(m).catch(() => {});
    else if (m.t === 'offer') { await peer.setRemoteDescription({ type: 'offer', sdp: m.sdp }); await peer.setLocalDescription(); if (alive()) ctl({ t: 'answer', sdp: tune(peer.localDescription.sdp) }); }
    else if (m.t === 'displays') screens(m.list); else if (m.t === 'display') shown = m.id; else if (m.t === 'nocapture') cover(WHY.capture); else if (m.t === 'end') stop('off');
  }
  let asks = 0; const hi = setInterval(() => { if (!alive() || greeted) return clearInterval(hi); if (peer.connectionState === 'connected') { ctl({ t: 'hi' }); if (++asks > (WIDE ? 40 : 10)) stop('lost'); } }, 400);
  timers.push(setTimeout(() => { if (alive() && !greeted) stop('lost'); }, WIDE ? 60000 : 12000));
  link = (WIDE ? h => connectAway({ ...roomFor(used), brokers: BROKERS }, h) : h => connectServer(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`, h))({
    open: l => l.send({ t: 'join', to: 'local' }), close: () => { if (alive() && !greeted) stop('lost'); },
    message: async m => {
      if (!alive()) return;
      if (m.t === 'error') stop('lost');
      else if (m.t === 'joined') { sid = m.sid; if (Array.isArray(m.ice) && m.ice.length) peer.setConfiguration({ iceServers: m.ice, bundlePolicy: 'max-bundle' }); await peer.setLocalDescription(); link.send({ t: 'sig', sid, data: { sdp: peer.localDescription } }); }
      else if (m.t === 'sig' && m.sid === sid) { if (m.data?.sdp?.type === 'answer') { await peer.setRemoteDescription(m.data.sdp); for (const i of queue) await peer.addIceCandidate(i).catch(() => {}); } else if (m.data?.ice) peer.remoteDescription ? await peer.addIceCandidate(m.data.ice).catch(() => {}) : queue.push(m.data.ice); }
      else if (m.t === 'bye' && !live) stop('lost');
    },
  });
}
// Photos and files from the phone land in the computer's downloads folder
let files, sentTimer; const jobs = new Map();
function sending(p) {
  const j = jobs.get(p.key) || {}; Object.assign(j, p); jobs.set(p.key, j); const all = [...jobs.values()], total = all.reduce((a, x) => a + (x.size || 0), 0), got = all.reduce((a, x) => a + (x.state === 'done' ? x.size : x.done || 0), 0), open = all.filter(x => !['done', 'failed', 'rejected'].includes(x.state)), bad = all.filter(x => ['failed', 'rejected'].includes(x.state)).length;
  $('sent').hidden = false; $('sent').textContent = open.length ? `שולח ${all.length > 1 ? all.length + ' קבצים' : 'קובץ'}, ${total ? Math.floor(got / total * 100) : 0}%` : bad ? 'חלק מהקבצים לא נשלחו' : 'נשלח. נמצא במחשב, בתיקיית ההורדות'; clearTimeout(sentTimer); if (!open.length) sentTimer = setTimeout(() => { $('sent').hidden = true; jobs.clear(); }, 4000);
}
$('bFile').onclick = () => { if (!live) return; if (!info.perms?.files) { $('sent').hidden = false; $('sent').textContent = 'קבלת קבצים כבויה במחשב'; setTimeout(() => { $('sent').hidden = true; }, 3000); return; } $('pick').click(); }; $('pick').onchange = e => { files.add([...e.target.files]); e.target.value = ''; };
let list = [], shown; function screens(l) { list = Array.isArray(l) ? l : []; $('bScreen').hidden = list.length < 2; shown ??= list.find(d => d.primary)?.id; }

/* ---------- picture: fits the stage, zooms, and follows the pointer ---------- */
let zoom = 1, cur = { x: .5, y: .5 }, fit = { w: 1, h: 1, x: 0, y: 0 };
function layout() {
  const W = stage.clientWidth, H = stage.clientHeight, vw = video.videoWidth || 16, vh = video.videoHeight || 9, k = Math.min(W / vw, H / vh) * zoom, w = vw * k, h = vh * k, off = (size, box, c) => size <= box ? (box - size) / 2 : Math.min(0, Math.max(box - size, box / 2 - c * size));
  fit = { w, h, x: off(w, W, cur.x), y: off(h, H, cur.y) }; video.style.width = w + 'px'; video.style.height = h + 'px'; video.style.transform = `translate(${fit.x}px,${fit.y}px)`; $('dot').hidden = !live; $('dot').style.transform = `translate(${fit.x + cur.x * w}px,${fit.y + cur.y * h}px)`;
}
new ResizeObserver(layout).observe(stage); video.addEventListener('resize', layout); video.addEventListener('playing', () => { $('cover').hidden = true; layout(); });

/* ---------- touch ---------- */
const clamp = v => Math.min(1, Math.max(0, v)), direct = () => $('bTouch').getAttribute('aria-pressed') === 'true'; let seq = 0, due = false;
function moved() { layout(); if (due) return; due = true; requestAnimationFrame(() => { due = false; if (ch.mouse?.readyState === 'open') ch.mouse.send(JSON.stringify({ n: ++seq, ...cur })); }); }
const press = (b, d) => ctl({ t: 'b', b, d, ...cur }), click = b => { press(b, true); press(b, false); };
function hold(v) { if (held === v) return; held = v; $('dot').classList.toggle('held', v); press(0, v); if (v) navigator.vibrate?.(15); }
const fingers = new Map(); let g = null, held = false;
const point = e => { const r = stage.getBoundingClientRect(); return { x: clamp((e.clientX - r.left - fit.x) / fit.w), y: clamp((e.clientY - r.top - fit.y) / fit.h) }; };
const two = () => { const [a, b] = [...fingers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
stage.addEventListener('pointerdown', e => {
  if (!live) return; e.preventDefault(); try { stage.setPointerCapture(e.pointerId); } catch {} fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 1) { g = { t: performance.now(), go: 0, n: 1 }; if (direct()) { cur = point(e); moved(); } g.timer = setTimeout(() => { if (g && g.n === 1 && !g.moving) hold(true); }, 420); }
  else if (fingers.size === 2) { clearTimeout(g?.timer); if (held) hold(false); g = { ...g, t: g.t, n: 2, moving: false, start: two(), last: two(), z: zoom }; }
});
stage.addEventListener('pointermove', e => {
  const f = fingers.get(e.pointerId); if (!f || !g) return; const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY;
  if (g.n === 1) {
    g.go += Math.hypot(dx, dy); if (!g.moving && g.go > 7) { g.moving = true; clearTimeout(g.timer); } if (!g.moving && !held) return;
    if (direct()) cur = point(e); else { const sp = Math.min(2.6, 1 + Math.hypot(dx, dy) / 14); cur = { x: clamp(cur.x + dx * sp / fit.w), y: clamp(cur.y + dy * sp / fit.h) }; } moved();
  } else if (fingers.size === 2) {
    const n = two(); if (!g.mode && Math.abs(n.d - g.start.d) > 28) g.mode = 'zoom'; else if (!g.mode && Math.hypot(n.x - g.start.x, n.y - g.start.y) > 10) g.mode = 'scroll';
    if (g.mode) g.moving = true; if (g.mode === 'zoom') { zoom = Math.min(6, Math.max(1, g.z * n.d / g.start.d)); layout(); } if (g.mode === 'scroll') ctl({ t: 'w', dx: (g.last.x - n.x) * 2, dy: (g.last.y - n.y) * 2, ...cur }); g.last = n;
  }
});
function lift(e) {
  if (!fingers.delete(e.pointerId) || !g) return; if (fingers.size) return; clearTimeout(g.timer); const quick = performance.now() - g.t < 380;
  if (held) hold(false); else if (!g.moving && quick && e.type === 'pointerup') click(g.n === 2 ? 2 : 0); g = null;
}
stage.addEventListener('pointerup', lift); stage.addEventListener('pointercancel', lift); document.addEventListener('gesturestart', e => e.preventDefault()); document.addEventListener('contextmenu', e => e.preventDefault());

/* ---------- keys ---------- */
const mods = new Set(), side = m => m + 'Left', key = (c, d) => ctl({ t: 'k', c, d });
function tapKey(c, extra = []) { const m = [...new Set([...mods, ...extra])]; m.forEach(x => key(side(x), true)); key(c, true); key(c, false); m.reverse().forEach(x => key(side(x), false)); if (mods.size) { mods.clear(); showMods(); } }
const showMods = () => document.querySelectorAll('[data-m]').forEach(b => b.setAttribute('aria-pressed', mods.has(b.dataset.m)));
const quiet = b => b.addEventListener('pointerdown', e => e.preventDefault()); // keeps the phone's keyboard open
document.querySelectorAll('[data-m]').forEach(b => { quiet(b); b.onclick = () => { const m = b.dataset.m; mods.has(m) ? mods.delete(m) : mods.add(m); showMods(); }; });
document.querySelectorAll('[data-k]').forEach(b => {
  const d = b.dataset, cmd = () => [...(d.cmd ? [info.platform === 'darwin' ? 'Meta' : 'Control'] : []), ...(d.shift ? ['Shift'] : [])], go = () => tapKey(d.k, cmd()); let t; quiet(b);
  b.addEventListener('pointerdown', () => { go(); navigator.vibrate?.(8); if (d.rep) t = setTimeout(function r() { go(); t = setTimeout(r, 70); }, 380); }); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, () => clearTimeout(t));
  b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
});
// Whatever the phone's keyboard does (Hebrew, autocorrect, dictation), send the difference
const T = $('type'); let old = '';
function reset() { T.value = old = '\u200b'.repeat(12); T.setSelectionRange(12, 12); }
T.addEventListener('input', () => {
  const now = T.value; let i = 0; while (i < old.length && i < now.length && old[i] === now[i]) i++;
  const gone = [...old.slice(i)].length, add = now.slice(i).replace(/\u200b/g, ''); old = now; for (let k = 0; k < gone; k++) tapKey('Backspace');
  add.split('\n').forEach((s, n) => { if (n) tapKey('Enter'); if (!s) return; const one = [...s].length === 1 && /^[a-z0-9]$/i.test(s); if (mods.size && one) tapKey(/\d/.test(s) ? 'Digit' + s : 'Key' + s.toUpperCase()); else ctl({ t: 'x', s }); });
  if (now.length > 300 || now.length < 3) reset();
});
const pressed = (id, v) => { $(id).setAttribute('aria-pressed', v); return v; }, isOn = id => $(id).getAttribute('aria-pressed') === 'true';
$('bKeys').onclick = () => { const v = pressed('bKeys', !isOn('bKeys')); $('keys').hidden = !v; if (v) { pressed('bEdit', false); $('edit').hidden = true; reset(); T.focus({ preventScroll: true }); } else T.blur(); };
T.addEventListener('blur', () => { mods.clear(); showMods(); setTimeout(() => { if (document.activeElement !== T) { pressed('bKeys', false); $('keys').hidden = true; } }, 150); });
$('bEdit').onclick = () => { const v = pressed('bEdit', !isOn('bEdit')); T.blur(); pressed('bKeys', false); $('keys').hidden = true; $('edit').hidden = !v; };
$('bTouch').onclick = () => pressed('bTouch', !direct());
$('bSound').onclick = () => { video.muted = isOn('bSound'); pressed('bSound', !video.muted); $('bSound').firstChild.replaceWith(icon(video.muted ? 'mute' : 'sound')); video.play().catch(() => {}); };
$('bScreen').onclick = () => { const i = list.findIndex(d => d.id === shown); shown = list[(i + 1) % list.length].id; ctl({ t: 'display', id: shown }); };
$('bPaste').onclick = async () => { const t = await navigator.clipboard?.readText?.().catch(() => ''); for (let i = 0; t && i < Math.min(t.length, 5000); i += 400) ctl({ t: 'x', s: t.slice(i, i + 400) }); }; $('bPaste').hidden = !navigator.clipboard?.readText;
$('bOff').onclick = () => { ctl({ t: 'leave' }); stop('off'); }; $('again').onclick = () => connect(); $('back').onclick = home; if (WIDE) { WHY.lost = 'המחשב לא עונה. לבדוק שהוא דולק, מחובר לאינטרנט, וש־Lineo פתוח בו'; WHY.declined = 'החיבור לא אושר במחשב'; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') ctl({ t: 'up' }); else if (ended && pair && $('status').textContent === T(WHY.lost)) connect(); });
load(); if (pair) connect(); else if (WIDE) home(); else cover('במחשב: שליטה מהטלפון, ולסרוק את הקוד עם המצלמה');
// Another computer's link, opened while this page is already open, changes only the end of the address
addEventListener('hashchange', () => { if (!WIDE || !/^#[0-9a-f-]{36}\.[0-9a-f]{64}$/.test(location.hash)) return; ctl({ t: 'leave' }); if (!ended) stop('off'); tries = 0; info = {}; load(); connect(); });
const langShow = () => { $('lang').textContent = langNow() === 'en' ? 'עברית' : 'English'; }; langShow();
$('lang').onclick = () => { const l = langNow() === 'en' ? 'he' : 'en'; try { localStorage.setItem('lineo-lang', l); } catch {} setLang(l); langShow(); };
