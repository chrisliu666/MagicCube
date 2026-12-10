/**
 * ui.js — 教学侧栏 UI
 *
 * 渲染阶段导航、子关 Tab、口诀与目标、遮罩开关、公式步骤条、
 * 操作提示栏、教学工具栏与通关提示，并把事件桥接到 TutorialEngine。
 */

import { LESSONS } from './lessons.js';
import { keyHint, viewFaceOf } from './engine.js';

export function createTutorialUI({ engine, root }) {
  root.innerHTML = `
    <div class="tut-sysline" data-el="sysline"></div>
    <div class="tut-head">
      <div class="tut-title">层先法教学</div>
      <div class="tut-stages" data-el="stages"></div>
      <div class="tut-lessons" data-el="lessons"></div>
    </div>
    <div class="tut-goal">
      <div class="tut-goal-text" data-el="goal"></div>
      <div class="tut-goal-hint" data-el="hint"></div>
    </div>
    <div class="tut-steps-wrap">
      <div class="tut-steps-head">
        <div class="tut-steps-title">公式步骤</div>
        <div class="tut-mask">
          <button class="tut-btn mini" data-act="mask-focus">聚焦本步</button>
          <button class="tut-btn mini" data-act="mask-full">显示全色</button>
        </div>
      </div>
      <div class="tut-steps" data-el="steps"></div>
    </div>
    <div class="tut-keyhint" data-el="keyhint"></div>
    <div class="tut-tip">换手观察：<b>x</b> / <b>y</b> / <b>z</b> 整体翻转（Shift 反向）</div>
    <div class="tut-message" data-el="message"></div>
    <div class="tut-footer">
      <div class="tut-win" data-el="win" hidden>
        <span class="tut-win-text">本关完成！</span>
        <span class="tut-win-actions">
          <button class="tut-btn mini" data-act="retry">再练一次</button>
          <button class="tut-btn mini primary" data-act="next">下一关</button>
        </span>
      </div>
      <div class="tut-actions">
        <button class="tut-btn" data-act="demo-step" data-el="demoStepBtn">单步提示</button>
        <button class="tut-btn" data-act="demo-all" data-el="demoAllBtn">自动演示</button>
        <button class="tut-btn" data-act="undo" data-el="undoBtn">撤销上一步</button>
        <button class="tut-btn" data-act="reset">重置本关</button>
      </div>
    </div>
  `;

  const $ = (sel) => root.querySelector(`[data-el="${sel}"]`);
  const els = {
    sysline: $('sysline'),
    stages: $('stages'),
    lessons: $('lessons'),
    goal: $('goal'),
    hint: $('hint'),
    steps: $('steps'),
    keyhint: $('keyhint'),
    message: $('message'),
    win: $('win'),
    demoStepBtn: $('demoStepBtn'),
    demoAllBtn: $('demoAllBtn'),
    undoBtn: $('undoBtn'),
  };

  /* ─── 渲染 ─── */

  /** 把 U R U' R' 这类公式串包成 <b>，goal/keyhint 的视觉锚点 */
  const hl = (text) =>
    String(text).replace(/(?<![A-Za-z0-9])([RLUDFB](?:2|')?)(?![A-Za-z0-9])/g, '<b>$1</b>');

  function render() {
    const lesson = engine.lesson;
    const stage = LESSONS[engine.stageIndex];

    // 阶段导航
    els.stages.innerHTML = LESSONS.map((s, i) => {
      const done = s.lessons.every(l => engine.progress.has(l.id));
      return `<button class="tut-stage${i === engine.stageIndex ? ' active' : ''}"
        data-act="stage" data-i="${i}">
        <span class="dot${done ? ' done' : ''}"></span>阶段${s.id} ${s.title}
      </button>`;
    }).join('');

    // 子关 Tab
    els.lessons.innerHTML = stage.lessons.map((l, i) => {
      const done = engine.progress.has(l.id);
      return `<button class="tut-lesson${i === engine.lessonIndex ? ' active' : ''}"
        data-act="lesson" data-i="${i}">
        <span class="dot${done ? ' done' : ''}"></span>${l.title}
      </button>`;
    }).join('');

    els.sysline.textContent =
      `SYS:READY // STAGE ${stage.id} · ${stage.title} // LESSON ${lesson.id}`;
    els.goal.innerHTML = hl(stage.goal);
    els.hint.innerHTML = hl(lesson.hint ?? '');

    // 遮罩开关态
    root.querySelectorAll('[data-act="mask-focus"]').forEach(b =>
      b.classList.toggle('active', !engine.showFullColor));
    root.querySelectorAll('[data-act="mask-full"]').forEach(b =>
      b.classList.toggle('active', engine.showFullColor));

    // 公式步骤条
    if (engine.isGoalMode) {
      els.steps.innerHTML = '<div class="tut-steps-free">自由拼出白色十字即过关</div>';
      els.keyhint.innerHTML = hl('转动任意面拼十字：白棱送到顶面、白色朝上，侧面颜色对齐中心块');
    } else {
      els.steps.innerHTML = engine.tokens.map((t, i) => {
        let cls = 'tut-step pending';
        if (i < engine.tokenIndex) cls = 'tut-step done';
        else if (i === engine.tokenIndex) {
          cls = engine.turnProgress === 1 ? 'tut-step half' : 'tut-step current';
        }
        const mark = i < engine.tokenIndex ? '✓ ' : '';
        const half = (i === engine.tokenIndex && engine.turnProgress === 1) ? '（½）' : '';
        return `<span class="${cls}">${mark}${engine.tokenText(t)}${half}</span>`;
      }).join('');
      const tok = engine.currentToken;
      const hint = tok ? keyHint(tok, viewFaceOf(engine.cube, tok.modelFace)) : '';
      // 键位名（Shift+R / R / r）加粗成 HUD 键帽
      els.keyhint.innerHTML = hint
        .replace(/(Shift\+[A-Za-z0-9]+)/g, '<b>$1</b>')
        .replace(/(按|点|：|、|或)\s*([a-zA-Z0-9])(?![<\w])/g, '$1 <b>$2</b>');
    }

    // 提示 / 错误信息（通关时由底部横幅展示，不再重复）
    const msg = engine.completed ? null : engine.message;
    els.message.textContent = msg ? msg.text : '';
    els.message.className = 'tut-message' + (msg ? ` ${msg.type}` : '');

    // 按钮态
    els.demoStepBtn.disabled = !engine.canDemo;
    els.demoAllBtn.disabled = engine.isGoalMode || engine.completed ||
      (!engine.demoing && (engine.errors.length > 0 || !engine.currentToken));
    els.demoAllBtn.textContent = engine.demoing ? '停止演示' : '自动演示';
    els.undoBtn.disabled = engine.userHistory.length === 0 || engine.demoing || engine.completed;
    els.undoBtn.classList.toggle('warn', engine.errors.length > 0);

    // 通关条
    els.win.hidden = !engine.completed;
  }

  /* ─── 事件 ─── */

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    switch (act) {
      case 'stage':
        engine.setStage(parseInt(btn.dataset.i, 10));
        engine.loadLesson();
        break;
      case 'lesson':
        engine.setLesson(engine.stageIndex, parseInt(btn.dataset.i, 10));
        break;
      case 'mask-focus':
        engine.toggleFullColor(false);
        break;
      case 'mask-full':
        engine.toggleFullColor(true);
        break;
      case 'demo-step':
        engine.demoStep();
        break;
      case 'demo-all':
        engine.demoAll();
        break;
      case 'undo':
        engine.undo();
        break;
      case 'reset':
        engine.stopDemo();
        engine.resetLesson();
        break;
      case 'retry':
        engine.resetLesson();
        break;
      case 'next':
        engine.nextLesson();
        break;
    }
  });

  engine.onChange = render;
  render();

  return {
    destroy() {
      engine.onChange = null;
      root.innerHTML = '';
    },
  };
}
