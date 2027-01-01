'use strict';
/* The line of light: it runs along the edge of the glass and climbs around whatever is chosen. One spring moves it; when nothing moves, nothing is drawn. */
const LINE = (() => {
  const NS = 'http://www.w3.org/2000/svg', make = (t, a = {}, ...k) => { const e = document.createElementNS(NS, t); for (const n in a) e.setAttribute(n, a[n]); e.append(...k); return e; }; let n = 0;
  const still = () => document.body.classList.contains('calm') || matchMedia('(prefers-reduced-motion:reduce)').matches, rtl = () => document.documentElement.dir !== 'ltr';
  function svg(host, down) {
    const id = 'ln' + n++, d = down ? { x1: 0, y1: 0, x2: 0, gradientUnits: 'userSpaceOnUse' } : { y1: 0, x1: 0, y2: 0, gradientUnits: 'userSpaceOnUse' }, stop = (o, a) => make('stop', { offset: o, 'stop-opacity': a });
    const ends = make('linearGradient', { id, ...d }, stop(0, 0), stop(.1, 1), stop(.9, 1), stop(1, 0)), p = ['hill', 'halo', 'ray'].map(c => make('path', { class: c, ...(c === 'hill' ? {} : { stroke: `url(#${id})` }) })), s = make('svg', { class: 'line', 'aria-hidden': 'true' }, make('defs', {}, ends), ...p);
    host.prepend(s); return { s, size: (w, h) => { s.setAttribute('viewBox', `0 0 ${w} ${h}`); ends.setAttribute(down ? 'y2' : 'x2', down ? h : w); }, set: (hill, all) => { p[0].setAttribute('d', hill); p[1].setAttribute('d', all); p[2].setAttribute('d', all); } };
  }
  function spring(draw) { // each number leaves softly, arrives softly and never runs past its goal, at the same pace on a 60 and on a 120 picture-a-second screen; the first time, and for whoever asked for calm, it is simply there
    let at = null, v = [], goal = null, on = 0, then = 0; const stop = () => { on = then = 0; v = goal.map(() => 0); at = [...goal]; };
    const step = t => { const dt = Math.min(.05, then ? (t - then) / 1000 : .016), w = 15, e = Math.exp(-w * dt); then = t; let left = 0; at = at.map((a, i) => { const d = a - goal[i], j = v[i] + w * d, n = goal[i] + (d + j * dt) * e; v[i] = (v[i] - w * j * dt) * e; left += Math.abs(n - goal[i]) + Math.abs(v[i]) * .02; return n; }); if (left > .05) on = requestAnimationFrame(step); else stop(); draw(at); };
    return (g, now) => { goal = g; if (!at || now || still()) { cancelAnimationFrame(on); stop(); draw(at); } else on ||= requestAnimationFrame(step); };
  }
  const watch = (el, attrs, f) => { let t = 0; const soon = () => { t ||= requestAnimationFrame(() => { t = 0; f(); }); }; new MutationObserver(soon).observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: attrs }); new MutationObserver(() => f(true)).observe(document.documentElement, { attributes: true, attributeFilter: ['dir'] }); new ResizeObserver(() => f(true)).observe(el); return soon; };
  // Down the side of a column: host holds the drawing, panel is the glass, list scrolls inside it
  function side(host, panel, list, pick) {
    const L = svg(host, true); let W = 0, H = 0, far = 8;
    const go = spring(([y, h, k]) => {
      const X = u => (rtl() ? u : W - u).toFixed(1), top = Math.max(2, y), end = Math.min(H - 2, y + h), r = Math.max(0, Math.min(12, (end - top) / 2 - 1)), from = Math.min(26, Math.max(0, top - r)), to = Math.max(H - 26, Math.min(H, end + r)), out = 1.5 + (W - far - 1.5) * k, e = 1.5, c = Math.min(r, (out - e) / 2);
      if (k < .02 || end - top < 6) return L.set('', `M${X(e)} 26V${H - 26}`);
      const f = r * .45, wrap = `C${X(e)} ${top + f - r} ${X(e + f)} ${top} ${X(e + c)} ${top}H${X(out - c)}Q${X(out)} ${top} ${X(out)} ${top + c}V${end - c}Q${X(out)} ${end} ${X(out - c)} ${end}H${X(e + c)}C${X(e + f)} ${end} ${X(e)} ${end - f + r} ${X(e)} ${end + r}`, a = Math.max(from, top - r);
      L.set(`M${X(e)} ${top - r}${wrap}Z`, `M${X(e)} ${from}V${a}${wrap}V${to}`);
    });
    const aim = now => {
      const o = host.getBoundingClientRect(), p = panel.getBoundingClientRect(), v = list.getBoundingClientRect(); if (!p.height) return; const z = p.width / (panel.offsetWidth || 1) || 1; W = panel.offsetWidth; H = panel.offsetHeight; L.size(W, H); Object.assign(L.s.style, { left: (p.left - o.left) / z - host.clientLeft + 'px', top: (p.top - o.top) / z - host.clientTop + 'px', width: W + 'px', height: H + 'px' });
      const b = list.querySelector(pick), q = b?.getBoundingClientRect(), mid = q && (q.top + q.bottom) / 2; if (!q || !q.height || mid < v.top || mid > v.bottom) return go([H / 2, 40, 0], now === true); far = rtl() ? (p.right - q.right) / z : (q.left - p.left) / z; go([(q.top - p.top) / z, q.height / z, 1], now === true);
    };
    const soon = watch(list, ['class', 'aria-selected', 'aria-pressed'], aim); new ResizeObserver(() => aim(true)).observe(panel); list.addEventListener('scroll', () => aim(true), { passive: true }); soon(); return aim;
  }
  // Along the bottom of a bar
  function under(bar, pick) {
    const L = svg(bar, false); let W = 0, H = 0;
    const go = spring(([x, k]) => { const s = Math.min(46, W / 9), R = 30, top = H - (H - 5) * k, a = Math.min(s * 1.2, x - R), b = Math.min(s * 1.2, W - R - x), hump = `C${x - a * .48} ${H} ${x - a * .64} ${top} ${x} ${top}C${x + b * .64} ${top} ${x + b * .48} ${H} ${x + b} ${H}`; L.set(`M${x - a} ${H}${hump}Z`, `M${R} ${H}L${x - a} ${H}${hump}L${W - R} ${H}`); }); let was = null;
    const aim = now => { W = bar.clientWidth; H = bar.clientHeight; if (!W) return; L.size(W, H); const all = [...bar.querySelectorAll(pick)].filter(b => b.offsetWidth), b = all.find(b => b !== was) || all[0]; was = all.length > 1 ? was : b || null; const x = b ? b.offsetLeft + b.offsetWidth / 2 : aim.x ?? W / 2; aim.x = x; go([Math.max(44, Math.min(W - 44, x)), b ? 1 : 0], now === true); };
    watch(bar, ['aria-pressed', 'aria-expanded', 'hidden'], aim)(); return aim;
  }
  return { side, under };
})();
if (document.body.classList.contains('main')) { const $ = i => document.getElementById(i); LINE.side($('list'), $('list'), $('screens'), '.mon.on .row-go'); LINE.side(document.querySelector('#settings .cols'), $('tabs'), $('tabs'), '[aria-selected=true]'); LINE.side(document.querySelector('#manage .cols'), $('manSide'), $('manList'), '[aria-pressed=true]'); }
