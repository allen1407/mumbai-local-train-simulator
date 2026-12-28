// The change-of-line screen: which line you leave, which one you take, and where both platforms are. Shared by Travel yourself and Fly along.
import { lines, place } from './sim.js';

export const lineOf = sv => lines.get(sv.line.group) || sv.line;
export const lineName = sv => lineOf(sv).name.replace(/ \(.*\)/, '');
export const theLine = sv => (sv.metro ? '' : 'the ') + lineName(sv);
export const bound = (sv, dir) => { const s = sv.dirs[dir].stops; return s[s.length - 1].nd.name; };
export function createChange({ map, $, esc, nm, tagOf, dark }) {
  const box = $('#chg'), pins = $('#pins'), rail = map.rail, C = { on: false }; let act = {}, a = null, b = null;
  const kind = sv => sv.metro ? 'train' : sv.type === 'Fast' ? 'fast' : sv.type === 'Slow' ? 'slow' : sv.type.toLowerCase(), tag = sv => `<span class="tag${dark(sv.color)}" style="--c:${sv.color}">${tagOf(sv.line)}</span>`;
  // where you stand for a service at stop i
  C.spot = (sv, dir, i) => { const t = place(sv, dir, -1, sv.dirs[dir].t[i].arr); return rail.spot(t, rail.half(sv) * .42, 1.75); };
  // from, to: legs {sv, dir, i0, i1}; walk: the walk between two stations, if any; path: every ride of the trip; n: index of `to` in it
  C.show = o => {
    const { from, to, walk } = o, at = from.sv.dirs[from.dir].stops[from.i1].nd, there = to.sv.dirs[to.dir].stops[to.i0].nd, off = to.sv.dirs[to.dir].stops[to.i1].nd, L0 = lineOf(from.sv), L1 = lineOf(to.sv), same = L0 === L1, stops = to.i1 - to.i0;
    a = C.spot(from.sv, from.dir, from.i1); b = C.spot(to.sv, to.dir, to.i0); C.a = a; C.b = b; C.gap = Math.hypot(a.x - b.x, a.y - b.y); const near = !walk && C.gap < .012; act = o.act; C.on = true;
    const how = walk ? `Walk to ${esc(nm(there))}, about ${Math.max(1, Math.round(walk.min))} min` : near ? 'Stay on this platform' : same ? `Cross to the ${kind(to.sv)} platform` : `Cross to ${esc(theLine(to.sv))} platform`;
    box.innerHTML = `<div class="board"><div class="mr">${esc(at.mr)}</div><div class="en">${esc(at.name)}</div></div>
    <div class="cb"><h2 id="chgt">${same ? 'Change trains here' : `Change to ${esc(theLine(to.sv))}`}</h2><p class="cn">${o.path.length > 2 ? `Change ${o.n} of ${o.path.length - 1}` : 'Your only change'}</p>
    <ol class="hop"><li class="was" style="--c:${from.sv.color}">${tag(from.sv)}<div><small>Get off</small><b>${esc(lineName(from.sv))}</b><span>${esc(bound(from.sv, from.dir))} ${kind(from.sv)}</span></div></li>
    <li class="how"><svg class="i"><path d="M10 3v13M5 11l5 5 5-5"/></svg><span>${how}</span></li>
    <li class="now" style="--c:${to.sv.color}">${tag(to.sv)}<div><small>Get on</small><b>${esc(lineName(to.sv))}</b><span>${esc(bound(to.sv, to.dir))} ${kind(to.sv)}</span><span>${stops} stop${stops > 1 ? 's' : ''} to <b>${esc(off.name)}</b></span></div></li></ol>
    ${o.rows && o.rows.length ? `<div class="led" aria-label="Next trains">${o.rows.map(r => `<div><span>${esc(r.name)}</span><span class="${r.type === 'Fast' ? 'f' : 's'}">${esc(r.type)}</span><span>${r.min} min</span></div>`).join('')}</div>` : ''}
    <div class="ta"><button class="btn pri" data-c="go">${o.go || (walk ? `Walk to ${esc(nm(there))}` : near ? 'Wait for the next train' : 'Go to that platform')}</button><button class="btn" data-c="end">${o.end}</button></div></div>`;
    pins.innerHTML = `<svg><path/></svg><b style="--c:${from.sv.color}" class="pin${dark(from.sv.color)}">You are here</b>${near ? '' : `<b style="--c:${to.sv.color}" class="pin${dark(to.sv.color)}">${esc(walk ? nm(there) : same ? kind(to.sv)[0].toUpperCase() + kind(to.sv).slice(1) + ' platform' : lineName(to.sv))}</b>`}`;
    box.hidden = pins.hidden = false; document.body.classList.add('chg'); map.ease();
    Object.assign(map.goal, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: Math.max(.3, Math.min(2.2, C.gap * 2.6)) * (innerWidth < innerHeight ? 1.8 : 1), pitch: 48, az: Math.atan2(a.fx, a.fy) * 180 / Math.PI + 18 }); box.querySelector('.pri').focus({ preventScroll: true });
  };
  C.hide = () => { if (!C.on) return; C.on = false; box.hidden = pins.hidden = true; box.innerHTML = pins.innerHTML = ''; document.body.classList.remove('chg'); };
  C.frame = () => { // keep the two markers on their platforms
    if (!C.on) return; const p = map.project(a.x, a.y, a.z + .004), q = map.project(b.x, b.y, b.z + .004), e = pins.querySelectorAll('.pin'), put = (el, s) => { if (!el) return; el.style.visibility = s ? '' : 'hidden'; if (s) el.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px) translate(-50%,-100%) translateY(-12px)`; }; put(e[0], p); put(e[1], q);
    pins.querySelector('path').setAttribute('d', p && q && e[1] ? `M${p.x} ${p.y}Q${(p.x + q.x) / 2} ${Math.min(p.y, q.y) - 26} ${q.x} ${q.y}` : '');
  };
  box.onclick = ev => { const k = ev.target.closest('[data-c]'); if (k && act[k.dataset.c]) act[k.dataset.c](); };
  return C;
}
