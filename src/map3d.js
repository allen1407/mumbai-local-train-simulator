import * as THREE from 'three';
import { lines, nodeList, pointAt, nodeLive, segLive, NOW_YEAR } from './sim.js';
import { U as GU, material, clamp, mix, smooth, setLight, stepLight, makeSky, makeShadows } from './gfx.js';
import { loadCity } from './city.js'; import { makeRail } from './rail3d.js';

const EXAG = 2.1, FOV = 34, rad = Math.PI / 180, NEAR = 2.4; // below NEAR km the true-scale railway replaces the map symbols
const KPP = `uniform float uK; float kpp(vec3 p){ return max(.0002,-(viewMatrix*vec4(p,1.)).z)*uK; }`;

export async function createMap(canvas, overlay, base, demUrl) {
  const [W, B, E, T] = base.box, CX = (W + E) / 2, CY = (B + T) / 2;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }), maxT = renderer.capabilities.maxTextureSize;
  renderer.autoClear = false; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.info.autoReset = false;
  const world = new THREE.Scene(), scene = new THREE.Scene(), trainScene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(FOV, 1, .1, 600); cam.up.set(0, 0, 1);
  const image = src => new Promise((ok, no) => { const q = new Image(); q.onload = () => ok(q); q.onerror = no; q.src = src; }); // not decode(): that waits for a paint

  // ---- relief
  const img = await image(demUrl), NX = img.width, NY = img.height, cv = document.createElement('canvas'); cv.width = NX; cv.height = NY;
  const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0);
  const px = cx.getImageData(0, 0, NX, NY).data; let H = new Float32Array(NX * NY); for (let i = 0; i < H.length; i++) H[i] = (px[i * 4] / 255) ** 2 * 1.4 * EXAG;
  for (let n = 0; n < 3; n++) { const S = H.slice(); for (let j = 1; j < NY - 1; j++) for (let i = 1; i < NX - 1; i++) { const k = j * NX + i, low = 1 - smooth(.03, .12, H[k]); if (low > 0) { let a = 0; for (const o of [-NX - 1, -NX, -NX + 1, -1, 0, 1, NX - 1, NX, NX + 1]) a += H[k + o]; S[k] = mix(H[k], a / 9, low); } } H = S; }
  const height = (x, y) => { // same triangles as the mesh, so nothing floats or sinks
    const u = clamp((x - W) / (E - W) * (NX - 1), 0, NX - 1.001), v = clamp((T - y) / (T - B) * (NY - 1), 0, NY - 1.001), i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * NX + i, b = H[k + NX], d = H[k + 1];
    if (f + g < 1) return H[k] + f * (d - H[k]) + g * (b - H[k]); const c = H[k + NX + 1]; return c + (1 - f) * (b - c) + (1 - g) * (d - c);
  };
  const HMAX = H.reduce((a, b) => Math.max(a, b), 0), STEPS = 24, hgt = new THREE.DataTexture(Uint16Array.from(H, v => THREE.DataUtils.toHalfFloat(v)), NX, NY, THREE.RedFormat, THREE.HalfFloatType); hgt.minFilter = hgt.magFilter = THREE.LinearFilter; hgt.needsUpdate = true;
  // map symbols are drawn over the city but must go behind hills: walk from the point to the camera and see if the ground gets in the way
  const HU = { uHgt: { value: hgt }, uHBox: { value: new THREE.Vector4(W, B, E, T) } }, SEEN = `uniform sampler2D uHgt; uniform vec4 uHBox; float seen(vec3 p){ vec3 d=cameraPosition-p; float e=d.z>1e-4?min(1.,(${HMAX.toFixed(3)}-p.z)/d.z):1., m=-1.; if(e<=0.) return 1.; for(int i=1;i<=${STEPS};i++){ float t=float(i)/${STEPS}.; vec3 q=p+d*(e*t*t); vec2 u=vec2(q.x-uHBox.x,uHBox.w-q.y)/(uHBox.zw-uHBox.xy); if(u.x<0.||u.y<0.||u.x>1.||u.y>1.) break; m=max(m,texture2D(uHgt,(u*vec2(${NX - 1}.,${NY - 1}.)+.5)/vec2(${NX}.,${NY}.)).r-q.z); } return 1.-smoothstep(.025,.06,m); }`;
  const behind = (x, y, z) => { const c = cam.position, dx = c.x - x, dy = c.y - y, dz = c.z - z, e = dz > 1e-4 ? Math.min(1, (HMAX - z) / dz) : 1; if (e <= 0) return false; for (let i = 1; i <= STEPS; i++) { const t = e * (i / STEPS) ** 2, X = x + dx * t, Y = y + dy * t; if (X < W || X > E || Y < B || Y > T) break; if (height(X, Y) - z - dz * t > .045) return true; } return false; };
  const dec = a => { const r = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; r.push([x / 1000, y / 1000]); } return r; };
  const paint = (w, polys) => {
    const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * (T - B) / (E - W)); const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff';
    for (const p of polys) { g.beginPath(); for (const r of p) { r.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo']((x - W) / (E - W) * c.width, (T - y) / (T - B) * c.height)); g.closePath(); } g.fill('evenodd'); }
    return c;
  };
  const texture = (src, cap) => { let q = src; if (src.width > Math.min(cap, maxT)) { const k = Math.min(cap, maxT) / src.width; q = document.createElement('canvas'); q.width = src.width * k; q.height = src.height * k; q.getContext('2d').drawImage(src, 0, 0, q.width, q.height); } const t = new THREE.Texture(q); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t; };
  const blank = new THREE.DataTexture(new Uint8Array([176, 170, 150, 255]), 1, 1); blank.needsUpdate = true; const phone = innerWidth < 760 || /Mobi|Android/.test(navigator.userAgent);

  const U = { ...GU, uK: { value: 1 }, uShow: { value: 1 } }, TU = { uMask: { value: texture(paint(Math.min(3072, maxT), base.land.map(p => p.map(dec))), 3072) }, uWide: { value: blank }, uCore: { value: blank }, uShore: { value: blank }, uHas: { value: 0 }, uBox: { value: new THREE.Vector4(W, B, E, T) }, uCB: { value: new THREE.Vector4(-30, -42, 14, 22) }, uZen: GU.uZen, uUrb: { value: 0 } };
  const tg = new THREE.PlaneGeometry(E - W, T - B, NX - 1, NY - 1); tg.translate(CX, CY, 0); { const p = tg.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, H[i]); tg.computeVertexNormals(); }
  const terrain = new THREE.Mesh(tg, material('varying vec3 vN; void main(){ vN=normal; gl_Position=place(position); }', `uniform sampler2D uMask,uWide,uCore,uShore; uniform float uHas; uniform vec4 uBox,uCB; uniform vec3 uZen; varying vec3 vN;
    void main(){ if(uPass>.5){ gl_FragColor=vec4(1.); return; } vec2 P=vWp.xy, a=(P-uBox.xy)/(uBox.zw-uBox.xy), b=(P-uCB.xy)/(uCB.zw-uCB.xy); vec2 e2=min(b,1.-b); float inC=smoothstep(0.,.02,min(e2.x,e2.y))*uHas; vec3 vd=(cameraPosition-vWp)/vDist; float fp=length(fwidth(P));
      float m=mix(texture2D(uMask,a).r,texture2D(uShore,b).r,step(.001,inC)); float aa=max(fwidth(m)*.7,.04); float land=smoothstep(.5-aa,.5+aa,m); vec3 s=mix(texture2D(uWide,a).rgb,texture2D(uCore,b).rgb,inC);
      float gr=smoothstep(.0,.10,s.g-max(s.r,s.b*.98)); s=mix(s,vec3(s.r*1.05,s.g*1.10,s.b*.70),clamp((s.g-s.r)*7.,0.,1.)*land); s=mix(vec3(dot(s,vec3(.3,.6,.1))),s,1.12);
      float nr=1.-smoothstep(.0008,.006,fp); mat2 rt=mat2(.8,.6,-.6,.8); vec2 P1=rt*P,P2=rt*P1; float d1=vn(P1*95.),d2=vn(P2*410.)*.6+vn(P1*770.)*.4,d3=vn(P2*2300.)*.5+vn(P1*4100.)*.5; s*=1.+((d1-.5)*.22+(d2-.5)*.18*(1.-smoothstep(.0004,.0025,fp))+(d3-.5)*.20*(1.-smoothstep(.0001,.0005,fp)))*nr;
      float hill=max(1.-smoothstep(.93,.985,normalize(vN).z),smoothstep(.07,.18,vWp.z)); s=mix(s,mix(s*vec3(.92,1.,.86),vec3(.17,.24,.11),smoothstep(.48,.68,vn(P1*60.)*.55+vn(P2*210.)*.45)*.6),hill*inC*land*(1.-smoothstep(.004,.02,fp))); float pav=(1.-hill)*nr*inC*clamp(1.-(s.g-s.r)*14.-.25,0.,1.)*smoothstep(.90,.50,s.r); s=mix(s,vec3(.44,.425,.395)*(.82+.36*d2),pav*.62); { float close=1.-smoothstep(.0006,.0045,fp); vec2 pq=rt*P*21.+vec2(vn(P*9.),vn(P*9.+7.))*.9, pc=floor(pq), pf=fract(pq); float ph=h21(pc+3.); vec3 pc3=ph<.34?vec3(.46,.45,.43):ph<.58?vec3(.53,.49,.42):ph<.80?vec3(.33,.40,.22):vec3(.50,.43,.35); float pe=min(min(pf.x,1.-pf.x),min(pf.y,1.-pf.y)); pc3*=.80+.40*d2; pc3=mix(pc3*.72,pc3,smoothstep(.0,.05,pe)); s=mix(s,pc3,(1.-hill)*close*inC*land*clamp(1.-(s.g-s.r)*16.,0.,1.)*.66); }
      { float cl=(1.-smoothstep(.002,.012,fp))*(uHas-inC)*land; vec2 fq=mat2(.94,.34,-.34,.94)*P*8.5+vec2(vn(P*5.),vn(P*5.+9.))*.8; fq.x*=.6; vec2 fc=floor(fq), ff=fract(fq); float fh=h21(fc+11.), fe=min(min(ff.x,1.-ff.x)*1.6,min(ff.y,1.-ff.y)); float flat2=smoothstep(.93,.985,normalize(vN).z); vec3 fld=s*(.80+.42*fh)*mix(vec3(1.),fh>.55?vec3(1.10,1.04,.80):vec3(.86,1.08,.84),.8); fld=mix(vec3(.15,.21,.10),fld,smoothstep(.015,.07,fe+.05*(vn(P*160.)-.5))); fld*=.90+.20*sin(fq.y*70.)*(1.-smoothstep(.0002,.0012,fp))*step(.4,fh)+.12*(d3-.5); vec3 scr=mix(s,vec3(.17,.24,.11),smoothstep(.50,.68,vn(P1*60.)*.55+vn(P2*210.)*.45)*.75); s=mix(s,mix(scr,fld,flat2),cl*.85); }
      vec3 L=lit(s*1.06,normalize(vN*vec3(1.35,1.35,1.)),1.);
      float urb=(1.-clamp((s.g-s.r)*9.+.25,0.,1.)); vec2 gq=P*26.; float gl=step(.62,h21(floor(gq)))*smoothstep(.42,.0,length(fract(gq)-.5)); L+=vec3(1.,.62,.28)*uNight*land*urb*inC*(.035+.30*gl*smoothstep(.004,.02,fp));
      vec3 wc=mix(s*vec3(.66,.90,1.02),vec3(.10,.33,.40),max(.52,1.-smoothstep(.0,.13,min(a.x,a.y+step(-10.,P.x)))))*(.92+.16*vn(P*.7)); wc=mix(wc,vec3(.36,.52,.47),smoothstep(.26,.5,m)*.45); vec2 w1=vec2(vn(P*22.+uTime*.10),vn(P*22.+40.-uTime*.09))-.5, w2=vec2(vn(P*170.+uTime*.5),vn(P*170.-uTime*.45))-.5, w3=vec2(vn(P*900.+uTime*1.3),vn(P*900.-uTime*1.2))-.5; vec3 wn=normalize(vec3(w1*.10*(1.-smoothstep(.01,.05,fp))+w2*.16*(1.-smoothstep(.001,.006,fp))+w3*.16*(1.-smoothstep(.0002,.0012,fp)),1.));
      float fr=pow(1.-max(dot(wn,vd),0.),4.)*.85; vec3 rd=reflect(-vd,wn); vec3 sea=lin(wc)*(uSky*.55+uSunC*max(uSun.z,0.)*.36*shadow(1.)); sea=mix(sea,mix(uFog,uZen,smoothstep(0.,.6,rd.z)),.04+.62*fr); sea+=uSunC*pow(max(dot(rd,uSun),0.),mix(220.,60.,smoothstep(.001,.03,fp)))*mix(.9,.22,smoothstep(.001,.03,fp));
      { float fo=smoothstep(.36,.49,m)*(1.-smoothstep(.49,.54,m))*smoothstep(.35,.7,vn(P*34.+uTime*.22)*.6+vn(P*120.-uTime*.4)*.4)*(1.-smoothstep(.008,.03,fp)); sea=mix(sea,uSunC*.30+uSky*.45,fo*.5); } float sh=smoothstep(.5,.62,m)*(1.-smoothstep(.62,.9,m)); L=mix(L,lit(vec3(.72,.66,.54),vec3(0.,0.,1.),1.),sh*.5*(1.-smoothstep(.01,.04,fp)));
      vec3 c=mix(sea,L,land); float ed=min(min(a.x,1.-a.x),min(a.y,1.-a.y)*1.45); c=mix(uFog,c,max(smoothstep(.0,.06,ed),(1.-land)*smoothstep(-6.,-20.,P.x))); gl_FragColor=done(c); }`, { uniforms: TU }));
  const deep = [[W - 240, B - 200, W, T + 200], [W, B - 200, -6, B]].map(([a, b, c, d]) => { const g = new THREE.PlaneGeometry(c - a, d - b, Math.ceil((c - a) / 10), Math.ceil((d - b) / 10)); g.translate((a + c) / 2, (b + d) / 2, 0); const o = new THREE.Mesh(g, terrain.material); o.frustumCulled = false; return o; }); terrain.renderOrder = 0; terrain.frustumCulled = false; const sky = makeSky(), shadows = makeShadows(renderer, phone ? 1536 : 2048); world.add(sky, terrain, ...deep);
  const TK = .02, onTrack = new Set(), tkey = (x, y) => Math.floor(x / TK) * 100003 + Math.floor(y / TK), busy = (x, y) => onTrack.has(tkey(x, y)); for (const l of lines.values()) if (l.sec.some(s => s[2] !== 'plan')) for (let i = 0; i < l.rs.n; i++) { const a = Math.max(0, i - 1), b = Math.min(l.rs.n - 1, i + 1), dx = l.rs.xs[b] - l.rs.xs[a], dy = l.rs.ys[b] - l.rs.ys[a], L = Math.hypot(dx, dy) || 1, R = l.kind === 'sub' ? 1 : 0; for (const f of [0, .5]) for (let k = -R; k <= R; k++) { const o = (l.lane || 0) * .036 + k * .018; onTrack.add(tkey(l.rs.xs[i] + dx * f * .5 + dy / L * o, l.rs.ys[i] + dy * f * .5 - dx / L * o)); } }
  const rail = makeRail(height); world.add(rail.group); let city = null;

  // ---- railway ribbons
  const vs = `attribute vec2 nrm; attribute float side,dist; uniform float uHalf,uKm,uLane,uGrow; varying float vS,vD,vK,vSeen; ${KPP} ${SEEN}
    void main(){ float k=kpp(position); vK=k; float hw=max(uHalf*k,uKm); vec3 p=position; p.xy+=nrm*(side*(hw+uGrow*k)+uLane*max(k*3.6,.036)); vS=side; vD=dist; vSeen=seen(position); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;
  const fs = `precision highp float; uniform vec3 uCol,uIn; uniform float uMode,uAlpha,uDash,uNight,uSub,uShow; varying float vS,vD,vK,vSeen;
    void main(){ float a=uAlpha; vec3 c=uCol; float f=fract(vD/uDash);
      if(uMode>2.5){ if(f>.34) discard; } else if(uMode>1.5){ if(f>.62) discard; c=mix(c,uIn,step(abs(vS),.30)*.85); }
      else if(uMode>.5){ c=mix(c,uIn,step(abs(vS),.26)*.9); if(uMode>1.2&&f>.5&&abs(vS)<.26) c=uCol; }
      gl_FragColor=vec4(c,a*uShow*vSeen); }`;
  const ribbons = [];
  const ribbon = (l, d0, d1) => {
    const n = Math.max(2, Math.ceil((d1 - d0) / .05) + 1), pos = [], nr = [], sd = [], ds = [], ix = [];
    for (let i = 0; i < n; i++) {
      const d = d0 + (d1 - d0) * i / (n - 1), p = pointAt(l.rs, d), a = pointAt(l.rs, Math.max(0, d - .14)), b = pointAt(l.rs, Math.min(l.len, d + .14));
      let tx = b.x - a.x, ty = b.y - a.y; const L = Math.hypot(tx, ty) || 1; tx /= L; ty /= L; const z = height(p.x, p.y) + .01;
      for (const s of [-1, 1]) { pos.push(p.x, p.y, z); nr.push(ty, -tx); sd.push(s); ds.push(d); }
      if (i) { const k = i * 2; ix.push(k - 2, k - 1, k, k, k - 1, k + 1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('nrm', new THREE.Float32BufferAttribute(nr, 2)); g.setAttribute('side', new THREE.Float32BufferAttribute(sd, 1)); g.setAttribute('dist', new THREE.Float32BufferAttribute(ds, 1)); g.setIndex(ix); return g;
  };
  const mat = (col, half, km, lane, grow) => new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...HU, uK: U.uK, uCol: { value: new THREE.Color(col) }, uIn: { value: new THREE.Color('#fff') }, uHalf: { value: half }, uKm: { value: km }, uLane: { value: lane }, uGrow: { value: grow }, uMode: { value: 0 }, uAlpha: { value: 1 }, uDash: { value: 1 }, uNight: U.uNight, uShow: U.uShow, uSub: { value: 1 } } });
  for (const l of lines.values()) for (const s of l.sec) {
    const g = ribbon(l, l.stops[s[0]].d, l.stops[s[1]].d), sub = l.kind === 'sub', half = sub ? 2.5 : 1.9, km = sub ? .0165 : .0095;
    const m = mat(l.color, half, km, l.lane, 0), c = mat('#fff', half, km, l.lane, 1.3), a = new THREE.Mesh(g, m), b = new THREE.Mesh(g, c);
    m.uniforms.uSub.value = sub ? 1 : 0; a.renderOrder = sub ? 6 : 4; b.renderOrder = sub ? 5 : 3; a.frustumCulled = b.frustumCulled = false; scene.add(b, a); ribbons.push({ l, s, a, b, m, c });
  }
  // selected journey
  let trip = null; const tripGroup = new THREE.Group(); scene.add(tripGroup);

  // ---- stations
  const N = nodeList.length, stPos = new Float32Array(N * 3), stCol = new Float32Array(N * 4), stSize = new Float32Array(N), stRing = new Float32Array(N * 3);
  nodeList.forEach((n, i) => { n.z = height(n.x, n.y) + .012; stPos.set([n.x, n.y, n.z], i * 3); n.ix = i; });
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(stPos, 3)); sg.setAttribute('col', new THREE.BufferAttribute(stCol, 4)); sg.setAttribute('ring', new THREE.BufferAttribute(stRing, 3)); sg.setAttribute('size', new THREE.BufferAttribute(stSize, 1));
  const ptMat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { ...HU, uDpr: { value: 1 }, uShow: U.uShow }, vertexShader: `${SEEN} attribute vec4 col; attribute vec3 ring; attribute float size; uniform float uDpr; varying vec4 vC; varying vec3 vR; varying float vZ; void main(){ vC=col; vC.a*=seen(position); vR=ring; vZ=size*uDpr; gl_PointSize=vZ; gl_Position=size<.5?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(position,1.); }`,
    fragmentShader: `precision highp float; uniform float uShow; varying vec4 vC; varying vec3 vR; varying float vZ; void main(){ float r=length(gl_PointCoord-.5)*2., e=2.4/vZ; float a=1.-smoothstep(1.-e,1.,r); float w=min(.42,4.4/vZ); vec3 c=mix(vC.rgb,vR,smoothstep(1.-w-e,1.-w,r)); gl_FragColor=vec4(c,a*vC.a*uShow); }` });
  const stations = new THREE.Points(sg, ptMat); stations.frustumCulled = false; stations.renderOrder = 8; scene.add(stations);

  // ---- trains: one instanced box, stretched to stay visible from far away
  const MAX = 9000, box = new THREE.BoxGeometry(1, 1, 1), ig = new THREE.InstancedBufferGeometry(); ig.index = box.index; ig.setAttribute('position', box.attributes.position); ig.setAttribute('normal', box.attributes.normal);
  const iP = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3), iD = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4), iC = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4), iO = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
  for (const a of [iP, iD, iC, iO]) a.setUsage(THREE.DynamicDrawUsage);
  ig.setAttribute('iP', iP); ig.setAttribute('iD', iD); ig.setAttribute('iC', iC); ig.setAttribute('iO', iO);
  const tm = new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { uK: U.uK, uNight: U.uNight, uSun: U.uSun },
    vertexShader: `attribute vec3 iP; attribute vec4 iD,iC; attribute float iO; uniform float uNight; varying vec3 vL,vN; varying vec4 vC; varying float vLen,vK,vW; ${KPP}
      void main(){ float k=kpp(iP); float w=max(4.6*k*iC.a,.0068), h=max(2.6*k*iC.a,.0066); vK=k; vW=w; vec2 t=iD.xy, n=vec2(t.y,-t.x);
        vec3 q=position; vec3 p=iP; p.xy+=t*q.x*iD.z+n*(q.y*w*1.0+iO*max(k*3.6,.036)+iD.w*max(k*.9,.0062)); p.z+=(q.z+.5)*h+.001;
        vL=vec3(q.x*iD.z/max(h,.001),q.y,q.z); vLen=iD.z/max(h,.001); vN=vec3(t*normal.x+n*normal.y,normal.z); vC=iC; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
    fragmentShader: `precision highp float; uniform float uNight; uniform vec3 uSun; varying vec3 vL,vN; varying vec4 vC; varying float vLen,vK,vW;
      void main(){ vec3 roof=mix(vec3(.97),vec3(.90,.93,.96),uNight); float up=step(.5,vN.z); float band=step(.02,vL.z)*step(vL.z,.30)*(1.-up); float win=band*step(.22,fract(vL.x*1.6));
        vec3 body=mix(vec3(.96,.96,.94),vC.rgb,step(vL.z,.02)); vec3 c=mix(body,vC.rgb,up*step(.24,abs(vL.y))); c=mix(c,roof,up*step(abs(vL.y),.30)); float key=smoothstep(.0016,.0034,vK); c=mix(c,mix(roof,vC.rgb*.42,step(.5-1.15*vK/vW,abs(vL.y))),key*up);
        float s=.62+.38*max(0.,dot(normalize(vN),normalize(uSun))); c*=mix(s,.50+.25*up,uNight); c=mix(c,mix(vec3(.12,.17,.22),vec3(1.,.86,.55),uNight),win*(1.-key)); gl_FragColor=vec4(c,1.); }` });
  const trains = new THREE.Mesh(ig, tm); trains.frustumCulled = false; trainScene.add(trains);
  // headlight / night glow, one per train
  const gg = new THREE.BufferGeometry(), gP = new Float32Array(2500 * 3), gC = new Float32Array(2500 * 3); gg.setAttribute('position', new THREE.BufferAttribute(gP, 3)); gg.setAttribute('color', new THREE.BufferAttribute(gC, 3));
  const gm = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...HU, uNight: U.uNight, uDpr: ptMat.uniforms.uDpr, uSz: { value: 26 } }, vertexShader: `${SEEN} attribute vec3 color; varying vec3 vC; uniform float uDpr,uSz; void main(){ vC=color*seen(position); gl_PointSize=uSz*uDpr; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`, fragmentShader: `precision highp float; varying vec3 vC; uniform float uNight; void main(){ float r=length(gl_PointCoord-.5)*2.; float a=pow(max(0.,1.-r),2.4)*.62*uNight; gl_FragColor=vec4(vC*a,a); }` });
  const glow = new THREE.Points(gg, gm); glow.frustumCulled = false; glow.renderOrder = 7; scene.add(glow);

  // ---- camera
  const ALL = () => innerWidth < 760 ? { x: -4, y: -9, dist: 118, az: 0, pitch: 40 } : { x: -6, y: -11, dist: 74, az: -8, pitch: 50 }, HOME = () => innerWidth < 760 ? { x: -21.6, y: -30, dist: 9, az: 14, pitch: 72 } : { x: -21.6, y: -30.4, dist: 7.2, az: 20, pitch: 75 };
  let rig = null, rigF = 0; const eye = new THREE.Vector3(), aim = new THREE.Vector3(), eye0 = new THREE.Vector3(), aim0 = new THREE.Vector3(), q0 = new THREE.Quaternion(), p0 = new THREE.Vector3(); let blend = 1, fov0 = FOV;
  const view = { ...HOME(), z: 0 }, goal = { ...view }; let w = 1, h = 1, dpr = 1, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const v3 = new THREE.Vector3(), ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  let maxDpr = 2, inset = [0, 0, 0, 0]; // left, top, right, bottom px covered by panels
  function resize() {
    w = innerWidth; h = innerHeight; dpr = Math.min(maxDpr, devicePixelRatio || 1); renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
    overlay.width = w * dpr; overlay.height = h * dpr; ptMat.uniforms.uDpr.value = dpr; applyInset();
  }
  function applyInset() { const [l, t, r, b] = inset; cam.aspect = w / h; cam.setViewOffset(w, h, (r - l) / 2, (b - t) / 2, w, h); cam.updateProjectionMatrix(); }
  function placeCam() {
    const p = view.pitch * rad, a = view.az * rad; view.z = mix(view.z, height(view.x, view.y), still ? 1 : .15);
    let cz = view.z + view.dist * Math.cos(p); const cX = view.x - Math.sin(a) * Math.sin(p) * view.dist, cY = view.y - Math.cos(a) * Math.sin(p) * view.dist;
    cz = Math.max(cz, height(cX, cY) + (view.dist < 1 ? .012 : .06) + view.dist * .04);
    const from = blend < 1; cam.up.set(0, 0, 1); let fov = FOV;
    if (rig) { cam.position.copy(rig.pos); cam.near = rig.near || .0004; cam.far = 60; cam.lookAt(rig.look); fov = rig.fov || 58; } else { cam.position.set(cX, cY, cz); cam.near = view.dist * .02; cam.far = view.dist * 12 + 70; cam.lookAt(view.x, view.y, view.z); if (p < .02) { cam.up.set(Math.sin(a), Math.cos(a), 0); cam.lookAt(view.x, view.y, view.z); cam.up.set(0, 0, 1); } }
    if (from) { const e = blend * blend * (3 - 2 * blend); cam.position.lerpVectors(p0, cam.position, e); q0b.copy(cam.quaternion); cam.quaternion.slerpQuaternions(q0, q0b, e); fov = mix(fov0, fov, e); cam.near = Math.min(cam.near, .002); }
    if (w < h && rig) fov = Math.min(80, fov * 1.25); cam.fov = fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); U.uK.value = 2 * Math.tan(fov * rad / 2) / h;
  }
  const q0b = new THREE.Quaternion();
  const ground = (x, y) => { if (rig) return null; ray.setFromCamera({ x: x / w * 2 - 1, y: 1 - y / h * 2 }, cam); plane.constant = -view.z; const r = ray.ray.intersectPlane(plane, v3); return r && v3.distanceTo(cam.position) < view.dist * 8 ? { x: v3.x, y: v3.y } : null; };
  const project = (x, y, z) => { v3.set(x, y, z).project(cam); return v3.z > 1 ? null : { x: (v3.x + 1) / 2 * w, y: (1 - v3.y) / 2 * h }; };
  const limit = () => { goal.dist = clamp(goal.dist, api.minDist || .16, 190); goal.pitch = clamp(goal.pitch, 0, api.maxPitch || 80); goal.x = clamp(goal.x, W + 4, E - 4); goal.y = clamp(goal.y, B + 4, T - 4); };
  const api = { onPick: null, onHover: null, onUserMove: null };
  const pts = new Map(); let moved = 0, pinch = null;
  const zoomAt = (f, x, y) => { const g = ground(x, y), d0 = goal.dist; goal.dist *= f; limit(); const k = goal.dist / d0; if (g && !api.locked) { goal.x = g.x + (goal.x - g.x) * k; goal.y = g.y + (goal.y - g.y) * k; limit(); } };
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button }); moved = 0; pinch = null; });
  canvas.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p) { api.onHover && api.onHover(e.clientX, e.clientY, e.pointerType); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y; moved += Math.abs(dx) + Math.abs(dy); if (api.onLook) { p.x = e.clientX; p.y = e.clientY; if (pts.size === 1) api.onLook(dx, dy); return; }
    if (pts.size === 1) {
      if (p.b === 2 || e.ctrlKey || e.shiftKey) { goal.az += dx * .3; goal.pitch -= dy * .25; }
      else if (moved > 4) { api.onUserMove && api.onUserMove(); const a = ground(p.x, p.y), b = ground(e.clientX, e.clientY); if (a && b) { const lim = view.dist * .25, ex = clamp(a.x - b.x, -lim, lim), ey = clamp(a.y - b.y, -lim, lim); goal.x += ex; goal.y += ey; view.x += ex; view.y += ey; } }
      p.x = e.clientX; p.y = e.clientY; limit();
    } else if (pts.size === 2) {
      p.x = e.clientX; p.y = e.clientY; const [a, b] = [...pts.values()], q = { d: Math.hypot(a.x - b.x, a.y - b.y), t: Math.atan2(a.y - b.y, a.x - b.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (pinch) { zoomAt(pinch.d / q.d, q.x, q.y); let t = q.t - pinch.t; if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI; goal.az -= t / rad; goal.pitch -= (q.y - pinch.y) * .18; limit(); } pinch = q;
    }
  });
  const up = e => { const p = pts.get(e.pointerId); pts.delete(e.pointerId); if (p && moved < 6 && e.type === 'pointerup' && p.b !== 2) api.onPick && api.onPick(e.clientX, e.clientY, e.pointerType); };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerleave', () => api.onHover && api.onHover(-1, -1));
  canvas.addEventListener('wheel', e => { e.preventDefault(); if (api.onLook) { api.onLook(0, 0, e.deltaY); return; } if (e.shiftKey) { goal.az += (e.deltaX || e.deltaY) * .15; return; } zoomAt(Math.exp(clamp(e.deltaY * (e.deltaMode ? 20 : 1), -120, 120) * .0022), e.clientX, e.clientY); }, { passive: false });
  canvas.addEventListener('keydown', e => { if (api.onLook) { const d = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 30], ArrowDown: [0, -30] }[e.key]; if (d) { e.preventDefault(); api.onLook(...d); } return; } const s = goal.dist * .08, a = goal.az * rad, mv = (x, y) => { api.onUserMove && api.onUserMove(); goal.x += (x * Math.cos(a) + y * Math.sin(a)) * s; goal.y += (y * Math.cos(a) - x * Math.sin(a)) * s; }; const k = { ArrowLeft: () => mv(-1, 0), ArrowRight: () => mv(1, 0), ArrowUp: () => mv(0, 1), ArrowDown: () => mv(0, -1), '+': () => goal.dist *= .8, '=': () => goal.dist *= .8, '-': () => goal.dist *= 1.25, q: () => goal.az -= 10, e: () => goal.az += 10 }[e.key]; if (k) { e.preventDefault(); k(); limit(); } });

  // ---- frame state
  let year = NOW_YEAR, focus = null, showPlans = true, kinds = { sub: true, metro: true }, reach = null, live = new Uint8Array(N), screen = [], trainScreen = [], sel = null;
  const col = new THREE.Color(), col2 = new THREE.Color();
  function restyle() {
    const nt = U.uNight.value > .5;
    for (const r of ribbons) {
      const [, , st, yr] = r.s, on = kinds[r.l.kind === 'sub' ? 'sub' : 'metro'], isLive = r.s && (segLive(r.l, r.s[0], year));
      let mode = -1;
      if (isLive) mode = r.l.kind === 'sub' ? 0 : r.l.ug ? 1.4 : 1;
      else if (showPlans && year >= NOW_YEAR) mode = st === 'plan' ? 3 : st === 'susp' ? 3 : st === 'build' ? 2 : -1;
      const inF = !focus || focus.has(r.l.group), vis = on && mode >= 0 && !(mode === 3 && focus && !inF);
      r.a.visible = vis; r.b.visible = vis && mode < 3; r.mode = mode;
      r.m.uniforms.uMode.value = mode; r.c.uniforms.uMode.value = mode === 2 ? 4 : 0; if (mode === 2) r.b.visible = false;
      const dim = !inF || (trip && !focus) || reach; r.m.uniforms.uAlpha.value = dim ? (nt ? .22 : .28) : mode === 3 ? .8 : 1; r.c.uniforms.uAlpha.value = dim ? .0 : .9;
      col.set(r.l.color); if (!nt && r.l.color === '#FFD400') col.set('#EDBE00'); if (!nt) col.multiplyScalar(.93);
      r.m.uniforms.uCol.value.copy(col); r.m.uniforms.uIn.value.set(nt ? '#0c141b' : '#ffffff'); r.c.uniforms.uCol.value.set(nt ? '#0a1117' : '#fffdf7');
    }
    nodeList.forEach((n, i) => {
      const lv = nodeLive(n, year), fut = !lv && showPlans && year >= NOW_YEAR, k = kinds[n.kind === 'sub' ? 'sub' : 'metro'], inF = !focus || n.groups.some(g => focus.has(g));
      live[i] = (lv || fut) && k ? (lv ? 1 : 2) : 0;
      const l = n.on.find(o => !focus || focus.has(o.l.group)) || n.on[0]; col.set(nt ? '#0d161d' : '#ffffff'); col2.set(l.l.color); let a = live[i] ? (inF ? (lv ? 1 : .75) : .12) : 0;
      if (trip && !focus) a = trip.has(n) ? 1 : Math.min(a, .15);
      if (reach) { const m = reach.dist.get(n.id); if (m == null || !lv) a = Math.min(a, .12); else { a = 1; col.set(m <= 30 ? '#1f9d57' : m <= 60 ? '#f2b91d' : m <= 90 ? '#ee7a2c' : '#9a4a4a'); col2.set(nt ? '#0a1117' : '#ffffff'); } }
      stCol.set([col.r, col.g, col.b, a], i * 4); stRing.set([col2.r, col2.g, col2.b], i * 3);
    });
    sg.attributes.col.needsUpdate = sg.attributes.ring.needsUpdate = true;
  }
  let lastNight = -1;

  const cs = getComputedStyle(document.documentElement), g2 = overlay.getContext('2d');
  const PLACES = [['Arabian Sea', -33, -14, 1, 200], ['Thane Creek', -8.6, -22, 1, 60], ['Mumbai Harbour', -14, -33.5, 1, 90], ['Sanjay Gandhi National Park', -14.6, -2.6, 0, 70], ['Matheran', 22.8, -28.5, 0, 60], ['Vasai Creek', -15.5, 7.6, 1, 45], ['Sahyadri range', 40, -24, 0, 150], ['Tansa Lake', 21.5, 35, 1, 100]];
  function labels(tr, hover) {
    if (rig) { g2.setTransform(1, 0, 0, 1, 0, 0); g2.clearRect(0, 0, overlay.width, overlay.height); screen = []; return; }
    const nt = U.uNight.value > .5; g2.setTransform(dpr, 0, 0, dpr, 0, 0); g2.clearRect(0, 0, w, h); const taken = [], [l0, t0, r0, b0] = inset;
    const hit = (x, y, W2, H2) => taken.some(b => x < b[0] + b[2] && x + W2 > b[0] && y < b[1] + b[3] && y + H2 > b[1]);
    g2.textBaseline = 'middle'; g2.lineJoin = 'round'; g2.textAlign = 'left';
    screen = nodeList.map((n, i) => { if (!live[i] || stCol[i * 4 + 3] < .2) return null; const p = project(n.x, n.y, n.z); return p && p.x > -40 && p.x < w + 40 && p.y > -20 && p.y < h + 20 && ((sel && sel.node === n) || !behind(n.x, n.y, n.z)) ? { n, x: p.x, y: p.y, z: cam.position.distanceTo(v3.set(n.x, n.y, n.z)) } : null; }).filter(Boolean);
    if (sel && sel.tp) taken.push([sel.tp.x - 16, sel.tp.y - 16, 32, 32]);
    const z = view.dist, minRank = q => q > 110 ? 48 : q > 75 ? 44 : q > 45 ? 14 : q > 28 ? 9 : q > 15 ? 6 : 0, tilt = view.pitch > 44 && z < 40, thresh = s => minRank(tilt ? s.z * 1.9 : z);
    const draw = (t, x, y, f, c, force, halo = 3.5) => { g2.font = f; const m = 0; g2.strokeStyle = nt ? 'rgba(8,15,21,.88)' : 'rgba(255,254,250,.92)'; g2.lineWidth = halo; g2.strokeText(t, x, y); g2.fillStyle = c; g2.fillText(t, x, y); return m; };
    const ink = nt ? '#f0f4f6' : '#17212a', sub = nt ? '#a9bac4' : '#50606b';
    const order = screen.map(s => { let r = s.n.rank; if (trip && trip.has(s.n)) r += trip.ends.has(s.n) ? 200 : 40; if (focus && s.n.groups.some(g => focus.has(g))) r += 60; if (sel && sel.node === s.n) r += 500; if (hover === s.n) r += 600; return { ...s, r }; }).sort((a, b) => b.r - a.r);
    for (const s of order) {
      if (s.r < thresh(s) || (tilt && s.r < 200 && s.z > z * 9 + 2.2)) continue; const big = s.n.rank >= 40 || s.r >= 200 || z < 9, fs = s.r >= 200 ? 16 : big ? 14 : 12.5, f = `${big ? 700 : 600} ${fs}px Mukta, sans-serif`; const mw = width(s.n.name, f), two = (tilt ? s.z : z) < 4.5 || s.r >= 200, hh = two ? fs * 2.15 : fs * 1.15;
      let ok = null; for (const [ax, ay] of [[9, 0], [-mw - 9, 0], [-mw / 2, -fs - (two ? fs : 0) + 2], [-mw / 2, fs]]) { const X = s.x + ax, Y = s.y + ay; if (!hit(X - 2, Y - fs * .6, mw + 4, hh)) { ok = [X, Y]; break; } }
      if (!ok) { if (s.r >= 500) ok = [s.x + 10, s.y]; else continue; }
      taken.push([ok[0] - 2, ok[1] - fs * .6, mw + 4, hh]); draw(s.n.name, ok[0], ok[1], f, ink); if (two && s.n.mr) draw(s.n.mr, ok[0], ok[1] + fs * 1.05, `600 ${fs - 1.5}px Mukta, sans-serif`, sub);
    }
    for (const [t, x, y, wet, zm] of PLACES) { if (z > zm || z < zm / 14) continue; const p = project(x, y, height(x, y)); if (!p) continue; g2.font = `italic 600 14px Mukta, sans-serif`; const m = g2.measureText(t).width; if (hit(p.x - m / 2, p.y - 8, m, 16)) continue; taken.push([p.x - m / 2 - 8, p.y - 10, m + 16, 20]); draw(t, p.x - m / 2, p.y, g2.font, wet ? (nt ? '#5f8ea3' : '#1f5a6e') : (nt ? '#7fa07f' : '#3f6a45'), 0, 2); }
  }

  const wc = new Map(), width = (t, f) => { const k = f + t; let v = wc.get(k); if (v == null) { g2.font = f; wc.set(k, v = g2.measureText(t).width); } return v; };
  let frameNo = 0, tick = 0, avg = 16, calm = 0, was = null, settled = false;
  function frame(dt, list, o) { // list = trains from sim, o = {follow, selected, hoverNode, monsoon}
    tick += dt; avg += (dt * 1000 - avg) * .04; calm += dt; // step resolution down on slow GPUs
    if (calm > 2.5 && !settled) {
      if (was && avg > was.avg * .87) { maxDpr = was.dpr; settled = true; resize(); } // it did not help, so the limit is elsewhere: keep the sharp picture
      else if (avg > 23 && dpr > 1) { was = { avg, dpr }; maxDpr = Math.max(1, dpr - .5); resize(); } else was = null;
      calm = 0;
    }
    U.uTime.value = still ? 0 : tick; stepLight(still ? 9 : dt); { const n = U.uNight.value > .5 ? 1 : 0; if (n !== lastNight) { lastNight = n; restyle(); api.onNight && api.onNight(!!n); } } const ease = still ? 1 : 1 - Math.exp(-dt * 7);
    if (o.follow) { const t = o.follow, p = o.chase || view.dist < 4 ? rail.pose(t, o.chase ? rail.half(t.sv) * .55 : 0) : { ...pointAt(t.sv.path, t.d) }; goal.x = p.x; goal.y = p.y; if (o.chase) { let a = Math.atan2(p.fx, p.fy) / rad + (o.chaseAz || 0), d = a - goal.az; d = ((d + 540) % 360) - 180; goal.az += d * (still ? 1 : Math.min(1, dt * 1.6)); } const q = o.chase && Math.hypot(goal.x - view.x, goal.y - view.y) < .4 ? 1 : Math.min(1, ease * 2.2); view.x = mix(view.x, goal.x, q); view.y = mix(view.y, goal.y, q); }
    limit(); for (const k of ['x', 'y', 'pitch', 'az']) view[k] = mix(view[k], goal[k], ease); view.dist = Math.exp(mix(Math.log(view.dist), Math.log(goal.dist), ease)); 
    rig = o.rig || null; if (blend < 1) blend = Math.min(1, blend + dt / (still ? .01 : 1.15)); placeCam(); const close = !!rig || view.dist < NEAR, fx = rig ? rig.look.x : view.x, fy = rig ? rig.look.y : view.y, D0 = rig ? .3 : view.dist;
    U.uShow.value = rig ? 0 : smooth(NEAR * .8, NEAR * 1.25, view.dist); U.uFogL.value = rig ? 9 : clamp(16 + view.dist * 2.8, 16, 400);
    if (city) api.pending = city.update(cam, { x: fx, y: fy }, D0, 2 * Math.tan(cam.fov * rad / 2) / (h * Math.min(dpr, 1.5)), (api.pending || 0) > 24 ? 16 : o.busy ? 4 : 8);
    rail.update(dt, close || view.dist < NEAR * 1.3 ? list : [], { cam, x: rig ? cam.position.x : view.x, y: rig ? cam.position.y : view.y, dist: D0, hour: o.hour, year, kinds, mine: o.mine, clearDoor: o.clearDoor });
    const ov = U.uShow.value > .01;
    const k0 = view.dist * U.uK.value, qd = 2 ** Math.round(Math.log2(k0));
    for (const r of ribbons) r.m.uniforms.uDash.value = r.mode === 3 ? qd * 9 : r.mode === 2 ? qd * 22 : qd * 14; tripGroup.children.forEach(c => c.material.uniforms.uDash.value = qd * 26);
    // stations grow as you approach
    const zs = clamp(46 / view.dist, .32, 2.3); nodeList.forEach((n, i) => { let s = (n.rank >= 40 ? 11 : n.rank > 9 ? 8.5 : 6) * clamp(zs, .8, 1.7); if (n === (o.selNode || 0) || n === o.hoverNode) s += 8; if (trip && trip.ends.has(n)) s += 5; else if ((trip && trip.has(n)) || reach || (focus && n.groups.some(g => focus.has(g)))) s = Math.max(s, reach ? 10.5 : 9); else if (view.pitch > 44 && n !== o.selNode && n !== o.hoverNode) { const q = Math.hypot(n.x - cam.position.x, n.y - cam.position.y, n.z - cam.position.z) / (view.dist * 1.5 + 1); if (q > 1) { s /= q; if (q > 1.9 && n.rank < 40) s = 0; } } stSize[i] = s; }); sg.attributes.size.needsUpdate = true;
    // trains
    let c = 0, gN = 0; trainScreen = []; sel = { node: o.selNode };
    for (const t of list) {
      const sv = t.sv, kind = sv.metro ? 'metro' : 'sub'; if (!kinds[kind]) continue; const inF = !focus || focus.has(sv.line.group), isSel = o.selected && o.selected.s === sv.id && o.selected.dir === t.dir && o.selected.k === t.k;
      if (!inF && !isSel) continue; if ((trip || reach) && !isSel && !focus) continue;
      const p = pointAt(sv.path, t.d), z = height(p.x, p.y) + .012, s = project(p.x, p.y, z), depth = Math.max(.05, cam.position.distanceTo(v3.set(p.x, p.y, z))), kp = depth * U.uK.value; if (rig) break;
      if (!s) continue; const on = s.x > -60 && s.x < w + 60 && s.y > -60 && s.y < h + 60; if (!on) continue;
      const hid = behind(p.x, p.y, z); if (isSel || !hid) trainScreen.push({ t, x: s.x, y: s.y }); if (isSel) sel.tp = s; if (!ov) continue;
      const real = sv.cars * .0215, L = Math.max(real, 5 * kp, Math.min((kind === 'sub' ? 15 : 10) * kp, kind === 'sub' ? .95 : .7)), px = L / kp; if (hid && px <= 70) continue; const cars = px > 70 ? sv.cars : px > 26 ? 4 : 2, cl = L / cars, f = t.dir ? -1 : 1, lane = sv.lane, tk = (t.dir ? 1 : -1) * (sv.type === 'Fast' ? 1.9 : .75) * (kind === 'sub' ? 1 : .8);
      col.set(sv.color);
      for (let q = 0; q < cars && c < MAX; q++) {
        const d = clamp(t.d - f * (q + .5) * cl + f * L * .5, 0, sv.len), pp = pointAt(sv.path, d), zz = height(pp.x, pp.y) + .011; if (px > 70 && behind(pp.x, pp.y, zz)) continue;
        // lane offsets are measured on the drawn line, whose direction may be opposite to this route's
        iP.setXYZ(c, pp.x, pp.y, zz); iD.setXYZW(c, pp.tx, pp.ty, cl * (px > 70 ? .93 : .97), tk); iC.setXYZW(c, col.r, col.g, col.b, isSel ? 1.6 : 1); iO.setX(c, lane * (sv.flip ? -1 : 1)); c++;
      }
      if (gN < 2500) { gP.set([p.x, p.y, z], gN * 3); gC.set([col.r, col.g, col.b], gN * 3); gN++; }
    }
    ig.instanceCount = c; for (const a of [iP, iD, iC, iO]) { a.clearUpdateRanges(); a.addUpdateRange(0, c * a.itemSize); a.needsUpdate = true; }
    gg.setDrawRange(0, gN); gg.attributes.position.needsUpdate = gg.attributes.color.needsUpdate = true; gm.uniforms.uSz.value = clamp(900 / view.dist, 15, 44); glow.visible = ov;
    renderer.info.reset(); 
    const shOn = 1 - smooth(9, 16, D0); U.uShOn.value = shOn; if (shOn > 0 && (still || D0 < 3 || (frameNo & 1) === 0)) { const R = rig ? .34 : clamp(view.dist * .85, .22, 9), dx = fx - cam.position.x, dy = fy - cam.position.y, L = Math.hypot(dx, dy) || 1, k = rig ? .22 : 0; shadows(world, rig ? cam.position.x + dx / L * k : view.x, rig ? cam.position.y + dy / L * k : view.y, rig ? cam.position.z - .003 : view.z, R); } frameNo++;
    sky.aim(cam); renderer.clear(); renderer.render(world, cam); if (ov && !rig) { renderer.clearDepth(); renderer.render(scene, cam); if (view.dist > NEAR) renderer.render(trainScene, cam); } labels(list, o.hoverNode);
    if (sel.tp && !o.chase) { g2.beginPath(); g2.arc(sel.tp.x, sel.tp.y, 15 + 2 * Math.sin(tick * 3), 0, 7); g2.lineWidth = 2.5; g2.strokeStyle = U.uNight.value > .5 ? '#fff' : '#11181e'; g2.stroke(); }
  }

  Object.assign(api, {
    height, view, goal, resize, frame, setLight, restyle, project, zoomAt, rail, cam, renderer, THREE,
    cut() { blend = 1; }, ease() { p0.copy(cam.position); q0.copy(cam.quaternion); fov0 = cam.fov; blend = 0; },
    async setGround(g) { const [a, b, c] = await Promise.all([g.wide, g.core, g.shore].map(image)); TU.uWide.value = texture(a, 2048); TU.uCore.value = texture(b, phone ? 2048 : 4096); TU.uShore.value = texture(c, 4096); TU.uHas.value = 1; },
    async setCity(b64, meta) { city = await loadCity(b64, meta, height, busy); world.add(city.group); api.city = city; },
    isNight: () => U.uNight.value > .5,
    setInset(a) { inset = a; applyInset(); },
    set(o) { if ('year' in o) year = o.year; if ('focus' in o) focus = o.focus; if ('showPlans' in o) showPlans = o.showPlans; if ('kinds' in o) kinds = o.kinds; if ('reach' in o) reach = o.reach; restyle(); },
    setTrip(legs) {
      tripGroup.children.forEach(c => { c.geometry.dispose(); c.material.dispose(); }); tripGroup.clear(); trip = null;
      if (legs) {
        const on = new Set(), ends = new Set([legs[0].from, legs[legs.length - 1].to]);
        for (const g of legs) {
          let L, c = '#8794a0'; if (g.walk) { const n = 12, xs = new Float32Array(n), ys = new Float32Array(n); for (let i = 0; i < n; i++) { xs[i] = mix(g.from.x, g.to.x, i / 11); ys[i] = mix(g.from.y, g.to.y, i / 11); } L = { rs: { xs, ys, n, len: Math.max(.05, g.km) }, len: Math.max(.05, g.km), a: 0, b: Math.max(.05, g.km) }; ends.add(g.from); ends.add(g.to); on.add(g.from).add(g.to); }
          else { L = { rs: g.sv.path, len: g.sv.len, a: Math.min(g.d0, g.d1), b: Math.max(g.d0, g.d1) }; c = g.sv.color; ends.add(g.from); ends.add(g.to); g.sv.dirs[g.dir].stops.slice(g.i0, g.i1 + 1).forEach(s => on.add(s.nd)); }
          const geo = ribbon(L, L.a, L.b); [[mat('#fff', 4.2, .012, 0, 2.6), 9], [mat(c, 4.2, .012, 0, 0), 10]].forEach(([m, r]) => { if (g.walk) m.uniforms.uMode.value = 3; const o = new THREE.Mesh(geo, m); o.renderOrder = r - 2; o.frustumCulled = false; tripGroup.add(o); });
        }
        trip = on; trip.ends = ends;
      }
      restyle();
    },
    fly(o) { Object.assign(goal, o); limit(); }, home() { Object.assign(goal, HOME()); }, all() { Object.assign(goal, ALL()); },
    fit(ps, pad = 1.25) { const xs = ps.map(p => p.x), ys = ps.map(p => p.y), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys), fw = Math.max(.35, (w - inset[0] - inset[2]) / h), fh = Math.max(.35, (h - inset[1] - inset[3]) / h); goal.x = (a + b) / 2; goal.y = (c + d) / 2; goal.az = 0; goal.pitch = 46; goal.dist = clamp(Math.max((b - a) / fw, (d - c) * .82 / fh) * pad / (2 * Math.tan(FOV * rad / 2)), 4, 180); limit(); },
    nearestNode(x, y, r = 14) { let b = null, bd = r; for (const s of screen) { const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; b = s.n; } } return b; },
    nearestTrain(x, y, r = 13) { let b = null, bd = r; for (const s of trainScreen) { const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; b = s.t; } } return b; },
  });
  addEventListener('resize', resize); resize(); return api;
}
