import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/* =========================================================================
   Wiggle Room — storybook edition
   HTML holds the layout; a transparent WebGL layer floats 3D words and toys
   on top, pinned to DOM anchors so everything stays responsive.
   ========================================================================= */
window.__wrBooted = true;
const gsap = window.gsap;
const ScrollTrigger = window.ScrollTrigger;
gsap.registerPlugin(ScrollTrigger);
const html = document.documentElement;
const qs = new URLSearchParams(location.search);
const DEBUG = qs.has('debug');
const SNAP = DEBUG && qs.has('snap'); // test harness: skip easing so screenshots settle in one frame
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const COARSE = matchMedia('(pointer: coarse)').matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const range = (v, a, b) => clamp((v - a) / (b - a));
const elasticOut = t => (t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI) / 3) + 1);
const backOut = (t, s = 1.7) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
let seed = 11;
const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * ((seed - 1) / 2147483646); };
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const stackedLayout = () => (innerWidth <= 760 || innerWidth / innerHeight <= 0.8) && !(innerHeight <= 560 && innerWidth >= innerHeight); // chapters stack text over photo
const heroPortrait = () => innerWidth / innerHeight < 1; // hero letters: two rows on portrait screens, scattered round the edges otherwise

/* ---------- embedded assets (single-file build) ---------- */
const ASSETS = window.__ASSETS || null;
if (ASSETS) {
  $$('[data-src]').forEach(el => { el.src = ASSETS[el.dataset.src] || el.dataset.src; });
  // the page holds its own copies now: let the browser reclaim the embedded text
  for (const k in ASSETS) delete ASSETS[k];
  window.__ASSETS = null;
  document.getElementById('wr-assets')?.remove();
}

let lenis = null, actx = null, soundOn = false;
const glOK = (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch (e) { return false; } })() && !qs.has('flat');
if (!glOK) html.classList.add('no-gl');

/* =========================================================================
   Smooth scroll + ScrollTrigger
   ========================================================================= */
try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) {}
if (!location.hash) scrollTo(0, 0);
if (!REDUCED && window.Lenis) {
  lenis = new window.Lenis({ lerp: 0.085, smoothWheel: true, wheelMultiplier: 0.95 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add(t => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  lenis.stop();
}
function goto(target) {
  const el = target === 'top' ? null : target === 'join' ? $('#join .join-form') : $('#' + target);
  if (lenis) lenis.scrollTo(el || 0, { offset: el && target === 'join' ? -innerHeight * 0.18 : 0, duration: 2.4 });
  else if (!el) scrollTo({ top: 0, behavior: REDUCED ? 'auto' : 'smooth' });
  else el.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' });
}
$$('[data-goto]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); goto(a.dataset.goto); }));

/* =========================================================================
   Sound (off until asked)
   ========================================================================= */
$('#sound').addEventListener('click', e => {
  soundOn = !soundOn;
  e.currentTarget.setAttribute('aria-pressed', String(soundOn));
  if (soundOn && !actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (err) { soundOn = false; } }
  if (soundOn) { actx?.resume?.(); sfx('pop'); }
});
function sfx(kind) {
  if (!soundOn || !actx) return;
  const t = actx.currentTime;
  const tone = (f0, f1, dur, type = 'sine', vol = 0.18, delay = 0) => {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t + delay); o.frequency.exponentialRampToValueAtTime(f1, t + delay + dur);
    g.gain.setValueAtTime(0.0001, t + delay); g.gain.exponentialRampToValueAtTime(vol, t + delay + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + delay + dur);
    o.connect(g).connect(actx.destination); o.start(t + delay); o.stop(t + delay + dur + 0.02);
  };
  if (kind === 'boop') { tone(520, 160, 0.28, 'sine', 0.22); tone(1040, 300, 0.12, 'triangle', 0.05); }
  else if (kind === 'pop') tone(900, 420, 0.09, 'triangle', 0.12);
}

/* =========================================================================
   Form
   ========================================================================= */
function setupPlans(data = {}) {
  const plans = $('#plans');
  const options = [...plans.querySelectorAll('input[name="plan"]')];
  const saved = options.find(option => option.value === data.plan);
  if (saved) saved.checked = true;
  plans.addEventListener('change', () => sfx('pop'));
  window.claude?.hot?.snapshot?.(() => ({ plan: options.find(option => option.checked)?.value }));
}

/* =========================================================================
   DOM motion (works with or without WebGL)
   ========================================================================= */
const prog = { hero: 0, vs: 0, fan: 0 };
function splitWords(el) {
  const walk = (node, out) => {
    [...node.childNodes].forEach(n => {
      if (n.nodeType === 3) {
        const parts = n.textContent.split(/(\s+)/);
        const frag = document.createDocumentFragment();
        parts.forEach(p => { if (!p) return; if (/^\s+$/.test(p)) frag.appendChild(document.createTextNode(p)); else { const s = document.createElement('span'); s.className = 'w'; s.textContent = p; frag.appendChild(s); out.push(s); } });
        n.replaceWith(frag);
      } else if (n.nodeType === 1 && n.tagName !== 'svg') walk(n, out);
    });
    return out;
  };
  return walk(el, []);
}
function buildMotion() {
  const M = REDUCED ? 0 : 1; // reduced motion keeps the fades and drops the travel and spin
  // hero: pinned while the toys drift away
  gsap.fromTo('#cueWrap', { autoAlpha: 1, y: 0 }, { autoAlpha: 0, y: 24 * M, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: () => '+=' + Math.round(innerHeight * 0.3), scrub: true } });
  ScrollTrigger.create({ trigger: '.hero', start: 'top top', end: 'bottom bottom', pin: '#heroStage', pinSpacing: false, onUpdate: s => (prog.hero = s.progress) });
  gsap.timeline({ scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom bottom', scrub: true } })
    .to('#heroPhoto', { rotate: REDUCED ? -3 : 3, scale: REDUCED ? 1 : 0.86, yPercent: -10 * M, ease: 'none' }, 0)
    .to('.hero .mega', { yPercent: -30 * M, ease: 'none' }, 0)
    .to('.hero .lead', { opacity: 0, yPercent: -60 * M, ease: 'none' }, 0);
  // chapters: words and picture arrive together, hold while the spread is centred, then drift on
  $$('.chapter').forEach(ch => {
    const head = ch.querySelector('.ch-head'), side = ch.classList.contains('flip') ? -1 : 1;
    const tl = gsap.timeline({ scrollTrigger: { trigger: ch, start: 'top 88%', end: 'bottom 12%', scrub: true } });
    tl.fromTo(head, { y: 60 * M, opacity: 0 }, { y: 0, opacity: 1, ease: 'power2.out', duration: 0.36 }, 0);
    ch.querySelectorAll('.photo').forEach(ph => {
      const tilt = +ph.dataset.tilt || 0;
      tl.fromTo(ph, { xPercent: 16 * side * M, y: 90 * M, rotate: tilt * (REDUCED ? 1 : 3), scale: REDUCED ? 1 : 0.88, opacity: REDUCED ? 1 : 0 },
        { xPercent: 0, y: 0, rotate: tilt, scale: 1, opacity: 1, ease: 'back.out(1.3)', duration: 0.4 }, 0.06)
        .to(ph, { y: -36 * M, rotate: tilt * (REDUCED ? 1 : 0.5), ease: 'none', duration: 0.4 }, 0.6);
    });
    tl.to(head, { y: -24 * M, ease: 'none', duration: 0.4 }, 0.6);
    ch.querySelectorAll('.sticker').forEach(st => gsap.fromTo(st, { rotate: REDUCED ? 14 : -40, scale: REDUCED ? 1 : 0.4 }, { rotate: 14, scale: 1, ease: 'back.out(2)', scrollTrigger: { trigger: st, start: 'top 95%', end: 'top 55%', scrub: true } }));
  });
  // statement: words fill in
  const words = splitWords($('#bigSerif'));
  gsap.fromTo(words, { opacity: 0.12, y: 24 * M }, { opacity: 1, y: 0, stagger: 0.08, ease: 'power2.out', scrollTrigger: { trigger: '.statement', start: 'top 70%', end: 'center 45%', scrub: true } });
  // creators + versus: pinned scenes on roomy screens, simple reveals everywhere else (the CSS uses the same breakpoints)
  gsap.matchMedia().add({ all: 'all', wide: '(min-width: 761px) and (min-aspect-ratio: 801/1000) and (min-height: 561px) and (prefers-reduced-motion: no-preference)' }, ctx => { // 'all' keeps the callback running when 'wide' doesn't match
    if (ctx.conditions.wide) {
      const vt = gsap.timeline({ scrollTrigger: { trigger: '.versus', start: 'top top', end: 'bottom bottom', pin: '#vsStage', pinSpacing: false, scrub: true, onUpdate: s => (prog.vs = s.progress) } });
      vt.fromTo('#vcL', { xPercent: -160, rotate: -28, opacity: 0 }, { xPercent: 0, rotate: -6, opacity: 1, ease: 'back.out(1.2)', duration: 1 }, 0)
        .fromTo('#vcR', { scale: 0.2, rotate: 30, opacity: 0 }, { scale: 1, rotate: 5, opacity: 1, ease: 'back.out(2.2)', duration: 0.8 }, 1.3)
        .to({}, { duration: 1.2 });
      const cols = $$('.tcol');
      const tl = gsap.timeline({ scrollTrigger: { trigger: '.creators', start: 'top top', end: 'bottom bottom', pin: '#crStage', pinSpacing: false, scrub: true, onUpdate: s => (prog.fan = s.progress) } });
      tl.fromTo(cols, { xPercent: i => [108, 0, -108][i], y: i => [40, 0, 40][i], rotate: i => [-14, 0, 14][i] }, { xPercent: 0, y: i => [26, 0, 26][i], rotate: i => [-6, 0, 6][i], ease: 'back.out(1.4)', duration: 1 }, 0.15)
        .fromTo('.tinfo', { opacity: 0, y: 30 }, { opacity: 1, y: 0, stagger: 0.12, duration: 0.5 }, 0.9)
        .to({}, { duration: 0.6 });
      return () => { prog.fan = 1; prog.vs = 1; };
    }
    prog.fan = 1; prog.vs = 1;
    gsap.fromTo('#vcL', { xPercent: -60 * M, rotate: REDUCED ? -6 : -18, opacity: REDUCED ? 0 : 1 }, { xPercent: 0, rotate: -6, opacity: 1, scrollTrigger: { trigger: '.versus', start: 'top 80%', end: 'top 30%', scrub: true } });
    gsap.fromTo('#vcR', { xPercent: 60 * M, rotate: REDUCED ? 5 : 18, opacity: REDUCED ? 0 : 1 }, { xPercent: 0, rotate: 5, opacity: 1, scrollTrigger: { trigger: '.versus', start: 'top 80%', end: 'top 30%', scrub: true } });
    $$('.tcol').forEach((c, i) => gsap.fromTo(c, { y: 90 * M, rotate: [-8, 6, -6][i] * M, opacity: 0 }, { y: 0, rotate: [-3, 2, -2][i] * M, opacity: 1, ease: 'back.out(1.6)', scrollTrigger: { trigger: c, start: 'top 92%', end: 'top 55%', scrub: true } }));
  });
  // join: cards drop in (the wrapper moves, so the card's own hover/selected motion never fights the scroll)
  gsap.fromTo('.price-wrap', { y: 70 * M, opacity: 0, rotate: () => gsap.utils.random(-14, 14) * M }, { y: 0, opacity: 1, rotate: 0, clearProps: 'transform', stagger: 0.12, ease: 'back.out(2)', scrollTrigger: { trigger: '.prices', start: 'top 90%', end: 'top 55%', scrub: true } });
  ScrollTrigger.create({ trigger: '#join .lead', start: 'top 85%', once: true, onEnter: () => { const el = $('.count'); const o = { v: 0 }; gsap.to(o, { v: 100, duration: REDUCED ? 0.1 : 1.6, ease: 'power3.out', onUpdate: () => (el.textContent = Math.round(o.v)) }); } });
  $('.join').addEventListener('focusin', e => { if (e.target.closest('.join-form') && !isInView($('.join-form'))) goto('join'); });
}
const isInView = el => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };

/* =========================================================================
   3D layer
   ========================================================================= */
const WORDS = __WORDS__;
let renderer, scene, camera, glLost = false;
const U = { time: { value: 0 }, wind: { value: 0 } };
const items = [];      // everything pinned to the DOM
const pickables = [];
const furMats = [], furMeshes = [];
const CAM_Z = 40, FOV = 22;
const Q = { dpr: Math.min(window.devicePixelRatio || 1, COARSE ? 1.6 : 1.8), shells: DEBUG && qs.get('shells') ? +qs.get('shells') : COARSE ? 9 : 14 };
const kPx = () => (2 * CAM_Z * Math.tan(THREE.MathUtils.degToRad(FOV / 2))) / innerHeight;

function initGL() {
  renderer = new THREE.WebGLRenderer({ canvas: $('#gl'), antialias: (window.devicePixelRatio || 1) < 1.5, alpha: true, powerPreference: 'high-performance' });
  // if the browser drops the 3D (low memory), carry on with the plain-type version instead of a frozen canvas
  renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); glLost = true; html.classList.add('no-gl'); ScrollTrigger.refresh(); }, false);
  renderer.setPixelRatio(Q.dpr);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(FOV, innerWidth / innerHeight, 1, 120);
  camera.position.set(0, 0, CAM_Z);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.95;
  scene.add(new THREE.HemisphereLight('#ffffff', '#f6d6c6', 1.5));
  const key = new THREE.DirectionalLight('#fff4e4', 2.3); key.position.set(-6, 10, 9); scene.add(key);
  const rim = new THREE.DirectionalLight('#cdd8ff', 1.3); rim.position.set(8, 3, -6); scene.add(rim);
}

/* ---------- materials ---------- */
function feltCanvas(size = 256, strokes = 6000) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); g.fillStyle = '#808080'; g.fillRect(0, 0, size, size); g.lineCap = 'round';
  for (let i = 0; i < strokes; i++) {
    const x = Math.random() * size, y = Math.random() * size, a = Math.random() * 6.28, l = 1 + Math.random() * 4, v = (80 + Math.random() * 100) | 0;
    g.strokeStyle = `rgba(${v},${v},${v},.35)`; g.lineWidth = 0.8 + Math.random();
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  return c;
}
let feltSrc;
function felt(color, o = {}) {
  if (!feltSrc) { feltSrc = new THREE.CanvasTexture(feltCanvas()); feltSrc.wrapS = feltSrc.wrapT = THREE.RepeatWrapping; }
  const c = new THREE.Color(color);
  const t = feltSrc.clone(); t.repeat.set(o.rx ?? 2, o.rx ?? 2); t.needsUpdate = true;
  return new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.92, metalness: 0, sheen: 0.9, sheenRoughness: 0.55, sheenColor: c.clone().lerp(new THREE.Color('#fff'), 0.5), bumpMap: t, bumpScale: o.bump ?? 0.5, side: o.side ?? THREE.FrontSide });
}
function wobbly(mat, amp, freq = 0.09) {
  const wob = { value: REDUCED ? 0 : amp }, fq = { value: freq };
  mat.userData.wob = wob;
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = U.time; sh.uniforms.uWob = wob; sh.uniforms.uFq = fq;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime, uWob, uFq;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += objectNormal * sin(uTime * 2.1 + position.x * uFq + position.y * uFq * 0.8) * uWob;');
  };
  mat.customProgramCacheKey = () => 'wob-' + mat.type;
  return mat;
}
const balloon = (color, amp = 0.9, fq = 0.09) => wobbly(new THREE.MeshPhysicalMaterial({ color, roughness: 0.16, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06, sheen: 0.25, sheenColor: '#ffffff' }), amp, fq);
const chrome = color => wobbly(new THREE.MeshPhysicalMaterial({ color, roughness: 0.1, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.04, iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessRange: [160, 560], sheen: 0.4, sheenColor: '#ffffff' }), 1.1);

function furMat(color, o = {}) {
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.9, metalness: 0 });
  const u = {
    uFurLen: { value: o.len ?? 0.032 }, uDensity: { value: o.density ?? 52 }, uShells: { value: Q.shells }, uDroop: { value: o.droop ?? 0.3 },
    uWobble: { value: REDUCED ? 0 : o.wobble ?? 0 }, uTip: { value: o.tip ?? 1.12 }, uRoot: { value: o.root ?? 0.7 },
    uColor2: { value: new THREE.Color(o.color2 ?? color) }, uMix2: { value: o.color2 ? 1 : 0 }, uNoise: { value: o.noise ?? 0.02 },
  };
  m.userData.u = u;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u, { uTime: U.time, uWind: U.wind });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTime, uWind, uFurLen, uShells, uDroop, uWobble;
varying float vLayer; varying vec3 vFurPos;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float layer = float(gl_InstanceID) / uShells;
vLayer = layer; vFurPos = position;
if (uWobble > 0.0) { transformed += objectNormal * sin(uTime * 2.0 + position.x * 0.03 + position.y * 0.025) * uWobble; }
transformed += objectNormal * (layer * uFurLen);
transformed.y -= layer * layer * uFurLen * uDroop;
transformed.x += sin(uTime * 1.3 + position.y * 4.0 + position.z * 3.0) * layer * layer * uFurLen * (0.25 + uWind);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uDensity, uTip, uRoot, uMix2, uNoise; uniform vec3 uColor2; varying float vLayer; varying vec3 vFurPos;
float furHash(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(furHash(i), furHash(i + vec3(1,0,0)), f.x), mix(furHash(i + vec3(0,1,0)), furHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(furHash(i + vec3(0,0,1)), furHash(i + vec3(1,0,1)), f.x), mix(furHash(i + vec3(0,1,1)), furHash(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (vLayer > 0.0) {
  vec3 q = vFurPos * uDensity; vec3 cell = floor(q); vec3 f = fract(q) - 0.5;
  vec3 j = vec3(furHash(cell), furHash(cell + 17.13), furHash(cell + 41.71)) - 0.5;
  float d = length(f - j * 0.5);
  float r = furHash(cell + 7.31);
  if (d > (1.0 - vLayer) * (0.42 + 0.38 * r)) discard;
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
if (uMix2 > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, uColor2, smoothstep(0.38, 0.62, vnoise(vFurPos * uNoise)));
diffuseColor.rgb *= mix(uRoot, uTip, vLayer);`);
  };
  m.customProgramCacheKey = () => 'wr2-fur';
  furMats.push(m);
  return m;
}
function fur(geo, mat) {
  const n = Q.shells + 1;
  const im = new THREE.InstancedMesh(geo, mat, n);
  const id = new THREE.Matrix4();
  for (let i = 0; i < n; i++) im.setMatrixAt(i, id);
  im.instanceMatrix.needsUpdate = true;
  furMeshes.push(im);
  return im;
}

/* ---------- geometry from outlines ---------- */
const svgLoader = new SVGLoader();
const svgShapes = d => svgLoader.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`).paths.flatMap(p => SVGLoader.createShapes(p));
const EXTRUDE = {
  balloon: { depth: 6, bevelEnabled: true, bevelThickness: 11, bevelSize: 4.2, bevelSegments: 9, curveSegments: 10 },
  chrome: { depth: 5, bevelEnabled: true, bevelThickness: 9, bevelSize: 3.6, bevelSegments: 8, curveSegments: 10 },
  gold: { depth: 15, bevelEnabled: true, bevelThickness: 1.4, bevelSize: 1.1, bevelSegments: 2, curveSegments: 7 },
};
function smoothGeo(g) {
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  const m = mergeVertices(g, 1e-3);
  m.computeVertexNormals();
  return m;
}
function glyphGeo(shapes, style) {
  let g = new THREE.ExtrudeGeometry(shapes, EXTRUDE[style] || EXTRUDE.balloon);
  if (style !== 'gold') g = smoothGeo(g);
  g.computeBoundingBox();
  const c = new THREE.Vector3(); g.boundingBox.getCenter(c);
  g.translate(-c.x, -c.y, -c.z);
  g.scale(1, -1, -1);
  g.computeVertexNormals();
  return g;
}

/* ---------- 3D words ---------- */
const WORD_STYLE = {
  sweaty: { style: 'chrome', mats: () => [chrome('#b4a9ff')] },
  expert: { style: 'gold', mats: () => { const gold = new THREE.MeshStandardMaterial({ color: '#ffd968', metalness: 0.92, roughness: 0.22 }); const side = new THREE.MeshStandardMaterial({ color: '#f7a0c4', roughness: 0.45 }); return [[gold, side]]; } },
  hate: { style: 'balloon', mats: () => [balloon('#f79bbf')] },
  vs: { style: 'balloon', fur: [{ c: '#f7a3c7', c2: '#ffd96e' }, { c: '#ffd96e', c2: '#f7a3c7' }] },
  fun: { style: 'balloon', fur: [{ c: '#f8a6c8', c2: '#ffd86a' }, { c: '#ffd86a', c2: '#f8a6c8' }, { c: '#f8a6c8', c2: '#ffd86a' }] },
};
function buildWord(el) {
  const key = el.dataset.word, W = WORDS[key], S = WORD_STYLE[key];
  const group = new THREE.Group();
  const [bx1, by1, bx2, by2] = W.box;
  const bcx = (bx1 + bx2) / 2, bcy = (by1 + by2) / 2;
  const mats = S.mats ? S.mats() : null;
  const letters = W.glyphs.map((g, i) => {
    const geo = glyphGeo(svgShapes(g.d), S.style);
    let mesh;
    if (S.fur) { const f = S.fur[i % S.fur.length]; mesh = fur(geo, furMat(f.c, { color2: f.c2, len: 2.4, density: 0.85, droop: 0.15, tip: 1.18, root: 0.72, noise: 0.045, wobble: 0.5 })); }
    else mesh = new THREE.Mesh(geo, mats[0]);
    const holder = new THREE.Group(); holder.add(mesh);
    holder.position.set((g.b[0] + g.b[2]) / 2 - bcx, -((g.b[1] + g.b[3]) / 2 - bcy), 0);
    group.add(holder);
    const proxy = new THREE.Mesh(new THREE.BoxGeometry(g.b[2] - g.b[0], g.b[3] - g.b[1], 20), new THREE.MeshBasicMaterial({ visible: false }));
    holder.add(proxy);
    const toy = { holder, sq: 0, sqv: 0, spin: 0, i };
    proxy.userData.toy = toy; pickables.push(proxy);
    return toy;
  });
  scene.add(group);
  items.push({ kind: 'word', key, el, group, letters, natural: bx2 - bx1, z: 0, enter: 0 });
}

/* ---------- logo letters for the hero ---------- */
function logoLetters() {
  const d = $('#logo path').getAttribute('d');
  const shapes = SVGLoader.createShapes(svgLoader.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}" fill-rule="evenodd"/></svg>`).paths[0]);
  const info = shapes.map(s => { const b = new THREE.Box2(); s.getPoints(8).forEach(p => b.expandByPoint(p)); return { s, b }; });
  const top = info.filter(o => (o.b.min.y + o.b.max.y) / 2 < 520).sort((a, b) => a.b.min.x - b.b.min.x);
  const groups = [];
  top.forEach(o => {
    const g = groups.find(gr => { const ov = Math.min(o.b.max.x, gr.b.max.x) - Math.max(o.b.min.x, gr.b.min.x); return ov > 0.5 * Math.min(o.b.max.x - o.b.min.x, gr.b.max.x - gr.b.min.x); });
    if (g) { g.shapes.push(o.s); g.b.union(o.b); } else groups.push({ shapes: [o.s], b: o.b.clone() });
  });
  return groups.map(g => ({ shapes: g.shapes, h: g.b.max.y - g.b.min.y }));
}

/* ---------- toys ---------- */
const geoCache = {};
const cache = (k, f) => geoCache[k] || (geoCache[k] = f());
function plateGeo(R, t) {
  return cache(`plate${R}${t}`, () => new THREE.LatheGeometry([new THREE.Vector2(0.03, -t / 2), new THREE.Vector2(R * 0.86, -t / 2), new THREE.Vector2(R, -t / 2 + t * 0.28), new THREE.Vector2(R, t / 2 - t * 0.28), new THREE.Vector2(R * 0.86, t / 2), new THREE.Vector2(0.03, t / 2)], 30));
}
const PASTEL = ['#cdb7f3', '#bfe3c8', '#f4b8c8', '#f6cfae', '#ffe08a'];
function dumbbell(ci = 0) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(cache('dbh', () => new THREE.CylinderGeometry(0.05, 0.05, 0.62, 14)), felt('#f3dfc8', { rx: 1, bump: 0.2 })));
  for (const s of [-1, 1]) {
    const a = new THREE.Mesh(plateGeo(0.2, 0.13), felt(PASTEL[ci % 5], { rx: 1, bump: 0.3 })); a.position.y = s * 0.2; g.add(a);
    const b = new THREE.Mesh(plateGeo(0.15, 0.09), felt(PASTEL[(ci + 1) % 5], { rx: 1, bump: 0.3 })); b.position.y = s * 0.3; g.add(b);
  }
  g.rotation.z = Math.PI / 2;
  const w = new THREE.Group(); w.add(g); w.userData.size = 0.8;
  return w;
}
function ballToy(color, color2) {
  const w = new THREE.Group();
  w.add(fur(cache('ball', () => new THREE.SphereGeometry(0.5, 44, 30)), furMat(color, { len: 0.045, density: 34, droop: 0.15, color2, noise: 2.2 })));
  w.userData.size = 1.05;
  return w;
}
function starToy(color = '#ffd34f') {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.2 : 0.5; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  const g = smoothGeo(new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.08, bevelSegments: 6 })); g.center();
  const w = new THREE.Group(); w.add(new THREE.Mesh(g, balloon(color, 0.012, 5))); w.userData.size = 1.1; w.userData.flat = true;
  return w;
}
function heartToy(color = '#f58fb3') {
  const s = new THREE.Shape(); s.moveTo(0, -0.42);
  s.bezierCurveTo(-0.62, 0.02, -0.38, 0.52, 0, 0.22); s.bezierCurveTo(0.38, 0.52, 0.62, 0.02, 0, -0.42);
  const g = smoothGeo(new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.1, bevelSegments: 7, curveSegments: 18 })); g.center();
  const w = new THREE.Group(); w.add(new THREE.Mesh(g, balloon(color, 0.012, 5))); w.userData.size = 1.1; w.userData.flat = true;
  return w;
}
function dropToy() {
  const pts = [];
  for (let i = 0; i <= 28; i++) { const y = -0.48 + (i / 28) * 0.98; const r = y < -0.15 ? Math.sqrt(Math.max(0, 0.33 * 0.33 - (y + 0.15) * (y + 0.15))) : 0.33 * Math.pow(Math.max(0, 1 - (y + 0.15) / 0.65), 1.3); pts.push(new THREE.Vector2(Math.max(r, 0.0001), y)); }
  const g = new THREE.LatheGeometry(pts, 28); g.center();
  const m = new THREE.MeshPhysicalMaterial({ color: '#9fd0ff', roughness: 0.05, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.04, iridescence: 0.5 });
  const w = new THREE.Group(); w.add(new THREE.Mesh(g, m)); w.userData.size = 1;
  return w;
}
function cloudToy() {
  const w = new THREE.Group();
  const m = furMat('#ffffff', { len: 0.05, density: 26, droop: 0.05, tip: 1.05, root: 0.86 });
  [[0, 0, 0, 0.55], [0.55, -0.08, 0, 0.42], [-0.55, -0.1, 0, 0.4], [0.22, 0.32, 0, 0.38], [-0.25, 0.24, 0.05, 0.34]].forEach(([x, y, z, r]) => {
    const s = fur(cache('cl' + r, () => new THREE.SphereGeometry(r, 32, 22)), m); s.position.set(x, y, z); w.add(s);
  });
  w.userData.size = 1.6;
  return w;
}
function kettlebell(color) {
  const w = new THREE.Group();
  w.add(fur(cache('kb', () => new THREE.SphereGeometry(0.42, 40, 28)), furMat(color, { len: 0.035, density: 38 })));
  const h = new THREE.Mesh(cache('kbh', () => new THREE.TorusGeometry(0.26, 0.07, 12, 28, Math.PI * 1.1)), felt('#f3dfc8', { rx: 1 }));
  h.position.y = 0.36; h.rotation.z = -0.05 * Math.PI; w.add(h);
  w.userData.size = 1.1;
  return w;
}
function rolledMat(color) {
  const w = new THREE.Group();
  const r = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.9, 26), felt(color, { rx: 1 })); r.rotation.z = Math.PI / 2; w.add(r);
  w.userData.size = 0.95;
  return w;
}
function proteinTub() {
  const w = new THREE.Group();
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d'); g.fillStyle = '#f7ef9c'; g.fillRect(0, 0, 512, 128); g.fillStyle = '#2b58d1'; g.font = '700 64px "DM Serif Display", Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('PROTEIN', 256, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  w.add(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.25, 0.48, 28), felt('#f6c4d4', { rx: 1 })));
  const lab = new THREE.Mesh(new THREE.CylinderGeometry(0.252, 0.252, 0.2, 28, 1, true), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 })); w.add(lab);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.08, 28), felt('#e8a8bf', { rx: 1 })); lid.position.y = 0.28; w.add(lid);
  w.userData.size = 0.6; w.userData.tex = t; w.userData.redraw = () => { g.fillStyle = '#f7ef9c'; g.fillRect(0, 0, 512, 128); g.fillStyle = '#2b58d1'; g.fillText('PROTEIN', 256, 68); t.needsUpdate = true; };
  return w;
}

/* ---------- fuzzy characters ---------- */
const eyeMat = new THREE.MeshStandardMaterial({ color: '#130c1a', roughness: 0.18 });
const mouthMat = new THREE.MeshStandardMaterial({ color: '#3a1c2c', roughness: 0.6 });
const glassMat = new THREE.MeshStandardMaterial({ color: '#111018', roughness: 0.12, metalness: 0.3 });
function makeChar(o) {
  const color = new THREE.Color(o.color), buff = !!o.buff;
  const H = buff ? 1.32 : 1.22, R = buff ? 0.4 : 0.34, LEG = 0.44;
  const kf = y => (buff ? 0.9 + 0.5 * smooth(0.32, 0.74, y) - 0.32 * smooth(0.8, 1.0, y) : 1.07 - 0.15 * y);
  const surf = y => R * kf(y) * (buff ? 0.82 : 1);
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body); body.position.y = LEG;
  const bg = cache(`body${buff}`, () => {
    const g = new THREE.CapsuleGeometry(R, H - 2 * R, 12, 32, 8); g.translate(0, H / 2, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) / H, k = kf(y); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k * (buff ? 0.82 : 1)); }
    g.computeVertexNormals(); return g;
  });
  body.add(fur(bg, furMat(color, { len: 0.034, density: 46, droop: 0.4 })));
  const limb = felt(color, { rx: 1, bump: 0.3 });
  const face = new THREE.Group(); face.position.y = H * 0.7; body.add(face);
  const fz = surf(0.7) + 0.035; const eyes = [];
  for (const sx of [-1, 1]) { const e = new THREE.Mesh(cache('eye', () => new THREE.SphereGeometry(0.042, 14, 10)), eyeMat); e.position.set(sx * 0.105, 0.02, fz - 0.012); e.scale.set(1, 1.15, 0.6); face.add(e); eyes.push(e); }
  const mouth = new THREE.Mesh(cache('mouth', () => new THREE.TorusGeometry(0.055, 0.014, 6, 18, Math.PI)), mouthMat);
  mouth.position.set(0, -0.12, fz - 0.01);
  if (o.mood === 'happy' || o.mood === 'cool') mouth.rotation.z = Math.PI; else mouth.position.y = -0.15;
  face.add(mouth);
  if (o.mood === 'sad' || o.mood === 'angry') for (const sx of [-1, 1]) { const b = new THREE.Mesh(cache('brow', () => new THREE.CapsuleGeometry(0.011, 0.06, 4, 6)), mouthMat); b.rotation.z = Math.PI / 2 + sx * (o.mood === 'angry' ? -0.45 : 0.38); b.position.set(sx * 0.11, 0.1, fz - 0.015); face.add(b); }
  if (o.glasses) { for (const sx of [-1, 1]) { const l = new THREE.Mesh(cache('lens', () => new RoundedBoxGeometry(0.17, 0.085, 0.03, 2, 0.03)), glassMat); l.position.set(sx * 0.1, 0.02, fz + 0.01); face.add(l); } eyes.forEach(e => (e.visible = false)); }
  const band = fur(cache(`band${buff}`, () => new THREE.TorusGeometry(surf(0.87) + 0.012, 0.05, 10, 40)), furMat(color.clone().lerp(new THREE.Color('#fff'), 0.45), { len: 0.02, density: 60 }));
  band.rotation.x = Math.PI / 2; band.position.y = H * 0.87; body.add(band);
  const arms = [];
  for (const sx of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(sx * (surf(0.58) - 0.01), H * 0.58, 0); body.add(sh);
    const up = new THREE.Mesh(cache(`up${buff}`, () => { const g = new THREE.CapsuleGeometry(buff ? 0.1 : 0.058, buff ? 0.26 : 0.3, 6, 12); g.translate(0, -(buff ? 0.13 : 0.15), 0); return g; }), limb); sh.add(up);
    const el = new THREE.Group(); el.position.y = -(buff ? 0.4 : 0.38); sh.add(el);
    const lo = new THREE.Mesh(cache(`lo${buff}`, () => { const g = new THREE.CapsuleGeometry(buff ? 0.09 : 0.052, buff ? 0.24 : 0.28, 6, 12); g.translate(0, -(buff ? 0.12 : 0.14), 0); return g; }), limb); el.add(lo);
    const hand = new THREE.Mesh(cache(`hand${buff}`, () => new THREE.SphereGeometry(buff ? 0.11 : 0.075, 14, 10)), limb); hand.position.y = -(buff ? 0.36 : 0.37); el.add(hand);
    if (o.dumbbells) { const d = dumbbell(sx > 0 ? 0 : 2); d.scale.setScalar(0.7); d.position.y = -0.37; el.add(d); }
    sh.rotation.z = sx * 0.22;
    arms.push({ sh, el, sx });
  }
  const legs = [];
  for (const sx of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(sx * R * 0.42, LEG, 0); root.add(hip);
    const lg = new THREE.Mesh(cache('leg', () => { const g = new THREE.CapsuleGeometry(0.075, LEG - 0.12, 6, 12); g.translate(0, -(LEG - 0.12) / 2, 0); return g; }), limb); hip.add(lg);
    const foot = new THREE.Mesh(cache('foot', () => new THREE.SphereGeometry(0.1, 14, 10)), limb); foot.scale.set(0.95, 0.55, 1.4); foot.position.set(0, -(LEG - 0.06), 0.05); hip.add(foot);
    legs.push({ hip, sx });
  }
  const w = new THREE.Group(); root.position.y = -(LEG + H) / 2; w.add(root);
  w.userData.size = LEG + H;
  w.userData.char = { root, body, face, eyes, arms, legs, mode: o.mode || 'idle', phase: rnd(0, 6), blinkT: rnd(1, 4) };
  return w;
}
function smooth(a, b, v) { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); }
function animChar(c, t, dt) {
  const ph = t + c.phase;
  c.blinkT -= dt; const blink = c.blinkT < 0.12 ? 0.12 : 1; if (c.blinkT < 0) c.blinkT = rnd(2.2, 5.5);
  c.eyes.forEach(e => (e.scale.y = 1.15 * blink));
  const [aL, aR] = c.arms;
  if (c.mode === 'dance') {
    const w = Math.PI * 2.1, b = Math.abs(Math.sin(ph * w * 0.5));
    c.root.position.y = -0.83 + b * 0.16;
    c.body.rotation.z = Math.sin(ph * w * 0.25) * 0.2;
    aL.sh.rotation.z = -0.5 - 0.9 * (0.5 + 0.5 * Math.sin(ph * w * 0.5)); aR.sh.rotation.z = 0.5 + 0.9 * (0.5 + 0.5 * Math.sin(ph * w * 0.5 + 1.4));
    aL.el.rotation.z = -0.6 * Math.sin(ph * w); aR.el.rotation.z = 0.6 * Math.sin(ph * w + 0.8);
    c.legs[0].hip.rotation.x = Math.sin(ph * w * 0.5) * 0.25; c.legs[1].hip.rotation.x = -Math.sin(ph * w * 0.5) * 0.25;
  } else if (c.mode === 'tired') {
    const sigh = Math.pow(Math.max(0, Math.sin(ph * 0.5)), 10);
    c.body.rotation.x = 0.12 + sigh * 0.12; c.face.rotation.x = 0.2 + sigh * 0.1;
    aL.sh.rotation.z = -0.08; aR.sh.rotation.z = 0.08; aL.el.rotation.x = 0.1; aR.el.rotation.x = 0.1;
    c.body.scale.y = 1 + Math.sin(ph * 1.3) * 0.02 - sigh * 0.04;
  } else if (c.mode === 'lift') {
    aL.sh.rotation.set(-0.2, 0, -0.32); aR.sh.rotation.set(-0.2, 0, 0.32);
    aL.el.rotation.x = -(0.5 + 0.5 * Math.sin(ph * 2.2)) * 2.1; aR.el.rotation.x = -(0.5 + 0.5 * Math.sin(ph * 2.2 + Math.PI)) * 2.1;
  } else if (c.mode === 'throw') {
    const k = 0.5 + 0.5 * Math.sin(ph * 3);
    aL.sh.rotation.set(-1.2 * k, 0, -0.5); aR.sh.rotation.set(-1.4 * k, 0, 0.5);
    c.body.rotation.z = Math.sin(ph * 3) * 0.12;
  } else {
    aL.sh.rotation.z = -0.22 - Math.sin(ph * 1.6) * 0.05; aR.sh.rotation.z = 0.22 + Math.sin(ph * 1.6) * 0.05;
  }
}

/* ---------- pin toys to the page ---------- */
function addToy(obj, o) {
  scene.add(obj);
  if (obj.userData.flat) { o.rx ??= rnd(-0.18, 0.18); o.ry ??= rnd(-0.3, 0.3); o.spin ??= [0, 0, 0]; }
  const it = { sway: obj.userData.flat ? 1 : 0, kind: 'toy', obj, anchor: $(o.anchor), fx: o.fx, fy: o.fy, stacked: o.stacked || null, hideStacked: !!o.hideStacked, z: o.z ?? 0, size: o.size, par: o.par ?? 0, rot: V3(o.rx ?? rnd(-0.6, 0.6), o.ry ?? rnd(-0.6, 0.6), o.rz ?? rnd(-0.4, 0.4)), spin: V3(...(o.spin ?? [rnd(-0.3, 0.3), rnd(-0.4, 0.4), rnd(-0.2, 0.2)])), bob: o.bob ?? 1, ph: rnd(0, 6), sq: 0, sqv: 0, spinK: 0, enter: 0, from: o.from || null, fly: o.fly || null };
  items.push(it);
  const proxy = new THREE.Mesh(cache('toyproxy', () => new THREE.SphereGeometry(0.55, 8, 6)), new THREE.MeshBasicMaterial({ visible: false }));
  proxy.scale.setScalar((obj.userData.size || 1) * 0.9);
  obj.add(proxy); proxy.userData.toy = it; pickables.push(proxy);
  return it;
}
function buildWorld() {
  $$('.word3d').forEach(buildWord);
  // hero: the logo's letters, scattered and fuzzy
  const L = logoLetters();
  const COLS = [['#f7a3c7', '#ffd96e'], ['#c7b8f7', '#f7a3c7'], ['#a9dfb6', '#ffd96e'], ['#ffd96e', '#f7a3c7'], ['#c7b8f7', '#a9dfb6'], ['#f7a3c7', '#c7b8f7']];
  const SPOTS_W = [[0.13, 0.36, 3, 0.26, -0.22], [0.27, 0.15, -2, 0.17, 0.18], [0.83, 0.22, 2, 0.26, 0.2], [0.95, 0.52, 4, 0.22, -0.16], [0.05, 0.62, 1, 0.2, 0.14], [0.8, 0.67, 5, 0.2, -0.14]];
  const SPOTS_T = [[0.17, 0.27, 3, 0.2, -0.2], [0.5, 0.25, -2, 0.12, 0.12], [0.83, 0.28, 2, 0.19, 0.2], [0.14, 0.69, 4, 0.17, -0.16], [0.5, 0.71, 1, 0.15, 0.1], [0.86, 0.68, 5, 0.17, -0.14]];
  L.forEach((lt, i) => {
    const geo = smoothGeo(new THREE.ExtrudeGeometry(lt.shapes, { depth: 28, bevelEnabled: true, bevelThickness: 34, bevelSize: 14, bevelSegments: 7, curveSegments: 9 }));
    geo.computeBoundingBox(); const c = new THREE.Vector3(); geo.boundingBox.getCenter(c); geo.translate(-c.x, -c.y, -c.z); geo.scale(1, -1, -1); geo.computeVertexNormals();
    const [c1, c2] = COLS[i % COLS.length];
    const mesh = fur(geo, furMat(c1, { color2: c2, len: 8, density: 0.24, droop: 0.12, tip: 1.2, root: 0.72, noise: 0.012, wobble: 2.2 }));
    const w = new THREE.Group(); w.add(mesh); w.userData.size = lt.h;
    const it = addToy(w, { anchor: '#heroStage', fx: 0, fy: 0, z: 0, size: 0.18, par: 0, bob: 1.4, rx: rnd(-0.12, 0.12), ry: rnd(-0.22, 0.22), spin: [0, 0, 0] });
    it.sway = 1;
    it.hero = { wide: SPOTS_W[i], tall: SPOTS_T[i], drift: 0.6 + i * 0.22 };
  });
  // hero extras
  addToy(starToy(), { anchor: '#heroStage', fx: 0.62, fy: 0.16, z: 2, size: 0.05 }).hero = { wide: [0.64, 0.17, 2, 0.05, 0.3], tall: null, drift: 1.6 };
  addToy(dumbbell(0), { anchor: '#heroStage', size: 0.14 }).hero = { wide: [0.22, 0.76, 3, 0.15, 0.4], tall: null, drift: 1.1 };
  addToy(ballToy('#f7a3c7', '#c7b8f7'), { anchor: '#heroStage', size: 0.08 }).hero = { wide: [0.95, 0.86, -2, 0.08, 0], tall: null, drift: 0.8 };
  { const t = makeChar({ color: '#ef977f', mood: 'sad', mode: 'tired' }); addToy(t, { anchor: '#heroPhoto', fx: 0.96, fy: 0.92, z: 4, size: 0.13, rx: 0, ry: -0.35, rz: 0, spin: [0, 0, 0], bob: 0.2 }); }
  // sweaty: drips and a towel-ish cloud
  [[0.08, 0.3], [0.2, 0.46], [0.8, 0.32], [0.93, 0.48], [0.36, 0.2]].forEach(([fx, fy], i) => addToy(dropToy(), { anchor: '#sweaty .word3d', fx, fy: fy + 0.5, z: 3, size: 0.038 + (i % 2) * 0.012, rz: rnd(-0.3, 0.3), spin: [0, 0.6, 0], bob: 0.4, fly: { vy: 1 }, hideStacked: fx > 0.15 && fx < 0.85, stacked: { fx: fx < 0.5 ? -0.02 : 1.02, fy: 0.55 } }));
  addToy(ballToy('#a9dfb6', '#ffd96e'), { anchor: '#sweaty', fx: 0.95, fy: 0.84, z: -1, size: 0.1, par: -0.15 });
  addToy(kettlebell('#c7b8f7'), { anchor: '#sweaty', fx: 0.05, fy: 0.2, z: 2, size: 0.11, par: 0.2 });
  // expert: gold rush
  addToy(starToy('#ffd34f'), { anchor: '#expert', fx: 0.06, fy: 0.16, z: 2, size: 0.06, par: -0.1 });
  addToy(starToy('#ffd34f'), { anchor: '#expert', fx: 0.95, fy: 0.2, z: 1, size: 0.045, par: 0.1 });
  addToy(dumbbell(2), { anchor: '#expert', fx: 0.93, fy: 0.86, z: 3, size: 0.14, par: 0.25 });
  { const b = makeChar({ color: '#f6cf4d', buff: true, glasses: true, mood: 'cool', mode: 'lift', dumbbells: true }); addToy(b, { anchor: '#expert .photo', fx: 0.97, fy: 0.02, z: 4, size: 0.2, rx: 0, ry: -0.4, rz: 0, spin: [0, 0, 0], bob: 0.3, stacked: { fx: 0.9, fy: 0.96 } }); }
  // hate: everything gets thrown
  [[proteinTub(), 0.6, 0.12], [rolledMat('#bfe6c9'), 0.06, 0.2], [dumbbell(3), 0.95, 0.88], [ballToy('#ffd96e', '#f7a3c7'), 0.05, 0.84]].forEach(([o, fx, fy], i) => addToy(o, { anchor: '#hate', fx, fy, z: 2 + i, size: 0.1 + (i % 2) * 0.03, par: 0.35 + i * 0.1, spin: [rnd(-1.4, 1.4), rnd(-1.2, 1.2), rnd(-1, 1)] }));
  { const a = makeChar({ color: '#ef8f7a', mood: 'angry', mode: 'throw' }); addToy(a, { anchor: '#hate .ch-photos', fx: 0.04, fy: 0.9, z: 4, size: 0.17, rx: 0, ry: 0.35, rz: 0, spin: [0, 0, 0], bob: 0.3 }); }
  // statement: soft joy
  [['heart', 0.1, 0.24], ['star', 0.87, 0.2], ['ball', 0.92, 0.72], ['heart', 0.15, 0.76], ['cloud', 0.78, 0.86], ['star', 0.24, 0.5], ['ball', 0.06, 0.52]].forEach(([k, fx, fy], i) => {
    const o = k === 'heart' ? heartToy(i % 2 ? '#f7a3c7' : '#f58fb3') : k === 'star' ? starToy() : k === 'cloud' ? cloudToy() : ballToy(i % 2 ? '#c7b8f7' : '#a9dfb6', '#f7a3c7');
    addToy(o, { anchor: '#statement', fx, fy, z: i % 3, size: k === 'cloud' ? 0.2 : k === 'ball' ? 0.11 : 0.1, par: (i % 2 ? 1 : -1) * 0.2 }).hideNarrow = fx > 0.2 && fx < 0.8 && fy > 0.3 && fy < 0.7;
  });
  // creators: sparkle
  addToy(cloudToy(), { anchor: '#crStage', fx: 0.06, fy: 0.2, z: -2, size: 0.16 });
  addToy(starToy(), { anchor: '#crStage', fx: 0.94, fy: 0.2, z: 1, size: 0.05 });
  addToy(starToy('#f7a3c7'), { anchor: '#crStage', fx: 0.9, fy: 0.84, z: 2, size: 0.045 });
  // versus: sad vs happy
  { const s = makeChar({ color: '#a9bfdc', mood: 'sad', mode: 'tired' }); addToy(s, { anchor: '#vcL', fx: 0.08, fy: 1.02, z: 4, size: 0.12, rx: 0, ry: 0.4, rz: 0, spin: [0, 0, 0], bob: 0.2 }); }
  { const h = makeChar({ color: '#f3a5c0', mood: 'happy', mode: 'dance' }); addToy(h, { anchor: '#vcR', fx: 0.95, fy: 1.0, z: 4, size: 0.12, rx: 0, ry: -0.4, rz: 0, spin: [0, 0, 0], bob: 0.1 }); }
  { const h = makeChar({ color: '#f6d34e', mood: 'happy', mode: 'dance' }); addToy(h, { anchor: '#vcR', fx: 1.12, fy: 0.62, z: 2, size: 0.1, rx: 0, ry: -0.6, rz: 0, spin: [0, 0, 0], bob: 0.1 }); }
  addToy(heartToy(), { anchor: '#vsStage', fx: 0.9, fy: 0.16, z: 1, size: 0.06 });
  // join: the crew comes out
  [['#b8a6ef', 0.07, 0.95], ['#a7d9a3', 0.93, 0.93], ['#f5a35e', 0.86, 0.36]].forEach(([c, fx, fy]) => { const h = makeChar({ color: c, mood: 'happy', mode: 'dance' }); addToy(h, { anchor: '#join', fx, fy, z: 3, size: 0.13, rx: 0, ry: fx < 0.5 ? 0.4 : -0.4, rz: 0, spin: [0, 0, 0], bob: 0.1 }); });
  addToy(heartToy(), { anchor: '#join', fx: 0.12, fy: 0.12, z: 1, size: 0.07, par: -0.2 });
  addToy(starToy(), { anchor: '#join', fx: 0.9, fy: 0.08, z: 2, size: 0.055, par: 0.2 });
  addToy(ballToy('#ffd96e', '#f7a3c7'), { anchor: '#join', fx: 0.06, fy: 0.42, z: 0, size: 0.08, par: 0.15 });
}

/* ---------- confetti ---------- */
let confetti;
function makeConfetti() {
  const N = 200, geo = new THREE.SphereGeometry(0.12, 10, 8), m = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  const im = new THREE.InstancedMesh(geo, m, N);
  const cols = ['#f6c6a6', '#bfe6c9', '#f7c2d4', '#fbe39b', '#c9b8f5', '#2b58d1'].map(c => new THREE.Color(c));
  for (let i = 0; i < N; i++) im.setColorAt(i, cols[i % cols.length]);
  im.count = 0; im.frustumCulled = false; scene.add(im);
  const P = Array.from({ length: N }, () => ({ p: V3(), v: V3(), life: 0, s: 1 }));
  const dummy = new THREE.Object3D();
  confetti = {
    burstAt(px, py, n = 110, power = 9) {
      const k = kPx(), ox = (px - innerWidth / 2) * k, oy = -(py - innerHeight / 2) * k;
      let c = 0;
      for (const q of P) { if (q.life > 0) continue; q.p.set(ox + rnd(-0.6, 0.6), oy + rnd(-0.4, 0.4), rnd(0, 6)); q.v.set(rnd(-1, 1) * power * 0.7, rnd(0.4, 1.3) * power, rnd(-0.5, 0.5) * power * 0.4); q.life = rnd(2, 3.4); q.s = rnd(0.6, 1.5); if (++c >= n) break; }
    },
    update(dt) {
      let idx = 0;
      for (const q of P) { if (q.life <= 0) continue; q.life -= dt; q.v.y -= 16 * dt; q.v.multiplyScalar(0.985); q.p.addScaledVector(q.v, dt); dummy.position.copy(q.p); dummy.scale.setScalar(q.s * Math.min(1, q.life * 1.5)); dummy.updateMatrix(); im.setMatrixAt(idx++, dummy.matrix); }
      im.count = idx; if (idx) im.instanceMatrix.needsUpdate = true;
    },
  };
}

/* ---------- per-frame sync ---------- */
const rectCache = new Map();
const rectOf = el => { let r = rectCache.get(el); if (!r) { r = el.getBoundingClientRect(); rectCache.set(el, r); } return r; };
const mouse = { x: 0, y: 0, sx: 0, sy: 0, px: -999, py: -999, moved: false };
addEventListener('pointermove', e => { mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = (e.clientY / innerHeight) * 2 - 1; mouse.px = e.clientX; mouse.py = e.clientY; mouse.moved = true; }, { passive: true });
let lastVsBurst = 0, introT = REDUCED ? 1 : 0;
function place(obj, px, py, z, worldSize, natural) {
  const k = kPx() * (CAM_Z - z) / CAM_Z;
  obj.position.set((px - innerWidth / 2) * k, -(py - innerHeight / 2) * k, z);
  obj.scale.setScalar(Math.max(1e-4, (worldSize * k) / natural));
}
function update(t, dt) {
  rectCache.clear();
  U.time.value = t;
  const vh = innerHeight, vmin = Math.min(innerWidth, innerHeight), tall = heroPortrait(), narrow = innerWidth <= 760, stacked = stackedLayout();
  mouse.sx = lerp(mouse.sx, mouse.x, 0.05); mouse.sy = lerp(mouse.sy, mouse.y, 0.05);
  camera.position.x = mouse.sx * 0.12; camera.position.y = -mouse.sy * 0.08;
  const vel = lenis ? lenis.velocity : 0;
  U.wind.value = Math.min(Math.abs(vel) * 0.02, 1.2);
  for (const it of items) {
    if (it.kind === 'word') {
      const r = rectOf(it.el);
      const on = r.bottom > -vh * 0.5 && r.top < vh * 1.5;
      it.group.visible = on; if (!on) continue;
      // entrance: inflate letter by letter as it rises into view
      const target = it.key === 'vs' ? backOut(range(prog.vs, 0.32, 0.5), 2.2) : range(vh * 0.95 - r.top, 0, vh * 0.5);
      it.enter = SNAP ? target : lerp(it.enter, target, 0.12);
      const k = kPx();
      it.group.position.set((r.left + r.width / 2 - innerWidth / 2) * k, -(r.top + r.height / 2 - vh / 2) * k, it.z);
      const s = (r.width * k * 0.9) / it.natural;
      it.group.scale.setScalar(s);
      it.group.rotation.y = mouse.sx * 0.18; it.group.rotation.x = mouse.sy * 0.12;
      const n = it.letters.length;
      it.letters.forEach((L, i) => {
        L.sqv += (-90 * L.sq - 8 * L.sqv) * dt; L.sq += L.sqv * dt;
        const e = it.key === 'vs' ? clamp(it.enter) : elasticOut(clamp(it.enter * 1.5 - i * (0.5 / n)));
        const sq = 1 + L.sq * 0.3;
        L.holder.scale.set(Math.max(1e-3, e / Math.sqrt(sq)), Math.max(1e-3, e * sq), Math.max(1e-3, e / Math.sqrt(sq)));
        L.holder.rotation.z = (1 - e) * (i % 2 ? 0.6 : -0.6) + Math.sin(t * 1.2 + i) * 0.03;
        L.holder.rotation.x = Math.sin(t * 0.9 + i * 1.7) * 0.06;
        L.holder.children[0].position.y = Math.sin(t * 1.6 + i * 0.9) * 2.2;
        if (L.spin) { const d = L.spin * Math.min(1, dt * 5); L.spin -= d; L.holder.rotation.y += d; if (Math.abs(L.spin) < 0.002) { L.spin = 0; L.holder.rotation.y = 0; } }
      });
      continue;
    }
    // toys
    const r = rectOf(it.anchor);
    const on = r.bottom > -vh * 0.6 && r.top < vh * 1.6 && !(narrow && it.hideNarrow) && !(stacked && it.hideStacked);
    it.obj.visible = on; if (!on) continue;
    let fx = it.fx, fy = it.fy, z = it.z, size = it.size, rz0 = it.rot.z;
    if (stacked && it.stacked) ({ fx, fy } = it.stacked);
    let dy = 0, ddx = 0, extraRot = 0;
    if (it.hero) {
      const sp = tall ? it.hero.tall : it.hero.wide;
      if (!sp) { it.obj.visible = false; continue; }
      [fx, fy, z, size, rz0] = sp;
      const p = prog.hero;
      dy = -p * p * vh * (0.9 + it.hero.drift * 0.5);
      ddx = (fx < 0.5 ? -1 : 1) * p * vmin * 0.1 * it.hero.drift;
      extraRot = p * it.hero.drift * 1.2;
      const drop = elasticOut(clamp(introT * 1.4 - it.hero.drift * 0.25));
      dy += (1 - drop) * -vh * 0.8;
    }
    const cy = r.top + r.height / 2;
    const px = r.left + fx * r.width + ddx;
    const py = r.top + fy * r.height + dy + it.par * (cy - vh / 2);
    { const tg = it.hero ? 1 : range(vh * 1.05 - (r.top + fy * r.height), 0, vh * 0.45); it.enter = SNAP ? tg : lerp(it.enter, tg, 0.1); }
    it.sqv += (-80 * it.sq - 7 * it.sqv) * dt; it.sq += it.sqv * dt;
    const bob = Math.sin(t * 1.3 + it.ph) * 0.012 * vmin * it.bob;
    place(it.obj, px, py + bob, z, size * vmin * elasticOut(clamp(it.enter)) * (1 + it.sq * 0.25), it.obj.userData.size || 1);
    const spinScroll = (cy / vh) * 0.6;
    const sway = it.sway ? Math.sin(t * 0.8 + it.ph) * 0.12 : 0;
    it.obj.rotation.set(it.rot.x + it.spin.x * (t * 0.4 + spinScroll) + sway * 0.5, it.rot.y + it.spin.y * (t * 0.4 + spinScroll) + it.spinK + sway, rz0 + it.spin.z * (t * 0.3 + spinScroll) + extraRot + sway * 0.3);
    if (it.spinK2) { const d = it.spinK2 * Math.min(1, dt * 4); it.spinK2 -= d; it.spinK += d; if (Math.abs(it.spinK2) < 0.002) it.spinK2 = 0; }
    if (it.fly) { const ft = (t * 0.45 + it.ph) % 1; it.obj.position.y -= ft * ft * 3.2; const fade = 1 - ft; it.obj.scale.multiplyScalar(Math.max(0.001, Math.min(1, fade * 4))); }
    const ch = it.obj.userData.char; if (ch) animChar(ch, t, dt);
  }
  // versus burst
  if (prog.vs > 0.5 && lastVsBurst <= 0.5 && prog.vs < 0.8) { const r = $('#vcR').getBoundingClientRect(); confetti.burstAt(r.left + r.width / 2, r.top + r.height * 0.3, 110, 10); sfx('yay'); }
  lastVsBurst = prog.vs;
  confetti.update(dt);
}

/* ---------- picking ---------- */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let hovered = null, pickTick = 0;
function pickAt(cx, cy) {
  ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(pickables.filter(p => p.parent && isShown(p)), false)[0];
  return hit ? hit.object.userData.toy : null;
}
function isShown(o) { while (o) { if (o.visible === false && !o.userData.toy) return false; o = o.parent; } return true; }
function boop(toy) { toy.sqv = (toy.sqv || 0) + 8; if ('spinK2' in toy || toy.kind === 'toy') toy.spinK2 = (toy.spinK2 || 0) + Math.PI * 2; else toy.spin = (toy.spin || 0) + Math.PI * 2; sfx('boop'); }
function hoverToys() {
  mouse.moved = false;
  const el = document.elementFromPoint(mouse.px, mouse.py);
  const overUI = el && el.closest('a,button,input,label,.join-form,.nav');
  const toy = overUI ? null : pickAt(mouse.px, mouse.py);
  if (toy !== hovered) { hovered = toy; $('#boop').classList.toggle('show', !!toy); document.body.style.cursor = toy ? 'pointer' : ''; }
  if (toy) { $('#boop').style.left = mouse.px + 'px'; $('#boop').style.top = mouse.py + 'px'; }
}
let downAt = null;
const overUI = t => !!(t && t.closest && t.closest('a,button,input,label,.join-form,.nav'));
addEventListener('pointerdown', e => {
  downAt = null;
  if (!renderer || overUI(e.target)) return;
  if (e.pointerType === 'mouse') { const toy = pickAt(e.clientX, e.clientY); if (toy) boop(toy); return; }
  downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
});
addEventListener('pointerup', e => {
  if (!downAt) return;
  const tap = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 12 && performance.now() - downAt.t < 450;
  downAt = null;
  if (tap) { const toy = pickAt(e.clientX, e.clientY); if (toy) boop(toy); }
});
addEventListener('pointercancel', () => (downAt = null));

/* =========================================================================
   Boot
   ========================================================================= */
function resize() {
  if (!renderer) return;
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

const pctEl = $('#pct');
const waitImages = () => Promise.all($$('main img').filter(img => img.loading !== 'lazy').map(img => (img.complete ? 1 : new Promise(r => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); }))));
const fontsReady = Promise.all([document.fonts.load('400 64px "DM Serif Display"'), document.fonts.load('italic 400 64px "DM Serif Display"'), document.fonts.load('500 18px "DM Sans"')]).catch(() => {});
const timeout = ms => new Promise(r => setTimeout(r, ms));

/* ---------- render quality follows the device: step down if frames run slow ---------- */
const QL = { level: 0, acc: 0, n: 0, start: 0, settleUntil: Infinity };
const qualityLevels = () => [[Q.dpr, Q.shells], [Math.min(Q.dpr, 1.4), Q.shells], [Math.min(Q.dpr, 1.15), Math.max(6, Math.round(Q.shells * 0.7))], [1, Math.max(5, Math.round(Q.shells * 0.5))], [0.75, Math.max(4, Math.round(Q.shells * 0.35))]];
function setQuality(l) {
  const [dpr, shells] = qualityLevels()[l]; QL.level = l;
  renderer.setPixelRatio(dpr); renderer.setSize(innerWidth, innerHeight, false);
  furMats.forEach(m => (m.userData.u.uShells.value = shells));
  furMeshes.forEach(m => (m.count = Math.min(m.userData.full || m.count, shells + 1)));
}
function watchFrames(ms, now) {
  if ((DEBUG && !qs.has('aq')) || now < QL.settleUntil || ms > 3000 || QL.level >= qualityLevels().length - 1) return;
  if (!QL.n) QL.start = now;
  QL.acc += ms; QL.n++;
  if (now - QL.start < 1200 || QL.n < 8) return; // judge ~1.2s windows
  const avg = QL.acc / QL.n; QL.acc = 0; QL.n = 0;
  if (avg > 22) { setQuality(QL.level + 1); QL.settleUntil = now + 1000; } // slower than ~45fps: step down
}
document.addEventListener('visibilitychange', () => { QL.acc = 0; QL.n = 0; if (QL.settleUntil !== Infinity) QL.settleUntil = performance.now() + 800; }); // a tab switch isn't a slow frame

/* ---------- upload every mesh and texture once, behind the loader, so first sight of a section never stutters ---------- */
function warmUp() {
  const hidden = [], culled = [];
  scene.traverse(o => { if (!o.visible) { hidden.push(o); o.visible = true; } if (o.isMesh && o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
  renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1); renderer.setViewport(0, 0, 1, 1);
  try { renderer.render(scene, camera); } finally {
    renderer.setScissorTest(false); renderer.setSize(innerWidth, innerHeight, false);
    hidden.forEach(o => (o.visible = false)); culled.forEach(o => (o.frustumCulled = true));
  }
}

function startLoop() {
  let last = performance.now(); const t0 = last;
  gsap.ticker.add(() => {
    if (glLost) return;
    const now = performance.now(), ms = now - last; last = now;
    const dt = Math.min(ms / 1000, 0.05);
    if (mouse.moved && ++pickTick % 4 === 0) hoverToys();
    update((now - t0) / 1000, dt);
    renderer.render(scene, camera);
    watchFrames(ms, now);
    if (DEBUG) window.__wrFrames = (window.__wrFrames || 0) + 1;
  });
}

let revealed = false;
function reveal() {
  if (revealed) return; revealed = true;
  html.classList.add('ready');
  const tl = gsap.timeline();
  tl.to('.loader-logo', { scaleY: 0.55, scaleX: 1.25, duration: 0.22, ease: 'power2.in' })
    .to('.loader-logo', { scaleY: 1.3, scaleX: 0.85, y: -40, opacity: 0, duration: 0.3, ease: 'power2.out' })
    .to('.loader-line', { opacity: 0, duration: 0.2 }, '<')
    .to('.loader-card', { width: () => innerWidth - 2 * parseFloat(getComputedStyle($('.frame')).top), height: () => innerHeight - 2 * parseFloat(getComputedStyle($('.frame')).top), duration: 0.75, ease: 'power3.inOut' }, '-=0.05')
    .to('#loader', { opacity: 0, duration: 0.35 })
    .set('#loader', { display: 'none' })
    .add(() => DEBUG && console.log(`[wr] loader gone at ${Math.round(performance.now())}ms`));
  tl.fromTo('.hero .lead', { y: 30, opacity: 0 }, { y: 0, opacity: 1, duration: 0.7, ease: 'back.out(2)' }, '-=0.2')
    .fromTo('#heroPhoto', { scale: 0.6, rotate: -14, opacity: 0 }, { scale: 1, rotate: -3, opacity: 1, duration: 1, ease: 'elastic.out(1, 0.6)' }, '-=0.5')
    .fromTo('.hero .mega', { yPercent: 60, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.9, ease: 'power3.out' }, '-=0.8')
    .to({ v: 0 }, { v: 1, duration: REDUCED ? 0.01 : 1.6, ease: 'none', onUpdate() { introT = this.targets()[0].v; } }, '-=0.9')
    .add(() => { lenis?.start(); QL.settleUntil = performance.now() + 2500; }, '-=1.2')
    .to('#cue', { autoAlpha: 1, duration: 0.5, ease: 'power1.out' }, '-=0.5');
  if (DEBUG) {
    gsap.globalTimeline.timeScale(20);
    window.__wr = { ready: true, quality: () => QL.level, to: (sel, f = 0) => { const el = $(sel); const y = el.getBoundingClientRect().top + scrollY + f * el.offsetHeight; if (lenis) lenis.scrollTo(y, { immediate: true, force: true }); else scrollTo(0, y); ScrollTrigger.update(); } };
    setTimeout(() => gsap.globalTimeline.timeScale(1), 1500);
  }
}
// if anything goes wrong while starting, still hand over a usable, scrollable page
function failSafe(err) {
  if (revealed) return; revealed = true;
  if (err) console.warn('Wiggle Room: started in simple mode.', err);
  if (!renderer) html.classList.add('no-gl');
  html.classList.add('ready');
  const l = $('#loader'); if (l) l.style.display = 'none';
  gsap.set('#cue', { autoAlpha: 1 });
  introT = 1; lenis?.start();
}

const bootT0 = performance.now();
async function boot(data) {
  setupPlans(data || {});
  let pct = 0; const tick = setInterval(() => { pct = Math.min(96, pct + 3 + Math.random() * 7); pctEl.textContent = Math.round(pct); }, 90);
  const watchdog = setTimeout(() => failSafe(new Error('startup took too long')), 15000);
  try {
    await Promise.race([Promise.all([fontsReady, waitImages()]), timeout(4000)]);
    const T = (n, t0) => DEBUG && console.log(`[wr] ${n} ${Math.round(performance.now() - t0)}ms`);
    let t0 = performance.now(); T('wait', bootT0);
    if (glOK) {
      try { initGL(); buildWorld(); makeConfetti(); furMeshes.forEach(m => (m.userData.full = m.count)); }
      catch (err) { console.warn('3D layer off:', err); html.classList.add('no-gl'); renderer = null; }
    }
    T('build', t0); t0 = performance.now();
    buildMotion();
    ScrollTrigger.refresh();
    T('motion', t0); t0 = performance.now();
    if (renderer) {
      scene.traverse(o => { if (o.userData?.redraw) o.userData.redraw(); });
      update(0, 0.016);
      try { // precompile every shader now; async where the browser can compile in parallel (checked quietly first: Safari can't)
        if (renderer.extensions.has('KHR_parallel_shader_compile')) await Promise.race([renderer.compileAsync(scene, camera), timeout(6000)]);
        else renderer.compile(scene, camera);
      } catch (e) {}
      T('compile', t0); t0 = performance.now();
      try { warmUp(); } catch (e) { DEBUG && console.log('[wr] warmUp failed', e); }
      T('warmUp', t0);
      startLoop();
    }
  } catch (err) {
    clearInterval(tick); clearTimeout(watchdog); failSafe(err); return;
  }
  clearInterval(tick); clearTimeout(watchdog); pctEl.textContent = 100;
  reveal();
}
if (window.claude?.hot?.ready) window.claude.hot.ready(boot);
else boot(window.claude?.hot?.data ?? {});
