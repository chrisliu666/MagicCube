/**
 * ui.js — 教学侧栏 UI
 *
 * 渲染阶段导航、子关 Tab、口诀与目标、遮罩开关、公式步骤条、
 * 操作提示栏、教学工具栏与通关提示，并把事件桥接到 TutorialEngine。
 */

import { LESSONS } from './lessons.js';
import { keyHint, viewFaceOf } from './engine.js';
import { t, applyI18n } from '../i18n.js';

export function createTutorialUI({ engine, root }) {
  root.innerHTML = `
    <div class="tut-sysline" data-el="sysline"></div>
    <div class="tut-head">
      <div class="tut-title" data-i18n="ui.tutorialTitle">层先法教学</div>
      <div class="tut-stages" data-el="stages"></div>
      <div class="tut-lessons" data-el="lessons"></div>
    </div>
    <div class="tut-goal">
      <div class="tut-goal-text" data-el="goal"></div>
      <div class="tut-goal-hint" data-el="hint"></div>
    </div>
    <div class="tut-steps-wrap">
      <div class="tut-steps-head">
        <div class="tut-steps-title" data-i18n="ui.formulaSteps">公式步骤</div>
        <div class="tut-mask">
          <button class="tut-btn mini" data-act="mask-focus" data-i18n="ui.focusStep">聚焦本步</button>
          <button class="tut-btn mini" data-act="mask-full" data-i18n="ui.showFull">显示全色</button>
        </div>
      </div>
      <div class="tut-steps" data-el="steps"></div>
    </div>
    <div class="tut-keyhint" data-el="keyhint"></div>
    <div class="tut-tip" data-el="tip"></div>
    <div class="tut-message" data-el="message"></div>
    <div class="tut-footer">
      <div class="tut-win" data-el="win" hidden>
        <span class="tut-win-text" data-i18n="ui.win">本关完成！</span>
        <span class="tut-win-actions">
          <button class="tut-btn mini" data-act="retry" data-i18n="ui.retry">再练一次</button>
          <button class="tut-btn mini primary" data-act="next" data-i18n="ui.next">下一关</button>
        </span>
      </div>
      <div class="tut-actions">
        <button class="tut-btn" data-act="demo-step" data-el="demoStepBtn" data-i18n="ui.demoStep">单步提示</button>
        <button class="tut-btn" data-act="demo-all" data-el="demoAllBtn" data-i18n="ui.demoAll">自动演示</button>
        <button class="tut-btn" data-act="undo" data-el="undoBtn" data-i18n="ui.undo">撤销上一步</button>
        <button class="tut-btn" data-act="reset" data-i18n="ui.resetLesson">重置本关</button>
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
    tip: $('tip'),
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
    applyI18n(root); // 先刷静态文案，动态内容在下面覆盖
    const lesson = engine.lesson;
    const stage = LESSONS[engine.stageIndex];

    // 阶段导航
    els.stages.innerHTML = LESSONS.map((s, i) => {
      const done = s.lessons.every(l => engine.progress.has(l.id));
      const full = t('ui.stageNav', { id: s.id, title: t(`stage.${s.id}.title`) });
      return `<button class="tut-stage${i === engine.stageIndex ? ' active' : ''}"
        data-act="stage" data-i="${i}" title="${full}">
        <span class="tut-stage-text">
          <i><span class="dot${done ? ' done' : ''}"></span>${t('ui.stageNo', { id: s.id })}</i>
          <em>${t(`stage.${s.id}.title`)}</em>
        </span>
      </button>`;
    }).join('');

    // 子关 Tab
    els.lessons.innerHTML = stage.lessons.map((l, i) => {
      const done = engine.progress.has(l.id);
      return `<button class="tut-lesson${i === engine.lessonIndex ? ' active' : ''}"
        data-act="lesson" data-i="${i}">
        <span class="dot${done ? ' done' : ''}"></span>${t(`lesson.${l.id}.title`)}
      </button>`;
    }).join('');

    els.sysline.textContent = t('ui.sysline', {
      id: stage.id, title: t(`stage.${stage.id}.title`), lesson: lesson.id,
    });
    els.goal.innerHTML = hl(t(`stage.${stage.id}.goal`));
    els.hint.innerHTML = hl(t(`lesson.${lesson.id}.hint`));
    els.tip.innerHTML = t('ui.tip');

    // 遮罩开关态
    root.querySelectorAll('[data-act="mask-focus"]').forEach(b =>
      b.classList.toggle('active', !engine.showFullColor));
    root.querySelectorAll('[data-act="mask-full"]').forEach(b =>
      b.classList.toggle('active', engine.showFullColor));

    // 公式步骤条
    if (engine.isGoalMode) {
      els.steps.innerHTML = `<div class="tut-steps-free">${t('ui.freeGoalSteps')}</div>`;
      els.keyhint.innerHTML = hl(t('ui.freeGoalHint'));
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
    // 消息带 key 时渲染期查词 —— 切换语言立即跟着变
    const msg = engine.completed ? null : engine.message;
    const msgText = msg ? (msg.key ? t(msg.key, msg.vars) : msg.text) : '';
    els.message.textContent = msgText;
    els.message.className = 'tut-message' + (msg ? ` ${msg.type}` : '');

    // 按钮态
    els.demoStepBtn.disabled = !engine.canDemo;
    els.demoAllBtn.disabled = engine.isGoalMode || engine.completed ||
      (!engine.demoing && (engine.errors.length > 0 || !engine.currentToken));
    els.demoAllBtn.textContent = engine.demoing ? t('ui.demoStop') : t('ui.demoAll');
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
