/**
 * cube.js — 魔方核心模型
 *
 * 管理 27 个 Cubelet（小方块），提供面旋转、打乱、还原功能。
 * 所有旋转动作经内部队列串行执行：动画不重叠、输入不丢失、历史记录与实际执行一一对应。
 * 每一层选择通过 layer 坐标 + 阈值判定，旋转完成后对坐标取整避免浮点漂移。
 */

import * as THREE from 'three';

/* ─── 颜色配置 ───
 * free：国际标准贴纸色（白对黄、蓝对绿、橙对红），白顶。
 * tutorial：教学白底黄顶（= free 做 x2 翻转，手性不变）。
 */
const INNER_COLOR = 0x1a1a1a;
export const MASKED_COLOR = 0x3a3a3a;

export const COLOR_SCHEMES = {
  free: {
    right: 0xc41e3a,   // 红
    left:  0xff5800,   // 橙
    up:    0xffffff,   // 白
    down:  0xffd500,   // 黄
    front: 0x009e60,   // 绿
    back:  0x0051ba,   // 蓝
    inner: INNER_COLOR,
  },
  tutorial: {
    right: 0xc41e3a,   // 红
    left:  0xff5800,   // 橙
    up:    0xffd500,   // 黄（顶）
    down:  0xffffff,   // 白（底）
    front: 0x0051ba,   // 蓝
    back:  0x009e60,   // 绿
    inner: INNER_COLOR,
  },
};

// 材质索引 → 贴纸键 / 对象空间法线（BoxGeometry 材质组顺序 [+x,-x,+y,-y,+z,-z]）
export const STICKER_NORMALS = [
  { key: 'right', n: [1, 0, 0] },
  { key: 'left',  n: [-1, 0, 0] },
  { key: 'up',    n: [0, 1, 0] },
  { key: 'down',  n: [0, -1, 0] },
  { key: 'front', n: [0, 0, 1] },
  { key: 'back',  n: [0, 0, -1] },
];

/* ─── 面定义 ───
 * sign = 外法线方向（沿 axis 的正负），layer 为该层坐标。
 * dir = 1 表示从该面外侧看顺时针（标准魔方记法）。
 */
const FACE_DEFS = {
  R: { axis: 'x', layer:  1, sign:  1 },
  L: { axis: 'x', layer: -1, sign: -1 },
  U: { axis: 'y', layer:  1, sign:  1 },
  D: { axis: 'y', layer: -1, sign: -1 },
  F: { axis: 'z', layer:  1, sign:  1 },
  B: { axis: 'z', layer: -1, sign: -1 },
};

const FACE_NAMES = Object.keys(FACE_DEFS); // ['R','L','U','D','F','B']

/* ─── 六个面的世界法线（视角/模型面名换算用） ─── */
const FACE_NORMALS = {
  R: [1, 0, 0], L: [-1, 0, 0],
  U: [0, 1, 0], D: [0, -1, 0],
  F: [0, 0, 1], B: [0, 0, -1],
};

/* ─── 整体翻转用的世界轴 ─── */
const VIEW_AXES = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};

/* ─── 辅助函数 ─── */
function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/* ════════════════════════════════════════
   RubiksCube
   ════════════════════════════════════════ */
export class RubiksCube {
  /**
   * @param {THREE.Scene} scene
   * @param {object}      opts
   * @param {number}      [opts.cubieSize=0.95]  单个小方块尺寸
   * @param {number}      [opts.gap=0.05]        方块间缝隙
   * @param {number}      [opts.animSpeedMs=120]  每次旋转动画时长
   * @param {string}      [opts.colorScheme='free'] 初始配色 'free' | 'tutorial'
   */
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.cubieSize = opts.cubieSize ?? 0.95;
    this.gap = opts.gap ?? 0.05;
    this.animSpeedMs = opts.animSpeedMs ?? 120;
    this._colorScheme = opts.colorScheme ?? 'free';
    this._maskFn = null;
    this._interactionLocked = false;

    /** @type {THREE.Mesh[]} 所有小方块 mesh */
    this.cubelets = [];
    /** @type {{ face: string, direction: number }[]} 操作历史 */
    this.moveHistory = [];
    /** @type {{ face: string, dir: number, duration: number, record: boolean, source: string, resolve: Function }[]} 待执行动作 */
    this._queue = [];
    /** 正在执行队列动作 */
    this._processing = false;
    /** 正在执行队列中的某一步（record 尚未落历史） */
    this._current = null;
    /** 正在拖拽转面 */
    this._dragging = false;
    this._dragRelease = null;
    this._dragReleaseFn = null;
    /** 跳过动画（Esc）：剩余动作瞬时完成 */
    this._fastForward = false;
    /** 每次动作完成后回调（用于 UI 刷新） */
    this.onUpdate = null;
    /** 旋转完成回调 onMoveComplete(face, dir, source)，source = 'user' | 'system' */
    this.onMoveComplete = null;
    /** 整体翻转视角动画中 */
    this._viewRotating = false;
    /** 待执行的翻转请求 */
    this._viewQueue = [];

    // 全部小方块挂在 root 下：整体翻转只转 root，块自身坐标保持不变，
    // 因此教学引擎用 local 坐标做的判定（isSolved / 遮罩）完全不受影响。
    this.root = new THREE.Group();
    this.scene.add(this.root);

    this._build();
  }

  /** 是否有任何动画/拖拽在进行 */
  get isAnimating() {
    return this._processing || this._dragging;
  }

  /** 当前配色方案名 */
  get colorScheme() {
    return this._colorScheme;
  }

  /** 用户输入是否被锁定（教学演示/建题期间） */
  get interactionLocked() {
    return this._interactionLocked;
  }

  /** 等待动作队列跑完（不含拖拽）；期间可调用 skip() 加速 */
  whenIdle() {
    if (!this._processing && this._queue.length === 0) return Promise.resolve();
    return new Promise(resolve => {
      const check = () => {
        if (!this._processing && this._queue.length === 0) resolve();
        else setTimeout(check, 24);
      };
      check();
    });
  }

  /* ─── 构建 ─── */
  _build() {
    const s = this.cubieSize;
    const colors = COLOR_SCHEMES[this._colorScheme];

    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          const outer = [x === 1, x === -1, y === 1, y === -1, z === 1, z === -1];

          // 六个面的材质（对象空间）
          const materials = STICKER_NORMALS.map((face, i) =>
            new THREE.MeshStandardMaterial({
              color: outer[i] ? colors[face.key] : colors.inner,
              roughness: 0.55,
              metalness: 0,
            }),
          );

          const geo = new THREE.BoxGeometry(s, s, s);
          const mesh = new THREE.Mesh(geo, materials);
          mesh.position.set(x, y, z);

          // 教学扩展：初始位置 + 各贴纸身份（内部面为 null）
          mesh.userData.initPos = { x, y, z };
          mesh.userData.stickers = STICKER_NORMALS.map((face, i) =>
            outer[i] ? face.key : null,
          );

          // 黑色边框
          const edges = new THREE.EdgesGeometry(geo);
          const line = new THREE.LineSegments(
            edges,
            new THREE.LineBasicMaterial({ color: 0x000000 }),
          );
          mesh.add(line);

          this.root.add(mesh);
          this.cubelets.push(mesh);
        }
      }
    }
  }

  /* ─── 动作队列 ─── */
  _enqueue(face, dir, record = true, duration = this.animSpeedMs, source = 'user') {
    return new Promise(resolve => {
      this._queue.push({ face, dir, duration, record, source, resolve });
      this._processQueue();
    });
  }

  async _processQueue() {
    if (this._processing) return;
    this._processing = true;
    while (this._queue.length > 0) {
      // 拖拽优先：等拖拽结束再执行队列
      if (this._dragging && this._dragRelease) await this._dragRelease;
      const item = this._queue.shift();
      this._current = item;
      await this._animateFace(item.face, item.dir, this._fastForward ? 0 : item.duration);
      this._current = null;
      if (item.record) this.moveHistory.push({ face: item.face, direction: item.dir });
      this.onMoveComplete?.(item.face, item.dir, item.source);
      item.resolve();
      this.onUpdate?.();
    }
    this._fastForward = false;
    this._processing = false;
    this.onUpdate?.();
  }

  /* ─── 面旋转动画（仅由队列调用，串行保证不重叠） ─── */
  /**
   * @param {string}  face     'R'|'L'|'U'|'D'|'F'|'B'
   * @param {number}  dir      1 顺时针, -1 逆时针（从外侧看）
   * @param {number}  duration 动画时长 ms，<= 0 瞬时完成
   */
  _animateFace(face, dir = 1, duration = this.animSpeedMs) {
    const def = FACE_DEFS[face];
    if (!def) throw new Error(`Unknown face: ${face}`);

    const { axis, layer, sign } = def;
    // 顺时针（从外侧看）= 绕外法线负向 = 绕 +axis 乘 -sign
    const angle = -sign * dir * Math.PI / 2;

    const selected = this.cubelets.filter(
      c => Math.abs(c.position[axis] - layer) < 0.5,
    );

    const pivot = new THREE.Object3D();
    this.root.add(pivot);
    selected.forEach(c => pivot.attach(c));

    const finish = () => {
      pivot.rotation[axis] = angle;
      pivot.updateMatrixWorld(true);
      selected.forEach(c => {
        this.root.attach(c);
        c.position.x = Math.round(c.position.x);
        c.position.y = Math.round(c.position.y);
        c.position.z = Math.round(c.position.z);
      });
      while (pivot.children.length > 0) {
        pivot.remove(pivot.children[0]);
      }
      this.root.remove(pivot);
    };

    if (duration <= 0) {
      finish();
      return Promise.resolve();
    }

    return new Promise(resolve => {
      const start = performance.now();
      const tick = () => {
        if (this._fastForward) {
          finish();
          resolve();
          return;
        }
        const t = Math.min((performance.now() - start) / duration, 1);
        pivot.rotation[axis] = angle * easeInOutCubic(t);

        if (t < 1) {
          requestAnimationFrame(tick);
        } else {
          finish();
          resolve();
        }
      };
      tick();
    });
  }

  /* ─── 公开：排队旋转 + 记录历史 ─── */
  /**
   * @param {string} face
   * @param {number} dir 1 顺时针, -1 逆时针（从外侧看）
   * @param {object} [opts]
   * @param {'user'|'system'} [opts.source='user'] 来源（教学引擎用 'system'）
   * @param {boolean} [opts.record=true] 是否记入历史
   * @param {number}  [opts.duration] 动画时长覆盖
   * @returns {Promise<void>} 该步动画完成时 resolve
   */
  doMove(face, dir = 1, opts = {}) {
    const source = opts.source ?? 'user';
    if (this._interactionLocked && source === 'user') return Promise.resolve();
    return this._enqueue(
      face,
      dir,
      opts.record ?? true,
      opts.duration ?? this.animSpeedMs,
      source,
    );
  }

  /** 跳过剩余动画：进行中的动作立即结束，队列瞬时执行 */
  skip() {
    if (this.isAnimating) this._fastForward = true;
  }

  /* ─── 整体翻转（换手观察角度，不动魔方状态） ─── */

  /** 是否正在做整体翻转动画 */
  get isRotatingView() {
    return this._viewRotating;
  }

  /**
   * 像真人换手一样把整个魔方转 90°：只旋转 root 组，块自身坐标不变。
   * @param {'x'|'y'|'z'} axis
   * @param {number} dir 1 = 与同名面顺时针对应（x 同 R，y 同 U，z 同 F）
   */
  async rotateView(axis, dir = 1, duration = 200) {
    if (!VIEW_AXES[axis]) return;
    // 连按不丢：排队依次执行
    this._viewQueue.push({ axis, dir, duration });
    if (this._viewRotating) return;
    while (this._viewQueue.length) {
      const job = this._viewQueue.shift();
      const q = new THREE.Quaternion().setFromAxisAngle(
        VIEW_AXES[job.axis],
        (job.dir * Math.PI) / 2,
      );
      const target = this.root.quaternion.clone().premultiply(q);
      await this._rotateRootTo(target, job.duration);
    }
  }

  /** 回到标准观察角度 */
  async resetOrientation(duration = 320) {
    await this.setViewFlip(false, duration);
  }

  /**
   * 直接把观察朝向设成「白面朝上」（绕 x 转 180°）或标准朝向。
   * 与 rotateView 的区别：这是绝对朝向、不做叠加 —— 连续进两个翻转关不会转成 x4。
   */
  async setViewFlip(on, duration = 0) {
    this._viewQueue.length = 0;
    while (this._viewRotating) await new Promise(r => setTimeout(r, 16));
    const target = on
      ? new THREE.Quaternion().setFromAxisAngle(VIEW_AXES.x, Math.PI)
      : new THREE.Quaternion();
    await this._rotateRootTo(target, duration);
  }

  _rotateRootTo(target, duration = 200) {
    const start = this.root.quaternion.clone();
    if (duration <= 0) {
      this.root.quaternion.copy(target);
      return Promise.resolve();
    }
    this._viewRotating = true;
    return new Promise(resolve => {
      const t0 = performance.now();
      const tick = () => {
        const t = Math.min((performance.now() - t0) / duration, 1);
        this.root.quaternion.copy(start).slerp(target, easeInOutCubic(t));
        if (t < 1) {
          requestAnimationFrame(tick);
        } else {
          this.root.quaternion.copy(target);
          this._viewRotating = false;
          resolve();
        }
      };
      tick();
    });
  }

  /* ─── 状态导出（供求解器使用） ─── */

  /**
   * 导出 20 个可动块的位置与朝向（局部坐标系，与 root 的翻转无关）。
   * 结构见 solver/lbl.js 文件头。
   */
  exportState() {
    const pieces = [];
    const v = new THREE.Vector3();
    const basis = (c, x, y, z) => {
      v.set(x, y, z).applyQuaternion(c.quaternion);
      return [Math.round(v.x), Math.round(v.y), Math.round(v.z)];
    };
    for (const c of this.cubelets) {
      const p = c.userData.initPos;
      const zeros = (p.x === 0 ? 1 : 0) + (p.y === 0 ? 1 : 0) + (p.z === 0 ? 1 : 0);
      if (zeros >= 2) continue; // 中心块不参与
      pieces.push({
        kind: zeros === 0 ? 'c' : 'e',
        home: [p.x, p.y, p.z],
        pos: [
          Math.round(c.position.x),
          Math.round(c.position.y),
          Math.round(c.position.z),
        ],
        bx: basis(c, 1, 0, 0),
        by: basis(c, 0, 1, 0),
        bz: basis(c, 0, 0, 1),
      });
    }
    return pieces;
  }

  /* ─── 教学扩展 ─── */

  /** 锁定用户输入（拖拽转面 / 面按钮 / 键盘）；source='system' 不受影响。OrbitControls 不在此层 */
  setInteractionLocked(locked) {
    this._interactionLocked = !!locked;
  }

  /** 切换配色方案（保留当前状态，按新方案重着色） */
  setColorScheme(name) {
    if (!COLOR_SCHEMES[name]) throw new Error(`Unknown color scheme: ${name}`);
    this._colorScheme = name;
    this.setStickerMask(this._maskFn);
  }

  /**
   * 贴纸聚焦遮罩。fn(initPos, stickerKey) 返回 true 显示原色，false 显示低饱和深灰。
   * stickerKey ∈ 'right'|'left'|'up'|'down'|'front'|'back'，仅外部贴纸会被调用。
   * @param {Function|null} fn 传 null 恢复全彩
   */
  setStickerMask(fn) {
    this._maskFn = fn ?? null;
    const colors = COLOR_SCHEMES[this._colorScheme];
    for (const c of this.cubelets) {
      const stickers = c.userData.stickers;
      c.material.forEach((mat, i) => {
        const key = stickers[i];
        if (!key) return; // 内部黑色缝隙保持不变
        const show = !this._maskFn || this._maskFn(c.userData.initPos, key);
        mat.color.set(show ? colors[key] : MASKED_COLOR);
      });
    }
  }

  /**
   * 瞬时建题：安全中止当前动作队列后重建魔方，再瞬间执行一串动作（不记历史、无闪烁动画）。
   * @param {{face: string, dir: number}[]} moves
   */
  async applyMovesInstant(moves) {
    await this._quiesce();
    this.moveHistory = [];
    this._maskFn = null;
    this._rebuild();
    for (const m of moves) {
      this._animateFace(m.face, m.dir, 0);
      this.onMoveComplete?.(m.face, m.dir, 'system');
    }
  }

  /** 等待进行中的动画/拖拽收尾，并丢弃排队中未执行的动作（逐个 resolve 防悬挂） */
  async _quiesce() {
    this._queue.forEach(it => it.resolve());
    this._queue = [];
    this._fastForward = true;
    while (this._processing || this._dragging) {
      await new Promise(r => setTimeout(r, 16));
    }
    this._fastForward = false;
  }

  /* ─── 辅助：选中某一面的所有小方块 ─── */
  _selectCubiesForFace(face) {
    const d = FACE_DEFS[face];
    return this.cubelets.filter(c => Math.abs(c.position[d.axis] - d.layer) < 0.5);
  }

  /* ─── 辅助：创建 pivot 并将小方块挂上去 ─── */
  _createPivot(cubies) {
    const pivot = new THREE.Object3D();
    this.root.add(pivot);
    cubies.forEach(c => pivot.attach(c));
    return pivot;
  }

  /* ─── 辅助：将小方块从 pivot 拆回场景并取整 ─── */
  _finalizeDrag({ pivot, cubies }) {
    pivot.updateMatrixWorld(true);
    cubies.forEach(c => {
      this.root.attach(c);
      c.position.x = Math.round(c.position.x);
      c.position.y = Math.round(c.position.y);
      c.position.z = Math.round(c.position.z);
    });
    this.root.remove(pivot);
  }

  /* ─── 获取面定义（供外界拖拽计算角度用） ─── */
  static getFaceDef(face) {
    return FACE_DEFS[face];
  }

  /* ─── 视角面名 ↔ 模型面名 ───
   * 整体翻转（root 旋转）后，观察者口中的「上面」可能对应模型里的 D 面。
   * 这两个换算按 root 的当前朝向实时推导：把模型面法线转到世界系，落在哪个
   * 世界轴上，那个世界轴对应的面名就是观察者看到的名字。
   */
  viewFaceToModel(viewFace) {
    const target = FACE_NORMALS[viewFace];
    if (!target) return viewFace;
    const q = this.root.quaternion;
    const v = new THREE.Vector3();
    for (const face of FACE_NAMES) {
      const n = FACE_NORMALS[face];
      v.set(n[0], n[1], n[2]).applyQuaternion(q);
      if (
        Math.round(v.x) === target[0] &&
        Math.round(v.y) === target[1] &&
        Math.round(v.z) === target[2]
      ) return face;
    }
    return viewFace;
  }

  /** 反向：模型面名在当前视角下叫什么 */
  modelFaceToView(modelFace) {
    const n = FACE_NORMALS[modelFace];
    if (!n) return modelFace;
    const v = new THREE.Vector3(n[0], n[1], n[2]).applyQuaternion(this.root.quaternion);
    const t = [Math.round(v.x), Math.round(v.y), Math.round(v.z)];
    for (const face of FACE_NAMES) {
      const fn = FACE_NORMALS[face];
      if (fn[0] === t[0] && fn[1] === t[1] && fn[2] === t[2]) return face;
    }
    return modelFace;
  }

  /* ─── 拖拽：开始 ─── */
  /**
   * 在面上按下时调用，创建 pivot 并将该层小方块挂上去。
   * @param {string}  face     'R'|'L'|'U'|'D'|'F'|'B'
   * @param {THREE.Object3D} [overlay]  如果传入，会 attach 到 pivot 上一同旋转
   * @returns {object|null} drag 句柄，返回 null 表示无法开始（动画中或输入锁定）
   */
  startDrag(face, overlay) {
    if (this.isAnimating || this._interactionLocked) return null;
    this._dragging = true;
    this._dragRelease = new Promise(r => { this._dragReleaseFn = r; });

    const cubies = this._selectCubiesForFace(face);
    const pivot = this._createPivot(cubies);

    // 将高亮蒙版挂到 pivot 上，随面旋转
    if (overlay) pivot.attach(overlay);

    return {
      pivot,
      axis:     FACE_DEFS[face].axis,
      sign:     FACE_DEFS[face].sign,
      cubies,
      face,
    };
  }

  /* ─── 拖拽：更新旋转角度 ─── */
  /**
   * 鼠标拖动过程中持续调用，让该面跟随鼠标旋转。
   * @param {object} drag      startDrag 返回的句柄
   * @param {number} angleRad  累计旋转弧度（绕 axis 正方向的右手系角度，与光标绕面中心的角向一致）
   */
  updateDrag(drag, angleRad) {
    drag.pivot.rotation[drag.axis] = angleRad;
  }

  /* ─── 拖拽：结束（吸附到 90° 倍数 + 记录历史） ─── */
  /**
   * 鼠标松开时调用，吸附到最近的 90° 倍数（最多 ±180°）并拆回场景。
   * 拖拽不足 30° 回弹取消。一次手势转 180° 是真人做 F2/U2/R2 的自然动作，
   * 吸附 180° 时按两个 90° 原子上报（与两次拖拽等价，教学引擎的半完成态直接收尾）。
   * @param {object}  drag     startDrag 返回的句柄
   * @param {THREE.Object3D} [overlay]  高亮蒙版，在清理 pivot 前拆回场景
   * @returns {{ snappedDir: number }}  旋转方向：1 顺 / -1 逆 / 0 取消（180° 时为该方向）
   */
  async endDrag(drag, overlay) {
    const currentAngle = drag.pivot.rotation[drag.axis];
    // 转到记法角度空间：dir = +1（顺时针）对应 -sign * axisAngle
    const moveAngle = -drag.sign * currentAngle;

    // 吸附到最近的 90° 倍数：1 个或 2 个季度转；不足 30° 回弹
    let quarters = Math.round(moveAngle / (Math.PI / 2));
    if (quarters === 0) {
      quarters = Math.abs(moveAngle) < Math.PI / 6 ? 0 : (moveAngle > 0 ? 1 : -1);
    }
    quarters = Math.max(-2, Math.min(2, quarters));
    const snapped = quarters * (Math.PI / 2);

    const targetAngle = -drag.sign * snapped;

    // 短动画平滑吸附 / 回弹
    const startAngle = currentAngle;
    const duration = 70;
    const startTime = performance.now();

    await new Promise(resolve => {
      const tick = () => {
        const elapsed = performance.now() - startTime;
        const t = Math.min(elapsed / duration, 1);
        const eased = easeInOutCubic(t);
        drag.pivot.rotation[drag.axis] = startAngle + (targetAngle - startAngle) * eased;

        if (t < 1) {
          requestAnimationFrame(tick);
        } else {
          drag.pivot.rotation[drag.axis] = targetAngle;

          // 在清理 pivot 前把蒙版拆回场景
          if (overlay) this.root.attach(overlay);

          this._finalizeDrag(drag);
          resolve();
        }
      };
      tick();
    });

    if (snapped !== 0) {
      const dir = snapped > 0 ? 1 : -1;
      // 180° 手势 = 两个 90° 原子：历史与教学引擎都按原子记，和拖两次完全等价
      for (let i = 0; i < Math.abs(quarters); i++) {
        this.moveHistory.push({ face: drag.face, direction: dir });
        this.onMoveComplete?.(drag.face, dir, 'user');
      }
      this._releaseDrag();
      this.onUpdate?.();
      return { snappedDir: dir };
    }
    this._releaseDrag();
    this.onUpdate?.();
    return { snappedDir: 0 };
  }

  _releaseDrag() {
    this._dragging = false;
    this._dragReleaseFn?.();
    this._dragReleaseFn = null;
    this._dragRelease = null;
  }

  /* ─── 打乱 ─── */
  /**
   * @param {number} moves  随机步数
   * @returns {Promise<void[]>} 全部动作完成
   */
  scramble(moves = 20) {
    let last = '';
    const seq = [];
    for (let i = 0; i < moves; i++) {
      let face;
      do {
        face = FACE_NAMES[Math.floor(Math.random() * FACE_NAMES.length)];
      } while (face === last);
      last = face;
      seq.push({ face, dir: Math.random() < 0.5 ? 1 : -1 });
    }
    // 一次性入队（同步块），保证与其它输入的先后关系稳定；打乱动画提速
    const fast = Math.min(this.animSpeedMs, 70);
    return Promise.all(seq.map(m => this._enqueue(m.face, m.dir, true, fast, 'system')));
  }

  /* ─── 还原（反转历史，含尚未执行的排队动作） ─── */
  solve() {
    if (this._dragging) return Promise.resolve();

    const all = [...this.moveHistory];
    if (this._current?.record) {
      all.push({ face: this._current.face, direction: this._current.dir });
      this._current.record = false;
    }
    for (const it of this._queue) {
      if (it.record) {
        all.push({ face: it.face, direction: it.dir });
        it.record = false;
      }
    }
    if (all.length === 0) return Promise.resolve();

    this.moveHistory = [];
    const reversed = all.reverse();
    const fast = Math.min(this.animSpeedMs, 70);
    return Promise.all(
      reversed.map(m => this._enqueue(m.face, -m.direction, false, fast, 'system')),
    );
  }

  /* ─── 获取当前打乱步数 ─── */
  get moveCount() {
    return this.moveHistory.length;
  }

  /* ─── 重置到初始状态 ─── */
  /**
   * @param {object} [opts]
   * @param {string} [opts.colorScheme] 重置时切换配色方案
   */
  async reset(opts = {}) {
    // 动画/拖拽进行中也能重置：先让队列收尾，再重建
    await this._quiesce();
    if (opts.colorScheme) this._colorScheme = opts.colorScheme;
    this._queue.forEach(it => it.resolve());
    this._queue = [];
    this._fastForward = false;
    this.moveHistory = [];
    this._maskFn = null;
    this._rebuild();
  }

  /* ─── 重建全部小方块（dispose + build） ─── */
  _rebuild() {
    this.cubelets.forEach(c => {
      this.root.remove(c);
      c.traverse(obj => {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
        else obj.material?.dispose();
      });
    });
    this.cubelets = [];
    this._build();
  }
}
