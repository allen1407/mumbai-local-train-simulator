// Fly along: glide the length of a line, or a planned route, from above, from low behind a train, or from the driver's seat.
import * as THREE from 'three';
import { place, trainsAt } from './sim.js';
import { without } from './travel.js';

const I = { play: '<svg class="i"><path d="M6 3.500v13l11-6.500z" fill="currentColor"/></svg>', pause: '<svg class="i"><path d="M5 4h3.500v12H5zM11.500 4H15v12h-3.500z" fill="currentColor"/></svg>', prev: '<svg class="i"><path d="M15.500 4.500v11L7.500 10zM5 4.500v11"/></svg>', next: '<svg class="i"><path d="M4.500 4.500v11l8-5.500zM15 4.500v11"/></svg>', turn: '<svg class="i"><path d="M4 7h11l-3-3M16 13H5l3 3"/></svg>' };
export function createTour(A) {
  const { map, st, $, esc, ICON, chg, tagOf, dark } = A, rail = map.rail, box = $('#tour'), rad = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const T = { on: false }, look = { yaw: 0, pitch: 0, zoom: 1 }, rig = { pos: new THREE.Vector3(), look: new THREE.Vector3(), near: .0004, fov: 62 };
  let segs = [], marks = [], total = 1, si = 0, e = 0, playing = true, view = 'high', rate = 12, built = true, snap = true, busy = false, shown = '', title = '';
  const G = () => segs[si], at = i => segs[i].sv.dirs[segs[i].dir].t, a0 = i => at(i)[segs[i].i0].dep - 1, a1 = i => at(i)[segs[i].i1].arr;
  const pos = () => G().t0 + e - a0(si);

  function lay(list) { segs = list; total = 0; marks = [];
    segs.forEach((g, i) => { g.t0 = total; const t = at(i), s = g.sv.dirs[g.dir].stops; for (let k = g.i0; k <= g.i1; k++) if (!marks.length || marks[marks.length - 1].nd !== s[k].nd) marks.push({ nd: s[k].nd, u: total + (k === g.i0 ? 0 : t[k].arr - a0(i)) }); total += a1(i) - a0(i); });
  }
  // ride a real train of the timetable: the one nearest to now, or after a change the next one out
  let k = 0; function board(next) { const g = G(), d = g.sv.deps[g.dir], n = d.length; if (!n) return; k = 0; let b = 1e9; for (let i = 0; i < n; i++) { let q = d[i] + e - st.t; if (q > 43200) q -= 86400; if (next && q < 0) q += 86400; q = Math.abs(q); if (q < b) { b = q; k = i; } } st.t = (d[k] + e) % 86400; }
  T.start = (list, o) => { // list of {sv, dir, i0, i1}
    A.begin(); title = o.title; built = o.built; lay(list);
    si = 0; e = a0(0); board(); playing = true; if (!built) view = 'high'; T.on = true; look.yaw = look.pitch = 0; look.zoom = 1; snap = true; document.body.classList.add('trav', 'fly'); box.hidden = false; map.onLook = turn; map.locked = false; draw(); map.ease(); A.insets(); box.querySelector('[data-t=play]').focus({ preventScroll: true });
  };
  T.finish = () => { if (!T.on) return; T.on = false; clear(); const g = G(), p = rail.pose(place(g.sv, g.dir, -1, e), 0); box.hidden = true; box.innerHTML = ''; document.body.classList.remove('trav', 'fly'); map.onLook = null; map.minDist = map.maxPitch = 0; map.ease(); Object.assign(map.view, { x: p.x, y: p.y, dist: 2, pitch: 66 }); map.fly({ x: p.x, y: p.y, dist: built ? 2 : 5, pitch: 66 }); A.end(); };
  // ---- a change of line: stop, show both platforms, carry on by itself unless paused
  let hold = 0, held = false; const HOLD = 7;
  function clear() { if (!held) return; held = false; chg.hide(); box.hidden = false; }
  function change() {
    const f = segs[si], t = segs[si + 1], x = f.sv.dirs[f.dir].stops[f.i1].nd, y = t.sv.dirs[t.dir].stops[t.i0].nd, w = x === y ? null : (x.walk.find(q => q.to === y) || { min: Math.hypot(x.x - y.x, x.y - y.y) * 15 }); held = true; hold = HOLD; box.hidden = true;
    chg.show({ from: f, to: t, walk: w, path: segs, n: si + 1, go: '<i class="fill"></i><span>Carry on</span>', end: 'Stop flying', act: { go: () => cut(() => { clear(); si++; e = a0(si); board(true); draw(); A.insets(); }), end: T.finish } }); A.insets();
  }
  function cut(fn) { if (busy) return; busy = true; const f = $('#fade'); f.classList.add('on'); setTimeout(() => { fn(); snap = true; map.cut(); const t0 = performance.now(), wait = () => { if (performance.now() - t0 > 260 && ((map.pending || 0) < 30 || performance.now() - t0 > 1200)) { f.classList.remove('on'); busy = false; } else setTimeout(wait, 60); }; wait(); }, 220); }
  const seek = u => { u = clamp(u, 0, total); si = segs.length - 1; while (si && segs[si].t0 > u) si--; e = a0(si) + u - G().t0; board(); };
  const hop = d => { const p = pos(); let k = d > 0 ? marks.findIndex(m => m.u > p + 2) : marks.length - 1 - [...marks].reverse().findIndex(m => m.u < p - 12); if (k < 0 || k >= marks.length) k = d > 0 ? marks.length - 1 : 0; cut(() => seek(marks[k].u)); };
  function turn(dx, dy, wheel) { if (view === 'cab') { look.yaw -= dx * .16; look.pitch = clamp(look.pitch + dy * .12, -50, 50); return; } look.yaw += dx * .3; look.pitch = clamp(look.pitch - dy * .2, view === 'high' ? -60 : -55, view === 'high' ? 22 : 7); if (wheel) look.zoom = clamp(look.zoom * Math.exp(wheel * .0014), .35, 3); }

  T.step = dt => {
    const g = G(), D = g.sv.dirs[g.dir]; let me = place(g.sv, g.dir, k, e);
    if (held && !busy) { hold -= dt; st.t = (st.t + dt) % 86400; const f = $('#chg .fill'); if (f) f.style.transform = `scaleX(${clamp(1 - hold / HOLD, 0, 1)})`; if (hold <= 0) $('#chg [data-c=go]').click(); }
    if (playing && !busy && !held) { const wait = me.stopped ? Math.max(rate, (D.t[me.at].dep - D.t[me.at].arr) / 1.1) : rate, s = dt * wait; e += s; st.t = (st.t + s) % 86400; if (e >= a1(si)) { if (si < segs.length - 1) { e = a1(si); if (!held) change(); } else { e = a1(si); playing = false; sync(); } } }
    e = Math.min(e, a1(si)); me = place(G().sv, G().dir, k, e); const o = { busy: true, mine: me, list: without(trainsAt(A.running(), st.t), me, rail).concat(me), selected: { s: me.sv.id, dir: me.dir, k } }; map.minDist = .04; map.maxPitch = 86; if (held) { o.selected = null; chg.frame(); return o; }
    if (view === 'cab') { const p = rail.pose(me, rail.half(me.sv) + (me.sv.metro ? 1.2 : .7)), a = Math.atan2(p.fx, p.fy) + look.yaw * rad, q = (look.pitch - 3) * rad; rig.pos.set(p.x, p.y, p.z + .00275); rig.look.set(p.x + Math.sin(a) * Math.cos(q) * .05, p.y + Math.cos(a) * Math.cos(q) * .05, rig.pos.z + Math.sin(q) * .05); o.rig = rig; }
    else {
      const hi = view === 'high', tall = innerWidth < innerHeight ? 1.35 : 1; o.follow = me; o.chase = true; o.chaseAz = (hi ? 14 : 22) + look.yaw; map.goal.pitch = clamp((hi ? 63 : 79) + look.pitch, 3, 86); map.goal.dist = Math.max(built ? .05 : 3.4, (hi ? 1.05 : .24) * look.zoom * tall);
      if (snap) { snap = false; const p = rail.pose(me, rail.half(me.sv) * .55); Object.assign(map.view, { x: p.x, y: p.y, dist: map.goal.dist, pitch: map.goal.pitch, az: Math.atan2(p.fx, p.fy) / rad + o.chaseAz }); map.goal.az = map.view.az; }
    }
    live(me); return o;
  };

  const seg = (k, v, on, label) => `<div class="seg" role="group" aria-label="${label}">${v.map(([a, t]) => `<button data-${k}="${a}" aria-pressed="${a === on}">${t}</button>`).join('')}</div>`;
  function draw() {
    const c = segs[0].sv.color, way = segs.map(g => { const t = g.t0 / total * 100, i = segs.indexOf(g), u = i < segs.length - 1 ? segs[i + 1].t0 / total * 100 : 100; return `${g.sv.color} ${t}% ${u}%`; }).join(','); shown = '';
    box.innerHTML = `<div class="fh"><span id="tline"></span><p class="msg"><b id="tnow"></b> <span id="tnext"></span></p><p class="ft">${esc(title)}</p><button data-t="end" class="sq" aria-label="Stop flying" title="Stop flying">${ICON.x}</button></div>
    <div class="scrub" style="--c:${c}"><div class="ticks" style="--way:linear-gradient(90deg,${way})" aria-hidden="true">${marks.map(m => `<i style="left:${m.u / total * 100}%;--c:${[...segs].reverse().find(g => g.t0 <= m.u + .5).sv.color}"></i>`).join('')}</div><input type="range" id="tpos" min="0" max="1000" value="0" aria-label="Position along the way"></div>
    <div class="fr"><div class="pl"><button data-t="prev" class="sq" aria-label="Previous station" title="Previous station">${I.prev}</button><button data-t="play" class="sq big" aria-label="Pause">${I.pause}</button><button data-t="next" class="sq" aria-label="Next station" title="Next station">${I.next}</button><button data-t="turn" class="sq" aria-label="Go the other way" title="Go the other way">${I.turn}</button></div>${built ? seg('v', [['high', 'High'], ['low', 'Low'], ['cab', 'Driver']], view, 'Camera') : ''}${seg('r', [['4', 'Slow'], ['12', 'Normal'], ['30', 'Fast']], String(rate), 'Speed')}</div>`; sync();
  }
  function sync() { const b = box.querySelector('[data-t=play]'); if (!b) return; b.innerHTML = playing ? I.pause : I.play; b.setAttribute('aria-label', playing ? 'Pause' : 'Play'); for (const [k, v] of [['v', view], ['r', String(rate)]]) box.querySelectorAll(`[data-${k}]`).forEach(q => q.setAttribute('aria-pressed', q.dataset[k] === v)); }
  function live(me) { const s = me.sv.dirs[me.dir].stops, a = s[me.at].nd.name, n = me.stopped ? null : s[me.next].nd.name, k = a + n + si; if (k !== shown) { shown = k; $('#tline').innerHTML = `<span class="tag${dark(me.sv.color)}" style="--c:${me.sv.color}">${tagOf(me.sv.line)}</span>`; $('#tnow').textContent = a; $('#tnext').textContent = n ? 'to ' + n : ''; $('#tpos').setAttribute('aria-valuetext', n ? `Between ${a} and ${n}` : a); } const q = $('#tpos'), v = pos() / total * 1000; if (!q.matches(':active')) q.value = v; q.style.setProperty('--p', v / 10 + '%'); }
  let drag = null; box.oninput = ev => { if (ev.target.id !== 'tpos') return; const u = ev.target.value / 1000 * total; ev.target.style.setProperty('--p', ev.target.value / 10 + '%'); clearTimeout(drag); drag = setTimeout(() => { busy ? drag = setTimeout(() => cut(() => seek(u)), 500) : cut(() => seek(u)); }, 160); };
  box.onclick = ev => {
    const t = ev.target.closest('[data-t]'), v = ev.target.closest('[data-v]'), r = ev.target.closest('[data-r]');
    if (v && v.dataset.v !== view) { map.ease(); if (view === 'cab') snap = true; view = v.dataset.v; look.yaw = look.pitch = 0; look.zoom = 1; } if (r) rate = +r.dataset.r;
    if (t) { const k = t.dataset.t; if (k === 'end') return T.finish(); if (k === 'play') { if (!playing && si === segs.length - 1 && e >= a1(si) - .5) cut(() => seek(0)); playing = !playing; } if (k === 'next') hop(1); if (k === 'prev') hop(-1); if (k === 'turn') { const u = total - pos(); cut(() => { lay(segs.map(g => { const n = g.sv.dirs[g.dir].stops.length - 1; return { sv: g.sv, dir: 1 - g.dir, i0: n - g.i1, i1: n - g.i0 }; }).reverse()); seek(u); draw(); }); } }
    sync();
  };
  T.key = ev => { if (ev.key === 'Escape') T.finish(); else if (ev.key === ' ' && !/BUTTON|INPUT/.test(ev.target.tagName)) { ev.preventDefault(); if (!held) { playing = !playing; sync(); } } };
  Object.defineProperty(T, 'state', { get: () => ({ view, rate, playing, pos: pos(), total, busy, name: G().sv.dirs[G().dir].stops[place(G().sv, G().dir, -1, e).at].nd.name }) }); return T;
}
