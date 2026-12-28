// Network model, timetable and journey router. Pure functions of (year, monsoon, time): no hidden state.
export const NOW_YEAR = 2026, ALL_PLANS = 2099, STEP = 0.04; // km between path samples
export const lines = new Map(), nodes = new Map(), nodeList = [];
export let height = () => 0;
export const setHeight = f => { height = f; };

const hyp = Math.hypot;
function resample(P, len) {
  const n = Math.max(2, Math.ceil(len / STEP) + 1), xs = new Float32Array(n), ys = new Float32Array(n);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.min(len, i * len / (n - 1));
    while (k < P.c.length - 2 && P.c[k + 1] < d) k++;
    const f = (d - P.c[k]) / ((P.c[k + 1] - P.c[k]) || 1);
    xs[i] = P.x[k] + (P.x[k + 1] - P.x[k]) * f; ys[i] = P.y[k] + (P.y[k + 1] - P.y[k]) * f;
  }
  return { xs, ys, n, len };
}
export function pointAt(p, d) {
  const u = Math.max(0, Math.min(p.n - 1.0001, d / p.len * (p.n - 1))), i = u | 0, f = u - i;
  const a = Math.max(0, i - 1), b = Math.min(p.n - 1, i + 2);
  let tx = p.xs[b] - p.xs[a], ty = p.ys[b] - p.ys[a]; const L = hyp(tx, ty) || 1;
  return { x: p.xs[i] + (p.xs[i + 1] - p.xs[i]) * f, y: p.ys[i] + (p.ys[i + 1] - p.ys[i]) * f, tx: tx / L, ty: ty / L };
}

export function loadNetwork(raw) {
  const byName = new Map();
  for (const l of raw) {
    const P = { x: [], y: [], c: [0] }; let x = 0, y = 0;
    for (let i = 0; i < l.path.length; i += 2) {
      x += l.path[i]; y += l.path[i + 1]; const n = P.x.length;
      P.x.push(x / 1000); P.y.push(y / 1000);
      if (n) P.c.push(P.c[n - 1] + hyp(P.x[n] - P.x[n - 1], P.y[n] - P.y[n - 1]));
    }
    l.len = P.c[P.c.length - 1]; l.rs = resample(P, l.len);
    l.stops = l.st.map((s, i) => {
      const [name, mr, hi, d, sx, sy] = s, t = l.kind === 'sub' ? 'S' : l.kind === 'mono' ? 'R' : 'M';
      // same name, same system and close together means same station
      const list = byName.get(t + name) || []; byName.set(t + name, list);
      let nd = list.find(q => hyp(q.x - sx, q.y - sy) < (t === 'S' ? 1.2 : .6));
      if (!nd) {
        nd = { id: t + ':' + name + (list.length ? list.length : ''), name, mr, hi, x: sx, y: sy, kind: l.kind, on: [], walk: [] };
        list.push(nd); nodes.set(nd.id, nd); nodeList.push(nd);
      }
      nd.on.push({ l, i }); return { nd, d: Math.min(d, l.len) };
    });
    lines.set(l.id, l);
  }
  for (const a of nodeList) for (const b of nodeList) if (a !== b) {
    const d = hyp(a.x - b.x, a.y - b.y);
    if (d < .55) a.walk.push({ to: b, km: d, min: 2.5 + d * 1.3 * 12.5 });
  }
  for (const n of nodeList) {
    const g = new Set(n.on.map(o => o.l.group)); n.groups = [...g];
    n.end = n.on.some(o => o.i === 0 || o.i === o.l.stops.length - 1);
    n.rank = (n.kind === 'sub' ? 3 : 0) + g.size * 2 + (n.end ? 4 : 0) + Math.min(3, n.walk.length);
  }
  const top = ['CSMT', 'Churchgate', 'Dadar', 'Thane', 'Kalyan', 'Panvel', 'Virar', 'Andheri', 'Borivali', 'Kurla', 'Vashi', 'Karjat', 'Kasara', 'Khopoli', 'Uran', 'Dahanu Road', 'Vasai Road', 'Bandra', 'Ghatkopar', 'CBD Belapur'];
  top.forEach((t, i) => { const n = nodes.get('S:' + t); if (n) n.rank = 60 - i; });
}

// ---- which part of the network exists in a given year
export function secLive(sec, year) {
  const [, , st, yr] = sec;
  if (st === 'susp') return year >= yr && year < 2025;
  if (yr == null) return year >= ALL_PLANS;
  return year >= yr;
}
export function segLive(l, i, year) { // between stop i and i+1
  return l.sec.some(s => i >= s[0] && i < s[1] && secLive(s, year));
}
export function nodeLive(n, year) {
  return n.on.some(({ l, i }) => (i > 0 && segLive(l, i - 1, year)) || (i < l.stops.length - 1 && segLive(l, i, year)));
}

// ---- service patterns: legs are [line, fromStop, toStop]; hw = minutes between trains [peak, day, late]
const FW = 'Churchgate|Marine Lines|Charni Road|Grant Road|Mumbai Central|Dadar|Bandra|Andheri|Borivali'.split('|');
const FC = 'CSMT|Byculla|Dadar|Kurla|Ghatkopar|Mulund|Thane|Diva|Dombivli|Kalyan'.split('|');
const SV = [
  ['W', 'Fast', [['W', 'Churchgate', 'Virar']], [7, 10, 20], { skip: ['W', FW, 'Borivali'], cars: 12 }],
  ['W', 'Fast', [['W', 'Churchgate', 'Borivali']], [10, 20, 0], { skip: ['W', FW, 'Borivali'], cars: 12 }],
  ['W', 'Slow', [['W', 'Churchgate', 'Borivali']], [7, 9, 15], { cars: 12 }],
  ['W', 'Slow', [['W', 'Churchgate', 'Andheri']], [10, 15, 30], { cars: 12 }],
  ['W', 'Slow', [['W', 'Churchgate', 'Virar']], [20, 20, 30], { cars: 12 }],
  ['W', 'Fast', [['W', 'Churchgate', 'Bhayandar']], [20, 30, 0], { skip: ['W', FW, 'Borivali'], cars: 15 }],
  ['W', 'Slow', [['W', 'Virar', 'Dahanu Road']], [30, 45, 60], { cars: 12 }],
  ['C', 'Fast', [['C', 'CSMT', 'Kalyan'], ['CN', 'Kalyan', 'Kasara']], [30, 45, 60], { skip: ['C', FC], cars: 12 }],
  ['C', 'Fast', [['C', 'CSMT', 'Kalyan'], ['CN', 'Kalyan', 'Titwala']], [30, 30, 0], { skip: ['C', FC], cars: 12 }],
  ['C', 'Fast', [['C', 'CSMT', 'Kalyan'], ['CS', 'Kalyan', 'Karjat']], [20, 30, 45], { skip: ['C', FC], cars: 12 }],
  ['C', 'Fast', [['C', 'CSMT', 'Kalyan'], ['CS', 'Kalyan', 'Khopoli']], [90, 120, 0], { skip: ['C', FC], cars: 12 }],
  ['C', 'Slow', [['CS', 'Karjat', 'Khopoli']], [40, 60, 60], { cars: 12 }],
  ['C', 'Fast', [['C', 'CSMT', 'Kalyan'], ['CS', 'Kalyan', 'Badlapur']], [15, 20, 30], { skip: ['C', FC], cars: 12 }],
  ['C', 'Fast', [['C', 'CSMT', 'Kalyan']], [12, 15, 0], { skip: ['C', FC], cars: 15 }],
  ['C', 'Slow', [['C', 'CSMT', 'Kalyan']], [10, 12, 20], { cars: 12 }],
  ['C', 'Slow', [['C', 'CSMT', 'Thane']], [8, 12, 20], { cars: 12 }],
  ['C', 'Slow', [['C', 'CSMT', 'Dombivli']], [15, 20, 0], { cars: 12 }],
  ['C', 'Slow', [['C', 'CSMT', 'Kalyan'], ['CS', 'Kalyan', 'Ambernath']], [20, 30, 45], { cars: 12 }],
  ['H', 'Slow', [['H', 'CSMT', 'Panvel']], [10, 15, 25], { cars: 12 }],
  ['H', 'Slow', [['H', 'CSMT', 'Vashi']], [10, 20, 30], { cars: 12 }],
  ['H', 'Slow', [['H', 'CSMT', 'CBD Belapur']], [20, 20, 0], { cars: 12 }],
  ['H', 'Slow', [['H', 'CSMT', 'Vadala Road'], ['HG', 'Vadala Road', 'Goregaon']], [10, 15, 25], { cars: 12 }],
  ['H', 'Slow', [['H', 'CSMT', 'Vadala Road'], ['HG', 'Vadala Road', 'Borivali']], [15, 20, 30], { cars: 12, full: 1 }],
  ['T', 'Slow', [['T', 'Thane', 'Panvel']], [20, 25, 40], { cars: 12 }],
  ['T', 'Slow', [['T', 'Thane', 'Turbhe'], ['TV', 'Turbhe', 'Vashi']], [12, 15, 30], { cars: 12 }],
  ['T', 'Slow', [['T', 'Thane', 'Nerul']], [20, 25, 0], { cars: 12 }],
  ['U', 'Slow', [['U', 'Nerul', 'Uran']], [45, 60, 90], { cars: 12 }],
  ['U', 'Slow', [['UB', 'CBD Belapur', 'Targhar'], ['U', 'Targhar', 'Uran']], [45, 60, 90], { cars: 12 }],
  ['V', 'MEMU', [['V', 'Vasai Road', 'Panvel']], [120, 150, 0], { cars: 8 }],
  ['PK', 'Slow', [['PK', 'Panvel', 'Karjat']], [30, 40, 60], { cars: 12, full: 1 }],
  ['AK', 'Slow', [['C', 'Kalyan', 'Kalwa'], ['AK', 'Kalwa', 'Digha Gaon'], ['T', 'Digha Gaon', 'Turbhe'], ['TV', 'Turbhe', 'Vashi']], [15, 20, 30], { cars: 12, full: 1 }],
];
const MHW = { M1: [3.5, 6, 10], M2A: [5.5, 8, 11], M7: [5.5, 8, 11], M3: [5, 7, 10], M9: [10, 10, 15], M2B: [8, 10, 15], N1: [10, 10, 15], MR: [18, 18, 20] };
const PEAK = h => (h >= 8 && h < 11) || (h >= 17 && h < 21);
const LATE = h => h < 6 || h >= 22.5;
const FLOOD = new Set(['Parel', 'Dadar', 'Matunga', 'Sion', 'Kurla', 'Chunabhatti', 'GTB Nagar', 'Nallasopara', 'Vasai Road']);
export const floodStations = FLOOD;

const routeCache = new Map();
function buildRoute(legs) {
  const key = JSON.stringify(legs); if (routeCache.has(key)) return routeCache.get(key);
  const X = [], Y = [], stops = [], segs = [], on = []; let base = 0;
  legs.forEach(([id, a, b], q) => {
    const l = lines.get(id); let i = l.stops.findIndex(s => s.nd.name === a), j = l.stops.length - 1 - [...l.stops].reverse().findIndex(s => s.nd.name === b);
    const dir = j > i ? 1 : -1, d0 = l.stops[i].d, d1 = l.stops[j].d, L = Math.abs(d1 - d0), n = Math.max(2, Math.ceil(L / STEP));
    if (q && X.length) base += hyp(X[X.length - 1] - pointAt(l.rs, d0).x, Y[Y.length - 1] - pointAt(l.rs, d0).y);
    for (let k = q ? 1 : 0; k <= n; k++) { const p = pointAt(l.rs, d0 + (d1 - d0) * k / n); X.push(p.x); Y.push(p.y); }
    for (let k = i; ; k += dir) {
      if (!(q && k === i)) stops.push({ nd: l.stops[k].nd, d: base + Math.abs(l.stops[k].d - d0), l });
      if (k === j) break; segs.push({ l, i: Math.min(k, k + dir), rev: dir < 0 });
    }
    on.push({ l, d0, d1, b0: base, b1: base + L }); base += L;
  });
  const c = [0]; for (let i = 1; i < X.length; i++) c.push(c[i - 1] + hyp(X[i] - X[i - 1], Y[i] - Y[i - 1]));
  const len = c[c.length - 1], sc = len / base; stops.forEach(s => { s.d *= sc; }); on.forEach(o => { o.b0 *= sc; o.b1 *= sc; });
  const r = { path: resample({ x: X, y: Y, c }, len), stops, segs, len, on }; routeCache.set(key, r); return r;
}

export function headway(sv, h) { const v = PEAK(h) ? sv.hw[0] : LATE(h) ? sv.hw[2] : sv.hw[1]; return v; }

const cache = new Map();
export function services(year, monsoon) {
  const key = year + (monsoon ? 'm' : ''); if (cache.has(key)) return cache.get(key);
  const out = [], seen = new Set();
  const defs = SV.map(([g, type, legs, hw, o]) => ({ g, type, legs, hw, o }));
  for (const l of lines.values()) if (l.kind !== 'sub') defs.push({ g: l.group, type: l.kind === 'mono' ? 'Monorail' : 'Metro', legs: [[l.id, l.stops[0].nd.name, l.stops[l.stops.length - 1].nd.name]], hw: MHW[l.id] || [6, 9, 12], o: { cars: l.kind === 'mono' ? 4 : l.id === 'M3' ? 8 : l.id === 'N1' ? 3 : l.id === 'M1' ? 4 : 6 } });
  const age = year < 1900 ? 8 : year < 1930 ? 4 : year < 1960 ? 2 : year < 1995 ? 1.4 : 1;
  for (const f of defs) {
    const R = buildRoute(f.legs), live = R.segs.map(s => segLive(s.l, s.i, year));
    if (f.o.full && live.includes(false)) continue;
    let a = 0;
    while (a < live.length) {
      if (!live[a]) { a++; continue; }
      let b = a; while (b < live.length && live[b]) b++;
      let st = R.stops.slice(a, b + 1);
      if (f.o.skip && year >= 1925) { const [lid, keep, until] = f.o.skip; let passed = false; st = st.filter((s, i) => { const k = i === 0 || i === st.length - 1 || passed || s.l.id !== lid || keep.includes(s.nd.name); if (s.nd.name === until) passed = true; return k; }); }
      const sig = f.g + st[0].nd.id + st[st.length - 1].nd.id + st.length + (year < 1995 ? '' : f.hw[0] + f.type);
      if (st.length > 1 && !(year < 1995 && seen.has(sig))) {
        seen.add(sig); const l0 = lines.get(f.legs[0][0]), main = lines.get(f.g) || l0;
        const metro = l0.kind !== 'sub', v = metro ? 19 : year < 1925 ? 11 : 20.8, acc = metro ? .85 : .55, dw = metro ? 24 : 25;
        const mk = rev => {
          const s = rev ? [...st].reverse() : st, t = [{ arr: 0, dep: 0 }];
          for (let i = 1; i < s.length; i++) {
            const m = Math.abs(s[i].d - s[i - 1].d) * 1000; let run = m > v * v / acc ? m / v + v / acc : 2 * Math.sqrt(m / acc);
            run *= 1.07; if (monsoon && !l0.ug) run *= !metro ? (FLOOD.has(s[i].nd.name) ? 2.3 : 1.35) : 1.1;
            const arr = t[i - 1].dep + run, last = i === s.length - 1;
            t.push({ arr, dep: arr + (last ? 40 : dw) });
          }
          return { stops: s, t, dur: t[t.length - 1].dep };
        };
        const sv = { id: out.length, g: f.g, line: main, type: year < 1925 ? 'Steam' : f.type, color: main.color, cars: year < 1925 ? 5 : year < 1990 && !metro ? 9 : f.o.cars, path: R.path, len: R.len, legs: R.on, dirs: [mk(false), mk(true)], metro, hw: f.hw.map(x => x * age * (monsoon && !l0.ug ? 1.3 : 1)), lane: main.lane };
        const [first, last] = metro ? [5.5, 23] : [4.2, 24.4];
        sv.want = [0, 1].map(d => { // the departures its headway asks for; `deps` fits them around every other train
          const r = []; let t = first * 3600 + ((out.length * 137 + d * 211) % 600);
          while (t < last * 3600) { const h = headway(sv, t / 3600); if (h) { r.push(t); t += h * 60; } else t += 600; }
          return Float64Array.from(r);
        });
        out.push(sv);
      }
      a = b + 1;
    }
  }
  let deps = null; for (const sv of out) Object.defineProperty(sv, 'deps', { get: () => (deps || (deps = timetable(out)))[sv.id] });
  cache.set(key, out); return out;
}

// ---- which rails a train runs on: metres right of the drawn line, for one direction of a service at distance d on line l
const mix01 = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); }; let virarD = -1;
export function trackOf(sv, dir, l, d) {
  const v = dir ? 1 : -1; if (l.kind !== 'sub') return v * 3.7; if (sv.type !== 'Fast') return v * 4.65; if (virarD < 0) virarD = lines.get('W').stops.find(s => s.nd.name === 'Virar').d;
  const f = l.id === 'C' ? mix01(0, .35, l.len - d) : l.id === 'W' ? mix01(0, .35, virarD - d) : 0; return v * (4.65 + (11.78 - 4.65) * f);
}
export function onLine(sv, d) { const L = sv.legs; let i = 0; while (i < L.length - 1 && d > L[i].b1) i++; const g = L[i]; return { l: g.l, d: g.d0 + Math.max(0, Math.min(1, (d - g.b0) / (g.b1 - g.b0 || 1))) * (g.d1 - g.d0), s: g.d1 > g.d0 ? 1 : -1 }; }
export const laneKm = l => (l.lane || 0) * .036;
function railAt(sv, dir, d) { const e = onLine(sv, d), p = pointAt(e.l.rs, e.d), o = trackOf(sv, dir, e.l, e.d) * e.s / 1000 + laneKm(e.l), f = (dir ? -1 : 1) * e.s; return { x: p.x + p.ty * o, y: p.y - p.tx * o, fx: p.tx * f, fy: p.ty * f }; }

// ---- signalling: the rails are cut into 100 m blocks, shared by every line that uses them, and a block holds one train at a time.
// A train that would meet another waits at its first station; if it would wait too long, that trip does not run.
const BLOCK = .1, GAP = .13;
function timetable(svcs) {
  const grid = new Map(), cell = .06, key = (i, j) => i * 100003 + j; let nb = 0; const runs = [];
  for (const sv of svcs) for (let dir = 0; dir < 2; dir++) {
    const D = sv.dirs[dir], P = [], h = sv.cars * .0215 / 2 + GAP; for (let e = 0; e <= D.dur + 2; e += 2) P.push(Math.abs(place(sv, dir, 0, Math.min(e, D.dur)).d - D.stops[0].d)); const L = P[P.length - 1];
    const reach = (x, after) => { if (x <= 0 && !after) return -20; if (x >= L - 1e-6) return after ? D.dur : D.t[D.t.length - 1].arr; let lo = 0, hi = P.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; (after ? P[m] > x : P[m] >= x) ? hi = m : lo = m + 1; } const a = P[lo - 1] || 0; return Math.max(0, (lo - (P[lo] > a ? (P[lo] - x) / (P[lo] - a) : 0)) * 2); };
    const ids = [], ins = [], outs = [], last = new Set(); for (let x = 0; ; x = Math.min(L, x + BLOCK)) {
      const r = railAt(sv, dir, D.stops[0].d + (dir ? -x : x)), ci = Math.floor(r.x / cell), cj = Math.floor(r.y / cell); let best = null, bd = .075;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of grid.get(key(ci + i, cj + j)) || []) { const dx = q.x - r.x, dy = q.y - r.y, a = Math.abs(dx * r.fx + dy * r.fy); if (a < bd && Math.abs(dx * r.fy - dy * r.fx) < .0034 && q.fx * r.fx + q.fy * r.fy > .85) { bd = a; best = q; } }
      if (!best || last.has(best.id)) { best = { ...r, id: nb++ }; const k = key(ci, cj); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(best); }
      last.add(best.id); ids.push(best.id); ins.push(reach(x - h, false)); outs.push(reach(x + h, true)); if (x >= L) break;
    }
    runs.push({ sv, dir, ids, ins, outs, deps: [], reach, h, L, own: ids.slice() });
  }
  // junctions: where two routes come together at an angle, that spot is a block of its own
  const spots = new Map(), CELL = .007; for (const r of runs) { const s0 = r.sv.dirs[r.dir].stops[0].d; let was = ''; for (let x = 0; x <= r.L; x += .01) { const q = railAt(r.sv, r.dir, s0 + (r.dir ? -x : x)), k = Math.round(q.x / CELL) + ',' + Math.round(q.y / CELL); if (k === was) continue; was = k; if (!spots.has(k)) spots.set(k, []); spots.get(k).push({ r, x, q, id: r.own[Math.min(r.own.length - 1, Math.round(x / BLOCK))] }); } }
  const met = new Set(); for (const c of spots.values()) for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) {
    const A = c[i], B = c[j], n = Math.round(A.x / BLOCK), m = Math.round(B.x / BLOCK); if (A.id === B.id || A.r === B.r || A.q.fx * B.q.fx + A.q.fy * B.q.fy < .5 || Math.hypot(A.q.x - B.q.x, A.q.y - B.q.y) > .0045) continue;
    if (A.r.own.slice(Math.max(0, n - 1), n + 2).some(q => B.r.own.slice(Math.max(0, m - 1), m + 2).includes(q))) continue; const k = `${A.r.sv.id},${A.r.dir},${B.r.sv.id},${B.r.dir},${Math.round(A.x / .08)}`; if (met.has(k)) continue; met.add(k);
    const id = nb++; for (const { r, x } of [A, B]) { r.ids.push(id); r.ins.push(r.reach(x - r.h, false)); r.outs.push(r.reach(x + r.h, true)); }
  }
  const occ = Array.from({ length: nb }, () => ({ a: [], b: [] })), trips = []; for (const r of runs) for (const t of r.sv.want[r.dir]) trips.push({ r, t }); trips.sort((a, b) => a.t - b.t);
  for (const { r, t } of trips) {
    const n = r.ids.length, limit = Math.min(900, headway(r.sv, t / 3600 % 24) * 45 || 600); let s = 0, ok = false;
    for (let g = 0; g < 60 && s <= limit; g++) { let need = 0; for (let i = 0; i < n; i++) { const o = occ[r.ids[i]], a = t + s + r.ins[i], b = t + s + r.outs[i], k = lower(o.b, a); if (k < o.a.length && o.a[k] < b) need = Math.max(need, o.b[k] - a + .5); } if (!need) { ok = true; break; } s += need; }
    if (!ok) continue; r.deps.push(t + s); for (let i = 0; i < n; i++) { const o = occ[r.ids[i]], a = t + s + r.ins[i], k = lower(o.a, a); o.a.splice(k, 0, a); o.b.splice(k, 0, t + s + r.outs[i]); }
  }
  const who = new Map(); for (const r of runs) for (const id of r.ids) { if (!who.has(id)) who.set(id, new Set()); who.get(id).add(r.sv.id * 2 + r.dir); }
  const out = svcs.map(() => []); for (const r of runs) { out[r.sv.id][r.dir] = Float64Array.from(r.deps.sort((a, b) => a - b)); const w = new Set(); for (const id of r.ids) for (const q of who.get(id)) w.add(q); (r.sv.shares = r.sv.shares || [])[r.dir] = w; }
  return out;
}

const lower = (a, v) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; a[m] < v ? lo = m + 1 : hi = m; } return lo; };
export function place(sv, dir, k, e) {
  const D = sv.dirs[dir], t = D.t; let lo = 0, hi = t.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; t[m].arr <= e ? lo = m : hi = m - 1; }
  const a = D.stops[lo]; let d = a.d, stopped = true, next = lo, speed = 0;
  if (e > t[lo].dep && lo < t.length - 1) {
    const b = D.stops[lo + 1], T = t[lo + 1].arr - t[lo].dep, u = (e - t[lo].dep) / T, r = Math.min(.45, 28 / T), vm = 1 / (1 - r);
    const p = u < r ? vm * u * u / (2 * r) : u > 1 - r ? 1 - vm * (1 - u) ** 2 / (2 * r) : vm * (u - r / 2);
    d = a.d + (b.d - a.d) * p; stopped = false; next = lo + 1;
    speed = Math.abs(b.d - a.d) * 3600 / T * vm * Math.min(1, u / r, (1 - u) / r);
  }
  return { sv, dir, k, e, d, stopped, at: lo, next, speed };
}
// every train on the network at time t (seconds since midnight)
// `hold`: {on: services sharing rails with a train that is running late, late: by how many seconds}; they all wait behind it
export function trainsAt(svcs, now, hold) {
  const out = [];
  for (const sv of svcs) for (let dir = 0; dir < 2; dir++) {
    const D = sv.deps[dir], dur = sv.dirs[dir].dur, t = hold && hold.on && hold.on.has(sv.id * 2 + dir) ? (now - hold.late + 86400) % 86400 : now;
    for (const T of [t, t + 86400]) for (let i = lower(D, T - dur); i < D.length && D[i] <= T; i++) out.push(place(sv, dir, i, T - D[i]));
  }
  return out;
}
export function trainByKey(svcs, key, t) {
  const sv = svcs[key.s]; if (!sv) return null; const dep = sv.deps[key.dir][key.k];
  for (const T of [t, t + 86400]) { const e = T - dep; if (e >= 0 && e <= sv.dirs[key.dir].dur) return place(sv, key.dir, key.k, e); }
  return null;
}
export function countAt(svcs, t) {
  let n = 0;
  for (const sv of svcs) for (let d = 0; d < 2; d++) for (const T of [t, t + 86400]) n += Math.max(0, lower(sv.deps[d], T + .001) - lower(sv.deps[d], T - sv.dirs[d].dur));
  return n;
}
export function departures(svcs, nd, t, max = 8, within = 5400) {
  const out = [];
  for (const sv of svcs) for (let dir = 0; dir < 2; dir++) {
    const D = sv.dirs[dir], i = D.stops.findIndex(s => s.nd === nd);
    if (i < 0 || i === D.stops.length - 1) continue;
    const off = D.t[i].dep;
    for (const T of [t, t + 86400]) { let k = lower(sv.deps[dir], T - off), c = 0; for (; k < sv.deps[dir].length && c < 3; k++, c++) out.push({ sv, dir, k, wait: sv.deps[dir][k] + off - T, to: D.stops[D.stops.length - 1].nd }); }
  }
  return out.filter(o => o.wait < within).sort((a, b) => a.wait - b.wait).slice(0, max);
}
// Modelled load, 0..1.4 of comfortable capacity: by hour, direction and how central the train is
export function crowd(tr, h) {
  const { sv, dir } = tr, am = Math.exp(-(((h - 9.3) / 1.5) ** 2)), pm = Math.exp(-(((h - 18.9) / 1.8) ** 2));
  const inbound = dir === 1, flow = inbound ? am + .45 * pm : pm + .45 * am, f = tr.d / sv.len;
  return Math.min(1.4, (.18 + 1.15 * flow) * (1 - .45 * Math.abs(f - .35)) * (sv.metro ? .75 : 1));
}

// ---- router: Dijkstra over (station) and (station, service, direction)
export function plan(svcs, from, to, t, ok = () => true) {
  const h = t / 3600 % 24, dist = new Map(), prev = new Map(), heap = [];
  const push = (k, c, p, info) => { if (c < (dist.has(k) ? dist.get(k) : Infinity) - 1e-9) { dist.set(k, c); prev.set(k, { p, info }); let i = heap.push([c, k]) - 1; while (i) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; } } };
  const pop = () => { const r = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (; ;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } } return r; };
  const calls = new Map();
  for (const sv of svcs) for (let d = 0; d < 2; d++) sv.dirs[d].stops.forEach((s, i, a) => { if (i < a.length - 1) { let q = calls.get(s.nd.id); if (!q) calls.set(s.nd.id, q = []); q.push([sv, d, i]); } });
  push(from.id, 0, null, null); const done = new Set(); let guard = 0;
  while (heap.length && guard++ < 60000) {
    const [c, k] = pop(); if (done.has(k)) continue; done.add(k);
    if (to && k === to.id) break;
    if (typeof k === 'string' && k[0] !== '#') {
      const nd = nodes.get(k), first = k === from.id;
      for (const [sv, d, i] of calls.get(k) || []) { const hw = headway(sv, h) || sv.hw[1]; push(`#${sv.id},${d},${i}`, c + Math.min(60, hw * .45) + (first ? 0 : 3), k, null); }
      for (const w of nd.walk) if (ok(w.to)) push(w.to.id, c + w.min, k, { walk: w });
    } else {
      const [s, d, i] = k.slice(1).split(',').map(Number), D = svcs[s].dirs[d];
      if (i + 1 < D.stops.length) {
        const arr = c + (D.t[i + 1].arr - D.t[i].dep) / 60;
        push(D.stops[i + 1].nd.id, arr, k, { ride: 1 });
        if (i + 2 < D.stops.length) push(`#${s},${d},${i + 1}`, arr + (D.t[i + 1].dep - D.t[i + 1].arr) / 60, k, null);
      }
    }
  }
  if (!to) return dist;
  if (!dist.has(to.id)) return null;
  const legs = []; let k = to.id;
  while (prev.get(k).p !== null) {
    const { p, info } = prev.get(k);
    if (info && info.walk) legs.push({ walk: true, from: nodes.get(p), to: nodes.get(k), min: info.walk.min, km: info.walk.km });
    else if (info && info.ride) {
      const [s, d, i] = p.slice(1).split(',').map(Number), sv = svcs[s], end = i + 1; let q = p;
      while (prev.get(q).p[0] === '#') q = prev.get(q).p;
      const i0 = +q.split(',')[2], D = sv.dirs[d], board = prev.get(q).p;
      legs.push({ sv, dir: d, i0, i1: end, from: D.stops[i0].nd, to: D.stops[end].nd, stops: end - i0, wait: dist.get(q) - dist.get(board), min: (D.t[end].arr - D.t[i0].dep) / 60, d0: D.stops[i0].d, d1: D.stops[end].d });
      k = board; continue;
    }
    k = p;
  }
  return { min: dist.get(to.id), legs: legs.reverse() };
}
