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
let blind = false; const goBack = () => { more(false); if (live) ctl({ t: 'leave' }); if (!ended) stop('off'); if (WIDE && mine.length) home(); };
const WHY = { expired: 'הקוד כבר לא בתוקף. במחשב: שליטה מהטלפון, ולסרוק קוד חדש', auth: 'הקוד כבר לא בתוקף. במחשב: שליטה מהטלפון, ולסרוק קוד חדש', fake: 'המחשב לא הוכיח את זהותו, ולכן החיבור נותק', lost: 'אין קשר למחשב. לבדוק ש־DeskLink פתוח בו ושהטלפון באותה רשת Wi-Fi', capture: 'המחשב לא מצליח לצלם את המסך. ב־Mac צריך לאשר הקלטת מסך', off: 'מנותק', nonet: 'אין קשר לשרתי התיאום. לבדוק שיש אינטרנט בטלפון', asleep: 'המחשב לא עונה. לבדוק שהוא דולק, מחובר לאינטרנט, וש־DeskLink פתוח בו', blocked: 'המחשב ענה, אבל הרשת חוסמת חיבור ישיר. לנסות מרשת אחרת, או להגדיר במחשב שרת ממסר: הגדרות, חיבור מרחוק', hours: 'המחשב לא מקבל חיבור עכשיו, לפי השעות שהוגדרו בו' };
function cover(t, again) { $('join').hidden = true; $('add').hidden = !WIDE || !!pair; $('cover').hidden = false; $('status').textContent = t; $('again').hidden = !again; $('name').textContent = info.name || pair?.name || 'DeskLink'; $('mine').hidden = true; $('name').hidden = $('status').hidden = false; $('tech').hidden = true; $('cover').className = again || !pair ? '' : 'busy'; { const s = pair && WIDE && shot(pair.id); $('art').hidden = !s; if (s) $('artPic').src = s; } $('back').hidden = !WIDE || !mine.length || !again && !pair; hushList(); }
function hushList() { meet?.close(); meet = null; clearInterval(hushList.t); }
// A computer that is far away: its number and the password chosen for it become the key of the meeting room, here on the phone
async function entryPair(num, pass) { const id = num.toLowerCase().replace(/[^a-z0-9]/g, ''), k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']), b = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('lineo-entry:' + id), iterations: 600000 }, k, 256)); return { id: hmac(b, 'lineo-entry-id').slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-'), key: hex(b), entry: true }; }
function joinForm(say = '') { hushList(); pair = null; info = {}; $('cover').hidden = false; $('cover').className = 'form'; for (const i of ['mine', 'name', 'status', 'tech', 'again', 'art', 'install', 'add']) $(i).hidden = true; $('join').hidden = false; $('joinSay').textContent = say; $('back').hidden = !mine.length; if (say) (($('joinNum').value ? $('joinPass') : $('joinNum'))).focus(); }
$('add').onclick = () => joinForm();
const tidy = v => /^[\d\s-]*$/.test(v) ? v.replace(/\D/g, '').slice(0, 10).replace(/^(\d{3})(\d{1,3})?(\d{1,4})?$/, (m, a, b, c) => [a, b, c].filter(Boolean).join(' ')) : v;
$('joinNum').oninput = () => { const i = $('joinNum'), v = i.value, both = /(\d{3}[ -]?\d{3}[ -]?\d{4}|[a-z2-9]{3}-[a-z2-9]{3}-[a-z2-9]{3})[\s\S]*?(?:סיסמה|Password):\s*(\S+)/i.exec(v); $('joinSay').textContent = ''; if (both) { i.value = tidy(both[1]); $('joinPass').value = both[2]; return; } if (i.selectionStart === v.length) { const t = tidy(v); if (t !== v) i.value = t; if (/^\d{3} \d{3} \d{4}$/.test(t)) $('joinPass').focus(); } }; // the copied text from the computer fills both
$('joinAbc').onclick = () => { $('joinNum').inputMode = 'text'; $('joinNum').placeholder = 'abc-def-ghj'; $('joinAbc').hidden = true; $('joinNum').focus(); };
$('join').onsubmit = async e => {
  e.preventDefault(); const n = $('joinNum').value.trim(), p = $('joinPass').value, link = /#([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(n); if (link) { pair = { id: link[1], key: link[2] }; $('joinNum').value = ''; tries = 0; return connect(); }
  if (/^\d{1,3}(\.\d{1,3}){3}/.test(n)) { $('joinSay').textContent = 'זו כתובת של הרשת הביתית, והיא לא עובדת מכאן. צריך את ה"מספר" שמופיע במחשב מעל הסיסמה. אם אין שם מספר, DeskLink במחשב עוד לא התעדכן'; return $('joinNum').focus(); }
  { const l = n.toLowerCase().replace(/[^a-z0-9]/g, ''); if (!/^(\d{10}|[a-z2-9]{9})$/.test(l)) { $('joinSay').textContent = 'במספר יש 10 ספרות. הוא מופיע במסך הראשי של DeskLink במחשב'; return $('joinNum').focus(); } } if (!p) return $('joinPass').focus();
  $('joinGo').disabled = true; $('joinSay').textContent = 'רגע…'; try { pair = await entryPair(n, p.trim()); tries = 0; connect(); } catch (x) { console.error(x); $('joinSay').textContent = 'הדפדפן הזה לא תומך בכניסה עם סיסמה'; } $('joinGo').disabled = false;
};
function home() { // every computer this phone may control, and which of them answers now
  hushList(); pair = null; info = {}; if (!mine.length) return joinForm(); $('join').hidden = true; $('add').hidden = false; $('cover').hidden = false; $('again').hidden = $('back').hidden = true; $('install').hidden = !installSay(); $('name').hidden = $('status').hidden = $('art').hidden = $('tech').hidden = true; $('cover').className = 'list'; const up = new Map(), rooms = mine.map(p => ({ p, ...roomFor(p) }));
  const draw = () => $('mine').replaceChildren(...mine.map(p => { const li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span'), n = document.createElement('b'), w = document.createElement('small'), x = document.createElement('button'), on = Date.now() - (up.get(p.id) || 0) < 16000; li.className = on ? 'up' : ''; n.textContent = p.name; w.textContent = on ? 'זמין עכשיו' : 'לא עונה כרגע'; s.append(n, w); b.className = 'go'; const pic = shot(p.id); if (pic) { const im = document.createElement('img'); im.src = pic; im.alt = ''; b.append(im); } else { const e = document.createElement('i'); e.className = 'none'; e.append(icon('monitor')); b.append(e); } b.append(s); b.onclick = () => { pair = p; connect(); }; x.className = 'del'; x.append(icon('trash')); x.setAttribute('aria-label', `הסרת ${p.name}`); x.onclick = () => { if (x.dataset.sure) { mine = mine.filter(y => y !== p); store(); home(); } else { x.dataset.sure = 1; x.style.color = '#ff8f8f'; w.textContent = 'לחיצה נוספת על הפח מסירה אותו'; setTimeout(() => { if (x.isConnected) draw(); }, 3000); } }; li.append(b, x); return li; }));
  draw(); $('mine').hidden = false; const m = meet = new Meeting(BROKERS, () => {}), ping = () => { for (const r of rooms) { const k = m.rooms.get(roomOf(r.topic, 'v')); if (k) m.send(roomOf(r.topic, 'h'), k.key, { t: 'ping' }); } }; for (const r of rooms) m.join(roomOf(r.topic, 'v'), r.key, x => { if (x.t === 'pong') { const first = !up.has(r.p.id); up.set(r.p.id, Date.now()); if (first) draw(); } }); let n = 0; hushList.t = setInterval(() => { ping(); if (++n % 6 === 0) draw(); }, 1500);
}
const ways = (d, more = '') => [...new Set([...((d?.sdp || '') + more).matchAll(/ typ (\w+)/g)].map(x => x[1]))].join('+') || 'none'; let deep = 0, tech = '', seenIce = ''; // deep: how many returns are worth trying, many after a picture was already seen
let heard = false, lastWhy = '', iceNow = []; // heard: the computer answered, even if the picture never came
function stop(why) {
  if (ended) return; const was = live; if (was) deep = 20; if (why === 'lost' && WIDE && !was) why = !link?.up?.() ? 'nonet' : heard ? 'blocked' : 'asleep'; lastWhy = why; tech = was ? '' : `${(link?.up?.() ?? '-')} · ${heard ? 1 : 0} · ${ways(pc?.localDescription)} · ${ways(pc?.remoteDescription, seenIce)} · ${iceNow.some(x => x.username) ? 'relay' : 'direct'}`; if (was) snap(); around(false); ended = true; live = false; timers.forEach(clearTimeout); timers = []; ctl({ t: 'up' }); if (why !== 'off' || !was) link?.send({ t: 'bye' }); link?.close(); const p = pc; pc = null; setTimeout(() => p?.close(), 100); video.srcObject = null; call.end(); $('type').blur();
  if ((pair?.entry ? why === 'blocked' : ['lost', 'nonet', 'asleep', 'blocked'].includes(why)) && tries < (deep || (heard ? 2 : 1)) && document.visibilityState === 'visible') { tries++; cover(deep ? 'החיבור נקטע, מתחבר מחדש…' : 'עוד ניסיון…'); setTimeout(() => { if (ended) connect(); }, 1200); return; }
  tries = deep = 0; if (pair?.entry && ['lost', 'asleep', 'expired', 'auth'].includes(why)) { return joinForm(why === 'asleep' || why === 'lost' ? 'לא מצאתי מחשב עם המספר והסיסמה האלה. הסיסמה מתחלפת, אז כדאי להסתכל שוב במסך, ולוודא שהמחשב מחובר לאינטרנט' : 'המחשב לא קיבל את הסיסמה'); }
  if (why === 'expired' || why === 'auth') { if (WIDE && pair) { mine = mine.filter(x => x.id !== pair.id); store(); } pair = null; try { localStorage.removeItem('karov'); } catch {} }
  if (window.deskLinkUpdate.due && why === 'off') return fresh(); cover(WHY[why] || WHY.off, !!pair); $('tech').hidden = !tech || why === 'off'; $('tech').textContent = tech;
}
// The same line watcher as on a computer: a weak signal means fewer frames and no sound, so the control itself keeps answering
let roads = null, blink, line = null; const STEPS = ['hand', 'light', 'weak', 'rescue'], step = () => STEPS[line?.level || 0].replace('hand', info.extra?.includes('clear') ? 'hand' : 'phone');
async function watchLine(peer, alive) {
  let was = null; line = new Line(3); const first = lineOf([...(await peer.getStats()).values()]); if (first?.currentRoundTripTime) line.best = first.currentRoundTripTime * 1000;
  const t = setInterval(async () => { if (!alive()) return clearInterval(t); const s = [...(await peer.getStats()).values()], v = s.find(x => x.type === 'inbound-rtp' && x.kind === 'video' && x.mid !== window.camMid), p = lineOf(s); if (!v || !p) return; line.ask(ctl); files.calm(line.lag || 0, Math.min(line.best, 500)); if (was) { const got = v.packetsReceived - was.packetsReceived, lost = Math.max(0, v.packetsLost - was.packetsLost); if (showMs(line.delay((p.currentRoundTripTime || 0) * 1000)) && !$('qual').value && line.feed(line.delay((p.currentRoundTripTime || 0) * 1000), got + lost > 20 ? lost / (got + lost) : 0, 60, false)) ctl({ t: 'settings', quality: step(), codec: 'auto' }); $('bScreen').title = ''; document.body.classList.toggle('weak', line.level > 1); } was = v; }, 1000);
}
function connect() {
  if (!pair) return cover(WHY.expired); ended = heard = false; seenIce = ''; ch = {}; if (!tries) cover(WIDE ? 'מחפש את המחשב…' : 'מתחבר…'); let sid, greeted = false; const queue = [], used = pair, nv = hex(crypto.getRandomValues(new Uint8Array(16)));
  const peer = pc = new RTCPeerConnection({ bundlePolicy: 'max-bundle' }), alive = () => peer === pc && !ended; window.__pc = pc;
  ch.ctl = pc.createDataChannel('ctl'); ch.mouse = pc.createDataChannel('mouse', { ordered: false, maxRetransmits: 0 }); ch.files = pc.createDataChannel('files'); const left = files?.left || files?.carry || []; files?.lost?.(); files = new Files(ch.files, { accept: async () => false, progress: sending }); files.carry = left; const lane = pc.createDataChannel('lane', { ordered: false }), box = files; lane.onopen = () => box.lane(lane, true); roads?.close(); roads = new Roads(ctl, box, [], true); { const r = roads; Object.defineProperty(r, 'ice', { get: () => iceNow }); } box.grow = () => roads.open(WIDE ? 10 : 3);
  pc.onicecandidate = e => e.candidate && sid && link.send({ t: 'sig', sid, data: { ice: e.candidate } });
  pc.onconnectionstatechange = () => { if (alive() && peer.connectionState === 'failed') stop('lost'); clearTimeout(blink); if (alive() && peer.connectionState === 'disconnected') blink = setTimeout(() => { if (alive() && peer.connectionState !== 'connected') stop('lost'); }, WIDE ? 10000 : 2500); };
  pc.ontrack = e => { if (!live) return; if (!e.streams[0]) { if (e.track.kind === 'video') return call.track(e.track); $('voice').srcObject = new MediaStream([e.track]); return $('voice').play().catch(() => {}); } if ('jitterBufferTarget' in e.receiver) e.receiver.jitterBufferTarget = WIDE ? 20 : 0; if (video.srcObject !== e.streams[0]) { video.srcObject = e.streams[0]; video.play().catch(() => {}); } };
  ch.ctl.onclose = () => { if (alive()) stop('lost'); };
  let c = null, chain = Promise.resolve();
  const proof = role => hmac(unhex(used.key), JSON.stringify(['karov-1', role, c.nh, nv, c.fpHost, c.fpViewer]));
  ch.ctl.onmessage = e => { const m = parse(e.data); if (m.t === 'pong') return line?.answer(m.n); chain = chain.then(() => alive() && message(m)).catch(x => console.error(x)); };
  async function message(m) {
    if (m.t === 'hello' && !greeted) { greeted = true; c = { nh: String(m.nh), fpHost: fingerprint(peer.remoteDescription), fpViewer: fingerprint(peer.localDescription) }; ctl({ t: 'auth', nv, proofs: [], resume: { id: used.id, proof: proof('viewer') }, named: !!LOOK.name.trim(), name: LOOK.name.trim() ? LOOK.name.trim() : /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'טלפון', settings: { quality: $('qual').value || 'phone', codec: 'auto' }, caps: ['fast', 'talk', 'cam'] }); }
    else if (m.t === 'wait' && !live) cover('עכשיו מאשרים במחשב: "לאפשר תמיד" יזכור את הטלפון'); else if (m.t === 'no') stop(m.reason);
    else if (m.t === 'ok' && !live && c) { if (m.proof !== proof('host')) return stop('fake'); live = true; tries = 0; info = m.info || {}; if (LOOK.sound && !isOn('bSound')) setTimeout(() => $('bSound').click(), 300); files.fast = !!info.extra?.includes('fast'); if (files.fast && files.carry?.length && info.perms?.files) { const l = files.carry; files.carry = null; setTimeout(() => files.add(l), 800); } if (!$('qual').value && info.extra?.includes('clear')) ctl({ t: 'settings', quality: 'hand', codec: 'auto' }); if (m.pair) { keep(m.pair); $('joinPass').value = ''; $('joinNum').value = ''; } else if (!used.entry) keep(used); // let in for this time only: nothing to keep
      screens(info.displays); around(true); $('meta').textContent = info.platform === 'darwin' ? 'Cmd' : 'Win'; cover('ממתין לתמונה…'); timers.push(setTimeout(() => { if (alive() && !$('cover').hidden) stop('lost'); }, WIDE ? 40000 : 14000)); watchLine(peer, alive); }
    else if (!live) return; else if (m.t === 'lane' || m.t === 'lanes') roads?.heard(m).catch(() => {});
    else if (m.t === 'offer') { await peer.setRemoteDescription({ type: 'offer', sdp: m.sdp }); call.offer(peer, m); await peer.setLocalDescription(); if (alive()) ctl({ t: 'answer', sdp: tune(peer.localDescription.sdp) }); }
    else if (m.t === 'cam') call.there(!!m.on); else if (m.t === 'displays') screens(m.list); else if (m.t === 'perms') { info.perms = m.perms || {}; call.show(); powersShow(); } else if (m.t === 'veil') { document.body.classList.toggle('veiled', !!m.on); toast(m.on ? 'המסך מוסתר כרגע במחשב השני. התמונה תחזור כשיציגו אותו שם' : '', 3600000); } else if (m.t === 'guarded') toast(m.on && $('cover').hidden ? DARK[m.why] || DARK.guest : '', 3600000); else if (m.t === 'display' && blind) { blind = false; if (video.videoWidth) $('cover').hidden = true; } else if (m.t === 'power') $('powSay').textContent = m.ok ? m.kind === 'cancel' ? 'בוטל' : 'המחשב קיבל את הבקשה. יש למי שיושב שם 15 שניות לבטל' : 'לא מותר מהטלפון הזה'; else if (m.t === 'say' && typeof m.text === 'string') toast(m.text.slice(0, 300), 9000); else if (m.t === 'display') shown = m.id; else if (m.t === 'nocapture') { blind = true; cover(darkSay(m)); $('back').hidden = !WIDE; } else if (m.t === 'end') stop('off');
  }
  let asks = 0; const hi = setInterval(() => { if (!alive() || greeted) return clearInterval(hi); if (peer.connectionState === 'connected') { ctl({ t: 'hi' }); if (++asks > (WIDE ? 40 : 10)) stop('lost'); } }, 400);
  timers.push(setTimeout(() => { if (alive() && !greeted) stop('lost'); }, WIDE ? 60000 : 12000));
  link = (WIDE ? h => connectAway({ ...roomFor(used), brokers: BROKERS }, h) : h => connectServer(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`, h))({
    open: l => l.send({ t: 'join', to: 'local' }), close: () => { if (alive() && !greeted) stop('lost'); },
    message: async m => {
      if (!alive()) return;
      if (m.t === 'error') stop('lost');
      else if (m.t === 'joined') { sid = m.sid; heard = true; iceNow = Array.isArray(m.ice) ? m.ice : []; if (!tries) cover('המחשב ענה, מתחבר…'); if (Array.isArray(m.ice) && m.ice.length) peer.setConfiguration({ iceServers: m.ice, bundlePolicy: 'max-bundle' }); await peer.setLocalDescription(); link.send({ t: 'sig', sid, data: { sdp: peer.localDescription } }); }
      else if (m.t === 'sig' && m.sid === sid) { if (m.data?.sdp?.type === 'answer') { await peer.setRemoteDescription(m.data.sdp); for (const i of queue) await peer.addIceCandidate(i).catch(() => {}); } else if (m.data?.ice && (seenIce += ' ' + m.data.ice.candidate)) peer.remoteDescription ? await peer.addIceCandidate(m.data.ice).catch(() => {}) : queue.push(m.data.ice); }
      else if (m.t === 'bye' && !live) stop('lost');
    },
  });
}
// Photos and files from the phone land in the computer's downloads folder
let files, sentTimer; const jobs = new Map();
function sending(p) {
  if (p.state === 'gone') { jobs.delete(p.key); return; } const j = jobs.get(p.key) || {}; Object.assign(j, p); jobs.set(p.key, j); const all = [...jobs.values()], total = all.reduce((a, x) => a + (x.size || 0), 0), got = all.reduce((a, x) => a + (x.state === 'done' ? x.size : x.done || 0), 0), held = all.some(x => x.state === 'paused'), open = all.filter(x => !['done', 'failed', 'rejected', 'full', 'paused'].includes(x.state)), bad = all.filter(x => ['failed', 'rejected', 'full'].includes(x.state)).length;
  $('sent').hidden = false; $('sent').textContent = open.length ? `שולח ${all.length > 1 ? all.length + ' קבצים' : 'קובץ'}, ${total ? Math.floor(got / total * 100) : 0}%` : held ? 'הקשר נקטע. השליחה תמשיך מאותה נקודה' : all.some(x => x.state === 'full') ? 'אין מספיק מקום במחשב' : bad ? 'חלק מהקבצים לא נשלחו' : 'נשלח. נמצא במחשב, בתיקיית ההורדות'; clearTimeout(sentTimer); if (!open.length && !held) sentTimer = setTimeout(() => { $('sent').hidden = true; jobs.clear(); }, 4000);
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
function hold(v) { if (held === v) return; held = v; $('dot').classList.toggle('held', v); press(0, v); if (v) buzz(15); }
const fingers = new Map(); let g = null, held = false;
const point = e => { const r = stage.getBoundingClientRect(); return { x: clamp((e.clientX - r.left - fit.x) / fit.w), y: clamp((e.clientY - r.top - fit.y) / fit.h) }; };
const two = () => { const [a, b] = [...fingers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
const pad = $('pad'), touchy = e => e.currentTarget === stage && direct(), surfaces = [stage, pad];
// As on a laptop: touch, then touch again and move, and the window comes along. The button of a touch is let go a moment late, so the second touch can carry on with it.
let latch = false, grips = 0, tapped = null; // latch: the drag button is on; grips: a mouse button is held by another finger
const tapDone = () => { if (!tapped) return; clearTimeout(tapped); tapped = null; press(0, false); };
const down = e => {
  if (!live) return; e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 1) { const carry = !!tapped && !touchy(e); if (carry) { clearTimeout(tapped); tapped = null; } else tapDone(); g = { t: performance.now(), go: 0, n: 1, carry }; if (touchy(e)) { cur = g.from = point(e); moved(); } if (!grips && !latch && !carry) g.timer = setTimeout(() => { if (g && g.n === 1 && !g.moving) hold(true); }, 420); }
  else if (fingers.size === 2) { clearTimeout(g?.timer); if (g?.carry && !held) press(0, false); if (held && !latch) hold(false); if (g) g.carry = false; g = { ...g, t: g.t, n: 2, moving: false, start: two(), last: two(), z: zoom }; }
};
const drag = e => {
  const f = fingers.get(e.pointerId); if (!f || !g) return; const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY;
  if (g.n === 1) {
    g.go += Math.hypot(dx, dy); if (!g.moving && g.go > (g.carry ? 3 : 7)) { g.moving = true; clearTimeout(g.timer); if (g.carry && !held) { held = true; $('dot').classList.add('held'); buzz(15); } else if (touchy(e) && !held && !grips) { cur = g.from; hold(true); } } if (!g.moving && !held) return;
    if (touchy(e)) cur = point(e); else { const sp = Math.min(2.6, .4 + Math.hypot(dx, dy) / 6.5) * LOOK.speed; /* slow is exact, enough for the edge of a window */ cur = { x: clamp(cur.x + dx * sp / fit.w), y: clamp(cur.y + dy * sp / fit.h) }; } moved();
  } else if (fingers.size === 2) {
    const n = two(); const open = Math.abs(n.d - g.start.d), slide = Math.hypot(n.x - g.start.x, n.y - g.start.y); if (!g.mode && open > 14 && open > slide * 1.3) g.mode = 'zoom'; else if (!g.mode && slide > 12 && slide >= open) g.mode = 'scroll';
    if (g.mode) g.moving = true; if (g.mode === 'zoom') { setZoom(g.z * n.d / g.start.d); } if (g.mode === 'scroll') roll((g.last.x - n.x) * 2, (g.last.y - n.y) * 2); g.last = n;
  }
};
const setZoom = z => { zoom = Math.min(6, Math.max(1, z)); $('zOut').hidden = zoom <= 1; layout(); }; $('zIn').onclick = () => setZoom(zoom * 1.5); $('zOut').onclick = () => setZoom(zoom < 1.6 ? 1 : zoom / 1.5);
const roll = (dx, dy) => { const k = LOOK.wheel * (LOOK.flip ? -1 : 1); ctl({ t: 'w', dx: dx * k, dy: dy * k, ...cur }); };
function lift(e) {
  if (!fingers.delete(e.pointerId) || !g) return; if (fingers.size) return; clearTimeout(g.timer); const quick = performance.now() - g.t < 380;
  if (latch) { g = null; return; }
  if (held) hold(false); else if (g.carry) { press(0, false); if (e.type === 'pointerup') click(0); }
  else if (!g.moving && quick && !grips && e.type === 'pointerup') { if (g.n === 2) click(2); else if (touchy(e)) click(0); else { press(0, true); tapped = setTimeout(tapDone, 160); } } g = null;
}
for (const x of surfaces) { x.addEventListener('pointerdown', down); x.addEventListener('pointermove', drag); x.addEventListener('pointerup', lift); x.addEventListener('pointercancel', lift); } document.addEventListener('gesturestart', e => e.preventDefault()); document.addEventListener('contextmenu', e => e.preventDefault());

/* ---------- how it looks and feels on this phone ---------- */
const LOOK0 = { key: 1, text: 1, cur: 1, pad: 1, speed: 1, wheel: 1, legend: 'both', lap: 'both', flip: false, buzz: true, name: '', qual: '', sound: false, auto: false, touch: false, nav: ['bKeys', 'bLap', 'bMouse', 'bShort', 'bFile'] }; let LOOK = { ...LOOK0 };
try { const l = JSON.parse(localStorage.getItem('lineo-look') || '{}'); for (const k in LOOK0) if (typeof l[k] === typeof LOOK0[k] && (typeof l[k] !== 'number' || l[k] >= .3 && l[k] <= 3)) LOOK[k] = l[k]; if (!Array.isArray(LOOK.nav)) LOOK.nav = LOOK0.nav; } catch {}
const native = m => { try { window.webkit?.messageHandlers?.lineo?.postMessage(m); } catch {} }; // the iPhone app around this page, when there is one
function buzz(n) { if (!LOOK.buzz) return; if (navigator.vibrate) navigator.vibrate(n); else native({ t: 'buzz', strong: n > 10 }); }
function dress() {
  const r = document.documentElement; for (const k of ['key', 'text', 'cur', 'pad']) r.style.setProperty('--' + k, LOOK[k]); r.dataset.legend = LOOK.legend; r.dataset.lap = LOOK.lap; for (const b of LOOK0.nav) $(b).hidden = !LOOK.nav.includes(b);
  document.querySelectorAll('[data-look]').forEach(e => { e.type === 'checkbox' ? e.checked = LOOK[e.dataset.look] : e.value = LOOK[e.dataset.look]; }); $('lookLang').value = langNow() === 'en' ? 'en' : 'he'; document.querySelectorAll('#lookNav button').forEach(b => b.setAttribute('aria-pressed', LOOK.nav.includes(b.dataset.for)));
}
const saveLook = () => { try { localStorage.setItem('lineo-look', JSON.stringify(LOOK)); } catch {} dress(); };
document.querySelectorAll('[data-look]').forEach(e => { e.oninput = () => { if (e.dataset.look === 'qual') { $('qual').value = e.value; if (live) $('qual').onchange(); } LOOK[e.dataset.look] = e.type === 'checkbox' ? e.checked : e.type === 'range' ? Number(e.value) : e.value; saveLook(); }; });
$('lookNav').append(...LOOK0.nav.map(id => { const b = document.createElement('button'); b.type = 'button'; b.dataset.for = id; b.textContent = $(id).textContent; b.onclick = () => { const on = LOOK.nav.includes(id); LOOK.nav = LOOK0.nav.filter(x => x === id ? !on : LOOK.nav.includes(x)); if (on && isOn(id)) $(id).click(); saveLook(); }; return b; }));
$('lookReset').onclick = () => { LOOK = { ...LOOK0, name: LOOK.name, qual: LOOK.qual, sound: LOOK.sound, auto: LOOK.auto }; saveLook(); }; $('lookOk').onclick = () => { $('look').hidden = true; layout(); }; $('look').onclick = e => { if (e.target === $('look')) $('lookOk').click(); }; $('bLook').onclick = $('lookHome').onclick = () => { more(false); dress(); lookAt(lookAt.now || 'link'); $('look').hidden = false; };
function lookAt(k) { // the settings, one subject at a time
  lookAt.now = k; for (const b of $('lookTabs').children) { const on = b.dataset.sec === k; b.setAttribute('aria-selected', on); } for (const s of document.querySelectorAll('[data-look-sec]')) s.hidden = s.dataset.lookSec !== k; if (k !== 'care') return;
  $('lookVer').textContent = document.body.dataset.version ? `גרסה ${document.body.dataset.version}` : ''; $('lookNew').hidden = !WIDE; $('lookWipe').hidden = !mine.length;
  $('lookMine').replaceChildren(...(mine.length ? mine.map(p => { const li = document.createElement('li'), n = document.createElement('span'), b = document.createElement('button'); n.textContent = p.name; b.type = 'button'; b.textContent = 'הסרה'; b.onclick = () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'בטוח?'; return; } drop([p]); }; li.append(n, b); return li; }) : [Object.assign(document.createElement('li'), { textContent: 'אין כאן עדיין מחשבים' })]));
}
function drop(list) { for (const p of list) { mine = mine.filter(x => x !== p); try { localStorage.removeItem('lineo-pic-' + p.id); } catch {} } store(); if (!live && !pair) home(); lookAt('care'); }
for (const b of $('lookTabs').children) b.onclick = () => lookAt(b.dataset.sec);
$('lookWipe').onclick = () => { const b = $('lookWipe'); if (!b.dataset.sure) { b.dataset.sure = 1; const was = b.textContent; b.textContent = 'בטוח? לחיצה נוספת מוחקת'; setTimeout(() => { delete b.dataset.sure; b.textContent = was; }, 3500); return; } drop([...mine]); };
// In the browser a fresh look at the page is the newest version. The iPhone app carries the page inside, so it is asked to fetch a newer one
$('lookNew').onclick = () => { if (window.deskLinkApp) { $('lookVer').textContent = 'בודק…'; native({ t: 'update' }); } else location.reload(); };
const fresh = () => { if (window.deskLinkApp) native({ t: 'reload' }); else location.reload(); };
window.deskLinkUpdate = (what, v) => { if (what === 'ready' && !live && ended && $('look').hidden && !$('joinNum').value && !$('joinPass').value) return fresh(); $('lookVer').textContent = what === 'ready' ? live ? `גרסה ${v} מוכנה, ותיכנס אחרי הניתוק` : `גרסה ${v} מוכנה` : what === 'same' ? 'הגרסה הכי חדשה כבר כאן' : 'לא הצלחתי לבדוק. אולי אין אינטרנט'; if (what === 'ready') { window.deskLinkUpdate.due = true; if (!live) setTimeout(() => { if (!live) fresh(); }, 1200); } };
$('lookLang').onchange = () => { if ((langNow() === 'en' ? 'en' : 'he') !== $('lookLang').value) $('lang').click(); };

/* ---------- a whole computer keyboard ---------- */
const HE = { KeyQ: '/', KeyW: '׳', KeyE: 'ק', KeyR: 'ר', KeyT: 'א', KeyY: 'ט', KeyU: 'ו', KeyI: 'ן', KeyO: 'ם', KeyP: 'פ', KeyA: 'ש', KeyS: 'ד', KeyD: 'ג', KeyF: 'כ', KeyG: 'ע', KeyH: 'י', KeyJ: 'ח', KeyK: 'ל', KeyL: 'ך', Semicolon: 'ף', Quote: ',', KeyZ: 'ז', KeyX: 'ס', KeyC: 'ב', KeyV: 'ה', KeyB: 'נ', KeyN: 'מ', KeyM: 'צ', Comma: 'ת', Period: 'ץ', Slash: '.' }, SIGN = { Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/' };
{ const letters = s => [...s].map(c => ['Key' + c, c]), digits = [...'1234567890'].map(c => ['Digit' + c, c]), sign = (...l) => l.map(c => [c, SIGN[c]]), rows = [
  [['Escape', 'Esc'], ...Array.from({ length: 12 }, (_, i) => ['F' + (i + 1), 'F' + (i + 1)]), ['Insert', 'Ins'], ['Home', 'Home'], ['End', 'End'], ['PageUp', 'PgUp'], ['PageDown', 'PgDn'], ['PrintScreen', 'PrtSc'], ['Delete', 'Del']],
  [...sign('Backquote'), ...digits, ...sign('Minus', 'Equal'), ['Backspace', '⌫', 1.6]], [['Tab', 'Tab', 1.4], ...letters('QWERTYUIOP'), ...sign('BracketLeft', 'BracketRight', 'Backslash')], [['CapsLock', 'Caps', 1.6], ...letters('ASDFGHJKL'), ...sign('Semicolon', 'Quote'), ['Enter', '⏎', 1.8]],
  [['Shift', '⇧', 2], ...letters('ZXCVBNM'), ...sign('Comma', 'Period', 'Slash'), ['ArrowUp', '↑'], ['Lang', 'א A', 1.4]], [['Control', 'Ctrl', 1.4], ['Meta', 'Win', 1.3], ['Alt', 'Alt', 1.3], ['Space', ' ', 5], ['ArrowLeft', '←'], ['ArrowDown', '↓'], ['ArrowRight', '→']]];
  $('pc').append(...rows.map((r, n) => { const d = document.createElement('div'); d.className = n ? 'row' : 'row fn'; d.append(...r.map(([c, t, w]) => { const b = document.createElement('button'), a = document.createElement('span'); a.textContent = t; b.append(a); if (w) b.style.flexGrow = w; if (HE[c]) { const h = document.createElement('small'); h.textContent = HE[c]; b.append(h); b.className = 'let'; } if (['Shift', 'Control', 'Alt', 'Meta'].includes(c)) { b.dataset.m = c; b.setAttribute('aria-pressed', false); } else if (c === 'Lang') { b.id = 'pcLang'; b.setAttribute('aria-label', 'שפה'); } else { b.dataset.k = c; if (/^(Arrow|Backspace|Delete|Space|Key|Digit|Page)/.test(c)) b.dataset.rep = 1; } if (c === 'Space') b.setAttribute('aria-label', 'רווח'); return b; })); return d; })); }
function lapShow() { const p = info.platform, mac = p === 'darwin'; $('pc').querySelector('[data-m=Meta] span').textContent = mac ? 'Cmd' : 'Win'; $('pc').querySelector('[data-m=Alt] span').textContent = mac ? 'Opt' : 'Alt'; }
{ const b = $('pcLang'); b.addEventListener('pointerdown', e => e.preventDefault()); b.onclick = () => { const c = info.platform === 'darwin' ? ['ControlLeft', 'Space'] : ['AltLeft', 'ShiftLeft']; for (const x of c) key(x, true); for (const x of [...c].reverse()) key(x, false); buzz(8); }; }

/* ---------- keys ---------- */
const mods = new Set(), side = m => m + 'Left', key = (c, d) => ctl({ t: 'k', c, d });
function tapKey(c, extra = []) { const m = [...new Set([...mods, ...extra])]; m.forEach(x => key(side(x), true)); key(c, true); key(c, false); m.reverse().forEach(x => key(side(x), false)); if (mods.size) { mods.clear(); showMods(); } }
const showMods = () => document.querySelectorAll('[data-m]').forEach(b => b.setAttribute('aria-pressed', mods.has(b.dataset.m)));
const quiet = b => b.addEventListener('pointerdown', e => e.preventDefault()); // keeps the phone's keyboard open
document.querySelectorAll('[data-m]').forEach(b => { quiet(b); b.onclick = () => { const m = b.dataset.m; const off = mods.has(m); off ? mods.delete(m) : mods.add(m); showMods(); if (off && m === 'Meta' && b.closest('#pc')) { key('MetaLeft', true); key('MetaLeft', false); } buzz(8); }; });
document.querySelectorAll('[data-k]').forEach(b => {
  const d = b.dataset, cmd = () => [...(d.cmd ? [info.platform === 'darwin' ? 'Meta' : 'Control'] : []), ...(d.shift ? ['Shift'] : [])], go = () => tapKey(d.k, cmd()); let t; quiet(b);
  b.addEventListener('pointerdown', () => { go(); buzz(8); if (d.rep) t = setTimeout(function r() { go(); t = setTimeout(r, 70); }, 380); }); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, () => clearTimeout(t));
  b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
});
// Whatever the phone's keyboard does (Hebrew, autocorrect, dictation), send the difference
const typed = $('type'); let old = '';
function reset() { typed.value = old = '\u200b'.repeat(12); typed.setSelectionRange(12, 12); }
typed.addEventListener('input', () => {
  const now = typed.value; let i = 0; while (i < old.length && i < now.length && old[i] === now[i]) i++;
  const gone = [...old.slice(i)].length, add = now.slice(i).replace(/\u200b/g, ''); old = now; for (let k = 0; k < gone; k++) tapKey('Backspace');
  add.split('\n').forEach((s, n) => { if (n) tapKey('Enter'); if (!s) return; const one = [...s].length === 1 && /^[a-z0-9]$/i.test(s); if (mods.size && one) tapKey(/\d/.test(s) ? 'Digit' + s : 'Key' + s.toUpperCase()); else ctl({ t: 'x', s }); });
  if (now.length > 300 || now.length < 3) reset();
});
const pressed = (id, v) => { $(id).setAttribute('aria-pressed', v); return v; }, isOn = id => $(id).getAttribute('aria-pressed') === 'true';
$('bKeys').onclick = () => { const v = pressed('bKeys', !isOn('bKeys')); $('keys').hidden = !v; if (v) { for (const [b, d] of Object.entries(DECKS)) { pressed(b, false); $(d).hidden = true; } more(false); reset(); typed.focus({ preventScroll: true }); } else typed.blur(); };
typed.addEventListener('blur', () => { if (!isOn('bLap')) { mods.clear(); showMods(); } setTimeout(() => { if (document.activeElement !== typed) { pressed('bKeys', false); $('keys').hidden = true; } }, 150); });
const DECKS = { bLap: 'lap', bEdit: 'edit', bMouse: 'mouse', bShort: 'short' }; function deck(id) { for (const [b, d] of Object.entries(DECKS)) { const v = b === id && !isOn(b); pressed(b, v); $(d).hidden = !v; } if (id) { typed.blur(); pressed('bKeys', false); $('keys').hidden = true; } more(false); }
for (const b of Object.keys(DECKS)) $(b).onclick = () => { if (b === 'bShort') shorts(); if (b === 'bLap') { lapShow(); try { if (!localStorage.getItem('lineo-tip') && !isOn('bLap')) { localStorage.setItem('lineo-tip', 1); toast('לגרור חלון: נוגעים, ומיד נוגעים שוב וגוררים', 7000); } } catch {} } deck(b); if (!isOn('bLap')) { mods.clear(); showMods(); } };
function more(v) { $('sheet').hidden = !v; $('bMore').setAttribute('aria-expanded', v); if (v) powersShow(); else $('powSay').textContent = ''; } $('bMore').onclick = () => more($('sheet').hidden); $('sheet').onclick = e => { if (e.target === $('sheet')) more(false); };
$('bTouch').onclick = () => { pressed('bTouch', !direct()); more(false); };
$('bSound').onclick = () => { video.muted = isOn('bSound'); pressed('bSound', !video.muted); $('bSound').firstChild.replaceWith(icon(video.muted ? 'mute' : 'sound')); video.play().catch(() => {}); };
$('bScreen').onclick = () => { const i = list.findIndex(d => d.id === shown); shown = list[(i + 1) % list.length].id; ctl({ t: 'display', id: shown }); };
$('bPaste').onclick = async () => { const t = await navigator.clipboard?.readText?.().catch(() => ''); for (let i = 0; t && i < Math.min(t.length, 5000); i += 400) ctl({ t: 'x', s: t.slice(i, i + 400) }); }; $('bPaste').hidden = !navigator.clipboard?.readText;
$('bOff').onclick = () => { more(false); ctl({ t: 'leave' }); stop('off'); if (WIDE && mine.length > 1) home(); }; $('again').onclick = () => connect(); $('back').onclick = $('goBack').onclick = goBack; { const v = document.body.dataset.version; $('ver').textContent = v ? `גרסה ${v}` : ''; } if (WIDE) { WHY.lost = WHY.asleep; } WHY.declined = 'החיבור לא אושר במחשב'; WHY.shutask = 'הסיסמה נכונה, אבל המחשב נעול ואין מי שיאשר. מאשרים פעם אחת "לאפשר תמיד" כשהוא פתוח'; WHY.busy = 'יש במחשב כבר שאלה פתוחה. לנסות שוב בעוד רגע';
// Back from another app or a locked screen: return to the computer without a touch
const RETRY = ['lost', 'nonet', 'asleep', 'blocked']; function comeBack() { if (document.visibilityState !== 'visible') return ctl({ t: 'up' }); if (live) return awake(); if (ended && pair && RETRY.includes(lastWhy)) { tries = 0; return connect(); } if (!live && meet) meet.wake(); }
document.addEventListener('visibilitychange', comeBack); addEventListener('online', comeBack); addEventListener('pageshow', e => e.persisted && comeBack());
// Another computer's link, opened while this page is already open, changes only the end of the address
addEventListener('hashchange', () => { if (!WIDE || !/^#[0-9a-f-]{36}\.[0-9a-f]{64}$/.test(location.hash)) return; ctl({ t: 'leave' }); if (!ended) stop('off'); tries = 0; info = {}; load(); connect(); });
const langShow = () => { $('lang').textContent = langNow() === 'en' ? 'עברית' : 'English'; }; langShow();
$('lang').onclick = () => { const l = langNow() === 'en' ? 'he' : 'en'; try { localStorage.setItem('lineo-lang', l); } catch {} setLang(l); langShow(); dress(); document.querySelectorAll('#lookNav button').forEach(b => { b.textContent = $(b.dataset.for).textContent; }); };

/* ---------- around the picture ---------- */
let lock = null; async function awake() { try { if (live && !lock) { lock = await navigator.wakeLock?.request('screen'); lock?.addEventListener('release', () => { lock = null; }); } } catch {} }
function around(v) { latch = held = false; grips = 0; clearTimeout(tapped); tapped = null; pressed('mHold', false); pressed('pHold', false); $('dot').classList.remove('held'); $('zooms').hidden = !v; setZoom(1); $('pill').hidden = $('goBack').hidden = !v; $('pName').textContent = info.name || ''; $('pMs').textContent = ''; native({ t: 'awake', on: v }); if (v) { awake(); clearInterval(around.t); around.t = setInterval(snap, 20000); } else { clearInterval(around.t); lock?.release().catch(() => {}); lock = null; more(false); deck(); toast(''); } }
function showMs(ms) { $('pMs').textContent = `${Math.round(ms)} ms`; $('pMs').className = $('pDot').className = ms < 90 ? 'good' : ms < 250 ? 'fair' : 'poor'; return true; }
function toast(t, ms = 3000) { clearTimeout(toast.t); $('sent').hidden = !t; $('sent').textContent = t; if (t) toast.t = setTimeout(() => { $('sent').hidden = true; }, ms); }
// The last picture of every computer stays on this phone only
const shot = id => { try { return localStorage.getItem('lineo-pic-' + id); } catch { return null; } }; function snap() { if (!WIDE || !video.videoWidth || !pair) return; try { const c = document.createElement('canvas'); c.width = 320; c.height = Math.round(320 * video.videoHeight / video.videoWidth); c.getContext('2d').drawImage(video, 0, 0, c.width, c.height); localStorage.setItem('lineo-pic-' + pair.id, c.toDataURL('image/jpeg', .6)); } catch {} }
// Mouse buttons under the thumb, for exact work
const tapBtn = (id, b) => { const e = $(id); quiet(e); e.onpointerdown = ev => { ev.preventDefault(); try { e.setPointerCapture(ev.pointerId); } catch {} if (e.on) return; e.on = true; tapDone(); grips++; press(b, true); buzz(8); }; e.onpointerup = e.onpointercancel = () => { if (!e.on) return; e.on = false; grips--; press(b, false); }; }; tapBtn('mL', 0); tapBtn('mR', 2); tapBtn('pL', 0); tapBtn('pR', 2);
$('mHold').onclick = $('pHold').onclick = () => { latch = !latch; pressed('mHold', latch); pressed('pHold', latch); tapDone(); hold(latch); }; $('mTwice').onclick = () => { click(0); setTimeout(() => click(0), 70); };
{ let y = null; const w = $('wheel'); w.onpointerdown = e => { y = e.clientY; w.setPointerCapture(e.pointerId); }; w.onpointermove = e => { if (y === null) return; const d = y - e.clientY; if (Math.abs(d) < 3) return; y = e.clientY; roll(0, d * 4); }; w.onpointerup = w.onpointercancel = () => { y = null; }; }
function shorts() { $('short').replaceChildren(...(COMBOS[info.platform] || COMBOS.win32).map(([t, ...k]) => { const b = document.createElement('button'); const n = document.createElement('span'), w = document.createElement('small'); n.textContent = t; w.dir = 'ltr'; w.textContent = k.map(c => CAP(info.platform)[c]?.() || c.replace(/Left$|^Key|^Digit/g, '')).join(' '); b.append(n, w); b.onclick = () => { for (const c of k) key(c, true); for (const c of [...k].reverse()) key(c, false); buzz(8); }; return b; })); }
$('qual').onchange = () => { ctl({ t: 'settings', quality: $('qual').value || step(), codec: 'auto' }); more(false); };
$('sayForm').onsubmit = e => { e.preventDefault(); const t = $('sayText').value.trim(); if (!t) return; ctl({ t: 'say', text: t }); $('sayText').value = ''; more(false); toast('ההודעה נשלחה'); };
function powersShow() { const ok = !!info.perms?.power; $('powers').hidden = !ok; if (!ok) $('powSay').textContent = 'לכיבוי והפעלה מחדש: במחשב, הגדרות, כשמתחברים אליי, הרשאות של הטלפון הזה'; else if (/הרשאות|Permissions/.test($('powSay').textContent)) $('powSay').textContent = ''; }
document.querySelectorAll('[data-p]').forEach(b => { const name = b.textContent; b.onclick = () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'בטוח?'; setTimeout(() => { delete b.dataset.sure; b.textContent = name; }, 3000); return; } delete b.dataset.sure; b.textContent = name; ctl({ t: 'power', kind: b.dataset.p }); }; });
function installSay() { if (window.webkit?.messageHandlers?.lineo || !WIDE || !mine.length || matchMedia('(display-mode: standalone)').matches || navigator.standalone) return false; const ios = /iPhone|iPad/.test(navigator.userAgent); $('install').textContent = ios ? 'כדי שזה ייפתח כמו אפליקציה: כפתור השיתוף, ואז "הוספה למסך הבית"' : /Android/.test(navigator.userAgent) ? 'כדי שזה ייפתח כמו אפליקציה: תפריט הדפדפן, ואז "הוספה למסך הבית"' : ''; return !!$('install').textContent; }
if (WIDE && /Android/.test(navigator.userAgent)) { const l = document.createElement('link'); l.rel = 'manifest'; l.href = 'app.webmanifest'; document.head.append(l); } // an iPhone keeps the full address instead, with the list of computers in it
$('qual').value = LOOK.qual; if (LOOK.touch) pressed('bTouch', true); dress(); load(); if (!pair && LOOK.auto && mine.length) pair = mine[0]; if (pair) connect(); else if (WIDE) home(); else cover('במחשב: שליטה מהטלפון, ולסרוק את הקוד עם המצלמה');
LINE.under(document.querySelector('nav'), '[aria-pressed=true]:not([hidden]),[aria-expanded=true]');
/* A video call from the phone: its camera and microphone, and the face from the computer over the picture */
const call = (() => {
  let tx = null, mx = null, cam = null, mic = null, far = null, on = false, hidden = false, pace = 0; const can = () => !!tx && !!navigator.mediaDevices?.getUserMedia && mayCam(info.perms);
  const board = new Faces($('faces'), { cam: () => cam ? camera(false) : camera(true), mic: () => micro(!mic), next: flip, close: () => { hidden = true; camera(false); micro(false); } }); board.drag(document.body);
  function show() { board.face('far', info.name, on && far && !hidden && mayCam(info.perms) ? far : null); board.mine(cam, !!mic); $('faces').hidden = board.empty; $('bCall').hidden = !can(); pressed('bCall', !!cam); if (!can() && (cam || mic)) { camera(false); micro(false); } }
  // A phone has one camera open at a time: the old one closes before the other opens
  async function flip() { if (!cam || flip.on) return; flip.on = true; CALL.face = CALL.face === 'environment' ? 'user' : 'environment'; try { cam.onended = null; cam.stop(); const t = await openCam(); if (!live || !tx) return t.stop(); cam = t; t.onended = () => camera(false); await tx.sender.replaceTrack(t); show(); } catch { camera(false); } finally { flip.on = false; } }
  async function camera(v) {
    if (!v) { if (!cam) return show(); cam.stop(); cam = null; clearInterval(pace); tx?.sender.replaceTrack(null); ctl({ t: 'cam', on: false }); return show(); } if (!can()) return;
    try { const t = await openCam(); if (!live || !tx) return t.stop(); cam = t; cam.onended = () => camera(false); hidden = false; await tx.sender.replaceTrack(cam); const fit = () => camPace(tx?.sender, [500, 250, 150, 100][Math.min(3, line?.level || 0)]); fit(); clearInterval(pace); pace = setInterval(fit, 3000); ctl({ t: 'cam', on: true }); show(); } catch { toast('אין גישה למצלמה. מאשרים אותה בהגדרות הטלפון', 5000); show(); }
  }
  async function micro(v) {
    if (!v) { if (!mic) return show(); mic.stop(); mic = null; native({ t: 'call', on: false }); mx?.sender.replaceTrack(null); ctl({ t: 'flag', k: 'mic', v: false }); return show(); } if (!can() || !mx) return;
    native({ t: 'call', on: true }); try { const s = await navigator.mediaDevices.getUserMedia(MIC); if (!live || !mx) return s.getTracks().forEach(t => t.stop()); mic = s.getAudioTracks()[0]; await mx.sender.replaceTrack(mic); ctl({ t: 'flag', k: 'mic', v: true }); $('voice').play().catch(() => {}); show(); } catch { toast('אין גישה למיקרופון. מאשרים אותו בהגדרות הטלפון', 5000); show(); }
  }
  $('bCall').onclick = async () => { more(false); if (cam) { await camera(false); return micro(false); } await camera(true); if (cam && !mic) await micro(true); };
  return { show, track: t => { far = t; show(); }, there(v) { on = v; if (v) hidden = false; show(); if (v) $('voice').play().catch(() => {}); }, offer(p, m) { window.camMid = m.cam ?? null; const at = id => id != null && p.getTransceivers().find(t => t.mid === id) || null; tx = at(m.cam); mx = at(m.talk); for (const t of [tx, mx]) if (t) t.direction = 'sendrecv'; tx?.sender.replaceTrack(cam); mx?.sender.replaceTrack(mic); show(); if (cam) ctl({ t: 'cam', on: true }); }, end() { clearInterval(pace); cam?.stop(); mic?.stop(); if (mic) native({ t: 'call', on: false }); cam = mic = tx = mx = far = null; on = hidden = false; show(); } };
})();
native({ t: 'ready', v: document.body.dataset.version || '' }); // the iPhone app goes back to the page it came with if a new one never gets this far
