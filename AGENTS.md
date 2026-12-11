# AGENTS.md — MagicCube 项目开发指南

## 项目概述

MagicCube 是一个基于 Three.js 的 3D 魔方模拟器，纯前端运行。支持鼠标拖拽旋转视角、手动逐面旋转、自动打乱、自动还原。

## 技术栈

- **Three.js** (r170) — 3D 渲染引擎
- **OrbitControls** — 视角控制（鼠标拖拽、缩放）
- **ES Modules** — 模块化组织代码
- 无构建工具，通过 `importmap` 加载 CDN

## 目录结构

```
magiccube/
├── index.html          # 入口页面（模式切换栏 + 教学侧栏容器）
├── style.css           # 样式
├── AGENTS.md           # AI agent 项目开发指南（本文件）
├── README.md           # 用户文档
└── src/
    ├── cube.js          # 魔方核心模型（队列 / 配色方案 / 遮罩 / 建题 / 整体翻转）
    ├── main.js          # 应用入口 / 场景 / 模式切换 / UI 绑定
    ├── i18n.js          # 三语字典（简体 / 繁體 / English）、t() 查词、语言切换
    ├── solver/
    │   ├── lbl.js       # 纯逻辑层先法求解器（不依赖 Three.js，可 Node 测试）
    │   └── selftest.js  # 求解器自检（控制台）
    └── tutorial/
        ├── lessons.js   # 七阶段 15 关课程与公式配置
        ├── engine.js    # 教学状态机（步进校验 / 撤销 / 演示）
        ├── ui.js        # 教学侧栏 UI
        └── verify.js    # 公式自检脚本
└── tools/
    └── make_lesson_video.py  # 教学视频流水线（TTS 配音 + Playwright 录屏 + ffmpeg 合成）
```

## 教学视频流水线（tools/make_lesson_video.py）

端到端产出「录屏 + AI 配音 + 字幕」成片：

```bash
python tools/make_lesson_video.py 1B        # 中文（输出 out/video/1B_*.mp4）
python tools/make_lesson_video.py 1B en     # 英文
```

- **配音后端优先级**：`MIMO_API_KEY`（小米 MiMo，读项目根 `.env`，中文音色「冰糖」/ 英文「Mia」）
  > `AZURE_SPEECH_KEY`（Azure S0） > edge-tts（仅测试）。MiMo 无逐词时间戳，用
  > 「标点切句 + 字数比例 + silencedetect 停顿吸附」估算词级时刻。
- **动作同步**：脚本每段带 `events`（cue 词 + act step/view），动作压在解说词发音时刻；
  `view: peek/home` 驱动 `cube.rotateView` 换手式转视角（如「看白棱」翻到底层）。
- **录制**：Playwright 连续录像，`window.__magiccube` 钩子（main.js）驱动
  `setMode/setLesson/demoStep/rotateView`；CDN 的 three.js 拦截为本地 node_modules。
- **合成**：按配音时长切段拼接，字幕烧录（libass 384×288 脚本坐标系：字号 13/12、
  MarginV=60、MarginR=170，勿直接套 720p 像素值）。
- **运行前提**：本地 `python -m http.server 8123`、`playwright install chromium`、ffmpeg。
  产出物在 `out/video/`（已 gitignore）。

## 核心架构

### `src/cube.js` — 魔方模型

`RubiksCube` 类：

| 方法 | 功能 |
|---|---|
| `constructor(scene, opts)` | 构建 27 个小方块（3×3×3）；`opts.colorScheme` 初始配色 |
| `doMove(face, dir, opts)` | 排队旋转 + 记录历史；`opts`: `{ source, record, duration }` |
| `scramble(moves)` | 随机打乱 N 步（快速动画） |
| `solve()` | 逆序还原 |
| `skip()` | 跳过剩余动画，瞬时完成 |
| `reset(opts)` | **async**。重置到初始状态（动画中也可调用，先收尾再重建）；`opts.colorScheme` 切换配色 |
| `root` | 承载全部小方块的 `THREE.Group`；整体翻转只转它，块自身坐标不变 |
| `rotateView(axis, dir, dur)` | 像换手一样整体翻转 90°（`x`/`y`/`z`），连按排队、不丢 |
| `resetOrientation(dur)` | 转到标准观察角度 |
| `setViewFlip(on, dur)` | **绝对**设成「白面朝上」或标准朝向（不做叠加，连续进关不累积） |
| `exportState()` | 导出 20 个可动块的位置与朝向，喂给求解器 |
| `whenIdle()` | 等动作队列跑完（求解前先让打乱动画落地） |
| `setColorScheme(name)` | 切换配色 `free`（白顶）/ `tutorial`（白底黄顶），保留当前状态 |
| `setStickerMask(fn\|null)` | 贴纸聚焦遮罩：`fn(initPos, stickerKey)` 返回 false 的贴纸置深灰 |
| `applyMovesInstant(moves)` | 瞬时建题：安全清队列 → 重建 → 瞬间执行（不记历史） |
| `setInteractionLocked(locked)` | 锁定用户输入（拖拽/按钮/键盘）；`source:'system'` 不受影响 |
| `onMoveComplete(face, dir, source)` | 旋转完成回调（`source`: `'user'`/`'system'`，含拖拽） |
| `startDrag / updateDrag / endDrag` | 鼠标拖拽转面 API |

**面命名约定：** R / L / U / D / F / B（标准魔方记法）

**旋向：** `dir = 1` 顺时针，`dir = -1` 逆时针。顺时针定义：从该面外侧向中心看（标准魔方记法）。键盘大写键 = 顺时针（与同名按钮一致），小写键 = 逆时针。

**坐标系统：**
- Y 轴朝上，白色面朝上 (U)
- X 轴朝右，红色面朝右 (R)
- Z 轴朝前，绿色面朝前 (F)

**动画机制：** 所有旋转动作经内部队列串行执行（输入不丢失、历史与实际执行一一对应）。每步创建临时 Object3D 作为 pivot，将目标层小方块 attach 到 pivot，`requestAnimationFrame` 缓动旋转，完成后 `scene.attach()` 拆回场景并取整坐标。

### `src/main.js` — 应用入口

职责：
1. 初始化 Three.js 场景 / 相机 / 渲染器
2. 初始化 OrbitControls（阻尼、距离限制）
3. 配置灯光（环境光 + 方向光 + 补光）
4. 创建 `RubiksCube` 实例
5. 绑定 UI 按钮事件和键盘快捷键
6. 主渲染循环
7. 模式切换（自由 / 层先法教学）与回正视角
8. **自动取景**：可用区域 = 顶部模式栏以下、底部控制面板以上；用 `setViewOffset` 把视觉中心移过去，
   再按 8 个角点的真实投影迭代出相机距离（目标 = min(窗口高 54%, 可用区 94%)）。
   改面板高度、加按钮、换配色都不用再手调相机；用户手动缩放过后 `viewAdjusted` 会阻止自动改距离
8. **自动取景**：可用区域 = 顶部模式栏以下、底部控制面板以上；用 `setViewOffset` 把视觉中心移过去，
   再按 8 个角点的真实投影迭代出相机距离（目标 = min(窗口高 54%, 可用区 94%)）。
   改面板高度、加按钮、换配色都不用再手调相机；用户手动缩放过后 `viewAdjusted` 会阻止自动改距离

**灯光布局：**
- 环境光 `0xffffff` 强度 2.4（打底，补偿 three.js 物理光照 1/π 衰减，保证贴面色接近标准色值）
- 主方向光 (5, 8, 6) 强度 1.7
- 补光 (-4, 1, -3) 强度 1.2
- 底光 (0, -5, 0) 强度 1.0（照亮黄面 D）

### `src/i18n.js` — 三语字典（简体 / 繁體 / English）

- `t(key, vars)` 查词（`{var}` 插值）；`setLocale` / `applyI18n` 切换与静态刷新；localStorage `magiccube.locale` 持久化。
- 界面静态文案：HTML/模板里挂 `data-i18n="key"`（另有 `data-i18n-title`）。
- 课程文本键：`stage.{id}.title/.goal`、`lesson.{id}.title/.hint` —— **zh-CN 直接读 lessons.js（单一事实源）**，
  zh-TW / en 在 i18n.js 里给译文，缺译回退 zh-CN。改课程文案改 lessons.js，加翻译加 i18n.js。
- 引擎消息统一 `{type, key, vars}`（不存 text），ui.js 渲染时查词 —— 切语言立即生效。
- 语言下拉 `#lang-select` 在模式栏里，HUD 风格与教学侧栏一致。

### `src/tutorial/` — 层先法教学模式

解耦的教学模块，只依赖 `RubiksCube` 公开接口：

- **`lessons.js`** — 纯数据：7 阶段 15 关的 `setupMoves`/`guideMoves`（Singmaster 字符串）、口诀、遮罩谓词（`MASKS`：cross / firstLayer / firstTwoLayers / topYellow / full）。约定：引导关 `guideMoves` 为 `setupMoves` 的逆序逆向（setup+guide = 恒等，改公式后必须跑 verify，并跑 `node src/tutorial/test.engine.mjs` 与 `test.drag.mjs`）。
  **阶段 1-2（`flip: true`）按"白面朝上"教法**：公式写在顶面视角（U = 屏幕顶面），进关时 `cube.setViewFlip(true)` 整体翻面，
  做完白色层再翻回去就是底层；公式/建题经 `_map`（视角面名 -> 模型面名）换算，用户手动翻面只改显示与按键、不改公式含义。
- **`engine.js`** — `TutorialEngine` 状态机：公式解析（`R2` 单胶囊 `turns:2`）、步进校验（180° 半完成态：任意向起手 / 同向完成 / 反向退回）、走错红字 + 撤销（快照回滚）、`isSolved` 兜底通关、goal 关判定（`isWhiteCrossSolved`）、单步/自动演示（450ms，`source:'system'`）、localStorage 进度（`magiccube.lbl.progress`）。
- **`ui.js`** — 右侧栏渲染与事件桥接（阶段/子关导航、遮罩开关、公式胶囊、键位提示、工具栏、通关条）。
- **`verify.js`** — 公式自检：控制台 `import('./src/tutorial/verify.js').then(m => m.run())`，逐关验证 setup+guide 位姿恒等（误差 < 1e-4）。

关键机制：`onMoveComplete` 双路捕获用户输入（队列完成点 + `endDrag`），教学引擎只对 `source==='user'` 校验；建题走 `applyMovesInstant`（安全清队列），演示/撤销走 `source:'system'` 并在关键期 `setInteractionLocked(true)`。

### `src/solver/lbl.js` — 纯逻辑求解器

与 Three.js 完全解耦：20 个可动块（8 角 + 12 棱）各记 `home/pos` 与三根基向量
`bx/by/bz`，「归位」= 位置回家且每根贴纸法向回正（自动兼容棱块自对称）。

阶段：小花十字 → 底角 → 中层棱 → 顶面十字 → 顶面全黄 → 顶角归位 → 顶棱归位。
思路是「标准公式 + 试算校验」：每个候选公式先在克隆状态上跑一遍，确认目标块到位
且不破坏已完成部分才提交，因此不依赖对每种 case 的穷举分类。
末层用宏走法 BFS（OLL/PLL 公式 + 4 个 U 对齐）。

**改动这里必须跑回归**：

```bash
node src/solver/test.node.mjs 300     # 纯模型随机打乱回归（必须 0 失败）
npm i three --no-save                # 教学回归依赖 three（首次）
node src/tutorial/test.engine.mjs    # 15 关端到端：建题→按键走公式→必须通关
node src/tutorial/test.drag.mjs      # 15 关模拟鼠标拖拽（含一次拖 180°）
```

浏览器里还有 `import('./src/solver/selftest.js').then(m => m.run())`，
会额外跑一次「当前魔方真实状态 → 求解 → 应用 → 是否复原」的闭环。

求解器导出 `exportState()` / `solve()` 的约定：块结构 `{kind, home, pos, bx, by, bz}`，
`bx/by/bz` 是块局部 x/y/z 轴在当前坐标系中的像；`dir=1` 一律是从该面外侧看顺时针。

### 教学模式操作约定

- 大写键 = 顺时针（同名按钮），小写键 = 逆时针；180° 步（如 `R2`）接受任意方向起手，同向第二下完成
- `s`/`Enter` 仅自由模式；`Esc` 两种模式都可跳过剩余动画
- `x`/`y`/`z` 整体翻转两种模式都能用（只换观察角度，不影响教学判定）
- 教学模式隐藏打乱/还原/重置按钮；【回正视角】悬浮在魔方区右下角（`#btn-reset-view`，快捷键 `0`），平滑回到本关标准朝向并重新取景

### `index.html` — UI 布局

顶部模式栏包含：
- 自由模式 / 层先法教学 切换按钮
- 语言下拉 `#lang-select`（简体中文 / 繁體中文 / English，`data-i18n` 钩子配合 `applyI18n()` 刷新）

控制面板（固定底部）包含：
- 面操作按钮（12 个：6 个面 × 顺时针/逆时针）
- 回正视角悬浮按钮（`#btn-reset-view`，在 canvas 容器右下角、躲开底部面板）
- 整体翻转按钮（6 个：x/y/z × 正反，只转 `root` 不动状态）
- 打乱步数输入框
- 打乱 / 还原 / 重置按钮
- 步数 / 状态信息

## 键盘快捷键

| 按键 | 操作 |
|---|---|
| `R` / `r` | 右面 顺时针/逆时针 |
| `L` / `l` | 左面 顺时针/逆时针 |
| `U` / `u` | 上面 顺时针/逆时针 |
| `D` / `d` | 下面 顺时针/逆时针 |
| `F` / `f` | 前面 顺时针/逆时针 |
| `B` / `b` | 后面 顺时针/逆时针 |
| `s` | 打乱（仅自由模式） |
| `x` / `X` | 整体绕 x 轴翻转（同 R / R'），`y`、`z` 同理 |
| `Enter` | 还原（仅自由模式） |
| `0` | 回正视角（恢复本关标准朝向 + 自动取景） |

## 运行方式

由于使用了 ES Module 和 importmap，需要从 HTTP 服务器运行：

```bash
# 使用 Python
python -m http.server 8000
# 打开 http://localhost:8000

# 或使用 Node.js
npx serve .

# 直接双击 index.html 会在某些浏览器因 CORS 无法加载 module
```

## 常见修改需求指南

### 修改颜色

编辑 `cube.js` 中的 `FACE_COLORS` 对象：

```js
const FACE_COLORS = {
  right: 0xc41e3a,   // 红
  left:  0xff5800,   // 橙
  up:    0xffffff,   // 白
  down:  0xffd500,   // 黄
  front: 0x009e60,   // 绿
  back:  0x0051ba,   // 蓝
  inner: 0x1a1a1a,   // 内部黑色（缝隙）
};
```

### 修改动画速度

在 `main.js` 中创建魔方时传入 `animSpeedMs`：

```js
const cube = new RubiksCube(scene, { animSpeedMs: 80 });
```

### 调整视角

修改相机位置和 OrbitControls 的 min/maxDistance：

```js
camera.position.set(6.0, 4.3, 6.9);
controls.minDistance = 3.5;
controls.maxDistance = 12;
```

## 已知限制

- 还原默认走 `src/solver/lbl.js` 的层先法求解器，**任意合法局面都能解**，但不是最优解（约 190 步）；`cube.solve()` 的"反转历史"仍在，仅作求解失败时的兜底
- 不支持中间层旋转（M/E/S）—— 始终单层操作
- 单次拖拽手势吸附到最近的 90° 倍数（最多 180°，一次拖半圈即 F2/U2/R2）；不足 30° 回弹。180° 手势按两个 90° 原子上报（`onMoveComplete` 触发两次），与拖两次完全等价
- 不支持触摸拖动旋转面（仅 OrbitControls 操控视角）

## 开发原则

1. **无状态文件** — 所有状态在运行时构建，页面刷新即重置
2. **异步动画** — 面旋转返回 Promise，外部可 await
3. **动作队列** — 所有旋转经队列串行执行，输入不丢、历史与执行一一对应
4. **坐标取整** — 每次旋转后对 position 四舍五入，防止浮点漂移
