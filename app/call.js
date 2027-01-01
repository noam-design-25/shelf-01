'use strict';
/* Faces during a connection: each side turns on its own camera, nobody can turn on the other's. The camera travels beside the screen, encrypted like it, and always gives way to it. */
const CAMERA = { video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 }, facingMode: 'user' } };
/* The choices of this side: which camera and microphone, how sharp, a mirror, and whatever else the camera itself can adjust */
let CALL = { cam: '', mic: '', q: 360, mirror: true, tune: {} }; const callSubs = [], onCall = f => callSubs.push(f), mayCam = p => p?.talk === true && p.cam !== false;
function setCall(c, all) { if (!c) return; const was = CALL; CALL = { ...CALL, ...c, tune: c.tune || {} }; document.documentElement.classList.toggle('unmirror', !CALL.mirror); if (was.cam !== CALL.cam || was.q !== CALL.q) callSubs.forEach(f => f('cam')); else if (was.mic !== CALL.mic) callSubs.forEach(f => f('mic')); else if (all || was.mirror !== CALL.mirror) callSubs.forEach(f => f('')); window.__mirror?.(); }
const camAsk = () => { const w = CALL.q === 1080 ? 1920 : CALL.q === 720 ? 1280 : 640; return { video: { width: { ideal: w }, height: { ideal: CALL.q }, frameRate: { ideal: CALL.q > 360 ? 30 : 24, max: 30 }, ...CALL.cam ? { deviceId: { exact: CALL.cam } } : { facingMode: CALL.face || 'user' } } }; };
const micAsk = () => ({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...CALL.mic ? { deviceId: { exact: CALL.mic } } : {} } });
async function tuneCam(t, v) { const c = t?.getCapabilities?.() || {}; for (const [k, n] of Object.entries(v || {})) if (c[k]?.max > c[k]?.min) await t.applyConstraints({ advanced: [{ ...k === 'colorTemperature' ? { whiteBalanceMode: 'manual' } : {}, [k]: Math.min(c[k].max, Math.max(c[k].min, n)) }] }).catch(() => {}); }
async function openCam() { let s; try { s = await navigator.mediaDevices.getUserMedia(camAsk()); } catch (e) { if (!CALL.cam || e.name === 'NotAllowedError') throw e; s = await navigator.mediaDevices.getUserMedia(CAMERA); } const t = s.getVideoTracks()[0]; await tuneCam(t, CALL.tune); return t; } // a camera that was unplugged gives way to the usual one
async function nextCam(save) { const l = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.deviceId); if (l.length < 2) return; const i = l.findIndex(d => d.deviceId === CALL.now); save(l[(i + 1) % l.length].deviceId); }
const MIC = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };
async function camPace(sender, kbps = 600) { // the face gets what the screen can spare
  if (!sender?.track) return; const p = sender.getParameters(), e = p.encodings?.[0]; if (!e) return; const h = sender.track.getSettings().height || 360, want = kbps < 150 ? 120 : kbps < 350 ? 240 : kbps < 500 ? 360 : CALL.q; if (kbps >= 500 && CALL.q > 360) kbps = CALL.q === 1080 ? 3000 : 1500;
  e.maxBitrate = kbps * 1000; e.maxFramerate = kbps < 150 ? 10 : 24; e.scaleResolutionDownBy = Math.max(1, h / want); e.priority = e.networkPriority = 'low'; await sender.setParameters(p).catch(() => {});
}
/* One small board of faces. The same one sits over the remote picture, in a window of its own on the computer that is shown, and on the phone. */
class Faces {
  constructor(root, { cam, mic, close, next }) {
    this.root = root; this.doc = root.ownerDocument; this.tiles = new Map(); root.classList.add('faces'); this.grid = this.make('div', 'grid'); this.self = this.make('video', 'self'); this.self.muted = true; this.bar = this.make('div', 'bar');
    this.cam = this.button('cam', 'המצלמה שלי', cam); this.mic = this.button('micoff', 'המיקרופון שלי', mic); this.swap = this.button('refresh', 'החלפת מצלמה', next); this.swap.hidden = true; this.x = this.button('x', 'סגירת השיחה', close); this.x.classList.add('cut'); this.bar.append(this.mic, this.cam, this.swap, this.x); root.append(this.grid, this.self, this.bar);
  }
  make(t, c = '') { const e = this.doc.createElement(t); e.className = c; if (t === 'video') { e.autoplay = e.playsInline = true; e.setAttribute('playsinline', ''); e.disablePictureInPicture = true; } return e; }
  button(i, label, f) { const b = this.make('button'); b.type = 'button'; b.title = T(label); b.setAttribute('aria-label', T(label)); b.append(icon(i)); b.onclick = f; return b; }
  face(key, name, track) { // no track: that side has no camera on
    let t = this.tiles.get(key); if (!track) { if (t) { t.box.remove(); this.tiles.delete(key); } return; }
    if (!t) { const box = this.make('figure'), v = this.make('video'), n = this.make('figcaption'); v.muted = true; box.append(v, n); this.grid.append(box); this.tiles.set(key, t = { box, v, n }); } if (t.v.srcObject?.getVideoTracks()[0] !== track) t.v.srcObject = new MediaStream([track]); t.v.play().catch(() => {}); t.n.textContent = name || '';
  }
  mine(track, micOn) {
    this.self.classList.toggle('plainly', !CALL.mirror || track?.getSettings().facingMode === 'environment'); if (track) { CALL.now = track.getSettings().deviceId; navigator.mediaDevices.enumerateDevices().then(l => { this.swap.hidden = !track || l.filter(d => d.kind === 'videoinput').length < 2; }).catch(() => {}); } else this.swap.hidden = true;
    this.self.hidden = !track; if (track) { if (this.self.srcObject?.getVideoTracks()[0] !== track) this.self.srcObject = new MediaStream([track]); this.self.play().catch(() => {}); } else this.self.srcObject = null;
    this.cam.setAttribute('aria-pressed', !!track); this.cam.replaceChildren(icon(track ? 'cam' : 'camoff')); this.mic.setAttribute('aria-pressed', !!micOn); this.mic.replaceChildren(icon(micOn ? 'mic' : 'micoff')); this.root.classList.toggle('alone', !this.tiles.size && !!track);
  }
  get empty() { return !this.tiles.size && this.self.hidden; }
  drag(area) { // moves by hand, and stays inside the window
    let s = null; this.root.onpointerdown = e => { if (e.target.closest('button')) return; const r = this.root.getBoundingClientRect(); s = { x: e.clientX - r.left, y: e.clientY - r.top }; this.root.setPointerCapture(e.pointerId); e.stopPropagation(); };
    this.root.onpointermove = e => { if (!s) return; const a = area.getBoundingClientRect(), r = this.root.getBoundingClientRect(), x = Math.max(8, Math.min(a.width - r.width - 8, e.clientX - s.x - a.left)), y = Math.max(8, Math.min(a.height - r.height - 8, e.clientY - s.y - a.top)); Object.assign(this.root.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' }); }; this.root.onpointerup = this.root.onpointercancel = () => { s = null; };
  }
}
