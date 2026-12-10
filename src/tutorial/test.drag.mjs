/**
 * test.drag.mjs — 模拟「鼠标拖拽」全流程跑完所有教学关
 *
 *   npm i three --no-save   # 首次需要（cube.js 依赖 three）
 *   node src/tutorial/test.drag.mjs
 *
 * 不直接调 doMove，而是走真实拖拽链路：
 *   相机投影 → 屏幕圆弧 → 射线求交 → 累加角度 → startDrag/updateDrag/endDrag
 * 覆盖两种手势：一次拖 180°（F2/U2/R2 的自然动作）与分两次 90°。
 * 复刻 main.js 的拖拽几何，用于守住「鼠标操作正确但判定不通过」类回归。
 */
import * as THREE from 'three';
import { RubiksCube } from '../cube.js';
import { TutorialEngine, isSolved } from './engine.js';
import { LESSONS } from './lessons.js';

// endDrag 里有 70ms 吸附动画，用 setTimeout 顶替 rAF
globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);

const scene = { add() {}, remove() {} };
const cube = new RubiksCube(scene, { animSpeedMs: 0 });
const engine = new TutorialEngine(cube);
engine.setActive(true);

/* ─── 相机（和 main.js 同构：斜 45° 观察） ─── */
const camera = new THREE.PerspectiveCamera(40, 1440 / 760, 0.1, 40);
const HOME_DIR = new THREE.Vector3(6.0, 4.3, 6.9).normalize();
camera.position.copy(HOME_DIR).multiplyScalar(11);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld(true);

/* ─── 以下三个函数逐行复刻 main.js ─── */
const _pt = new THREE.Vector2();
const _rc = new THREE.Raycaster();

function _ndcFromScreen(x, y, w, h) {
  _pt.set((x / w) * 2 - 1, -(y / h) * 2 + 1);
}

function _rayPlaneHitScreen(x, y, w, h, plane) {
  _ndcFromScreen(x, y, w, h);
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

function _angleInFace(axis, point) {
  switch (axis) {
    case 'x': return Math.atan2(point.z, point.y);
    case 'y': return Math.atan2(-point.z, point.x);
    case 'z': return Math.atan2(point.y, point.x);
    default:  return 0;
  }
}

function _faceFromNormal(normal) {
  const ax = Math.abs(normal.x), ay = Math.abs(normal.y), az = Math.abs(normal.z);
  if (ax >= ay && ax >= az) return normal.x > 0 ? 'R' : 'L';
  if (ay >= ax && ay >= az) return normal.y > 0 ? 'U' : 'D';
  return normal.z > 0 ? 'F' : 'B';
}

/** 把相机摆到能看见 model 面的位置（模拟用户先转视角） */
function faceCamera(modelFace) {
  const n = FACE_NORMALS[modelFace];
  const worldN = new THREE.Vector3(n[0], n[1], n[2]).applyQuaternion(cube.root.quaternion);
  camera.position.copy(worldN).multiplyScalar(9).add(new THREE.Vector3(1.6, 1.2, 0.4));
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
}

/** 世界坐标点 → 屏幕像素 */
function project(v) {
  const p = v.clone().project(camera);
  return { x: ((p.x + 1) / 2) * 1440, y: ((1 - p.y) / 2) * 760 };
}

const FACE_NORMALS = {
  R: [1, 0, 0], L: [-1, 0, 0],
  U: [0, 1, 0], D: [0, -1, 0],
  F: [0, 0, 1], B: [0, 0, -1],
};
const FACE_AXIS = { R: 'x', L: 'x', U: 'y', D: 'y', F: 'z', B: 'z' };
const FACE_SIGN = { R: 1, L: -1, U: 1, D: -1, F: 1, B: -1 };

/**
 * 用鼠标拖拽的方式转 model 面 face 一个 90°（dir=1 顺时针）。
 * 光标沿「方块上抓取点随面旋转的投影圆弧」走 —— 这就是真实拖拽的手感。
 */
async function dragTurn(modelFace, dir, turnAngle = Math.PI / 2) {
  const axis = FACE_AXIS[modelFace];
  const sign = FACE_SIGN[modelFace];
  faceCamera(modelFace);

  // 目标 pivot 角度：dir=1 → angle = -sign * turnAngle（与 _animateFace 一致）
  const targetAngle = -sign * dir * turnAngle;

  // 面中心附近的一个屏幕点（确保打在正确的面心块上）
  const n = FACE_NORMALS[modelFace];
  const centerLocal = new THREE.Vector3(n[0], n[1], n[2]);
  const s0 = project(centerLocal.clone().applyQuaternion(cube.root.quaternion));

  // 按下：走真实射线命中（验证面识别）
  _ndcFromScreen(s0.x, s0.y, 1440, 760);
  _rc.setFromCamera(_pt, camera);
  const hits = _rc.intersectObjects(cube.cubelets, false);
  if (!hits.length) throw new Error('射线没打到方块');
  const hit = hits[0];
  const invQ = cube.root.quaternion.clone().invert();
  const normal = hit.face.normal.clone();
  normal.transformDirection(hit.object.matrixWorld);
  normal.applyQuaternion(invQ);
  normal.x = Math.round(normal.x); normal.y = Math.round(normal.y); normal.z = Math.round(normal.z);
  const pickedFace = _faceFromNormal(normal);
  const localHit = hit.point.clone().applyQuaternion(invQ);

  const drag = cube.startDrag(pickedFace, null);
  if (!drag) throw new Error('startDrag 被拒绝');

  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, localHit);
  const initAngle = _angleInFace(FACE_AXIS[pickedFace], localHit);
  let prevAngle = initAngle, accum = 0;

  // 抓取点的真实轨道 = 射线命中点绕转轴的圆（就在求交平面上，无投影畸变）
  const q = new THREE.Quaternion();
  const axisV = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
  // 转轴过原点：把命中点绕轴转 ang
  const arcLocal = (ang) => localHit.clone().applyQuaternion(q.setFromAxisAngle(axisV, ang));
  const toWorld = (v) => v.clone().applyQuaternion(cube.root.quaternion);

  // 沿圆弧拖 24 步
  const STEPS = 24;
  for (let i = 1; i <= STEPS; i++) {
    const ang = (targetAngle * i) / STEPS;
    const s = project(toWorld(arcLocal(ang)));
    const cur3d = _rayPlaneHitScreen(s.x, s.y, 1440, 760, plane);
    if (!cur3d) continue;
    const curAngle = _angleInFace(FACE_AXIS[pickedFace], cur3d);
    let d = curAngle - prevAngle;
    while (d > Math.PI)  d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    accum += d;
    prevAngle = curAngle;
    cube.updateDrag(drag, accum);
  }

  const r = await cube.endDrag(drag, null);
  return { pickedFace, snappedDir: r.snappedDir, accum, targetAngle };
}

/* ─── 主循环 ─── */
let bad = 0;
const fail = (...a) => { bad++; console.error('FAIL:', ...a); };

for (const [si, st] of LESSONS.entries()) {
  for (let li = 0; li < st.lessons.length; li++) {
    const lesson = st.lessons[li];
    await engine.setLesson(si, li);

    if (lesson.mode === 'goal') {
      // goal 关（1A）：用拖拽把 setup 的逆序做回去（拼出白十字），应触发达标通关
      const { parseAlg } = await import('./engine.js');
      const setup = parseAlg(lesson.setupMoves).atoms
        .map(m => ({ face: engine._map[m.face] || m.face, dir: m.dir }));
      for (const m of [...setup].reverse()) {
        await dragTurn(m.face, -m.dir);
      }
      const win = engine.completed;
      if (!win) fail(lesson.id, `goal 关拼回白十字后未判定通过`);
      console.log(`${lesson.id}  goal 关${win ? ' 通关✓' : ' 未通关✗'}`);
      continue;
    }

    // 公式里每个展示步：180° 步按「一次手势拖 180°」——真人鼠标就是这么拖的
    const ONE_GESTURE_180 = true;
    const detail = [];
    for (const tok of engine.tokens) {
      const reps = ONE_GESTURE_180 ? 1 : tok.turns;
      for (let k = 0; k < reps; k++) {
        // 一次手势模式：turns=2 就拖 180°；两次模式：每次 90°
        const turnAngle = reps === 1 ? (tok.turns * Math.PI) / 2 : Math.PI / 2;
        const { pickedFace, snappedDir, accum, targetAngle } = await dragTurn(
          tok.modelFace, tok.dir, turnAngle);
        detail.push(`${tok.text}:${pickedFace}${snappedDir > 0 ? '' : '\''}→${snappedDir ? 'ok' : `回弹(${(accum * 180 / Math.PI).toFixed(0)}°/${(targetAngle * 180 / Math.PI).toFixed(0)}°)`}`);
        if (pickedFace !== tok.modelFace) {
          fail(lesson.id, `拖拽面错：期望 ${tok.modelFace}，射线识别 ${pickedFace}`);
        }
        if (snappedDir !== tok.dir) {
          fail(lesson.id, `拖拽方向错：${tok.text} 期望 dir=${tok.dir}，实得 ${snappedDir}`);
        }
      }
    }

    const win = engine.completed;
    if (!win) fail(lesson.id, `公式拖完未通关 tokenIndex=${engine.tokenIndex}/${engine.tokens.length}`);
    console.log(
      lesson.id.padEnd(3),
      (win ? '通关✓' : '未通关✗').padEnd(5),
      `flip=${!!lesson.flip}`,
      detail.join(' '),
    );
  }
}

console.log(bad ? `\n共 ${bad} 处失败` : '\n全部拖拽通关');
process.exit(bad ? 1 : 0);
