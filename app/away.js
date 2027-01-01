'use strict';
/* Meeting point for computers on different networks. Public message brokers carry short encrypted notes until the two
   computers reach each other directly; they see a random topic name and ciphertext, never a name, password, picture or input. */
const mqttStr = s => { const b = new TextEncoder().encode(s); return [b.length >> 8, b.length & 255, ...b]; };
function mqttPacket(head, ...parts) { let n = parts.reduce((a, p) => a + p.length, 0); const len = []; do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; len.push(d); } while (n); const out = new Uint8Array(1 + len.length + parts.reduce((a, p) => a + p.length, 0)); out[0] = head; out.set(len, 1); let at = 1 + len.length; for (const p of parts) { out.set(p, at); at += p.length; } return out; }

class Broker {
  constructor(url, topics, message, state) { Object.assign(this, { url, topics, message, state, up: false, wait: 1000 }); this.open(); }
  open() {
    if (this.dead) return; let ws; try { const u = new URL(this.url), who = u.username ? [u.username, u.password] : null; u.username = u.password = ''; this.who = who; ws = this.ws = new WebSocket(u.href, 'mqtt'); } catch { return; } ws.binaryType = 'arraybuffer'; let buf = new Uint8Array(0);
    const slow = setTimeout(() => ws.close(), 12000);
    ws.onopen = () => ws.send(mqttPacket(0x10, mqttStr('MQTT'), [4, this.who ? 0xc2 : 2, 0, 45], mqttStr('k' + hexOf(crypto.getRandomValues(new Uint8Array(10)))), ...(this.who || []).map(mqttStr)));
    ws.onmessage = e => {
      const more = new Uint8Array(e.data), all = new Uint8Array(buf.length + more.length); all.set(buf); all.set(more, buf.length); buf = all;
      while (buf.length > 1) {
        let n = 0, m = 1, i = 1, b; do { if (i >= buf.length || i > 4) return; b = buf[i++]; n += (b & 127) * m; m *= 128; } while (b & 128); if (buf.length < i + n) return;
        const type = buf[0] >> 4, body = buf.slice(i, i + n), qos = buf[0] >> 1 & 3; buf = buf.slice(i + n);
        if (type === 2) { if (body[1]) return ws.close(); clearTimeout(slow); this.up = true; this.wait = 1000; this.heard = Date.now(); if (this.topics.size) this.sub([...this.topics]); this.state(); }
        else if (type === 3) { const t = body[0] << 8 | body[1]; this.message(new TextDecoder().decode(body.subarray(2, 2 + t)), body.slice(2 + t + (qos ? 2 : 0))); }
        else if (type === 13) this.heard = Date.now();
      }
    };
    ws.onclose = () => { clearTimeout(slow); if (this.ws !== ws) return; this.up = false; this.state(); if (!this.dead) { this.again = setTimeout(() => this.open(), this.wait + Math.random() * 500); this.wait = Math.min(60000, this.wait * 2); } };
    this.beat ??= setInterval(() => { if (!this.up) return; if (Date.now() - this.heard > 70000) return this.kick(); this.ws.send(mqttPacket(0xc0)); }, 25000);
  }
  kick() { clearTimeout(this.again); const w = this.ws; this.ws = null; try { w?.close(); } catch {} this.up = false; this.wait = 1000; this.open(); }
  sub(list) { if (this.up) for (const t of list) this.ws.send(mqttPacket(0x82, [0, 1 + Math.floor(Math.random() * 254)], mqttStr(t), [0])); }
  unsub(list) { if (this.up) for (const t of list) this.ws.send(mqttPacket(0xa2, [0, 1 + Math.floor(Math.random() * 254)], mqttStr(t))); }
  pub(topic, bytes) { if (this.up && this.ws.bufferedAmount < 1 << 20) this.ws.send(mqttPacket(0x30, mqttStr(topic), bytes)); }
  close() { this.dead = true; clearTimeout(this.again); clearInterval(this.beat); this.ws?.close(); }
}
const hexOf = b => [...b].map(x => x.toString(16).padStart(2, '0')).join(''), bytesOf = s => Uint8Array.from(s.match(/../g), x => parseInt(x, 16));

class Meeting {
  constructor(urls, state = () => {}) { this.topics = new Set(); this.rooms = new Map(); this.seen = new Map(); this.brokers = urls.map(u => new Broker(u, this.topics, (t, b) => this.receive(t, b), () => state(this))); this.wake = () => this.brokers.forEach(b => b.kick()); addEventListener('online', this.wake); }
  get up() { return this.brokers.filter(b => b.up).length; }
  async join(topic, keyHex, on) { const key = await crypto.subtle.importKey('raw', bytesOf(keyHex), 'AES-GCM', false, ['encrypt', 'decrypt']); this.rooms.set(topic, { key, on }); this.topics.add(topic); for (const b of this.brokers) b.sub([topic]); }
  leave(topic) { this.rooms.delete(topic); this.topics.delete(topic); for (const b of this.brokers) b.unsub([topic]); }
  async send(topic, key, m) { // the topic is authenticated too, so a note cannot be moved to another place
    const iv = crypto.getRandomValues(new Uint8Array(12)), plain = new TextEncoder().encode(JSON.stringify({ i: hexOf(crypto.getRandomValues(new Uint8Array(8))), at: Date.now(), m }));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(topic) }, key, plain)), out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); for (const b of this.brokers) b.pub(topic, out);
  }
  async receive(topic, bytes) {
    const r = this.rooms.get(topic); if (!r || bytes.length < 30 || bytes.length > 200000) return;
    let j; try { j = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(topic) }, r.key, bytes.slice(12)))); } catch { return; }
    if (this.seen.has(j.i)) return; this.seen.set(j.i, 1); if (this.seen.size > 3000) for (const k of [...this.seen.keys()].slice(0, 1000)) this.seen.delete(k); // every note arrives once per broker
    if (j.m && typeof j.m === 'object') r.on(j.m, r.key, Number(j.at) || 0);
  }
  close() { removeEventListener('online', this.wake); for (const b of this.brokers) b.close(); }
}
const roomOf = (topic, side) => `karov1/${topic}/${side}`;

/* The side that connects. Same shape as connectServer, so the rest of the viewer does not care which way it goes. */
function connectAway({ topic, key, brokers }, { open, message, close }) {
  const sid = crypto.randomUUID(), mine = []; let k = null, ask, sendAt, joined = false, answered = false, dead = false, tries = 0;
  const meet = new Meeting(brokers), say = m => k && !dead && meet.send(roomOf(topic, 'h'), k, m);
  const flush = () => { sendAt = null; if (mine.length) say({ t: 'sig', sid, list: mine }); };
  const api = {
    up: () => meet.up,
    send(m) {
      if (m.t === 'join') { const go = () => { if (joined || dead) return; tries += meet.up ? 1 : .4; if (tries > 11) return message({ t: 'error', code: 'offline' }); say({ t: 'join', sid, up: m.up }); }; go(); ask = setInterval(() => { if (!joined) go(); else if (!answered) flush(); }, 1500); }
      else if (m.t === 'sig') { mine.push(m.data); sendAt ??= setTimeout(flush, 150); }
      else if (m.t === 'bye') say({ t: 'bye', sid });
    },
    close() { if (dead) return; clearInterval(ask); clearTimeout(sendAt); setTimeout(() => { dead = true; meet.close(); }, 400); message = () => {}; },
  };
  const had = new Set();
  crypto.subtle.importKey('raw', bytesOf(key), 'AES-GCM', false, ['encrypt', 'decrypt']).then(async x => {
    k = x; await meet.join(roomOf(topic, 'v'), key, m => {
      if (m.sid !== sid) return;
      if (m.t === 'joined' && !joined) { joined = true; message({ t: 'joined', sid, ice: Array.isArray(m.ice) ? m.ice : [] }); }
      else if (m.t === 'sig' && Array.isArray(m.list)) { answered = true; for (const d of m.list) { const s = JSON.stringify(d); if (!had.has(s)) { had.add(s); message({ t: 'sig', sid, data: d }); } } }
      else if (m.t === 'bye' || m.t === 'error') message(m);
    }); open?.(api);
  }).catch(() => close?.());
  return api;
}

/* The shared computer waits in one room per remembered computer or open invitation */
class AwayHost {
  constructor(onState, onPong, version) { this.version = version; this.ups = new Map(); this.tried = new Map(); this.rooms = new Map(); this.watch = new Map(); this.onState = onState; this.onPong = onPong; this.joins = []; }
  async sync(a) {
    this.ice = a.ice; const want = new Map(a.on ? a.listen.map(r => [r.topic, r.key]) : []), look = new Map(a.on ? a.known.map(r => [r.topic, r]) : []);
    if (!want.size && !look.size) { this.meet?.close(); this.meet = null; this.rooms.clear(); this.watch.clear(); return this.onState(null); }
    if (!this.meet || this.urls !== a.brokers.join()) { this.meet?.close(); this.rooms.clear(); this.watch.clear(); this.urls = a.brokers.join(); this.meet = new Meeting(a.brokers, m => { this.onState(m); if (m.up) setTimeout(() => this.ping(), 300); }); }
    for (const t of this.rooms.keys()) if (!want.has(t)) { this.meet.leave(roomOf(t, 'h')); this.rooms.delete(t); }
    for (const t of this.watch.keys()) if (!look.has(t)) { this.meet.leave(roomOf(t, 'v')); this.watch.delete(t); }
    for (const [t, k] of want) if (!this.rooms.has(t)) { this.rooms.set(t, k); await this.meet.join(roomOf(t, 'h'), k, (m, key, at) => this.note(t, m, key, at)); }
    for (const [t, r] of look) if (!this.watch.has(t)) { this.watch.set(t, r); await this.meet.join(roomOf(t, 'v'), r.key, m => { if (m.t === 'pong') { this.onPong(r.k); this.compare(t, r, m.v); } }); }
    this.onState(this.meet); this.ping();
  }
  // Remembered computers pass updates to each other over the internet. Whoever is older receives; the signature decides, not the sender.
  compare(topic, r, v) {
    const mine = this.version(); if (!/^\d+\.\d+\.\d+$/.test(v || '') || v === mine || this.swap || Date.now() - (this.tried.get(topic + v + mine) || 0) < 1800000) return; this.tried.set(topic + v + mine, Date.now());
    let s; const link = connectAway({ topic, key: r.key, brokers: this.urls.split(',') }, { open: l => l.send({ t: 'join', up: true }), close() {}, message: m => {
      if (m.t === 'joined' && !s) { s = new Swap(link, m.sid, [...m.ice, ...(this.ice || [])], true); s.done = () => { this.swap = null; link.close(); }; } else if (m.t === 'sig') s?.signal(m.data).catch(e => console.error(e)); else if (m.t === 'error') { this.swap = null; link.close(); } } });
    this.swap = link; setTimeout(() => { if (this.swap === link) { s ? s.end() : link.close(); this.swap = null; } }, 180000);
  }
  ping() { if (this.meet) for (const [t] of this.watch) { const r = this.meet.rooms.get(roomOf(t, 'v')); if (r) this.meet.send(roomOf(t, 'h'), r.key, { t: 'ping', v: this.version() }); } }
  // Notes pass through public servers, so somebody could record one and play it again later. An old request to connect is not answered.
  // A computer with a wrong clock still gets in, as long as its notes are newer than the last one heard in the same room.
  timely(topic, at) {
    const now = Date.now(), K = 'lineo-heard'; let all = {}; try { all = JSON.parse(localStorage.getItem(K)) || {}; } catch {} const last = all[topic] || 0; if (last && Math.abs(now - at) > 600000 && at <= last) return false;
    if (at > last) { all[topic] = at; const e = Object.entries(all); if (e.length > 80) all = Object.fromEntries(e.sort((a, b) => b[1] - a[1]).slice(0, 60)); try { localStorage.setItem(K, JSON.stringify(all)); } catch {} } return true;
  }
  note(topic, m, key, at) {
    const say = x => this.meet?.send(roomOf(topic, 'v'), key, x);
    if (m.t === 'ping') return say({ t: 'pong', v: this.version() });
    if (typeof m.sid !== 'string' || !/^[0-9a-f-]{36}$/.test(m.sid)) return; const have = hosts.get(m.sid) || this.ups.get(m.sid);
    if (m.t === 'join') {
      if (!have) {
        if (!this.timely(topic, at)) return; const now = Date.now(); this.joins = this.joins.filter(j => now - j.at < 60000); if (this.joins.filter(j => j.topic === topic).length >= 10 || this.joins.length >= 40 || hosts.size >= 8) return say({ t: 'error', sid: m.sid, code: 'rate' }); this.joins.push({ at: now, topic });
        const mine = [], had = new Set(); let timer; const flush = () => { timer = null; if (mine.length) say({ t: 'sig', sid: m.sid, list: mine }); };
        const link = { close() {}, send: x => { if (x.t === 'sig') { mine.push(x.data); timer ??= setTimeout(flush, 150); } else if (x.t === 'bye') say({ t: 'bye', sid: m.sid }); } }, s = m.up ? new Swap(link, m.sid, this.ice, false) : new HostSession(m.sid, link, this.ice, true); s.far = true; if (m.up) { s.had = had; s.repeat = flush; this.ups.set(m.sid, s); s.done = () => this.ups.delete(m.sid); return say({ t: 'joined', sid: m.sid, ice: this.ice }); } s.had = had; s.repeat = flush; hosts.set(m.sid, s);
      }
      say({ t: 'joined', sid: m.sid, ice: this.ice });
    } else if (m.t === 'sig' && have?.had && Array.isArray(m.list)) {
      let fresh = 0; for (const d of m.list.slice(0, 60)) { const s = JSON.stringify(d); if (have.had.has(s)) continue; have.had.add(s); fresh++; have.signal(d).catch(e => console.error(e)); } if (!fresh) have.repeat(); // it is asking again, so our reply was lost
    } else if (m.t === 'bye' && have?.far) have.end();
  }
}

/* One short direct connection that carries a signed update from the newer computer to the older one */
class Swap {
  constructor(link, sid, ice, caller) {
    this.link = link; this.sid = sid; this.queue = []; const pc = this.pc = new RTCPeerConnection({ iceServers: ice || [] }); this.timer = setTimeout(() => this.end(), 170000);
    pc.onicecandidate = e => e.candidate && link.send({ t: 'sig', sid, data: { ice: e.candidate } }); pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) this.end(); };
    if (caller) { this.run(pc.createDataChannel('update')); pc.setLocalDescription().then(() => link.send({ t: 'sig', sid, data: { sdp: pc.localDescription } })); } else pc.ondatachannel = e => e.channel.label === 'update' && this.run(e.channel);
  }
  async signal(d) {
    if (d.sdp && !this.pc.remoteDescription) { await this.pc.setRemoteDescription(d.sdp); for (const c of this.queue) await this.pc.addIceCandidate(c).catch(() => {}); if (d.sdp.type === 'offer') { await this.pc.setLocalDescription(); this.link.send({ t: 'sig', sid: this.sid, data: { sdp: this.pc.localDescription } }); } }
    else if (d.ice) this.pc.remoteDescription ? await this.pc.addIceCandidate(d.ice).catch(() => {}) : this.queue.push(d.ice);
  }
  run(ch) {
    ch.binaryType = 'arraybuffer'; const parts = []; let size = 0, theirs = null, n = 0, sent = false; const hello = () => { if (theirs || ch.readyState !== 'open') return; ch.send(JSON.stringify({ v: info.version, again: n++ > 0 })); setTimeout(hello, 500); }; ch.readyState === 'open' ? hello() : ch.onopen = hello;
    ch.onclose = () => this.end();
    ch.onmessage = async e => {
      if (typeof e.data !== 'string') { size += e.data.byteLength; if (size > 20 << 20) return this.end(); parts.push(new Uint8Array(e.data)); return; }
      const m = parse(e.data);
      if (m.v) { if (!theirs || m.again) ch.send(JSON.stringify({ v: info.version })); theirs = String(m.v); if (sent) return; sent = true; if (theirs !== info.version && atLeast(info.version, theirs)) { const b = await karov.call('update-self'); if (!b) return this.end(); for (let i = 0; i < b.length; i += 16384) { while (ch.bufferedAmount > 1 << 20) await new Promise(r => setTimeout(r, 20)); if (ch.readyState !== 'open') return; ch.send(b.slice(i, i + 16384)); } ch.send(JSON.stringify({ end: true })); } }
      else if (m.end) { const all = new Uint8Array(size); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } const r = await karov.call('update-install', all); if (r.error) console.warn('update from a remembered computer:', r.error); ch.send(JSON.stringify({ got: true })); setTimeout(() => this.end(), 500); }
      else if (m.got) this.end();
    };
  }
  end() { if (this.over) return; this.over = true; clearTimeout(this.timer); this.link.send({ t: 'bye', sid: this.sid }); setTimeout(() => this.pc.close(), 100); this.done?.(); }
}
