'use strict';
/* Faces during a connection: each side turns on its own camera, nobody can turn on the other's. The camera travels beside the screen, encrypted like it, and always gives way to it. */
const CAMERA = { video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 }, facingMode: 'user' } };
const MIC = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };
async function camPace(sender, kbps = 600) { // the face gets what the screen can spare
  if (!sender?.track) return; const p = sender.getParameters(), e = p.encodings?.[0]; if (!e) return; const h = sender.track.getSettings().height || 360, want = kbps < 150 ? 120 : kbps < 350 ? 240 : 360;
  e.maxBitrate = kbps * 1000; e.maxFramerate = kbps < 150 ? 10 : 24; e.scaleResolutionDownBy = Math.max(1, h / want); e.priority = e.networkPriority = 'low'; await sender.setParameters(p).catch(() => {});
}
/* One small board of faces. The same one sits over the remote picture, in a window of its own on the computer that is shown, and on the phone. */
class Faces {
  constructor(root, { cam, mic, close }) {
    this.root = root; this.doc = root.ownerDocument; this.tiles = new Map(); root.classList.add('faces'); this.grid = this.make('div', 'grid'); this.self = this.make('video', 'self'); this.self.muted = true; this.bar = this.make('div', 'bar');
    this.cam = this.button('cam', 'המצלמה שלי', cam); this.mic = this.button('micoff', 'המיקרופון שלי', mic); this.x = this.button('x', 'סגירת השיחה', close); this.x.classList.add('cut'); this.bar.append(this.mic, this.cam, this.x); root.append(this.grid, this.self, this.bar);
  }
  make(t, c = '') { const e = this.doc.createElement(t); e.className = c; if (t === 'video') { e.autoplay = e.playsInline = true; e.setAttribute('playsinline', ''); e.disablePictureInPicture = true; } return e; }
  button(i, label, f) { const b = this.make('button'); b.type = 'button'; b.title = T(label); b.setAttribute('aria-label', T(label)); b.append(icon(i)); b.onclick = f; return b; }
  face(key, name, track) { // no track: that side has no camera on
    let t = this.tiles.get(key); if (!track) { if (t) { t.box.remove(); this.tiles.delete(key); } return; }
    if (!t) { const box = this.make('figure'), v = this.make('video'), n = this.make('figcaption'); v.muted = true; box.append(v, n); this.grid.append(box); this.tiles.set(key, t = { box, v, n }); } if (t.v.srcObject?.getVideoTracks()[0] !== track) t.v.srcObject = new MediaStream([track]); t.v.play().catch(() => {}); t.n.textContent = name || '';
  }
  mine(track, micOn) {
    this.self.hidden = !track; if (track) { if (this.self.srcObject?.getVideoTracks()[0] !== track) this.self.srcObject = new MediaStream([track]); this.self.play().catch(() => {}); } else this.self.srcObject = null;
    this.cam.setAttribute('aria-pressed', !!track); this.cam.replaceChildren(icon(track ? 'cam' : 'camoff')); this.mic.setAttribute('aria-pressed', !!micOn); this.mic.replaceChildren(icon(micOn ? 'mic' : 'micoff')); this.root.classList.toggle('alone', !this.tiles.size && !!track);
  }
  get empty() { return !this.tiles.size && this.self.hidden; }
  drag(area) { // moves by hand, and stays inside the window
    let s = null; this.root.onpointerdown = e => { if (e.target.closest('button')) return; const r = this.root.getBoundingClientRect(); s = { x: e.clientX - r.left, y: e.clientY - r.top }; this.root.setPointerCapture(e.pointerId); e.stopPropagation(); };
    this.root.onpointermove = e => { if (!s) return; const a = area.getBoundingClientRect(), r = this.root.getBoundingClientRect(), x = Math.max(8, Math.min(a.width - r.width - 8, e.clientX - s.x - a.left)), y = Math.max(8, Math.min(a.height - r.height - 8, e.clientY - s.y - a.top)); Object.assign(this.root.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' }); }; this.root.onpointerup = this.root.onpointercancel = () => { s = null; };
  }
}
