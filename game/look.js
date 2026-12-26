/* What makes the picture: the models from tools/game_art, the wet ground and its reflections. */
import * as T from 'three';
import { GLTFLoader } from './lib/GLTFLoader.js';
import { mergeGeometries } from './lib/BufferGeometryUtils.js';
const { PI, floor, min, max } = Math;
export const HOUSES = ['cumba', 'levanten', 'neoklasik', 'beton', 'sari', 'tas'], CARS = ['hatch', 'sedan', 'van'];
const houses = {}, models = {}, tiles = {};

/* ---------- loading ---------- */
const picture = async (name, colour) => { const t = await new T.TextureLoader().loadAsync(`art/${name}.webp`); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; if (colour) t.colorSpace = T.SRGBColorSpace; return t; };
export async function load(progress = () => {}) {
  const loader = new GLTFLoader(), jobs = []; let done = 0; const add = p => jobs.push(p.then(() => progress(++done / jobs.length)));
  for (const n of HOUSES) add(Promise.all([loader.loadAsync(`art/${n}.glb`), picture(n, true)]).then(([g, map]) => { const m = g.scene.getObjectByProperty('isMesh', true); map.flipY = false; houses[n] = { near: m.geometry, far: coarse(m.geometry, 0.09), plain: coarse(m.geometry, 0.6), material: new T.MeshBasicMaterial({ map, toneMapped: false }) }; m.geometry.computeBoundingBox(); houses[n].high = m.geometry.boundingBox.max.y; }));
  for (const n of CARS) for (const far of ['', '_far']) add(loader.loadAsync(`art/${n}${far}.glb`).then(g => { const parts = {}; g.scene.traverse(o => { if (o.isMesh) parts[o.material.name] = o.geometry; }); models[n + far] = parts; }));
  for (const n of ['asphalt', 'pavement']) add(Promise.all([picture(n, true), picture(n + '_n'), picture(n + '_r')]).then(([map, normalMap, roughnessMap]) => { tiles[n] = { map, normalMap, roughnessMap }; }));
  add(picture('water_n').then(normalMap => { tiles.water = { normalMap }; })); add(picture('wet').then(t => { shared.wet.value = t; })); await Promise.all(jobs);
}
/* the same house without its small parts, for far away */
function coarse(g, area) {
  const p = g.attributes.position, i = g.index.array, keep = [], a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  for (let k = 0; k < i.length; k += 3) { a.fromBufferAttribute(p, i[k]); b.fromBufferAttribute(p, i[k + 1]).sub(a); c.fromBufferAttribute(p, i[k + 2]).sub(a); if (b.cross(c).length() / 2 > area) keep.push(i[k], i[k + 1], i[k + 2]); }
  const f = new T.BufferGeometry(); for (const n of ['position', 'uv']) f.setAttribute(n, g.attributes[n]); f.setIndex(keep); return f;
}

/* ---------- cars: paint, everything else, and the parts that glow ---------- */
const PARTS = { glass: ['#04040a', 0.06], dark: ['#0a0a0e', 0.5], tyre: ['#08080a', 0.9], rim: ['#9a9aa6', 0.25], chrome: ['#c4c4d0', 0.12], plate: ['#c9c9d2', 0.5], stripe: ['#efe9f6', 0.3], front: ['#5b5a66', 0.15], rear: ['#45070f', 0.15], sign: ['#6a6656', 0.4] };
const GLOW = { front: '#fff1d6', rear: '#ff1236', sign: '#ffe9b8' };
const tinted = (geometry, colour, rough) => { const g = geometry.clone(), c = new T.Color(colour), n = g.attributes.position.count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b, rough], i * 4); g.setAttribute('color', new T.BufferAttribute(a, 4)); return g; };
export const trim = new T.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 1 }); // the fourth colour number is the roughness
trim.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vColor.a;'); };
const glow = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), paints = new Map(), cache = new Map();
const paint = colour => { if (!paints.has(colour)) paints.set(colour, new T.MeshPhysicalMaterial({ color: colour, roughness: 0.42, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 })); return paints.get(colour); };
function pieces(kind, { stripes = false, sign = false, lit = false, far = false }) {
  const key = [kind, stripes, sign, lit, far].join(); if (cache.has(key)) return cache.get(key);
  const m = models[kind + (far ? '_far' : '')], rest = [], light = [];
  for (const [n, g] of Object.entries(m)) { if (n === 'paint' || (n === 'stripe' && !stripes) || (n === 'sign' && !sign)) continue; if (lit && GLOW[n]) light.push(tinted(g, GLOW[n], 1)); else rest.push(tinted(g, ...PARTS[n])); }
  const out = [m.paint, mergeGeometries(rest), light.length ? mergeGeometries(light) : null]; cache.set(key, out); return out;
}
let turn = 0;
export function car(colour, { mine = false, taxi = false, lit = false, kind = null } = {}) {
  const type = mine ? 'hatch' : taxi ? 'sedan' : kind ?? ['sedan', 'hatch', 'sedan', 'van', 'hatch'][turn++ % 5], g = new T.Group(), lod = new T.LOD();
  for (const far of mine ? [false] : [false, true]) { const [a, b, c] = pieces(type, { stripes: mine, sign: taxi, lit: lit || mine, far }), shape = new T.Group(), body = new T.Mesh(a, paint(colour)); body.castShadow = true; shape.add(body, new T.Mesh(b, trim)); if (c) shape.add(new T.Mesh(c, glow)); lod.addLevel(shape, far ? 16 : 0); }
  g.add(lod); g.userData.kind = type; return g;
}
/* many parked cars at once. spots: { x, y, yaw, colour } */
export function carPark(spots) {
  const g = new T.Group(), white = new T.MeshStandardMaterial({ roughness: 0.3, metalness: 0.3 }), M = new T.Matrix4(), Q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), one = new T.Vector3(1, 1, 1);
  CARS.forEach((kind, k) => { const mine = spots.filter((_, i) => (i * 7 + (i >> 2)) % 5 % 3 === k); pieces(kind, { far: true }).forEach((geometry, j) => { if (!geometry) return; const m = new T.InstancedMesh(geometry, j ? trim : white, mine.length); mine.forEach((s, i) => { m.setMatrixAt(i, M.compose(new T.Vector3(s.x, 0, -s.y), Q.setFromAxisAngle(up, s.yaw), one)); if (!j) m.setColorAt(i, new T.Color(s.colour)); }); m.castShadow = !j; g.add(m); }); });
  return g;
}
export const isShared = g => [...cache.values()].some(p => p.includes(g)) || Object.values(houses).some(h => h.near === g || h.far === g || h.plain === g);

/* ---------- shop names: one picture with all of them, one little board per house ---------- */
const NAMES = ['KAHVE', 'KİTAP', 'ECZANE', 'MARKET', 'DÖNER', 'OTEL', 'ÇAY EVİ', 'BÖREK', 'SİMİT', 'PLAK', 'BERBER', 'LOKUM', 'MEYHANE', 'ÇİÇEK', 'TERZİ', 'BALIK'], TINTS = [['#ffd9ea', '#ff2f86'], ['#e2f6ff', '#2f9dff'], ['#e0ffea', '#22d67a'], ['#fff3d8', '#ffb347'], ['#ffe0e2', '#ff3a4e'], ['#f0e2ff', '#a259ff']];
let board;
function signs(blocks) {
  if (!board) {
    const c = document.createElement('canvas'), q = c.getContext('2d'); c.width = 1024; c.height = 1024;
    q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = '88px Anton'; NAMES.forEach((n, i) => { const x = 256 + i % 2 * 512, y = 66 + floor(i / 2) * 128, [ink, neon] = TINTS[i % 6]; q.letterSpacing = '6px'; q.shadowColor = neon; q.shadowBlur = 26; q.fillStyle = neon; q.fillText(n, x, y); q.shadowBlur = 10; q.fillStyle = ink; q.fillText(n, x, y); });
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; board = new T.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false });
    board.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 cell;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2((uv.x + cell.x) / 2.0, (uv.y + 7.0 - cell.y) / 8.0);'); };
  }
  const g = new T.PlaneGeometry(4.4, 1.1), cell = new Float32Array(blocks.length * 2), m = new T.InstancedMesh(g, board, blocks.length), M = new T.Matrix4(), Q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), one = new T.Vector3(1, 1, 1);
  blocks.forEach((b, i) => { const n = (i * 7 + (i >> 3)) % 16, yaw = b.yaw + (b.side < 0 ? PI : 0), out = 4.5 + 0.27, x = b.x + Math.sin(yaw) * out + Math.cos(yaw) * 0.975, y = b.y - Math.cos(yaw) * out + Math.sin(yaw) * 0.975; cell[i * 2] = n % 2; cell[i * 2 + 1] = floor(n / 2); m.setMatrixAt(i, M.compose(new T.Vector3(x, 3.28, -y), Q.setFromAxisAngle(up, yaw), one)); });
  g.setAttribute('cell', new T.InstancedBufferAttribute(cell, 2)); m.frustumCulled = false; return m;
}

/* ---------- houses, in groups of neighbours so that the ones out of sight cost nothing ---------- */
export function terrace(blocks) {
  const g = new T.Group(), groups = new Map(), M = new T.Matrix4(), up = new T.Vector3(0, 1, 0), one = new T.Vector3(1, 1, 1);
  blocks.forEach((b, i) => { const n = HOUSES[(i * 5 + (i >> 2)) % 6], key = [floor(b.x / 70), floor(b.y / 70), n].join(); if (!groups.has(key)) groups.set(key, { n, list: [] }); groups.get(key).list.push({ ...b, i }); });
  for (const { n, list } of groups.values()) {
    const h = houses[n], m = new T.InstancedMesh(h.near, h.material, list.length);
    list.forEach((b, i) => { const yaw = b.yaw + (b.side < 0 ? PI : 0), x = b.x + Math.sin(yaw) * 4.5, y = b.y - Math.cos(yaw) * 4.5; m.setMatrixAt(i, M.compose(new T.Vector3(x, 0, -y), new T.Quaternion().setFromAxisAngle(up, yaw), one)); const v = 0.82 + (b.i * 37 % 11) / 11 * 0.3; m.setColorAt(i, new T.Color(v * (1 + (b.i % 3 - 1) * 0.05), v, v * (1 + (b.i % 4 - 1.5) * 0.04))); });
    m.computeBoundingSphere(); g.add(m); m.userData.house = h;
  }
  g.add(signs(blocks));
  g.update = (p, sight) => { for (const m of g.children) { if (!m.userData.house) continue; const s = m.boundingSphere, d = Math.hypot(s.center.x - p.x, s.center.z - p.z) - s.radius; const h = m.userData.house; m.visible = d < sight; m.geometry = d < 30 ? h.near : d < 90 ? h.far : h.plain; } };
  return g;
}

/* ---------- wet ground: the street below is a second picture of the street above ---------- */
export const ripple = t => { const n = tiles.water?.normalMap; if (n) n.offset.set(t * 0.006, t * 0.004); };
const shared = { wet: { value: null }, mirror: { value: null }, mirrorAt: { value: new T.Matrix4() }, mirrorOn: { value: 0 }, rain: { value: 0 } };
export const wetter = on => { shared.rain.value = on ? 1 : 0; };
const grounds = new Map();
export function ground(kind, colour = '#ffffff', shine = 1) {
  const key = kind + colour + shine; if (grounds.has(key)) return grounds.get(key);
  const m = new T.MeshStandardMaterial({ ...tiles[kind], color: colour, envMapIntensity: 0.5 }); m.normalScale.setScalar(kind === 'asphalt' ? 0.7 : 0.9); if (kind === 'water') { m.roughness = 0.35; m.normalMap.repeat.set(0.18, 0.18); }
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, shared); s.uniforms.shine = { value: shine };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace; varying vec4 vMirror; uniform mat4 mirrorAt;').replace('#include <project_vertex>', '#include <project_vertex>\nvPlace = (modelMatrix * vec4(transformed, 1.0)).xyz; vMirror = mirrorAt * vec4(vPlace, 1.0);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace; varying vec4 vMirror; uniform sampler2D wet, mirror; uniform float mirrorOn, shine, rain;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float puddle = ${kind === 'water' ? '0.0' : 'smoothstep(0.50 - 0.20 * rain, 0.74 - 0.14 * rain, texture2D(wet, vPlace.xz / 31.0).g) * shine'}, damp = (0.30 + 0.70 * puddle) * shine;
        roughnessFactor = mix(roughnessFactor, 0.34, puddle); diffuseColor.rgb *= 1.0 - 0.45 * damp;`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, puddle * 0.92));')
      .replace('#include <opaque_fragment>', `
        vec3 eyeDir = normalize(cameraPosition - vPlace); float fres = 0.05 + 0.95 * pow(1.0 - clamp(eyeDir.y, 0.0, 1.0), 4.0);
        vec3 tilt = inverseTransformDirection(normal, viewMatrix); float blurry = mix(3.6, 0.6, puddle);
        vec2 at = vMirror.xy / vMirror.w + tilt.xz * mix(0.05, 0.02, puddle); vec3 seen = vec3(0.0); // light smears downwards on a wet road
        for (int i = -2; i <= 2; i++) seen += texture2D(mirror, at + vec2(0.0, float(i) * mix(0.022, 0.004, puddle)), blurry).rgb;
        outgoingLight += seen * 0.2 * mirrorOn * damp * mix(0.75, 1.15, puddle) * fres;
        #include <opaque_fragment>`);
  };
  grounds.set(key, m); return m;
}
const under = new T.PerspectiveCamera(), target = new T.WebGLRenderTarget(512, 256, { generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, type: T.HalfFloatType }), v = new T.Vector3(), w = new T.Vector3();
export function reflect(gl, scene, eye, hide, on = true) {
  shared.mirrorOn.value = on ? 1 : 0; shared.mirror.value = target.texture; if (!on) return;
  const width = min(720, max(200, floor(gl.domElement.width * 0.4))), height = floor(width / eye.aspect); if (target.width !== width || target.height !== height) target.setSize(width, height);
  eye.updateMatrixWorld(); eye.getWorldPosition(v); eye.getWorldDirection(w).add(v); under.position.set(v.x, -v.y, v.z); under.up.set(0, -1, 0); under.lookAt(w.x, -w.y, w.z); under.projectionMatrix.copy(eye.projectionMatrix); under.updateMatrixWorld();
  shared.mirrorAt.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(under.projectionMatrix).multiply(under.matrixWorldInverse);
  const shown = hide.map(o => o.visible), shadows = gl.shadowMap.autoUpdate; hide.forEach(o => { o.visible = false; }); shared.mirrorOn.value = 0; gl.shadowMap.autoUpdate = false;
  gl.setRenderTarget(target); gl.clear(); gl.render(scene, under); gl.setRenderTarget(null); shared.mirrorOn.value = 1; gl.shadowMap.autoUpdate = shadows; hide.forEach((o, i) => { o.visible = shown[i]; });
}
/* rain: short streaks in a box around the camera; every drop falls through the box and starts again at the top */
export function rainfall(count = 1400) {
  const v = new Float32Array(count * 6), end = new Float32Array(count * 2); for (let i = 0; i < count; i++) { const p = [Math.random(), Math.random(), Math.random()]; v.set([...p, ...p], i * 6); end[i * 2 + 1] = 1; }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(v, 3)); g.setAttribute('end', new T.BufferAttribute(end, 1));
  const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { time: { value: 0 }, eye: { value: new T.Vector3() }, rush: { value: new T.Vector3() } },
    vertexShader: 'attribute float end; uniform float time; uniform vec3 eye, rush; varying float fade; void main() { vec3 size = vec3(34.0, 26.0, 34.0), p = position * size; p.y -= time * (17.0 + 5.0 * position.x); p = mod(p - eye, size) - size * 0.5; fade = (1.0 - end) * smoothstep(1.5, 5.0, length(p)); p += eye + end * (vec3(0.03, 0.7, 0.0) - rush * 0.03); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }',
    fragmentShader: 'varying float fade; void main() { gl_FragColor = vec4(0.78, 0.80, 1.0, 0.05 + 0.33 * fade); }' });
  const o = new T.LineSegments(g, m); o.frustumCulled = false; o.visible = false; o.fall = (t, eye, x, z) => { m.uniforms.time.value = t % 1000; m.uniforms.eye.value.copy(eye); m.uniforms.rush.value.set(x, 0, z); }; return o;
}
/* what shiny paint reflects: the street itself, photographed once in all directions */
export function surroundings(gl, scene, x, y, z) {
  const box = new T.WebGLCubeRenderTarget(128, { type: T.HalfFloatType }), cube = new T.CubeCamera(0.5, 400, box); cube.position.set(x, y, z); cube.updateMatrixWorld(); cube.update(gl, scene); const p = new T.PMREMGenerator(gl), out = p.fromCubemap(box.texture); box.dispose(); p.dispose(); return out;
}
