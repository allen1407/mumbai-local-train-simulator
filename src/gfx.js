// Shared light, shadow, haze and tone for everything drawn in true scale. Lighting is linear; textures and colours are sRGB.
import * as THREE from 'three';
THREE.ColorManagement.enabled = false;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, f) => a + (b - a) * f;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const hash = (a, b = 0) => { let v = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); v = Math.imul(v ^ v >>> 13, 1274126177); return ((v ^ v >>> 16) >>> 0) / 4294967296; };

const v = x => ({ value: x }), V3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const U = { uSun: v(V3(.5, .3, .8)), uSunC: v(V3(1, 1, 1)), uSky: v(V3(.4, .5, .6)), uGnd: v(V3(.2, .2, .2)), uFog: v(V3(.7, .8, .9)), uZen: v(V3(.3, .5, .8)), uFogL: v(40), uNight: v(0), uTime: v(0), uSh: v(null), uShM: v(new THREE.Matrix4()), uShOn: v(0), uShPx: v(1 / 2048), uPass: v(0) };

export const GLSL = `precision highp float; uniform vec3 uSun,uSunC,uSky,uGnd,uFog; uniform float uFogL,uNight,uTime,uShOn,uShPx,uPass; uniform highp sampler2D uSh; varying vec3 vWp; varying float vDist;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
vec3 lin(vec3 c){ return c*c*(c*.305+.682)+c*.012; }
uniform mat4 uShM;
float shadow(float nl){ if(uShOn<.01) return 1.; vec3 q=(uShM*vec4(vWp,1.)).xyz; vec2 e=abs(q.xy-.5); if(max(e.x,e.y)>.495||q.z>1.) return 1.; float b=.0006+.0016*(1.-nl); float s=0.; 
  for(int i=0;i<9;i++){ vec2 o=vec2(float(i%3)-1.,float(i/3)-1.)*1.1*uShPx; s+=step(q.z-b,texture2D(uSh,q.xy+o).r); } return mix(1.,mix(s/9.,1.,smoothstep(.40,.495,max(e.x,e.y))),uShOn); }
vec3 lit(vec3 srgb, vec3 n, float ao){ float nl=max(dot(n,uSun),0.); return lin(srgb)*(mix(uGnd,uSky,n.z*.5+.5)*ao+uSunC*nl*shadow(nl)); }
vec3 tone(vec3 x){ x*=.92; x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14); x=pow(clamp(x,0.,1.),vec3(1./2.2)); return clamp(mix(vec3(dot(x,vec3(.3,.59,.11))),x,1.16),0.,1.); }
vec4 done(vec3 l){ vec3 v=(vWp-cameraPosition)/max(vDist,1e-6); vec3 f=uFog*(1.+vec3(.30,.16,.02)*pow(max(dot(v,normalize(vec3(uSun.xy,.06))),0.),6.)*(1.-uNight)); return vec4(tone(mix(f,l,exp(-pow(vDist/uFogL,1.6)))),1.); }
`;
export const VERT = `varying vec3 vWp; varying float vDist; vec4 place(vec3 p){ vec4 m=modelViewMatrix*vec4(p,1.); vWp=(modelMatrix*vec4(p,1.)).xyz; vDist=length(m.xyz); return projectionMatrix*m; }
`;
export function material(vs, fs, o = {}) {
  const { uniforms = {}, ...rest } = o;
  return new THREE.ShaderMaterial({ uniforms: { ...U, ...uniforms }, vertexShader: VERT + vs, fragmentShader: GLSL + fs, ...rest });
}
const lin3 = (r, g, b, k = 1) => [r, g, b].map(c => Math.pow(c, 2.2) * k);
// the three light settings; `t` is where the service clock starts for each
export const LIGHT = {
  day: { t: 8.6, az: 116, alt: 24, sun: lin3(1, .87, .66, 3.5), sky: lin3(.66, .74, .86, 1.12), gnd: lin3(.60, .54, .47, .85), fog: lin3(.82, .87, .90), zen: lin3(.34, .59, .86), night: 0 },
  noon: { t: 12.5, az: 190, alt: 58, sun: lin3(1, .95, .85, 2.2), sky: lin3(.66, .76, .88, .95), gnd: lin3(.60, .56, .49, .72), fog: lin3(.80, .86, .90), zen: lin3(.36, .60, .88), night: 0 },
  night: { t: 20.5, az: 230, alt: 48, sun: lin3(.62, .70, .90, .13), sky: lin3(.34, .39, .50, .30), gnd: lin3(.50, .36, .22, .34), fog: lin3(.17, .20, .28), zen: lin3(.04, .07, .15), night: 1 },
};
let cur = null, from = null, to = null, f = 1;
const flat = L => [...['sun', 'sky', 'gnd', 'fog', 'zen'].flatMap(k => L[k]), L.night, L.az, L.alt];
export function setLight(name, instant) { const g = flat(LIGHT[name]); if (!cur || instant) { cur = g; f = 1; to = g; } else { from = cur.slice(); to = g; f = 0; } }
export function stepLight(dt) {
  if (f < 1) { f = Math.min(1, f + dt / 1.1); const e = f * f * (3 - 2 * f); cur = to.map((q, i) => mix(from[i], q, e)); }
  ['uSunC', 'uSky', 'uGnd', 'uFog', 'uZen'].forEach((k, i) => U[k].value.set(cur[i * 3], cur[i * 3 + 1], cur[i * 3 + 2])); U.uNight.value = cur[15];
  const a = cur[16] * Math.PI / 180, b = cur[17] * Math.PI / 180; U.uSun.value.set(Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), Math.sin(b));
}

export function makeSky() {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { ...U, uInv: v(new THREE.Matrix4()) }, vertexShader: 'uniform mat4 uInv; varying vec3 vD,vWp; varying float vDist; void main(){ vWp=vec3(0.); vDist=1.; vec4 q=uInv*vec4(position.xy,1.,1.); vD=q.xyz/q.w; gl_Position=vec4(position.xy,1.,1.); }',
    fragmentShader: GLSL + `uniform vec3 uZen; varying vec3 vD; void main(){ vec3 d=normalize(vD); float e=max(d.z,0.); vec3 c=mix(uFog,uZen,1.-exp(-e*4.2)); float s=max(dot(d,uSun),0.); c+=uSunC*(pow(s,900.)*4.+pow(s,24.)*.05+pow(s,5.)*.025)*step(-.02,d.z)*(1.-uNight*.7);
      float cl=vn(d.xy/(d.z+.12)*1.6+uTime*.004)*.6+vn(d.xy/(d.z+.12)*4.1)*.4; c=mix(c,uFog*1.25+uSunC*.05,smoothstep(.46,.86,cl)*smoothstep(.02,.22,d.z)*.62); vec2 g=floor(d.xy/(d.z+.3)*160.); c+=step(.9975,h21(g))*uNight*smoothstep(.1,.5,d.z)*.35; gl_FragColor=vec4(tone(c),1.); }` });
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = -100;
  o.aim = cam => { const q = cam.matrixWorld.clone().setPosition(0, 0, 0); m.uniforms.uInv.value.copy(q).multiply(cam.projectionMatrixInverse); }; return o;
}

export function makeShadows(renderer, size = 2048) {
  const rt = new THREE.WebGLRenderTarget(size, size, { depthTexture: new THREE.DepthTexture(size, size, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); cam.layers.set(1); cam.up.set(0, 0, 1); U.uSh.value = rt.depthTexture; U.uShPx.value = 1 / size;
  const bias = new THREE.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1);
  return (scene, x, y, z, r) => {
    const s = U.uSun.value; cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 0; cam.far = r * 6 + 1;
    cam.position.set(x + s.x * (r * 3 + .5), y + s.y * (r * 3 + .5), z + s.z * (r * 3 + .5)); cam.lookAt(x, y, z); cam.updateMatrixWorld();
    const px = 2 * r / size, e = cam.matrixWorld.elements, dx = x * e[0] + y * e[1] + z * e[2], dy = x * e[4] + y * e[5] + z * e[6], ox = Math.round(dx / px) * px - dx, oy = Math.round(dy / px) * px - dy; // snap so edges do not crawl
    cam.position.x += e[0] * ox + e[4] * oy; cam.position.y += e[1] * ox + e[5] * oy; cam.position.z += e[2] * ox + e[6] * oy; cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    U.uShM.value.copy(bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    const keep = U.uSh.value; U.uSh.value = null; U.uPass.value = 1; renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(null); U.uPass.value = 0; U.uSh.value = keep;
  };
}
