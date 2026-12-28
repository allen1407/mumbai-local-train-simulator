// Travel yourself: wait on the platform, board, ride stop by stop, get off, change, arrive.
import * as THREE from 'three';
import { place, departures, crowd } from './sim.js';
import { lineName } from './change.js';

const M0 = {}, M1 = {};
// every other train, minus any that would sit on top of ours
export function without(list, me, rail) { const m = rail.pose(me, 0, M0); return list.filter(t => { if (t.sv === me.sv && t.dir === me.dir && t.k === me.k) return false; if (t.sv.metro !== me.sv.metro) return true; rail.pose(t, 0, M1); return !(Math.hypot(M1.x - m.x, M1.y - m.y) < .34 && M1.fx * m.fx + M1.fy * m.fy > .8 && Math.abs((M1.x - m.x) * m.fy - (M1.y - m.y) * m.fx) < .004); }); }

export function createTravel(A) {
  const { map, st, $, esc, nm, tagOf, dark, clock, ICON, chg } = A, rail = map.rail, card = $('#trip'), rad = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const T = { on: false }, look = { yaw: 0, pitch: 0, dist: .13 }, rig = { pos: new THREE.Vector3(), look: new THREE.Vector3(), near: .0004, fov: 58 };
  let legs = [], li = 0, phase = '', ride = null, view = 'out', want = false, full = false, runT = 0, spent = 0, stops = 0, km = 0, rows = [], dest = null, start = null, gone = null, yawAuto = 0, busyFade = false, sig = '', here = null;
  let hold = null; // how late your train runs; everything sharing its rails waits behind it
  const pick = s => card.querySelector(s), leg = () => legs[li], D = () => ride.sv.dirs[ride.dir], jump = s => { st.t = (st.t + s) % 86400; spent += s; };

  // ---- fade through black while the clock or the place jumps
  let fadeNo = 0; function fade(fn) { if (busyFade) return; busyFade = true; const f = $('#fade'), id = ++fadeNo; f.classList.add('on'); setTimeout(() => { if (id !== fadeNo) return; fn(); map.cut(); const t0 = performance.now(); const wait = () => { if (id !== fadeNo) return; if (performance.now() - t0 > 320 && ((map.pending || 0) < 26 || performance.now() - t0 > 1500)) { f.classList.remove('on'); busyFade = false; } else setTimeout(wait, 60); }; wait(); }, 240); }

  // ---- sound: rolling noise that follows the speed, and the double knock of rail joints
  let roll = null, knock = 0;
  function rolling(v, dt) {
    if (!st.sound || !T.on) { if (roll) roll.g.gain.value = 0; return; } if (!roll) { let ac; try { ac = A.audio(); } catch { return; } const b = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = b.getChannelData(0); let s = 7, l = 0; for (let i = 0; i < d.length; i++) { s = s * 16807 % 2147483647; l = l * .96 + (s / 1073741824 - 1) * .2; d[i] = l; } const n = ac.createBufferSource(); n.buffer = b; n.loop = true; const f = ac.createBiquadFilter(); f.type = 'lowpass'; const g = ac.createGain(); g.gain.value = 0; n.connect(f).connect(g).connect(ac.destination); n.start(); roll = { ac, f, g }; }
    const k = clamp(v / 75, 0, 1); roll.g.gain.setTargetAtTime(k * .34, roll.ac.currentTime, .2); roll.f.frequency.setTargetAtTime(160 + k * 620, roll.ac.currentTime, .2);
    knock += v / 3.6 * dt; if (knock > 21.4) { knock = 0; for (const o of [0, .11]) { const t = roll.ac.currentTime + o, q = roll.ac.createOscillator(), g = roll.ac.createGain(); q.frequency.setValueAtTime(120, t); q.frequency.exponentialRampToValueAtTime(48, t + .08); g.gain.setValueAtTime(.16 * k, t); g.gain.exponentialRampToValueAtTime(.001, t + .1); q.connect(g).connect(roll.ac.destination); q.start(t); q.stop(t + .12); } }
  }

  // ---- the journey
  const stopFade = () => { fadeNo++; busyFade = false; $('#fade').classList.remove('on'); }; // drop a fade still in progress
  function begin(L, key) {
    stopFade(); phase = '';
    legs = L.slice(); li = 0; spent = 0; stops = 0; km = 0; dest = legs[legs.length - 1].to; start = legs[0].from; gone = null; ride = null; view = 'out'; want = false; T.on = true; document.body.classList.add('trav'); card.hidden = false; A.begin(); map.onLook = turn; if (st.sound) try { A.audio(); } catch { /* no sound */ }
    fade(() => key ? waitFor(key.s, key.dir, key.k, leg().i0) : arriveAt());
  }
  T.start = begin;
  function finish() { stopFade(); T.on = false; hold = null; chg.hide(); ride = gone = null; card.hidden = true; card.innerHTML = ''; sig = ''; document.body.classList.remove('trav'); map.onLook = null; map.minDist = map.maxPitch = 0; if (roll) roll.g.gain.value = 0; if ('speechSynthesis' in window) speechSynthesis.cancel(); A.end(); }
  T.finish = finish;
  function arriveAt() { // standing at the start of the current leg
    const g = leg(); here = g.from; look.yaw = look.pitch = 0; hold = null;
    if (g.walk) { phase = 'walk'; draw(); return; }
    rows = trainsFor(g, 14).slice(0, 4);
    if (rows.length) { const r = rows[0]; standBy(r); phase = 'choose'; } else { phase = 'none'; } draw();
  }
  const trainsFor = (g, wait) => departures(A.running(), g.from, st.t + wait, 400, 86400).filter(o => { const s = o.sv.dirs[o.dir].stops, i = s.findIndex(x => x.nd === g.from), j = s.findIndex(x => x.nd === g.to); return j > i && i >= 0; });
  const CROSS = 120; let cross = 0; // changing platforms takes two minutes on the clock
  function changeHere() { // the change-of-line screen, or false when there is no train to change to
    const from = legs[li - 1], w = leg().walk ? leg() : null, to = w ? legs[li + 1] : leg(); if (!from || from.walk || !to) return false;
    const path = legs.filter(g => !g.walk), wait = w ? w.min * 60 : CROSS, rows = trainsFor(to, wait + 14).slice(0, 3).map(r => { const s = r.sv.dirs[r.dir].stops; return { name: s[s.length - 1].nd.name, type: r.sv.type, min: Math.max(1, Math.round((r.wait + wait + 14) / 60)) }; });
    card.hidden = true; const go = () => { if (busyFade) return; const near = chg.gap < .012, far = w || chg.gap > .3 || matchMedia('(prefers-reduced-motion: reduce)').matches; if (w) { chg.hide(); card.hidden = false; return walk(); } fade(() => { chg.hide(); card.hidden = false; gone = null; if (near) return arriveAt(); jump(CROSS); if (far) return arriveAt(); cross = 0; phase = 'cross'; draw(); }); };
    chg.show({ from, to, walk: w, path, n: path.indexOf(to), rows, end: 'End journey here', act: { go, end: () => { const n = here; finish(); map.fly({ x: n.x, y: n.y, dist: 3.2, pitch: 62 }); } } }); A.insets(); return true;
  }
  const standBy = r => { const i = r.sv.dirs[r.dir].stops.findIndex(s => s.nd === here); T.stand = place(r.sv, r.dir, r.k, r.sv.dirs[r.dir].t[i].arr); }; // decides which platform you stand on
  function waitFor(s, dir, k, i) { // jump to just before that train comes in
    const sv = A.running().find(v => v.id === s) || leg().sv, d = sv.dirs[dir], to = d.stops.findIndex(x => x.nd === leg().to), lead = i === 0 ? 0 : 15; here = d.stops[i].nd; legs[li] = A.leg(sv, dir, i, to);
    const e = d.t[i].arr - lead, t = sv.deps[dir][k] + e; let w = (t - st.t) % 86400; if (w < -43200) w += 86400; if (w > 0) jump(w); ride = { sv, dir, k, e }; hold = null; T.stand = place(sv, dir, k, d.t[i].arr); phase = i === 0 ? 'board' : 'coming'; ride.i = i; look.yaw = look.pitch = 0; yawAuto = 0; draw();
  }
  function board() { map.ease(); phase = 'stop'; look.yaw = look.pitch = 0; view = 'door'; yawAuto = 0; gone = null; draw(); }
  function next() { const d = D(); if (ride.i >= d.stops.length - 1) return; ride.e = d.t[ride.i].dep + .01; ride.i++; phase = 'run'; runT = 0; want = d.stops[ride.i].nd === leg().to; A.announce(d.stops[ride.i].nd, want && nextRide() ? lineName(nextRide().sv) : ''); draw(); }
  const nextRide = () => legs.slice(li + 1).find(g => !g.walk);
  function skip() { const a = D().t[ride.i].arr - 13; if (a > ride.e + 2) { runT = -1e9; fade(() => { if (!ride || ride.e >= a) return; const s = a - ride.e; ride.e = a; jump(s); }); } }
  function off() { // step down here
    const d = D(), n = d.stops[ride.i].nd; map.ease(); gone = ride; gone.left = 0; T.stand = place(ride.sv, ride.dir, ride.k, d.t[ride.i].arr); ride = null; here = n; look.yaw = look.pitch = 0; yawAuto = 1;
    if (n === leg().to) { li++; phase = li >= legs.length ? 'done' : leg().walk ? 'walk' : 'change'; } else phase = 'wrong'; draw(); if (phase === 'change' || phase === 'walk') changeHere();
  }
  function walk() { const g = leg(); fade(() => { jump(g.min * 60); km += g.km; gone = null; here = g.to; li++; if (li >= legs.length) { phase = 'done'; const n = g.to.on[0], s = n.l.stops[n.i]; T.stand = null; T.at = { l: n.l, s }; draw(); } else arriveAt(); }); }
  function replan(to) { chg.hide(); const r = A.plan(here, to); if (!r) { pick('.msg').textContent = `No train from ${nm(here)} to ${nm(to)}. Pick another station.`; return; } dest = to; legs = r.legs; li = 0; fade(() => { gone = null; arriveAt(); }); }

  // ---- looking around
  function turn(dx, dy, wheel) { if (view === 'out' && ride && (phase === 'stop' || phase === 'run')) { look.yaw += dx * .3; look.pitch = clamp(look.pitch - dy * .2, -55, 9); if (wheel) look.dist = clamp(look.dist * Math.exp(wheel * .0015), .05, .6); } else { look.yaw -= dx * .16; look.pitch = clamp(look.pitch + dy * .12, -50, 50); } }
  function aim(x, y, z, fx, fy, yaw, pitch) { const a = Math.atan2(fx, fy) + yaw * rad, p = pitch * rad; rig.pos.set(x, y, z); rig.look.set(x + Math.sin(a) * Math.cos(p) * .05, y + Math.cos(a) * Math.cos(p) * .05, z + Math.sin(p) * .05); }

  T.step = dt => {
    st.t = (st.t + dt) % 86400; spent += dt; let me = null; const o = { mine: null, busy: true };
    if (ride) {
      const d = D(), q = d.t[ride.i];
      if (phase === 'coming') { ride.e += dt; if (ride.e >= q.arr) { ride.e = q.arr + .01; phase = 'board'; draw(); } }
      else if (phase === 'run') { ride.e += dt; runT += dt; if (runT > 9 && !full && !busyFade && q.arr - ride.e > 24) skip(); if (ride.e >= q.arr) { ride.e = q.arr + .01; stops++; km += Math.abs(d.stops[ride.i].d - d.stops[ride.i - 1].d); if (want || ride.i === d.stops.length - 1) { phase = 'stop'; if (d.stops[ride.i].nd === leg().to || want) { phase = 'arrived'; ride.hold = 2.2; } } else phase = 'stop'; draw(); } }
      else if (phase === 'arrived') { ride.hold -= dt; if (ride.hold < 0) { phase = 'stop'; off(); } }
      if (ride && phase === 'stop') ride.e = Math.min(ride.e + dt, Math.max(ride.e, D().t[ride.i].dep));
      if (ride) me = place(ride.sv, ride.dir, ride.k, ride.e);
    } else if (gone) { gone.left += dt; if (gone.left > 5) gone.e += dt; const d = gone.sv.dirs[gone.dir]; if (gone.e < d.dur && gone.left < 70) me = place(gone.sv, gone.dir, gone.k, gone.left > 5 ? Math.max(gone.e, d.t[gone.i].dep - 1) : gone.e); if (gone.left > 5 && gone.e < d.t[gone.i].dep) gone.e = d.t[gone.i].dep; }
    const mine = ride || gone; if (mine && me) { let l = (st.t - mine.sv.deps[mine.dir][mine.k] - mine.e) % 86400; if (l > 43200) l -= 86400; if (l < -43200) l += 86400; if (!hold) hold = { on: mine.sv.shares[mine.dir], late: l }; else { hold.on = mine.sv.shares[mine.dir]; hold.late = Math.max(l, hold.late - dt * 1.5); } }
    const list = A.S.trainsAt(A.running(), st.t, hold), out = me ? without(list, me, rail) : list;
    if (me) { out.push(me); o.mine = me; const s = me.sv.dirs[me.dir].stops; rail.ledText(s[s.length - 1].nd.name.toUpperCase() + (me.sv.type === 'Fast' ? ' F' : me.sv.type === 'Slow' ? ' S' : '')); }
    rolling(ride && me && !me.stopped ? me.speed : 0, dt); o.list = out;
    // ---- camera
    map.minDist = .04; map.maxPitch = 86; if (chg.on) { chg.frame(); return o; }
    if (phase === 'cross') { // over the tracks from one platform to the other
      cross = Math.min(1, cross + dt / 5); const k = cross * cross * (3 - 2 * cross), { a, b } = chg, up = Math.sin(Math.PI * k) * .013, y = b.y + (a.y - b.y) * (1 - k), x = b.x + (a.x - b.x) * (1 - k), z = a.z + (b.z - a.z) * k + .00164 + up, h = Math.min(1, cross * 1.6), e = h * h * (3 - 2 * h), tx = b.x - b.fx * .05 * k - x, ty = b.y - b.fy * .05 * k - y, n = Math.hypot(tx, ty) || 1;
      const sx = -a.fx * (1 - e) + tx / n * e, sy = -a.fy * (1 - e) + ty / n * e; aim(x, y, z, sx, sy, look.yaw, look.pitch - up * 1500); rig.fov = 64; o.rig = rig; if (cross >= 1) arriveAt(); return o;
    }
    if (ride && (phase === 'stop' || phase === 'run' || phase === 'arrived')) {
      const H = rail.half(me.sv), pt = rail.pitchOf(me.sv), metro = me.sv.metro;
      if (view === 'out') { o.follow = me; o.chase = true; o.chaseAz = 24 + look.yaw; map.goal.pitch = clamp(77 + look.pitch, 20, 86); map.goal.dist = look.dist * (innerWidth < innerHeight ? 1.3 : 1); if (T.snap) { T.snap = false; const p = rail.pose(me, H * .55); Object.assign(map.view, { x: p.x, y: p.y, dist: map.goal.dist, pitch: map.goal.pitch, az: Math.atan2(p.fx, p.fy) / rad + o.chaseAz }); map.goal.az = map.view.az; } }
      else if (view === 'cab') { const p = rail.pose(me, H + (metro ? 1.2 : .7)); aim(p.x, p.y, p.z + (metro ? .0026 : .00275), p.fx, p.fy, look.yaw, look.pitch - 3); rig.fov = 62; o.rig = rig; }
      else { const side = rail.spot(me, 0, 0).side; if (!ride.side || me.stopped) ride.side = side; const q = 1, i = 2, y = metro ? 0 : 2.6, p = rail.pose(me, H - (q + .5) * pt + y), rx = p.fy * ride.side, ry = -p.fx * ride.side, lat = (metro ? 1.72 : 1.42) * .001; yawAuto += ((me.stopped ? 1 : 0) - yawAuto) * Math.min(1, dt * 1.6); aim(p.x + rx * lat, p.y + ry * lat, p.z + (metro ? .00235 : .00272), p.fx, p.fy, ride.side * (metro ? 34 : 32 + yawAuto * 14) + look.yaw, look.pitch - 3); rig.fov = 64; o.rig = rig; if (!metro) o.clearDoor = { q, i, s: ride.side }; }
    } else if (T.stand) {
      const t = T.stand, H = rail.half(t.sv), s = rail.spot(t, H * .42, 1.75), hereTrain = me && me.stopped ? 1 : 0; yawAuto += ((hereTrain ? 1 : 0) - yawAuto) * Math.min(1, dt * .8);
      aim(s.x, s.y, s.z + .00164, -s.fx, -s.fy, s.side * (7 + yawAuto * 20) + look.yaw, look.pitch + 1); rig.fov = 60; o.rig = rig; // facing the way the train comes from; the track is on the far side of `side`
    } else if (T.at) { const { l, s } = T.at, q = rail.at(l, s.d); map.goal.x = q.x; map.goal.y = q.y; map.goal.dist = .5; map.goal.pitch = 70; map.goal.az += dt * 4; }
    if (me) live(me); return o;
  };

  // ---- the card
  const name = n => `<div class="board"><div class="mr">${esc(n.mr)}</div><div class="en">${esc(n.name)}</div></div>`, mins = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${m / 60 | 0} h ${m % 60} min`; };
  const btn = (k, t, c = '', x = '') => `<button class="btn ${c}" data-a="${k}" ${x}>${t}</button>`;
  function strip() { // the stops of this leg, with your position
    const g = leg(), s = g.sv.dirs[g.dir].stops, n = g.i1 - g.i0; return `<div class="strip" style="--c:${g.sv.color}" aria-hidden="true"><i id="pos"></i>${Array.from({ length: n + 1 }, (_, i) => `<span style="left:${i / n * 100}%" class="${i === 0 || i === n ? 'e' : ''}"></span>`).join('')}<b>${esc(s[g.i0].nd.name)}</b><b>${esc(s[g.i1].nd.name)}</b></div>`;
  }
  const chip = sv => `<span class="tag${dark(sv.color)}" style="--c:${sv.color}">${tagOf(sv.line)}</span>`;
  function draw() {
    const g = legs[li], on = ride && (phase === 'stop' || phase === 'run' || phase === 'arrived'); let h = '', a = '', where = here, extra = ''; if (on) where = D().stops[ride.i].nd;
    const towards = sv => sv.type === 'Fast' ? 'fast' : sv.type === 'Slow' ? 'slow' : sv.type.toLowerCase();
    if (phase === 'choose') { h = `<p class="msg">You are going to <b>${esc(g.to.name)}</b>. Pick your train.</p>`; extra = `<div class="led">${rows.map((r, i) => `<button data-row="${i}"><span>${esc(r.to.name)}</span><span class="${r.sv.type === 'Fast' ? 'f' : 's'}">${esc(r.sv.type)}</span><span>${r.wait + 14 < 60 ? '1 min' : Math.round((r.wait + 14) / 60) + ' min'}</span></button>`).join('')}</div>`; }
    if (phase === 'none') { h = `<p class="msg">No more trains to ${esc(g.to.name)} for now.</p>`; a = btn('end', 'End journey'); }
    if (phase === 'coming' || phase === 'board') { const e = D().stops[D().stops.length - 1].nd; h = `<p class="msg">${chip(ride.sv)} <b>${esc(e.name)} ${towards(ride.sv)}</b> <span id="eta">${phase === 'board' ? 'is at the platform' : 'is coming in'}</span></p>`; a = btn('board', 'Board the train', 'pri', phase === 'board' ? '' : 'disabled') + btn('later', 'Let it go'); }
    if (on) {
      const nd = where, last = ride.i === D().stops.length - 1, isTo = nd === leg().to, nx = !last && D().stops[ride.i + 1].nd, left = leg().i1 - ride.i;
      if (phase === 'run') { h = `<p class="msg">Next station${isTo ? nextRide() ? `, <b>change here</b> for ${chip(nextRide().sv)} <b>${esc(lineName(nextRide().sv))}</b>` : ', <b>get off here</b>' : ''} <span id="eta"></span></p>`; a = btn('skip', 'Skip ahead', 'pri') + (isTo || last ? '' : btn('want', want ? 'Stay on the train' : 'Get off there', want ? 'on' : '', `aria-pressed="${want}"`)); }
      else if (phase === 'arrived') h = `<p class="msg">Mind the gap. ${nextRide() ? `Change here for ${chip(nextRide().sv)} <b>${esc(lineName(nextRide().sv))}</b>.` : 'You are getting off here.'}</p>`;
      else { h = `<p class="msg">${last ? 'This train ends here.' : isTo ? '<b>This is your stop.</b>' : left > 0 ? `${left} stop${left > 1 ? 's' : ''} to ${esc(leg().to.name)}` : `You have passed ${esc(leg().to.name)}`} <span id="eta"></span></p>`; const o = btn('off', 'Get off', isTo || last ? 'pri' : ''), n = last ? '' : btn('next', `Next station: ${esc(nx.name)}`, isTo ? '' : 'pri'); a = isTo ? o + n : n + o; }
      extra = strip() + `<div class="vw"><div class="seg" role="group" aria-label="View">${[['door', ride.sv.metro ? 'Window' : 'Door'], ['out', 'Outside'], ['cab', 'Driver']].map(([k, t]) => `<button data-v="${k}" aria-pressed="${view === k}">${t}</button>`).join('')}</div><button class="switch" data-a="full" aria-pressed="${full}">Ride the full stretch<i></i></button></div>`;
    }
    if (phase === 'change') { const n = legs[li]; h = `<p class="msg">Change here for ${chip(n.sv)} <b>${esc(n.to.name)}</b>.</p>`; a = btn('go', 'Go to that platform', 'pri') + btn('end', 'End journey here'); }
    if (phase === 'cross') { const n = leg(); h = `<p class="msg">Crossing to the ${chip(n.sv)} <b>${esc(lineName(n.sv))}</b> platform.</p>`; }
    if (phase === 'walk') { const n = legs[li]; h = `<p class="msg">Walk to <b>${esc(nm(n.to))}</b>, about ${Math.round(n.km * 130) * 10} m.</p>`; a = btn('walk', `Walk ${Math.round(n.min)} min`, 'pri') + btn('end', 'End journey here'); }
    if (phase === 'wrong') { h = `<p class="msg">You got off at ${esc(here.name)}. Your stop was ${esc(dest.name)}.</p>`; a = btn('on', `Carry on to ${esc(dest.name)}`, 'pri') + btn('other', 'Go somewhere else') + btn('end', 'End journey here'); extra = ''; }
    if (phase === 'done') { h = `<p class="msg"><b>You have arrived.</b> ${mins(spent)} from ${esc(start.name)}, ${stops} stop${stops === 1 ? '' : 's'}, ${km.toFixed(km < 10 ? 1 : 0)} km.</p>`; a = btn('other', 'Travel on from here', 'pri') + btn('back', 'Make the return trip') + btn('end', 'Back to the map'); }
    const sideBtns = `<div class="tb"><button data-a="snd" aria-pressed="${st.sound}" aria-label="Sound and announcements" title="Sound and announcements"><svg class="i"><path d="M4 8v4h3l4 3V5L7 8z${st.sound ? 'M14 7.500a3.500 3.500 0 010 5M16 5.500a6.500 6.500 0 010 9' : 'M14 8l4 4M18 8l-4 4'}"/></svg></button><button data-a="end" aria-label="End journey" title="End journey">${ICON.x}</button></div>`;
    const html = `<div class="th">${name(where)}<div class="tm">${h}</div>${sideBtns}</div>${extra}<div class="ta">${a}</div>`; if (html === sig) return; const f = card.contains(document.activeElement) ? document.activeElement.dataset : null; card.innerHTML = html; sig = html; A.insets(); card.setAttribute('aria-label', 'Your journey');
    if (f) { const q = (f.a && pick(`[data-a="${f.a}"]:not(:disabled)`)) || (f.v && pick(`[data-v="${f.v}"]`)) || pick('.btn.pri:not(:disabled)') || pick('button'); if (q) q.focus({ preventScroll: true }); }
  }
  function live(me) {
    const e = pick('#eta'); if (!ride) return; const d = D(); if (phase === 'coming' && e) { const s = Math.ceil(d.t[ride.i].arr - ride.e), t = `arrives in ${s} s`; if (e.textContent !== t) e.textContent = t; }
    if (phase === 'run' && e) { const s = d.t[ride.i].arr - ride.e, t = `in ${s < 60 ? Math.ceil(s / 5) * 5 + ' s' : Math.round(s / 60) + ' min'}, ${Math.round(me.speed / 5) * 5} km/h`; if (e.textContent !== t) e.textContent = t; }
    if (phase === 'stop' && e) { const c = crowd(me, st.t / 3600 % 24), t = c > .8 ? 'Packed' : c > .5 ? 'Standing room only' : 'Seats free'; if (e.textContent !== '· ' + t) e.textContent = '· ' + t; }
    const p = pick('#pos'); if (p) { const g = leg(), s = d.stops, i = me.at, a = s[i].d, b = s[Math.min(i + 1, s.length - 1)].d, f = me.stopped || a === b ? 0 : (me.d - a) / (b - a); p.style.left = clamp((i + f - g.i0) / (g.i1 - g.i0), 0, 1) * 100 + '%'; }
  }
  card.onclick = e => {
    const r = e.target.closest('[data-row]'), v = e.target.closest('[data-v]'), b = e.target.closest('[data-a]'); if (busyFade && !b) return;
    if (r) { const q = rows[+r.dataset.row]; fade(() => waitFor(q.sv.id, q.dir, q.k, q.sv.dirs[q.dir].stops.findIndex(s => s.nd === here))); return; }
    if (v) { if (view !== v.dataset.v) { map.ease(); view = v.dataset.v; look.yaw = look.pitch = 0; T.snap = view === 'out'; draw(); } return; } if (!b || b.disabled) return;
    const k = b.dataset.a; if (busyFade && k !== 'end' && k !== 'snd') return;
    ({ board, next, skip, off, walk, end: () => { const n = here; finish(); if (n) map.fly({ x: n.x, y: n.y, dist: 3.2, pitch: 62 }); },
      later: () => fade(() => { jump(Math.max(20, D().t[ride.i].dep - ride.e + 5)); ride = null; arriveAt(); }), want: () => { want = !want; draw(); }, full: () => { full = !full; draw(); }, go: () => fade(() => { gone = null; arriveAt(); }), on: () => replan(dest),
      back: () => { const t = start; start = here; spent = stops = km = 0; replan(t); }, snd: () => { st.sound = !st.sound; if (!st.sound && 'speechSynthesis' in window) speechSynthesis.cancel(); draw(); },
      other: () => { const ta = pick('.ta'); ta.innerHTML = `<div class="field"><span>To</span><input id="onward" autocomplete="off" role="combobox" aria-expanded="false" aria-label="Where are you going?" placeholder="Where are you going?"><div class="sug up" hidden></div></div>`; sig = ''; A.combo($('#onward'), n => { if (n === here) return; if (phase === 'done') { start = here; spent = stops = km = 0; } replan(n); }); $('#onward').focus(); } })[k]();
  };
  Object.defineProperty(T, 'state', { get: () => ({ phase, li, legs, ride, view, spent, here, dest, busyFade }) }); return T;
}
