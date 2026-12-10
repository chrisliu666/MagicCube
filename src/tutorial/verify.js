/**
 * verify.js — 课程公式自检
 *
 * 逐一验证引导子关：从复原态执行 setupMoves 后再执行 guideMoves，
 * 27 个小方块必须全部严格回到初始位置与初始旋转（误差 < 1e-4）。
 *
 * 运行方式（页面加载后）：
 *   DevTools 控制台执行：
 *     import('./src/tutorial/verify.js').then(m => m.run())
 *   或使用自动化测试脚本调用 window.__magiccube 后动态导入。
 */

import { parseAlg } from './engine.js';
import { FLAT_LESSONS } from './lessons.js';

/** 严格恒等：所有块位置与四元数均回到初始（误差 < 1e-4） */
function isIdentityState(cube) {
  for (const c of cube.cubelets) {
    const p = c.userData.initPos;
    if (
      Math.abs(c.position.x - p.x) > 1e-4 ||
      Math.abs(c.position.y - p.y) > 1e-4 ||
      Math.abs(c.position.z - p.z) > 1e-4
    ) return false;
    const q = c.quaternion;
    const identity =
      Math.abs(Math.abs(q.w) - 1) < 1e-4 &&
      Math.abs(q.x) < 1e-4 &&
      Math.abs(q.y) < 1e-4 &&
      Math.abs(q.z) < 1e-4;
    if (!identity) return false;
  }
  return true;
}

/**
 * @param {{ cube: import('../cube.js').RubiksCube }} [hooks] 默认取 window.__magiccube
 */
export async function run(hooks) {
  const { cube } = hooks ?? window.__magiccube ?? {};
  if (!cube) throw new Error('未找到魔方实例（window.__magiccube）');

  const results = [];
  for (const lesson of FLAT_LESSONS) {
    if (lesson.mode !== 'guided') {
      results.push({ id: lesson.id, title: lesson.title, check: 'goal 关（不适用）', ok: null });
      continue;
    }
    // 阶段 1-2 的公式写在「白面朝上」视角里，先翻面再按当前朝向换算成模型面
    await cube.setViewFlip(!!lesson.flip, 0);
    const map = (f) => cube.viewFaceToModel(f);
    const setup = parseAlg(lesson.setupMoves).atoms.map(m => ({ face: map(m.face), dir: m.dir }));
    const guide = parseAlg(lesson.guideMoves).atoms.map(m => ({ face: map(m.face), dir: m.dir }));

    await cube.applyMovesInstant(setup);
    for (const m of guide) {
      await cube.doMove(m.face, m.dir, { source: 'system', record: false, duration: 0 });
    }
    const ok = isIdentityState(cube);
    results.push({
      id: lesson.id,
      title: lesson.title,
      check: 'setup+guide 恒等（位姿误差<1e-4）',
      ok,
    });
  }

  // 复位到复原态
  await cube.resetOrientation(0);
  await cube.applyMovesInstant([]);

  const failed = results.filter(r => r.ok === false);
  console.table(results);
  if (failed.length) {
    console.error(`失败 ${failed.length} 项：${failed.map(f => f.id).join(', ')}`);
  } else {
    console.log('verify：全部引导关公式通过');
  }
  return { results, failed };
}
