/**
 * engine.js — 教学状态机
 *
 * 职责：公式解析、逆序建题、步进校验（含 180° 半完成态）、走错容错与撤销、
 * 直觉达标兜底、自动演示、进度持久化。
 * 只依赖 RubiksCube 的公开接口，不触碰自由模式逻辑。
 */

import * as THREE from 'three';
import { STICKER_NORMALS } from '../cube.js';
import { LESSONS, FLAT_LESSONS, MASKS } from './lessons.js';
import { t } from '../i18n.js';

/* ─── 公式解析 ─── */

const TOKEN_RE = /^([RLUDFB])([']?)(2?)$/;

/**
 * 解析标准 Singmaster 字符串（如 "R U' R2 B2"）。
 * @returns {{ tokens: {text,face,dir,turns}[], atoms: {face,dir}[] }}
 *   tokens 为展示步（R2 单胶囊、turns=2）；atoms 为原子步（R2 拆两步 90°）。
 */
export function parseAlg(str) {
  const tokens = [];
  const atoms = [];
  for (const raw of String(str ?? '').trim().split(/\s+/).filter(Boolean)) {
    const m = TOKEN_RE.exec(raw);
    if (!m) throw new Error(`无法解析公式步：${raw}`);
    const face = m[1];
    const prime = m[2] === "'";
    const double = m[3] === '2';
    if (prime && double) throw new Error(`非法公式步：${raw}`);
    const dir = prime ? -1 : 1;
    const turns = double ? 2 : 1;
    tokens.push({ text: raw, face, dir, turns, modelFace: face });
    for (let i = 0; i < turns; i++) atoms.push({ face, dir, modelFace: face });
  }
  return { tokens, atoms };
}

/* ─── 局面判定 ─── */

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();

function _stickersAligned(cubie) {
  const stickers = cubie.userData.stickers;
  for (let i = 0; i < 6; i++) {
    if (!stickers[i]) continue;
    const n = STICKER_NORMALS[i].n;
    _v.set(n[0], n[1], n[2]).applyQuaternion(cubie.quaternion);
    if (
      Math.round(_v.x) !== n[0] ||
      Math.round(_v.y) !== n[1] ||
      Math.round(_v.z) !== n[2]
    ) return false;
  }
  return true;
}

function _atHome(cubie) {
  const p = cubie.userData.initPos;
  return (
    Math.round(cubie.position.x) === p.x &&
    Math.round(cubie.position.y) === p.y &&
    Math.round(cubie.position.z) === p.z
  );
}

/** 全魔方复原：27 块回初始位置且各贴纸世界法向归位 */
export function isSolved(cube) {
  for (const c of cube.cubelets) {
    if (!_atHome(c)) return false;
    if (!_stickersAligned(c)) return false;
  }
  return true;
}

/** 白色十字达标：4 条白棱回家且白/侧贴纸法向归位（教学配色 down=白） */
export function isWhiteCrossSolved(cube) {
  for (const c of cube.cubelets) {
    const p = c.userData.initPos;
    const isEdge = (p.x === 0) !== (p.z === 0);
    if (p.y !== -1 || !isEdge) continue;
    if (!_atHome(c) || !_stickersAligned(c)) return false;
  }
  return true;
}

/* ─── 文案工具 ─── */

/** 面名本地化（右面 / 右面 / Right face …） */
export const faceName = (face) => t('face.' + face);
const FACE_ORDER = ['R', 'L', 'U', 'D', 'F', 'B'];

/** 展示步文本：dir=1 → R，dir=-1 → R' */
export function fmtMove(face, dir) {
  return dir === 1 ? face : `${face}'`;
}

/** 模型面名 -> 当前视角下的面名（给用户看/给键位用） */
export function viewFaceOf(cube, modelFace) {
  return cube?.modelFaceToView ? cube.modelFaceToView(modelFace) : modelFace;
}

/**
 * 当前步的中文动作 + 键位提示（键位约定：大写=顺时针，小写=逆时针）。
 * @param {object} token
 * @param {string} [viewFace] 当前视角下的面名（用户翻面后按键位置会变，由调用方传入）
 */
export function keyHint(token, viewFace) {
  const { dir, turns } = token;
  const face = viewFace || token.face;
  const vars = { face: t('face.' + face), F: face, f: face.toLowerCase() };
  if (turns === 2) return t('hint.dbl', vars);
  return dir === 1 ? t('hint.cw', vars) : t('hint.ccw', vars);
}

/* ─── 进度持久化 ─── */

const PROGRESS_KEY = 'magiccube.lbl.progress';

function loadProgress() {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

function saveProgress(set) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify([...set]));
  } catch { /* 隐私模式等场景忽略 */ }
}

/* ════════════════════════════════════════
   TutorialEngine
   ════════════════════════════════════════ */
export class TutorialEngine {
  /**
   * @param {import('../cube.js').RubiksCube} cube
   */
  constructor(cube) {
    this.cube = cube;
    this.active = false;
    this.loading = false;
    this.demoing = false;
    this.completed = false;

    this.stageIndex = 0;
    this.lessonIndex = 0;

    /** 展示步 / 原子步（当前关 guideMoves） */
    this.tokens = [];
    this.atoms = [];

    // 步进状态
    this.tokenIndex = 0;
    this.turnProgress = 0;   // 180° 步的半完成进度
    this.halfDir = 0;        // 半完成时记住的方向

    /** 走错的步（栈顶为最近错误） */
    this.errors = [];
    /** 用户操作历史（含撤销用快照） */
    this.userHistory = [];
    /** 最近一条提示（错误红字 / 提示） */
    this.message = null;

    this.showFullColor = false;
    this.progress = loadProgress();

    /** 状态变化通知（ui 刷新） */
    this.onChange = null;

    cube.onMoveComplete = (face, dir, source) => this._onMoveComplete(face, dir, source);
  }

  get lesson() {
    return FLAT_LESSONS.find(l => l.id === this.lessonId) ?? FLAT_LESSONS[0];
  }

  get lessonId() {
    return LESSONS[this.stageIndex].lessons[this.lessonIndex].id;
  }

  get isGoalMode() {
    return this.lesson.mode === 'goal';
  }

  /** 公式步在「当前视角」下的写法（用户手动翻面后显示也随之变） */
  tokenText(tok) {
    const f = viewFaceOf(this.cube, tok.modelFace);
    return tok.turns === 2 ? `${f}2` : fmtMove(f, tok.dir);
  }

  /** 当前待做展示步 */
  get currentToken() {
    return this.tokens[this.tokenIndex] ?? null;
  }

  _changed(event) {
    this.onChange?.(event);
  }

  /* ─── 模式生命周期 ─── */

  setActive(on) {
    this.active = !!on;
    if (!on) {
      this.demoing = false;
      this.cube.setInteractionLocked(false);
    }
  }

  /* ─── 关卡加载 ─── */

  async loadLesson() {
    this.loading = true;
    this.cube.setInteractionLocked(true);
    try {
      const lesson = this.lesson;

      // 阶段 1-2 采用「白面朝上」教法：先把魔方整体翻过来再建题，
      // 这样学生做的是顶面（看得见），做完翻回去就是底层。
      await this.cube.setViewFlip(!!lesson.flip, 0);

      // 快照本关的「视角面名 -> 模型面名」，公式与建题都按它换算；
      // 之后用户手动翻面不影响本关公式的含义
      this._map = {};
      for (const f of FACE_ORDER) this._map[f] = this.cube.viewFaceToModel(f);
      const toModel = (face) => this._map[face] || face;

      const { tokens, atoms } = parseAlg(lesson.guideMoves ?? '');
      for (const t of tokens) t.modelFace = toModel(t.face);
      for (const a of atoms) a.modelFace = toModel(a.face);
      this.tokens = tokens;
      this.atoms = atoms;
      this.tokenIndex = 0;
      this.turnProgress = 0;
      this.halfDir = 0;
      this.errors = [];
      this.userHistory = [];
      this.completed = false;
      this.message = null;

      const setup = parseAlg(lesson.setupMoves).atoms.map(m => ({
        face: toModel(m.face),
        dir: m.dir,
      }));
      await this.cube.applyMovesInstant(setup);
      this.cube.setStickerMask(this.showFullColor ? null : MASKS[lesson.mask]);
    } finally {
      this.loading = false;
      this.cube.setInteractionLocked(false);
      this._changed('load');
    }
  }

  setStage(i) {
    if (i < 0 || i >= LESSONS.length) return;
    this.stageIndex = i;
    this.lessonIndex = 0;
  }

  setLesson(stageIndex, lessonIndex) {
    const stage = LESSONS[stageIndex];
    if (!stage || !stage.lessons[lessonIndex]) return;
    this.stageIndex = stageIndex;
    this.lessonIndex = lessonIndex;
    return this.loadLesson();
  }

  async nextLesson() {
    const stage = LESSONS[this.stageIndex];
    if (this.lessonIndex + 1 < stage.lessons.length) {
      return this.setLesson(this.stageIndex, this.lessonIndex + 1);
    }
    if (this.stageIndex + 1 < LESSONS.length) {
      return this.setLesson(this.stageIndex + 1, 0);
    }
  }

  async prevLesson() {
    if (this.lessonIndex > 0) {
      return this.setLesson(this.stageIndex, this.lessonIndex - 1);
    }
    if (this.stageIndex > 0) {
      const prev = LESSONS[this.stageIndex - 1];
      return this.setLesson(this.stageIndex - 1, prev.lessons.length - 1);
    }
  }

  async resetLesson() {
    return this.loadLesson();
  }

  toggleFullColor(on) {
    this.showFullColor = !!on;
    this.cube.setStickerMask(this.showFullColor ? null : MASKS[this.lesson.mask]);
    this._changed('mask');
  }

  /* ─── 用户步校验 ─── */

  _onMoveComplete(face, dir, source) {
    if (!this.active || this.loading) return;
    if (source !== 'user') return; // 系统动作（演示/撤销/建题）不走校验
    this._handleUserMove(face, dir);
  }

  _handleUserMove(face, dir) {
    if (this.completed) return;

    // 进入处理前的状态快照（撤销时精确回滚）
    const pre = {
      tokenIndex: this.tokenIndex,
      turnProgress: this.turnProgress,
      halfDir: this.halfDir,
      errors: this.errors.map(e => ({ ...e })),
    };
    const push = (kind) => this.userHistory.push({ face, dir, kind, ...pre });

    // 兜底：任何手法提前复原整个魔方 → 直接通关
    if (isSolved(this.cube)) {
      push('solved');
      this._win();
      return;
    }

    // 走错未撤销期间：一切转动都视为新错误（提示先撤销）；
    // 若用户自己把错误步转回去（自撤销）则弹出错误栈
    if (this.errors.length > 0) {
      const top = this.errors[this.errors.length - 1];
      if (top.face === face && top.dir === -dir) {
        this.errors.pop();
        push('undo');
        this.message = { type: 'info', key: 'msg.undo', vars: { mv: fmtMove(viewFaceOf(this.cube, face), dir) } };
      } else {
        this.errors.push({ face, dir });
        push('error');
        this.message = {
          type: 'error',
          key: 'msg.needUndo',
          vars: { mv: fmtMove(viewFaceOf(this.cube, face), dir) },
        };
      }
      this._changed('move');
      return;
    }

    // goal 关（1A）：自由转动，检查白色十字
    if (this.isGoalMode) {
      push('free');
      if (isWhiteCrossSolved(this.cube)) {
        this._win();
        return;
      }
      this.message = null;
      this._changed('move');
      return;
    }

    // guided 关：对照当前展示步
    const tok = this.currentToken;
    if (!tok) {
      this._changed('move');
      return;
    }

    if (face !== tok.modelFace) {
      this.errors.push({ face, dir });
      push('error');
      this.message = {
        type: 'error',
        key: 'msg.expect',
        vars: { want: this.tokenText(tok), got: fmtMove(viewFaceOf(this.cube, face), dir) },
      };
      this._changed('move');
      return;
    }

    if (tok.turns === 1) {
      if (dir === tok.dir) {
        push('ok');
        this._advance();
      } else {
        this.errors.push({ face, dir });
        push('error');
        this.message = {
          type: 'error',
          key: 'msg.expect',
          vars: { want: this.tokenText(tok), got: fmtMove(viewFaceOf(this.cube, face), dir) },
        };
        this._changed('move');
      }
      return;
    }

    // 180° 步：第一次任意方向进入半完成；同向第二下完成；反向退回未开始
    if (this.turnProgress === 0) {
      push('half');
      this.turnProgress = 1;
      this.halfDir = dir;
      this.message = { type: 'info', key: 'msg.half', vars: { tok: this.tokenText(tok) } };
      this._changed('move');
      return;
    }
    if (dir === this.halfDir) {
      push('ok');
      this.turnProgress = 0;
      this.halfDir = 0;
      this._advance();
      return;
    }
    // 第二下转反：退回未开始态（两下抵消，物理状态已回到本步起点）
    push('cancel');
    this.turnProgress = 0;
    this.halfDir = 0;
    this.message = { type: 'info', key: 'msg.halfCancel', vars: { tok: this.tokenText(tok) } };
    this._changed('move');
  }

  _advance() {
    this.tokenIndex++;
    this.message = null;
    if (this.tokenIndex >= this.tokens.length) {
      this._win();
      return;
    }
    this._changed('move');
  }

  _win() {
    this.completed = true;
    this.message = { type: 'win', key: 'ui.win' };
    this.progress.add(this.lesson.id);
    saveProgress(this.progress);
    this._changed('win');
  }

  /* ─── 撤销 ─── */

  /** 撤销上一步用户操作（含错误步），以系统动作执行逆步并回滚步进状态 */
  async undo() {
    if (!this.active || this.loading || this.demoing || this.completed) return;
    const last = this.userHistory.pop();
    if (!last) return;

    this.cube.setInteractionLocked(true);
    try {
      await this.cube.doMove(last.face, -last.dir, {
        source: 'system',
        record: false,
        duration: 250,
      });
    } finally {
      this.cube.setInteractionLocked(false);
    }

    // 按快照回滚
    this.tokenIndex = last.tokenIndex;
    this.turnProgress = last.turnProgress;
    this.halfDir = last.halfDir;
    this.errors = last.errors.map(e => ({ ...e }));
    this.message = { type: 'info', key: 'msg.undo', vars: { mv: fmtMove(viewFaceOf(this.cube, last.face), last.dir) } };
    this._changed('undo');
  }

  /* ─── 演示 ─── */

  /** 动画演示当前展示步（180° 步演示两下），速度 450ms/90° */
  async demoStep() {
    if (!this.canDemo) return;
    await this._runDemo(false);
  }

  /** 依次播完剩余公式；再次调用可停止 */
  async demoAll() {
    if (this.demoing) {
      this.stopDemo();
      return;
    }
    await this._runDemo(true);
  }

  stopDemo() {
    this.demoing = false;
    this.cube.setInteractionLocked(false);
    this._changed('demo-stop');
  }

  get canDemo() {
    return (
      this.active &&
      !this.loading &&
      !this.demoing &&
      !this.completed &&
      !this.isGoalMode &&
      this.errors.length === 0 &&
      this.currentToken
    );
  }

  async _runDemo(all) {
    this.demoing = true;
    this.cube.setInteractionLocked(true);
    this.message = { type: 'info', key: 'msg.demoing' };
    this._changed('demo');
    try {
      while (this.demoing && this.currentToken) {
        const tok = this.currentToken;
        // 半完成的 180° 步只演示剩余一下
        const turns = tok.turns === 2 && this.turnProgress === 1 ? 1 : tok.turns;
        const dir = tok.turns === 2 && this.turnProgress === 1 ? this.halfDir : tok.dir;
        for (let i = 0; i < turns; i++) {
          if (!this.demoing) break;
          // 注意用 modelFace：tok.face 是视角面名，翻转关会转错面
          await this.cube.doMove(tok.modelFace, dir, {
            source: 'system',
            record: false,
            duration: 450,
          });
        }
        if (!this.demoing) break;
        this.turnProgress = 0;
        this.halfDir = 0;
        this.tokenIndex++;
        if (this.tokenIndex >= this.tokens.length) {
          this._win();
          break;
        }
        this._changed('demo');
        if (!all) break;
      }
    } finally {
      this.demoing = false;
      this.cube.setInteractionLocked(false);
      if (!this.completed) {
        this.message = null;
        this._changed('demo-end');
      }
    }
  }
}
