// Real footprints, roads and trees, unpacked tile by tile around the camera. Biggest buildings come first in each tile, so distance simply draws fewer.
import * as THREE from 'three';
import { material, clamp, mix, hash } from './gfx.js';

const PASS = 'if(uPass>.5){ gl_FragColor=vec4(1.); return; }';
const wallMat = () => material(`attribute vec4 e,h; varying vec3 vN; varying vec4 vF; varying vec2 vS; void main(){ vec2 a=e.xy*.00025,b=e.zw*.00025,d=b-a; float L=length(d); vec2 t=d/max(L,1e-6); vec3 p=vec3(mix(a,b,position.x),h.y*.0001+mix(-.003,h.x*.0005,position.z)); vN=vec3(t.y,-t.x,0.); vF=vec4(position.x*L*1000.,mix(-3.,h.x*.5,position.z),L*1000.,h.x*.5); vS=vec2(h.z/32767.,h.w); gl_Position=place(p); }`,
  `varying vec3 vN; varying vec4 vF; varying vec2 vS;
  void main(){ ${PASS} float s=vS.x, H=vF.w, L=vF.z; vec3 base; float r2=fract(s*17.3), r3=fract(s*53.7), r4=fract(s*131.1);
    if(vS.y>.5){ vec3 c=vS.y>1.5?vec3(.62,.60,.57):vec3(.13,.13,.14); gl_FragColor=done(lit(c,vN,.9)); return; }
    bool low=H<7.5&&L<16.; bool glass=H>30.&&r2>.62;
    base=r2<.20?vec3(.86,.80,.66):r2<.40?vec3(.86,.85,.82):r2<.50?vec3(.82,.71,.54):r2<.60?vec3(.72,.75,.78):r2<.70?vec3(.82,.62,.52):r2<.78?vec3(.66,.77,.72):r2<.84?vec3(.66,.74,.84):r2<.89?vec3(.86,.70,.70):vec3(.89,.87,.82);
    if(low) base=mix(base,r3<.3?vec3(.48,.60,.68):r3<.55?vec3(.66,.52,.43):vec3(.62,.61,.58),.65); if(H>45.) base=mix(base,vec3(.84,.84,.83),.5);
    float fl=low?3.:3.15, nf=max(1.,floor(H/fl+.3)); float fh=H/nf; float bays=max(1.,floor(L/(low?3.2:3.0+r3*1.1))); float bw=L/bays; vec2 g=vec2(vF.x/bw,vF.y/fh), c=floor(g), f=fract(g); float px=max(fwidth(g.x),fwidth(g.y)); float far=smoothstep(.22,.7,px);
    float hs=h21(c+s*91.); float w,glz; float topband=step(H-1.,vF.y);
    float bal=step(.5,fract((c.x+floor(r4*4.))*.5))*step(.35,r3)*(1.-float(low));
    if(glass){ w=step(.05,f.x)*step(f.x,.95)*step(.10,f.y); base=vec3(.40,.44,.48); } else if(low) w=step(.28,f.x)*step(f.x,.70)*step(.36,f.y)*step(f.y,.74)*step(.35,hs); else w=mix(step(.24,f.x)*step(f.x,.76)*step(.30,f.y)*step(f.y,.78), step(.06,f.x)*step(f.x,.94)*step(.30,f.y)*step(f.y,.86), bal);
    w*=1.-topband*(1.-float(glass)); bool shop=c.y<.5&&H>9.&&r4>.35&&!glass; if(shop) w=step(.06,f.x)*step(f.x,.94)*step(f.y,.74);
    float avg=glass?.80:low?.12:mix(.26,.44,step(.35,r3)*.5); w=mix(w,avg,far)*step(0.,vF.y);
    float grime=vn(vec2(vF.x*.35+s*70.,vF.y*.05))*.5+vn(vec2(vF.x*1.7+s*9.,vF.y*.22))*.5; vec3 wall=base*(1.-.24*grime*(glass?.2:1.)); 
    float slab=smoothstep(.09,.05,abs(f.y-.03))*(1.-far)*(1.-float(low)); wall*=1.-.22*slab; if(bal>.5&&!shop){ float rail=step(.02,f.y)*step(f.y,.32)*(1.-far); wall=mix(wall,wall*1.10,rail); }
    vec3 pane=glass?mix(vec3(.24,.34,.42),vec3(.42,.55,.63),hs*.5+.25):mix(vec3(.17,.20,.22),vec3(.34,.36,.36),hs*.7); if(bal>.5&&!shop) pane=mix(pane,wall*.42,.5); if(shop) pane=hs<.25?vec3(.55,.20,.16):hs<.5?vec3(.20,.34,.50):hs<.75?vec3(.58,.50,.30):vec3(.28,.28,.27);
    vec3 col=mix(wall,pane,w); float ao=mix(.42,1.,smoothstep(-1.,11.,vF.y)); col*=mix(.86,1.,smoothstep(0.,.35,min(vF.x,L-vF.x))); if(!glass&&!shop) col*=1.-.5*(1.-far)*w*smoothstep(.62,.86,f.y); vec3 l=lit(col,vN,ao);
    if(glass||w>.5){ float fr=pow(1.-abs(dot(normalize(vN),normalize(vWp-cameraPosition))),3.); vec3 rd=reflect(normalize(vWp-cameraPosition),normalize(vN)); vec3 sk=mix(uFog*.95,uSky*1.5,smoothstep(-.05,.6,rd.z)); l+=w*(1.-uNight)*(sk*(glass?.30+fr*.6:.05+fr*.4)+uSunC*(glass?.55:.22)*pow(max(dot(rd,uSun),0.),glass?40.:24.)); }
    float on=shop?step(.25,hs):step(glass?.52:.50,fract(hs*7.7+s)); on=mix(on,.46,far); vec3 lamp=fract(hs*31.)>.72?vec3(.55,.68,.85):vec3(.95,.52,.20); l+=w*on*lamp*uNight*(shop?1.:.24+.75*fract(hs*13.))*(low?.7:1.); 
    gl_FragColor=done(l); }`, { side: THREE.DoubleSide });
const roofMat = () => material(`attribute vec4 q; varying vec2 vS; varying vec2 vL; void main(){ vec3 p=vec3(q.xy*.00025,q.z*.0001); vL=q.xy*.25; float k=q.w; vS=vec2(fract(k/4096.),floor(k/4096.)); gl_Position=place(p); }`,
  `varying vec2 vS; varying vec2 vL; void main(){ ${PASS} float s=vS.x, r=fract(s*37.7), r2=fract(s*91.3); vec3 c; float st=vS.y;
    if(st>2.5) c=vec3(.17,.17,.18); else if(st>.5&&st<1.5){ c=r<.20?vec3(.24,.42,.62):r<.32?vec3(.62,.38,.28):r<.55?vec3(.60,.62,.63):r<.75?vec3(.50,.46,.42):vec3(.68,.66,.62); c*=.90+.10*sin(dot(vL,vec2(cos(s*40.),sin(s*40.)))*7.)*step(vDist,.6); }
    else c=r<.45?vec3(.66,.64,.60):r<.7?vec3(.58,.56,.53):r<.82?vec3(.74,.72,.68):r<.9?vec3(.56,.40,.34):vec3(.52,.58,.62);
    c*=.80+.34*vn(vL*.22+s*50.)*(.6+.4*vn(vL*1.3)); gl_FragColor=done(lit(c,vec3(0.,0.,1.),1.)); }`, { side: THREE.DoubleSide });
const roadMat = () => material(`attribute vec4 a; varying vec4 vA; void main(){ vA=a; vec4 p=place(position); p.z-=.0005*p.w; gl_Position=p; }`,
  `varying vec4 vA; void main(){ ${PASS} float x=vA.x, d=vA.y*1000., w=vA.z, c=vA.w; float m=abs(x)*w*.5; vec3 col=mix(vec3(.33,.33,.34),vec3(.41,.40,.385),step(4.5,c)); col*=.86+.22*vn(vWp.xy*260.)*.5+.12*vn(vWp.xy*1900.);
    float fw=fwidth(m); float walk=smoothstep(w*.5-1.1-fw,w*.5-1.1+fw,m)*step(c,4.5); col=mix(col,vec3(.60,.57,.52),walk); float line=(1.-smoothstep(.07,.07+fw,abs(m-(w>13.?0.25:0.))))*(w>13.?1.:step(.5,fract(d/9.))); float lane=w>13.?(1.-smoothstep(.06,.06+fw,abs(m-w*.25)))*step(.6,fract(d/9.)):0.; col=mix(col,vec3(.86,.85,.80),max(line,lane)*step(c,4.5)*(1.-smoothstep(.15,.6,fw)));
    vec3 l=lit(col,vec3(0.,0.,1.),1.); float pd=c>4.5?46.:32.; float q=(fract(d/pd)-.5)*pd; float r=length(vec2(q,(abs(x)-.8)*w*.5)); float near=exp(-r*r/60.)*1.0; float fz=smoothstep(3.,14.,fwidth(d)); vec3 lampc=c>4.5?vec3(1.,.55,.22):vec3(1.,.62,.28); l+=lampc*uNight*(mix(near,.30,fz)*.38+.05)*(c>4.5?.5:1.); gl_FragColor=done(l); }`, { side: THREE.DoubleSide });
const treeMat = () => material(`attribute vec4 q; varying vec3 vN; varying float vR,vZ; void main(){ float r=fract(q.w*.0137), s=(.0026+.0032*r)*1.05; float a=q.w; vec3 b=position; b*=1.+.22*sin(b.x*5.+a)*cos(b.y*6.+a*1.7); vZ=position.z; vec2 rt=vec2(cos(a),sin(a)); b.xy=mat2(rt.x,rt.y,-rt.y,rt.x)*b.xy; vN=normalize(b*vec3(1.,1.,1.2)); vR=r; vec3 p=vec3(q.xy*.00025,q.z*.0001)+vec3(b.xy*s,(b.z*.82+1.15)*s); gl_Position=place(p); }`,
  `varying vec3 vN; varying float vR,vZ; void main(){ ${PASS} vec3 c=mix(vec3(.17,.28,.12),vec3(.33,.41,.18),vR); if(vR>.985) c=vec3(.62,.28,.14); float lf=vn(vN.xy*4.+vR*30.+vN.z*3.)*.6+vn(vN.xy*13.+vN.z*11.+vR*70.)*.4; c*=.62+.72*lf; c=mix(c,c*vec3(1.35,1.28,.95),smoothstep(.1,.95,vZ)*.55); gl_FragColor=done(lit(c,normalize(vN),mix(.45,1.,vZ*.5+.5))+lin(c)*uNight*.02); }`);
const carMat = () => material(`attribute vec4 a,b; attribute float part; varying vec3 vN; varying vec3 vC; varying float vE; uniform float uTime; float hh(float x){ return fract(sin(x*91.7)*4375.5); }
  void main(){ vec2 A=a.xy*.00025,B=b.xy*.00025,d=B-A; float L=length(d); vec2 t=d/L; float k=b.w, r=hh(k), r2=hh(k+3.), v=mix(.0045,.0105,r2); float u=fract(uTime*v/L+r); float ed=smoothstep(0.,.05,u)*smoothstep(1.,.95,u);
    float ty=hh(k+7.); vec3 s=ty>.95?vec3(2.5,10.5,3.1):ty>.70?vec3(1.3,2.6,1.7):vec3(1.72,4.1,1.45); vec3 c=ty>.95?vec3(.72,.10,.09):ty>.70?(part>.5?vec3(.86,.70,.10):vec3(.10,.10,.09)):r<.22?(part>.5?vec3(.90,.72,.10):vec3(.07,.07,.07)):r<.5?vec3(.86,.86,.85):r<.66?vec3(.55,.57,.60):r<.76?vec3(.16,.18,.22):r<.86?vec3(.55,.12,.10):vec3(.24,.32,.45);
    vec3 q=position; if(ty>.95&&part>.5) q.xy*=vec2(1.1,1.5); vec2 n=vec2(t.y,-t.x); vC=c; if(part<.5&&normal.y>.5) vE=1.; else if(part<.5&&normal.y<-.5) vE=-1.; else vE=part>.5&&abs(normal.z)<.5?2.:0.; vN=vec3(n*normal.x+t*normal.y,normal.z);
    vec3 p=vec3(mix(A,B,u)+n*(-b.z*.001)+(n*q.x*s.x+t*q.y*s.y)*.001*ed,(mix(a.z,a.w,u)*.0001)+(q.z*s.z*ed+.3)*.001); gl_Position=place(p); }`,
  `varying vec3 vN; varying vec3 vC; varying float vE; void main(){ ${PASS} vec3 c=vE>1.5?vec3(.12,.14,.16):vC; vec3 l=lit(c,vN,.9); if(vE>.5&&vE<1.5) l+=vec3(1.,.93,.75)*uNight*1.3; if(vE<-.5) l+=vec3(1.,.06,.03)*uNight*.8; gl_FragColor=done(l); }`);

export async function loadCity(b64, meta, height, busy) {
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const D = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const group = new THREE.Group(), TS = meta.ts, M = { wall: wallMat(), roof: roofMat(), road: roadMat(), tree: treeMat(), car: carMat() };
  const tiles = meta.tiles.map(([i, j, o, n]) => ({ x: i * TS, y: j * TS, cx: (i + .5) * TS, cy: (j + .5) * TS, o, n, on: null }));
  const quad = { p: new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1]), 3), i: new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 2, 1, 3]), 1) };
  const ico = new THREE.IcosahedronGeometry(1, 1), ico0 = new THREE.IcosahedronGeometry(1, 0);
  const car = (() => { const a = new THREE.BoxGeometry(1, 1, .55).translate(0, 0, .28), b = new THREE.BoxGeometry(.88, .56, .45).translate(0, -.04, .78), n = a.attributes.position.count, P = new Float32Array(n * 6), N = new Float32Array(n * 6), Q = new Float32Array(n * 2), I = [...a.index.array, ...[...b.index.array].map(q => q + n)]; P.set(a.attributes.position.array); P.set(b.attributes.position.array, n * 3); N.set(a.attributes.normal.array); N.set(b.attributes.normal.array, n * 3); Q.fill(1, n); return { P: new THREE.BufferAttribute(P, 3), N: new THREE.BufferAttribute(N, 3), Q: new THREE.BufferAttribute(Q, 1), I: new THREE.BufferAttribute(new Uint16Array(I), 1) }; })();
  // flyovers: height above ground of a main road at a point, from the list of places where roads cross tracks
  const XG = new Map(), xk = (i, j) => i * 4096 + j; for (const c of meta.x || []) { const i = Math.floor(c[0] / .2), j = Math.floor(c[1] / .2); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const k = xk(i + a, j + b); let q = XG.get(k); if (!q) XG.set(k, q = []); q.push(c); } }
  const lift = (x, y, tx, ty) => { const q = XG.get(xk(Math.floor(x / .2), Math.floor(y / .2))); let m = 0; if (q) for (const [cx, cy, dx, dy] of q) { if (Math.abs(tx * dx + ty * dy) < .8) continue; const rx = x - cx, ry = y - cy, al = Math.abs(rx * dx + ry * dy); if (Math.abs(rx * dy - ry * dx) > .012 + al * .16) continue; const u = clamp((.17 - al) / .135, 0, 1); m = Math.max(m, u * u * (3 - 2 * u)); } return m * .0092; };
  let P = 0; const vi = () => { let r = 0, s = 0, b; do { b = D[P++]; r |= (b & 127) << s; s += 7; } while (b > 127); return r; }, zz = () => { const q = vi(); return q & 1 ? -(q + 1) / 2 : q / 2; };
  const sphere = (g, t) => { g.boundingSphere = new THREE.Sphere(new THREE.Vector3(TS / 2, TS / 2, .1), TS * .95); return g; };
  const mesh = (g, m, t, cast, ord) => { const o = new THREE.Mesh(g, m); o.position.set(t.x, t.y, 0); if (cast) o.layers.enable(1); o.renderOrder = ord; group.add(o); return o; };

  function build(t) {
    P = t.o; const nb = vi(), E = [], R = [], imp = new Float32Array(nb), eN = new Uint32Array(nb + 1), rN = new Uint32Array(nb + 1), extra = [];
    const poly = (xs, ys, h, z0, seed, kind) => {
      const n = xs.length; for (let i = 0; i < n; i++) { const j = (i + 1) % n; E.push(xs[i], ys[i], xs[j], ys[j], h, z0, seed * 32767 | 0, kind); }
      const zt = z0 + h * 5, style = kind ? (kind === 1 ? 3 : 0) : h < 15 ? 1 : 0, k = (style * 4096 + (seed * 4000 | 0)) | 0, tri = (a, b, c) => R.push(xs[a], ys[a], zt, k, xs[b], ys[b], zt, k, xs[c], ys[c], zt, k);
      if (n === 3) tri(0, 1, 2); else if (n === 4) { const cr = (a, b, c) => (xs[b] - xs[a]) * (ys[c] - ys[a]) - (ys[b] - ys[a]) * (xs[c] - xs[a]); if (cr(0, 1, 2) > 0 && cr(0, 2, 3) > 0) { tri(0, 1, 2); tri(0, 2, 3); } else { tri(1, 2, 3); tri(1, 3, 0); } }
      else for (const f of THREE.ShapeUtils.triangulateShape(xs.map((x, i) => new THREE.Vector2(x, ys[i])), [])) tri(f[0], f[1], f[2]);
    };
    for (let q = 0; q < nb; q++) {
      const n = vi(), h = vi(), xs = [], ys = []; let x = 0, y = 0, cx = 0, cy = 0, a = 0; for (let i = 0; i < n; i++) { x += zz(); y += zz(); xs.push(x); ys.push(y); cx += x / n; cy += y / n; } for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += xs[i] * ys[j] - xs[j] * ys[i]; }
      a = Math.abs(a) / 32; const seed = hash(x + t.o, y), z0 = height(t.x + cx * .00025, t.y + cy * .00025) * 10000 | 0;
      imp[q] = Math.max(Math.sqrt(a), h * .45); poly(xs, ys, h, z0, seed, 0); eN[q + 1] = E.length / 8; rN[q + 1] = R.length / 4;
      if (h > 16 && a > 90 && n < 9) extra.push([cx, cy, h, z0, seed, xs[1] - xs[0], ys[1] - ys[0], a]);
    }
    const eB = E.length / 8, rB = R.length / 4;
    for (const [cx, cy, h, z0, s, dx, dy, a] of extra) { const L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, S = Math.sqrt(a) * 4; for (let k = 0; k < (a > 250 ? 3 : 2); k++) { const r = hash(s * 1e6, k), o = (k - .8) * S * .17, w = k ? 4 : 8, q = (r - .5) * S * .22, X = cx + ux * o - uy * q, Y = cy + uy * o + ux * q; poly([X - ux * w + uy * w, X + ux * w + uy * w, X + ux * w - uy * w, X - ux * w - uy * w], [Y - uy * w - ux * w, Y + uy * w - ux * w, Y + uy * w + ux * w, Y - uy * w + ux * w], k ? 4 : 6, z0 + h * 5, s, k && r > .3 ? 1 : 2); } }
    t.imp = imp; t.eN = eN; t.rN = rN; t.eA = E.length / 8; t.rA = R.length / 4;
    const flush = RW => { if (E.length || RW.length) {
      t.eR = RW.length / 8; for (const v of RW) E.push(v); const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', quad.p); g.index = quad.i; const ib = new THREE.InstancedInterleavedBuffer(Int16Array.from(E), 8); g.setAttribute('e', new THREE.InterleavedBufferAttribute(ib, 4, 0)); g.setAttribute('h', new THREE.InterleavedBufferAttribute(ib, 4, 4)); t.wall = mesh(sphere(g), M.wall, t, true, 3);
      const r = new THREE.BufferGeometry(); r.setAttribute('q', new THREE.BufferAttribute(Int16Array.from(R), 4)); r.setAttribute('position', r.attributes.q); t.roof = mesh(sphere(r), M.roof, t, true, 3);
    } };
    // roads
    const RW = [], ST = [], nr = vi(), rp = [], ra = [], ri = [], ca = [], cb = [];
    for (let q = 0; q < nr; q++) {
      const c = vi(), w = vi() / 2, n = vi(); let x = 0, y = 0, d = 0; const pts = []; for (let i = 0; i < n; i++) { x += zz(); y += zz(); const X = x * .00025, Y = y * .00025; if (i) { const p = pts[pts.length - 1], L = Math.hypot(X - p[0], Y - p[1]), near = c < 5 && XG.has(xk(Math.floor((t.x + X) / .2), Math.floor((t.y + Y) / .2))), m = Math.ceil(L / (near ? .031 : .06)); for (let k = 1; k <= m; k++) pts.push([p[0] + (X - p[0]) * k / m, p[1] + (Y - p[1]) * k / m]); } else pts.push([X, Y]); }
      const b0 = rp.length / 3; let px = 0, py = 0; const up = pts.map(() => 0), zs = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; if (c < 5) up[i] = lift(t.x + p[0], t.y + p[1], (b[0] - a[0]) / L, (b[1] - a[1]) / L); return height(t.x + p[0], t.y + p[1]) + up[i]; });
      for (let i = 1; i < pts.length; i++) if (up[i] > .0004 || up[i - 1] > .0004) { const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / L * w * .0005, ny = -(b[0] - a[0]) / L * w * .0005; for (let k = 0; k < 3; k++) for (const s of [-1, 1]) { const f = k / 3, g = (k + 1) / 3, zt = mix(zs[i - 1], zs[i], (f + g) / 2), [x0, y0, x1, y1] = [mix(a[0], b[0], f) + nx * s, mix(a[1], b[1], f) + ny * s, mix(a[0], b[0], g) + nx * s, mix(a[1], b[1], g) + ny * s]; RW.push(x0 * 4000, y0 * 4000, x1 * 4000, y1 * 4000, 2, (zt + .0012) * 1e4, 9000, 2); } } // parapets
      if (c > 2 && w < 14) { let q2 = 0; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L; for (let s = q2; s < L; s += .0085) { const X = a[0] + ux * s, Y = a[1] + uy * s, r = hash(X * 9e4, Y * 9e4), sd = r > .5 ? 1 : -1; q2 = s + .0085 - L; if (r * 7 % 1 > .62 || up[i] > .0003 || busy(t.x + X, t.y + Y)) continue; const o = (w * .5 + (c < 5 ? -.6 : 1.1)) * .001 * sd; ST.push((X + uy * o) * 4000, (Y - ux * o) * 4000, zs[i] * 1e4, r * 32000); } q2 = Math.max(0, q2); } }
      pts.forEach((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let tx = b[0] - a[0], ty = b[1] - a[1]; const L = Math.hypot(tx, ty) || 1; tx /= L; ty /= L; if (i) d += Math.hypot(p[0] - px, p[1] - py); [px, py] = p; for (const s of [-1, 1]) { rp.push(p[0] + ty * s * w * .0005, p[1] - tx * s * w * .0005, zs[i] + .0004 + (5 - c) * .00006); ra.push(s, d, w, c); } if (i) { const k = b0 + i * 2; ri.push(k - 2, k - 1, k, k, k - 1, k + 1); } });
      for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < .03) continue; const m = c < 5 ? L / .018 * (c < 3 ? 1.1 : .8) : L / .08; for (let k = 0; k < m; k++) { const s = k & 1, f = s ? a : b, g = s ? b : a, zf = s ? zs[i - 1] : zs[i], zg = s ? zs[i] : zs[i - 1], ln = c < 5 && w > 12 ? w * (k & 2 ? .14 : .36) : w * .2; ca.push(f[0] * 4000, f[1] * 4000, zf * 1e4 + 4, zg * 1e4 + 4); cb.push(g[0] * 4000, g[1] * 4000, ln, k * 7 + i * 13 + q * 31 & 4095); } }
    }
    if (ri.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); g.setAttribute('a', new THREE.Float32BufferAttribute(ra, 4)); g.setIndex(ri); t.road = mesh(sphere(g), M.road, t, false, 2); }
    if (ca.length) { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', car.P); g.setAttribute('normal', car.N); g.setAttribute('part', car.Q); g.index = car.I; g.setAttribute('a', new THREE.InstancedBufferAttribute(Float32Array.from(ca), 4)); g.setAttribute('b', new THREE.InstancedBufferAttribute(Float32Array.from(cb), 4)); t.car = mesh(sphere(g), M.car, t, false, 3); }
    flush(RW);
    // trees
    const n0 = vi(), nt = n0 + ST.length / 4; if (nt) { const A = new Int16Array(nt * 4); A.set(ST, n0 * 4); let x = 0, y = 0; for (let i = 0; i < n0; i++) { x += zz(); y += zz(); A.set([x, y, height(t.x + x * .00025, t.y + y * .00025) * 10000, hash(x, y) * 32000], i * 4); } const at = new THREE.InstancedBufferAttribute(A, 4); t.nt = nt; for (const [k, s] of [['tree', ico], ['bush', ico0]]) { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', s.attributes.position); if (s.index) g.index = s.index; g.setAttribute('q', at); t[k] = mesh(sphere(g), M.tree, t, true, 3); } }
    t.on = performance.now();
  }
  function drop(t) { for (const k of ['wall', 'roof', 'road', 'car', 'tree', 'bush']) if (t[k]) { group.remove(t[k]); t[k].geometry.dispose(); t[k] = null; } t.on = null; }
  const upto = (imp, v) => { let lo = 0, hi = imp.length; while (lo < hi) { const m = (lo + hi) >> 1; imp[m] >= v ? lo = m + 1 : hi = m; } return lo; };
  let live = 0;
  function update(cam, focus, dist, pxk, budget = 7) { // pxk: km per pixel at 1 km
    const p = cam.position, reach = clamp(5 + dist * 1.9, 6, 34), t0 = performance.now(); const want = []; group.visible = dist < 46; if (!group.visible) return;
    for (const t of tiles) {
      const dc = Math.hypot(t.cx - p.x, t.cy - p.y), df = Math.hypot(t.cx - focus.x, t.cy - focus.y), d = Math.max(.05, Math.hypot(Math.max(0, dc - TS * .7), p.z)); t.d = d;
      if (!t.on) { if (Math.min(dc, df * 1.3) < reach && t.n > 3) { t.w = Math.min(dc, df); want.push(t); } continue; }
      if (dc > reach * 1.7 + 8 && df > reach * 1.7 + 8) { drop(t); live--; continue; }
      const k = d * pxk * 1000, n = upto(t.imp, k * 1.5), all = n === t.imp.length && d < 1.6, far = d * pxk;
      if (t.wall) { t.wall.geometry.instanceCount = all ? t.eA + t.eR : t.eN[n]; t.roof.geometry.setDrawRange(0, all ? t.rA : t.rN[n]); const s = Math.min(1, (performance.now() - t.on) / 500), e = 1 - (1 - s) ** 3; t.wall.scale.z = t.roof.scale.z = Math.max(.02, e); t.wall.visible = t.roof.visible = n > 0; }
      if (t.road) t.road.visible = far < .012; if (t.car) t.car.visible = d < 1.5;
      if (t.tree) { t.tree.visible = d < .55; t.bush.visible = !t.tree.visible && d < 9; t.bush.geometry.instanceCount = t.nt * clamp(2.6 / d, .12, 1) | 0; t.tree.geometry.instanceCount = t.nt; }
    }
    want.sort((a, b) => a.w - b.w); for (const t of want) { build(t); live++; if (performance.now() - t0 > budget) break; }
    return want.length;
  }
  return { group, update, tiles, M };
}
