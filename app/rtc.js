'use strict';
// Shared by both sides: signaling, SDP tuning and file transfer.
const $ = id => document.getElementById(id);
const fingerprint = d => (/a=fingerprint:(\S+ \S+)/i.exec(d?.sdp || '') || [])[1] || '';
const parse = s => { try { const m = JSON.parse(s); return m && typeof m === 'object' ? m : {}; } catch { return {}; } };

function connectServer(url, { open, message, close }) {
  let ws; try { ws = new WebSocket(url); } catch { setTimeout(() => close?.(), 0); return { send() {}, close() {} }; }
  ws.onopen = () => open?.(api);
  ws.onmessage = e => message(parse(e.data));
  ws.onclose = () => close?.();
  const api = { send: m => ws.readyState === 1 && ws.send(JSON.stringify(m)), close: () => { ws.onclose = ws.onmessage = ws.onopen = null; ws.close(); } }; // late messages must not reach the next attempt
  return api;
}
function serverUrl(s) {
  s = (s || '').trim(); if (!s) return '';
  if (!/^wss?:\/\//.test(s)) s = (/^(\d|localhost|\[)/.test(s) ? 'ws://' : 'wss://') + s;
  return s;
}
// What to say when the other screen is locked and cannot be shown
const DARK = { only: 'במחשב השני נבחר להציג רק מסך אחד, והוא לא מחובר כרגע', install: 'המחשב נעול, ו־Windows לא נותן לצלם מסך נעול. כדי להיכנס מרחוק מתקינים בו פעם אחת את DeskLink Access. התמונה תחזור לבד כשיפתחו אותו שם', guest: 'במחשב פתוח מסך מוגן של Windows. רואים אותו רק מחשבים וטלפונים שאושרו שם עם "לאפשר תמיד"', mac: 'ה־Mac נעול, ולכן אין תמונה. היא תחזור לבד כשיפתחו אותו שם', plain: 'המחשב נעול, ולכן אין תמונה. היא תחזור לבד כשיפתחו אותו שם' };
const darkSay = m => DARK[m.why] || (m.os === 'win32' ? 'המחשב לא מצליח לצלם את המסך. אם הוא נעול או שהמסך שלו כבוי, צריך לפתוח אותו שם' : 'המחשב לא מצליח לצלם את המסך. ב־Mac צריך לאשר שם "הקלטת מסך" בהגדרות המערכת');
// Shortcuts by the kind of computer on the other side
const COMBOS = { darwin: [['מסך מלא', 'ControlLeft', 'MetaLeft', 'KeyF'], ['מזעור החלון', 'MetaLeft', 'KeyM'], ['סגירת החלון', 'MetaLeft', 'KeyW'], ['מעבר בין תוכנות', 'MetaLeft', 'Tab'], ['חיפוש Spotlight', 'MetaLeft', 'Space'], ['כל החלונות', 'ControlLeft', 'ArrowUp'], ['סגירת תוכנה תקועה', 'MetaLeft', 'AltLeft', 'Escape'], ['צילום מסך', 'MetaLeft', 'ShiftLeft', 'Digit5'], ['החלפת שפה', 'ControlLeft', 'Space'], ['נעילת המחשב', 'ControlLeft', 'MetaLeft', 'KeyQ']], win32: [['הגדלת החלון', 'MetaLeft', 'ArrowUp'], ['הקטנת החלון', 'MetaLeft', 'ArrowDown'], ['סגירת החלון', 'AltLeft', 'F4'], ['חלון לחצי שמאל', 'MetaLeft', 'ArrowLeft'], ['חלון לחצי ימין', 'MetaLeft', 'ArrowRight'], ['מעבר בין תוכנות', 'AltLeft', 'Tab'], ['תפריט התחל', 'MetaLeft'], ['כל החלונות', 'MetaLeft', 'Tab'], ['שולחן העבודה', 'MetaLeft', 'KeyD'], ['מנהל המשימות', 'ControlLeft', 'ShiftLeft', 'Escape'], ['צילום מסך', 'MetaLeft', 'ShiftLeft', 'KeyS'], ['החלפת שפה', 'AltLeft', 'ShiftLeft'], ['סייר הקבצים', 'MetaLeft', 'KeyE']] };
const CAP = p => ({ MetaLeft: () => p === 'darwin' ? 'Cmd' : 'Win', ControlLeft: () => 'Ctrl', AltLeft: () => p === 'darwin' ? 'Option' : 'Alt', ShiftLeft: () => 'Shift', Escape: () => 'Esc', ArrowUp: () => '↑', ArrowDown: () => '↓', ArrowLeft: () => '←', ArrowRight: () => '→' });
// The path in use now; an earlier one can still be listed
const lineOf = s => { const t = s.find(x => x.type === 'transport' && x.selectedCandidatePairId); return t && s.find(x => x.id === t.selectedCandidatePairId) || s.find(x => x.type === 'candidate-pair' && x.nominated); };
/* How much the line can carry. Delay that grows above the best this line has shown means the picture is queuing up somewhere, so we send less, at once. */
class Line {
  constructor(top, level = 0) { this.top = top; this.level = Math.min(level, top); this.bad = this.good = 0; this.need = 7; this.best = Infinity; this.n = 0; }
  // Our own question every second, on the same road as the mouse. The browser's figure stands still exactly when the line chokes; an unanswered question does not.
  ask(send) { const now = performance.now(); this.open ??= new Map(); this.k = (this.k || 0) + 1; if (this.open.size > 40) this.open.delete(this.open.keys().next().value); this.open.set(this.k, now); send({ t: 'ping', n: this.k }); }
  answer(n) { const at = this.open?.get(n); if (at === undefined) return; for (const k of [...this.open.keys()]) if (k <= n) this.open.delete(k); this.took = performance.now() - at; }
  delay(rtt) { if (this.took === undefined) return rtt; const first = this.open?.values().next().value, age = first ? performance.now() - first : 0; return Math.max(this.took, age > this.took + 60 ? age : 0); }
  feed(rtt, lost, fps, busy) { // once a second; returns true when the level changed
    this.n++; this.best = Math.min(this.best * 1.004 + .05, rtt); const lag = rtt - this.best, bad = lost > .04 || lag > 110 || busy && fps < 12 && this.level < 2 || rtt > 1200, good = lost < .01 && lag < 45; this.lag = lag;
    this.bad = bad ? this.bad + 1 + (lag > 350) : Math.max(0, this.bad - 1); this.good = good ? this.good + 1 : 0;
    if (this.bad >= 3 && this.level < this.top) { if (this.rose && Date.now() - this.rose < 25000) this.need = Math.min(60, this.need * 2); this.level = Math.min(this.top, this.level + (lag > 600 ? 2 : 1)); this.bad = this.good = 0; this.rose = 0; return true; } // it had just climbed: wait longer next time
    if (this.good >= (rtt < 8 && this.level < 3 ? 3 : this.need) && this.level > 0) { this.level--; this.good = 0; this.rose = Date.now(); return true; } return false;
  }
}
// WebRTC defaults suit video calls: slow ramp-up, 720p-class H.264, mono sound. Lift all three.
function tune(sdp, startKbps) {
  const rtx = new Set([...sdp.matchAll(/a=rtpmap:(\d+) (?:rtx|red|ulpfec|flexfec-03)\//g)].map(m => m[1]));
  const opus = (/a=rtpmap:(\d+) opus\//.exec(sdp) || [])[1];
  const video = new Set([...sdp.matchAll(/a=rtpmap:(\d+) (?:H264|H265|VP9|AV1)\//g)].map(m => m[1]));
  return sdp.split('\r\n').map(l => {
    const m = /^a=fmtp:(\d+) (.*)$/.exec(l); if (!m || rtx.has(m[1])) return l;
    if (m[1] === opus) return l + ';stereo=1;sprop-stereo=1;maxaveragebitrate=256000';
    if (video.has(m[1])) return l.replace(/(profile-level-id=[0-9a-f]{4})[0-9a-f]{2}/i, '$134') + (startKbps ? `;x-google-start-bitrate=${startKbps}` : '');
    return l;
  }).join('\r\n');
}

// Dropped files and whole folders, with their place inside the folder
async function gather(dt) {
  const out = [], roots = [...dt.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), loose = [...dt.files]; if (!roots.length) return loose;
  const walk = async (e, at) => {
    if (out.length >= 5000) return;
    if (e.isFile) { const f = await new Promise((r, j) => e.file(r, j)).catch(() => null); if (f && !(at && /^(\.DS_Store|Thumbs\.db|desktop\.ini)$/.test(f.name))) out.push(at ? { raw: f, name: at + f.name, size: f.size, slice: (a, b) => f.slice(a, b) } : f); return; }
    const rd = e.createReader(); for (;;) { const part = await new Promise((r, j) => rd.readEntries(r, j)).catch(() => []); if (!part.length) break; for (const x of part) await walk(x, `${at}${e.name}/`); }
  };
  for (const r of roots) await walk(r, ''); return out;
}
// A list that main prepared: read piece by piece, only when its turn comes
const fromDisk = (list, to, call) => list.map(f => ({ raw: { [call]: f.id }, name: f.name, size: f.size, to, slice: (a, b) => ({ arrayBuffer: async () => { const u = await karov.call(call + '-read', f.id, a, Math.min(b, f.size) - a); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); } }), close: () => karov.call(call + '-close', f.id) }));
class Files {
  constructor(channel, { accept, progress, into, peer }) {
    this.peer = peer; this.token = Math.random().toString(36).slice(2); this.into = into || (() => null); this.ch = channel; this.accept = accept; this.progress = progress; this.queue = []; this.out = null; this.in = null; this.work = Promise.resolve(); this.n = 0;
    channel.binaryType = 'arraybuffer'; channel.bufferedAmountLowThreshold = 1 << 20;
    channel.addEventListener('message', e => { this.work = this.work.then(() => this.receive(e.data)).catch(err => { console.error('files:', err?.message); this.cancelIn(); }); });
    channel.addEventListener('close', () => { this.lost(); this.cancelIn(); if (this.out) { this.progress({ key: this.out.key, state: 'failed' }); this.wake?.(); this.out.f.close?.(); this.out = null; } for (const q of this.queue) q.f.close?.(); });
  }
  json(m) { if (this.ch.readyState === 'open') this.ch.send(JSON.stringify(m)); }
  add(list) { if (this.fast) return this.send(list); for (const f of list) { const key = 'o' + ++this.n; this.queue.push({ f, key }); this.progress({ key, name: f.name, size: f.size, done: 0, state: 'waiting' }); } this.next(); }
  next() { if (this.out || !this.queue.length) return; this.out = { ...this.queue.shift(), sent: 0, acked: 0 }; this.json({ t: 'offer', name: this.out.f.name, size: this.out.f.size, to: this.out.f.to }); }
  finish(state) { const o = this.out; if (!o) return; this.out = null; o.f.close?.(); this.wake?.(); this.progress({ key: o.key, state, f: o.f }); this.next(); }
  async pump() {
    const o = this.out, CH = 64 * 1024, BLOCK = 4 << 20;
    try {
      for (let at = 0; at < o.f.size && this.out === o; at += BLOCK) {
        const block = await o.f.slice(at, at + BLOCK).arrayBuffer();
        for (let i = 0; i < block.byteLength && this.out === o; i += CH) {
          while (this.out === o && (this.ch.bufferedAmount > (4 << 20) || o.sent - o.acked > (32 << 20))) await new Promise(r => { this.wake = r; this.ch.onbufferedamountlow = r; });
          if (this.out !== o) return;
          const part = block.slice(i, i + CH); this.ch.send(part); o.sent += part.byteLength;
        }
      }
      if (this.out === o) this.json({ t: 'end' });
    } catch (e) { console.error(e); this.json({ t: 'abort' }); if (this.out === o) this.finish('failed'); }
  }
  async cancelIn() { const i = this.in; this.in = null; if (i) { this.progress({ key: i.key, state: 'failed' }); await karov.call('file-close', i.id).catch(() => {}); this.json({ t: 'failed' }); } }
  async receive(data) {
    if (typeof data !== 'string') {
      const i = this.in; if (!i) return;
      i.buf.push(data); i.have += data.byteLength;
      if (i.have >= 1 << 20) await this.flush(i);
      return;
    }
    const m = parse(data); if (this.quick(m)) return;
    if (m.t === 'offer') {
      const ok = !this.in && Number.isSafeInteger(m.size) && m.size >= 0 && typeof m.name === 'string' && await this.accept(m);
      if (!ok) return this.json({ t: 'reject' });
      const id = await karov.call('file-open', m.name, m.size, this.into(m)).catch(e => { console.error('file-open:', e.message); return null; });
      if (!id) return this.json({ t: 'reject' });
      this.in = { id, key: 'i' + ++this.n, buf: [], have: 0, got: 0 };
      this.progress({ key: this.in.key, name: m.name, size: m.size, done: 0, state: 'receiving' }); this.json({ t: 'accept' });
    } else if (m.t === 'end' && this.in) {
      const i = this.in; await this.flush(i); this.in = null;
      const saved = await karov.call('file-close', i.id); this.progress({ key: i.key, state: saved ? 'done' : 'failed' }); this.json({ t: saved ? 'done' : 'failed' });
    } else if (m.t === 'abort') this.cancelIn();
    else if (this.out) {
      if (m.t === 'accept') this.pump();
      else if (m.t === 'ack') { this.out.acked = m.n; this.progress({ key: this.out.key, done: m.n, state: 'sending' }); this.wake?.(); }
      else if (m.t === 'reject') this.finish('rejected');
      else if (m.t === 'done') this.finish('done');
      else if (m.t === 'failed') this.finish('failed');
    }
  }
  async flush(i) {
    if (!i.have) return;
    const all = new Uint8Array(i.have); let at = 0; for (const b of i.buf) { all.set(new Uint8Array(b), at); at += b.byteLength; }
    i.buf = []; i.have = 0; await karov.call('file-write', i.id, all); i.got += all.length;
    this.progress({ key: i.key, done: i.got }); this.json({ t: 'ack', n: i.got });
  }
}
/* The fast way: a whole list is agreed on at once, and its pieces travel in any order over several roads. One lost packet holds back
   one road for a moment instead of everything, which is what makes the difference between two networks. */
// One row for one file on the screen: when it goes on, the row that waited gives way
const HELD = new Map(); function holdRow(rid, files, key) { const was = HELD.get(rid); if (was && (was.files !== files || was.key !== key)) was.files.progress({ key: was.key, state: 'gone' }); HELD.set(rid, { files, key }); }
// A phone has no paths: there a file is known by its name, size and date, together with a number only this phone has
const hexes = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function pocketId(f) { if (!f || !window.crypto?.subtle) return null; let s; try { s = localStorage.filesId ||= hexes(crypto.getRandomValues(new Uint8Array(16))); } catch { return null; } return hexes(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([s, f.name, f.size, f.lastModified])))).slice(0, 32); }
async function pocketSame(f, l) { let n = 0; for (; n < l.length; n++) { const at = n * (16 << 20), h = new Uint8Array(await crypto.subtle.digest('SHA-256', await f.slice(at, Math.min(f.size, at + (16 << 20))).arrayBuffer())); if (btoa(String.fromCharCode(...h)).slice(0, 24) !== l[n]) break; } return n * (16 << 20); }
Object.assign(Files.prototype, {
  LANE: 32 * 1024,
  lane(ch, shared) { ch.shared = !!shared; /* shared: the same road as the mouse, used only until others open */ ch.binaryType = 'arraybuffer'; ch.bufferedAmountLowThreshold = 256 << 10; (this.lanes ??= []).push(ch); ch.addEventListener('bufferedamountlow', () => this.push?.()); ch.addEventListener('close', () => { this.lanes = this.lanes.filter(x => x !== ch); if (this.sum?.size && !this.over) this.lost(); }); ch.addEventListener('message', e => this.piece(e.data)); this.push?.(); },
  send(list) {
    this.outs ??= new Map(); this.todo ??= []; this.limit ??= 24 << 20; this.flying ??= 0; this.grow?.(); const fresh = [];
    for (const f of list) { const n = ++this.n, o = { f, n, key: 'o' + n, size: f.size, at: 0, ok: false }; this.outs.set(n, o); fresh.push(o); this.progress({ key: o.key, name: f.name, size: f.size, done: 0, state: 'waiting' }); }
    this.offer(fresh).catch(e => console.error('offer:', e.message));
  },
  // Every file gets a lasting name of its own, so that after a cut both sides know which one it is
  async offer(fresh) {
    const bare = fresh.filter(o => !o.f.rid && !/^clip-/.test(o.f.to || '')), raw = f => f instanceof File ? f : f.raw, ids = window.karov?.idents ? this.peer ? await karov.idents(bare.map(o => ({ raw: raw(o.f), name: o.f.name, size: o.size, to: o.f.to })), this.peer, this.token).catch(() => []) : [] : await Promise.all(bare.map(o => pocketId(raw(o.f)))); bare.forEach((o, i) => { o.rid = ids[i] || null; });
    for (const o of fresh) { o.rid ||= o.f.rid || null; if (o.rid) holdRow(o.rid, this, o.key); } const now = fresh.filter(o => this.outs.has(o.n)); for (const o of fresh) if (!this.outs.has(o.n) && o.rid) this.paid(o);
    if (this.over) { for (const o of now) this.settle(o.n, o.rid ? 'paused' : 'failed'); if (window.karov?.idents) karov.call('outbox-free', this.token).catch(() => {}); return; } // handed over while the line is down: it waits for the line
    for (let i = 0; i < now.length; i += 300) this.json({ t: 'batch', files: now.slice(i, i + 300).map(o => ({ n: o.n, name: o.f.name, size: o.size, to: o.f.to, r: o.rid || undefined })) });
  },
  paid(o) { if (o.rid && window.karov?.idents) karov.call('outbox-done', o.rid).catch(() => {}); },
  // What was left from last time, for the same computer
  async rest() { if (!this.fast || !this.peer || !window.karov?.idents) return; const l = await karov.call('outbox-take', this.peer, this.token).catch(() => []), lost = l.filter(x => x.gone); if (lost.length) this.progress({ note: lost.length === 1 ? `הקובץ ${lost[0].name} השתנה או הוזז, אז הוא לא ימשיך` : `${lost.length} קבצים השתנו או הוזזו, אז הם לא ימשיכו` }); const go = fromDisk(l.filter(x => !x.gone), null, 'clip'); go.forEach((f, i) => { const x = l.filter(x => !x.gone)[i]; f.rid = x.rid; f.to = x.to || undefined; }); if (go.length) this.send(go); },
  busy() { return !!(this.outs?.size || this.ins?.size); },
  settle(n, state) { const o = this.outs?.get(n); if (!o) return; this.outs.delete(n); if (state === 'done') this.tries = 0; if (o.line) { if (state !== 'done' && this.line) karov.call('pipe-stop', this.line.id, n).catch(() => {}); } else this.flying -= o.at - (o.acked || 0); this.todo = this.todo.filter(x => x !== o); o.f.close?.(); if (state !== 'paused') this.paid(o); this.progress({ key: o.key, state, f: o.f }); this.push(); },
  lost() { if (!window.karov?.idents) this.left = [...(this.outs?.values() || [])].filter(o => o.rid).map(o => o.f); this.over = true; for (const [n, o] of [...(this.outs || [])]) this.settle(n, o.rid ? 'paused' : 'failed'); for (const i of this.ins?.values() || []) { i.dead = true; this.progress({ key: i.key, state: i.r ? 'paused' : 'failed' }); if (i.id) karov.call('file-close', i.id, true).catch(() => {}); } this.ins?.clear(); if (this.peer && window.karov?.idents) karov.call('outbox-free', this.token).catch(() => {}); },
  cancel() { this.json({ t: 'halt' }); this.halt(); if (this.out) { this.json({ t: 'abort' }); this.finish('failed'); } for (const q of this.queue.splice(0)) this.progress({ key: q.key, state: 'failed', f: q.f }); },
  halt() { for (const n of [...(this.outs?.keys() || [])]) this.settle(n, 'failed'); for (const i of this.ins?.values() || []) { i.dead = true; this.progress({ key: i.key, state: 'failed' }); if (i.id) karov.call('file-close', i.id).catch(() => {}); } this.ins?.clear(); },
  // The picture and the mouse come first: never more on the way than the line really delivers, plus a short queue
  calm(lag, best = 20) { const d = this.arrived || 0, now = performance.now(), took = (now - (this.clock || now)) / 1000; if (took > .2) (this.rates ??= []).push((d - (this.mark || 0)) / took); if (this.rates?.length > 6) this.rates.shift(); this.clock = now; this.mark = d; const rate = Math.max(0, ...(this.rates || [])); this.steady(lag, rate); const fits = Math.max(256 << 10, rate * (best + 130) / 1000); this.limit = lag > 170 ? Math.min(this.limit || 24 << 20, fits) : Math.min(24 << 20, Math.max(fits * 1.5, (this.limit || 1 << 20) * 1.15)); this.push?.(); },
  async push() {
    if (this.pushing) { this.again = true; return; } this.pushing = true;
    try { do { this.again = false;
      while (this.todo?.length && this.flying < this.limit) {
        const o = this.todo[0]; if (o.at >= o.size) { this.todo.shift(); continue; } if (this.straight(o)) continue; const all = (this.lanes || []).filter(c => c.readyState === 'open'), own = all.filter(c => !c.shared), road = (own.length ? own : all).filter(c => c.bufferedAmount < (c.shared ? 128 << 10 : 1 << 20)).sort((a, b) => a.bufferedAmount - b.bufferedAmount)[0]; if (!road) break;
        if (!o.block || o.at >= o.from + o.block.byteLength) { o.from = o.at; try { o.block = await (o.ahead || o.f.slice(o.at, Math.min(o.size, o.at + (4 << 20))).arrayBuffer()); } catch (e) { console.error('read:', e?.message); this.json({ t: 'drop', n: o.n }); this.settle(o.n, 'failed'); continue; } o.ahead = null; const next = o.from + o.block.byteLength; if (next < o.size) { o.ahead = o.f.slice(next, Math.min(o.size, next + (4 << 20))).arrayBuffer(); o.ahead.catch(() => {}); } if (!this.outs.has(o.n)) continue; if (!o.block.byteLength) { this.json({ t: 'drop', n: o.n }); this.settle(o.n, 'failed'); continue; } }
        const at = o.at, len = Math.min(this.LANE, o.from + o.block.byteLength - at), p = new Uint8Array(12 + len), v = new DataView(p.buffer); v.setUint32(0, o.n); v.setFloat64(4, at); p.set(new Uint8Array(o.block, at - o.from, len), 12); if (road.readyState !== 'open') continue; road.send(p); o.at += len; this.flying += len;
      } } while (this.again); } finally { this.pushing = false; }
  },
  piece(data) {
    if (typeof data === 'string' || data.byteLength < 13) return; const v = new DataView(data), i = this.ins?.get(v.getUint32(0)), at = v.getFloat64(4), len = data.byteLength - 12; if (!i || i.dead || !Number.isSafeInteger(at) || at < 0 || at + len > i.size) return;
    i.have += len; (i.parts ??= []).push([at, new Uint8Array(data, 12)]); i.held = (i.held || 0) + len; if (i.held >= 2 << 20 || i.have >= i.size) this.keep(i); else i.soon ??= setTimeout(() => { i.soon = null; if (!i.dead && i.held) this.keep(i); }, 40);
  },
  keep(i) { // neighbours are joined, so the disk sees few and large writes. The sender hears only of what is on the disk, so a slow disk slows it and does not fill the memory
    const parts = (i.parts || []).sort((a, b) => a[0] - b[0]); i.parts = []; i.held = 0; const last = i.have >= i.size;
    i.work = (i.work || Promise.resolve()).then(async () => { for (let k = 0; k < parts.length && !i.dead;) { let e = k + 1, end = parts[k][0] + parts[k][1].length; while (e < parts.length && parts[e][0] === end) end += parts[e++][1].length; const all = new Uint8Array(end - parts[k][0]); for (let j = k; j < e; j++) all.set(parts[j][1], parts[j][0] - parts[k][0]); await karov.call('file-write', i.id, all, parts[k][0]); i.kept = (i.kept || 0) + all.length; this.count(i); k = e; } if (last && !i.dead) await this.close(i); }).catch(e => { console.error('files:', e?.message); if (!i.dead) this.close(i, true); });
  },
  async close(i, bad) { i.dead = true; this.ins.delete(i.n); const saved = await karov.call('file-close', i.id).catch(() => null), ok = saved && !bad; this.progress({ key: i.key, state: ok ? 'done' : 'failed' }); (this.ended ??= []).push([i.n, ok ? 1 : 0]); this.count(i, true); },
  count(i, now) { (this.news ??= new Map()).set(i.n, i.kept || 0); if (this.told) return; this.told = setTimeout(() => { this.told = null; const g = [...this.news], e = this.ended || []; this.news = new Map(); this.ended = []; for (let k = 0; k < Math.max(1, g.length); k += 1500) this.json({ t: 'got', g: g.slice(k, k + 1500) }); if (e.length) this.json({ t: 'fin', e }); for (const [n, have] of g) { const x = this.ins.get(n); if (x) this.progress({ key: x.key, done: have }); } }, now ? 5 : 60); },
  quick(m) {
    if (m.t === 'batch' && Array.isArray(m.files)) { this.take(m.files.slice(0, 300)).catch(e => console.error('files:', e?.message)); return true; }
    if (m.t === 'pick') { const o = this.outs?.get(m.n); if (o && Array.isArray(m.l) && (o.theirs?.length || 0) < 2e5) { o.theirs = (o.theirs || []).concat(m.l); if (!m.more) { this.progress({ key: o.key, state: 'checking' }); this.compare(o); } } return true; }
    if (m.t === 'kept') { const i = this.ins?.get(m.n); if (i && !i.dead && !i.have) karov.call('part-from', i.id, m.from).then(() => { i.have = i.kept = m.from; this.progress({ key: i.key, state: 'receiving', done: m.from, skip: m.from }); this.json({ t: 'go', l: [[i.n, 1]] }); }).catch(() => this.close(i, true)); return true; }
    if (m.t === 'go') { for (const [n, ok, why] of m.l || []) { const o = this.outs?.get(n); if (!o) continue; if (!ok) this.settle(n, why === 'full' ? 'full' : 'rejected'); else { o.ok = true; if (o.size) this.todo.push(o); } } this.push(); return true; }
    if (m.t === 'got' && this.outs) { for (const [n, have] of m.g || []) { const o = this.outs.get(n); if (!o || !(have > (o.acked || 0)) || have > (o.line ? o.size : o.at)) continue; if (!o.line) this.flying -= have - (o.acked || 0); this.arrived = (this.arrived || 0) + have - (o.acked || 0); o.acked = have; this.progress({ key: o.key, done: have, state: 'sending' }); } this.push(); return true; }
    if (m.t === 'fin' && this.outs) { for (const [n, ok] of m.e || []) this.settle(n, ok ? 'done' : 'failed'); return true; }
    if (m.t === 'drop') { const i = this.ins?.get(m.n); if (i) this.close(i, true); return true; }
    if (m.t === 'halt') { this.halt(); return true; } return this.direct(m);
  },
  // Part of it is here already. Both sides compare fingerprints of that part, and only what is missing or damaged travels
  async look(i) { this.progress({ key: i.key, state: 'checking' }); const l = await karov.call('part-look', i.id); for (let k = 0; k < Math.max(1, l.length); k += 2000) this.json({ t: 'pick', n: i.n, l: l.slice(k, k + 2000), more: k + 2000 < l.length }); },
  async compare(o) { const l = o.theirs; o.theirs = null; const raw = o.f instanceof File ? o.f : o.f.raw; let from = window.karov?.same ? await karov.same(raw, o.size, l).catch(() => 0) : await pocketSame(raw, l).catch(() => 0); from = Math.min(from, l.length * (16 << 20)); if (!this.outs.has(o.n)) return; o.at = o.acked = from; this.progress({ key: o.key, state: 'sending', done: from, skip: from }); this.json({ t: 'kept', n: o.n, from }); },
  async take(files) {
    this.ins ??= new Map(); const list = files.filter(f => Number.isInteger(f?.n) && Number.isSafeInteger(f.size) && f.size >= 0 && typeof f.name === 'string'), say = [], count = list.length, total = list.reduce((a, f) => a + f.size, 0); let yes = null;
    for (const f of list) { if (this.ins.has(f.n) || this.ins.size > 6000) { say.push([f.n, 0]); continue; } yes ??= await this.accept({ ...f, count, total, all: list }); let why = 0; const got = yes && await karov.call('file-open', f.name, f.size, this.into(f), f.r ? { r: f.r, sid: this.peer?.sid } : undefined).catch(e => { console.error('file-open:', e.message); if (/disk full/.test(e.message)) why = 'full'; return null; }), id = got?.id || got; if (!id) { say.push(why ? [f.n, 0, why] : [f.n, 0]); if (why) this.progress({ key: 'i' + f.n, name: f.name, size: f.size, state: 'full' }); continue; }
      const i = { n: f.n, id, r: f.r, size: f.size, have: 0, key: 'i' + f.n }; this.ins.set(f.n, i); if (f.r) holdRow(f.r, this, i.key); this.progress({ key: i.key, name: f.name, size: f.size, done: 0, state: 'receiving' }); if (got.from) { this.look(i).catch(e => { console.error('look:', e.message); this.json({ t: 'go', l: [[i.n, 1]] }); }); continue; } say.push([f.n, 1]); if (!f.size) await this.close(i); if (say.length >= 40) this.json({ t: 'go', l: say.splice(0) }); }
    if (say.length) this.json({ t: 'go', l: say });
  },
});
/* The straight line: when the two computers can reach each other, big files skip the browser engine and go disk to disk (pipe.js). It is arranged over
   the channel that is already logged in. A file may start on the roads and move over in the middle, and come back if the line is cut. */
const LINES = new Map(); window.karov?.on?.('pipe', m => LINES.get(m.id)?.event(m));
Object.assign(Files.prototype, {
  reach() { if (!this.piping || this.line || this.reaching || this.tries > 2 || !window.karov?.give) return; this.reaching = true; this.tries = (this.tries || 0) + 1; setTimeout(() => { this.reaching = false; }, 8000); if (!this.caller) return this.json({ t: 'pipe', ask: 1 }); karov.call('pipe-offer').then(o => { if (!o) return; this.own(o.id); this.json({ t: 'pipe', o }); }).catch(() => {}); },
  own(id) { if (this.gone) return karov.call('pipe-close', id).catch(() => {}); this.hang(true); this.line = { id, up: false, at: performance.now() }; LINES.set(id, this); },
  hang(stay) { if (!stay) this.gone = true; const l = this.line; if (!l) return; this.line = null; LINES.delete(l.id); karov.call('pipe-close', l.id).catch(() => {}); },
  steady(lag, rate) { const l = this.line; if (!l?.up) return; const was = l.rate || 0; l.rate = lag > 170 ? Math.max(4e6, Math.min(was || Infinity, rate || 20e6) * .7) : was && was * 1.3 < 6e8 ? was * 1.3 : 0; if (l.rate !== was) karov.call('pipe-rate', l.id, l.rate).catch(() => {}); },
  straight(o) { const l = this.line, raw = o.f instanceof File ? o.f : o.f.raw; if (!l?.up || !raw || o.stay || o.size - o.at < 1 << 20) return false; this.todo.shift(); this.flying -= o.at - (o.acked || 0); o.line = { from: o.at, raw, id: l.id }; o.block = o.ahead = null; this.json({ t: 'pfile', n: o.n, from: o.at }); return true; },
  event(m) {
    const l = this.line; if (!l || l.id !== m.id) return;
    if (m.t === 'up') { l.up = true; this.reaching = false; this.push?.(); }
    else if (m.t === 'got') { const i = this.ins?.get(m.n); if (i?.line && !i.dead) this.more(i, m.have); }
    else if (m.t === 'bad') { const i = this.ins?.get(m.n), o = this.outs?.get(m.n); if (i?.line) this.close(i, true); else if (o?.line) { this.json({ t: 'drop', n: m.n }); this.settle(m.n, 'failed'); } }
    else if (m.t === 'down') { this.hang(true); for (const i of [...(this.ins?.values() || [])]) if (i.line) this.back(i); for (const o of this.outs?.values() || []) if (o.line) this.json({ t: 'pdown', n: o.n }); this.reaching = false; setTimeout(() => this.busy() && this.reach(), 400); }
  },
  more(i, have) { i.have += have - i.line.have; i.kept = (i.kept || 0) + have - i.line.have; i.line.have = have; if (i.have >= i.size) this.keep(i); this.count(i); },
  async back(i) { const l = i.line; i.line = null; const have = await karov.call('pipe-leave', i.id).catch(() => null); if (i.dead) return; if (have === null) return this.close(i, true); i.have += have - l.have; i.kept = (i.kept || 0) + have - l.have; this.json({ t: 'pback', n: i.n, have }); if (i.have >= i.size) this.keep(i); this.count(i); },
  direct(m) {
    if (m.t === 'pipe') {
      if (!this.piping) return true; if (m.ask && this.caller) { if (this.line && !this.line.up && performance.now() - this.line.at < 3000) return true; this.hang(true); this.reaching = false; this.reach(); } // asked while it is on its way: one is enough
      else if (m.o && !this.caller) { const id = this.newest = m.o.id; karov.call('pipe-join', m.o).then(b => { if (!b) return; if (this.newest !== id) return karov.call('pipe-close', b.id); this.own(b.id); this.json({ t: 'pipe', b }); }).catch(() => {}); }
      else if (m.b && this.caller && m.b.id === this.line?.id) karov.call('pipe-back', m.b).catch(() => {}); return true;
    }
    const i = this.ins?.get(m.n), o = this.outs?.get(m.n);
    if (m.t === 'pfile') { if (i && !i.line && !i.dead) { i.line = { have: 0 }; karov.call('pipe-take', this.line?.id || '', m.n, i.id, m.from).catch(() => false).then(ok => { if (ok) return this.json({ t: 'pgo', n: m.n }); i.line = null; this.json({ t: 'pback', n: m.n, have: 0 }); }); } return true; }
    if (m.t === 'pgo') { if (o?.line) karov.give(this.line?.id || '', o.n, o.line.raw, o.size, o.line.from).catch(() => false).then(ok => { if (!ok && o.line) { o.line.no = true; this.json({ t: 'pdown', n: o.n }); } }); return true; }
    if (m.t === 'pdown') { if (i?.line) this.back(i); return true; }
    if (m.t === 'pback') { if (o?.line && Number.isSafeInteger(m.have) && m.have >= 0 && o.line.from + m.have <= o.size) { o.at = o.line.from + m.have; o.stay = !!o.line.no || this.line?.id === o.line.id; o.line = null; o.acked = Math.min(o.acked || 0, o.at); this.flying += o.at - o.acked; this.todo.unshift(o); this.push(); } return true; }
    return false;
  },
});
/* Extra roads between the same two computers. They are arranged over the channel that is already logged in, so nobody else can join. */
class Roads {
  constructor(say, files, ice, caller) { this.say = say; this.files = files; this.ice = ice; this.caller = caller; this.list = new Map(); }
  open(n) { if (!this.caller) return this.say({ t: 'lanes', n }); for (let i = this.list.size; i < Math.min(16, n); i++) this.make(i).go(); }
  make(i) {
    const pc = new RTCPeerConnection({ iceServers: this.ice || [] }), r = { pc, wait: [] }; this.list.set(i, r); pc.onicecandidate = e => e.candidate && this.say({ t: 'lane', i, ice: e.candidate }); pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') pc.close(); };
    const up = ch => { const go = () => this.files.lane(ch); ch.readyState === 'open' ? go() : ch.onopen = go; }; if (this.caller) up(pc.createDataChannel('lane', { ordered: false })); else pc.ondatachannel = e => e.channel.label === 'lane' && up(e.channel);
    r.go = async () => { await pc.setLocalDescription(); this.say({ t: 'lane', i, sdp: pc.localDescription }); }; return r;
  }
  async heard(m) {
    if (m.t === 'lanes') return this.caller && this.open(Number(m.n) || 1); if (!Number.isInteger(m.i) || m.i < 0 || m.i > 15) return; const r = this.list.get(m.i) || (this.caller ? null : this.make(m.i)); if (!r) return;
    if (m.sdp && !r.pc.remoteDescription) { await r.pc.setRemoteDescription(m.sdp); for (const c of r.wait) await r.pc.addIceCandidate(c).catch(() => {}); if (!this.caller) await r.go(); } else if (m.ice) r.pc.remoteDescription ? await r.pc.addIceCandidate(m.ice).catch(() => {}) : r.wait.push(m.ice);
  }
  close() { for (const r of this.list.values()) r.pc.close(); this.list.clear(); this.files.hang?.(); }
}
/* The transfer window: everything that is moving now, how fast, and how long is left */
const OVER = ['done', 'failed', 'rejected', 'full'];
function fileList(root, { cancel, tell } = {}) {
  const rows = new Map(), mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x) e.textContent = x; return e; }, size = n => n < 1048576 ? Math.ceil(n / 1024) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB', amount = (...t) => '\u2066' + t.join('') + '\u2069'; let speed = 0, seen = 0, at = 0, due, hide, away = false, extra = '';
  const head = mk('div', 'xhead'), title = mk('b'), pct = mk('span', 'xpct'), bar = mk('progress'), line = mk('p', 'xline'), more = mk('p', 'xline xmore'), list = mk('ul', 'xlist'), foot = mk('div', 'xfoot'), stopB = mk('button', '', 'ביטול ההעברה'), openB = mk('button', '', 'פתיחת התיקייה'), shut = mk('button', '', 'הסתרה'); for (const b of [stopB, openB, shut]) b.type = 'button'; pct.dir = 'ltr'; bar.max = 1; head.append(title, pct); foot.append(stopB, openB, shut); root.replaceChildren(head, bar, line, more, list, foot); root.setAttribute('role', 'status'); root.hidden = true;
  stopB.onclick = () => cancel?.(); openB.onclick = () => karov.call('downloads'); shut.onclick = () => { away = true; root.hidden = true; };
  const left = s => s < 60 ? `נשארו ${Math.max(1, Math.round(s))} שנ׳` : s < 3600 ? `נשארו ${Math.round(s / 60)} דק׳` : `נשארו ${(s / 3600).toFixed(1)} שע׳`;
  function draw() {
    due = null; const all = [...rows.values()], open = all.filter(r => !OVER.includes(r.state) && r.state !== 'paused'), held = all.filter(r => r.state === 'paused').length, full = all.some(r => r.state === 'full'), bad = all.filter(r => ['failed', 'rejected', 'full'].includes(r.state)).length, good = all.filter(r => r.state === 'done').length, total = all.reduce((a, r) => a + r.size, 0), got = all.reduce((a, r) => a + (r.state === 'done' ? r.size : r.done), 0), now = performance.now(), come = all.every(r => /(^|:)i\d/.test(r.key)), part = total ? got / total : open.length ? 0 : 1;
    if (at && now - at > 400) { const v = Math.max(0, (got - seen) / (now - at) * 1000); speed = speed ? speed * .7 + v * .3 : v; seen = got; at = now; } else if (!at) { at = now; seen = got; }
    const n = all.length === 1 ? 'קובץ אחד' : `${all.length} קבצים`; title.textContent = open.length ? come ? `מקבל ${n}` : `שולח ${n}` : held ? 'הקשר נקטע, והקובץ מחכה' : full ? 'אין מספיק מקום בדיסק' : bad ? good ? `${good} עברו, ${bad} לא עברו` : all.some(r => r.state === 'rejected') ? 'הצד השני לא קיבל את הקבצים' : 'ההעברה הופסקה' : come ? `התקבלו: ${n}` : `נשלחו: ${n}`;
    const check = open.length && open.every(r => r.state === 'checking'); pct.textContent = open.length || held ? Math.floor(part * 100) + '%' : ''; bar.value = part; const wait = open.length && open.every(r => r.state === 'waiting') && !got; line.textContent = held && !open.length ? 'ימשיך לבד מאותה נקודה כשהקשר יחזור' : check ? 'בודק מה כבר הגיע, וממשיך משם' : !open.length ? amount(size(got)) : wait ? 'ממתין לאישור' : amount(size(got), ' / ', size(total)) + (speed > 1000 ? ', ' + amount(size(speed), '/s') : ''); if (open.length && !wait && speed > 1000 && total - got > speed) line.append(', ', mk('span', '', left((total - got) / speed))); more.textContent = extra || (open.some(r => r.skip) ? `ממשיך מאותה נקודה, ${amount(size(all.reduce((a, r) => a + (r.skip || 0), 0)))} כבר היו שם` : ''); more.hidden = !more.textContent;
    const show = open.filter(r => r.done > 0).concat(open.filter(r => !r.done)).slice(0, 4); list.replaceChildren(...show.map(r => { const li = mk('li'), b = mk('bdi', '', r.name); b.dataset.raw = 1; li.append(b, mk('span', '', r.size ? Math.floor(r.done / r.size * 100) + '%' : '')); return li; })); root.classList.toggle('bad', !open.length && bad > 0); stopB.hidden = !open.length || !cancel; root.classList.toggle('held', !!held && !open.length); openB.hidden = open.length > 0 || !come || !good; if (!away) root.hidden = false;
    clearTimeout(hide); if (!open.length) hide = setTimeout(() => { root.hidden = true; rows.clear(); speed = at = seen = 0; away = false; extra = ''; tell?.(null); }, held ? 60000 : bad || extra ? 15000 : 6000); else due = setTimeout(draw, 250); tell?.({ title: title.textContent, pct: pct.textContent, part, line: line.textContent, on: open.length > 0, bad: bad > 0 });
  }
  return p => { if (p.note) { extra = p.note; if (!rows.size) { root.hidden = false; title.textContent = p.note; pct.textContent = line.textContent = ''; bar.value = 0; stopB.hidden = openB.hidden = true; clearTimeout(hide); hide = setTimeout(() => { root.hidden = true; extra = ''; }, 12000); } return; } if (p.state === 'gone') { const r = rows.get(p.key); rows.delete(p.key); if (r) { seen = Math.max(0, seen - r.done); } return; }
    let r = rows.get(p.key); if (!r) { if (rows.size && ![...rows.values()].some(r => !OVER.includes(r.state))) { rows.clear(); speed = at = seen = 0; away = false; } rows.set(p.key, r = { key: p.key, name: '', size: 0, done: 0 }); } if (p.name) r.name = p.name; if (p.size !== undefined) r.size = p.size; if (p.done !== undefined) r.done = p.done; if (p.skip) { r.skip = p.skip; seen += p.skip; } if (p.state) r.state = p.state; if (!due || OVER.includes(p.state) || p.state === 'paused') { clearTimeout(due); due = setTimeout(draw, 30); } };
}
