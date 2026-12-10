/**
 * test.engine.mjs — 教学引擎端到端回归（真 RubiksCube + TutorialEngine）
 *
 *   npm i three --no-save   # 首次需要（cube.js 依赖 three）
 *   node src/tutorial/test.engine.mjs
 *
 * 逐关：建题 → 按公式逐原子 doMove(source:'user') → 必须触发通关 + 魔方复原。
 * 另断言阶段 1-2（flip）进关后「上面」对应模型 D 面。
 */
import { RubiksCube } from '../cube.js';
import { TutorialEngine, isSolved } from './engine.js';
import { LESSONS } from './lessons.js';

const scene = { add() {}, remove() {} };
const cube = new RubiksCube(scene, { animSpeedMs: 0 });
const engine = new TutorialEngine(cube);
engine.setActive(true);

let bad = 0;
for (let si = 0; si < LESSONS.length; si++) {
  for (let li = 0; li < LESSONS[si].lessons.length; li++) {
    const lesson = LESSONS[si].lessons[li];
    const flip = !!LESSONS[si].flip;
    await engine.setLesson(si, li);

    // 朝向检查：翻转关的「上面」应对应模型的 D 面
    const up = cube.viewFaceToModel('U');
    const wantUp = flip ? 'D' : 'U';
    if (up !== wantUp) {
      bad++;
      console.error('FAIL 朝向', lesson.id, 'view U ->', up, '期望', wantUp);
    }

    if (lesson.mode === 'goal') {
      console.log(lesson.id.padEnd(3), 'goal 关（自由拼）', `朝向 ${up}`);
      continue;
    }

    for (const atom of engine.atoms) {
      await cube.doMove(atom.modelFace, atom.dir, { source: 'user', duration: 0, record: false });
    }

    const solved = isSolved(cube);
    if (!engine.completed || !solved) {
      bad++;
      console.error('FAIL 未通关', lesson.id, 'completed=' + engine.completed, 'solved=' + solved,
        engine.message ? engine.message.text : '');
    } else {
      console.log(lesson.id.padEnd(3), 'OK', `${engine.atoms.length} 步`, `公式 ${lesson.guideMoves.slice(0, 24)}`);
    }
  }
}
console.log(bad ? `FAIL ${bad}` : '全部关卡端到端通过');
process.exit(bad ? 1 : 0);
