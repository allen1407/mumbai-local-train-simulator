import raw from '../data/network.json'; import base from '../data/base.json'; import dem from '../data/dem.png';
import * as S from './sim.js'; import { createMap } from './map3d.js'; import { createTravel } from './travel.js'; import { createChange, theLine } from './change.js'; import { createTour } from './tour.js'; import { LIGHT } from './gfx.js';

const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ICON = { play: '<svg class="i"><path d="M6 3.500v13l11-6.500z"/></svg>', pause: '<svg class="i"><path d="M5 4h3.500v12H5zM11.500 4H15v12h-3.500z"/></svg>', back: '<svg class="i"><path d="M12 5l-5 5 5 5"/></svg>', fly: '<svg class="i"><path d="M2.500 10.500L17.500 3l-4.500 14-3.500-5.500z"/><path d="M9.500 11.500L17.500 3"/></svg>', x: '<svg class="i"><path d="M5 5l10 10M15 5L5 15"/></svg>', ride: '<svg class="i"><rect x="5" y="3" width="10" height="11" rx="2.500"/><path d="M5 9.500h10M7 17l1.500-3M13 17l-1.500-3"/></svg>' };
S.loadNetwork(raw);
const { lines, nodes, nodeList, NOW_YEAR, ALL_PLANS } = S;
const dark = c => { const n = parseInt(c.slice(1), 16); return (n >> 16) * .3 + (n >> 8 & 255) * .59 + (n & 255) * .11 > 124 ? ' dk' : ''; };
const TAGS = { W: 'WR', C: 'CR', H: 'HR', T: 'TH', U: 'UR', V: 'VP', PK: 'PK', AK: 'AK' };
const tagOf = l => l.tag || TAGS[l.group] || l.id;
const nm = n => (n.kind === 'sub' ? n.name : n.name + (n.kind === 'mono' ? ' monorail' : ' metro'));
const istNow = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, +x.value])); return p.hour * 3600 + p.minute * 60 + p.second; };

const st = { t: LIGHT.day.t * 3600, sky: 'day', mode: 'both', year: NOW_YEAR, sound: true, sel: null, focus: null, kinds: { sub: true, metro: true }, plans: true, from: null, to: null, tab: 'trip' };
let svcs = S.services(st.year, false), map, travel, tour, hoverNode = null, reach = null, trip = null;
const seen = n => st.kinds[n.kind === 'sub' ? 'sub' : 'metro'], running = () => svcs.filter(v => st.kinds[v.metro ? 'metro' : 'sub']), route = (sv, a, b) => S.plan(sv.filter(v => st.kinds[v.metro ? 'metro' : 'sub']), a, b, st.t, seen);
const clock = t => { t = ((t % 86400) + 86400) % 86400; const h = t / 3600 | 0, m = t / 60 % 60 | 0; return [`${h % 12 || 12}:${String(m).padStart(2, '0')}`, h < 12 ? 'am' : 'pm']; };

// ---------- lines list
function lineState(l) {
  const live = l.sec.filter(s => S.secLive(s, st.year)).length, all = l.sec.length, fut = l.sec.filter(s => !S.secLive(s, st.year)), f = fut.find(s => s[2] === 'build') || fut[0];
  if (l.sec[0][2] === 'susp') return ['build', 'Suspended since Sept 2025'];
  if (live === all) return ['open', fut.length ? 'Open' : l.sec.some(q => !S.secLive(q, NOW_YEAR)) ? 'Running early, as a preview' : 'Open'];
  const when = f[3] ? ', target ' + f[3] : '', what = f[2] === 'build' ? 'under construction' : 'approved';
  if (live) return ['open', 'Part open; rest ' + what + when]; return f[2] === 'build' ? ['build', 'Under construction' + when] : ['plan', (l.id === 'M14' || l.id === 'N1A' ? 'Proposed' : 'Approved') + when];
}
function drawList() {
  const row = l => { const [k, s] = lineState(l), a = l.stops[0].nd.name, b = l.id === 'C' ? 'Kasara, Khopoli' : l.id === 'H' ? 'Panvel, Goregaon' : l.id === 'T' ? 'Vashi, Panvel' : l.id === 'TR' ? 'loop via Waghbil' : l.stops[l.stops.length - 1].nd.name; return `<button class="row" data-line="${l.id}"><span class="tag${dark(l.color)}${k === 'plan' ? ' plan' : ''}" style="--c:${l.color}">${tagOf(l)}</span><span><b>${esc(l.name)}</b><small>${esc(a)} to ${esc(b)}</small>${s === 'Open' ? '' : `<small class="st-${k}">${s}</small>`}</span></button>`; };
  const sw = (k, on, t) => `<button class="switch" data-sw="${k}" aria-pressed="${on}">${t}<i></i></button>`, ls = [...lines.values()].filter(l => (l.kind !== 'sub' || l.id === l.group) && st.kinds[l.kind === 'sub' ? 'sub' : 'metro']), now = l => l.sec.some(s => S.secLive(s, NOW_YEAR)) && l.sec[0][2] !== 'susp';
  const part = (t, a, x = '') => a.length ? `<div class="group"><h2>${t}</h2></div>${x}` + a.map(row).join('') : '';
  $('#list').innerHTML = part('Local trains', ls.filter(l => l.kind === 'sub' && now(l))) + part('Metro', ls.filter(l => l.kind !== 'sub' && now(l))) + part('Coming up', ls.filter(l => !now(l)), `<div class="opts">${sw('plans', st.plans, 'Show on map')}${sw('future', st.year === ALL_PLANS, 'Preview trains')}</div>`);
}
$('#list').onclick = e => {
  const r = e.target.closest('[data-line]'), w = e.target.closest('[data-sw]');
  if (r) { const l = lines.get(r.dataset.line); st.sel && st.sel.line === l ? close() : openLine(l); }
  if (w) { const k = w.dataset.sw; if (k === 'plans') { st.plans = !st.plans; if (!st.plans && st.year !== NOW_YEAR) setYear(NOW_YEAR); } else { if (st.year === NOW_YEAR) st.plans = true; setYear(st.year === NOW_YEAR ? ALL_PLANS : NOW_YEAR); } map.set({ showPlans: st.plans }); drawList(); $(`[data-sw=${k}]`).focus(); }
};

// ---------- detail panel
const info = $('#info');
function show(html) { info.innerHTML = html; info.hidden = false; document.body.classList.add('sel'); insets(); }
function close(keep) { info.hidden = true; document.body.classList.remove('sel'); info.innerHTML = ''; st.sel = null; st.focus = null; reach = null; map.locked = false; map.set({ focus: null, reach: null }); if (!keep) drawList(); insets(); }
const X = `<button class="x" data-x aria-label="Back">${ICON.back}</button>`;
function openLine(l) {
  leaveTrain(); clearTrip(); reach = null; st.sel = { line: l }; st.focus = l.group; const grp = [...lines.values()].filter(q => q.group === l.group);
  map.set({ focus: new Set([l.group]), reach: null }); drawLine(l); map.fit(grp.flatMap(q => q.stops.map(s => s.nd)), 1.35); drawList();
}
function flightOf(l) { // all-stops services that together cover the line from its first station; lines still being built use their planned service
  const cover = v => {
    const own = v.filter(q => q.line.group === l.group), out = [], used = new Set(); let at = l.stops[0].nd;
    for (let g = 0; g < (l.id === l.group ? 3 : 1); g++) {
      let b = null; for (const q of own) for (const dir of [0, 1]) { const s = q.dirs[dir].stops, i0 = s.findIndex(x => x.nd === at), n = s.length - 1 - i0; if (i0 < 0 || n < 1 || used.has(s[s.length - 1].nd)) continue; const w = n - (q.type === 'Fast' ? 100 : 0) + (l.id !== l.group && s[s.length - 1].nd === l.stops[l.stops.length - 1].nd ? 300 : 0); if (!b || w > b.w) b = { w, sv: q, dir, i0, i1: s.length - 1 }; }
      if (!b) break; const s = b.sv.dirs[b.dir].stops; for (const x of s) used.add(x.nd); at = s[b.i1].nd; out.push(b);
    }
    return out.length ? out : own.slice(0, 1).map(q => ({ sv: q, dir: 0, i0: 0, i1: q.dirs[0].stops.length - 1 }));
  };
  const a = cover(svcs), now = l.sec.some(s => S.secLive(s, NOW_YEAR)) && l.sec[0][2] !== 'susp'; if (a.length) return { legs: a, built: now }; const b = cover(S.services(ALL_PLANS, false)); return b.length ? { legs: b, built: false } : null;
}
const flyLine = l => { const f = flightOf(l); if (f) tour.start(f.legs, { title: l.name, built: f.built }); };
function drawLine(l) {
  const grp = [...lines.values()].filter(q => q.group === l.group), km = grp.reduce((a, q) => a + q.len, 0), n = new Set(grp.flatMap(q => q.stops.map(s => s.nd))).size, [k, s] = lineState(l), run = svcs.filter(v => v.line.group === l.group), trips = run.reduce((a, v) => a + v.deps[0].length + v.deps[1].length, 0);
  show(`<div class="head"><div class="lh${dark(l.color)}" style="--c:${l.color}"><h2>${esc(l.name)}</h2><p>${s === 'Open' ? `${esc(l.stops[0].nd.name)} to ${esc(l.stops[l.stops.length - 1].nd.name)}` : esc(s)}</p>${X}</div></div><div class="body">${flightOf(l) ? `<div class="acts" style="margin-bottom:12px"><button class="btn pri" style="flex:1;min-height:48px" data-fly="${l.id}">${ICON.fly}<span>Fly along this line</span></button></div>` : ''}<dl class="kv" style="margin-top:0"><dt>Length on this map</dt><dd>${km.toFixed(1)} km</dd><dt>Stations</dt><dd>${n}</dd>${trips ? `<dt>Simulated trips a day</dt><dd>${trips.toLocaleString('en-IN')}</dd>` : ''}</dl>` + grp.map(q => `${grp.length > 1 ? `<h3 style="margin-top:14px;font-size:15px">${esc(q.stops[0].nd.name)} to ${esc(q.stops[q.stops.length - 1].nd.name)}</h3>` : ''}${q.note ? `<p class="note">${esc(q.note)}</p>` : ''}<ul class="stops" style="--c:${q.color}">` + q.stops.map((x, i) => { const other = x.nd.groups.filter(g => g !== q.group).concat(x.nd.walk.filter(w => w.to.groups[0] !== q.group && S.nodeLive(w.to, st.year)).flatMap(w => w.to.groups)); const names = [...new Set(other)].filter(g => st.kinds[lines.get(g).kind === 'sub' ? 'sub' : 'metro']).slice(0, 3).map(g => (lines.get(g).kind === 'metro' ? 'Metro ' : '') + tagOf(lines.get(g))); const live = i < q.stops.length - 1 ? S.segLive(q, i, st.year) : S.segLive(q, i - 1, st.year); return `<li class="${live ? '' : 'fut'}"><button data-node="${esc(x.nd.id)}"><span>${esc(x.nd.name)}</span>${names.length ? `<small>${names.join(', ')}</small>` : ''}</button></li>`; }).join('') + '</ul>').join('') + '</div>');
}
function openNode(n, fly = true) {
  leaveTrain(); clearTrip(); const wasReach = reach; reach = null; st.focus = null; st.sel = { node: n }; map.set({ focus: null, reach: null }); if (wasReach) startReach(n);
  drawNode(n); if (fly) map.fly({ x: n.x, y: n.y, dist: Math.min(map.goal.dist, 1.5), pitch: Math.max(68, map.goal.pitch) }); drawList();
}
function drawNode(n) {
  const live = S.nodeLive(n, st.year), tags = [...new Map(n.on.map(o => [o.l.group, o.l])).values()], w = n.walk.filter(x => S.nodeLive(x.to, st.year) && seen(x.to)).sort((a, b) => a.min - b.min).slice(0, 4);
  show(`<div class="head"><div class="board"><div class="mr">${esc(n.mr)}</div><h2 class="en">${esc(n.name)}</h2>${n.hi && n.hi !== n.mr ? `<div class="hi">${esc(n.hi)}</div>` : ''}</div>${X}</div><div class="body"><div class="tags">${tags.map(l => `<button class="tag${dark(l.color)}" style="--c:${l.color}" data-line="${l.id}">${esc(l.kind === 'sub' ? l.name.split(/,| \(/)[0] : l.name.replace(/ \(.*/, ''))}</button>`).join('')}</div>${live ? '<div class="led" id="led"></div>' : `<p class="note" style="margin-top:0">Not open yet. To try it early, turn on Preview trains in Lines and stations, under Coming up.</p>`}<div class="acts"><button class="btn pri" data-go="from" ${live ? '' : 'disabled'}>Travel from here</button><button class="btn" data-go="to" ${live ? '' : 'disabled'}>Travel to here</button><button class="btn${reach ? ' on' : ''}" data-reach ${live ? '' : 'disabled'} aria-pressed="${!!reach}">How far can I get?</button></div><div id="reach">${reach ? reachText() : ''}</div>${w.length ? `<h3 style="font-size:15px;margin-top:12px">Walk to</h3>${w.map(x => `<button class="row" data-node="${esc(x.to.id)}" style="grid-template-columns:1fr auto;min-height:40px"><b>${esc(nm(x.to))}</b><small>${Math.round(x.min)} min</small></button>`).join('')}` : ''}</div>`);
  board();
}
let boardRows = [];
function board() {
  const el = $('#led'); if (!el || !st.sel || !st.sel.node) return; boardRows = S.departures(svcs, st.sel.node, st.t, 7);
  const h = `<div class="h"><span>Destination</span><span>Type</span><span>Departs</span></div>`;
  const body = boardRows.map((d, i) => `<button data-dep="${i}" ${d.wait > d.sv.dirs[d.dir].dur ? '' : ''}><span>${esc(d.to.name)}</span><span class="${d.sv.type === 'Fast' ? 'f' : 's'}">${d.sv.type}</span><span>${d.wait < 45 ? 'now' : Math.round(d.wait / 60) + ' min'}</span></button>`).join('') || '<p>No trains in the next 90 minutes</p>';
  if (el.dataset.k !== body) { const f = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.dep : null; el.innerHTML = h + body; el.dataset.k = body; if (f != null && el.querySelector(`[data-dep="${f}"]`)) el.querySelector(`[data-dep="${f}"]`).focus(); }
}
function startReach(n) { reach = { dist: S.plan(running(), n, null, st.t, seen) }; map.set({ reach }); }
function reachText() { const v = nodeList.filter(n => S.nodeLive(n, st.year) && seen(n)), c = m => v.filter(n => reach.dist.get(n.id) <= m).length; return `<p class="note">Stations you can reach from here at ${clock(st.t).join(' ')}, waiting and walking included:</p><dl class="kv" style="margin-top:0">${[[30, '#1f9d57'], [60, '#f2b91d'], [90, '#ee7a2c']].map(([m, c1]) => `<dt><span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${c1};margin-inline-end:8px"></span>Within ${m} min</dt><dd>${c(m)} of ${v.length}</dd>`).join('')}</dl>`; }

// ---------- trains
const leg = (sv, dir, i0, i1) => { const D = sv.dirs[dir]; return { sv, dir, i0, i1, from: D.stops[i0].nd, to: D.stops[i1].nd, stops: i1 - i0, wait: 0, min: (D.t[i1].arr - D.t[i0].dep) / 60, d0: D.stops[i0].d, d1: D.stops[i1].d }; };
const key = t => ({ s: t.sv.id, dir: t.dir, k: t.k }); 
function openTrain(t) { clearTrip(); reach = null; st.focus = null; map.set({ focus: null, reach: null }); st.sel = { train: key(t) }; map.locked = true; map.fly({ dist: Math.min(map.goal.dist, .55), pitch: 73 }); drawTrain(t); drawList(); }
function leaveTrain() { if (map) map.locked = false; }
function drawTrain(t) {
  const sv = t.sv, D = sv.dirs[t.dir], a = D.stops[0].nd, b = D.stops[D.stops.length - 1].nd;
  show(`<div class="head"><div class="lh${dark(sv.color)}" style="--c:${sv.color}"><h2>${esc(b.name)} ${sv.type === 'Fast' ? 'fast' : sv.type === 'Slow' ? 'slow' : ''}</h2><p>${esc(sv.line.name)}, ${sv.cars} coaches, from ${esc(a.name)}</p>${X}</div></div><div class="fix"><div class="acts"><button class="btn pri" data-ride>${ICON.ride}<span>Board this train</span></button></div><dl class="kv"><dt id="tl"></dt><dd id="tn"></dd><dt>Speed</dt><dd id="ts"></dd><dt>Crowd (estimated)</dt><dd id="tc"></dd></dl><div class="meter"><i id="tm"></i></div><div id="ask"></div></div><div class="body" style="padding-top:0"><ul class="stops" style="--c:${sv.color}">${D.stops.map((s, i) => `<li data-i="${i}"><button data-node="${esc(s.nd.id)}"><span>${esc(s.nd.name)}</span><small></small></button></li>`).join('')}</ul></div>`);
  liveTrain(t, true);
}
function liveTrain(t, first) {
  const D = t.sv.dirs[t.dir], nx = D.stops[t.next], h = st.t / 3600 % 24; if (!$('#tn')) return;
  $('#tl').textContent = t.stopped ? 'At' : 'Next stop'; const eta = Math.max(0, D.t[t.next].arr - t.e); $('#tn').textContent = nx.nd.name + (t.stopped ? '' : eta < 60 ? ', under a minute' : `, ${Math.round(eta / 60)} min`); $('#ts').textContent = Math.round(t.speed) + ' km/h';
  const c = S.crowd(t, h); $('#tc').textContent = c > 1.05 ? 'Super-dense crush' : c > .8 ? 'Packed' : c > .55 ? 'Standing room' : c > .33 ? 'Some seats free' : 'Plenty of seats'; $('#tm').style.width = Math.min(100, c / 1.4 * 100) + '%';
  const li = info.querySelectorAll('.stops li'), k = t.next + (t.stopped ? '' : '-'); if (info.dataset.k !== k || first) { info.dataset.k = k; li.forEach((e, i) => { e.className = i < t.next ? 'past' : i === t.next ? 'next' : ''; e.querySelector('small').textContent = clock(st.t - t.e + D.t[i].arr).join(' '); }); const e = li[t.next], bd = info.querySelector('.body'); if (e && bd) bd.scrollTo({ top: Math.max(0, e.offsetTop - bd.offsetTop - bd.clientHeight * .5), behavior: first ? 'auto' : 'smooth' }); }
}
info.onclick = e => {
  const q = s => e.target.closest(s); let b;
  if (q('[data-x]')) { leaveTrain(); close(); } else if (b = q('[data-node]')) openNode(nodes.get(b.dataset.node)); else if (b = q('[data-fly]')) flyLine(lines.get(b.dataset.fly)); else if (b = q('[data-line]')) openLine(lines.get(b.dataset.line));
  else if (b = q('[data-dep]')) { const d = boardRows[+b.dataset.dep], off = d.wait > 0 ? d : null; if (off) { const t = S.trainByKey(svcs, { s: d.sv.id, dir: d.dir, k: d.k }, st.t); if (t) openTrain(t); else { st.t = (d.sv.deps[d.dir][d.k] + 1) % 86400; openTrain(S.trainByKey(svcs, { s: d.sv.id, dir: d.dir, k: d.k }, st.t)); } } }
  else if (q('[data-ride]')) { const t = S.trainByKey(svcs, st.sel.train, st.t), D = t.sv.dirs[t.dir].stops, i = t.next, up = D.slice(i + 1); $('#ask').innerHTML = up.length ? `<h3>You board at ${esc(D[i].nd.name)}. Where are you going?</h3><div class="pick">${up.map((x, j) => `<button data-stop="${i + 1 + j}">${esc(x.nd.name)}</button>`).join('')}</div>` : '<p class="note">This train ends at the next station. Pick another one.</p>'; const f = $('#ask button'); if (f) f.focus(); }
  else if (b = q('[data-stop]')) { const t = S.trainByKey(svcs, st.sel.train, st.t); if (!t) return; const j = +b.dataset.stop, i = Math.min(t.next, j - 1), D = t.sv.dirs[t.dir].stops; close(); travel.start([leg(t.sv, t.dir, i, j)], key(t)); }
  else if (b = q('[data-go]')) { const n = st.sel.node; st[b.dataset.go] = n; $('#' + b.dataset.go).value = nm(n); close(); fold(false); tab('trip'); const other = b.dataset.go === 'from' ? 'to' : 'from'; if (!st[other]) $('#' + other).focus(); }
  else if (q('[data-reach]')) { const n = st.sel.node; if (reach) { reach = null; map.set({ reach: null }); } else { startReach(n); map.fly({ x: n.x * .6, y: n.y * .6 - 4, dist: 78, pitch: 30 }); } drawNode(n); }
};

// ---------- announcements
let ac = null; const audio = () => { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; };
function chime() { if (!ac) return; [[880, 0], [698, .22], [587, .44]].forEach(([f, d]) => { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + d; o.frequency.value = f; o.type = 'sine'; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.13, t + .02); g.gain.exponentialRampToValueAtTime(.0008, t + .7); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + .75); }); }
function announce(n, change) {
  if (st.sound) { chime(); if ('speechSynthesis' in window) { const vs = speechSynthesis.getVoices(), mr = vs.find(v => /^mr/i.test(v.lang)), hi = vs.find(v => /^hi/i.test(v.lang)), en = vs.find(v => /^en.IN/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang)); speechSynthesis.cancel(); const say = (t, v, l) => { const u = new SpeechSynthesisUtterance(t); if (v) u.voice = v; u.lang = v ? v.lang : l; u.rate = .95; speechSynthesis.speak(u); }; setTimeout(() => { if (mr || hi) say(mr ? `पुढील स्थानक ${n.mr}` : `अगला स्टेशन ${n.hi || n.mr}`, mr || hi, 'hi-IN'); say(`Next station, ${n.name}.${change ? ` Change here for the ${change}.` : ''}`, en, 'en-IN'); }, 850); } }
}

// ---------- journeys
function tab(k) { st.tab = k; $('#p-trip').hidden = k !== 'trip'; $('#p-lines').hidden = k !== 'lines'; if (k === 'trip') planTrip(); else clearTrip(); insets(); }
$('#tab-lines').onclick = () => { tab('lines'); $('#tab-trip').focus({ preventScroll: true }); }; $('#tab-trip').onclick = () => { tab('trip'); $('#tab-lines').focus({ preventScroll: true }); };
$('#reset').onclick = () => { st.from = st.to = null; $('#from').value = $('#to').value = ''; planTrip(); $('#from').focus(); };
function clearTrip() { if (!trip) return; trip = null; map.setTrip(null); }
const EG = [['S:Virar', 'S:CSMT'], ['S:Churchgate', 'S:Borivali'], ['S:CSMT', 'S:Thane'], ['M:Versova', 'M:Ghatkopar'], ['M:Aarey JVLR', 'M:Cuffe Parade'], ['S:Panvel', 'S:Karjat'], ['S:Thane', 'S:Vashi']];
const HUBS = ['S:CSMT', 'S:Churchgate', 'S:Dadar', 'S:Bandra', 'S:Andheri', 'S:Borivali', 'S:Kurla', 'S:Thane', 'S:Panvel', 'M:Ghatkopar', 'M:Marol Naka', 'M:Andheri West', 'M:Bandra Kurla Complex', 'M:Dahisar East'];
const mins = x => { x = Math.round(x); return x < 90 ? `${x} min` : `${x / 60 | 0} h ${x % 60} min`; }, chips = r => [...new Map(r.legs.filter(g => !g.walk).map(g => [g.sv.line.group, g.sv])).values()].map(v => `<i class="tag${dark(v.color)}" style="--c:${v.color};font-style:normal">${tagOf(v.line)}</i>`).join('');
function suggest() { // trips worth trying, or good partners for the one station already chosen
  const one = st.from || st.to, pairs = !one ? EG.map(p => p.map(k => nodes.get(k))) : HUBS.map(k => nodes.get(k)).filter(n => n && n !== one && !(n.name === one.name)).map(n => st.from ? [one, n] : [n, one]), got = []; for (const [a, b] of pairs) { if (!a || !b || !seen(a) || !seen(b)) continue; const r = route(svcs, a, b); if (r) got.push([a, b, r]); if (got.length === 5) break; }
  return `<h3 class="h3">${one ? `Popular ${st.from ? 'from' : 'trips to'} ${esc(one.name)}` : 'Popular trips'}</h3><div class="eg">${got.map(([a, b, r]) => `<button data-a="${esc(a.id)}" data-b="${esc(b.id)}"><span>${one ? esc((st.from ? b : a).name) : `${esc(a.name)} to ${esc(b.name)}`}</span><span>${chips(r)}</span><small>${mins(r.min)}</small></button>`).join('')}</div>`;
}
function planTrip() {
  const el = $('#result'), go = $('#go'), m = Math.round; $('#pt').textContent = st.from && st.to ? 'Your journey' : 'Where do you want to go?'; $('#reset').hidden = !st.from && !st.to; go.innerHTML = ''; el.scrollTop = 0;
  if (!st.from || !st.to) { clearTrip(); el.innerHTML = suggest(); insets(); return; }
  if (st.from === st.to) { clearTrip(); el.innerHTML = '<p class="note">These are the same station. Pick another one.</p>'; insets(); return; }
  const r = route(svcs, st.from, st.to), later = st.year <= NOW_YEAR ? route(S.services(2030, false), st.from, st.to) : null; trip = r; map.setTrip(r ? r.legs : null);
  let cmp = ''; if (later) { const gain = r ? m(r.min) - m(later.min) : 99, via = [...new Set(later.legs.filter(g => !g.walk).map(g => g.sv.line.name.replace(/ and 4A| \(.*/, '')))].join(', then '); if (gain >= 3) cmp = `<div class="cmp"><b>${mins(later.min)} by 2030</b>${r ? `, ${gain} min quicker` : ''} via ${esc(via)}, if current targets hold.</div>`; }
  if (!r) { el.innerHTML = `<p><b>No way there by ${st.mode === 'both' ? 'train' : st.mode}${st.year === NOW_YEAR ? ' yet' : ''}.</b>${st.mode === 'both' ? '' : ' Switch to Both to combine local and metro.'}</p>${cmp}`; }
  else {
    const rides = r.legs.filter(g => !g.walk).length, last = r.legs[r.legs.length - 1].to;
    el.innerHTML = `<div class="res"><div class="t">${mins(r.min)}</div><p>${clock(st.t).join(' ')} to ${clock(st.t + r.min * 60).join(' ')}, ${rides < 2 ? 'no changes' : rides === 2 ? '1 change' : rides - 1 + ' changes'}</p><ol class="way">${r.legs.map((g, i) => g.walk ? `<li class="w" style="--c:var(--mut)"><b>${esc(nm(g.from))}</b><small>Walk ${m(g.min)} min, about ${m(g.km * 130) * 10} m</small></li>` : `<li style="--c:${g.sv.color}"><b>${esc(g.from.name)}</b>${i ? `<em>${!r.legs[i - 1].walk && r.legs[i - 1].sv.line.group === g.sv.line.group ? 'Change trains' : `Change to ${esc(theLine(g.sv))}`}</em>` : ''}<span class="l"><span class="tag${dark(g.sv.color)}">${tagOf(g.sv.line)}</span>${esc(g.sv.dirs[g.dir].stops[g.sv.dirs[g.dir].stops.length - 1].nd.name)} ${g.sv.type === 'Fast' ? 'fast' : g.sv.type === 'Slow' ? 'slow' : g.sv.type.toLowerCase()}</span><small>${m(g.min)} min, ${g.stops} stop${g.stops > 1 ? 's' : ''}, wait about ${Math.max(1, m(g.wait))} min</small></li>`).join('')}<li><b>${esc(last.name)}</b></li></ol>${cmp}</div>`;
    go.innerHTML = `<button class="btn pri" data-start>${ICON.ride}<span>Travel yourself</span></button><button class="btn" data-fly title="Fly along the route without boarding">${ICON.fly}<span>Fly along</span></button>`;
  }
  insets(); const ps = r ? r.legs.flatMap(g => g.walk ? [g.from, g.to] : g.sv.dirs[g.dir].stops.slice(g.i0, g.i1 + 1).map(s => s.nd)) : [st.from, st.to]; map.fit(ps, 1.45);
}
$('#p-trip').addEventListener('click', e => {
  const g = e.target.closest('[data-a]'); if (g) { st.from = nodes.get(g.dataset.a); st.to = nodes.get(g.dataset.b); $('#from').value = nm(st.from); $('#to').value = nm(st.to); planTrip(); const b = $('[data-start]'); if (b) b.focus({ preventScroll: true }); return; }
  if (!trip) return; const L = trip.legs, T = st.from.name + ' to ' + st.to.name; if (e.target.closest('[data-start]')) { clearTrip(); travel.start(L); } else if (e.target.closest('[data-fly]')) { clearTrip(); tour.start(L.filter(g => !g.walk).map(g => ({ sv: g.sv, dir: g.dir, i0: g.i0, i1: g.i1 })), { title: T, built: true }); }
});
$('#swap').onclick = () => { [st.from, st.to] = [st.to, st.from]; const a = $('#from').value; $('#from').value = $('#to').value; $('#to').value = a; planTrip(); };
$('#side').addEventListener('focusin', e => { if (e.target.matches('input')) { fold(false); $('#side').classList.add('typing'); } }); $('#side').addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement.matches('#side input')) { $('#side').classList.remove('typing'); insets(); } }, 180));

function combo(inp, pick) {
  const box = inp.parentElement.querySelector('.sug'); let res = [], on = 0;
  const shut = () => { box.hidden = true; inp.setAttribute('aria-expanded', false); };
  const draw = () => { const q = inp.value.trim().toLowerCase(); if (!q) return shut(); res = nodeList.filter(n => seen(n) && (inp.id === 'find' || S.nodeLive(n, st.year))).map(n => { const a = n.name.toLowerCase(), i = a.indexOf(q); return { n, s: i === 0 ? 100 : i > 0 && /[\s(-]/.test(a[i - 1]) ? 60 : i > 0 ? 30 : n.mr.includes(q) ? 50 : nm(n).toLowerCase().includes(q) ? 20 : 0 }; }).filter(r => r.s).sort((a, b) => b.s - a.s || b.n.rank - a.n.rank).slice(0, 7).map(r => r.n); on = 0; box.innerHTML = res.map((n, i) => `<button type="button" data-i="${i}" class="${i ? '' : 'on'}"><span>${esc(n.name)}</span><small>${[...new Set(n.on.map(o => o.l.kind === 'sub' ? tagOf(o.l) : o.l.kind === 'mono' ? 'Monorail' : 'Metro ' + o.l.tag))].slice(0, 3).join(', ')}</small></button>`).join('') || `<p class="note" style="padding:4px 12px">No ${st.mode === 'both' ? '' : st.mode + ' '}station by that name.</p>`; box.hidden = false; inp.setAttribute('aria-expanded', true); };
  inp.oninput = draw; inp.onfocus = () => inp.select(); inp.onblur = () => setTimeout(shut, 150);
  inp.onkeydown = e => { if (e.key === 'Escape') shut(); if (box.hidden) return; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); on = (on + (e.key === 'ArrowDown' ? 1 : -1) + res.length) % (res.length || 1); [...box.children].forEach((c, i) => c.classList.toggle('on', i === on)); } if (e.key === 'Enter' && res[on]) { e.preventDefault(); pick(res[on]); shut(); inp.blur(); } };
  box.onpointerdown = e => { const b = e.target.closest('[data-i]'); if (b) { e.preventDefault(); pick(res[+b.dataset.i]); shut(); inp.blur(); } };
}
combo($('#find'), n => { $('#find').value = ''; openNode(n); });
for (const k of ['from', 'to']) combo($('#' + k), n => { st[k] = n; $('#' + k).value = nm(n); planTrip(); if (k === 'from' && !st.to) setTimeout(() => $('#to').focus(), 0); });

// ---------- what to show, and the light
const press = (id, k, v) => document.querySelectorAll(`#${id} button`).forEach(b => b.setAttribute('aria-pressed', b.dataset[k] === v));
function setMode(m) {
  st.mode = m; st.kinds = { sub: m !== 'metro', metro: m !== 'local' }; press('mode', 'm', m); map.set({ kinds: st.kinds }); const s = st.sel;
  if (s && ((s.line && !st.kinds[s.line.kind === 'sub' ? 'sub' : 'metro']) || (s.node && !seen(s.node)) || (s.train && !st.kinds[svcs[s.train.s].metro ? 'metro' : 'sub']))) { leaveTrain(); close(); } else if (s && s.node) { if (reach) startReach(s.node); drawNode(s.node); } else if (s && s.line) drawLine(s.line);
  for (const k of ['from', 'to']) if (st[k] && !seen(st[k])) { st[k] = null; $('#' + k).value = ''; } drawList(); if (st.tab === 'trip') planTrip();
}
$('#mode').onclick = e => { const b = e.target.closest('button'); if (b) setMode(b.dataset.m); };
function setSky(k, now) { st.sky = k; press('sky', 'k', k); map.setLight(k, now); if (!travel || !travel.on) st.t = LIGHT[k].t * 3600; if (st.sel && st.sel.train) { leaveTrain(); close(); } else if (st.sel && st.sel.node) { if (reach) startReach(st.sel.node); drawNode(st.sel.node); } if (st.tab === 'trip' && st.from && st.to && !(travel && travel.on)) planTrip(); }
$('#sky').onclick = e => { const b = e.target.closest('button'); if (b) setSky(b.dataset.k); };
function setYear(y) { st.year = y; if (st.sel && st.sel.train) { leaveTrain(); close(true); } svcs = S.services(y, false); map.set({ year: y }); if (reach && st.sel && st.sel.node) startReach(st.sel.node); if (st.sel) { if (st.sel.node) drawNode(st.sel.node); else if (st.sel.line) drawLine(st.sel.line); } drawList(); }
$('#t-home').onclick = () => { leaveTrain(); close(); clearTrip(); map.all(); }; $('#t-in').onclick = () => { map.goal.dist *= .55; }; $('#t-out').onclick = () => { map.goal.dist *= 1.8; }; $('#t-about').onclick = () => $('#about').showModal(); $('#aclose').onclick = () => $('#about').close(); $('#about').onclick = e => { if (e.target === e.currentTarget) e.currentTarget.close(); };
function fold(f) { $('#side').classList.toggle('shut', f); $('#fold').setAttribute('aria-expanded', !f); insets(); }
$('#fold').onclick = () => fold(!$('#side').classList.contains('shut')); $('#pt').onclick = () => fold(false);
function insets() {
  if (!map) return; if (document.body.classList.contains('chg')) { const b = $('#chg'); map.setInset(innerWidth < 760 ? [0, 56, 0, b.offsetHeight] : [b.offsetWidth + 16, 0, 0, 0]); return; }
  const m = innerWidth < 760, bar = document.body.classList.contains('fly') ? $('#tour') : travel && travel.on ? $('#trip') : null, p = info.hidden ? $('#side') : info; if (m) document.documentElement.style.setProperty('--sh', p.offsetHeight + 'px');
  map.setInset(bar ? [0, 0, 0, bar.offsetHeight * (bar.id === 'tour' ? .5 : .85)] : m ? [0, 56, 0, Math.min(p.offsetHeight, innerHeight * .64)] : [info.hidden && $('#side').classList.contains('shut') ? 0 : 384, 0, 0, 0]);
}

// ---------- camera views
const viewNow = () => map.goal.pitch < 20 ? 'top' : map.goal.dist < .7 && map.goal.pitch > 70 ? 'street' : 'tilt';
function setView(k) {
  const g = map.goal; if (k === 'top') map.fly({ pitch: 0, az: 0, dist: Math.max(.9, g.dist) }); if (k === 'tilt') map.fly({ pitch: g.dist > 30 ? 52 : 64, dist: Math.max(1.4, g.dist) });
  if (k === 'street') { let b = null, bd = 1e9; for (const n of nodeList) { if (!seen(n) || !S.nodeLive(n, NOW_YEAR)) continue; const d = Math.hypot(n.x - g.x, n.y - g.y); if (d < bd) { bd = d; b = n; } } if (!b) return; const o = b.on[0], l = o.l, d = l.stops[o.i].d, p = S.pointAt(l.rs, Math.max(0, d - .05)), q = S.pointAt(l.rs, Math.min(l.len, d + .05)); map.fly({ x: b.x, y: b.y, dist: .34, pitch: 78, az: Math.atan2(q.x - p.x, q.y - p.y) * 180 / Math.PI + 24 }); }
}
$('#views').onclick = e => { const b = e.target.closest('button'); if (b) setView(b.dataset.w); };
$('#t-north').onclick = () => { map.goal.az = Math.round(map.goal.az / 360) * 360; }; $('#t-ccw').onclick = () => { map.goal.az += 30; }; $('#t-cw').onclick = () => { map.goal.az -= 30; };
addEventListener('resize', insets);
addEventListener('keydown', e => { if (tour && tour.on) return tour.key(e); if (e.key === 'Escape' && !/INPUT/.test(e.target.tagName) && !$('#about').open && st.sel) { leaveTrain(); close(); } });

// ---------- boot
// the loading screen: the train pulls in as each real step finishes
const lt = $('#ltrain'); function stage(x, say, s = 5) { lt.style.transform = getComputedStyle(lt).transform; lt.style.animation = 'none'; lt.getBoundingClientRect(); lt.style.transition = `transform ${s}s cubic-bezier(.16,.8,.3,1)`; lt.style.transform = `translateX(${x}%)`; $('#led1').textContent = say; $('#lsay').textContent = say; }
const still = matchMedia('(prefers-reduced-motion: reduce)').matches, nap = ms => new Promise(r => setTimeout(r, ms));
// Without a graphics card the 3D city would freeze the page, so show a light version and let the visitor decide
function graphics() {
  const g = document.createElement('canvas').getContext('webgl2'); let name = ''; if (g) { const x = g.getExtension('WEBGL_debug_renderer_info'); name = String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER)); const lose = g.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); }
  if (g && !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)) return;
  document.documentElement.classList.add('lite'); $('#lite').hidden = false; $('#lgo').hidden = !g; $('#lno').hidden = !!g;
  return new Promise(ok => { $('#lgo').onclick = () => { $('#lite').hidden = true; document.documentElement.classList.remove('lite'); ok(); }; });
}

(async () => {
  await graphics();
  const t0 = performance.now(); stage(-30, 'Placing 436 stations'); map = await createMap($('#gl'), $('#ov'), base, dem); S.setHeight(map.height);
  const tip = $('#tip');
  map.onHover = (x, y, type) => { if (x < 0 || type === 'touch') { tip.style.visibility = 'hidden'; hoverNode = null; return; } const t = map.nearestTrain(x, y, 11), n = map.nearestNode(x, y, 12); hoverNode = n && !t ? n : null; $('#gl').classList.toggle('hit', !!(t || n)); if (!t && !n) { tip.style.visibility = 'hidden'; return; } if (t) { const D = t.sv.dirs[t.dir]; tip.innerHTML = `${esc(D.stops[D.stops.length - 1].nd.name)} ${t.sv.type.toLowerCase()}<small>${t.stopped ? 'At' : 'Next'} ${esc(D.stops[t.next].nd.name)}</small>`; } else tip.innerHTML = `${esc(nm(n))}<small>${[...new Set(n.on.map(o => o.l.name.split(',')[0]))].join(', ')}</small>`; tip.style.visibility = 'visible'; tip.style.transform = `translate(${Math.min(innerWidth - 260, x + 14)}px,${Math.max(8, y - 54)}px)`; };
  map.onPick = (x, y, type) => { const r = type === 'touch' ? 26 : 13, t = map.nearestTrain(x, y, r), n = map.nearestNode(x, y, r); if (t && !(n && map.view.dist > 40 && n.rank > 40)) openTrain(t); else if (n) openNode(n); };
  map.onUserMove = () => { if (st.sel && st.sel.train) { leaveTrain(); close(); } };
  map.onNight = n => document.documentElement.classList.toggle('night', n);
  const chg = createChange({ map, $, esc, nm, tagOf, dark });
  travel = createTravel({ chg, map, S, st, $, esc, nm, tagOf, dark, clock, announce, chime, audio, ICON, leg, combo, running, plan: (a, b) => route(svcs, a, b), insets, end() { insets(); planTrip(); }, begin() { leaveTrain(); if (st.sel) close(); insets(); } });
  tour = createTour({ chg, tagOf, dark, map, st, $, esc, ICON, running, insets, begin() { leaveTrain(); if (st.sel) close(); }, end() { insets(); if (st.tab === 'trip' && st.from && st.to) { $('#pt').textContent = 'Your journey'; const g = { ...map.goal }; planTrip(); map.fly(g); } } });
  setSky('day', true); setMode('both'); setYear(NOW_YEAR); tab('trip'); insets(); Object.assign(map.view, map.goal);
  const load = (src, k) => new Promise((ok, no) => { if (window[k]) return ok(window[k]); const s = document.createElement('script'); s.src = src; s.onload = () => { const v = window[k]; delete window[k]; s.remove(); v ? ok(v) : no(new Error(src)); }; s.onerror = () => no(new Error(src)); document.head.append(s); });
  const ground = load('ground.js', '__GROUND').then(g => map.setGround(g)).then(() => stage(-14, 'Raising the city', 9)).catch(e => { console.error('ground', e); });
  const town = Promise.all([load('city.js', '__CITY'), load('city2.js', '__CITY2')]).then(([c, rest]) => map.setCity(c.bin + rest, c.meta)).catch(e => { console.error('city', e); $('#miss').hidden = false; });
  let last = performance.now(), slow = 0, vw = ''; const tEl = $('#time'), needle = $('#t-north svg');
  const loop = now => {
    const dt = Math.min(.1, (now - last) / 1000); last = now; const T0 = LIGHT[st.sky].t * 3600; let o;
    if (tour.on) o = tour.step(dt); else if (travel.on) o = travel.step(dt); else { st.t += dt * Math.max(1, Math.min(45, map.view.dist * .75 - .5)); if (st.t > T0 + 9000) st.t = T0; const list = S.trainsAt(svcs, st.t); let fol = null; if (st.sel && st.sel.train) { fol = S.trainByKey(svcs, st.sel.train, st.t); if (!fol) { leaveTrain(); close(); } } o = { list, follow: fol, selected: st.sel && st.sel.train, selNode: st.sel && st.sel.node, hoverNode }; }
    o.hour = st.t / 3600 % 24; map.frame(dt, o.list, o);
    slow += dt; if (slow > .2) { slow = 0; tEl.textContent = clock(st.t).join(' '); if (tour.on || travel.on) { /* their own cards */ } else { if (o.follow) liveTrain(o.follow); else board(); const v = viewNow(); if (v !== vw) { vw = v; press('views', 'w', v); } } }
    needle.style.transform = `rotate(${-map.view.az}deg)`;
    requestAnimationFrame(loop);
  };
  document.fonts && await Promise.race([document.fonts.ready, nap(1500)]); await Promise.race([ground, nap(9000)]); requestAnimationFrame(loop);
  await Promise.race([town, nap(30000)]); for (let i = 0; i < 130 && (map.pending == null || map.pending > 8); i++) await nap(60);
  stage(0, 'Mumbai is ready', 1.3); await nap(still ? 0 : 1350); $('#load').classList.add('done'); setTimeout(() => $('#load').remove(), 900);
  window.__sim = { boot: [t0, performance.now() - t0], st, map, S, travel, tour, route: (a, b) => route(svcs, a, b), setView, flyLine, lines, get svcs() { return svcs; }, setYear, setSky, setMode, openNode, openTrain, openLine, tab, planTrip, close, nodes };
})().catch(e => { console.error(e); const m = $('#lerr'); m.hidden = false; m.textContent = 'This map could not start. It needs WebGL, so turn on hardware acceleration or try another browser.'; $('#led1').textContent = 'Service stopped'; });
