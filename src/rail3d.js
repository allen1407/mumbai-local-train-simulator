// The railway at true scale: track, wires, viaducts, platforms, coaches and people. Sizes in metres, converted to km in the shaders.
import * as THREE from 'three';
import { material, clamp, mix, smooth, hash, U } from './gfx.js';
import { lines, pointAt, segLive, crowd, trackOf, onLine, laneKm } from './sim.js';

const PASS = 'if(uPass>.5){ gl_FragColor=vec4(1.); return; }', M = .001;
const hex = c => { const n = parseInt(c.slice(1), 16); return [(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

// ---- mesh builder with per-vertex colour and a "kind" the shaders understand
class Mesh {
  constructor() { this.p = []; this.n = []; this.c = []; this.k = []; this.t = []; this.i = []; }
  v(x, y, z, nx, ny, nz, c, k, u = 0, w = 0) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(...c); this.k.push(k); this.t.push(u, w); return this.p.length / 3 - 1; }
  quad(a, b, c, d, col, k = 0, u = 0, w = 0) { const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const L = Math.hypot(...n) || 1; n = n.map(q => q / L); const s = [a, b, c, d].map(q => this.v(...q, ...n, col, k, u, w)); this.i.push(s[0], s[1], s[2], s[0], s[2], s[3]); }
  box(x0, x1, y0, y1, z0, z1, c, k = 0, u = 0, w = 0) {
    const q = (a, b, d, e) => this.quad(a, b, d, e, c, k, u, w);
    q([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]); q([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]); q([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]); q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]); q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); q([x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]);
  }
  prism(cx, cy, z0, z1, rx0, ry0, rx1, ry1, c, k = 0, u = 0, w = 0, seg = 7) { for (let i = 0; i < seg; i++) { const a = i / seg * 6.2832, b = (i + 1) / seg * 6.2832, P = (t, rx, ry, z) => [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry, z]; this.quad(P(a, rx0, ry0, z0), P(b, rx0, ry0, z0), P(b, rx1, ry1, z1), P(a, rx1, ry1, z1), c, k, u, w); this.quad(P(a, rx1, ry1, z1), P(b, rx1, ry1, z1), [cx, cy, z1], [cx, cy, z1], c, k, u, w); } }
  geo(cls = THREE.BufferGeometry) { const g = new cls(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('col', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('kind', new THREE.Float32BufferAttribute(this.k, 1)); g.setAttribute('tag', new THREE.Float32BufferAttribute(this.t, 2)); g.setIndex(this.i.length > 0 && this.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1)); return g; }
}

// ---- coaches. x across, y forward, z up, rail top at 0. Kinds: 1 line colour, 2 lamp, 3 glass, 4 cab end only, 5 plain end only, 6 pantograph, 7 first-class stripes, 8 head/tail lamp, 9 lit interior, 10 sliding door
const WHITE = [.90, .895, .86], VIO = [.40, .25, .52], DARK = [.13, .13, .14], STEEL = [.70, .72, .74], ROOF = [.66, .67, .67], SEAT = [.22, .42, .40], IN = [.80, .81, .76];
const DOORS = [-7.75, -2.6, 2.6, 7.75], DW = .74; // door centres and half width
function localCoach() {
  const g = new Mesh(), H = 10.3, X = 1.8, T = .07;
  g.box(-1.45, 1.45, -H, H, .95, 1.08, DARK); g.box(-X, X, -H, H, 1.08, 1.2, [.36, .35, .34], 9); // sole and floor
  for (const y of [-7.1, 7.1]) { for (const s of [-1, 1]) { g.box(s * .95 - .1, s * .95 + .1, y - 1.7, y + 1.7, .42, .72, DARK); for (const w of [-1.25, 1.25]) g.prism(0, 0, 0, 0, 0, 0, 0, 0, DARK, 0, 0, 0, 3), g.box(s * .84 - .07, s * .84 + .07, y + w - .44, y + w + .44, .02, .88, [.20, .18, .17]); } g.box(-.95, .95, y - .3, y + .3, .4, .8, DARK); }
  for (const y of [-2.6, .2, 2.8]) g.box(-1.25, 1.25, y - .9, y + .9, .38, .95, [.20, .20, .21]);
  const arc = [[-X, 3.52], [-1.58, 3.76], [-.95, 3.93], [0, 3.99], [.95, 3.93], [1.58, 3.76], [X, 3.52]]; for (let i = 0; i < 6; i++) { const [a, b] = [arc[i], arc[i + 1]]; g.quad([a[0], -H, a[1]], [b[0], -H, b[1]], [b[0], H, b[1]], [a[0], H, a[1]], ROOF); }
  g.box(-X + .1, X - .1, -H + .1, H - .1, 3.44, 3.5, IN, 9);
  for (let y = -9; y <= 9; y += 2.25) for (const s of [-1, 1]) g.box(s * .62 - .16, s * .62 + .16, y - .3, y + .3, 3.92, 4.08, [.52, .53, .54]);
  for (const s of [-1, 1]) for (let y = -9; y < 9; y += 2.4) g.box(s * .85 - .06, s * .85 + .06, y, y + 1.3, 3.40, 3.44, [1, 1, .95], 2);
  const cuts = [-H, ...DOORS.flatMap(d => [d - DW, d + DW]), H];
  for (const s of [-1, 1]) {
    const w = (y0, y1, z0, z1, c, k = 0, u = 0) => g.box(s > 0 ? X - T : -X, s > 0 ? X : -X + T, y0, y1, z0, z1, c, k, u);
    w(-H, H, 3.06, 3.24, VIO); w(-H, H, 3.24, 3.52, WHITE); w(-H, H, .93, 1.2, VIO);
    for (let i = 0; i < cuts.length; i += 2) {
      const a = cuts[i], b = cuts[i + 1]; w(a, b, 1.2, 1.86, WHITE); w(a, b, 1.86, 2.08, VIO); const n = Math.max(1, Math.round((b - a) / 1.15)), q = (b - a) / n;
      for (let j = 0; j <= n; j++) { const y = a + j * q, e = j === 0 || j === n ? .16 : .09; w(Math.max(a, y - e), Math.min(b, y + e), 2.08, 3.06, VIO); } for (const z of [2.27, 2.46, 2.65, 2.84]) g.box(s * (X - .05) - .015, s * (X - .05) + .015, a + .03, b - .03, z, z + .025, [.75, .76, .77]);
      for (const y of [a + .28, b - .28]) if (Math.abs(y) < 9.9) w(y - .26, y + .26, 1.21, 3.05, WHITE, 7, .02 * s);
    }
    for (const d of DOORS) { g.prism(s * (X - .16), d, 1.2, 3.44, .025, .025, .025, .025, STEEL, 0, 0, 0, 5); for (const e of [-1, 1]) g.box(s * X - .02 + s * .03, s * X + .02 + s * .03, d + e * (DW + .05) - .02, d + e * (DW + .05) + .02, 1.5, 2.9, STEEL); w(d - DW, d + DW, 1.2, 1.24, [.88, .74, .16]); }
    for (let i = 0; i < 3; i++) { const m = (DOORS[i] + DOORS[i + 1]) / 2; for (const o of [-.85, 0, .85]) { g.box(s * .55, s * 1.68, m + o - .2, m + o + .2, 1.55, 1.63, SEAT, 9); g.box(s * .55, s * 1.68, m + o - .025, m + o + .025, 1.6, 2.12, SEAT, 9); } }
    g.box(s * .7 - .012, s * .7 + .012, -9.6, 9.6, 3.05, 3.075, STEEL); for (let y = -9; y < 9.3; y += .45) g.box(s * .7 - .03, s * .7 + .03, y - .012, y + .012, 2.84, 3.05, [.30, .30, .30]);
  }
  g.box(-X, X, -H, -H + T, 1.2, 3.52, WHITE); g.box(-.42, .42, -H - .02, -H, 1.3, 3.2, [.25, .26, .28]); // blank end
  g.box(-X, X, H - T, H, 1.2, 3.52, WHITE, 5);
  // driving end: raked mask, twin screens, destination box
  const F = (a, b, c, d, col, k = 4) => g.quad(a, b, c, d, col, k), y0 = H, y1 = H + .62, y2 = H + .3;
  F([X, y0, .95], [-X, y0, .95], [-1.62, y1, 1.0], [1.62, y1, 1.0], DARK); F([1.62, y1, 1.0], [-1.62, y1, 1.0], [-1.62, y1, 1.55], [1.62, y1, 1.55], VIO); F([1.62, y1, 1.55], [-1.62, y1, 1.55], [-1.62, y1, 2.18], [1.62, y1, 2.18], WHITE);
  F([1.62, y1, 2.18], [-1.62, y1, 2.18], [-1.5, y2 + .05, 3.12], [1.5, y2 + .05, 3.12], VIO); for (const s of [-1, 1]) { const q = [[s * 1.45, 2.26], [s * .08, 2.26], [s * .08, 3.04], [s * 1.36, 3.04]].map(([x, z]) => [x, mix(y1, y2 + .05, (z - 2.18) / .94) + .012, z]); s > 0 ? F(q[0], q[1], q[2], q[3], [.06, .08, .10]) : F(q[1], q[0], q[3], q[2], [.06, .08, .10]); }
  F([1.5, y2 + .05, 3.12], [-1.5, y2 + .05, 3.12], [-1.45, y2, 3.56], [1.45, y2, 3.56], WHITE); F([1.45, y2, 3.56], [-1.45, y2, 3.56], [-1.2, y0, 3.86], [1.2, y0, 3.86], ROOF);
  for (const s of [-1, 1]) { const a = [s * 1.62, y1, 1.0], b = [s * X, y0, .95], c = [s * X, y0, 3.52], d = [s * 1.5, y2 + .05, 3.12]; s > 0 ? F(b, a, d, c, WHITE) : F(a, b, c, d, WHITE); g.box(s * 1.18 - .2, s * 1.18 + .2, y1, y1 + .04, 1.68, 1.92, [1, 1, 1], 8); }
  g.box(-.62, .62, y2 + .03, y2 + .06, 3.17, 3.5, [.05, .05, .05], 4); g.box(-.9, .9, y1 - .1, y1 + .1, .32, .95, [.72, .55, .12], 4); g.box(-1.3, 1.3, y0, y1 - .05, .55, .98, DARK, 4);
  // pantograph
  for (const s of [-1, 1]) { g.quad([s * .5 - .03, -3.4, 4.05], [s * .5 + .03, -3.4, 4.05], [s * .5 + .03, -2.1, 4.75], [s * .5 - .03, -2.1, 4.75], DARK, 6); g.quad([s * .5 - .03, -2.1, 4.75], [s * .5 + .03, -2.1, 4.75], [s * .5 + .03, -3.2, 5.32], [s * .5 - .03, -3.2, 5.32], DARK, 6); } g.box(-.85, .85, -3.3, -3.1, 5.30, 5.36, [.30, .28, .26], 6); g.box(-.75, .75, -3.8, -1.7, 4.02, 4.10, [.45, .20, .16], 6);
  return g;
}
function metroCoach() {
  const g = new Mesh(), H = 10.8, X = 1.45, GL = [.10, .13, .16];
  g.box(-1.2, 1.2, -H, H, .75, 1.02, DARK); for (const y of [-7.4, 7.4]) for (const s of [-1, 1]) g.box(s * .72 - .1, s * .72 + .1, y - 1.5, y + 1.5, .05, .75, DARK);
  g.box(-X, X, -H, H, 1.02, 1.12, [.45, .46, .48], 9); const arc = [[-X, 3.3], [-1.2, 3.55], [0, 3.68], [1.2, 3.55], [X, 3.3]]; for (let i = 0; i < 4; i++) g.quad([arc[i][0], -H, arc[i][1]], [arc[i + 1][0], -H, arc[i + 1][1]], [arc[i + 1][0], H, arc[i + 1][1]], [arc[i][0], H, arc[i][1]], [.78, .79, .80]); g.box(-1, 1, -5, 5, 3.6, 3.85, [.62, .63, .64]);
  g.box(-X + .1, X - .1, -H, H, 3.22, 3.28, IN, 9); for (const s of [-1, 1]) g.box(s * .7 - .06, s * .7 + .06, -H + .3, H - .3, 3.18, 3.22, [1, 1, 1], 2);
  const D = [-8, -2.7, 2.7, 8], cuts = [-H, ...D.flatMap(d => [d - .72, d + .72]), H];
  for (const s of [-1, 1]) { const w = (y0, y1, z0, z1, c, k = 0, u = 0, e = 0) => g.box(s > 0 ? X - .06 + e : -X - e, s > 0 ? X + e : -X + .06 - e, y0, y1, z0, z1, c, k, u);
    w(-H, H, 3.05, 3.3, [.82, .83, .84]); w(-H, H, .95, 1.12, [1, 1, 1], 1); for (let i = 0; i < cuts.length; i += 2) { const a = cuts[i], b = cuts[i + 1]; w(a, b, 1.12, 1.78, STEEL); w(a, b, 1.78, 1.98, [1, 1, 1], 1); w(a, b, 1.98, 3.05, STEEL); if (b - a > 3) { w(a + .3, b - .3, 2.05, 2.92, GL, 3, 0, .01); g.box(s * .95, s * 1.38, a + .3, b - .3, 1.12, 1.6, [.25, .45, .62], 9); } }
    for (const d of D) for (const e of [-1, 1]) { const a = e < 0 ? d - .72 : d, b = e < 0 ? d : d + .72; w(a, b, 1.12, 3.05, [.80, .81, .82], 10, e, .015); w(a + .12, b - .12, 1.9, 2.8, GL, 10, e * 1.01, .025); } }
  g.box(-X, X, -H, -H + .05, 1.02, 3.3, DARK); g.box(-X, X, H - .05, H, 1.02, 3.3, DARK, 5);
  const F = (a, b, c, d, col, k = 4) => g.quad(a, b, c, d, col, k), y0 = H, y1 = H + 1.15, y2 = H + .35; F([1.35, y1, .8], [-1.35, y1, .8], [-1.35, y1, 1.75], [1.35, y1, 1.75], [.88, .89, .90]); F([1.35, y1, 1.75], [-1.35, y1, 1.75], [-1.2, y2, 3.1], [1.2, y2, 3.1], [.05, .07, .09]); F([1.2, y2, 3.1], [-1.2, y2, 3.1], [-1.2, y0, 3.55], [1.2, y0, 3.55], [.78, .79, .80]);
  for (const s of [-1, 1]) { const a = [s * 1.35, y1, .8], b = [s * X, y0, .8], c = [s * X, y0, 1.9], d = [s * 1.35, y1, 1.75], e = [s * 1.2, y2, 3.1], f = [s * X, y0, 3.3]; if (s > 0) { F(b, a, d, c, [.85, .86, .87]); F(c, d, e, f, [.10, .12, .14]); } else { F(a, b, c, d, [.85, .86, .87]); F(d, c, f, e, [.10, .12, .14]); } g.box(s * .95 - .24, s * .95 + .24, y1, y1 + .03, 1.42, 1.58, [1, 1, 1], 8); } g.box(-1.35, 1.35, y1, y1 + .02, 1.05, 1.3, [1, 1, 1], 4);
  return g;
}
const coachMat = () => material(`attribute vec3 col; attribute float kind; attribute vec2 tag; attribute vec3 iP,iT; attribute vec4 iC; attribute float iD; varying vec3 vN,vC; varying float vK; varying vec3 vL; 
  void main(){ float fl=iC.w; bool cab=mod(fl,2.)>.5, pan=mod(floor(fl/2.),2.)>.5, fc=mod(floor(fl/4.),2.)>.5, tail=mod(floor(fl/8.),2.)>.5; vec3 q=position; vC=col; vK=kind; if(kind>3.5&&kind<4.5&&!cab||kind>4.5&&kind<5.5&&cab||kind>5.5&&kind<6.5&&!pan||kind>7.5&&kind<8.5&&!cab) q=vec3(0.); if(kind>.5&&kind<1.5) vC=iC.rgb; if(kind>6.5&&kind<7.5){ q.x+=tag.x*(fc?1.:-1.); if(!fc) q=vec3(0.); vK=fc?7.:0.; } if(kind>7.5&&kind<8.5&&tail) vC=vec3(1.,.05,.03); if(kind>9.5) q.y+=tag.x*iD*.66;
    vec3 f=normalize(iT), r=normalize(vec3(f.y,-f.x,0.)), u=cross(r,f); vL=position; vN=r*normal.x+f*normal.y+u*normal.z; gl_Position=place(iP+(r*q.x+f*q.y+u*q.z)*.001); }`,
  `varying vec3 vN,vC; varying float vK; varying vec3 vL; void main(){ ${PASS} vec3 c=vC; vec3 n=normalize(vN); if(!gl_FrontFacing) n=-n; if(vK>6.5&&vK<7.5) c=step(.5,fract((vL.y+vL.z)*2.2))>.5?vec3(.82,.12,.10):vec3(.93,.78,.14); c*=.90+.14*vn(vec2(vL.y*1.4,vL.z*3.+vL.x)); vec3 l=lit(c,n,vK>8.5&&vK<9.5?.62:mix(.6,1.,smoothstep(.2,1.6,vL.z)));
    if(vK>1.5&&vK<2.5) l=vec3(1.,.97,.88)*mix(.9,1.7,uNight); if(vK>2.5&&vK<3.5||vK>9.5&&c.r<.2) l+=vec3(1.,.93,.78)*uNight*.55+uFog*.10*(1.-uNight); if(vK>8.5&&vK<9.5) l+=lin(c)*vec3(1.,.93,.78)*uNight*.85; else if(vK<.5) l+=lin(c)*vec3(1.,.93,.80)*uNight*.10; if(vK>7.5&&vK<8.5) l=lin(vC)*mix(.8,3.5,uNight); gl_FragColor=done(l); }`, { side: THREE.DoubleSide });

// ---- people. Kinds: 0 skin, 1 hair, 2 top, 3 trousers (+tag side for stride), 4 long skirt or sari, 5 arm, 6 bag, 7 dupatta
function person() {
  const g = new Mesh(), S = [0, 0, 0]; for (const s of [-1, 1]) { g.prism(s * .09, 0, 0, .84, .055, .07, .085, .09, S, 3, s, .84, 5); g.box(s * .09 - .05, s * .09 + .05, -.08, .16, 0, .07, S, 8, s, .84); g.prism(s * .235, 0, .78, 1.38, .035, .04, .052, .055, S, 5, -s, 1.38, 5); g.prism(s * .235, 0, .70, .80, .03, .035, .035, .04, S, 9, -s, 1.38, 5); }
  g.prism(0, 0, .80, 1.18, .165, .115, .175, .115, S, 2); g.prism(0, 0, 1.18, 1.44, .175, .115, .20, .10, S, 2); g.prism(0, 0, 1.40, 1.48, .13, .09, .06, .06, S, 2); g.prism(0, 0, 1.44, 1.54, .05, .05, .05, .05, S, 0, 0, 0, 5); g.prism(0, .012, 1.50, 1.62, .06, .07, .085, .095, S, 0); g.prism(0, .012, 1.62, 1.74, .085, .095, .055, .065, S, 0);
  g.prism(0, -.015, 1.60, 1.70, .092, .098, .092, .098, S, 1); g.prism(0, -.012, 1.70, 1.765, .092, .100, .045, .05, S, 1); g.prism(0, -.07, 1.40, 1.66, .07, .04, .085, .05, S, 10, 0, 0, 5);
  g.prism(0, 0, .06, .92, .20, .19, .165, .125, S, 4); g.box(-.16, .16, -.26, -.10, 1.0, 1.42, S, 6); return g;
}
const TOPS = ['vec3(.86,.86,.83)', 'vec3(.62,.72,.84)', 'vec3(.20,.27,.42)', 'vec3(.70,.24,.20)', 'vec3(.88,.78,.58)', 'vec3(.30,.42,.34)', 'vec3(.28,.28,.30)', 'vec3(.80,.52,.24)', 'vec3(.55,.62,.68)', 'vec3(.74,.70,.40)'], SARI = ['vec3(.80,.18,.28)', 'vec3(.90,.60,.12)', 'vec3(.12,.50,.46)', 'vec3(.46,.20,.52)', 'vec3(.16,.34,.66)', 'vec3(.78,.34,.52)', 'vec3(.34,.52,.20)', 'vec3(.84,.42,.18)'];
const pickc = (a, v) => a.map((c, i) => `${i ? 'else ' : ''}if(${v}<${((i + 1) / a.length).toFixed(3)}) c=${c};`).join('');
const personMat = () => material(`attribute float kind; attribute vec2 tag; attribute vec4 iP,iQ; varying vec3 vN,vC; float hh(float x){ return fract(sin(x*12.9898)*43758.5453); }
  vec3 top(float r){ vec3 c; ${pickc(TOPS, 'r')} return c; } vec3 sari(float r){ vec3 c; ${pickc(SARI, 'r')} return c; }
  void main(){ float s=iQ.x, walk=iQ.y, pose=iQ.z; float r=hh(s), wom=step(.64,hh(s+1.)); vec3 q=position, n=normal; vec3 t=mix(top(hh(s+2.)),sari(hh(s+2.)),wom); vec3 low=hh(s+3.)<.4?vec3(.17,.19,.26):hh(s+3.)<.7?vec3(.30,.27,.24):vec3(.52,.48,.42); vec3 skin=mix(vec3(.52,.35,.24),vec3(.80,.60,.46),hh(s+4.)); vec3 hair=hh(s+5.)>.9?vec3(.45,.44,.43):vec3(.06,.05,.05);
    float k=kind; vC=k<.5?skin:k<1.5?hair:k<2.5?t:k<3.5?low:k<4.5?t*.92:k<5.5?t:k<6.5?(hh(s+6.)<.5?vec3(.14,.15,.18):vec3(.46,.18,.16)):k<8.5?vec3(.16,.13,.11):k<9.5?skin:hair;
    if(k>3.5&&k<4.5&&wom<.5) q=vec3(0.,0.,1.); if((k>2.5&&k<3.5)&&wom>.5) q.x*=.8; if(k>9.5&&wom<.5) q=vec3(0.,0.,1.6); if(k>5.5&&k<6.5&&hh(s+6.)>.62) q=vec3(0.,0.,1.2);
    float ph=uTime2*7.5+s*9.; if((k>2.5&&k<3.5)||(k>7.5&&k<8.5)){ float a=sin(ph)*tag.x*.55*walk; float h=q.z-tag.y; q.y+=-h*sin(a); q.z=tag.y+h*cos(a); if(pose>1.5){ float f=1.-smoothstep(.0,.84,q.z); q.y+=.42*(1.-q.z/.84); q.z=mix(q.z,.84-(.84-q.z)*.55,1.); } }
    if((k>4.5&&k<5.5)||(k>8.5&&k<9.5)){ float up=step(.5,pose)*step(pose,1.5)*step(0.,tag.x); float a=sin(ph)*tag.x*.5*walk; float h=q.z-tag.y; if(up>.5){ q.z=tag.y-h*.85; q.x+=h*.18*sign(q.x); } else { q.y+=-h*sin(a); q.z=tag.y+h*cos(a); } }
    q.z+=abs(sin(ph))*.03*walk; q.xy*=1.+.12*(hh(s+8.)-.4); q.x+=sin(uTime2*.7+s*20.)*.012*q.z*(1.-walk); q*=mix(.90,1.06,hh(s+7.))*mix(1.,.95,wom); q.x+=iQ.w*q.z; float c0=cos(iP.w), s0=sin(iP.w); vec2 f=vec2(s0,c0), rt=vec2(c0,-s0); vN=vec3(rt*n.x+f*n.y,n.z); gl_Position=place(iP.xyz+vec3(rt*q.x+f*q.y,q.z)*.001); }`.replace('float hh(', 'uniform float uTime2; float hh('),
  `varying vec3 vN,vC; void main(){ ${PASS} gl_FragColor=done(lit(vC,normalize(vN),.85)+lin(vC)*vec3(1.,.92,.78)*uNight*.38); }`, { side: THREE.DoubleSide, uniforms: { uTime2: { value: 0 } } });

const solidMat = () => material(`attribute vec3 col; attribute float kind; attribute vec2 tag; varying vec3 vN,vC; varying float vK; varying vec2 vT; void main(){ vN=normal; vC=col; vK=kind; vT=tag; gl_Position=place(position); }`,
  `varying vec3 vN,vC; varying float vK; varying vec2 vT; void main(){ ${PASS} vec3 c=vC; vec3 n=normalize(vN); if(!gl_FrontFacing) n=-n; float fw=fwidth(vT.y);
    if(vK>10.5&&vK<11.5){ float g=vn(vWp.xy*2600.)*.5+vn(vWp.xy*7000.)*.5; c*=.72+.5*g; float o=vT.x; float on=0.; float near=1.-smoothstep(.10,.35,fw); for(int i=0;i<4;i++){ float tc=i==0?-11.78:i==1?-4.65:i==2?4.65:11.78; on=max(on,step(abs(o-tc),1.35)*(i==0||i==3?step(12.,vC.b*0.+15.*step(.445,vC.r)):1.)); } c=mix(c,vec3(.56,.54,.51)*(.85+.2*g),on*step(fract(vT.y/.62),.40)*near); c=mix(c,vec3(.44,.40,.36),on*(1.-near)*.35); c=mix(c,vec3(.33,.26,.21),on*(1.-smoothstep(.2,.9,abs(fract(o*.0+.5)-.5)))*.0); }
    else if(vK>11.5&&vK<12.5){ vec2 q=vec2(vT.x,vT.y)/.9; float jl=step(.96,max(fract(q.x),fract(q.y)))*(1.-smoothstep(.2,.7,fw)); c*=.90+.16*vn(vWp.xy*900.)-.12*jl; } else if(vK>12.5&&vK<13.5) c*=.88+.12*sin(vT.y*18.)*(1.-smoothstep(.05,.2,fw)); else c*=.93+.12*vn(vWp.xy*300.+vWp.z*500.);
    vec3 l=lit(c,n,.92); if(vK>1.5&&vK<2.5) l=lin(vC)*mix(1.,2.6,uNight); if(vK>11.5&&vK<12.5) l+=lin(c)*vec3(1.,.93,.78)*uNight*.42; gl_FragColor=done(l); }`, { side: THREE.DoubleSide });

const DOOR_M = [-8, -2.7, 2.7, 8];
export function makeRail(height) {
  const group = new THREE.Group(), solid = solidMat(), statics = new THREE.Group(); group.add(statics);
  // ---- line profile: gentle grades, viaducts for elevated metro
  for (const l of lines.values()) { const p = l.rs, R = l.kind === 'sub' ? 3 : 7, z0 = new Float32Array(p.n); l.zs = new Float32Array(p.n); for (let i = 0; i < p.n; i++) z0[i] = height(p.xs[i], p.ys[i]); for (let i = 0; i < p.n; i++) { let s = 0, c = 0, m = 0; for (let k = -R; k <= R; k++) { const q = z0[clamp(i + k, 0, p.n - 1)]; s += q; c++; m = Math.max(m, q); } s /= c; l.zs[i] = l.kind === 'sub' || l.ug ? Math.max(s, z0[i]) + .0011 : Math.max(s, z0[i] - .002) + .0125; } }
  const halfLen = l => l.kind === 'sub' ? .145 : l.id === 'M3' ? .092 : .07;
  for (const l of lines.values()) { const h = halfLen(l), tip = nd => ![...lines.values()].some(q => q !== l && q.group === l.group && q.stops.some(s => s.nd === nd)); l.tip = [tip(l.stops[0].nd), tip(l.stops[l.stops.length - 1].nd)]; l.stops.forEach((s, i) => { s.c = i === 0 && l.tip[0] ? Math.max(s.d, h) : i === l.stops.length - 1 && l.tip[1] ? Math.min(s.d, l.len - h) : s.d; }); }
  const at = (l, d) => { const q = pointAt(l.rs, clamp(d, 0, l.len)), u = clamp(d / l.len * (l.rs.n - 1), 0, l.rs.n - 1.001), i = u | 0; q.z = l.zs[i] + (l.zs[i + 1] - l.zs[i]) * (u - i); q.gz = height(q.x, q.y); return q; };
  const virar = lines.get('W').stops.find(s => s.nd.name === 'Virar').d, quad4 = (l, d) => l.id === 'C' || (l.id === 'W' && d < virar + .2), laneOf = laneKm;

  // sweep a cross-section along a line. prof: [offset m, height m, colour of the face up to the next point, kind]
  function sweep(g, l, o, d0, d1, step, prof, k0 = 0, ground) {
    const n = Math.max(1, Math.ceil((d1 - d0) / step)), S = []; for (let i = 0; i <= n; i++) { const d = d0 + (d1 - d0) * i / n, q = at(l, d); q.d = d; S.push(q); }
    for (let j = 0; j < prof.length - 1; j++) { const [oa, za, c, k = k0] = prof[j], [ob, zb] = prof[j + 1]; if (!c) continue; const L = Math.hypot(ob - oa, zb - za) || 1, no = -(zb - za) / L, nz = (ob - oa) / L; let pa = -1;
      S.forEach((q, i) => { const nx = q.ty, ny = -q.tx, P = (off, z) => [q.x + nx * (o + off * M) - org.x, q.y + ny * (o + off * M) - org.y, (ground ? Math.min(q.gz, q.z) : q.z) + z * M]; const a = P(oa, za), b = P(ob, zb), dm = q.d * 1000 % 5000; const ia = g.v(...a, nx * no, ny * no, nz, c, k, oa, dm), ib = g.v(...b, nx * no, ny * no, nz, c, k, ob, dm); if (pa >= 0) g.i.push(pa, pa + 1, ia, ia, pa + 1, ib); pa = ia; }); }
  }
  let org = { x: 0, y: 0 };
  // oriented box standing on a line at distance d (metres: across, along, up)
  const post = (g, q, o, a0, a1, b0, b1, z0, z1, c, k = 0) => { const nx = q.ty, ny = -q.tx, P = (a, b, z) => [q.x + nx * (o + a * M) + q.tx * b * M - org.x, q.y + ny * (o + a * M) + q.ty * b * M - org.y, q.z + z * M], Q = (...p) => g.quad(...p.map(e => P(...e)), c, k); Q([a1, b0, z0], [a1, b1, z0], [a1, b1, z1], [a1, b0, z1]); Q([a0, b1, z0], [a0, b0, z0], [a0, b0, z1], [a0, b1, z1]); Q([a1, b1, z0], [a0, b1, z0], [a0, b1, z1], [a1, b1, z1]); Q([a0, b0, z0], [a1, b0, z0], [a1, b0, z1], [a0, b0, z1]); Q([a0, b0, z1], [a1, b0, z1], [a1, b1, z1], [a0, b1, z1]); Q([a0, b1, z0], [a1, b1, z0], [a1, b0, z0], [a0, b0, z0]); };
  const nearStop = (l, d) => l.stops.some(s => Math.abs(s.c - d) < .165);
  const secOf = (l, d) => { let i = 0; while (i < l.stops.length - 2 && l.stops[i + 1].d < d) i++; return l.sec.find(s => i >= s[0] && i < s[1]) || l.sec[0]; };

  function track(g, l, d0, d1, year) {
    const o = laneOf(l), c = hex(l.color), mid = (d0 + d1) / 2, sec = secOf(l, mid), live = segLive(l, Math.max(0, l.stops.findIndex(s => s.d > mid) - 1), year), dim = c.map(q => q * .75 + .12);
    if (sec[2] === 'plan' && !live) return; const GR = [.45, .44, .43], CON = [.70, .69, .66], CON2 = [.62, .61, .59];
    if (l.kind === 'sub') {
      const q4 = quad4(l, mid), h = q4 ? 15.6 : 8.4, B = q4 ? [.45, .43, .41] : [.44, .43, .41]; sweep(g, l, o, d0, d1, .02, [[-h - 2.4, -3.5, B, 0], [-h, -.32, B, 11], [h, -.32, B, 0], [h + 2.4, -3.5]]);
      if (live) for (const t of q4 ? [-11.78, -4.65, 4.65, 11.78] : [-4.65, 4.65]) { for (const s of [-.838, .838]) sweep(g, l, o, d0, d1, .02, [[t + s - .036, -.17, [.34, .27, .22]], [t + s - .036, 0, [.66, .66, .66]], [t + s + .036, 0, [.34, .27, .22]], [t + s + .036, -.17]]); sweep(g, l, o, d0, d1, .05, [[t - .02, 5.42, [.16, .15, .14]], [t + .02, 5.44, [.16, .15, .14]], [t - .02, 5.42]]); sweep(g, l, o, d0, d1, .05, [[t - .02, 6.45, [.16, .15, .14]], [t + .02, 6.47]]); }
      const n = Math.round((d1 - d0) / .05); if (live) for (let i = 0; i < n; i++) { const q = at(l, d0 + (i + .5) * (d1 - d0) / n), C = [.52, .54, .55], e = h + .4; if (nearStop(l, q.d)) continue; for (const s of [-1, 1]) post(g, q, o, s * e - .14, s * e + .14, -.14, .14, -.6, 7.6, C); post(g, q, o, -e, e, -.09, .09, 7.05, 7.22, C); post(g, q, o, -e, e, -.09, .09, 7.45, 7.6, C); for (const t of q4 ? [-11.78, -4.65, 4.65, 11.78] : [-4.65, 4.65]) post(g, q, o, t - .05, t + .05, -.05, .05, 5.5, 7.05, [.50, .24, .18]); }
      for (const s of [-1, 1]) { const e = s * (h + 1.5); let a = d0; const flush = b => { if (b - a > .01) sweep(g, l, o, a, b, .02, [[e - .12, -2.6, [.74, .71, .66]], [e - .12, 1.05, c], [e - .12, 1.3, c], [e + .12, 1.3, c], [e + .12, 1.05, [.74, .71, .66]], [e + .12, -2.6]]); }; for (let d = d0; d <= d1 + 1e-6; d += .02) if (nearStop(l, d)) { flush(d); a = d + .02; } flush(d1); }
    } else if (l.ug) {
      sweep(g, l, o, d0, d1, .02, [[-7.2, -1.5, CON], [-7.2, 1.0, c], [-7.2, 1.2, c], [-6.8, 1.2, CON2], [-6.8, -.5, [.40, .40, .41]], [6.8, -.5, CON2], [6.8, 1.2, c], [7.2, 1.2, CON], [7.2, -1.5]]);
      for (const t of [-3.7, 3.7]) for (const s of [-.72, .72]) sweep(g, l, o, d0, d1, .02, [[t + s - .035, -.17, [.3, .26, .22]], [t + s - .035, 0, [.66, .66, .67]], [t + s + .035, 0, [.3, .26, .22]], [t + s + .035, -.17]]);
    } else {
      const spans = Math.max(1, Math.round((d1 - d0) / .03)), w = 5; if (live) { sweep(g, l, o, d0, d1, .02, [[-w, .75, CON], [-w, -.9, CON2], [-2.4, -2.1, CON2], [2.4, -2.1, CON2], [w, -.9, CON], [w, .75, dim], [w - .22, .75, CON], [w - .22, -.45, [.55, .54, .53]], [-w + .22, -.45, CON], [-w + .22, .75, dim], [-w, .75]]); for (const s of [-1, 1]) sweep(g, l, o, d0, d1, .02, [[s * (w + .02), .1, c], [s * (w + .02), .5]]); }
      else for (let i = 0; i < spans; i += 2) { const a = d0 + (d1 - d0) * i / spans, b = d0 + (d1 - d0) * (i + 1) / spans; sweep(g, l, o, a, b, .02, [[-w, .1, CON], [-w, -.9, CON2], [-2.4, -2.1, CON2], [2.4, -2.1, CON2], [w, -.9, CON], [w, .1, CON2], [-w, .1]]); }
      if (live) for (const t of [-3.7, 3.7]) { for (const s of [-.72, .72]) sweep(g, l, o, d0, d1, .02, [[t + s - .035, -.17, [.3, .26, .22]], [t + s - .035, 0, [.66, .66, .67]], [t + s + .035, 0, [.3, .26, .22]], [t + s + .035, -.17]]); }
      for (let i = 0; i < spans; i++) { const q = at(l, d0 + (d1 - d0) * (i + .5) / spans), dz = (q.gz - q.z) * 1000 - 1; post(g, q, o, -.95, .95, -.8, .8, dz, -3.2, CON); post(g, q, o, -3, 3, -1, 1, -3.3, -2.1, CON); if (live && i % 2 === 0) { post(g, q, o, -.1, .1, -.1, .1, -.4, 6.4, [.6, .62, .64]); post(g, q, o, -4.1, 4.1, -.05, .05, 5.9, 6.05, [.6, .62, .64]); } }
    }
  }

  // ---- platforms: [offset range, edges as [edge offset, track offset]]
  const plats = (l, s) => l.kind === 'sub' ? [{ a: -2.7, b: 2.7, e: [[-2.7, -4.65], [2.7, 4.65]] }, ...(quad4(l, s.d) ? [{ a: -19.6, b: -13.75, e: [[-13.75, -11.78]] }, { a: 13.75, b: 19.6, e: [[13.75, 11.78]] }] : [])] : [{ a: -9.4, b: -5.3, e: [[-5.3, -3.7]] }, { a: 5.3, b: 9.4, e: [[5.3, 3.7]] }];
  const PT = l => l.kind === 'sub' ? 1.02 : 1.08;
  const GREY = [.66, .64, .61], YEL = [.86, .70, .14], WHI = [.88, .87, .84], RISE = [.50, .48, .46];
  function station(g, l, s) {
    const o = laneOf(l), h = halfLen(l), d0 = Math.max(0, s.c - h), d1 = Math.min(l.len, s.c + h), z = PT(l), c = hex(l.color), sub = l.kind === 'sub', P = plats(l, s), mid = (d0 + d1) / 2; const low = sub || l.ug ? -1.6 : -1;
    for (const p of P) {
      const L = p.e.some(e => e[0] === p.a), R = p.e.some(e => e[0] === p.b), pr = [[p.a, low, RISE]]; if (L) pr.push([p.a, z, WHI], [p.a + .28, z, GREY, 12], [p.a + .62, z, YEL], [p.a + .95, z, GREY, 12]); else pr.push([p.a, z, GREY, 12]); if (R) pr.push([p.b - .95, z, YEL], [p.b - .62, z, GREY, 12], [p.b - .28, z, WHI], [p.b, z, RISE]); else pr.push([p.b, z, RISE]); pr.push([p.b, low]); sweep(g, l, o, d0, d1, .02, pr);
      if (!sub && !l.ug) sweep(g, l, o, d0, d1, .02, [[p.a, -1, RISE], [p.b, -1]]); const cx = (p.a + p.b) / 2, w = p.b - p.a, stretch = sub ? .042 : .03, gap = sub ? .072 : .046;
      const RF = hash(s.nd.ix, 3) < .5 ? [.46, .58, .66] : [.70, .68, .62]; for (let a = d0 + .012; a + stretch < d1 - .006; a += gap) {
        const zr = z + 3.5, e = w / 2 + .5; sweep(g, l, o, a, a + stretch, .014, [[cx - e, zr + .55, RF, 13], [cx, zr, RF, 13], [cx + e, zr + .55, RF], [cx + e, zr + .42, [.80, .80, .78]], [cx, zr - .13, [.80, .80, .78]], [cx - e, zr + .42, RF], [cx - e, zr + .55]]); for (let b = a + .004; b < a + stretch; b += .0115) { const q = at(l, b); post(g, q, o, cx - .11, cx + .11, -.11, .11, z, zr, sub ? [.30, .42, .50] : [.75, .76, .77]); post(g, q, o, cx - e + .3, cx + e - .3, -.05, .05, zr - .12, zr + .02, [.35, .40, .44]); post(g, q, o, cx - .75, cx + .75, 3.2, 3.32, zr - .28, zr - .2, [1, .98, .92], 2); }
        const q = at(l, a + stretch / 2); for (const v of [-1, 1]) post(g, q, o, cx - .28, cx + .28, v * 7 - 1.1, v * 7 + 1.1, z + .42, z + .5, [.50, .33, .22]), post(g, q, o, cx - .2, cx + .2, v * 7 - .9, v * 7 - .8, z, z + .42, [.3, .3, .3]), post(g, q, o, cx - .2, cx + .2, v * 7 + .8, v * 7 + .9, z, z + .42, [.3, .3, .3]);
        if (sub && w > 5) { post(g, q, o, cx - .06, cx + .06, -.95, .95, zr - .95, zr - .45, [.04, .04, .04]); for (const v of [-1, 1]) post(g, q, o, cx + v * .07 - .01, cx + v * .07 + .01, -.8, .8, zr - .82, zr - .58, [1, .50, .08], 2); }
      }
    }
    if (sub) { // footbridge with a stair to every platform
      const q = at(l, clamp(s.c + .018, d0 + .03, d1 - .03)), a = P.length > 1 ? -21.5 : -9.5, b = -a, zb = 7.9, B = [.48, .56, .60], N = 14; post(g, q, o, a, b, -2, 2, zb, zb + .25, [.60, .60, .58]); for (const v of [-2, 1.92]) { post(g, q, o, a, b, v, v + .08, zb + .25, zb + 1.35, B); } for (let x = a; x <= b + .1; x += (b - a) / 8) for (const v of [-1.95, 1.85]) post(g, q, o, x - .05, x + .05, v, v + .1, zb + .25, zb + 2.6, B); post(g, q, o, a - .3, b + .3, -2.4, 2.4, zb + 2.6, zb + 2.72, [.62, .30, .24], 13);
      for (const x of [a, b]) post(g, q, o, x - .3, x + .3, -1.8, 1.8, -1.5, zb, [.62, .61, .58]); for (const p of P) { const cx = (p.a + p.b) / 2; for (let i = 0; i < N; i++) { const y = -2 - i * .85, zt = zb + .25 - (zb + .25 - z) * (i + 1) / N; post(g, q, o, cx - 1.05, cx + 1.05, y - .85, y, zt - .22, zt, i % 2 ? [.60, .59, .57] : [.66, .65, .62]); for (const v of [-1.08, 1.02]) post(g, q, o, cx + v, cx + v + .06, y - .85, y, zt, zt + 1, B); } }
    } else if (!l.ug) for (const v of [-1, 1]) sweep(g, l, o, d0, d1, .02, [[v * 9.5, -1, [.80, .80, .79]], [v * 9.5, 2.0, c], [v * 9.5, 2.35, c], [v * 9.3, 2.35, [.80, .80, .79]], [v * 9.3, -1]]), post(g, at(l, mid), o, v * 7.5 - 1, v * 7.5 + 1, -1, 1, (at(l, mid).gz - at(l, mid).z) * 1000, -1, [.68, .67, .65]);
  }
  // trilingual station boards
  const boards = new Map(), bmat = tex => material('varying vec2 vU; varying vec3 vN; void main(){ vU=uv; vN=normalize(mat3(modelMatrix)*normal); gl_Position=place(position); }', `uniform sampler2D uT; varying vec2 vU; varying vec3 vN; void main(){ ${PASS} vec3 c=texture2D(uT,vU).rgb; gl_FragColor=done(lit(c,normalize(vN),1.)+lin(c)*(.10+uNight*.8)); }`, { uniforms: { uT: { value: tex } } });
  function boardTex(nd) {
    if (boards.has(nd)) return boards.get(nd); const c = document.createElement('canvas'); c.width = 1024; c.height = 400; const x = c.getContext('2d'); x.fillStyle = '#f7c912'; x.fillRect(0, 0, 1024, 400); x.strokeStyle = '#111'; x.lineWidth = 10; x.strokeRect(18, 18, 988, 364); x.fillStyle = '#111'; x.textAlign = 'center'; x.textBaseline = 'middle';
    const put = (t, y, s, w) => { x.font = `${w} ${s}px Mukta, sans-serif`; const m = x.measureText(t).width; if (m > 930) x.font = `${w} ${s * 930 / m}px Mukta, sans-serif`; x.fillText(t, 512, y); }; const three = nd.hi && nd.hi !== nd.mr; put(nd.mr, three ? 92 : 130, three ? 96 : 120, 700); put(nd.name.toUpperCase(), three ? 205 : 270, three ? 104 : 126, 800); if (three) put(nd.hi, 318, 88, 700);
    const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; const m = bmat(t); boards.set(nd, m); return m;
  }
  const bplane = new THREE.PlaneGeometry(3 * M, 1.17 * M);
  function addBoards(o3, l, s) {
    const o = laneOf(l), h = halfLen(l), z = PT(l), m = boardTex(s.nd); for (const p of plats(l, s)) { const cx = (p.a + p.b) / 2; for (const f of l.kind === 'sub' ? [-.112, -.040, .034, .104] : [-.045, .045]) { const q = at(l, clamp(s.c + f, Math.max(0, s.c - h) + .006, Math.min(l.len, s.c + h) - .006)); for (const v of [1, -1]) { const e = new THREE.Mesh(bplane, m); e.position.set(q.x + q.ty * (o + (cx + v * .045) * M) - org.x, q.y - q.tx * (o + (cx + v * .045) * M) - org.y, q.z + (z + 1.9) * M); const nx = q.ty * v, ny = -q.tx * v; e.matrixAutoUpdate = false; const X = new THREE.Vector3(-ny, nx, 0), Y = new THREE.Vector3(0, 0, 1), Z = new THREE.Vector3(nx, ny, 0); e.matrix.makeBasis(X, Y, Z).setPosition(e.position); o3.add(e); } } }
  }

  // ---- chunks of static railway around the camera
  const CH = .4, live = new Map(); let yearNow = 0;
  const jobs = []; for (const l of lines.values()) { const n = Math.max(1, Math.round(l.len / CH)); for (let i = 0; i < n; i++) { const a = l.len * i / n, b = l.len * (i + 1) / n, q = pointAt(l.rs, (a + b) / 2); jobs.push({ id: l.id + i, l, a, b, x: q.x, y: q.y }); } l.stops.forEach((s, i) => { const q = pointAt(l.rs, s.d); jobs.push({ id: l.id + 's' + i, l, s, i, x: q.x, y: q.y }); }); }
  function chunk(j, year) {
    const g = new Mesh(), o3 = new THREE.Group(); org = { x: j.x, y: j.y }; o3.position.set(j.x, j.y, 0); if (j.s) { const on = segLive(j.l, j.i, year) || segLive(j.l, j.i - 1, year); if (!on) return o3; station(g, j.l, j.s); addBoards(o3, j.l, j.s); } else track(g, j.l, j.a, j.b, year);
    if (g.i.length) { const m = new THREE.Mesh(g.geo(), solid); m.layers.enable(1); m.renderOrder = 4; o3.add(m); } return o3;
  }
  const kill = o => { statics.remove(o); o.children.forEach(c => c.geometry !== bplane && c.geometry.dispose()); };

  // ---- instanced coaches and people
  const inst = (mesh, mat, max, attrs) => { const b = mesh.geo(THREE.InstancedBufferGeometry), A = {}; for (const [k, n] of attrs) { A[k] = new THREE.InstancedBufferAttribute(new Float32Array(max * n), n); A[k].setUsage(THREE.DynamicDrawUsage); b.setAttribute(k, A[k]); } const o = new THREE.Mesh(b, mat); o.frustumCulled = false; o.layers.enable(1); o.renderOrder = 4; group.add(o); return { o, A, max, n: 0, end() { b.instanceCount = this.n; o.visible = this.n > 0; for (const k in A) { A[k].clearUpdateRanges(); A[k].addUpdateRange(0, this.n * A[k].itemSize); A[k].needsUpdate = true; } } }; };
  const cm = coachMat(), pm = personMat(), CA = [['iP', 3], ['iT', 3], ['iC', 4], ['iD', 1]], loc = inst(localCoach(), cm, 700, CA), met = inst(metroCoach(), cm, 400, CA), ppl = inst(person(), pm, 9000, [['iP', 4], ['iQ', 4]]);
  // destination board on the leading cab of the train you ride
  const ledC = document.createElement('canvas'); ledC.width = 512; ledC.height = 136; const ledT = new THREE.CanvasTexture(ledC), led = new THREE.Mesh(new THREE.PlaneGeometry(1.2 * M, .32 * M), new THREE.ShaderMaterial({ uniforms: { ...U, uT: { value: ledT } }, vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'uniform sampler2D uT; varying vec2 vU; void main(){ gl_FragColor=vec4(texture2D(uT,vU).rgb,1.); }' })); led.visible = false; led.renderOrder = 5; led.matrixAutoUpdate = false; group.add(led); let ledFor = '';
  function ledText(t) { if (ledFor === t) return; ledFor = t; const x = ledC.getContext('2d'); x.fillStyle = '#080705'; x.fillRect(0, 0, 512, 136); x.fillStyle = '#ffa21f'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '900 104px Doto, monospace'; const m = x.measureText(t).width; if (m > 490) x.font = `900 ${104 * 490 / m}px Doto, monospace`; x.fillText(t, 256, 72); ledT.needsUpdate = true; }

  // where a point `d` along a service sits: the drawn line, distance on it, and which way that line runs
  // stops at a line's end are pulled in by half a platform, so the train stands beside it
  const eff = (sv, d) => { if (!sv.ends) { const A = sv.legs[0], Z = sv.legs[sv.legs.length - 1], S = sv.dirs[0].stops, n = S.length - 1, end = (l, q) => (q < .01 && l.tip[0]) || (q > l.len - .01 && l.tip[1]); sv.ends = [end(A.l, A.d0) && S[0].d < .01 ? halfLen(A.l) : 0, end(Z.l, Z.d1) && S[n].d > sv.len - .01 ? halfLen(Z.l) : 0, Math.min(1, S[1].d - S[0].d), Math.min(1, S[n].d - S[n - 1].d)]; } const [a, z, ka, kz] = sv.ends, r = sv.len - d; return a && d < ka ? a + d * (ka - a) / ka : z && r < kz ? sv.len - z - r * (kz - z) / kz : d; };
  // pose of a point on a train: `a` metres ahead of its centre
  function pose(t, a, out = {}) {
    const f = t.dir ? -1 : 1, d = eff(t.sv, t.d) + f * a * M, e = onLine(t.sv, clamp(d, 0, t.sv.len)), l = e.l, x = d < 0 ? d : d > t.sv.len ? d - t.sv.len : 0, ld = clamp(e.d + e.s * x, 0, l.len), over = e.d + e.s * x - ld;
    const q = at(l, ld), s = f * e.s, tr = trackOf(t.sv, t.dir, l, ld) * e.s * M + laneOf(l), q2 = at(l, clamp(ld + .012, 0, l.len)), q1 = at(l, clamp(ld - .012, 0, l.len)); out.x = q.x + q.ty * tr + q.tx * over; out.y = q.y - q.tx * tr + q.ty * over; out.z = q.z; out.fx = q.tx * s; out.fy = q.ty * s; out.fz = (q2.z - q1.z) / .024 * s; out.l = l; out.ld = ld; out.off = tr; out.s = s; return out;
  }
  // the platform a standing train opens onto, and a spot on it `along` metres ahead of the train's centre, `back` metres from the edge
  function spot(t, along, back) { const P = pose(t, 0), l = P.l, tr = (P.off - laneOf(l)) / M; let b = null; for (const p of plats(l, { d: P.ld })) for (const e of p.e) { const k = Math.abs(e[1] - tr); if (!b || k < b.k) b = { k, x: e[0], sg: Math.sign((p.a + p.b) / 2 - e[0]) || -Math.sign(e[0]), tr }; } const lat = b.x + b.sg * back, q = at(l, clamp(P.ld + P.s * along * M, 0, l.len)), o = laneOf(l) + lat * M; return { x: q.x + q.ty * o, y: q.y - q.tx * o, z: q.z + PT(l) * M, fx: q.tx * P.s, fy: q.ty * P.s, side: Math.sign((b.x - b.tr) * P.s) || 1 }; }
  const pitchOf = sv => sv.metro ? 22.6 : 21.4, half = sv => sv.cars * pitchOf(sv) / 2;

  let tick = 0; const dwell = new Map(), gone = new Map(), O = { x: 0, y: 0, z: 0 }, Q = {};
  const addP = (x, y, z, yaw, seed, walk = 0, posec = 0, lean = 0) => { if (ppl.n >= ppl.max || Math.abs(x - O.x) + Math.abs(y - O.y) < .0019) return; const i = ppl.n++; ppl.A.iP.setXYZW(i, x - O.x, y - O.y, z - O.z, yaw); ppl.A.iQ.setXYZW(i, seed * 37 % 1000 / 10 + .01, walk, posec, lean); };

  function update(dt, trains, o) { // o: {cam, x, y, dist, hour, year, mine, kinds, chosen}
    tick += dt; pm.uniforms.uTime2.value = tick; const show = o.dist < 3.4; group.visible = show; if (!show) return;
    const cx = o.x, cy = o.y, R = clamp(.9 + o.dist * 1.5, 1.6, 4.5); if (o.year !== yearNow) { for (const v of live.values()) kill(v); live.clear(); yearNow = o.year; }
    let built = 0; for (const j of jobs) { const d = Math.hypot(j.x - cx, j.y - cy), k = o.kinds[j.l.kind === 'sub' ? 'sub' : 'metro']; let e = live.get(j.id); if (e) { if (d > R + 1) { kill(e); live.delete(j.id); } else e.visible = k; continue; } if (d < R && k && (built < 3 || d < .7)) { e = chunk(j, o.year); live.set(j.id, e); statics.add(e); built++; } }
    O.x = o.cam.position.x; O.y = o.cam.position.y; O.z = o.cam.position.z; for (const q of [loc.o, met.o, ppl.o]) q.position.set(O.x, O.y, O.z); loc.n = met.n = ppl.n = 0; led.visible = false; const stopped = new Map();
    for (const t of trains) {
      const sv = t.sv; if (!o.kinds[sv.metro ? 'metro' : 'sub']) continue; pose(t, 0, Q); const far = Math.hypot(Q.x - cx, Q.y - cy); if (far > R + .4) continue; const mine = o.mine && o.mine.sv === sv && o.mine.dir === t.dir && o.mine.k === t.k, set = sv.metro ? met : loc, pt = pitchOf(sv), n = sv.cars, H = half(sv), c = hex(sv.color), cr = clamp(crowd(t, o.hour) * .8 + (sv.metro ? .25 : .42), .3, 1.35), id = sv.id + '|' + t.dir + '|' + t.k; let open = 0;
      if (t.stopped) { if (!dwell.has(id + t.at)) dwell.set(id + t.at, tick); const w = tick - dwell.get(id + t.at), left = t.sv.dirs[t.dir].t[t.at].dep - t.e; open = smooth(0, 1.4, w) * (mine ? 1 : smooth(0, 2, left)); stopped.set(Q.l.id + '|' + t.sv.dirs[t.dir].stops[t.at].nd.id + '|' + Math.round((Q.off - laneOf(Q.l)) * 1e4), { t, w, left, mine }); }
      for (let q = 0; q < n && set.n < set.max; q++) {
        const a = H - (q + .5) * pt, last = q === n - 1, P = pose(t, a), i = set.n++, cab = q === 0 || last, fl = (cab ? 1 : 0) + (q % 3 === 1 ? 2 : 0) + (!sv.metro && (q === 2 || q === 6 || q === 10) ? 4 : 0) + (last ? 8 : 0), s = last ? -1 : 1;
        set.A.iP.setXYZ(i, P.x - O.x, P.y - O.y, P.z - O.z); set.A.iT.setXYZ(i, P.fx * s, P.fy * s, P.fz * s); set.A.iC.setXYZW(i, ...c, fl); set.A.iD.setX(i, open);
        const cd = Math.hypot(P.x - O.x, P.y - O.y, P.z - O.z); if (sv.metro || cd > .75) continue;
        const rx = P.fy, ry = -P.fx, yaw = Math.atan2(P.fx, P.fy), sd = sv.id * 991 + t.k * 131 + q * 17 + t.dir * 7, put = (lx, ly, lz, y, k, ps, ln) => addP(P.x + (rx * lx + P.fx * ly) * M, P.y + (ry * lx + P.fy * ly) * M, P.z + (lz + P.fz * ly) * M, yaw + y, sd + k, 0, ps, ln);
        const hang = clamp(Math.round((cr - .22) * 5.2), 0, 4), inn = cd < .28 ? clamp(cr * 46 | 0, 5, 56) : cd < .45 ? 10 : 0;
        for (let e = 0; e < 8; e++) { const sx = e & 1 ? 1 : -1, dy = DOORS[e >> 1]; if (o.clearDoor && mine && q === o.clearDoor.q && e >> 1 === o.clearDoor.i && sx === o.clearDoor.s) continue; for (let k = 0; k < hang; k++) { const r = hash(sd + k, e); if (r > .35 + cr * .7) continue; const out = k < 2 && !t.stopped ? .14 : 0; put(sx * (1.5 + out * .5 - (k > 1 ? .55 : 0) + r * .1), dy + (k % 2 ? .48 : -.48) * (.8 + r * .3), 1.2, sx * 1.5708 - .25 + r * .5, e * 8 + k, 1, sx * 0 + (k < 2 ? out * .8 : 0)); } }
        for (let k = 0; k < inn; k++) { const r = hash(sd + k, 77), r2 = hash(sd, k + 200); if (k < 18) { const m = k % 6, bay = (DOORS[k / 6 | 0] + DOORS[(k / 6 | 0) + 1]) / 2, sx = k & 1 ? 1 : -1; put(sx * (.8 + (m > 2 ? .42 : 0) + r * .3), bay + [-.62, .23, 1.05][m % 3], .84, r2 < .5 ? 0 : 3.1416, 100 + k, 2, 0); } else put((r - .5) * (k % 3 ? 1.0 : 2.5), (r2 - .5) * 18.6, 1.2, hash(k, sd) * 6.28, 100 + k, r > .4 ? 1 : 0, 0); }
      }
      if (mine) { const P = pose(t, H + (sv.metro ? 0 : 0)), f = new THREE.Vector3(P.fx, P.fy, P.fz).normalize(), X = new THREE.Vector3(-P.fy, P.fx, 0), Y = new THREE.Vector3(0, 0, 1), y = sv.metro ? 0 : -.4 + .37; if (!sv.metro) { led.visible = true; const px = P.x + f.x * (y - .045 + .02) * M, py = P.y + f.y * (y - .045 + .02) * M; led.matrix.makeBasis(X, Y, f).setPosition(px + f.x * .02 * M, py + f.y * .02 * M, P.z + 3.335 * M); led.matrixWorldNeedsUpdate = true; } }
    }
    if (dwell.size > 400) for (const [k, v] of dwell) if (tick - v > 300) dwell.delete(k);
    // ---- people on platforms
    const pk = Math.exp(-(((o.hour - 9.2) / 1.8) ** 2)) + Math.exp(-(((o.hour - 19) / 2.4) ** 2));
    for (const l of lines.values()) { if (!o.kinds[l.kind === 'sub' ? 'sub' : 'metro']) continue; for (const s of l.stops) {
      const dc = Math.hypot(s.nd.x - cx, s.nd.y - cy); if (dc > .85 || !live.has(l.id + 's' + l.stops.indexOf(s)) || !(segLive(l, l.stops.indexOf(s), o.year) || segLive(l, l.stops.indexOf(s) - 1, o.year))) continue; const busy = clamp(.4 + pk * .7, .3, 1.25) * clamp(.45 + s.nd.rank / 40, .45, 1.3), h = halfLen(l), z = PT(l) * M, lo = laneOf(l);
      plats(l, s).forEach((p, pi) => { const N = Math.min(o.dist > 1 ? 60 : 190, busy * (l.kind === 'sub' ? 150 : 46) | 0), w = p.b - p.a;
        for (let k = 0; k < N; k++) {
          const sd = s.nd.ix * 613 + pi * 97 + k * 7 + l.id.length * 31, r = hash(sd, 1), r2 = hash(sd, 2), r3 = hash(sd, 3), e = p.e[k % p.e.length], sg = Math.sign(p.e.length > 1 ? -e[0] : (p.a + p.b) / 2 - e[0]), key = l.id + '|' + s.nd.id + '|' + Math.round(e[1] * 10), st = stopped.get(key), walker = r3 > .84; let y = (r - .5) * 1.86 * h * 1000, x = e[0] + sg * (1.05 + r2 * r2 * Math.min(2.6, w - 2)), yaw = null, wk = 0, hide = false;
          if (walker) { const v = 1.15 + r2 * .5, span = 1.8 * h * 1000, u = (r * 2 * span + tick * v) % (2 * span); y = (u < span ? u : 2 * span - u) - span / 2; x = e[0] + sg * (1.3 + r2 * (w * .5 - 1)); wk = 1; yaw = u < span ? 0 : Math.PI; }
          else if (st && r3 < .6 && st.t.sv.dirs[st.t.dir].stops.length - 1 !== st.t.at) { // board through the nearest door
            const sv = st.t.sv, pt = pitchOf(sv), H = half(sv), f = pose(st.t, 0), fw = f.s, c0 = (f.ld - s.c) * 1000, cr = clamp(Math.floor((H - (y - c0) * fw) / pt), 0, sv.cars - 1), a = H - (cr + .5) * pt, D = sv.metro ? DOOR_M : DOORS, loc1 = (y - c0) * fw - a; let b = D[0]; for (const d of D) if (Math.abs(d - loc1) < Math.abs(b - loc1)) b = d; const ty = c0 + (a + b) * fw + (r2 - .5) * .7, tx = e[1] + (e[0] - e[1]) * .35, L = Math.hypot(ty - y, tx - x), u = (st.w - 1.6 - r3 * 8) * 1.7 / Math.max(.6, L); if (u > 0) { const f1 = Math.min(1, u); if (f1 >= 1) hide = true; yaw = Math.atan2(tx - x, ty - y); yaw = Math.abs(ty - y) < .01 ? null : yaw; x = mix(x, tx, f1); y = mix(y, ty, f1); wk = 1; } gone.set(key, tick);
          } else if (r3 < .6 && gone.has(key)) { const g = tick - gone.get(key) - r3 * 60; if (g < 0) hide = true; else if (g < 14) { y += (14 - g) * 1.2 * (r2 > .5 ? 1 : -1); if (Math.abs(y) > h * 990) hide = true; wk = 1; yaw = r2 > .5 ? Math.PI : 0; } }
          if (hide) continue; const d = s.c + y * M; if (d < s.c - h || d > s.c + h || d < 0 || d > l.len) continue; const q = at(l, d), nx = q.ty, ny = -q.tx, base = Math.atan2(q.tx, q.ty), face = yaw === null ? base + (sg > 0 ? -1 : 1) * 1.5708 + (r2 - .5) * 1.6 : base + yaw; addP(q.x + nx * (lo + x * M), q.y + ny * (lo + x * M), q.z + z, face, sd, wk, 0, 0);
        }
        for (const e of p.e) { const st = stopped.get(l.id + '|' + s.nd.id + '|' + Math.round(e[1] * 10)); if (!st || st.w > 26 || st.t.at === 0) continue; const sv = st.t.sv, H = half(sv), pt = pitchOf(sv), f = pose(st.t, 0), fw = f.s, c0 = (f.ld - s.c) * 1000, sg = Math.sign((p.a + p.b) / 2 - e[0]) || Math.sign(-e[0]); // people getting off
          for (let k = 0; k < sv.cars * 5; k++) { const r = hash(k, sv.id * 7 + st.t.k), r2 = hash(k + 50, st.t.k), D = sv.metro ? DOOR_M : DOORS, g = (st.w - 1 - r * 7) * 1.35; if (g < 0 || g > 16) continue; const y0 = c0 + (H - (k % sv.cars + .5) * pt + D[r2 * 4 | 0]) * fw, out = Math.min(g, 1.6 + r2 * 1.4), go = Math.max(0, g - out), dir = r > .5 ? 1 : -1, y = y0 + go * dir, x = e[0] + sg * (out - .3), q = at(l, clamp(s.c + y * M, 0, l.len)); if (Math.abs(y) > h * 1000) continue; addP(q.x + q.ty * (lo + x * M), q.y - q.tx * (lo + x * M), q.z + z, Math.atan2(q.tx, q.ty) + (go > 0 ? (dir > 0 ? 0 : Math.PI) : sg * 1.5708), 5000 + k * 13 + st.t.k, 1); } }
      });
    } }
    loc.end(); met.end(); ppl.end();
  }
  return { group, update, pose, spot, at, half, pitchOf, laneOf, onLine, plats, PT, halfLen, ledText, stats: () => [loc.n, met.n, ppl.n, live.size] };
}
