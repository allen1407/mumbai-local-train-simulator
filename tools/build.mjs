// Bundles the app into dist/index.html, with the satellite ground and the city as two side scripts (scripts, so it also opens straight from disk)
import { build } from 'esbuild'; import fs from 'fs'; import { createHash } from 'crypto'; import { scene } from './scene.mjs'; import { mapPage } from './pages.mjs';
const F = (p, d) => fs.readFileSync(new URL(p, import.meta.url), d), font = (fam, w, f, r) => `@font-face{font-family:${fam};font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${F(`../node_modules/@fontsource/${f}.woff2`).toString('base64')}) format("woff2");unicode-range:${r}}`;
const LAT = 'U+0000-00FF,U+2000-206F,U+20B9,U+2122', DEV = 'U+0900-097F,U+1CD0-1CF9,U+200C-200D,U+20A8,U+20B9,U+25CC,U+A830-A839,U+A8E0-A8FF';
const fonts = [400, 600, 700, 800].map(w => font('Mukta', w, `mukta/files/mukta-latin-${w}-normal`, LAT)).concat([600, 700, 800].map(w => font('Mukta', w, `mukta/files/mukta-devanagari-${w === 800 ? 700 : w}-normal`, DEV)), font('Doto', 900, 'doto/files/doto-latin-900-normal', LAT)).join('\n');
const r = await build({ entryPoints: [new URL('../src/app.js', import.meta.url).pathname], bundle: true, minify: true, write: false, format: 'iife', target: 'es2022', loader: { '.png': 'dataurl' } });
const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
const html = F('../src/index.html', 'utf8').replace('/*FONTS*/', () => fonts).replace('<!--SCENE-->', () => scene).replace('/*APP*/', () => js);
const out = (n, s) => { fs.writeFileSync(new URL('../dist/' + n, import.meta.url), s); console.log('dist/' + n, (s.length / 1e6).toFixed(2), 'MB'); }, uri = (f, t) => `data:image/${t};base64,${F('../data/' + f).toString('base64')}`;
fs.rmSync(new URL('../dist/', import.meta.url), { recursive: true, force: true }); fs.mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
// data files are named after their contents, so a cached old one is never mixed with a new one
let page = html; const data = (n, s) => { const f = n + '-' + createHash('sha256').update(s).digest('hex').slice(0, 10) + '.js'; if (!page.includes(`"${n}.js"`)) throw new Error(n + '.js is not used by the page'); page = page.replaceAll(`"${n}.js"`, `"${f}"`); out(f, s); };
data('ground', `window.__GROUND=${JSON.stringify({ wide: uri('sat_wide.jpg', 'jpeg'), core: uri('sat_core.jpg', 'jpeg'), shore: uri('core.png', 'png') })};`);
const bin = F('../data/city.bin').toString('base64'), half = Math.ceil(bin.length / 2); // two files under 10 MB each, so the host can compress them
data('city', `window.__CITY=${JSON.stringify({ meta: JSON.parse(F('../data/city.json', 'utf8')), bin: bin.slice(0, half) })};`); data('city2', `window.__CITY2=${JSON.stringify(bin.slice(half))};`);

out('index.html', page);
fs.copyFileSync(new URL('../src/icon.svg', import.meta.url), new URL('../dist/icon.svg', import.meta.url)); fs.writeFileSync(new URL('../dist/robots.txt', import.meta.url), 'User-agent: *\nAllow: /\nSitemap: https://mumbai-local-3d.amplify.app/sitemap.xml\n'); fs.writeFileSync(new URL('../dist/sitemap.xml', import.meta.url), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://mumbai-local-3d.amplify.app/</loc></url><url><loc>https://mumbai-local-3d.amplify.app/mumbai-local-train-map.html</loc></url></urlset>\n');
out('mumbai-local-train-map.html', mapPage(JSON.parse(F('../data/network.json', 'utf8')), 'https://mumbai-local-3d.amplify.app', fonts));
// proves to Google Search Console who owns the site; keep it, or the site loses its verified status
out('google9281ad2b891a937d.html', 'google-site-verification: google9281ad2b891a937d.html');
