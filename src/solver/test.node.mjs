/**
 * test.node.mjs — 求解器回归测试（Node，无浏览器依赖）
 *
 *   node src/solver/test.node.mjs [局数]
 *
 * 只依赖 ./lbl.js 的纯逻辑模型：随机打乱 → 求解 → 回放，必须完全复原。
 * 另外先做一轮走法自检（同面转 4 次、正反各一次、公式逆序）。
 */

import {
  solvedPieces,
  cloneState,
  applyMove,
  applyMoves,
  parse,
  solve,
  isSolved,
  FACES,
} from './lbl.js';

let bad = 0;
const fail = (msg) => {
  bad++;
  console.error('FAIL:', msg);
};

/* 走法自检 */
for (const f of FACES) {
  const s = solvedPieces();
  applyMoves(s, [1, 1, 1, 1].map(() => ({ face: f, dir: 1 })));
  if (!isSolved(s)) fail(`${f} ×4 未复原`);

  const t = solvedPieces();
  applyMoves(t, [{ face: f, dir: 1 }, { face: f, dir: -1 }]);
  if (!isSolved(t)) fail(`${f} 正反未复原`);
}
{
  const s = solvedPieces();
  const alg = parse("R U R' U'");
  applyMoves(s, alg);
  applyMoves(s, [...alg].reverse().map(m => ({ face: m.face, dir: -m.dir })));
  if (!isSolved(s)) fail("R U R' U' 逆序未复原");
}

/* 随机打乱回归 */
const N = Number(process.argv[2] ?? 200);
let maxLen = 0;
let totalLen = 0;
let clean = 0;
const t0 = Date.now();

for (let iter = 0; iter < N; iter++) {
  const state = solvedPieces();
  const n = 15 + Math.floor(Math.random() * 20);
  let last = '';
  for (let i = 0; i < n; i++) {
    let f;
    do f = FACES[Math.floor(Math.random() * FACES.length)];
    while (f === last);
    last = f;
    applyMove(state, { face: f, dir: Math.random() < 0.5 ? 1 : -1 });
  }
  if (isSolved(state)) {
    clean++;
    continue;
  }

  const sol = solve(cloneState(state));
  if (!sol) {
    fail(`#${iter} 求解返回 null`);
    continue;
  }
  for (const m of sol) {
    if (!FACES.includes(m.face) || (m.dir !== 1 && m.dir !== -1)) {
      fail(`#${iter} 非法走法 ${JSON.stringify(m)}`);
    }
  }
  const check = cloneState(state);
  applyMoves(check, sol);
  if (!isSolved(check)) {
    fail(`#${iter} 解未复原（${sol.length} 步）`);
    continue;
  }
  maxLen = Math.max(maxLen, sol.length);
  totalLen += sol.length;
}

const avg = (totalLen / Math.max(1, N - clean)).toFixed(1);
console.log(
  `随机 ${N} 局：失败 ${bad}，平均 ${avg} 步，最长 ${maxLen} 步，耗时 ${Date.now() - t0}ms`,
);
process.exit(bad ? 1 : 0);
