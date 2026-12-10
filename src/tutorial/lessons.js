/**
 * lessons.js — 三阶魔方入门层先法（LBL）七阶段课程配置
 *
 * 所有关卡使用教学配色（白底 D / 黄顶 U）。
 * 关卡初始局面 = 从复原态瞬间执行 setupMoves。
 * 引导关约定：guideMoves 为 setupMoves 的逆序逆向（执行后回到复原态）。
 */

/* ─── 遮罩谓词 ───
 * fn(initPos, stickerKey) → true 显示原色 / false 显示深灰。
 * initPos 为小方块初始位置；stickerKey ∈ right|left|up|down|front|back。
 * 教学配色：up=黄、down=白。
 */

const isCenter = (p) => Math.abs(p.x) + Math.abs(p.y) + Math.abs(p.z) === 1;
// 白棱块：初始位于底层（y=-1）的棱块（恰有一个水平坐标为 0）
const isWhiteEdge = (p) => p.y === -1 && ((p.x === 0) !== (p.z === 0));

export const MASKS = {
  /** 全彩 */
  full: () => true,
  /** 仅 6 个中心块 + 4 个白棱块 */
  cross: (p) => isCenter(p) || isWhiteEdge(p),
  /** 底层全部 + 6 个中心块 */
  firstLayer: (p) => isCenter(p) || p.y === -1,
  /** 前两层全部 + 顶面黄色中心块 */
  firstTwoLayers: (p) => p.y !== 1 || isCenter(p),
  /** 前两层全亮 + 顶层仅高亮黄色贴纸（up=黄） */
  topYellow: (p, key) => p.y !== 1 || key === 'up',
};

/* ─── 七阶段 · 十五子关 ─── */
export const LESSONS = [
  {
    id: '1',
    title: '顶层白色十字',
    flip: true,
    goal: '先把魔方翻成白面朝上，再把 4 条白色棱块摆到顶面：白色朝上、侧面颜色与中心块对齐。',
    lessons: [
      {
        id: '1A',
        title: '基础拼十字',
        mode: 'goal',
        mask: 'cross',
        setupMoves: "F2 U R2 U' L2",
        hint: '本关已自动把魔方翻成白面朝上。转动顶面让白棱的侧面颜色对准中心块，再把它转进顶面槽位。不限走法，拼出白色十字即过关。',
      },
      {
        id: '1B',
        title: '底层白棱送上顶面',
        mode: 'guided',
        mask: 'cross',
        setupMoves: "U' F2",
        guideMoves: "F2 U",
        hint: `白棱躺在底层（白色朝下）时，做 F2 把它整条翻上顶面，再 U 对准它的槽位。`,
      },
      {
        id: '1C',
        title: '顶面翻转白棱扶正',
        mode: 'guided',
        mask: 'cross',
        setupMoves: "R' F'",
        guideMoves: "F R",
        hint: '白棱已在顶面但白色朝侧面（翻转）时，做 F R：先把它推到中间层，再从侧面送回顶面，白色就朝上了。',
      },
    ],
  },
  {
    id: '2',
    title: '复原白色角块',
    flip: true,
    goal: `把 4 个白色角块归位，完成整个白色层。口诀：目标白角转到槽位正下方，反复做 U R U' R'（上勾下回）。`,
    lessons: [
      {
        id: '2A',
        title: '白色朝右（1 遍）',
        mode: 'guided',
        mask: 'firstLayer',
        setupMoves: "R U R' U'",
        guideMoves: "U R U' R'",
        hint: `白色贴纸朝右时，在槽位正下方做 1 遍 U R U' R' 即可入槽。`,
      },
      {
        id: '2B',
        title: '白色朝下（3 遍）',
        mode: 'guided',
        mask: 'firstLayer',
        setupMoves: "R U R' U' R U R' U' R U R' U'",
        guideMoves: "U R U' R' U R U' R' U R U' R'",
        hint: '白色贴纸朝下（朝着黄色面）时，同一手法连续做 3 遍即可转正入槽。',
      },
      {
        id: '2C',
        title: '白色朝前（5 遍）',
        mode: 'guided',
        mask: 'firstLayer',
        setupMoves: "R U R' U' R U R' U' R U R' U' R U R' U' R U R' U'",
        guideMoves: "U R U' R' U R U' R' U R U' R' U R U' R' U R U' R'",
        hint: `白色贴纸朝前时，同一手法连续做 5 遍。老手捷径：R U R' U' 一遍到位——用捷径把魔方拼回也算过关。`,
      },
    ],
  },
  {
    id: '3',
    title: '中层棱块',
    goal: '复原中间层 4 条棱块。识别要点：顶层不含黄色的棱块先与侧面中心块对齐成"倒 T 字"并面向自己（F 面）。',
    lessons: [
      {
        id: '3A',
        title: '向右入槽（UF → FR）',
        mode: 'guided',
        mask: 'firstTwoLayers',
        setupMoves: "F' U' F U R U R' U'",
        guideMoves: "U R U' R' U' F' U F",
        hint: '目标棱块在 UF 位、要去右槽（FR）时：先 U 转让开，做 R U R\' U\'，再回位补 F\' U F。',
      },
      {
        id: '3B',
        title: '向左入槽（UF → FL）',
        mode: 'guided',
        mask: 'firstTwoLayers',
        setupMoves: "F U F' U' L' U' L U",
        guideMoves: "U' L' U L U F U' F'",
        hint: '目标棱块在 UF 位、要去左槽（FL）时：镜像操作，U\' L\' U L 再回位补 F U\' F\'。',
      },
    ],
  },
  {
    id: '4',
    title: '顶面十字',
    goal: '在顶面拼出黄色十字（暂不管角块）。统一公式：F R U R\' U\' F\'。',
    lessons: [
      {
        id: '4A',
        title: '一字横放（UL / UR）',
        mode: 'guided',
        mask: 'topYellow',
        setupMoves: "F U R U' R' F'",
        guideMoves: "F R U R' U' F'",
        hint: '顶面黄色棱块呈"一"字（UL / UR）时，做 1 遍 F R U R\' U\' F\' 即成十字。',
      },
      {
        id: '4B',
        title: '九点钟小拐弯（UB / UL）',
        mode: 'guided',
        mask: 'topYellow',
        setupMoves: "F U R U' R' U R U' R' F'",
        guideMoves: "F R U R' U' F' F R U R' U' F'",
        hint: '顶面呈"拐弯"（九点钟方向）时，连续做两遍同一公式，中间无需转动顶层。',
      },
    ],
  },
  {
    id: '5',
    title: '复原顶面全黄',
    goal: '翻转顶面角块让顶面全黄。看"小鱼"鱼头朝向选公式。',
    lessons: [
      {
        id: '5A',
        title: '右小鱼（鱼头在左前 UFL）',
        mode: 'guided',
        mask: 'topYellow',
        setupMoves: "R U2 R' U' R U' R'",
        guideMoves: "R U R' U R U2 R'",
        hint: '"右小鱼"：鱼头（唯一朝前的黄色角）在左前 UFL 位，做 R U R\' U R U2 R\'。',
      },
      {
        id: '5B',
        title: '左小鱼（鱼头在右前 UFR）',
        mode: 'guided',
        mask: 'topYellow',
        setupMoves: "L' U2 L U L' U L",
        guideMoves: "L' U' L U' L' U2 L",
        hint: '"左小鱼"：鱼头在右前 UFR 位，做 L\' U\' L U\' L\' U2 L。',
      },
    ],
  },
  {
    id: '6',
    title: '顶角归位',
    goal: '让 4 个顶角各归其位（颜色到位，朝向可能不对）。全彩观察。',
    lessons: [
      {
        id: '6A',
        title: '同色"眼睛"放背面 B',
        mode: 'guided',
        mask: 'full',
        setupMoves: "R2 B2 R F R' B2 R F' R",
        guideMoves: "R' F R' B2 R F' R' B2 R2",
        hint: '找到一对同色的侧面角块（"眼睛"），把它放到背面 B，再做公式。',
      },
    ],
  },
  {
    id: '7',
    title: '顶棱归位',
    goal: '最后调整顶层棱块顺序，完成整个魔方。把已复原的完整面放背面 B。',
    lessons: [
      {
        id: '7A',
        title: '逆时针三棱换（完整面放背面 B）',
        mode: 'guided',
        mask: 'full',
        setupMoves: "R2 U R U R' U' R' U' R' U R'",
        guideMoves: "R U' R U R U R U' R' U' R2",
        hint: '顶层三条棱需逆时针换位：完整面朝后，做 R U\' R U R U R U\' R\' U\' R2。',
      },
      {
        id: '7B',
        title: '顺时针三棱换（完整面放背面 B）',
        mode: 'guided',
        mask: 'full',
        setupMoves: "R U' R U R U R U' R' U' R2",
        guideMoves: "R2 U R U R' U' R' U' R' U R'",
        hint: '顶层三条棱需顺时针换位：完整面朝后，做 R2 U R U R\' U\' R\' U\' R\' U R\'。',
      },
    ],
  },
];

/** 展平为 15 个子关的一维列表（便于导航与自检） */
export const FLAT_LESSONS = LESSONS.flatMap(stage =>
  stage.lessons.map(lesson => ({ ...lesson, stageId: stage.id, stageTitle: stage.title, flip: !!stage.flip })),
);
