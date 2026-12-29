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
    if (e.isFile) { const f = await new Promise((r, j) => e.file(r, j)).catch(() => null); if (f && !(at && /^(\.DS_Store|Thumbs\.db|desktop\.ini)$/.test(f.name))) out.push(at ? { name: at + f.name, size: f.size, slice: (a, b) => f.slice(a, b) } : f); return; }
    const rd = e.createReader(); for (;;) { const part = await new Promise((r, j) => rd.readEntries(r, j)).catch(() => []); if (!part.length) break; for (const x of part) await walk(x, `${at}${e.name}/`); }
  };
  for (const r of roots) await walk(r, ''); return out;
}
class Files {
  constructor(channel, { accept, progress }) {
    this.ch = channel; this.accept = accept; this.progress = progress; this.queue = []; this.out = null; this.in = null; this.work = Promise.resolve(); this.n = 0;
    channel.binaryType = 'arraybuffer'; channel.bufferedAmountLowThreshold = 1 << 20;
    channel.addEventListener('message', e => { this.work = this.work.then(() => this.receive(e.data)).catch(err => { console.error('files:', err?.message); this.cancelIn(); }); });
    channel.addEventListener('close', () => { this.cancelIn(); if (this.out) { this.progress({ key: this.out.key, state: 'failed' }); this.wake?.(); this.out.f.close?.(); this.out = null; } for (const q of this.queue) q.f.close?.(); });
  }
  json(m) { if (this.ch.readyState === 'open') this.ch.send(JSON.stringify(m)); }
  add(list) { for (const f of list) { const key = 'o' + ++this.n; this.queue.push({ f, key }); this.progress({ key, name: f.name, size: f.size, done: 0, state: 'waiting' }); } this.next(); }
  next() { if (this.out || !this.queue.length) return; this.out = { ...this.queue.shift(), sent: 0, acked: 0 }; this.json({ t: 'offer', name: this.out.f.name, size: this.out.f.size }); }
  finish(state) { const o = this.out; if (!o) return; this.out = null; o.f.close?.(); this.wake?.(); this.progress({ key: o.key, state }); this.next(); }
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
    const m = parse(data);
    if (m.t === 'offer') {
      const ok = !this.in && Number.isSafeInteger(m.size) && m.size >= 0 && typeof m.name === 'string' && await this.accept(m);
      if (!ok) return this.json({ t: 'reject' });
      const id = await karov.call('file-open', m.name, m.size).catch(e => { console.error('file-open:', e.message); return null; });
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
const STATE = { waiting: 'ממתין לאישור', sending: '', receiving: '', done: 'הושלם', failed: 'נכשל', rejected: 'הצד השני דחה' };
function fileList(root) {
  const rows = new Map();
  return p => {
    let r = rows.get(p.key);
    if (!r) { const li = document.createElement('li'); li.innerHTML = '<bdi></bdi><span></span><progress max="1" value="0"></progress>'; root.append(li); rows.set(p.key, r = { li, size: 0 }); }
    if (p.name) r.li.children[0].textContent = p.name;
    if (p.size !== undefined) r.size = p.size;
    if (p.done !== undefined) r.li.children[2].value = r.size ? p.done / r.size : 0;
    if (p.state === 'done') r.li.children[2].value = 1;
    if (p.state) r.li.children[1].textContent = STATE[p.state] || (r.li.children[2].value * 100).toFixed(0) + '%';
    if (['done', 'failed', 'rejected'].includes(p.state)) setTimeout(() => { r.li.remove(); rows.delete(p.key); }, 8000);
  };
}
