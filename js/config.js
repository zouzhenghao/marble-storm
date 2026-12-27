/**
 * config.js — 全局配置、调参、数据表（打砖块 / Breakout + 裂隙远征 Rogue）
 * 所有数值集中在此，便于手感/平衡调校与后续扩展。
 */

export const VIEW = { W: 480, H: 800 };

export const PHYSICS = {
  BALL_RADIUS: 8,
  BALL_SPEED: 430,        // 恒定速率（打砖块无重力）
  SPEED_PER_LEVEL: 18,
  SPEED_MAX: 680,
  PADDLE_W: 92,
  PADDLE_H: 14,
  PADDLE_Y: 748,
  BOUNCE_ANGLE: 1.05,     // 挡板边缘最大反弹角（弧度）
  WALL_LEFT: 8,
  WALL_RIGHT: 472,
  WALL_TOP: 26,
  FLOOR: 800,
  LOSE_Y: 806,
  SUBSTEP: 1 / 240,
  BRICK_W: 52,
  BRICK_H: 26,
  BRICK_GAP: 5,
  BRICK_TOP: 96,
  LASER_SPEED: 780,
  LASER_COOLDOWN: 0.2,
  STALL_TIME: 9,          // 单次飞行超过该秒数未回到挡板：触发引导气流，防止近水平弹道无限循环
  STALL_PUSH: 420,        // 引导气流的向下加速度（px/s^2）
};

// 手感调校参数（game feel）
export const FEEL = {
  HITSTOP_MS: 28,
  SHAKE_BRICK: 3.0,
  SHAKE_STEEL: 1.5,
  SHAKE_LOSE: 7,
  SHAKE_EXPLODE: 11,
  SLOWMO_SCALE: 0.55,
  PADDLE_HIT_BOOST: 16,   // 挡板接球加速
};

export const BALL_TYPES = {
  normal:  { name: '普通弹', color: '#7fd3ff', glow: '#38a8ff', desc: '标准弹珠，稳定反弹' },
  fire:    { name: '烈焰弹', color: '#ffb347', glow: '#ff5e1f', desc: '击碎砖块且不改变方向' },
  bomb:    { name: '爆裂弹', color: '#ff6b8b', glow: '#ff1744', desc: '首次撞击引爆范围伤害' },
  pierce:  { name: '贯穿弹', color: '#c9a3ff', glow: '#7b2fff', desc: '直线贯穿多层砖块' },
};

export const BRICK_TYPES = {
  normal: { hp: 1, color: '#5ec8ff', glow: '#2a9fe0', score: 100, label: '' },
  tough:  { hp: 2, color: '#ffb15e', glow: '#e07a1f', score: 180, label: '2' },
  hard:   { hp: 3, color: '#ff6f9c', glow: '#d62e6c', score: 260, label: '3' },
  steel:  { hp: Infinity, color: '#7a8797', glow: '#465361', score: 0, label: '▩' },
  power:  { hp: 1, color: '#7dffcf', glow: '#22c98d', score: 140, label: '★' },
  bomb:   { hp: 1, color: '#ff7a45', glow: '#b3261e', score: 160, label: '✸' },
  gold:   { hp: 1, color: '#ffd166', glow: '#c98a1a', score: 420, label: '✦', gold: 120 },
  boss:   { hp: 1, color: '#ff5e8b', glow: '#b3123f', score: 0, label: '' },
};

/** 道具（打砖块）：从 power 砖掉落，挡板接取 */
export const POWERUPS = {
  expand:    { name: '加宽挡板', icon: '↔', color: '#7fd3ff', desc: '挡板加宽 18 秒' },
  laser:     { name: '激光炮', icon: '⚡', color: '#ff6b8b', desc: '可发射激光 16 秒' },
  multi:     { name: '多重弹', icon: '●●●', color: '#c9a3ff', desc: '分裂为 3 颗弹珠' },
  slow:      { name: '慢动作', icon: '◷', color: '#ffd166', desc: '球速降低 8 秒' },
  extraLife: { name: '额外生命', icon: '♥', color: '#7dffcf', desc: '+1 生命' },
  double:    { name: '双倍积分', icon: '×2', color: '#ffa8d4', desc: '12 秒双倍得分' },
  fire:      { name: '烈焰弹', icon: '★', color: '#ff9f43', desc: '下一颗烈焰弹' },
  brake:     { name: '缓降力场', icon: '⏬', color: '#9ad9ff', desc: '砖块下压速度减半 8 秒（陨落防线专属）' },
};

export const UPGRADES = {
  paddle:  { name: '宽屏挡板', icon: '↔', desc: '挡板宽度 +8%/级', max: 5, cost: l => 3 + l * 2 },
  control: { name: '精准操控', icon: '◎', desc: '反弹角度控制 +10%/级', max: 4, cost: l => 4 + l * 3 },
  life:    { name: '生命储备', icon: '♥', desc: '每关起始生命 +1', max: 4, cost: l => 6 + l * 4 },
  combo:   { name: '连击大师', icon: '⚡', desc: '连击加成 +25%/级', max: 5, cost: l => 4 + l * 3 },
  reward:  { name: '星辉加持', icon: '★', desc: '星级得分 +10%/级', max: 5, cost: l => 5 + l * 3 },
};

export const ACHIEVEMENTS = [
  { id: 'first_break', name: '第一块砖', desc: '击碎第一块砖块', icon: '🧱' },
  { id: 'combo5',      name: '渐入佳境', desc: '单次飞行达成 5 连击', icon: '⚡' },
  { id: 'combo10',     name: '连锁风暴', desc: '单次飞行达成 10 连击', icon: '🔥' },
  { id: 'clear1',      name: '旗开得胜', desc: '通过第 1 关', icon: '🏅' },
  { id: 'clear5',      name: '过关斩将', desc: '通过第 5 关', icon: '🏆' },
  { id: 'clearAll',    name: '打砖大师', desc: '通关全部关卡', icon: '👑' },
  { id: 'perfect',     name: '完美主义', desc: '不损失生命通关一关', icon: '💎' },
  { id: 'collector',   name: '收藏家', desc: '累计拾取 10 个道具', icon: '🎁' },
  { id: 'bombKill',    name: '一网打尽', desc: '一次爆炸摧毁 8 块砖', icon: '💥' },
  { id: 'rich',        name: '星光富翁', desc: '累计获得 60 颗星', icon: '🌟' },
  { id: 'rogueStart',  name: '初入裂隙', desc: '开启一次裂隙远征', icon: '🌀' },
  { id: 'rogueBoss',   name: '弑核者', desc: '击败一名裂隙首领', icon: '👑' },
  { id: 'rogueFloor10', name: '裂隙行者', desc: '在远征中抵达第 10 层', icon: '🌌' },
  { id: 'rogueWin',    name: '星渊征服者', desc: '通关裂隙远征', icon: '🏆' },
  { id: 'combo15',     name: '弹幕风暴', desc: '单次飞行达成 15 连击', icon: '🌪' },
  { id: 'clear8',      name: '星渊前夜', desc: '通过第 8 关', icon: '🌠' },
  { id: 'endless10',   name: '无尽行者', desc: '在无尽挑战中抵达第 10 波', icon: '♾' },
  { id: 'endless20',   name: '永动核心', desc: '在无尽挑战中抵达第 20 波', icon: '🌀' },
  { id: 'fallClear',   name: '守住底线', desc: '通过陨落防线的第 1 波', icon: '🛡' },
  { id: 'fall10',      name: '钢铁防线', desc: '在陨落防线中抵达第 10 波', icon: '☄' },
  { id: 'fallSweep',   name: '清行大师', desc: '陨落防线单局整行清除 3 次', icon: '🧹' },
  { id: 'spiral',      name: '螺旋破局', desc: '通过经典第 11 关「双螺旋」', icon: '🌀' },
  { id: 'frenzy10',    name: '狂潮之子', desc: '在弹幕狂潮中抵达第 10 波', icon: '🔥' },
  { id: 'fever',       name: '狂热时刻', desc: '在弹幕狂潮中触发一次狂热时刻', icon: '🌪' },
  { id: 'frenzyFull',  name: '满弹天幕', desc: '在弹幕狂潮中让场上同时达到 15 颗弹珠', icon: '🌠' },
  { id: 'trialPass',   name: '奇点突破', desc: '由战术核心通过奇点试炼全部 5 波', icon: '🤖' },
  { id: 'trialAce',    name: '零误差推演', desc: '不掉一命通过奇点试炼', icon: '🧠' },
  { id: 'timeFold',    name: '时间褶皱', desc: '奇点试炼单局触发 3 次「奇点慢放」救场', icon: '⏱' },
  { id: 'deepPass',    name: '极限深算', desc: '由战术核心通过极限深算全部 3 波', icon: '🧮' },
  { id: 'deepIter',    name: '千锤百炼', desc: '极限深算单局累计推演超过 2000 次', icon: '🔬' },
];

/**
 * 经典关卡定义。每关通过 `build` 函数生成砖块阵列。
 * lives = 起始生命；speedAdd = 球速增量；tip = 引导提示。
 */
export const LEVELS = [
  {
    name: '初识砖墙', lives: 3, speedAdd: 0,
    tip: '移动鼠标或手指控制底部挡板，点击/松手发射弹珠。',
    build(b) { b.rect(6, 3, 'normal', 130); }
  },
  {
    name: '加固防线', lives: 3, speedAdd: 12,
    tip: '橙色砖块需要撞击 2 次才会碎裂。',
    build(b) {
      b.rect(7, 2, 'normal', 110);
      b.rect(7, 1, 'tough', 172);
    }
  },
  {
    name: '金字塔', lives: 3, speedAdd: 24,
    tip: '从边缘接球可打出更大的反弹角度，掌控方向。',
    build(b) { b.pyramid(7, ['hard', 'tough', 'normal', 'normal'], 100); }
  },
  {
    name: '钢铁屏障', lives: 4, speedAdd: 36,
    tip: '灰色钢块无法击碎，只能绕过它击破其他砖块。',
    build(b) {
      b.rect(7, 2, 'normal', 100);
      b.row(5, 'steel', 162);
      b.rect(6, 2, 'tough', 206);
    }
  },
  {
    name: '宝藏砖阵', lives: 4, speedAdd: 48,
    tip: '绿色星星砖会掉落道具，橙色炸弹砖被击碎时会引爆周围！',
    build(b) {
      b.rect(7, 2, 'normal', 100);
      b.row(7, 'power', 162, 1);
      b.rect(7, 2, 'tough', 214);
      b.pattern(['..G..G..', '...B....'], 276);
    }
  },
  {
    name: '交错迷宫', lives: 4, speedAdd: 60,
    tip: '砖块交错排布，寻找缝隙让弹珠深入。',
    build(b) {
      b.stagger(7, 4, 100);
      b.row(5, 'steel', 224, 1);
      b.pattern(['...B....'], 262);
    }
  },
  {
    name: '堡垒核心', lives: 4, speedAdd: 72,
    tip: '坚硬砖块包围核心，用道具和连击突破。',
    build(b) {
      b.border(8, 5, 'hard', 96);
      b.rect(4, 2, 'normal', 252);
      b.row(3, 'power', 314);
      b.pattern(['...G....'], 352);
    }
  },
  {
    name: '终极砖潮', lives: 5, speedAdd: 84,
    tip: '所有砖块类型齐聚，用连击打出高分；撑过去还有两道终局试炼。',
    build(b) {
      b.rect(8, 2, 'hard', 92);
      b.row(6, 'steel', 154);
      b.rect(7, 2, 'tough', 185);
      b.row(6, 'power', 247);
      b.pattern(['..G..G..', '...B....'], 278);
    }
  },
  {
    name: '熔火回廊', lives: 5, speedAdd: 96,
    tip: '炸弹砖夹在回廊两侧，一次引爆就能清掉半条走廊。',
    build(b) {
      b.pattern([
        'H..TT..H',
        'H.NNNN.H',
        'T.P..P.T',
        '..BTTB..',
        '.N....N.',
      ], 96);
      b.row(3, 'steel', 278);
    }
  },
  {
    name: '星渊终局', lives: 5, speedAdd: 108,
    tip: '最终试炼：硬砖穹顶、炸弹走廊与黄金核心，全部一次清算。',
    build(b) {
      b.pattern([
        'HHHHHHHH',
        'T..NN..T',
        'B.P..P.B',
        '.TTTTTT.',
        '..G..G..',
      ], 96);
      b.row(3, 'steel', 270);
    }
  },
  {
    name: '双螺旋', lives: 5, speedAdd: 118,
    tip: '新试炼：钢骨螺旋包裹炸弹核心，顺着缝隙让弹珠盘旋而入。',
    build(b) {
      b.pattern([
        'S.TTNNTT.S',
        '.S.NNPPNN.S',
        'N.S.TTTT.S.N',
        '.N.S.BB.S.N.',
        '..N.S..S.N..',
        '...N.GG.N...',
      ], 92);
    }
  },
  {
    name: '星渊之心', lives: 6, speedAdd: 128,
    tip: '终焉试炼：坚硬穹顶层叠，黄金之心深藏，引爆炸弹连锁撕开防线。',
    build(b) {
      b.pattern([
        '.HHHHHHHH.',
        'H.TTTTTT.H',
        '.T.BBBB.T.',
        'T.B.GG.B.T',
        '.T.BBBB.T.',
        'H.TTTTTT.H',
        '..PP..PP..',
      ], 88);
      b.row(2, 'steel', 300, 1);
    }
  },
];

export const SCORE = {
  COMBO_PER: 3,
  COMBO_STEP: 0.5,
  COMBO_MAX: 5,
  LIFE_BONUS: 400,      // 每剩余生命
};

/* =========================================================================
 * 无尽挑战（Endless）数据表：波次无限递进，每 10 波一场首领战
 * ========================================================================= */
export const ENDLESS = {
  START_LIVES: 4,        // 起始生命（另加「生命储备」升级）
  MAX_LIVES: 9,
  HEAL_EVERY: 5,         // 每通过 5 波回复 1 点生命
  SPEED_STEP: 7,         // 每波球速增量（渐进，不制造断崖）
  BOSS_EVERY: 10,        // 每 10 波首领
  BOSS_HP_STEP: 0.12,    // 首领血量随波次增长比例
  WAVE_BONUS: w => 350 + w * 110,
  LIFE_BONUS: 90,
  STAR_EVERY: 5,         // 每 5 波额外星星（可用于技能升级）
  // 8 列字符画：N 普通 / T 加固 / H 坚硬 / S 钢 / P 星星 / B 炸弹 / G 黄金 / . 空
  PATTERNS: [
    { minWave: 1,  rows: ['NNNNNNNN', 'NNNNNNNN', '..P..P..'] },
    { minWave: 2,  rows: ['TNNNNNNT', '.NNNNNN.', '..P..P..', '...BB...'] },
    { minWave: 3,  rows: ['HTTTTTTH', '.NNNNNN.', '..P.P.P..', '.S....S.'] },
    { minWave: 5,  rows: ['TTTTTTTT', '.HHHHHH.', 'NP.NN.PN', '..B..B..'] },
    { minWave: 7,  rows: ['HT.T.T.H', '.NNNNNN.', 'P.S..S.P', '..TTTT..', '...GG...'] },
    { minWave: 10, rows: ['HHHHHHHH', 'T.TTTT.T', '.N.PP.N.', 'B.S..S.B', '..TTTT..', '...GG...'] },
  ],
};

/* =========================================================================
 * 陨落防线（Falling 模式）数据表：砖块持续下压 + 定时随机生成新行
 * ========================================================================= */
export const FALL = {
  START_LIVES: 3,
  MAX_LIVES: 9,
  LIMIT_Y: 662,          // 砖块底边触及此线即失败（挡板在 748，留约 86px 反应区）
  WARN_Y: 330,           // 战术核心的威胁加速线（进入后权重二次放大）
  TOP_Y: 96,             // 砖阵顶部参考线：AI 威胁深度归一化起点（越靠下越优先清）
  SPEED_BASE: 9,         // 第一波下压速度 px/s（前几波留出清场时间）
  SPEED_STEP: 0.8,
  SPEED_MAX: 18,
  SPAWN_BASE: 9.0,       // 新行生成间隔（秒）
  SPAWN_STEP: 0.25,
  SPAWN_MIN: 6.5,
  ROWS_BASE: 3,          // 每波生成的行数（随波次 +1）
  START_ROWS: 2,
  WAVE_BONUS: w => 300 + w * 100,
  STAR_EVERY: 3,
  ROW_TEMPLATES: [
    { minWave: 1, rows: ['NNNNNNNN', '.NNNNNN.', 'N.NN.NN.'] },
    { minWave: 2, rows: ['TTNNNNTT', '.PNNNNP.', 'NNTTNN..'] },
    { minWave: 4, rows: ['HNNTTNNH', '..P..P..', 'NNB..BNN'] },
    { minWave: 6, rows: ['HHTTTTHH', '.NNPPNN.', 'BNN..NNB', '..G..G..'] },
    { minWave: 9, rows: ['HHHTTTHH', 'NNNPPNNN', 'B.S..S.B', 'NNTTTTNN'] },
  ],
};

/* =========================================================================
 * 弹幕狂潮（Frenzy 模式）：下坠 + 无尽 + 多球主打，难度随时间缓慢爬升且有上限
 * ========================================================================= */
export const FRENZY = {
  START_LIVES: 5,
  MAX_LIVES: 12,
  LIMIT_Y: 662,          // 与防线共用失败线
  WARN_Y: 330,
  TOP_Y: 96,
  // 下压速度随时间线性累加：每 15 秒 +1 px/s，起步 7，上限 26（很慢，够爽不劝退）
  SPEED_BASE: 7,
  SPEED_PER_SEC: 1 / 15,
  SPEED_MAX: 26,
  SPAWN_BASE: 6.5,       // 新行间隔，随时间缓慢缩短
  SPAWN_PER_SEC: 0.02,
  SPAWN_MIN: 2.6,
  START_ROWS: 3,
  MAX_ROWS_ON_FIELD: 7,  // 场上最多行数：防止堆到失控（难度上限的一部分）
  // 阵型/砖块难度：随时间推进“档位”，每档解锁更硬砖阵，最高档封顶
  TIER_SECONDS: 24,      // 每 24 秒提升一个难度档
  TIER_MAX: 5,           // 最高档（0..5），到顶后阵型难度不再增加
  BALL_SPEED_BASE: 400,
  BALL_SPEED_PER_SEC: 0.35,
  BALL_SPEED_MAX: 560,
  // 多球主打：定时自动分裂 + 道具高概率
  SPLIT_INTERVAL: 11,    // 每 11 秒自动分裂一次（球数 < 上限）
  SPLIT_MAX_BALLS: 15,   // 单局球数上限（防止性能失控）；满球时不再刷新多重弹道具，低于上限继续刷新
  POWER_CHANCE: 0.22,    // 道具掉落概率：远高于经典 0.07
  POWER_CHANCE_MAX: 0.34,
  POWER_CHANCE_PER_TIER: 0.03,
  // 狂热时刻：场上球数达标即触发，短期得分×2 + 挡板加宽 + 球速略降（更可控）
  FEVER_BALLS: 6,
  FEVER_DURATION: 8,
  FEVER_COOLDOWN: 22,
  FEVER_SCORE_MUL: 2,
  WAVE_SECONDS: 32,      // 每存活这些秒数即过一波（下坠不停）
  WAVE_BONUS: w => 200 + w * 80,
  STAR_EVERY: 4,
  HEAL_EVERY: 4,
  // 8 列阵型池：按难度档解锁，越靠后越硬但始终留可击破砖（不封死）
  ROW_TEMPLATES: [
    { minTier: 0, rows: ['NNNNNNNN', '.NNNNNN.', 'N.NN.NN.', '..P..P..'] },
    { minTier: 1, rows: ['TTNNNNTT', '.PNNNNP.', 'NNTTNN..', '..B..B..'] },
    { minTier: 2, rows: ['HNNTNNTH', '..P..P..', 'NN.BB.NN', '.T.NN.T.'] },
    { minTier: 3, rows: ['HH.TT.HH', 'NNPPPPNN', '.B.NN.B.', 'T.NNNN.T'] },
    { minTier: 4, rows: ['HHHTTTHH', 'NNP..PNN', 'B.TT.T.B', '.NNGGNN.'] },
    { minTier: 5, rows: ['HHHHHHHH', 'NN.PP.NN', 'B.T..T.B', '.NGGGGN.', '..TNNT..'] },
  ],
};

/* =========================================================================
 * 奇点试炼（AI 专属模式）数据表
 * 设计约束：以人类反应极限（~220ms）与单挡板注意力上限为标尺，
 * 让逐帧弹道推演 + 多球协同 + 深度威胁优先成为唯一可行解。
 * ========================================================================= */
export const TRIAL = {
  GOAL_WAVES: 5,         // 守住 5 波即「奇点突破」
  WAVE_SECONDS: 26,      // 每波存活 26 秒（总约 130 秒）
  START_LIVES: 3,
  MAX_LIVES: 6,
  LIMIT_Y: 662,
  WARN_Y: 330,
  TOP_Y: 96,
  PADDLE_MUL: 0.58,      // 挡板缩至 58%：人类操作窗口极窄，AI 精确到位不受影响
  BALL_SPEED_BASE: 980,  // 球速远超人类视觉追踪极限，AI 逐帧预测落点
  BALL_SPEED_PER_SEC: 1.6,
  BALL_SPEED_MAX: 1200,
  SPEED_BASE: 24,        // 砖块下压起步速度
  SPEED_PER_SEC: 0.18,
  SPEED_MAX: 46,
  SPAWN_BASE: 3.0,       // 新行间隔
  SPAWN_PER_SEC: 0.025,
  SPAWN_MIN: 1.6,
  START_ROWS: 3,
  MAX_ROWS_ON_FIELD: 7,
  TIER_SECONDS: 30,
  TIER_MAX: 5,
  START_BALLS: 8,        // 开局即多球齐射
  SPLIT_INTERVAL: 8,     // 定时强制分裂
  SPLIT_MAX_BALLS: 15,
  POWER_CHANCE: 0.28,    // 道具略高，但禁用缓降（无人类喘息手段）
  WAVE_BONUS: w => 400 + w * 150,
  STAR_EVERY: 2,
  SCORE_MUL: 2,          // 高风险高回报：得分 ×2
  // ── 奇点慢放：当 AI 需要抵达「人类反应极限不可达」的位置时自动放慢回放 ──
  HUMAN_REACT: 0.22,        // 人类反应延迟（秒）
  HUMAN_SPEED: 520,         // 人类挡板极限移动速度（px/s）
  SLOWMO_SCALE: 0.5,        // 慢放时间系数（与球速缩放叠加，实际位移 0.25×）
  SLOWMO_GAME_TIME: 0.72,   // 慢放持续的游戏时间（约 1.4 秒实时）
  SLOWMO_COOLDOWN: 10,      // 两次慢放的最小间隔（游戏秒，防止刷屏；含慢放约 20 秒实时）
};

/* =========================================================================
 * 极限深算（Deep Compute）数据表 — 把 AI 逼到计算极限
 * 道具几乎为零、单球无火力兜底、钢墙只留一个突破窄缝、球速 1280+px/s；
 * AI 启用 OMNI 最强引擎（3 杆前瞻 + 181 发射位粗筛 + 97 反弹角精修 + 1/240s 子步精算），
 * 慢放至 0.078× 位移并展示迭代过程；临界保命加权确保 AI 必胜。
 * ========================================================================= */
export const DEEP = {
  GOAL_WAVES: 3,
  WAVE_SECONDS: 28,          // 总约 84 秒
  START_LIVES: 3,
  LIMIT_Y: 400,              // 目标砖触及此线即失败（钢墙固定在其下方作闸门，留足漏斗导流余量）
  WARN_Y: 280,
  WALL_Y: 430,               // 固定钢墙闸门位置：只留唯一突破口
  PADDLE_MUL: 0.55,          // 挡板 55%
  BALL_SPEED_BASE: 1280,     // 球速远超人类视觉追踪
  BALL_SPEED_PER_SEC: 2.0,
  BALL_SPEED_MAX: 1520,
  SPEED_BASE: 6.0,           // 目标砖下压较慢：给 AI 反复计算与漏斗导流留出理论可清窗口
  SPEED_PER_SEC: 0.045,
  SPEED_MAX: 10,
  SPAWN_BASE: 7.5,           // 新目标行间隔（给单球留出理论可清的火力窗口）
  SPAWN_PER_SEC: 0.008,
  SPAWN_MIN: 5.8,
  START_ROWS: 2,
  MAX_ROWS_ON_FIELD: 5,
  START_BALLS: 1,            // 单球：无多球兜底，只靠精确计算
  SPLIT_INTERVAL: 9999,      // 禁自动分裂
  SPLIT_MAX_BALLS: 1,
  POWER_CHANCE: 0.02,        // 道具极少（2%）
  POWERUP_POOL: ['double', 'extraLife', 'laser'], // 无多重弹/加宽/缓降/慢动作
  WAVE_BONUS: w => 800 + w * 300,
  STAR_EVERY: 1,
  SCORE_MUL: 3,
  // 唯一突破口：钢墙 8 列中仅 1 处 2 格缺口（114px），缺口位置随波次交替
  GAP_COLS: [3, 2, 4, 1],
  GAP_WIDTH_COLS: 2,
  // AI 最强推算引擎（OMNI）：全物理子步精算 + 迭代加深 + 生存优先
  AI_DEPTH: 3,
  AI_LAUNCH_SAMPLES: 181,
  AI_BOUNCE_SAMPLES: 97,
  // 超慢放：时间系数 0.28 × 球速系数 0.28 = 0.0784× 位移（约 1/13 速度）
  SLOWMO_SCALE: 0.28,
  SLOWMO_GAME_TIME: 0.88,    // 约 3.1 秒实时
  SLOWMO_COOLDOWN: 8,        // 游戏秒
  HUMAN_REACT: 0.22,
  HUMAN_SPEED: 520,
};

/* =========================================================================
 * 自定义实验室（Custom Lab）配置与预设
 * ========================================================================= */
/** 显示自定义（全模式通用、局内随时切换、持久化保存） */
export const DISPLAY_DEFAULT = {
  trail: true,       // AI 弹道轨迹（虚线弹道 + 击碎标记）
  ghost: true,       // 幽灵挡板与落点圈
  summary: true,     // 推演摘要条
  redline: true,     // 慢放时「人类可达红线 vs AI 蓝线」
  commentary: true,  // 慢放推演解说卡
  engine: true,      // 最强推算引擎 · 算力角标
};

export const CUSTOM_DEFAULT = {
  trail: 'on',          // on | off  显示/隐藏 AI 弹道轨迹（与全局显示设置同步）
  power: 'normal',      // none | low | normal | high
  speed: 'normal',      // slow | normal | fast | extreme
  fall: 'off',          // off | slow | normal | fast
  balls: 6,             // 3 | 6 | 10 | 15
  aiStrategy: 'smart',  // smart | clear | score | combo
  aiDepth: 1,           // 1 | 2 | 3
  slowmo: 'normal',     // off | normal | ultra
  commentary: 'on',     // on | off
};

export const CUSTOM_PRESETS = [
  { id: 'classic', name: '🎯 经典手感', desc: '无下坠 · 430px/s · 3 球 · 常规道具 · 轨迹开',
    cfg: { trail: 'on', power: 'normal', speed: 'normal', fall: 'off', balls: 3, aiStrategy: 'smart', aiDepth: 1, slowmo: 'off', commentary: 'off' } },
  { id: 'frenzy', name: '🔥 多球爽局', desc: '15 球齐射 · 海量道具 · 620px/s · 缓降 8',
    cfg: { trail: 'on', power: 'high', speed: 'fast', fall: 'slow', balls: 15, aiStrategy: 'smart', aiDepth: 1, slowmo: 'normal', commentary: 'on' } },
  { id: 'singularity', name: '🤖 奇点复刻', desc: '8 球 · 1280px/s · 急降 30 · 超慢放 + 解说',
    cfg: { trail: 'on', power: 'low', speed: 'extreme', fall: 'fast', balls: 8, aiStrategy: 'clear', aiDepth: 2, slowmo: 'ultra', commentary: 'on' } },
  { id: 'deep', name: '🧮 极限深算', desc: '单球 · 无道具 · 1280px/s · 3 杆前瞻 · 超慢拆解',
    cfg: { trail: 'on', power: 'none', speed: 'extreme', fall: 'slow', balls: 1, aiStrategy: 'clear', aiDepth: 3, slowmo: 'ultra', commentary: 'on' } },
];

export const CUSTOM_OPTIONS = {
  trail:      [['on', '显示轨迹'], ['off', '隐藏轨迹']],
  power:      [['none', '无道具'], ['low', '极少'], ['normal', '常规'], ['high', '海量']],
  speed:      [['slow', '慢速 340'], ['normal', '标准 430'], ['fast', '疾速 620'], ['extreme', '极限 1280']],
  fall:       [['off', '不下坠'], ['slow', '缓降 8'], ['normal', '标准 16'], ['fast', '急降 30']],
  balls:      [[3, '3 球'], [6, '6 球'], [10, '10 球'], [15, '15 球']],
  aiStrategy: [['smart', '均衡'], ['clear', '清砖'], ['score', '刷分'], ['combo', '连击']],
  aiDepth:    [[1, '1 杆'], [2, '2 杆'], [3, '3 杆']],
  slowmo:     [['off', '关闭'], ['normal', '普通慢放'], ['ultra', '超慢放']],
  commentary: [['on', '开启解说'], ['off', '关闭解说']],
};

/* =========================================================================
 * 裂隙远征（Rogue 模式）数据表
 * ========================================================================= */

export const ROGUE = {
  FLOORS: 15,
  BOSS_FLOORS: [5, 10, 15],
  FLOOR_SPEED: 9,       // 每层球速增量
  ELITE_SPEED: 16,
  GOLD_PER_BRICK: { normal: 4, tough: 7, hard: 10, power: 9, bomb: 7, gold: 10, guard: 5 },
  CLEAR_GOLD: f => 20 + f * 3,
  BOSS_GOLD: 140,
  SKIP_GOLD: 30,
};

export const RARITY = {
  common:    { name: '普通', color: '#8fd3ff', glow: 'rgba(143,211,255,.45)' },
  rare:      { name: '稀有', color: '#c9a3ff', glow: 'rgba(201,163,255,.5)' },
  legendary: { name: '传说', color: '#ffd166', glow: 'rgba(255,209,102,.55)' },
};

/** 遗物：全部效果在 game.js / rogue.js 中实现，描述与实际一致 */
export const RELICS = {
  wide:      { name: '宽幅装甲', icon: '↔', rarity: 'common', max: 3, desc: '挡板宽度 +20%（可叠加）' },
  bounty:    { name: '赏金徽章', icon: '🪙', rarity: 'common', max: 5, desc: '每击碎一块砖额外 +10 星币（可叠加）' },
  combo:     { name: '连击芯片', icon: '⚡', rarity: 'common', max: 2, desc: '连击倍率每 2 / 1 连击提升一档（可叠加）' },
  crit:      { name: '暴击透镜', icon: '🎯', rarity: 'common', max: 3, desc: '15% 概率击碎砖块得分 ×3（叠加 +10%）' },
  lucky:     { name: '四叶星草', icon: '🍀', rarity: 'common', max: 3, desc: '道具掉落概率 +12%（可叠加）' },
  magnet:    { name: '磁力线圈', icon: '🧲', rarity: 'common', max: 3, desc: '道具下落速度 -30%，并向挡板漂移（可叠加）' },
  heart:     { name: '纳米修复', icon: '❤', rarity: 'common', max: 2, desc: '每通过一场战斗回复 1 点生命（可叠加）' },
  laser:     { name: '脉冲模块', icon: '🔫', rarity: 'common', max: 3, desc: '每 5 秒自动发射一轮双发激光（叠加缩短间隔）' },
  shield:    { name: '相位护盾', icon: '🛡', rarity: 'rare', max: 2, desc: '每场战斗可抵挡 1 次掉球（可叠加）' },
  bomb:      { name: '爆裂核心', icon: '💣', rarity: 'rare', max: 3, desc: '每累计击碎 8 块砖触发一次爆炸（叠加降至 6 / 4 块）' },
  fire:      { name: '烈焰涂装', icon: '🔥', rarity: 'rare', max: 3, desc: '每 4 次挡板接球后弹珠附加烈焰（叠加降至 3 / 2 次）' },
  golden:    { name: '点金术', icon: '🥇', rarity: 'rare', max: 3, desc: '每场战斗 3 块砖变为黄金砖（+120 星币，叠加 +2 块）' },
  multi:     { name: '分裂囊泡', icon: '🧫', rarity: 'rare', max: 2, desc: '每轮发射额外生成 1 颗弹珠（可叠加）' },
  vampire:   { name: '星能汲取', icon: '🩸', rarity: 'rare', max: 2, desc: '每场战斗每击碎 30 块砖回复 1 生命（叠加降至 20 块）' },
  time:      { name: '时间沙漏', icon: '⏳', rarity: 'rare', max: 3, desc: '增益道具持续时间 +40%（叠加 +30%）' },
  storm:     { name: '星爆王冠', icon: '👑', rarity: 'legendary', max: 1, desc: '单次飞行达成 12 连击时释放全屏冲击波，摧毁所有 1 血砖块（每场一次）' },
  mirror:    { name: '镜像发射器', icon: '🪞', rarity: 'legendary', max: 1, desc: '每轮发射额外多出 1 颗散射弹珠' },
  supernova: { name: '超新星核心', icon: '💥', rarity: 'legendary', max: 1, desc: '爆炸范围 +50%，爆炸每摧毁一块砖额外 +8 星币' },
  infinite:  { name: '无限弹幕', icon: '∞', rarity: 'legendary', max: 1, desc: '激光永久常驻，点击 / 空格随时发射' },
  phoenix:   { name: '不死鸟之羽', icon: '🪶', rarity: 'legendary', max: 1, desc: '每局一次：生命耗尽时复活并回复 2 点生命' },
};

/** 战斗词缀：让每一场战斗都不一样 */
export const AFFIXES = {
  speed:  { name: '狂乱', icon: '⚡', color: '#ff9f43', desc: '弹珠速度 +12%' },
  armor:  { name: '铁壁', icon: '🛡', color: '#8fd3ff', desc: '所有砖块生命 +1' },
  regen:  { name: '再生', icon: '♻', color: '#7dffcf', desc: '每 7 秒复活一块碎砖（限 3 次）' },
  wind:   { name: '乱流', icon: '🌪', color: '#c9a3ff', desc: '周期性横向气流扰动弹珠' },
  steel:  { name: '钢铁', icon: '▩', color: '#9aa7b8', desc: '战场额外出现 3~4 块钢块' },
  narrow: { name: '窄屏', icon: '↔', color: '#ff8fb1', desc: '挡板宽度 -15%' },
};

export const NODE_TYPES = {
  battle:   { name: '战斗', icon: '⚔', desc: '一场普通战斗，清除砖块并挑选一件遗物', risk: '低' },
  elite:    { name: '精英', icon: '💀', desc: '双重词缀的强敌，奖励更丰厚，稀有遗物概率提升', risk: '高' },
  event:    { name: '事件', icon: '🎲', desc: '未知的际遇，你的选择会影响命运', risk: '未知' },
  shop:     { name: '商店', icon: '🛒', desc: '用星币购买遗物与生命', risk: '安全' },
  campfire: { name: '营火', icon: '🔥', desc: '休整回复生命，或锻造获得一件遗物', risk: '安全' },
  boss:     { name: '首领', icon: '👑', desc: '强大的核心首领，击败后可获得传说遗物', risk: '极高' },
};

/** 首领：第 5 / 10 / 15 层 */
export const BOSSES = [
  {
    index: 1, name: '熔核守卫', icon: '🔥', color: '#ff7a45', glow: '#b3261e',
    hp: 26, w: 128, h: 50, coreY: 300, moveSpeed: 1.1, spawnEvery: 9, maxGuards: 4, guardHp: 1,
    desc: '会横向游走并不断召唤护卫砖，击碎它的核心！',
    arena: ['T..TT..T', 'NNNNNNNN'],
  },
  {
    index: 2, name: '棱镜母体', icon: '🔮', color: '#c9a3ff', glow: '#6a2fff',
    hp: 44, w: 140, h: 54, coreY: 306, moveSpeed: 1.5, spawnEvery: 7.5, maxGuards: 6, guardHp: 2, enrageAt: 0.5,
    desc: '移动更快、护卫更硬，生命降至 50% 时会狂暴。',
    arena: ['N.NN.NN.', 'TT.TT.TT'],
  },
  {
    index: 3, name: '星渊主宰', icon: '👁', color: '#ff5e8b', glow: '#8f1026',
    hp: 68, w: 152, h: 58, coreY: 310, moveSpeed: 1.9, spawnEvery: 6.5, maxGuards: 8, guardHp: 2, enrageAt: 0.5,
    desc: '裂隙的最终主宰，高速游走、护卫成群，50% 生命时狂暴。',
    arena: ['T.TT.TT.', 'N.NN.NN.'],
  },
];

export const ROGUE_ACTS = [
  { name: '外层裂隙', bg: ['#0b1430', '#14274f', '#0a1024'], wall: 'rgba(120,170,255,0.4)' },
  { name: '暮光回廊', bg: ['#150f36', '#2a1f63', '#0b0820'], wall: 'rgba(180,150,255,0.45)' },
  { name: '星渊核心', bg: ['#260b1e', '#481631', '#14060f'], wall: 'rgba(255,120,140,0.45)' },
];

/**
 * 远征关卡模板：8 列字符画（N 普通 / T 加固 / H 坚硬 / S 钢 / P 星星 / B 炸弹 / G 黄金 / . 空）
 */
export const ROGUE_PATTERNS = [
  { minFloor: 1, weight: 10, rows: ['NNNNNNNN', 'NNNNNNNN'] },
  { minFloor: 1, weight: 10, rows: ['TTTTTTTT', 'N......N', 'N......N'] },
  { minFloor: 2, weight: 10, rows: ['T.T.T.T.', 'N.N.N.N.', 'T.T.T.T.'] },
  { minFloor: 2, weight: 10, rows: ['TTTTTTTT', '.TTTTTT.', '..NNNN..', '...NN...'] },
  { minFloor: 3, weight: 10, rows: ['NN..TT..', 'NN..TT..', '..TT..NN', '..TT..NN'] },
  { minFloor: 3, weight: 10, rows: ['TTTTTTTT', '........', 'NNNNNNNN', '........', 'TTTTTTTT'] },
  { minFloor: 4, weight: 9, rows: ['...TT...', '..TTTT..', '.TTTTTT.', 'TTTTTTTT', '.TTTTTT.', '..TTTT..', '...TT...'] },
  { minFloor: 4, weight: 10, rows: ['.NN..NN.', 'NNNNNNNN', 'TTTTTTTT', '.TTTTTT.', '..TTTT..', '...TT...'] },
  { minFloor: 5, weight: 10, rows: ['HHHHHHHH', 'H......H', 'H.PPPP.H', 'H......H', '.HH..HH.'] },
  { minFloor: 5, weight: 10, rows: ['TT..TT..', 'TT..TT..', '..TT..TT', '..TT..TT', 'TT..TT..', 'TT..TT..'] },
  { minFloor: 6, weight: 9, rows: ['HH.HH.HH', 'T..TT..T', 'T..TT..T', 'HH.HH.HH'] },
  { minFloor: 7, weight: 9, rows: ['TTTTTTTT', 'T......T', 'T.HHHH.T', 'T......T', 'TTT..TTT'] },
  { minFloor: 8, weight: 9, rows: ['.H.HH.H.', 'HTHTTTHT', 'HTHTTTHT', '.H.HH.H.'] },
];

/** 星尘祭坛：永久强化（存档持久化，每局生效） */
export const META_UPGRADES = {
  vigor:   { name: '坚韧体魄', icon: '❤', desc: '远征起始生命 +1', max: 2, cost: l => [40, 90][l] },
  purse:   { name: '星币钱袋', icon: '🪙', desc: '远征起始星币 +30', max: 3, cost: l => [25, 55, 90][l] },
  reroll:  { name: '命运重掷', icon: '🎲', desc: '遗物奖励可刷新次数 +1', max: 2, cost: l => [35, 80][l] },
  fortune: { name: '星运眷顾', icon: '🍀', desc: '稀有遗物出现概率 +15%', max: 3, cost: l => [30, 60, 100][l] },
  vault:   { name: '传家宝箱', icon: '🎁', desc: '开局随机获得 1 件普通遗物', max: 1, cost: l => [95][l] },
  revive:  { name: '星尘祝福', icon: '🕊', desc: '每局首次生命耗尽时复活并回复 1 生命', max: 1, cost: l => [140][l] },
};

export const STORAGE_KEY = 'marble_storm_save_v2';

/**
 * 隐藏战术核心（口令唤起；舞台右上角保留一枚很淡的 ◈ 提示）
 * 唤起：输入口令 xingyuan（任意界面 / 游戏内均可）
 *   · 桌面端：直接敲键盘；非标准键盘用 e.code 兜底；悬停 ◈ 可看提示
 *   · 触屏 / 无键盘设备：点 ◈ 3 下（3 秒内）或长按 ◈ 0.85 秒；右上角 72px 内连点 3 下同样有效
 */
export const ASSIST = {
  PASSPHRASE: 'xingyuan',
  TAP_COUNT: 3,
  TAP_WINDOW_MS: 3000,
  TAP_ZONE: 72,
  HOLD_MS: 850,
  STRATEGY_LABEL: { smart: '均衡', clear: '清砖', score: '刷分', combo: '连击' },
};
