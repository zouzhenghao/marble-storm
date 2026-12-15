/**
 * config.js — 全局配置、调参、数据表（打砖块 / Breakout）
 * 所有数值集中在此，便于手感/平衡调校与后续扩展。
 */

export const VIEW = { W: 480, H: 800 };

export const PHYSICS = {
  BALL_RADIUS: 8,
  BALL_SPEED: 430,        // 恒定速率（打砖块无重力）
  SPEED_PER_LEVEL: 18,
  SPEED_MAX: 660,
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
];

/**
 * 关卡定义。每关通过 `build` 函数生成砖块阵列。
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
      b.rect(7, 1, 'tough', 110, 162);
    }
  },
  {
    name: '金字塔', lives: 3, speedAdd: 24,
    tip: '从边缘接球可打出更大的反弹角度，掌控方向。',
    build(b) { b.pyramid(7, ['hard','tough','normal','normal'], 100); }
  },
  {
    name: '钢铁屏障', lives: 4, speedAdd: 36,
    tip: '灰色钢块无法击碎，只能绕过它击破其他砖块。',
    build(b) {
      b.rect(7, 2, 'normal', 100);
      b.row(7, 'steel', 152);
      b.rect(6, 2, 'tough', 204, 6);
    }
  },
  {
    name: '宝藏砖阵', lives: 4, speedAdd: 48,
    tip: '绿色星星砖会掉落道具，用挡板接住它们！',
    build(b) {
      b.rect(7, 2, 'normal', 100);
      b.row(7, 'power', 152, 1);
      b.rect(7, 2, 'tough', 204, 5);
    }
  },
  {
    name: '交错迷宫', lives: 4, speedAdd: 60,
    tip: '砖块交错排布，寻找缝隙让弹珠深入。',
    build(b) {
      b.stagger(7, 4, 100);
      b.row(5, 'steel', 100, 1);
    }
  },
  {
    name: '堡垒核心', lives: 4, speedAdd: 72,
    tip: '坚硬砖块包围核心，用道具和连击突破。',
    build(b) {
      b.border(8, 5, 'hard', 96);
      b.rect(4, 2, 'normal', 148, 2);
      b.row(3, 'power', 200, 2);
    }
  },
  {
    name: '终极砖潮', lives: 5, speedAdd: 84,
    tip: '最终关！所有砖块类型齐聚，用连击打出高分。',
    build(b) {
      b.rect(8, 2, 'hard', 92);
      b.row(8, 'steel', 144, 1);
      b.rect(7, 2, 'tough', 196);
      b.row(6, 'power', 248, 2);
    }
  },
];

export const SCORE = {
  COMBO_PER: 3,
  COMBO_STEP: 0.5,
  COMBO_MAX: 5,
  LIFE_BONUS: 400,      // 每剩余生命
};

export const STORAGE_KEY = 'marble_storm_save_v2';
