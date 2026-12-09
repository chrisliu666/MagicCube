/**
 * lbl.js — 纯逻辑层先法（LBL）求解器
 *
 * 与 Three.js 完全解耦：只吃 20 个可动块（8 角 + 12 棱）的位置与朝向，吐 Singmaster 走法。
 * 独立建模的目的是能在 Node 里对随机打乱做回归测试（见 src/solver/selftest.js）。
 *
 * 状态表示（每个块）：
 *   kind  'c' 角块 / 'e' 棱块
 *   home  复原时的位置，坐标 ∈ {-1, 0, 1}
 *   pos   当前位置
 *   bx/by/bz  该块局部 x/y/z 轴在当前坐标系里的像（整型单位向量）
 *
 * 贴纸方向：局部轴 i 上的贴纸朝 sign(home[i]) * b_i。因此「归位」只需检查
 * pos === home 且 home 中非 0 的各轴上 b_i === e_i，天然兼容棱块绕长轴的自对称。
 *
 * 坐标系与 cube.js 一致：+x = R，+y = U，+z = F；dir=1 表示从该面外侧看顺时针。
 */

/* ─── 走法定义 ───
 * q 为 dir=1 时绕 +axis 的 1/4 圈数（顺时针 = 绕外法线负向），
 * 与 cube.js 的 angle = -sign * dir * π/2 完全同构。
 */
const DEF = {
  R: { axis: 0, layer: 1, q: -1 },
  L: { axis: 0, layer: -1, q: 1 },
  U: { axis: 1, layer: 1, q: -1 },
  D: { axis: 1, layer: -1, q: 1 },
  F: { axis: 2, layer: 1, q: -1 },
  B: { axis: 2, layer: -1, q: 1 },
};

export const FACES = ['U', 'D', 'R', 'L', 'F', 'B'];
const SIDE_FACES = ['R', 'L', 'F', 'B'];

const mv = (face, dir = 1) => ({ face, dir });

/** Node 下调 LBL_DEBUG=1 可看到卡在哪一阶段 */
const DBG = typeof process !== 'undefined' && process.env && process.env.LBL_DEBUG === '1';
function bail(stage) {
  if (DBG) console.error(`[lbl] 求解中断于：${stage}`);
  return null;
}

/** 绕 axis 转 q 个 90°（q = ±1） */
function rotVec(v, axis, q) {
  const [x, y, z] = v;
  if (axis === 0) return q < 0 ? [x, z, -y] : [x, -z, y];
  if (axis === 1) return q < 0 ? [-z, y, x] : [z, y, -x];
  return q < 0 ? [y, -x, z] : [-y, x, z];
}

/* ─── 状态构造 / 复制 ─── */

function makePiece(kind, home) {
  return {
    kind,
    home: home.slice(),
    pos: home.slice(),
    bx: [1, 0, 0],
    by: [0, 1, 0],
    bz: [0, 0, 1],
  };
}

/** 复原态：20 个可动块（中心块不参与） */
export function solvedPieces() {
  const out = [];
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        const zeros = (x === 0) + (y === 0) + (z === 0);
        if (zeros >= 2) continue; // 中心块 / 核心
        out.push(makePiece(zeros === 0 ? 'c' : 'e', [x, y, z]));
      }
    }
  }
  return out;
}

export function cloneState(state) {
  return state.map(p => ({
    kind: p.kind,
    home: p.home.slice(),
    pos: p.pos.slice(),
    bx: p.bx.slice(),
    by: p.by.slice(),
    bz: p.bz.slice(),
  }));
}

/* ─── 走法执行 ─── */

export function applyMove(state, move) {
  const d = DEF[move.face];
  if (!d) throw new Error(`未知面：${move.face}`);
  const q = d.q * (move.dir ?? 1);
  for (const p of state) {
    if (p.pos[d.axis] !== d.layer) continue;
    p.pos = rotVec(p.pos, d.axis, q);
    p.bx = rotVec(p.bx, d.axis, q);
    p.by = rotVec(p.by, d.axis, q);
    p.bz = rotVec(p.bz, d.axis, q);
  }
}

export function applyMoves(state, moves) {
  for (const m of moves) applyMove(state, m);
}

/** 解析 "R U' R2" → 原子走法（R2 拆成两步） */
export function parse(str) {
  const out = [];
  for (const tok of String(str ?? '').trim().split(/\s+/).filter(Boolean)) {
    const face = tok[0];
    if (!DEF[face]) throw new Error(`无法解析走法：${tok}`);
    if (tok.includes('2')) out.push(mv(face), mv(face));
    else out.push(mv(face, tok.includes("'") ? -1 : 1));
  }
  return out;
}

/**
 * 化简走法：合并相邻同面转动（R R → R2、U U' → 空），把「公式拼接」产生的冗余削掉。
 * 只在同一面上合并，不改动任何实质语义。
 */
export function simplify(moves) {
  const runs = [];
  for (const m of moves) {
    const t = m.dir === 1 ? 1 : 3;
    const last = runs[runs.length - 1];
    if (last && last.face === m.face) {
      last.turns = (last.turns + t) % 4;
      if (last.turns === 0) runs.pop();
    } else {
      runs.push({ face: m.face, turns: t });
    }
  }
  const out = [];
  for (const r of runs) {
    if (r.turns === 1) out.push(mv(r.face, 1));
    else if (r.turns === 3) out.push(mv(r.face, -1));
    else if (r.turns === 2) out.push(mv(r.face, 1), mv(r.face, 1));
  }
  return out;
}

/* ─── 判定 ─── */

/** 该块是否在正确位置且朝向正确 */
export function correct(p) {
  if (p.pos[0] !== p.home[0] || p.pos[1] !== p.home[1] || p.pos[2] !== p.home[2]) {
    return false;
  }
  const basis = [p.bx, p.by, p.bz];
  for (let i = 0; i < 3; i++) {
    if (p.home[i] === 0) continue; // 该轴没有贴纸，不约束
    if (basis[i][i] !== 1) return false;
  }
  return true;
}

export function isSolved(state) {
  return state.every(correct);
}

/** 「上层贴纸」是否朝上（OLL 判定） */
const upFacing = (p) => p.by[1] === 1;

/** 已归位的前两层（D 层 + 中层） */
function f2lOk(state) {
  return state.every(p => p.home[1] > 0 || correct(p));
}

/* ─── 搜索工具 ─── */

/** 逐层加深搜索：返回让 goal 成立的最短序列（找不到返回 null） */
function searchSeq(state, goal, maxDepth, faces = FACES) {
  const path = [];
  const dfs = (st, depth) => {
    if (goal(st)) return true;
    if (depth >= maxDepth) return false;
    for (const face of faces) {
      if (path.length && path[path.length - 1].face === face) continue;
      for (const dir of [1, -1]) {
        const next = cloneState(st);
        applyMove(next, { face, dir });
        path.push({ face, dir });
        if (dfs(next, depth + 1)) return true;
        path.pop();
      }
    }
    return false;
  };
  return dfs(cloneState(state), 0) ? path.slice() : null;
}

/** 状态指纹（BFS 去重） */
function signature(state) {
  return state
    .map(p => `${p.pos.join('')}/${p.bx.join('')}${p.by.join('')}${p.bz.join('')}`)
    .join('|');
}

/**
 * 宏走法 BFS：在「整段公式」构成的图里找最短组合。
 * 末层（OLL/PLL）状态空间很小，这个做法既短又稳。
 */
function macroSearch(state, goal, macros, maxDepth, nodeLimit = 120000) {
  const start = cloneState(state);
  if (goal(start)) return [];
  let frontier = [{ st: start, seq: [] }];
  const seen = new Set([signature(start)]);
  for (let d = 0; d < maxDepth; d++) {
    const next = [];
    for (const node of frontier) {
      for (const mac of macros) {
        const st = cloneState(node.st);
        applyMoves(st, mac);
        const key = signature(st);
        if (seen.has(key)) continue;
        seen.add(key);
        const seq = node.seq.concat(mac);
        if (goal(st)) return seq;
        next.push({ st, seq });
        if (seen.size > nodeLimit) return null;
      }
    }
    frontier = next;
    if (!frontier.length) break;
  }
  return null;
}

/* ─── 公式 ─── */

const U_SETUPS = [[], [mv('U')], [mv('U'), mv('U')], [mv('U', -1)]];
const withSetups = (alg) => U_SETUPS.map(s => s.concat(alg));

const ALG_OLL_EDGE = parse("F R U R' U' F'");
const ALG_SUNE = parse("R U R' U R U2 R'");
const ALG_ANTISUNE = parse("R U2 R' U' R U' R'");
const ALG_A_PERM = parse("R' F R' B2 R F' R' B2 R2");
const ALG_T_PERM = parse("R U R' U' R' F R2 U' R' U' R U R' F'");
const ALG_UA_PERM = parse("R U' R U R U R U' R' U' R2");
const ALG_UB_PERM = parse("R2 U R U R' U' R' U' R' U R'");

/** 角块插入候选：f U f' U' 及其镜像，靠重复执行把角块转进槽 */
const CORNER_ALGS = (() => {
  const out = [];
  for (const f of SIDE_FACES) {
    for (const u of [mv('U'), mv('U', -1)]) {
      const fi = mv(f, -1);
      const fp = mv(f, 1);
      const ui = mv('U', -u.dir);
      out.push([fp, u, fi, ui]);
      out.push([fi, ui, fp, u]);
    }
  }
  return out;
})();

/* ─── 中层插入公式（按槽位） ───
 * 标准式只对 FR 槽写成 "U R U' R' U' F' U F"；
 * 其余三个槽由整体绕 y 旋转重标记面名得到（不旋转状态，只换一套面名）。
 */
const MID_ALG_BY_SLOT = {
  '1,1': parse("U R U' R' U' F' U F"), // FR
  '1,-1': parse("U B U' B' U' R' U R"), // BR
  '-1,-1': parse("U L U' L' U' B' U B"), // BL
  '-1,1': parse("U F U' F' U' L' U L"), // FL
};

/** 各槽位公式要求的「取块位置」：目标棱要先进这个 U 位 */
const MID_INCOMING = {
  '1,1': [0, 1, 1], // UF
  '1,-1': [1, 1, 0], // UR
  '-1,-1': [0, 1, -1], // UB
  '-1,1': [-1, 1, 0], // UL
};

const slotKey = (p) => `${p[0]},${p[2]}`;

/* ════════════════════════════════════════
   solve
   ════════════════════════════════════════ */

/**
 * 求一条把给定局面复原的走法序列。
 * @param {Array} pieces 20 个可动块（结构见文件头）
 * @returns {{face: string, dir: number}[]|null} null 表示求解失败
 */
export function solve(pieces) {
  const state = cloneState(pieces);
  const out = [];

  const step = (face, dir) => {
    applyMove(state, { face, dir });
    out.push({ face, dir });
  };
  const emit = (seq) => {
    for (const m of seq) step(m.face, m.dir ?? 1);
  };

  if (isSolved(state)) return [];

  const idxOf = (p) => state.indexOf(p);
  const bottomEdges = state.filter(p => p.kind === 'e' && p.home[1] === -1).map(idxOf);
  const bottomCorners = state.filter(p => p.kind === 'c' && p.home[1] === -1).map(idxOf);
  const middleEdges = state.filter(p => p.kind === 'e' && p.home[1] === 0).map(idxOf);

  /* ── 阶段 1：底层十字（先在 U 层摆出「小花」） ── */
  const inDaisy = (p) => p.pos[1] === 1 && p.by[1] === -1;
  const daisy = [];
  for (const idx of bottomEdges) {
    if (inDaisy(state[idx])) {
      daisy.push(idx);
      continue;
    }
    const seq = searchSeq(
      state,
      s => inDaisy(s[idx]) && daisy.every(i => inDaisy(s[i])),
      5,
      ['U', ...SIDE_FACES],
    );
    if (!seq) return bail('daisy');
    emit(seq);
    daisy.push(idx);
  }

  if (DBG) console.error('stage1 daisy', out.length);

  /* ── 阶段 2：小花逐个对准侧面中心，翻 180° 落到 D 层 ── */
  const dropped = [];
  for (const idx of bottomEdges) {
    if (correct(state[idx])) {
      dropped.push(idx);
      continue;
    }
    const home = state[idx].home;
    const side = home[0] === 1 ? 'R' : home[0] === -1 ? 'L' : home[2] === 1 ? 'F' : 'B';
    let pick = null;
    for (let k = 0; k < 4 && !pick; k++) {
      const trial = cloneState(state);
      const seq = [];
      for (let i = 0; i < k; i++) {
        applyMove(trial, mv('U'));
        seq.push(mv('U'));
      }
      applyMove(trial, mv(side));
      applyMove(trial, mv(side));
      seq.push(mv(side), mv(side));
      if (correct(trial[idx]) && dropped.every(i => correct(trial[i]))) pick = seq;
    }
    if (!pick) return bail('cross-drop');
    emit(pick);
    dropped.push(idx);
  }

  if (DBG) console.error('stage2 cross', out.length);

  /* ── 阶段 3：底层四角（先带到槽位正上方，再重复插入手法） ── */
  const cornerDone = [];
  const keep3 = (s) => bottomEdges.every(i => correct(s[i])) && cornerDone.every(i => correct(s[i]));
  for (const idx of bottomCorners) {
    if (correct(state[idx])) {
      cornerDone.push(idx);
      continue;
    }
    // 卡在底层某个槽里：先翻到 U 层
    if (state[idx].pos[1] === -1) {
      const seq = searchSeq(
        state,
        s => s[idx].pos[1] === 1 && keep3(s),
        4,
        ['U', ...SIDE_FACES],
      );
      if (!seq) return bail('corner-lift');
      emit(seq);
    }
    // 转到自家槽位正上方
    const home = state[idx].home;
    for (let k = 0; k < 4; k++) {
      if (state[idx].pos[0] === home[0] && state[idx].pos[2] === home[2]) break;
      step('U', 1);
    }
    // 重复同一手法直到入槽（白色朝上时最多 5 遍）
    // 先找遍一遍就成功的公式，再试两遍、三遍……保证解尽量短
    let pick = null;
    for (let rep = 1; rep <= 6 && !pick; rep++) {
      for (const alg of CORNER_ALGS) {
        if (pick) break;
        const trial = cloneState(state);
        const seq = [];
        for (let r = 0; r < rep; r++) {
          for (const m of alg) {
            applyMove(trial, m);
            seq.push(m);
          }
        }
        if (correct(trial[idx]) && keep3(trial)) pick = seq;
      }
    }
    if (!pick) return bail('corner-insert');
    emit(pick);
    cornerDone.push(idx);
  }

  if (DBG) console.error('stage3 corners', out.length);

  /* ── 阶段 4：中层四棱 ──
   * 卡在中层错槽 → 用该槽的公式把它顶到 U 层；
   * 到了 U 层 → 试 4 种 U 对齐 + 目标槽公式，取第一个成功且不破坏前两层的结果。
   */
  for (const idx of middleEdges) {
    let guard = 0;
    while (!correct(state[idx]) && guard++ < 10) {
      const p = state[idx];
      if (p.pos[1] === 0) {
        const alg = MID_ALG_BY_SLOT[slotKey(p.pos)];
        if (!alg) return bail('mid-slot');
        const trial = cloneState(state);
        applyMoves(trial, alg);
        if (trial[idx].pos[1] !== 1) return bail('mid-pop');
        emit(alg);
        continue;
      }
      if (p.pos[1] !== 1) return bail('mid-nowhere');

      const key = slotKey(p.home);
      const alg = MID_ALG_BY_SLOT[key];
      let pick = null;
      for (let k = 0; k < 4 && !pick; k++) {
        const trial = cloneState(state);
        const seq = [];
        for (let i = 0; i < k; i++) {
          applyMove(trial, mv('U'));
          seq.push(mv('U'));
        }
        for (const m of alg) {
          applyMove(trial, m);
          seq.push(m);
        }
        if (correct(trial[idx]) && f2lOk(trial)) pick = seq;
      }
      if (pick) {
        emit(pick);
        continue;
      }
      // 翻转态：先把块摆到公式的取块位，塞进错槽，下一轮再顶出来
      const want = MID_INCOMING[key];
      for (let i = 0; i < 4; i++) {
        const q = state[idx];
        if (q.pos[0] === want[0] && q.pos[1] === want[1] && q.pos[2] === want[2]) break;
        step('U', 1);
      }
      emit(alg);
    }
    if (!correct(state[idx])) return bail('mid-insert');
  }

  if (DBG) console.error('stage4 middle', out.length);

  /* ── 阶段 5–7：顶层 ── */
  const upPieces = state.filter(p => p.home[1] === 1).map(idxOf);
  const upEdges = upPieces.filter(i => state[i].kind === 'e');
  const upCorners = upPieces.filter(i => state[i].kind === 'c');

  const stages = [
    {
      name: 'oll-edge',
      goal: (s) => f2lOk(s) && upEdges.every(i => upFacing(s[i])),
      macros: withSetups(ALG_OLL_EDGE),
      depth: 4,
    },
    {
      name: 'oll-corner',
      goal: (s) => f2lOk(s) && upPieces.every(i => upFacing(s[i])),
      macros: withSetups(ALG_SUNE).concat(withSetups(ALG_ANTISUNE)),
      depth: 4,
    },
    {
      name: 'pll-corner',
      goal: (s) =>
        f2lOk(s) && upPieces.every(i => upFacing(s[i])) && upCorners.every(i => correct(s[i])),
      macros: withSetups(ALG_A_PERM).concat(withSetups(ALG_T_PERM)),
      depth: 4,
    },
    {
      name: 'pll-edge',
      goal: (s) => isSolved(s),
      macros: withSetups(ALG_UA_PERM).concat(withSetups(ALG_UB_PERM)),
      depth: 5,
    },
  ];

  for (const st of stages) {
    const seq = macroSearch(state, st.goal, st.macros, st.depth);
    if (!seq) return bail(st.name);
    emit(seq);
  }

  if (DBG) console.error('stage5-7 last layer', out.length);
  if (!isSolved(state)) return bail('final-check');
  return simplify(out);
}
