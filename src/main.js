/**
 * main.js — 应用入口
 *
 * 初始化 Three.js 场景、相机、渲染器、OrbitControls，绑定 UI 事件。
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RubiksCube } from './cube.js';
import { TutorialEngine } from './tutorial/engine.js';
import { createTutorialUI } from './tutorial/ui.js';

/* ─── DOM refs ─── */
const container = document.getElementById('canvas-container');
const statusEl  = document.getElementById('status');
const moveCountEl = document.getElementById('move-count');
const scrambleBtn  = document.getElementById('btn-scramble');
const solveBtn     = document.getElementById('btn-solve');
const resetBtn     = document.getElementById('btn-reset');
const scrambleCountInput = document.getElementById('scramble-count');

/* ─── 场景 ─── */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf5f0eb);
scene.fog = new THREE.Fog(0xf5f0eb, 10, 20);

/* ─── 相机 ─── */
const camera = new THREE.PerspectiveCamera(
  40,
  container.clientWidth / container.clientHeight,
  0.1,
  20,
);
camera.position.set(4.2, 3.0, 4.8);
camera.lookAt(0, 0, 0);

/* ─── 渲染器 ─── */
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(container.clientWidth, container.clientHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
// 标准 sRGB 输出，颜色保持鲜艳
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

/* ─── 控制器 ─── */
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 3.5;
controls.maxDistance = 12;
controls.target.set(0, 0, 0);
controls.update();

/* ─── 灯光 ─── */
// 环境光打底 + 六向补光，保证每个面渲染值接近贴纸真实色值（three.js 物理光照有 1/π 衰减）
const ambient = new THREE.AmbientLight(0xffffff, 2.4);
scene.add(ambient);

// 主光
const mainLight = new THREE.DirectionalLight(0xffffff, 1.7);
mainLight.position.set(5, 8, 6);
scene.add(mainLight);

// 补光（中性白）
const fillLight = new THREE.DirectionalLight(0xffffff, 1.2);
fillLight.position.set(-4, 1, -3);
scene.add(fillLight);

// 底光（照亮黄面 D）
const bottomLight = new THREE.DirectionalLight(0xffffff, 1.0);
bottomLight.position.set(0, -5, 0);
scene.add(bottomLight);

/* ─── 魔方 ─── */
const cube = new RubiksCube(scene, { animSpeedMs: 120 });
cube.onUpdate = updateUI;
updateUI();

/* ─── 窗口调整 ─── */
function onResize() {
  const w = container.clientWidth;
  const h = container.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}
window.addEventListener('resize', onResize);

/* ─── 渲染循环 ─── */
function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();

/* ─── 更新 UI ─── */
function updateUI() {
  moveCountEl.textContent = cube.moveCount;
  const isAnimating = cube.isAnimating;
  statusEl.textContent = isAnimating ? '动画中…' : '就绪';
  statusEl.className = isAnimating ? 'status-animating' : 'status-ready';
}

/* ─── 回正视角 ─── */
function resetView() {
  const start = camera.position.clone();
  const end = new THREE.Vector3(4.2, 3.0, 4.8);
  const t0 = performance.now();
  const dur = 500;
  (function tick() {
    const t = Math.min((performance.now() - t0) / dur, 1);
    const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    camera.position.lerpVectors(start, end, e);
    controls.target.set(0, 0, 0);
    if (t < 1) requestAnimationFrame(tick);
  })();
}

/* ─── 教学模式 ─── */
const engine = new TutorialEngine(cube);
createTutorialUI({
  engine,
  root: document.getElementById('tutorial-sidebar'),
  onResetView: resetView,
});

let mode = 'free'; // 'free' | 'tutorial'
document.body.dataset.mode = mode;

async function setMode(next) {
  if (next === mode) return;
  mode = next;
  document.body.dataset.mode = mode;
  document.getElementById('btn-mode-free').classList.toggle('active', mode === 'free');
  document.getElementById('btn-mode-tutorial').classList.toggle('active', mode === 'tutorial');

  if (mode === 'tutorial') {
    engine.setActive(true);
    cube.setColorScheme('tutorial');
    await engine.loadLesson();
  } else {
    engine.stopDemo();
    engine.setActive(false);
    cube.setInteractionLocked(false);
    cube.setColorScheme('free');
    await cube.applyMovesInstant([]); // 强制重建到复原态
    cube.setStickerMask(null);
    resetView();
  }
  onResize();
  updateUI();
}

document.getElementById('btn-mode-free').addEventListener('click', () => setMode('free'));
document.getElementById('btn-mode-tutorial').addEventListener('click', () => setMode('tutorial'));

// 控制台自检/调试入口
window.__magiccube = { cube, engine };

/* ─── 按键绑定：大写 = 记法顺时针（同名按钮），小写 = 逆时针 ─── */
const FACE_KEYS = {
  'r': { face: 'R', dir: -1 },
  'R': { face: 'R', dir:  1 },
  'l': { face: 'L', dir: -1 },
  'L': { face: 'L', dir:  1 },
  'u': { face: 'U', dir: -1 },
  'U': { face: 'U', dir:  1 },
  'd': { face: 'D', dir: -1 },
  'D': { face: 'D', dir:  1 },
  'f': { face: 'F', dir: -1 },
  'F': { face: 'F', dir:  1 },
  'b': { face: 'B', dir: -1 },
  'B': { face: 'B', dir:  1 },
};

document.addEventListener('keydown', async (e) => {
  if (e.isComposing || e.key === 'Process') return;
  if (e.target instanceof HTMLInputElement) return;

  const binding = FACE_KEYS[e.key];
  if (binding) {
    e.preventDefault();
    await cube.doMove(binding.face, binding.dir);
    updateUI();
    return;
  }
  if (e.key === 's' && !e.ctrlKey && !e.metaKey && mode === 'free') {
    e.preventDefault();
    await onScramble();
    return;
  }
  if (e.key === 'z' && !e.ctrlKey && !e.metaKey && mode === 'free') {
    e.preventDefault();
    await onSolve();
    return;
  }
  if (e.key === 'Escape') {
    cube.skip();
  }
});

/* ─── UI 按钮事件 ─── */

// 面旋转按钮
document.querySelectorAll('[data-face]').forEach(btn => {
  btn.addEventListener('click', async () => {
    const face = btn.dataset.face;
    const dir  = parseInt(btn.dataset.dir ?? '1', 10);
    await cube.doMove(face, dir);
    updateUI();
  });
});

async function onScramble() {
  const moves = parseInt(scrambleCountInput?.value ?? '20', 10);
  await cube.scramble(moves);
  updateUI();
}

async function onSolve() {
  await cube.solve();
  updateUI();
}

scrambleBtn?.addEventListener('click', onScramble);
solveBtn?.addEventListener('click', onSolve);
resetBtn?.addEventListener('click', () => {
  cube.reset();
  updateUI();
});

/* ─── 高亮蒙版 ─── */
// 每个面的朝向旋转（PlaneGeometry 默认法线 +Z）
const FACE_ROT = {
  R: new THREE.Euler(0, -Math.PI/2, 0),
  L: new THREE.Euler(0,  Math.PI/2, 0),
  U: new THREE.Euler(-Math.PI/2, 0, 0),
  D: new THREE.Euler( Math.PI/2, 0, 0),
  F: new THREE.Euler(0, 0, 0),
  B: new THREE.Euler(0, Math.PI, 0),
};
// 蒙版中心到立方体表面的距离（cubelet 半宽 0.475 + 小偏移）
const FACE_OFFSET = 1.48;

const _overlayMat = new THREE.MeshBasicMaterial({
  color: 0x4488ff,
  transparent: true,
  opacity: 0,
  depthWrite: false,
  depthTest: false,
  side: THREE.DoubleSide,
});
const _overlay = new THREE.Mesh(new THREE.PlaneGeometry(2.85, 2.85), _overlayMat);
_overlay.visible = false;
scene.add(_overlay);

let _lastHoverFace = null;

function _showOverlay(face, opacity) {
  const d = RubiksCube.getFaceDef(face);
  const pos = new THREE.Vector3();
  pos[d.axis] = d.layer * FACE_OFFSET;
  _overlay.position.copy(pos);
  _overlay.rotation.copy(FACE_ROT[face]);
  _overlayMat.opacity = opacity;
  _overlay.visible = true;
}

function _hideOverlay() {
  _overlay.visible = false;
  _lastHoverFace = null;
}

/* ─── 鼠标拖拽旋转面（实时跟随） ─── */
const _rc = new THREE.Raycaster();
const _pt = new THREE.Vector2();

/** @type {{ drag: object, plane: THREE.Plane, axis: string, prevAngle: number, accumAngle: number }|null} */
let _dragState = null;

function _ndc(event) {
  const r = renderer.domElement.getBoundingClientRect();
  _pt.x = ((event.clientX - r.left) / r.width) * 2 - 1;
  _pt.y = -((event.clientY - r.top) / r.height) * 2 + 1;
}

function _faceFromNormal(normal) {
  const ax = Math.abs(normal.x), ay = Math.abs(normal.y), az = Math.abs(normal.z);
  if (ax >= ay && ax >= az) return normal.x > 0 ? 'R' : 'L';
  if (ay >= ax && ay >= az) return normal.y > 0 ? 'U' : 'D';
  return normal.z > 0 ? 'F' : 'B';
}

/** 将鼠标射线与给定平面相交，返回 3D 交点 */
function _rayPlaneHit(event, plane) {
  _ndc(event);
  _rc.setFromCamera(_pt, camera);
  const d = plane.normal.dot(_rc.ray.direction);
  if (Math.abs(d) < 0.0001) return null;
  const t = -(plane.normal.dot(_rc.ray.origin) + plane.constant) / d;
  if (t < 0) return null;
  return _rc.ray.origin.clone().add(_rc.ray.direction.clone().multiplyScalar(t));
}

/** 在面的 2D 平面坐标系中计算点的角度（弧度，绕 axis 正方向右手系） */
function _angleInFace(axis, point) {
  switch (axis) {
    case 'x': return Math.atan2(point.z, point.y);
    case 'y': return Math.atan2(-point.z, point.x);
    case 'z': return Math.atan2(point.y, point.x);
    default:  return 0;
  }
}

/* ─── pointerdown ─── */
renderer.domElement.addEventListener('pointerdown', (event) => {
  if (cube.isAnimating) return;

  _ndc(event);
  _rc.setFromCamera(_pt, camera);
  const hits = _rc.intersectObjects(cube.cubelets, false);
  if (!hits.length) return;

  const hit = hits[0];
  const normal = hit.face.normal.clone();
  normal.transformDirection(hit.object.matrixWorld);
  normal.x = Math.round(normal.x);
  normal.y = Math.round(normal.y);
  normal.z = Math.round(normal.z);
  const face = _faceFromNormal(normal);

  // 先把高亮蒙版定位到当前面，再开始拖拽（蒙版随面旋转）
  _showOverlay(face, 0.4);
  const drag = cube.startDrag(face, _overlay);
  if (!drag) return;

  // 过抓取点、垂直于面法线的平面（包含旋转轴，角度增益 1:1 跟手）
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point);

  const axis = RubiksCube.getFaceDef(face).axis;
  const initAngle = _angleInFace(axis, hit.point);

  _dragState = { drag, plane, axis, prevAngle: initAngle, accumAngle: 0 };
  controls.enabled = false;
  renderer.domElement.style.cursor = 'grabbing';
});

/* ─── pointermove ─── */
renderer.domElement.addEventListener('pointermove', (event) => {
  // 拖拽中：实时更新面旋转
  if (_dragState) {
    const cur3d = _rayPlaneHit(event, _dragState.plane);
    if (cur3d) {
      const curAngle = _angleInFace(_dragState.axis, cur3d);
      // 逐帧取最短角差并累加，支持超过 180° 的连续拖拽
      let d = curAngle - _dragState.prevAngle;
      while (d > Math.PI)  d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      _dragState.accumAngle += d;
      _dragState.prevAngle = curAngle;
      cube.updateDrag(_dragState.drag, _dragState.accumAngle);
    }
    renderer.domElement.style.cursor = 'grabbing';
    return;
  }

  // 非拖拽：悬停检测 + 高亮蒙版
  if (cube.isAnimating) {
    _hideOverlay();
    renderer.domElement.style.cursor = 'wait';
    return;
  }
  _ndc(event);
  _rc.setFromCamera(_pt, camera);
  const hits = _rc.intersectObjects(cube.cubelets, false);

  if (hits.length) {
    const hit = hits[0];
    const n = hit.face.normal.clone();
    n.transformDirection(hit.object.matrixWorld);
    n.x = Math.round(n.x);
    n.y = Math.round(n.y);
    n.z = Math.round(n.z);
    const face = _faceFromNormal(n);
    const ax = RubiksCube.getFaceDef(face).axis;

    // 只在鼠标所落小方块正对的面显示蒙版，避免边缘误触
    if (Math.abs(n[ax]) > 0.9) {
      if (face !== _lastHoverFace) {
        _lastHoverFace = face;
        _showOverlay(face, 0.4);
      }
      renderer.domElement.style.cursor = 'grab';
    } else {
      _hideOverlay();
      renderer.domElement.style.cursor = '';
    }
  } else {
    _hideOverlay();
    renderer.domElement.style.cursor = '';
  }
});

/* ─── pointerup ─── */
renderer.domElement.addEventListener('pointerup', async () => {
  if (!_dragState) return;
  const { drag } = _dragState;
  _dragState = null;

  await cube.endDrag(drag, _overlay);
  _hideOverlay();
  controls.enabled = true;
  updateUI();
  renderer.domElement.style.cursor = '';
});

/* ─── pointerleave / pointercancel ─── */
renderer.domElement.addEventListener('pointerleave', () => {
  _hideOverlay();
  if (!_dragState) return;
  const { drag } = _dragState;
  _dragState = null;
  cube.endDrag(drag, _overlay).then(() => {
    _hideOverlay();
    controls.enabled = true;
    updateUI();
    renderer.domElement.style.cursor = '';
  });
});

renderer.domElement.addEventListener('pointercancel', () => {
  _hideOverlay();
  if (!_dragState) return;
  const { drag } = _dragState;
  _dragState = null;
  cube.endDrag(drag, _overlay).then(() => {
    _hideOverlay();
    controls.enabled = true;
    updateUI();
    renderer.domElement.style.cursor = '';
  });
});
