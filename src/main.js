// src/main.js (upgraded)
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

const container = document.getElementById('viewer');
const loadingOverlay = document.getElementById('loadingOverlay');
const loadingText = document.getElementById('loadingText');
const progressBar = document.getElementById('progressBar');

function showLoading(on = true, text = 'Loading...') {
  if (loadingOverlay) loadingOverlay.style.display = on ? 'flex' : 'none';
  if (loadingText) loadingText.textContent = text;
  if (progressBar) progressBar.value = 0;
}
showLoading(true, 'Starting...');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
camera.position.set(0, 0.9, 2.5);

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
container.appendChild(renderer.domElement);

// Controls
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.enablePan = false;
controls.minDistance = 0.6;
controls.maxDistance = 6;
controls.target.set(0, 0.3, 0);

// Lights
const ambient = new THREE.AmbientLight(0xffffff, 0.45);
scene.add(ambient);
const key = new THREE.DirectionalLight(0xffffff, 1.2);
key.position.set(3, 8, 6);
scene.add(key);

// Composer + Bloom
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
const bloomPass = new UnrealBloomPass(new THREE.Vector2(800, 600), 0.12, 0.8, 0.1);
composer.addPass(bloomPass);

// PMREM (for env)
const pmremGenerator = new THREE.PMREMGenerator(renderer);
pmremGenerator.compileEquirectangularShader();
let envMap = null;
function setEnvironment(tex) {
  if (envMap) envMap.dispose();
  const gen = pmremGenerator.fromEquirectangular(tex);
  envMap = gen.texture;
  scene.environment = envMap;
  tex.dispose();
  gen.dispose();
  console.log('Environment set');
}

// small ground / fallback object for visual
const groundGeo = new THREE.PlaneGeometry(8, 8);
const groundMat = new THREE.MeshStandardMaterial({ color: 0x101214, roughness: 1 });
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.rotateX(-Math.PI / 2);
ground.position.y = -0.6;
ground.receiveShadow = true;
scene.add(ground);

// Test spinner while model not loaded
const spinner = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.06, 16, 40), new THREE.MeshStandardMaterial({ color: 0xff8c42 }));
spinner.position.y = 0;
scene.add(spinner);

// GLTF Loader
const loader = new GLTFLoader();
let currentModel = null;
const materialTargets = { metal: [], stone: [] };

function disposeModel(root) {
  if (!root) return;
  root.traverse((c) => {
    if (c.geometry) c.geometry.dispose();
    if (c.material) {
      if (Array.isArray(c.material)) c.material.forEach(m => disposeMaterial(m));
      else disposeMaterial(c.material);
    }
  });
}
function disposeMaterial(m) {
  if (!m) return;
  ['map','envMap','roughnessMap','metalnessMap','normalMap','aoMap'].forEach(k => {
    if (m[k] && m[k].dispose) m[k].dispose();
  });
  try { m.dispose(); } catch(e) {}
}

function loadGLB(path) {
  showLoading(true, 'Loading model...');
  console.log('Loading', path);
  loader.load(path,
    (gltf) => {
      console.log('Model loaded', path);
      if (currentModel) {
        scene.remove(currentModel);
        disposeModel(currentModel);
      }
      currentModel = gltf.scene;
      scene.add(currentModel);

      // identify materials
      materialTargets.metal = [];
      materialTargets.stone = [];
      currentModel.traverse(n => {
        if (n.isMesh && n.material) {
          const mn = (n.material.name || '').toLowerCase();
          const nn = (n.name || '').toLowerCase();
          if (mn.includes('metal') || nn.includes('band')) materialTargets.metal.push(n);
          if (mn.includes('gem') || mn.includes('stone') || nn.includes('gem')) materialTargets.stone.push(n);
        }
      });

      // frame camera
      frameObject(currentModel);
      showLoading(false);
    },
    (xhr) => {
      if (xhr && xhr.total) {
        const pct = Math.round((xhr.loaded / xhr.total) * 100);
        if (progressBar) progressBar.value = pct;
        if (loadingText) loadingText.textContent = `Loading model... ${pct}%`;
      }
    },
    (err) => {
      console.error('Load error', err);
      loadingText.textContent = 'Model failed to load (see console)';
    }
  );
}

// camera framing
function frameObject(obj) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  const fov = camera.fov * (Math.PI / 180);
  let cameraZ = Math.abs(maxDim / Math.tan(fov / 2)) * 1.2;
  cameraZ = Math.max(cameraZ, 0.8);
  camera.position.set(center.x + cameraZ * 0.2, center.y + cameraZ * 0.35, center.z + cameraZ);
  controls.target.copy(center);
  controls.update();
}

// simple camera tween (lerp)
function tweenCameraTo(pos, lookAt, frames = 40) {
  const startPos = camera.position.clone();
  const startTarget = controls.target.clone();
  const endPos = new THREE.Vector3(...pos);
  const endTarget = new THREE.Vector3(...lookAt);
  let i = 0;
  function step() {
    i++;
    const t = Math.min(1, i / frames);
    camera.position.lerpVectors(startPos, endPos, t);
    controls.target.lerpVectors(startTarget, endTarget, t);
    controls.update();
    if (t < 1) requestAnimationFrame(step);
  }
  step();
}

// material controls (with smooth transitions)
function applyMetalPreset(preset) {
  const presets = {
    gold: { color: new THREE.Color(0xffd27f), metalness: 1.0, roughness: 0.18 },
    rose: { color: new THREE.Color(0xffb3a1), metalness: 1.0, roughness: 0.2 },
    white: { color: new THREE.Color(0xd7d7d7), metalness: 0.95, roughness: 0.12 }
  };
  const p = presets[preset] || presets.gold;
  materialTargets.metal.forEach(mesh => {
    const m = mesh.material;
    if (!m) return;
    // animate properties manually
    const from = { r: m.color.r, g: m.color.g, b: m.color.b, metalness: m.metalness, roughness: m.roughness };
    const to = { r: p.color.r, g: p.color.g, b: p.color.b, metalness: p.metalness, roughness: p.roughness };
    let step = 0;
    const frames = 24;
    function animateMat() {
      step++;
      const t = Math.min(1, step / frames);
      m.color.r = from.r + (to.r - from.r) * t;
      m.color.g = from.g + (to.g - from.g) * t;
      m.color.b = from.b + (to.b - from.b) * t;
      m.metalness = from.metalness + (to.metalness - from.metalness) * t;
      m.roughness = from.roughness + (to.roughness - from.roughness) * t;
      m.needsUpdate = true;
      if (t < 1) requestAnimationFrame(animateMat);
    }
    animateMat();
  });
}
function applyStoneColor(hex) {
  materialTargets.stone.forEach(mesh => {
    const m = mesh.material;
    if (!m) return;
    m.color.set(hex);
    m.needsUpdate = true;
  });
}

// camera presets
const camPresets = {
  front: { pos: [0, 0.6, 2.0], lookAt: [0, 0.4, 0] },
  angle: { pos: [1.2, 0.8, 1.6], lookAt: [0, 0.4, 0] },
  zoom: { pos: [0.2, 0.5, 0.7], lookAt: [0, 0.45, 0] }
};
function cameraPreset(name) {
  const p = camPresets[name];
  if (!p) return;
  tweenCameraTo(p.pos, p.lookAt, 36);
}

// UI wiring
document.getElementById('metalChoices')?.addEventListener('click', e => {
  const b = e.target.closest('button[data-metal]'); if (!b) return;
  applyMetalPreset(b.dataset.metal);
});
document.getElementById('stoneChoices')?.addEventListener('click', e => {
  const b = e.target.closest('button[data-stone]'); if (!b) return;
  applyStoneColor(b.dataset.stone);
});
document.getElementById('cameraChoices')?.addEventListener('click', e => {
  const b = e.target.closest('button[data-cam]'); if (!b) return;
  cameraPreset(b.dataset.cam);
});
document.getElementById('envSelect')?.addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  const url = URL.createObjectURL(f);
  const t = await new Promise((res, rej) => {
    new THREE.TextureLoader().load(url, tex => res(tex), undefined, err => rej(err));
  });
  setEnvironment(t);
  URL.revokeObjectURL(url);
});
document.getElementById('exposure')?.addEventListener('input', e => {
  renderer.toneMappingExposure = parseFloat(e.target.value);
});

// Snapshot
document.getElementById('snapshot')?.addEventListener('click', () => {
  const link = document.createElement('a');
  link.download = 'product.png';
  link.href = renderer.domElement.toDataURL('image/png');
  link.click();
});

// dynamic models list — edit this list with your GLB filenames in public/models/
const models = [
  { name: 'Astronaut (demo)', file: '/models/Astronaut.glb' }, // sample you have
  { name: 'Ring (default)', file: '/models/ring.glb' } // put your actual ring.glb here
];

const modelsListEl = document.getElementById('modelsList');
if (modelsListEl) {
  models.forEach((m, idx) => {
    const el = document.createElement('div');
    el.className = 'model-item';
    el.textContent = m.name;
    el.dataset.file = m.file;
    el.addEventListener('click', () => {
      document.querySelectorAll('.model-item').forEach(x => x.classList.remove('active'));
      el.classList.add('active');
      loadGLB(m.file);
      document.getElementById('productName').textContent = m.name;
    });
    modelsListEl.appendChild(el);
    // auto click first item
    if (idx === 0) {
      el.classList.add('active');
      loadGLB(m.file);
      document.getElementById('productName').textContent = m.name;
    }
  });
}

// resizing
function resize() {
  const w = container.clientWidth || window.innerWidth;
  const h = container.clientHeight || window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
}
window.addEventListener('resize', resize);
resize();

// animation
function animate() {
  requestAnimationFrame(animate);
  spinner.rotation.y += 0.01;
  controls.update();
  composer.render();
}
animate();

// expose for debugging
window._IJ = { scene, camera, renderer, loadGLB, applyMetalPreset, applyStoneColor };
