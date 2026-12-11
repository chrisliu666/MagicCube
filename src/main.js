/**
 * main.js — 应用入口
 *
 * 初始化 Three.js 场景、相机、渲染器、OrbitControls，绑定 UI 事件。
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RubiksCube } from './cube.js';
import { solve as solveCube } from './solver/lbl.js';
import { t, setLocale, getLocale, applyI18n } from './i18n.js';
import { TutorialEngine } from './tutorial/engine.js';
import { createTutorialUI } from './tutorial/ui.js';

/* ─── DOM refs ─── */
const container = document.getElementById('canvas-container');
const controlsEl = document.getElementById('controls');
const modeBarEl  = document.getElementById('mode-bar');
const statusEl  = document.getElementById('status');
const moveCountEl = document.getElementById('move-count');
const scrambleBtn  = document.getElementById('btn-scramble');
const solveBtn     = document.getElementById('btn-solve');
const resetBtn     = document.getElementById('btn-reset');
const scrambleCountInput = document.getElementById('scramble-count');

/* ─── 场景 ─── */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf5f0eb);
scene.fog = new THREE.Fog(0xf5f0eb, 16, 32);

/* ─── 相机 ─── */
const camera = new THREE.PerspectiveCamera(
  40,
  container.clientWidth / container.clientHeight,
  0.1,
  40,
);
// 观察方向固定（右上往前看的斜 45°），距离由 fitCameraToView() 按可用区域实时算
const HOME_DIR = new THREE.Vector3(6.0, 4.3, 6.9).normalize();
const homePos = new THREE.Vector3();
camera.position.copy(HOME_DIR).multiplyScalar(10.1);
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
controls.maxDistance = 24;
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

/* ─── 取景 ───
 * 画面里真正能用的区域是「顶部模式栏以下、底部控制面板以上」。
 * 直接用 setViewOffset 把视觉中心挪到这块区域的中央，再按 8 个角点的真实投影
 * 迭代出刚好放得下的相机距离 —— 不靠拍脑袋估数字，窗口/侧栏/面板高度变了也自动跟。
 */
const CUBE_HALF = cube.cubieSize / 2 + 1; // 块心在 ±1，再外扩半个方块
let viewAdjusted = false; // 用户手动缩放/旋转过就不再自动改距离

const _probe = new THREE.Vector3();

/** 魔方 8 个角点投影到 NDC 后的包围盒 */
function _ndcBox() {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < 8; i++) {
    _probe
      .set(
        (i & 1 ? 1 : -1) * CUBE_HALF,
        (i & 2 ? 1 : -1) * CUBE_HALF,
        (i & 4 ? 1 : -1) * CUBE_HALF,
      )
      .project(camera);
    minX = Math.min(minX, _probe.x);
    maxX = Math.max(maxX, _probe.x);
    minY = Math.min(minY, _probe.y);
    maxY = Math.max(maxY, _probe.y);
  }
  return { minX, maxX, minY, maxY, sx: maxX - minX, sy: maxY - minY };
}

/** 读布局、设置投影偏移，返回可用区域参数 */
function _layoutInsets() {
  const w = container.clientWidth;
  const h = container.clientHeight;
  const panelH = controlsEl ? controlsEl.offsetHeight : 0;
  const topInset = modeBarEl ? Math.round(modeBarEl.getBoundingClientRect().bottom) + 10 : 0;
  const cy = (topInset + (h - panelH)) / 2; // 可用区的竖直中心（像素）
  camera.aspect = w / h;
  // 偏移量 h/2-cy：把世界原点放到 cy 处，画面整体上移，但 FOV 不变
  camera.setViewOffset(w, h, 0, h / 2 - cy, w, h);
  camera.updateProjectionMatrix();
  // 悬浮按钮要躲开底部控制面板，把面板高度同步给 CSS
  document.documentElement.style.setProperty('--panel-h', `${panelH}px`);
  return { w, h, panelH, topInset };
}

/**
 * 迭代出「刚好放下」的距离写入 homePos，并把投影偏移校准到包围盒中心。
 * 透视下立方体近端大、远端小，包围盒并不以原点为中心，所以尺寸和位置要分开收敛。
 */
function _computeFit({ w, h, panelH, topInset }) {
  const usableH = Math.max(80, h - panelH - topInset);
  const cy = (topInset + (h - panelH)) / 2;
  // 目标高度 = min(窗口高度的 54%, 可用区域的 94%)：
  // 前者管「别显得太大」，后者管「绝不被底部面板挡住」，两者取小
  const targetPx = Math.min(h * 0.54, usableH * 0.94);
  const targetY = (2 * targetPx) / h;
  const targetX = 1.84; // 横向留 8%

  const savedPos = camera.position.clone();
  const savedQ = camera.quaternion.clone();

  let d = savedPos.length() || 12;
  let offsetY = h / 2 - cy;

  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < 6; i++) {
      camera.setViewOffset(w, h, 0, offsetY, w, h);
      camera.position.copy(HOME_DIR).multiplyScalar(d);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld(true);
      const { sx, sy } = _ndcBox();
      const k = Math.max(sy / targetY, sx / targetX);
      if (Math.abs(k - 1) < 0.008) break;
      d = THREE.MathUtils.clamp(d * k, controls.minDistance, controls.maxDistance);
    }
    // 偏移只平移不改缩放：把包围盒中心对到可用区中心
    const { minY, maxY } = _ndcBox();
    const centerPx = ((1 - (minY + maxY) / 2) / 2) * h;
    const delta = centerPx - cy;
    if (Math.abs(delta) < 0.5) break;
    offsetY += delta;
  }

  camera.setViewOffset(w, h, 0, offsetY, w, h);
  camera.position.copy(savedPos);
  camera.quaternion.copy(savedQ);
  camera.updateMatrixWorld(true);
  homePos.copy(HOME_DIR).multiplyScalar(d);
}

/** 重新取景并瞬时归位 */
function fitCameraToView() {
  const box = _layoutInsets();
  _computeFit(box);
  camera.position.copy(homePos);
  controls.target.set(0, 0, 0);
  controls.update();
}

fitCameraToView();
// 手动操作过视角就不再自动改距离，避免缩放到一半被拉回去
controls.addEventListener('start', () => { viewAdjusted = true; });

// 回正视角悬浮按钮（魔方区右下角）
document.getElementById('btn-reset-view')?.addEventListener('click', resetView);

/* ─── 窗口调整 ─── */
function onResize() {
  const w = container.clientWidth;
  const h = container.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h);
  const box = _layoutInsets();
  _computeFit(box); // 投影偏移每次都要校准（包围盒中心 ≠ 世界原点）
  if (!viewAdjusted) {
    camera.position.copy(homePos);
    controls.target.set(0, 0, 0);
  }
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
  statusEl.textContent = isAnimating ? t('ui.animating') : t('ui.ready');
  statusEl.className = isAnimating ? 'status-animating' : 'status-ready';
}

/* ─── 回正视角 ─── */
function resetView() {
  // 「标准朝向」是相对当前关卡的：阶段 1-2 的标准朝向就是白面朝上
  const wantFlip = mode === 'tutorial' && !!engine.lesson?.flip;
  cube.setViewFlip(wantFlip, 320);
  viewAdjusted = false;
  const box = _layoutInsets();
  _computeFit(box);
  const start = camera.position.clone();
  const end = homePos.clone();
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
});

/* 录制/自动化钩子：tools/make_lesson_video.py 程序化驱动用 */
window.__magiccube = {
  cube,
  engine,
  setMode: (m) => setMode(m),
  resetView: () => resetView(),
};

/* ─── 语言切换（简体 / 繁體 / English） ─── */
const langSelect = document.getElementById('lang-select');
if (langSelect) {
  langSelect.value = getLocale();
  applyI18n();
  langSelect.addEventListener('change', () => {
    setLocale(langSelect.value);
    applyI18n();
    updateUI();
    engine._changed('locale'); // 教学侧栏跟着重绘
  });
}

let mode = 'free'; // 'free' | 'tutorial'
document.body.dataset.mode = mode;

async function setMode(next) {
  if (next === mode) return;
  mode = next;
  document.body.dataset.mode = mode;
  document.getElementById('btn-mode-free').classList.toggle('active', mode === 'free');
  document.getElementById('btn-mode-tutorial').classList.toggle('active', mode === 'tutorial');

  cube.resetOrientation(260); // 换模式先回到标准观察角度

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

/* 整体翻转：x/y/z 与同名面同向，Shift（大写）反向 —— 和真实换手一致 */
const ROT_KEYS = {
  x: { axis: 'x', dir: 1 }, X: { axis: 'x', dir: -1 },
  y: { axis: 'y', dir: 1 }, Y: { axis: 'y', dir: -1 },
  z: { axis: 'z', dir: 1 }, Z: { axis: 'z', dir: -1 },
};

document.addEventListener('keydown', async (e) => {
  if (e.isComposing || e.key === 'Process') return;
  if (e.target instanceof HTMLInputElement) return;

  const rot = ROT_KEYS[e.key];
  if (rot) {
    e.preventDefault();
    await cube.rotateView(rot.axis, rot.dir);
    return;
  }

  const binding = FACE_KEYS[e.key];
  if (binding) {
    e.preventDefault();
    // 按键跟视角走：整体翻面后，「上面」始终是屏幕上的顶面
    await cube.doMove(cube.viewFaceToModel(binding.face), binding.dir);
    updateUI();
    return;
  }
  if (e.key === 's' && !e.ctrlKey && !e.metaKey && mode === 'free') {
    e.preventDefault();
    await onScramble();
    return;
  }
  // 还原改用 Enter：z 让位给标准记法的整体翻转
  if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && mode === 'free') {
    e.preventDefault();
    await onSolve();
    return;
  }
  if (e.key === '0' && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    resetView();
    return;
  }
  if (e.key === 'Escape') {
    cube.skip();
  }
});

/* ─── UI 按钮事件 ─── */

// 整体翻转按钮
document.querySelectorAll('[data-rot]').forEach(btn => {
  btn.addEventListener('click', () => {
    cube.rotateView(btn.dataset.rot, parseInt(btn.dataset.dir ?? '1', 10));
  });
});

// 面旋转按钮
document.querySelectorAll('[data-face]').forEach(btn => {
  btn.addEventListener('click', async () => {
    const face = cube.viewFaceToModel(btn.dataset.face);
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

let _solving = false;

/** 还原：真求解（任意合法局面），失败时退回「反转历史」 */
async function onSolve() {
  if (_solving || _dragState) return;
  _solving = true;
  try {
    cube.skip();
    await cube.whenIdle();

    const solution = solveCube(cube.exportState());
    if (!solution) {
      // 正常不会走到这里；兜底用历史逆序
      await cube.solve();
      flashStatus(t('ui.solveFail'));
      return;
    }
    if (solution.length === 0) {
      flashStatus(t('ui.alreadySolved'));
      return;
    }
    await Promise.all(
      solution.map(m => cube.doMove(m.face, m.dir, { source: 'system', duration: 45 })),
    );
    updateUI();
    flashStatus(t('ui.solveDone', { n: solution.length }));
  } finally {
    _solving = false;
  }
}

function flashStatus(text) {
  statusEl.textContent = text;
  statusEl.className = 'status-ready';
}

scrambleBtn?.addEventListener('click', onScramble);
solveBtn?.addEventListener('click', onSolve);
resetBtn?.addEventListener('click', async () => {
  await cube.reset();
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
// 挂到 root 下：整体翻转时蒙版跟着魔方一起转
cube.root.add(_overlay);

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

/** 把鼠标射线投到魔方「局部坐标系」里的指定平面上，返回交点（局部坐标） */
function _rayPlaneHit(event, plane) {
  _ndc(event);
  _rc.setFromCamera(_pt, camera);
  const invQ = cube.root.quaternion.clone().invert();
  const origin = _rc.ray.origin.clone().applyQuaternion(invQ);
  const dir = _rc.ray.direction.clone().applyQuaternion(invQ);
  const d = plane.normal.dot(dir);
  if (Math.abs(d) < 0.0001) return null;
  const t = -(plane.normal.dot(origin) + plane.constant) / d;
  if (t < 0) return null;
  return origin.add(dir.multiplyScalar(t));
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
  const invQ = cube.root.quaternion.clone().invert();
  const normal = hit.face.normal.clone();
  normal.transformDirection(hit.object.matrixWorld);
  normal.applyQuaternion(invQ); // 世界法向 → 魔方局部法向（整体翻转后依然正确）
  normal.x = Math.round(normal.x);
  normal.y = Math.round(normal.y);
  normal.z = Math.round(normal.z);
  const face = _faceFromNormal(normal);
  const localHit = hit.point.clone().applyQuaternion(invQ);

  // 先确认能开始拖拽再点亮蒙版：教学锁定/动画中不会留下蓝色残影
  const drag = cube.startDrag(face, _overlay);
  if (!drag) return;
  _showOverlay(face, 0.4);

  // 过抓取点、垂直于面法线的平面（局部系，含旋转轴，角度增益 1:1 跟手）
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, localHit);

  const axis = RubiksCube.getFaceDef(face).axis;
  const initAngle = _angleInFace(axis, localHit);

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
  // 教学演示/建题锁定期间不给高亮：看得见却转不动是最糟的反馈
  if (cube.interactionLocked) {
    _hideOverlay();
    renderer.domElement.style.cursor = '';
    return;
  }
  _ndc(event);
  _rc.setFromCamera(_pt, camera);
  const hits = _rc.intersectObjects(cube.cubelets, false);

  if (hits.length) {
    const hit = hits[0];
    const invQ = cube.root.quaternion.clone().invert();
    const n = hit.face.normal.clone();
    n.transformDirection(hit.object.matrixWorld);
    n.applyQuaternion(invQ);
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
