/* What makes the picture: the models from tools/game_art, the wet ground and its reflections. */
import * as T from 'three';
import { GLTFLoader } from './lib/GLTFLoader.js';
import { mergeGeometries } from './lib/BufferGeometryUtils.js';
const { PI, floor, min, max } = Math;
/* houses: the kinds each of the five places has. marks: its big buildings. things: what stands on the pavement. */
export const HOUSES = [['levanten', 'neoklasik', 'sari', 'tas', 'cumba'], ['apartman', 'ahsap', 'beton', 'sari'], ['apartman', 'beton', 'cumba', 'levanten', 'ahsap'], ['tugla', 'tas', 'cumba', 'neoklasik'], ['cam', 'beton', 'cam', 'apartman', 'neoklasik']], CARS = ['hatch', 'sedan', 'van'];
const MARKS = [['cami', 'kule', 'vapur', 'tram'], ['cami', 'saray', 'saat', 'vapur'], ['cami', 'vapur'], ['kule', 'cami', 'vapur'], ['cami', 'saat', 'vapur']], THINGS = ['agac', 'masa', 'simit', 'durak', 'motor', 'cop', 'isik', 'metro', 'olta', 'tezgah', 'pisi', 'anit', 'kartal', 'boga', 'kedi', 'fistik', 'mese', 'servi', 'cali'], LEAFY = { agac: 3.9, fistik: 7.6, mese: 4.6, servi: 0.6 };
const houses = {}, marks = {}, things = {}, models = {}, tiles = {};

/* ---------- loading ---------- */
const picture = async (name, colour) => { const t = await new T.TextureLoader().loadAsync(`art/${name}.webp`); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; if (colour) t.colorSpace = T.SRGBColorSpace; return t; };
/* Loads what place k needs. What the other places need comes later: the answer is a promise for it. */
export async function load(k, progress = () => {}) {
  const loader = new GLTFLoader(), jobs = []; let done = 0; const add = p => jobs.push(p.then(() => progress(++done / jobs.length)));
  const house = n => Promise.all([loader.loadAsync(`art/${n}.glb`), picture(n, true)]).then(([g, map]) => { const m = g.scene.getObjectByProperty('isMesh', true); map.flipY = false; houses[n] = { near: m.geometry, far: coarse(m.geometry, 0.09), plain: coarse(m.geometry, 0.6), material: new T.MeshBasicMaterial({ map, toneMapped: false }) }; m.geometry.computeBoundingBox(); houses[n].high = m.geometry.boundingBox.max.y; });
  const mark = n => Promise.all([loader.loadAsync(`art/${n}.glb`), picture(n, true)]).then(([g, map]) => { map.flipY = false; marks[n] = { geometry: g.scene.getObjectByProperty('isMesh', true).geometry, material: hazy(new T.MeshBasicMaterial({ map, toneMapped: false }), 0.45) }; });
  const thing = n => loader.loadAsync(`art/${n}.glb`).then(g => { const near = g.scene.getObjectByProperty('isMesh', true).geometry; things[n] = { near, far: LEAFY[n] ? thinner(near, LEAFY[n], 4, 2.3) : coarse(near, 0.012), material: painted, crown: n in LEAFY, reach: n in LEAFY ? 210 : n === 'cali' ? 70 : 130 }; things[n].plain = LEAFY[n] ? thinner(near, LEAFY[n], 14, 4) : things[n].far; });
  for (const n of new Set(HOUSES[k])) add(house(n)); for (const n of MARKS[k]) add(mark(n)); for (const n of THINGS) add(thing(n));
  for (const n of CARS) for (const far of ['', '_far']) add(loader.loadAsync(`art/${n}${far}.glb`).then(g => { const parts = {}; g.scene.traverse(o => { if (o.isMesh) parts[o.material.name] = o.geometry; }); models[n + far] = parts; }));
  for (const n of ['asphalt', 'pavement', 'cobble']) add(Promise.all([picture(n, true), picture(n + '_n'), picture(n + '_r')]).then(([map, normalMap, roughnessMap]) => { tiles[n] = { map, normalMap, roughnessMap }; }));
  add(picture('water_n').then(normalMap => { tiles.water = { normalMap }; })); add(picture('wet').then(t => { shared.wet.value = t; })); await Promise.all(jobs);
  return { rest: Promise.all([...[...new Set(HOUSES.flat())].filter(n => !houses[n]).map(house), ...[...new Set(MARKS.flat())].filter(n => !marks[n]).map(mark)]) };
}
/* the same house without its small parts, for far away */
function coarse(g, area) {
  const p = g.attributes.position, i = g.index.array, keep = [], a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  for (let k = 0; k < i.length; k += 3) { a.fromBufferAttribute(p, i[k]); b.fromBufferAttribute(p, i[k + 1]).sub(a); c.fromBufferAttribute(p, i[k + 2]).sub(a); if (b.cross(c).length() / 2 > area) keep.push(i[k], i[k + 1], i[k + 2]); }
  const f = new T.BufferGeometry(); for (const n of ['position', 'uv', 'color']) if (g.attributes[n]) f.setAttribute(n, g.attributes[n]); f.setIndex(keep); return f;
}

/* a tree with one leaf in so many, each one bigger. Leaves are pairs of small triangles, everything else is bark */
function thinner(g, crown, one, bigger) {
  const h = g.toNonIndexed(), p = h.attributes.position, c = h.attributes.color, at = [], col = [], a = new T.Vector3(), b = new T.Vector3(), d = new T.Vector3(), m = new T.Vector3();
  for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); d.fromBufferAttribute(p, i + 2); const leaf = a.y > crown && m.copy(b).sub(a).cross(d.clone().sub(a)).length() < 0.2; if (leaf && i / 3 % one > 0) continue; m.copy(a).add(b).add(d).divideScalar(3); for (const [k, v] of [a, b, d].entries()) { if (leaf) v.sub(m).multiplyScalar(bigger).add(m); at.push(v.x, v.y, v.z); col.push(c.getX(i + k), c.getY(i + k), c.getZ(i + k)); } }
  const f = new T.BufferGeometry(); f.setAttribute('position', new T.Float32BufferAttribute(at, 3)); f.setAttribute('color', new T.Float32BufferAttribute(col, 3)); return f;
}

/* big lit things are seen through the haze from further away */
export function hazy(m, k) { m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <fog_fragment>', `float haze = smoothstep(fogNear, fogFar, vFogDepth) * ${k.toFixed(2)}; gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, haze);`); }; m.customProgramCacheKey = () => `haze${k}`; return m; }
const painted = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: T.DoubleSide }); // its light is in the colours of its corners
/* a landmark, or one of the small things on its own; null while it is still loading */
export function model(name) { const m = marks[name] ?? (things[name] && { geometry: things[name].near, material: painted }); return m ? new T.Mesh(m.geometry, m.material) : null; }

/* ---------- cars: paint, everything else, and the parts that glow ---------- */
const PARTS = { glass: ['#04040a', 0.06], dark: ['#0a0a0e', 0.5], tyre: ['#08080a', 0.9], rim: ['#9a9aa6', 0.25], chrome: ['#c4c4d0', 0.12], plate: ['#c9c9d2', 0.5], stripe: ['#efe9f6', 0.3], front: ['#5b5a66', 0.15], rear: ['#45070f', 0.15], sign: ['#6a6656', 0.4] };
const GLOW = { front: '#fff1d6', rear: '#ff1236', sign: '#ffe9b8' };
const tinted = (geometry, colour, rough) => { const g = geometry.clone(), c = new T.Color(colour), n = g.attributes.position.count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b, rough], i * 4); g.setAttribute('color', new T.BufferAttribute(a, 4)); return g; };
export const trim = new T.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 1 }); // the fourth colour number is the roughness
trim.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vColor.a;'); };
const glow = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), paints = new Map(), cache = new Map();
const paint = colour => { if (!paints.has(colour)) { const m = new T.MeshPhysicalMaterial({ color: colour, roughness: 0.42, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 }); m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse = min(reflectedLight.directDiffuse, diffuseColor.rgb * 0.4); reflectedLight.directSpecular = min(reflectedLight.directSpecular, diffuseColor.rgb * 0.15); clearcoatSpecularDirect = min(clearcoatSpecularDirect, vec3(0.08));'); }; paints.set(colour, m); } /* in my headlights a blue car stays blue */ return paints.get(colour); };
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
  CARS.forEach((kind, k) => { const mine = spots.filter((_, i) => (i * 7 + (i >> 2)) % 5 % 3 === k); pieces(kind, { far: true }).forEach((geometry, j) => { if (!geometry) return; const m = new T.InstancedMesh(geometry, j ? trim : white, mine.length); mine.forEach((s, i) => { m.setMatrixAt(i, M.compose(new T.Vector3(s.x, s.h ?? 0, -s.y), Q.setFromAxisAngle(up, s.yaw), one)); if (!j) m.setColorAt(i, new T.Color(s.colour)); }); m.castShadow = !j; g.add(m); }); });
  return g;
}
export const isShared = g => [...cache.values()].some(p => p.includes(g)) || [...Object.values(houses), ...Object.values(things)].some(h => h.near === g || h.far === g || h.plain === g) || Object.values(marks).some(m => m.geometry === g);

/* ---------- shop names: one picture with all of them, one little board per house ---------- */
const NAMES = ['KAHVE', 'KİTAP', 'ECZANE', 'MARKET', 'DÖNER', 'OTEL', 'ÇAY EVİ', 'BÖREK', 'SİMİT', 'PLAK', 'BERBER', 'LOKUM', 'MEYHANE', 'ÇİÇEK', 'TERZİ', 'BALIK'], TINTS = [['#ffd9ea', '#ff2f86'], ['#e2f6ff', '#2f9dff'], ['#e0ffea', '#22d67a'], ['#fff3d8', '#ffb347'], ['#ffe0e2', '#ff3a4e'], ['#f0e2ff', '#a259ff']];
/* what each place is known for: bookshops and hotels in Taksim, fish and tea in Beşiktaş, records and taverns in Kadıköy */
const SHOPS = [[1, 5, 4, 0, 11, 13, 1, 9], [15, 6, 7, 8, 3, 6, 13], [9, 12, 15, 0, 1, 12, 11], [0, 9, 14, 5, 0, 12, 6], [2, 3, 10, 5, 0, 14, 2]], shopOf = (i, place) => SHOPS[place][(i * 3 + (i >> 3)) % SHOPS[place].length];
let board, blade;
function signs(blocks, place) {
  if (!board) {
    const c = document.createElement('canvas'), q = c.getContext('2d'); c.width = 1024; c.height = 1024;
    q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = '88px Anton'; NAMES.forEach((n, i) => { const x = 256 + i % 2 * 512, y = 66 + floor(i / 2) * 128, [ink, neon] = TINTS[i % 6]; q.letterSpacing = '6px'; q.shadowColor = neon; q.shadowBlur = 26; q.fillStyle = neon; q.fillText(n, x, y); q.shadowBlur = 10; q.fillStyle = ink; q.fillText(n, x, y); });
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; board = new T.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false });
    board.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 cell;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2((uv.x + cell.x) / 2.0, (uv.y + 7.0 - cell.y) / 8.0);'); };
  }
  const g = new T.PlaneGeometry(4.4, 1.1), cell = new Float32Array(blocks.length * 2), m = new T.InstancedMesh(g, board, blocks.length), M = new T.Matrix4(), Q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), one = new T.Vector3(1, 1, 1);
  blocks.forEach((b, i) => { const n = shopOf(i, place), yaw = b.yaw + (b.side < 0 ? PI : 0), out = 4.5 + 0.27, x = b.x + Math.sin(yaw) * out + Math.cos(yaw) * 0.975, y = b.y - Math.cos(yaw) * out + Math.sin(yaw) * 0.975; cell[i * 2] = n % 2; cell[i * 2 + 1] = floor(n / 2); m.setMatrixAt(i, M.compose(new T.Vector3(x, 3.28 + b.h, -y), Q.setFromAxisAngle(up, yaw), one)); });
  g.setAttribute('cell', new T.InstancedBufferAttribute(cell, 2)); m.frustumCulled = false; return m;
}

/* the small signs that stick out over the pavement, to be read from both sides */
function blades(blocks, place) {
  if (!blade) {
    const c = document.createElement('canvas'), q = c.getContext('2d'); c.width = c.height = 1024; q.textAlign = 'center';
    NAMES.forEach((n, i) => { const x = i % 4 * 256, y = floor(i / 4) * 256, [ink, neon] = TINTS[i % 6], g = q.createLinearGradient(0, y, 0, y + 256); g.addColorStop(0, neon); g.addColorStop(1, `color-mix(in srgb, ${neon} 62%, #140d33)`); q.fillStyle = g; q.fillRect(x, y, 256, 256); q.strokeStyle = ink; q.lineWidth = 8; q.strokeRect(x + 14, y + 14, 228, 228); q.fillStyle = '#fff'; q.font = '140px Anton'; q.fillText(n[0], x + 128, y + 158); q.font = '50px Anton'; q.fillText(n, x + 128, y + 222, 206); });
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; blade = new T.MeshBasicMaterial({ map: t, toneMapped: false, color: '#dcd6e6' });
    blade.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 cell;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2((uv.x + cell.x) / 4.0, (uv.y + 3.0 - cell.y) / 4.0);'); };
  }
  const g = new T.PlaneGeometry(0.98, 1.1), cell = new Float32Array(blocks.length * 4), m = new T.InstancedMesh(g, blade, blocks.length * 2), M = new T.Matrix4(), Q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), one = new T.Vector3(1, 1, 1);
  blocks.forEach((b, i) => { const n = shopOf(i, place), yaw = b.yaw + (b.side < 0 ? PI : 0); for (const k of [0, 1]) { const right = k ? 4.295 : 4.125, x = b.x + Math.cos(yaw) * right + Math.sin(yaw) * 5.125, y = b.y + Math.sin(yaw) * right - Math.cos(yaw) * 5.125; cell.set([n % 4, floor(n / 4)], (i * 2 + k) * 2); m.setMatrixAt(i * 2 + k, M.compose(new T.Vector3(x, 5.15 + b.h, -y), Q.setFromAxisAngle(up, yaw + (k ? PI / 2 : -PI / 2)), one)); } });
  g.setAttribute('cell', new T.InstancedBufferAttribute(cell, 2)); m.frustumCulled = false; return m;
}

/* ---------- houses, in groups of neighbours so that the ones out of sight cost nothing ---------- */
/* place: which of the five. small: things on the pavement { name, x, y, yaw, size, colour } */
export function terrace(blocks, place, small = []) {
  const g = new T.Group(), groups = new Map(), M = new T.Matrix4(), Q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), set = HOUSES[place].filter(n => houses[n]), kinds = set.length ? set : Object.keys(houses); g.whole = set.length === HOUSES[place].length && MARKS[place].every(n => marks[n]);
  const into = (shapes, n, x, y, yaw, size, colour, h = 0) => { const cell = LEAFY[n] ? 40 : 70, key = [floor(x / cell), floor(y / cell), n].join(); if (!groups.has(key)) groups.set(key, { shape: shapes[n], list: [] }); groups.get(key).list.push({ x, y, h, yaw, size, colour }); };
  blocks.forEach((b, i) => { const yaw = b.yaw + (b.side < 0 ? PI : 0), v = 0.82 + (i * 37 % 11) / 11 * 0.3; into(houses, kinds[(i * 3 + (i >> 2)) % kinds.length], b.x + Math.sin(yaw) * 4.5, b.y - Math.cos(yaw) * 4.5, yaw, 1, new T.Color(v * (1 + (i % 3 - 1) * 0.05), v, v * (1 + (i % 4 - 1.5) * 0.04)), b.h); });
  for (const o of small) if (things[o.name]) into(things, o.name, o.x, o.y, o.yaw, o.size ?? 1, new T.Color(o.colour ?? '#fff'), o.h);
  for (const { shape, list } of groups.values()) {
    const m = new T.InstancedMesh(shape.near, shape.material, list.length); list.forEach((o, i) => { m.setMatrixAt(i, M.compose(new T.Vector3(o.x, o.h, -o.y), Q.setFromAxisAngle(up, o.yaw), new T.Vector3(o.size, o.size, o.size))); m.setColorAt(i, o.colour); });
    m.computeBoundingSphere(); g.add(m); m.userData.house = shape;
  }
  for (const [n, h] of Object.entries(houses)) if (!kinds.includes(n)) h.material.map.dispose(); // the graphics card forgets the houses of other places
  g.add(signs(blocks, place), blades(blocks, place));
  g.update = (p, sight) => { for (const m of g.children) { const h = m.userData.house; if (!h) continue; const s = m.boundingSphere, d = Math.hypot(s.center.x - p.x, s.center.z - p.z) - s.radius; m.visible = d < min(sight, h.reach ?? sight); m.geometry = d < (h.crown ? 8 : 30) ? h.near : d < (h.crown ? 50 : 90) ? h.far : h.plain; } };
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
/* at: a point of the road, face: which way its surface looks there. The picture is taken from the other side of that plane */
export function reflect(gl, scene, eye, hide, on, at, face) {
  shared.mirrorOn.value = on ? 1 : 0; shared.mirror.value = target.texture; if (!on) return;
  const width = min(720, max(200, floor(gl.domElement.width * 0.4))), height = floor(width / eye.aspect); if (target.width !== width || target.height !== height) target.setSize(width, height);
  eye.updateMatrixWorld(); eye.getWorldPosition(v); eye.getWorldDirection(w).add(v); const other = p => p.addScaledVector(face, -2 * (p.dot(face) - at.dot(face))); under.position.copy(other(v)); under.up.set(0, 1, 0).addScaledVector(face, -2 * face.y); under.lookAt(other(w)); under.projectionMatrix.copy(eye.projectionMatrix); under.updateMatrixWorld();
  shared.mirrorAt.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(under.projectionMatrix).multiply(under.matrixWorldInverse);
  const shown = hide.map(o => o.visible), shadows = gl.shadowMap.autoUpdate; hide.forEach(o => { o.visible = false; }); shared.mirrorOn.value = 0; shared.mirror.value = null; // a picture cannot be read while it is drawn
  gl.shadowMap.autoUpdate = false;
  gl.setRenderTarget(target); gl.clear(); gl.render(scene, under); gl.setRenderTarget(null); shared.mirrorOn.value = 1; shared.mirror.value = target.texture; gl.shadowMap.autoUpdate = shadows; hide.forEach((o, i) => { o.visible = shown[i]; });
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
