// SPROUTHEIM — a voxel garden where every planted seed becomes real blocks,
// and every real block wants to spread. Written for make-minecraft-01.
import * as THREE from '../vendor/three/three.module.min.js';

const QS = new URLSearchParams(location.search);
const SHOT = QS.get('shot');
const SEED = Number(QS.get('seed') || 1337);

// ---------------------------------------------------------------- constants
const R = 17;          // island radius
const H = 20;          // build height
const GRID = 46;       // x/z range +-23
const RAIN_TIME = 15;  // seconds of rain
const DROUGHT_TIME = 20;
const MOSS_LIMIT = 70;
const GOAL = 10;

const TYPES = {
  grass:   { c: 0x7fc45a, solid: true,  soil: true },
  dirt:    { c: 0x8a6a43, solid: true,  soil: true },
  stone:   { c: 0x7b8577, solid: true,  soil: false },
  rock:    { c: 0x69737a, solid: true,  soil: false },
  soil:    { c: 0xa97f4f, solid: true,  soil: true },
  hut:     { c: 0x9c8f7c, solid: true,  soil: true },
  plank:   { c: 0xb08a5a, solid: true,  soil: true },
  moss:    { c: 0x4a7a3a, solid: true,  soil: false },
  stem:    { c: 0x7fe3bd, solid: true,  soil: false },
  leaf:    { c: 0x5ce0d0, solid: true,  soil: false, glow: true },
  fruit:   { c: 0xff9ee8, solid: true,  soil: false, glow: true },
  mstem:   { c: 0xf0e6c8, solid: true,  soil: false },
  mcap:    { c: 0xd96a8e, solid: true,  soil: false },
  bstem:   { c: 0x7dbf5a, solid: true,  soil: false },
  petal:   { c: 0xffd166, solid: true,  soil: false },
};

const SEEDS = {
  1: { kind: 'crystal', name: 'Crystal seed' },
  2: { kind: 'mushroom', name: 'Mushroom seed' },
  3: { kind: 'bloom', name: 'Bloom seed' },
};

const rng = (() => {
  let s = SEED >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();

// ---------------------------------------------------------------- state
const blocks = new Map();            // "x,y,z" -> { t }
const plants = [];
const state = {
  playing: false, over: false, won: false,
  weather: 'rain', weatherT: 0, weatherLen: RAIN_TIME,
  fruit: 0, vigor: 100, moss: 0, pruned: 0,
  elapsed: 0, slot: 1, seedGiven: true,
  toastT: 0, growthAcc: 0, mossAcc: 0,
};
let solidKeys = [];
let glowKeys = [];
let spawn = new THREE.Vector3(-1, 6, 12);

// ---------------------------------------------------------------- three setup
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.22;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xf0a06a, 0.0085);

const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.1, 400);
camera.rotation.order = 'YXZ';

// sunset sky dome
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(220, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color(0x30406e) },
      mid: { value: new THREE.Color(0xf08a5d) },
      bot: { value: new THREE.Color(0xffd08a) },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: [
      'varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 bot;',
      'void main(){ float h = normalize(vP).y;',
      '  vec3 c = h > 0.06 ? mix(mid, top, pow(clamp((h-0.06)/0.94,0.,1.),0.55)) : mix(bot, mid, clamp((h+0.10)/0.16,0.,1.));',
      '  gl_FragColor = vec4(c,1.0); }',
    ].join('\n'),
  })
);
scene.add(sky);

const sun = new THREE.Mesh(new THREE.SphereGeometry(9, 20, 20), new THREE.MeshBasicMaterial({ color: 0xffe0a0 }));
sun.position.set(-96, 22, -110);
scene.add(sun);

scene.add(new THREE.HemisphereLight(0xffe0b8, 0x6b7a58, 2.1));
const sunLight = new THREE.DirectionalLight(0xffd0a0, 2.9);
sunLight.position.set(-30, 22, -34);
scene.add(sunLight);
const fill = new THREE.DirectionalLight(0x9fd8ff, 0.55);
fill.position.set(24, 16, 22);
scene.add(fill);

// block meshes
const geo = new THREE.BoxGeometry(1, 1, 1);
const solidMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
const MAXI = 9000;
const solidMesh = new THREE.InstancedMesh(geo, solidMat, MAXI);
const glowMesh = new THREE.InstancedMesh(geo, glowMat, MAXI);
for (const m of [solidMesh, glowMesh]) {
  m.frustumCulled = false;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(m);
}
const dummy = new THREE.Object3D();
const col = new THREE.Color();

function rebuild() {
  solidKeys = []; glowKeys = [];
  let si = 0, gi = 0;
  for (const [key, b] of blocks) {
    const info = TYPES[b.t];
    if (!info) continue;
    const [x, y, z] = key.split(',').map(Number);
    dummy.position.set(x + 0.5, y + 0.5, z + 0.5);
    const h = hash3(x, y, z);
    const v = 0.92 + h * 0.1;
    if (info.glow) {
      dummy.updateMatrix();
      glowMesh.setMatrixAt(gi, dummy.matrix);
      col.setHex(info.c).multiplyScalar(1.0);
      glowMesh.setColorAt(gi, col);
      glowKeys.push(key);
      gi++;
    } else {
      dummy.updateMatrix();
      solidMesh.setMatrixAt(si, dummy.matrix);
      col.setHex(info.c).multiplyScalar(v);
      solidMesh.setColorAt(si, col);
      solidKeys.push(key);
      si++;
    }
  }
  solidMesh.count = si;
  glowMesh.count = gi;
  solidMesh.instanceMatrix.needsUpdate = true;
  glowMesh.instanceMatrix.needsUpdate = true;
  if (solidMesh.instanceColor) solidMesh.instanceColor.needsUpdate = true;
  if (glowMesh.instanceColor) glowMesh.instanceColor.needsUpdate = true;
}

function hash3(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
const key = (x, y, z) => `${x},${y},${z}`;
const getBlock = (x, y, z) => blocks.get(key(x, y, z));
const isSolid = (x, y, z) => {
  const b = blocks.get(key(x, y, z));
  return !!b && TYPES[b.t].solid;
};

// ---------------------------------------------------------------- world gen
function setBlock(x, y, z, t) {
  if (y < -8 || y > H) return;
  if (x < -GRID / 2 || x > GRID / 2 || z < -GRID / 2 || z > GRID / 2) return;
  blocks.set(key(x, y, z), { t });
}

function groundAt(x, z) {
  for (let y = H; y >= -8; y--) if (isSolid(x, y, z)) return y;
  return null;
}

function generate() {
  for (let x = -GRID / 2; x <= GRID / 2; x++) {
    for (let z = -GRID / 2; z <= GRID / 2; z++) {
      const d = Math.hypot(x, z);
      const edge = R - 2.2 + Math.sin(x * 0.55) * 1.3 + Math.cos(z * 0.42) * 1.2 + (rng() - 0.5) * 1.4;
      if (d > edge) continue;
      const hill = Math.max(0, 2.1 * Math.sin(x * 0.32) * Math.cos(z * 0.27) + 1.3 * Math.cos(x * 0.17 + 2) + (rng() - 0.5) * 1.1);
      const h = 3 + Math.round(hill);
      for (let y = 0; y <= h; y++) {
        let t = 'stone';
        if (y === h) t = d > R - 3.5 ? 'grass' : (rng() < 0.09 ? 'rock' : 'grass');
        else if (y >= h - 2) t = 'dirt';
        setBlock(x, y, z, t);
      }
      // floating underside
      const under = Math.round(4 * (1 - d / edge));
      for (let k = 1; k <= under; k++) setBlock(x, -k, z, 'stone');
    }
  }
  // homestead hut (it can be swallowed)
  const hx = -8, hz = 4;
  const gy = groundAt(hx, hz) ?? 4;
  for (let x = -2; x <= 2; x++) {
    for (let z = -2; z <= 2; z++) {
      const wall = Math.abs(x) === 2 || Math.abs(z) === 2;
      if (!wall) { setBlock(hx + x, gy + 1, hz + z, 'plank'); continue; }
      for (let y = 1; y <= 2; y++) {
        if (x === 2 && z === 0 && y <= 2) continue; // door
        setBlock(hx + x, gy + y, hz + z, 'hut');
      }
    }
  }
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) setBlock(hx + x, gy + 3, hz + z, 'plank');
  // garden lantern
  setBlock(hx + 3, gy + 1, hz + 3, 'stem');
}

// ---------------------------------------------------------------- plants
function plantAt(kind, x, y, z, dir = 0) {
  const p = { kind, x, y, z, dir, t: 0, step: 0, health: 100, dead: false, blocks: [], age: 0 };
  plants.push(p);
  return p;
}

function plantSteps(p) {
  const { x, y, z } = p;
  const D = [[1, 0], [0, 1], [-1, 0], [0, -1]][p.dir & 3];
  const at = (dx, dy, dz, t) => [x + dx, y + dy, z + dz, t];
  if (p.kind === 'crystal') {
    return [
      { at: 0, cells: [at(0, 0, 0, 'stem')] },
      { at: 4, cells: [at(0, 1, 0, 'stem'), at(0, 2, 0, 'stem'), at(0, 3, 0, 'stem')] },
      { at: 9, cells: [
        at(2, 4, 0, 'leaf'), at(-2, 4, 0, 'leaf'), at(0, 4, 2, 'leaf'), at(0, 4, -2, 'leaf'),
        at(1, 4, 1, 'leaf'), at(-1, 4, 1, 'leaf'), at(1, 4, -1, 'leaf'), at(-1, 4, -1, 'leaf'),
        at(1, 4, 0, 'leaf'), at(-1, 4, 0, 'leaf'), at(0, 4, 1, 'leaf'), at(0, 4, -1, 'leaf'),
        at(0, 5, 0, 'leaf'), at(0, 5, 1, 'leaf'), at(0, 5, -1, 'leaf'), at(1, 5, 0, 'leaf'), at(-1, 5, 0, 'leaf'),
      ] },
      { at: 15, cells: [at(2, 3, 0, 'fruit'), at(-2, 3, 0, 'fruit'), at(0, 3, 2, 'fruit'), at(0, 3, -2, 'fruit'), at(0, 6, 0, 'fruit')] },
    ];
  }
  if (p.kind === 'mushroom') {
    const steps = [
      { at: 0, cells: [at(0, 0, 0, 'mstem')] },
      { at: 4, cells: [at(0, 1, 0, 'mstem'), at(0, 2, 0, 'mcap')] },
      { at: 8, cells: [] },
      { at: 12, cells: [] },
    ];
    for (let i = 1; i <= 4; i++) steps[2].cells.push(at(D[0] * i, 2, D[1] * i, 'mcap'));
    for (let i = 1; i <= 4; i++) steps[3].cells.push(at(D[0] * i, 3, D[1] * i, 'mstem'));
    return steps;
  }
  return [
    { at: 0, cells: [at(0, 0, 0, 'bstem')] },
    { at: 5, cells: [at(0, 1, 0, 'bstem'), at(0, 2, 0, 'bstem')] },
    { at: 9, cells: [
      at(0, 3, 0, 'petal'), at(1, 3, 0, 'petal'), at(-1, 3, 0, 'petal'),
      at(0, 3, 1, 'petal'), at(0, 3, -1, 'petal'), at(0, 4, 0, 'petal'),
    ] },
    { at: 14, cells: [at(1, 2, 0, 'petal'), at(-1, 2, 0, 'petal'), at(0, 2, 1, 'petal'), at(0, 2, -1, 'petal')] },
  ];
}

function growPlant(p, dt, speed) {
  p.t += dt * speed;
  p.age += dt;
  const steps = plantSteps(p);
  while (p.step < steps.length && p.t >= steps[p.step].at) {
    for (const [x, y, z, t] of steps[p.step].cells) {
      if (getBlock(x, y, z)) continue;
      setBlock(x, y, z, t);
      p.blocks.push(key(x, y, z));
    }
    p.step++;
  }
}

function killPlant(p) {
  if (p.dead) return;
  p.dead = true;
  for (const k of p.blocks) {
    const b = blocks.get(k);
    if (b && b.t !== 'fruit') blocks.delete(k);
  }
  for (const k of p.blocks) {
    const b = blocks.get(k);
    if (b && b.t === 'fruit') blocks.delete(k);
  }
  p.blocks = [];
}

function livingPlants() { return plants.filter((p) => !p.dead).length; }

// ---------------------------------------------------------------- overgrowth
function surfaceCells() {
  const out = [];
  for (const [k, b] of blocks) {
    if (!TYPES[b.t]?.soil) continue;
    const [x, y, z] = k.split(',').map(Number);
    if (getBlock(x, y + 1, z)) continue;
    if (Math.hypot(x, z) > R - 1) continue;
    out.push([x, y, z]);
  }
  return out;
}

function spreadMoss() {
  if (state.over > 0) return;
  const cells = surfaceCells();
  if (cells.length === 0) return;
  let src = null;
  const mossCells = cells.filter(([x, y, z]) => getBlock(x, y, z)?.t === 'moss');
  if (mossCells.length > 0) {
    src = mossCells[Math.floor(rng() * mossCells.length)];
  } else {
    const grown = plants.filter((p) => !p.dead && p.step >= 2);
    if (grown.length === 0) return;
    const p = grown[Math.floor(rng() * grown.length)];
    src = [p.x, p.y, p.z];
  }
  // a moss front creeps outward from src
  const near = cells.filter(([x, y, z]) => Math.abs(x - src[0]) + Math.abs(z - src[2]) <= 3 && getBlock(x, y, z)?.t !== 'moss');
  if (near.length === 0) {
    const far = cells.filter(([x, y, z]) => getBlock(x, y, z)?.t !== 'moss');
    if (far.length === 0) return;
    const [x, y, z] = far[Math.floor(rng() * far.length)];
    blocks.set(key(x, y, z), { t: 'moss' });
    state.moss++;
    return;
  }
  const [x, y, z] = near[Math.floor(rng() * near.length)];
  blocks.set(key(x, y, z), { t: 'moss' });
  state.moss++;
  if (state.moss === 12 || state.moss === 30) toast('Moss is creeping outward — prune it!', 2600);
}

// ---------------------------------------------------------------- input
const keys = {};
const player = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), onGround: false, yaw: 0.6, pitch: -0.1, bob: 0 };
const raycaster = new THREE.Raycaster();
const center = new THREE.Vector2(0, 0);

addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Digit1') selectSlot(0);
  if (e.code === 'Digit2') selectSlot(1);
  if (e.code === 'Digit3') selectSlot(2);
  if (e.code === 'Digit4') selectSlot(3);
  if (e.code === 'KeyR' && state.playing) restart();
  if (e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

const canvas = renderer.domElement;
canvas.addEventListener('click', () => {
  if (!state.playing || SHOT) return;
  if (!document.pointerLockElement) { canvas.requestPointerLock?.(); hideHint(); }
});
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement) showHint('CLICK TO RETURN TO THE GARDEN');
  else hideHint();
});
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas || !state.playing) return;
  player.yaw -= e.movementX * 0.0023;
  player.pitch = THREE.MathUtils.clamp(player.pitch - e.movementY * 0.0023, -1.45, 1.45);
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('mousedown', (e) => {
  if (!state.playing || SHOT) return;
  if (document.pointerLockElement !== canvas) return;
  if (e.button === 0) act(false);
  if (e.button === 2) act(true);
});

function aim() {
  raycaster.setFromCamera(center, camera);
  const hits = raycaster.intersectObjects([solidMesh, glowMesh], false);
  if (hits.length === 0) return null;
  const hit = hits[0];
  const inst = hit.object === solidMesh ? solidKeys[hit.instanceId] : glowKeys[hit.instanceId];
  if (!inst) return null;
  const [x, y, z] = inst.split(',').map(Number);
  return { x, y, z, normal: hit.face.normal.clone() };
}

function act(isPlace) {
  const a = aim();
  if (!a) return;
  if (isPlace) {
    if (state.slot === 0) {
      const t = 'soil';
      const px = a.x + a.normal.x, py = a.y + a.normal.y, pz = a.z + a.normal.z;
      if (getBlock(px, py, pz)) return;
      if (playerOverlaps(px, py, pz)) return;
      setBlock(px, py, pz, t);
      rebuild();
      toast('Packed soil placed', 900);
    } else {
      const seed = SEEDS[state.slot];
      const px = a.x + a.normal.x, py = a.y + a.normal.y, pz = a.z + a.normal.z;
      if (getBlock(px, py, pz)) return;
      const below = getBlock(px, py - 1, pz);
      if (!below || !TYPES[below.t]?.soil) { toast('Seeds need soil to root in', 1200); return; }
      if (playerOverlaps(px, py, pz)) return;
      const dir = Math.floor((Math.atan2(-Math.cos(player.yaw), -Math.sin(player.yaw)) / (Math.PI / 2)) + 0.5) & 3;
      plantAt(seed.kind, px, py, pz, seed.kind === 'mushroom' ? dir : 0);
      state.vigor = Math.min(100, state.vigor + 3);
      toast(`${seed.name} planted — it is already growing`, 1400);
      rebuild();
    }
    return;
  }
  // break
  const b = getBlock(a.x, a.y, a.z);
  if (!b) return;
  if (b.t === 'fruit') {
    blocks.delete(key(a.x, a.y, a.z));
    state.fruit++;
    state.vigor = Math.min(100, state.vigor + 5);
    toast(`Crystal fruit harvested  ·  ${state.fruit}/${GOAL}`, 1500);
    if (state.fruit >= GOAL) win();
    rebuild();
    updateHud();
    return;
  }
  if (b.t === 'moss') {
    blocks.delete(key(a.x, a.y, a.z));
    state.moss = Math.max(0, state.moss - 1);
    state.pruned++;
    toast('Moss pruned', 700);
    rebuild();
    return;
  }
  if (b.t === 'hut' || b.t === 'plank') {
    blocks.delete(key(a.x, a.y, a.z));
    toast('Homestead block removed', 700);
    rebuild();
    return;
  }
  blocks.delete(key(a.x, a.y, a.z));
  rebuild();
}

function playerOverlaps(x, y, z) {
  const p = player.pos;
  return Math.abs(p.x - (x + 0.5)) < 0.85 && Math.abs(p.z - (z + 0.5)) < 0.85 && (y + 1 > p.y - 0.1) && (y < p.y + 1.8);
}

function selectSlot(i) {
  state.slot = i;
  document.querySelectorAll('.slot').forEach((el, idx) => el.classList.toggle('on', idx === i));
}

// ---------------------------------------------------------------- UI
const $ = (id) => document.getElementById(id);
const hudEl = $('hud');
const titleEl = $('title');
const winEl = $('win');
const loseEl = $('lose');
let hintTimer = 0;

function hideHint() { $('hint').classList.add('off'); }
function showHint(text) {
  const el = $('hint');
  el.textContent = text;
  el.classList.remove('off');
}
function toast(msg, ms = 1600) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('on');
  state.toastT = ms / 1000;
}

function updateHud() {
  $('fruit').textContent = state.fruit;
  $('plantcount').textContent = livingPlants();
  $('season').textContent = state.weather === 'rain' ? 'RAIN' : 'DROUGHT';
  $('season').className = state.weather;
  $('wtime').textContent = `${Math.ceil(state.weatherLen - state.weatherT)}s`;
  $('weatherfill').style.width = `${Math.max(0, (1 - state.weatherT / state.weatherLen) * 100)}%`;
  $('weatherfill').style.background = state.weather === 'rain' ? '#8fe3ff' : '#ffc76b';
  $('weathernote').textContent = state.weather === 'rain' ? 'seeds sprout fast' : 'growth stalls · vigor drains';
  const v = Math.max(0, Math.round(state.vigor));
  $('vitaltxt').textContent = `${v}%`;
  $('vitalfill').style.width = `${v}%`;
  $('vitalfill').style.background = v < 28 ? 'linear-gradient(90deg,#ff7a6b,#ffb347)' : '';
  const og = Math.min(100, Math.round((state.moss / MOSS_LIMIT) * 100));
  $('ogtxt').textContent = `${og}%`;
  $('ogfill').style.width = `${og}%`;
}

function startGame() {
  state.playing = true;
  titleEl.classList.add('hidden');
  hudEl.classList.remove('off');
  canvas.requestPointerLock?.();
}
$('start').addEventListener('click', startGame);
$('again').addEventListener('click', () => restart());
$('retry').addEventListener('click', () => restart());

function restart() {
  location.href = location.pathname + (SHOT ? `?shot=${SHOT}&seed=${SEED}` : '');
}

function win() {
  state.won = true;
  state.over = true;
  document.exitPointerLock?.();
  $('wtime2').textContent = fmt(state.elapsed);
  $('wplants').textContent = livingPlants();
  $('wprune').textContent = state.pruned;
  winEl.classList.remove('hidden');
  hudEl.classList.add('off');
}
function lose(reason, title, text) {
  state.over = true;
  document.exitPointerLock?.();
  $('losetitle').textContent = title;
  $('losetext').textContent = text;
  $('lscore').textContent = state.fruit;
  $('ltime').textContent = fmt(state.elapsed);
  $('lplants').textContent = plants.filter((p) => p.dead).length;
  $('lose').dataset.reason = reason;
  loseEl.classList.remove('hidden');
  hudEl.classList.add('off');
}
function fmt(t) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- physics
function collide() {
  const p = player.pos;
  const minX = Math.floor(p.x - 0.32), maxX = Math.floor(p.x + 0.32);
  const minZ = Math.floor(p.z - 0.32), maxZ = Math.floor(p.z + 0.32);
  const minY = Math.floor(p.y + 0.02), maxY = Math.floor(p.y + 1.74);
  for (let x = minX; x <= maxX; x++)
    for (let z = minZ; z <= maxZ; z++)
      for (let y = minY; y <= maxY; y++)
        if (isSolid(x, y, z)) return true;
  return false;
}

function placePlayerAtSpawn() {
  const gy = groundAt(spawn.x, spawn.z);
  player.pos.set(spawn.x + 0.5, (gy ?? 4) + 1.05, spawn.z + 0.5);
  player.vel.set(0, 0, 0);
  player.yaw = 0.75;
  player.pitch = -0.12;
}

function updatePlayer(dt) {
  const speed = (keys.ShiftLeft ? 7.4 : 4.9);
  let fwd = 0, side = 0;
  if (keys.KeyW) fwd += 1;
  if (keys.KeyS) fwd -= 1;
  if (keys.KeyD) side += 1;
  if (keys.KeyA) side -= 1;
  const len = Math.hypot(fwd, side) || 1;
  fwd /= len; side /= len;
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  const wishX = (side * cos - fwd * sin) * speed;
  const wishZ = (side * sin + fwd * cos) * speed;
  const accel = player.onGround ? 16 : 6;
  player.vel.x += (wishX - player.vel.x) * Math.min(1, accel * dt);
  player.vel.z += (wishZ - player.vel.z) * Math.min(1, accel * dt);
  player.vel.y -= 24 * dt;
  if (keys.Space && player.onGround) { player.vel.y = 8.4; player.onGround = false; }

  const p = player.pos;
  const prevY = p.y;
  p.x += player.vel.x * dt;
  if (collide()) { p.x -= player.vel.x * dt; player.vel.x = 0; }
  p.z += player.vel.z * dt;
  if (collide()) { p.z -= player.vel.z * dt; player.vel.z = 0; }
  p.y += player.vel.y * dt;
  if (collide()) {
    if (player.vel.y < 0) { p.y = Math.floor(p.y + 1.74) - 1.7401; player.onGround = true; }
    else { p.y = -0.02 + Math.ceil(p.y + 0.02) + 0.02; }
    player.vel.y = 0;
  } else if (player.vel.y < -0.1) {
    player.onGround = false;
  }
  if (p.y > prevY + 0.001) player.onGround = false;

  if (p.y < -16) {
    state.vigor = Math.max(0, state.vigor - 8);
    placePlayerAtSpawn();
    toast('You fell off the isle — the garden pulled you back', 2000);
  }
  if (Math.hypot(p.x - spawn.x, p.z - spawn.z) > 30) {
    p.x = THREE.MathUtils.clamp(p.x, -R + 1, R - 1);
    p.z = THREE.MathUtils.clamp(p.z, -R + 1, R - 1);
  }
  const moving = Math.hypot(player.vel.x, player.vel.z) > 0.5 && player.onGround;
  player.bob += dt * (moving ? 9 : 3);
  camera.position.set(p.x, p.y + 1.62 + (moving ? Math.sin(player.bob) * 0.045 : 0), p.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
}

// ---------------------------------------------------------------- weather + sim
function setWeather(w) {
  state.weather = w;
  state.weatherT = 0;
  state.weatherLen = w === 'rain' ? RAIN_TIME : DROUGHT_TIME;
  updateHud();
}

function updateWeather(dt) {
  state.weatherT += dt;
  if (state.weatherT >= state.weatherLen) {
    const next = state.weather === 'rain' ? 'drought' : 'rain';
    setWeather(next);
    toast(next === 'rain' ? 'Rain — the garden drinks' : 'Drought — the garden is drying', 2200);
  }
  const rainy = state.weather === 'rain';
  const top = rainy ? 0x39456f : 0x4a3d63;
  const mid = rainy ? 0xd98d6e : 0xe8a05e;
  sky.material.uniforms.top.value.lerp(new THREE.Color(top), dt * 0.8);
  sky.material.uniforms.mid.value.lerp(new THREE.Color(mid), dt * 0.8);
  sunLight.intensity += ((rainy ? 2.1 : 2.9) - sunLight.intensity) * dt * 0.8;
  scene.fog.color.lerp(new THREE.Color(rainy ? 0xd99a78 : 0xf2a968), dt * 0.6);
}

function updateSim(dt) {
  state.elapsed += dt;
  const rainy = state.weather === 'rain';
  const growthSpeed = rainy ? 1.75 : 0.42;

  for (const p of plants) {
    if (p.dead) continue;
    if (p.health > 0) growPlant(p, dt, growthSpeed);
    if (rainy) p.health = Math.min(100, p.health + dt * 4);
    else if (state.weatherT > 2) p.health -= dt * 2.6;
    if (p.health <= 0) {
      killPlant(p);
      toast('A plant withered in the drought', 2000);
    }
  }

  // garden vigor
  if (rainy) state.vigor += dt * 3.1;
  else state.vigor -= dt * 2.45;
  state.vigor = Math.min(100, state.vigor);

  // moss creep (slower when the garden is dry, but it never stops)
  state.mossAcc += dt * (rainy ? 1.15 : 0.6);
  if (state.mossAcc > 1.35) {
    state.mossAcc = 0;
    if (plants.some((p) => !p.dead && p.step >= 2)) spreadMoss();
    rebuild();
  }

  if (state.moss >= MOSS_LIMIT && !state.over) {
    lose('moss', 'Overgrowth took the island.', 'Every seed you planted kept spreading. You built a garden that could not stop. Prune the moss as it appears — growth in Sproutheim is never free.');
  }
  if (state.vigor <= 0 && !state.over) {
    lose('wither', 'Your garden withered.', 'A long drought drained the island and nothing living remained to hold the soil. Plant during dry spells, harvest fruit for vigor, and let the rain refill you.');
  }
  if (state.toastT > 0) {
    state.toastT -= dt;
    if (state.toastT <= 0) $('toast').classList.remove('on');
  }
}

// ---------------------------------------------------------------- showcase garden
function buildElderGarden(age = 40) {
  const g = (x, z) => (groundAt(x, z) ?? 4) + 1;
  const treeA = plantAt('crystal', 4, g(4, -3), -3);
  const treeB = plantAt('crystal', -4, g(-4, -8), -8);
  const treeC = plantAt('crystal', 8, g(8, 6), 6);
  const treeD = plantAt('crystal', -2, g(-2, -1), -1);
  const treeE = plantAt('crystal', 11, g(11, -3), -3);
  const bridge = plantAt('mushroom', -2, g(-2, 2), 2, 0);
  plantAt('mushroom', 6, g(6, 10), 10, 2);
  plantAt('mushroom', -10, g(-10, -5), -5, 1);
  plantAt('bloom', 7, g(7, -9), -9);
  plantAt('bloom', 2, g(2, 8), 8);
  plantAt('bloom', -11, g(-11, 0), 0);
  plantAt('bloom', 0, g(0, -12), -12);
  for (const p of plants) {
    // grow instantly over a few ticks so block ordering stays sane
    for (let i = 0; i < 14; i++) growPlant(p, age / 14, 1.75);
  }
  // an existing moss front, so the twist is visible from the first frame
  const patch = [[-6, 2], [-7, 3], [-6, 3], [-5, 2], [-7, 2], [-8, 3], [-6, 1], [-4, 3],
    [8, 11], [9, 11], [10, 11], [8, 12], [9, 12], [10, 12], [9, 13], [11, 12]];
  for (const [x, z] of patch) {
    const gy = groundAt(x, z);
    if (gy === null) continue;
    const b = getBlock(x, gy, z);
    if (b && TYPES[b.t]?.soil) { blocks.set(key(x, gy, z), { t: 'moss' }); state.moss++; }
  }
  return { treeA, treeB, treeC, treeD, treeE, bridge };
}

// ---------------------------------------------------------------- shots
let shotCam = null;
function setupShot() {
  hudEl.classList.remove('off');
  titleEl.classList.add('hidden');
  $('hint').classList.add('off');
  $('cross').style.display = 'none';
  state.playing = false;
  hudEl.classList.remove('off');
  if (SHOT === 'title') {
    hudEl.classList.add('off');
    titleEl.classList.remove('hidden');
    titleEl.classList.remove('hidden');
    shotCam = { pos: new THREE.Vector3(19, 12, 21), look: new THREE.Vector3(0, 4, 0), orbit: true };
    return;
  }
  if (SHOT === 'win') {
    state.fruit = GOAL;
    state.elapsed = 522;
    state.vigor = 64;
    state.moss = 13;
    updateHud();
    win();
    hudEl.classList.add('off');
    shotCam = { pos: new THREE.Vector3(15, 10.5, 17), look: new THREE.Vector3(0, 4.2, 0) };
    return;
  }
  if (SHOT === 'drought') {
    state.weather = 'drought';
    state.weatherT = 6;
    state.weatherLen = DROUGHT_TIME;
    state.fruit = 4;
    state.vigor = 34;
    state.moss = 26;
    for (const p of plants) p.health = 45;
    sky.material.uniforms.top.value.set(0x4a3d63);
    sky.material.uniforms.mid.value.set(0xe8a05e);
    sunLight.intensity = 2.9;
    updateHud();
    shotCam = { pos: new THREE.Vector3(17, 9.5, 16), look: new THREE.Vector3(-1, 3.6, -1) };
    return;
  }
  // cover / play
  state.fruit = 4;
  state.weather = 'rain';
  state.weatherT = 5;
  state.vigor = 82;
  state.moss = 9;
  updateHud();
  shotCam = { pos: new THREE.Vector3(18, 10.5, 19), look: new THREE.Vector3(0, 4.4, 0) };
}

// ---------------------------------------------------------------- main loop
let last = performance.now();
let ready = false;
function frame(now) {
  requestAnimationFrame(frame);
  const dtRaw = (now - last) / 1000;
  last = now;
  const dt = Math.min(0.05, dtRaw);

  if (SHOT) {
    if (SHOT === 'drought') {
      for (const p of plants) if (!p.dead) { p.health = Math.min(p.health, 42); }
      rebuild();
    }
    if (shotCam && shotCam.orbit) {
      const a = now * 0.00004;
      camera.position.set(Math.cos(a) * 24, 12.5, Math.sin(a) * 24);
      camera.lookAt(0, 4.5, 0);
    } else if (shotCam) {
      camera.position.copy(shotCam.pos);
      camera.lookAt(shotCam.look);
    }
  } else if (state.playing && !state.over) {
    updatePlayer(dt);
    updateWeather(dt);
    updateSim(dt);
    if (Math.floor(state.elapsed * 4) % 2 === 0) updateHud();
  } else if (!state.playing) {
    // title screen: slow drift over the garden
    const a = 0.55 + Math.sin(now * 0.00006) * 0.3;
    camera.position.set(Math.cos(a) * 27, 13.5, Math.sin(a) * 27);
    camera.lookAt(0, 4.2, 0);
  }

  if (!ready) {
    ready = true;
    window.__sproutReady = true;
  }
  renderer.render(scene, camera);
}

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// ---------------------------------------------------------------- boot
generate();
buildElderGarden();
rebuild();
placePlayerAtSpawn();
if (SHOT) setupShot();
else {
  // ambient title camera
  camera.position.set(20, 13, 21);
  camera.lookAt(0, 4, 0);
}
updateHud();
requestAnimationFrame(frame);

// expose a little state for shot scripts / debugging
window.__sprout = { state, plants, blocks, restart };
