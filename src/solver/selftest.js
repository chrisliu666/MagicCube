/**
 * selftest.js — 求解器自检（浏览器控制台）
 *
 * 运行方式（页面加载后，DevTools 控制台）：
 *   import('./src/solver/selftest.js').then(m => m.run())
 *
 * 检查两件事：
 *   1. 纯逻辑模型：随机打乱 N 局，求解后必须完全复原；
 *   2. 真实魔方：若页面已初始化，导出当前状态 → 求解 → 逐步应用 → 必须复原。
 */

import {
  solvedPieces,
  cloneState,
  applyMove,
  applyMoves,
  solve,
  isSolved,
  FACES,
} from './lbl.js';

function scramble(state, n) {
  let last = '';
  for (let i = 0; i < n; i++) {
    let face;
    do {
      face = FACES[Math.floor(Math.random() * FACES.length)];
    } while (face === last);
    last = face;
    applyMove(state, { face, dir: Math.random() < 0.5 ? 1 : -1 });
  }
}

/**
 * @param {{rounds?: number, cube?: import('../cube.js').RubiksCube, skipModel?: boolean}} [opts]
 */
export async function run(opts = {}) {
  const rounds = opts.rounds ?? 30;
  const cube = opts.cube ?? window.__magiccube?.cube;
  const results = [];

  if (!opts.skipModel) {
    let fail = 0;
    let maxLen = 0;
    const t0 = performance.now();
    for (let i = 0; i < rounds; i++) {
      const state = solvedPieces();
      scramble(state, 15 + Math.floor(Math.random() * 20));
      const sol = solve(cloneState(state));
      if (!sol) {
        fail++;
        continue;
      }
      const check = cloneState(state);
      applyMoves(check, sol);
      if (!isSolved(check)) fail++;
      maxLen = Math.max(maxLen, sol.length);
    }
    results.push({
      check: `纯模型 ${rounds} 局随机打乱`,
      ok: fail === 0,
      detail: fail ? `失败 ${fail} 局` : `平均/最长步数正常（最长 ${maxLen}）`,
      ms: Math.round(performance.now() - t0),
    });
  }

  if (cube?.exportState) {
    const sol = solve(cube.exportState());
    let ok = !!sol;
    let detail = sol ? `${sol.length} 步` : '求解返回 null';
    if (ok && sol.length) {
      for (const m of sol) {
        await cube.doMove(m.face, m.dir, { source: 'system', record: false, duration: 0 });
      }
      const solvedNow = isSolved(cloneState(cube.exportState()));
      ok = solvedNow;
      detail += solvedNow ? ' · 应用后已复原' : ' · 应用后仍未复原';
    }
    results.push({ check: '当前魔方状态求解', ok, detail, ms: '—' });
  }

  console.table(results);
  const bad = results.filter(r => !r.ok);
  if (bad.length) console.error(`selftest 失败 ${bad.length} 项`);
  else console.log('selftest：全部通过');
  return { results, failed: bad };
}
