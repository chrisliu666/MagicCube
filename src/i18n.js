/**
 * i18n.js — 三语字典（简体中文 / 繁體中文 / English）
 *
 * 用法：
 *   t('ui.win')                          → 界面静态文案
 *   t('msg.expect', { want, got })       → {var} 插值
 *   t('stage.1.title') / t('lesson.2A.hint')
 *                                        → 课程文本：zh-CN 直接读 lessons.js（单一事实源），
 *                                          zh-TW / en 用本文件的译文，缺译回退 zh-CN
 *   setLocale('en') / applyI18n()        → 切换语言 / 刷新 [data-i18n] 静态节点
 */

import { LESSONS } from './tutorial/lessons.js';

const STORAGE_KEY = 'magiccube.locale';
export const LOCALES = [
  { id: 'zh-CN', label: '简体中文' },
  { id: 'zh-TW', label: '繁體中文' },
  { id: 'en',    label: 'English' },
];

/* ─── 字典 ─── */

const ZH_CN = {
  'ui.freeMode': '自由模式',
  'ui.tutorialMode': '层先法教学',
  'ui.resetView': '回正视角',
  'ui.resetViewTitle': '回到标准观察角度（快捷键 0）',
  'ui.faceOps': '面操作（键盘：大写=顺时针 R，小写=逆时针 r）',
  'ui.flipOps': '整体翻转（键盘 x / y / z，Shift 反向）',
  'ui.scrambleSteps': '打乱步数：',
  'ui.scramble': '打乱',
  'ui.solve': '还原',
  'ui.reset': '重置',
  'ui.movesLabel': '步数：',
  'ui.statusLabel': '状态：',
  'ui.ready': '就绪',
  'ui.animating': '动画中…',
  'ui.solveDone': '已求解 · {n} 步',
  'ui.solveFail': '求解失败，已按历史还原',
  'ui.alreadySolved': '已经是复原状态',
  'ui.tutorialTitle': '层先法教学',
  'ui.stageNav': '阶段{id} {title}',
  'ui.stageNo': '阶段{id}',
  'ui.sysline': 'SYS:READY // STAGE {id} // LESSON {lesson}',
  'ui.formulaSteps': '公式步骤',
  'ui.focusStep': '聚焦本步',
  'ui.showFull': '显示全色',
  'ui.freeGoalSteps': '自由拼出白色十字即过关',
  'ui.freeGoalHint': '转动任意面拼十字：白棱送到顶面、白色朝上，侧面颜色对齐中心块',
  'ui.tip': '换手观察：<b>x</b> / <b>y</b> / <b>z</b> 整体翻转（Shift 反向）',
  'ui.win': '本关完成！',
  'ui.retry': '再练一次',
  'ui.next': '下一关',
  'ui.demoStep': '单步提示',
  'ui.demoAll': '自动演示',
  'ui.demoStop': '停止演示',
  'ui.undo': '撤销上一步',
  'ui.resetLesson': '重置本关',
  'face.R': '右面', 'face.L': '左面', 'face.U': '上面',
  'face.D': '下面', 'face.F': '前面', 'face.B': '后面',
  'hint.cw': '{face}顺时针 90° · 按 Shift+{F} / 点 {F}',
  'hint.ccw': '{face}逆时针 90° · 按 {f} / 点 {F}\'',
  'hint.dbl': '{face}转 180° · 鼠标一次拖半圈即可（或分两次 90°：按 Shift+{F} / {f}）',
  'msg.expect': '期望 {want}，你执行了 {got}',
  'msg.undo': '已撤销 {mv}',
  'msg.needUndo': '请先撤销错误步（点【撤销上一步】），你执行了 {mv}',
  'msg.half': '再同向转 90° 完成 {tok}',
  'msg.halfCancel': '{tok} 已退回未开始，可重新做',
  'msg.demoing': '演示中…（再点【自动演示】可停止）',
};

const ZH_TW = {
  'ui.freeMode': '自由模式',
  'ui.tutorialMode': '層先法教學',
  'ui.resetView': '回正視角',
  'ui.resetViewTitle': '回到標準觀察角度（快捷鍵 0）',
  'ui.faceOps': '面操作（鍵盤：大寫=順時針 R，小寫=逆時針 r）',
  'ui.flipOps': '整體翻轉（鍵盤 x / y / z，Shift 反向）',
  'ui.scrambleSteps': '打亂步數：',
  'ui.scramble': '打亂',
  'ui.solve': '還原',
  'ui.reset': '重置',
  'ui.movesLabel': '步數：',
  'ui.statusLabel': '狀態：',
  'ui.ready': '就緒',
  'ui.animating': '動畫中…',
  'ui.solveDone': '已求解 · {n} 步',
  'ui.solveFail': '求解失敗，已按歷史還原',
  'ui.alreadySolved': '已經是復原狀態',
  'ui.tutorialTitle': '層先法教學',
  'ui.stageNav': '階段{id} {title}',
  'ui.stageNo': '階段{id}',
  'ui.sysline': 'SYS:READY // STAGE {id} // LESSON {lesson}',
  'ui.formulaSteps': '公式步驟',
  'ui.focusStep': '聚焦本步',
  'ui.showFull': '顯示全色',
  'ui.freeGoalSteps': '自由拼出白色十字即過關',
  'ui.freeGoalHint': '轉動任意面拼十字：白稜送到頂面、白色朝上，側面顏色對齊中心塊',
  'ui.tip': '換手觀察：<b>x</b> / <b>y</b> / <b>z</b> 整體翻轉（Shift 反向）',
  'ui.win': '本關完成！',
  'ui.retry': '再練一次',
  'ui.next': '下一關',
  'ui.demoStep': '單步提示',
  'ui.demoAll': '自動演示',
  'ui.demoStop': '停止演示',
  'ui.undo': '撤銷上一步',
  'ui.resetLesson': '重置本關',
  'face.R': '右面', 'face.L': '左面', 'face.U': '上面',
  'face.D': '下面', 'face.F': '前面', 'face.B': '後面',
  'hint.cw': '{face}順時針 90° · 按 Shift+{F} / 點 {F}',
  'hint.ccw': '{face}逆時針 90° · 按 {f} / 點 {F}\'',
  'hint.dbl': '{face}轉 180° · 滑鼠一次拖半圈即可（或分兩次 90°：按 Shift+{F} / {f}）',
  'msg.expect': '期望 {want}，你執行了 {got}',
  'msg.undo': '已撤銷 {mv}',
  'msg.needUndo': '請先撤銷錯誤步（點【撤銷上一步】），你執行了 {mv}',
  'msg.half': '再同向轉 90° 完成 {tok}',
  'msg.halfCancel': '{tok} 已退回未開始，可重新做',
  'msg.demoing': '演示中…（再點【自動演示】可停止）',
  'stage.1.title': '頂層白色十字',
  'stage.1.goal': '先把魔方翻成白面朝上，再把 4 條白色稜塊擺到頂面：白色朝上、側面顏色與中心塊對齊。',
  'lesson.1A.title': '基礎拼十字',
  'lesson.1A.hint': '本關已自動把魔方翻成白面朝上。轉動頂面讓白稜的側面顏色對準中心塊，再把它轉進頂面槽位。不限走法，拼出白色十字即過關。',
  'lesson.1B.title': '底層白稜送上頂面',
  'lesson.1B.hint': '白稜躺在底層（白色朝下）時，做 F2 把它整條翻上頂面，再 U 對準它的槽位。',
  'lesson.1C.title': '頂面翻轉白稜扶正',
  'lesson.1C.hint': '白稜已在頂面但白色朝側面（翻轉）時，做 F R：先把它推到中間層，再從側面送回頂面，白色就朝上了。',
  'stage.2.title': '復原白色角塊',
  'stage.2.goal': '把 4 個白色角塊歸位，完成整個白色層。口訣：目標白角轉到槽位正下方，反覆做 U R U\' R\'（上勾下回）。',
  'lesson.2A.title': '白色朝右（1 遍）',
  'lesson.2A.hint': '白色貼紙朝右時，在槽位正下方做 1 遍 U R U\' R\' 即可入槽。',
  'lesson.2B.title': '白色朝下（3 遍）',
  'lesson.2B.hint': '白色貼紙朝下（朝著黃色面）時，同一手法連續做 3 遍即可轉正入槽。',
  'lesson.2C.title': '白色朝前（5 遍）',
  'lesson.2C.hint': '白色貼紙朝前時，同一手法連續做 5 遍。老手捷徑：R U R\' U\' 一遍到位——用捷徑把魔方拼回也算過關。',
  'stage.3.title': '中層稜塊',
  'stage.3.goal': '復原中間層 4 條稜塊。識別要點：頂層不含黃色的稜塊先與側面中心塊對齊成「倒 T 字」並面向自己（F 面）。',
  'lesson.3A.title': '向右入槽（UF → FR）',
  'lesson.3A.hint': '目標稜塊在 UF 位、要去右槽（FR）時：先 U 轉讓開，做 R U R\' U\'，再回位補 F\' U F。',
  'lesson.3B.title': '向左入槽（UF → FL）',
  'lesson.3B.hint': '目標稜塊在 UF 位、要去左槽（FL）時：鏡像操作，U\' L\' U L 再回位補 F U\' F\'。',
  'stage.4.title': '頂面十字',
  'stage.4.goal': '在頂面拼出黃色十字（暫不管角塊）。統一公式：F R U R\' U\' F\'。',
  'lesson.4A.title': '一字橫放（UL / UR）',
  'lesson.4A.hint': '頂面黃色稜塊呈「一」字（UL / UR）時，做 1 遍 F R U R\' U\' F\' 即成十字。',
  'lesson.4B.title': '九點鐘小拐彎（UB / UL）',
  'lesson.4B.hint': '頂面呈「拐彎」（九點鐘方向）時，連續做兩遍同一公式，中間無需轉動頂層。',
  'stage.5.title': '復原頂面全黃',
  'stage.5.goal': '翻轉頂面角塊讓頂面全黃。看「小魚」魚頭朝向選公式。',
  'lesson.5A.title': '右小魚（魚頭在左前 UFL）',
  'lesson.5A.hint': '「右小魚」：魚頭（唯一朝前的黃色角）在左前 UFL 位，做 R U R\' U R U2 R\'。',
  'lesson.5B.title': '左小魚（魚頭在右前 UFR）',
  'lesson.5B.hint': '「左小魚」：魚頭在右前 UFR 位，做 L\' U\' L U\' L\' U2 L。',
  'stage.6.title': '頂角歸位',
  'stage.6.goal': '讓 4 個頂角各歸其位（顏色到位，朝向可能不對）。全彩觀察。',
  'lesson.6A.title': '同色「眼睛」放背面 B',
  'lesson.6A.hint': '找到一對同色的側面角塊（「眼睛」），把它放到背面 B，再做公式。',
  'stage.7.title': '頂稜歸位',
  'stage.7.goal': '最後調整頂層稜塊順序，完成整個魔方。把已復原的完整面放背面 B。',
  'lesson.7A.title': '逆時針三稜換（完整面放背面 B）',
  'lesson.7A.hint': '頂層三條稜需逆時針換位：完整面朝後，做 R U\' R U R U R U\' R\' U\' R2。',
  'lesson.7B.title': '順時針三稜換（完整面放背面 B）',
  'lesson.7B.hint': '頂層三條稜需順時針換位：完整面朝後，做 R2 U R U R\' U\' R\' U\' R\' U R\'。',
};

const EN = {
  'ui.freeMode': 'Free Play',
  'ui.tutorialMode': 'LBL Tutorial',
  'ui.resetView': 'Reset View',
  'ui.resetViewTitle': 'Back to the standard view (shortcut 0)',
  'ui.faceOps': 'Face moves (keys: uppercase = clockwise R, lowercase = counter-clockwise r)',
  'ui.flipOps': 'Whole-cube rotation (keys x / y / z, Shift for reverse)',
  'ui.scrambleSteps': 'Scramble moves:',
  'ui.scramble': 'Scramble',
  'ui.solve': 'Solve',
  'ui.reset': 'Reset',
  'ui.movesLabel': 'Moves:',
  'ui.statusLabel': 'Status:',
  'ui.ready': 'Ready',
  'ui.animating': 'Animating…',
  'ui.solveDone': 'Solved · {n} moves',
  'ui.solveFail': 'Solve failed — restored from history',
  'ui.alreadySolved': 'Already solved',
  'ui.tutorialTitle': 'Layer-by-Layer',
  'ui.stageNav': 'Stage {id} {title}',
  'ui.stageNo': 'Stage {id}',
  'ui.sysline': 'SYS:READY // STAGE {id} // LESSON {lesson}',
  'ui.formulaSteps': 'Algorithm',
  'ui.focusStep': 'Focus step',
  'ui.showFull': 'Full color',
  'ui.freeGoalSteps': 'Build the white cross to pass',
  'ui.freeGoalHint': 'Turn any face to build the cross: white edges on top, white facing up, side colors matching the centers',
  'ui.tip': 'Re-grip: <b>x</b> / <b>y</b> / <b>z</b> rotate the whole cube (Shift for reverse)',
  'ui.win': 'Lesson complete!',
  'ui.retry': 'Practice again',
  'ui.next': 'Next lesson',
  'ui.demoStep': 'Show step',
  'ui.demoAll': 'Auto play',
  'ui.demoStop': 'Stop',
  'ui.undo': 'Undo',
  'ui.resetLesson': 'Restart',
  'face.R': 'Right face', 'face.L': 'Left face', 'face.U': 'Top face',
  'face.D': 'Bottom face', 'face.F': 'Front face', 'face.B': 'Back face',
  'hint.cw': '{face} clockwise 90° · press Shift+{F} / click {F}',
  'hint.ccw': '{face} counter-clockwise 90° · press {f} / click {F}\'',
  'hint.dbl': '{face} 180° · drag half a circle in one gesture (or two 90° drags: Shift+{F} / {f})',
  'msg.expect': 'Expected {want}, you did {got}',
  'msg.undo': 'Undone {mv}',
  'msg.needUndo': 'Undo the wrong move first (tap [Undo]), you did {mv}',
  'msg.half': 'Turn 90° more in the same direction to finish {tok}',
  'msg.halfCancel': '{tok} reset — start over',
  'msg.demoing': 'Playing… (tap [Auto play] again to stop)',
  'stage.1.title': 'White cross',
  'stage.1.goal': 'Flip the cube so white faces up, then bring the 4 white edges onto the top face: white sticker up, side colors matching the centers.',
  'lesson.1A.title': 'Basic cross',
  'lesson.1A.hint': 'The cube is already flipped white-side up. Turn the top face so each white edge\'s side color lines up with its center, then slot it onto the top. Any moves are allowed — build the white cross to pass.',
  'lesson.1B.title': 'Lift bottom white edges',
  'lesson.1B.hint': 'When a white edge lies in the bottom layer (white facing down), do F2 to flip it up to the top, then U to line it up with its slot.',
  'lesson.1C.title': 'Flip a twisted edge upright',
  'lesson.1C.hint': 'When a white edge is on top but its white sticker faces the side (twisted), do F R: push it into the middle layer, then bring it back up from the side — white ends up facing up.',
  'stage.2.title': 'White corners',
  'stage.2.goal': 'Place the 4 white corners to finish the whole white layer. Mantra: bring the target corner right below its slot, then repeat U R U\' R\' (up, hook, down, back).',
  'lesson.2A.title': 'White on the right (1×)',
  'lesson.2A.hint': 'When the white sticker faces right, do U R U\' R\' once right below the slot to insert it.',
  'lesson.2B.title': 'White on the bottom (3×)',
  'lesson.2B.hint': 'When the white sticker faces down (toward the yellow face), repeat the same move 3 times to twist it in.',
  'lesson.2C.title': 'White in front (5×)',
  'lesson.2C.hint': 'When the white sticker faces front, repeat the same move 5 times. Pro shortcut: R U R\' U\' once does it — solving it any way counts.',
  'stage.3.title': 'Middle layer',
  'stage.3.goal': 'Solve the 4 middle-layer edges. Recognition: take a top-layer edge without yellow, line it up with its side center into an upside-down T facing you (F face).',
  'lesson.3A.title': 'Insert right (UF → FR)',
  'lesson.3A.hint': 'When the target edge sits at UF and goes to the right slot (FR): U first to get out of the way, do R U R\' U\', then come back with F\' U F.',
  'lesson.3B.title': 'Insert left (UF → FL)',
  'lesson.3B.hint': 'When the target edge sits at UF and goes to the left slot (FL): mirror it — U\' L\' U L, then come back with F U\' F\'.',
  'stage.4.title': 'Yellow cross',
  'stage.4.goal': 'Build the yellow cross on top (corners don\'t matter yet). One algorithm: F R U R\' U\' F\'.',
  'lesson.4A.title': 'Straight bar (UL / UR)',
  'lesson.4A.hint': 'When the yellow edges form a straight bar (UL / UR), do F R U R\' U\' F\' once for the cross.',
  'lesson.4B.title': 'Nine o\'clock bend (UB / UL)',
  'lesson.4B.hint': 'When the pattern is the "bend" (nine o\'clock), run the same algorithm twice in a row — no need to turn the top in between.',
  'stage.5.title': 'Yellow face',
  'stage.5.goal': 'Twist the top corners until the whole top is yellow. Pick the algorithm by where the "fish head" points.',
  'lesson.5A.title': 'Righty fish (head at UFL)',
  'lesson.5A.hint': '"Righty fish": the fish head (the only yellow corner pointing forward) is at the front-left UFL slot — do R U R\' U R U2 R\'.',
  'lesson.5B.title': 'Lefty fish (head at UFR)',
  'lesson.5B.hint': '"Lefty fish": the fish head is at the front-right UFR slot — do L\' U\' L U\' L\' U2 L.',
  'stage.6.title': 'Corners',
  'stage.6.goal': 'Get all 4 top corners into their own spots (colors right, orientation may still be off). Use full color view.',
  'lesson.6A.title': 'Matching "eyes" to the back (B)',
  'lesson.6A.hint': 'Find a pair of side corners with the same color (the "eyes"), put them at the back (B), then run the algorithm.',
  'stage.7.title': 'Edges',
  'stage.7.goal': 'Finally permute the top edges to finish the cube. Keep the completed face at the back (B).',
  'lesson.7A.title': 'Counter-clockwise 3-edge cycle (solved face at B)',
  'lesson.7A.hint': 'Three top edges need a counter-clockwise swap: solved face to the back, then R U\' R U R U R U\' R\' U\' R2.',
  'lesson.7B.title': 'Clockwise 3-edge cycle (solved face at B)',
  'lesson.7B.hint': 'Three top edges need a clockwise swap: solved face to the back, then R2 U R U R\' U\' R\' U\' R\' U R\'.',
};

const DICTS = { 'zh-CN': ZH_CN, 'zh-TW': ZH_TW, en: EN };

/* ─── 课程文本：zh-CN 读 lessons.js，其余走译文（缺译回退） ─── */

const LC_LESSONS = {
  'zh-CN': {},
  'zh-TW': () => parseLessonsInline(ZH_TW),
  en:    () => parseLessonsInline(EN),
};

let _lessonCache = null;
function lessonDict(loc) {
  if (!_lessonCache) {
    _lessonCache = {
      'zh-CN': {},
      'zh-TW': LC_LESSONS['zh-TW'](),
      en: LC_LESSONS.en(),
    };
  }
  return _lessonCache[loc] ?? {};
}

/** 从字典里的 stage.x.* / lesson.x.* 条目还原成 { stage: {...}, lesson: {...} } */
function parseLessonsInline(dict) {
  const out = { stage: {}, lesson: {} };
  for (const [k, v] of Object.entries(dict)) {
    let m = /^stage\.([^.]+)\.(title|goal)$/.exec(k);
    if (m) { (out.stage[m[1]] ??= {})[m[2]] = v; continue; }
    m = /^lesson\.([^.]+)\.(title|hint)$/.exec(k);
    if (m) { (out.lesson[m[1]] ??= {})[m[2]] = v; }
  }
  return out;
}

function findStage(id) { return LESSONS.find(s => String(s.id) === String(id)); }
function findLesson(id) {
  for (const s of LESSONS) {
    const l = s.lessons.find(x => x.id === id);
    if (l) return l;
  }
  return null;
}

function courseText(kind, id, field) {
  const loc = current;
  const ov = lessonDict(loc)[kind]?.[id]?.[field];
  if (ov) return ov;
  const src = kind === 'stage' ? findStage(id) : findLesson(id);
  return src?.[field] ?? '';
}

/* ─── 语言状态 ─── */

let current = 'zh-CN';
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved && DICTS[saved]) current = saved;
} catch { /* 隐私模式忽略 */ }

const listeners = new Set();

export function getLocale() { return current; }

export function setLocale(loc) {
  if (!DICTS[loc] || loc === current) return;
  current = loc;
  try { localStorage.setItem(STORAGE_KEY, loc); } catch { /* ignore */ }
  document.documentElement.lang = loc;
  for (const fn of listeners) fn(loc);
}

export function onLocaleChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/* ─── 查词 ─── */

export function t(key, vars) {
  const m = /^(stage|lesson)\.([^.]+)\.(title|goal|hint)$/.exec(key);
  if (m) return courseText(m[1] === 'stage' ? 'stage' : 'lesson', m[2], m[3]);
  const raw = DICTS[current][key] ?? DICTS['zh-CN'][key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (_, k) => (vars && k in vars ? String(vars[k]) : ''));
}

/** 刷新静态节点：<xxx data-i18n="key">文字</xxx> / data-i18n-title */
export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-title]').forEach(el => {
    el.setAttribute('title', t(el.dataset.i18nTitle));
  });
  document.documentElement.lang = current;
}
