/** entities.js — 弹珠、挡板、砖块（含首领核心）、道具、激光 + 关卡构建器（经典 & 远征） */
import { PHYSICS, BALL_TYPES, POWERUPS, BRICK_TYPES, ROGUE_PATTERNS, ENDLESS, BOSSES, FALL, FRENZY } from './config.js';
import { rand, randInt, clamp, TAU, weightedPick } from './utils.js';

let UID = 1;
export const nextId = () => UID++;

/** 弹珠（恒定速率，等待发射时 stuck=true 吸附在挡板上） */
export class Ball {
  constructor(x, y, vx, vy, type = 'normal', radius = PHYSICS.BALL_RADIUS) {
    this.id = nextId();
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.r = radius;
    this.type = type;
    this.alive = true;
    this.stuck = true;           // 等待发射
    this.combo = 0;
    this.hitCooldown = new Map();
    this.trail = [];
    this.age = 0;
    this.exploded = false;
    this.relicFire = false;      // 由遗物「烈焰涂装」转换的球（接球后恢复普通）
    this.flightAge = 0;          // 本次飞行时长（秒）；超过 PHYSICS.STALL_TIME 触发引导气流
  }
  launch(angle, speed) {
    this.stuck = false;
    this.flightAge = 0;
    this.vx = Math.sin(angle) * speed;
    this.vy = -Math.cos(angle) * speed;   // 向上发射
  }
  update(dt) {
    this.age += dt;
    this.flightAge += dt;
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 12) this.trail.shift();
  }
  draw(ctx) {
    const def = BALL_TYPES[this.type] || BALL_TYPES.normal;
    if (this.trail.length > 1) {
      ctx.save(); ctx.lineCap = 'round';
      for (let i = 1; i < this.trail.length; i++) {
        const t = i / this.trail.length;
        ctx.globalAlpha = t * 0.32; ctx.strokeStyle = def.glow;
        ctx.lineWidth = this.r * 1.7 * t;
        ctx.beginPath(); ctx.moveTo(this.trail[i - 1].x, this.trail[i - 1].y);
        ctx.lineTo(this.trail[i].x, this.trail[i].y); ctx.stroke();
      }
      ctx.restore();
    }
    // 连击光环：连击越高越亮
    if (this.combo >= 3) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.85, 0.22 + this.combo * 0.055);
      ctx.strokeStyle = '#ff7ab8'; ctx.lineWidth = 2;
      ctx.shadowColor = '#ff2e88'; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.arc(this.x, this.y, this.r + 4 + Math.min(6, this.combo * 0.35), 0, TAU); ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.shadowColor = def.glow; ctx.shadowBlur = this.r * 2.4;
    const g = ctx.createRadialGradient(this.x - this.r * 0.3, this.y - this.r * 0.3, 1, this.x, this.y, this.r);
    g.addColorStop(0, '#fff'); g.addColorStop(0.35, def.color); g.addColorStop(1, def.glow);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(this.x, this.y, this.r, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(this.x - this.r * 0.32, this.y - this.r * 0.34, this.r * 0.22, 0, TAU); ctx.fill();
    // 引导气流提示：飞行过久时在球下方显示向下箭头
    if (this.flightAge > PHYSICS.STALL_TIME) {
      ctx.save();
      ctx.globalAlpha = 0.55 + 0.35 * Math.sin(this.flightAge * 8);
      ctx.fillStyle = '#8fd3ff'; ctx.shadowColor = '#38a8ff'; ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(this.x, this.y + this.r + 12);
      ctx.lineTo(this.x - 5, this.y + this.r + 4);
      ctx.lineTo(this.x + 5, this.y + this.r + 4);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
}

/** 挡板 */
export class Paddle {
  constructor() {
    this.x = PHYSICS.WALL_LEFT + 200;
    this.y = PHYSICS.PADDLE_Y;
    this.w = PHYSICS.PADDLE_W;
    this.h = PHYSICS.PADDLE_H;
    this.vx = 0;
    this.targetX = this.x;
    this.flash = 0;
  }
  setWidth(w) { this.w = w; }
  update(dt, controlMode, inputX) {
    if (controlMode === 'pointer') {
      const nx = Math.max(this.w / 2 + PHYSICS.WALL_LEFT, Math.min(PHYSICS.WALL_RIGHT - this.w / 2, inputX));
      const prev = this.x;
      this.x += (nx - this.x) * Math.min(1, dt * 24);
      this.vx = (this.x - prev) / Math.max(dt, 1e-4);
    } else {
      this.x += this.vx;
      this.x = Math.max(this.w / 2 + PHYSICS.WALL_LEFT, Math.min(PHYSICS.WALL_RIGHT - this.w / 2, this.x));
    }
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 4);
  }
  draw(ctx, hasLaser) {
    const x = this.x - this.w / 2, y = this.y - this.h / 2;
    ctx.save();
    ctx.shadowColor = hasLaser ? '#ff6b8b' : '#4aa8ff';
    ctx.shadowBlur = 16 + this.flash * 20 + (hasLaser ? 8 : 0);
    const g = ctx.createLinearGradient(x, y, x, y + this.h);
    g.addColorStop(0, this.flash > 0 ? '#fff' : '#8fd3ff');
    g.addColorStop(0.5, '#3a8bff');
    g.addColorStop(1, '#1e4f9c');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(x, y, this.w, this.h, 7); ctx.fill();
    ctx.restore();
    // 中央标记
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.roundRect(this.x - 10, y + 3, 20, 4, 2); ctx.fill();
    if (hasLaser) {
      ctx.fillStyle = '#ff6b8b';
      ctx.beginPath(); ctx.arc(x + 6, y - 2, 3, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(x + this.w - 6, y - 2, 3, 0, TAU); ctx.fill();
    }
  }
}

/** 砖块（含首领核心） */
export class Brick {
  constructor(x, y, type, w = PHYSICS.BRICK_W, h = PHYSICS.BRICK_H) {
    this.id = nextId();
    this.x = x; this.y = y; this.w = w; this.h = h;
    this.type = type;
    this.def = BRICK_TYPES[type] || BRICK_TYPES.normal;
    this.hp = this.def.hp;
    this.maxHp = this.def.hp;
    this.alive = true;
    this.flash = 0;
    this.guard = false;
    this.isBoss = false;
  }
  update(dt) { if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 4); }

  draw(ctx) {
    if (!this.alive) return;
    if (this.isBoss) return this._drawBoss(ctx);
    const d = this.def;
    const x = this.x - this.w / 2, y = this.y - this.h / 2;
    ctx.save();
    ctx.shadowColor = d.glow; ctx.shadowBlur = 8;
    const g = ctx.createLinearGradient(x, y, x, y + this.h);
    g.addColorStop(0, this.flash > 0 ? '#ffffff' : d.color);
    g.addColorStop(1, d.glow);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(x, y, this.w, this.h, 5); ctx.fill();
    ctx.restore();
    // 高光
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath(); ctx.roundRect(x + 3, y + 2, this.w - 6, 5, 2); ctx.fill();
    // 字符 / 血量
    let text = '';
    if (this.type === 'steel') text = '▩';
    else if (this.type === 'power') text = '★';
    else if (this.type === 'bomb') text = '✸';
    else if (this.type === 'gold') text = '✦';
    else if (this.hp > 1) text = String(this.hp);
    if (text) {
      const dark = this.type !== 'steel';
      ctx.fillStyle = dark ? 'rgba(10,20,40,0.8)' : 'rgba(255,255,255,0.65)';
      ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, this.x, this.y + 2);
    }
    // 炸弹砖火花点
    if (this.type === 'bomb' && this.flash <= 0) {
      ctx.fillStyle = 'rgba(255,230,150,0.85)';
      ctx.beginPath(); ctx.arc(x + this.w - 9, y + 7, 2, 0, TAU); ctx.fill();
    }
  }

  _drawBoss(ctx) {
    const x = this.x - this.w / 2, y = this.y - this.h / 2;
    const ratio = clamp(this.hp / this.maxHp, 0, 1);
    const pulse = 0.5 + 0.5 * Math.sin((this.pulse || 0) * 5);
    const c = this.def.color || '#ff5e8b', glow = this.def.glow || '#b3123f';
    ctx.save();
    ctx.shadowColor = this.enraged ? '#ff2e4c' : glow;
    ctx.shadowBlur = 26 + pulse * 12;
    const g = ctx.createLinearGradient(x, y, x, y + this.h);
    if (this.enraged) { g.addColorStop(0, this.flash > 0 ? '#fff' : '#ff7b6b'); g.addColorStop(1, '#8f1026'); }
    else { g.addColorStop(0, this.flash > 0 ? '#fff' : c); g.addColorStop(1, glow); }
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(x, y, this.w, this.h, 14); ctx.fill();
    ctx.restore();

    // 装甲内框
    ctx.strokeStyle = 'rgba(255,255,255,0.32)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(x + 4, y + 4, this.w - 8, this.h - 8, 10); ctx.stroke();

    // 能量核心（眼）
    ctx.save();
    ctx.shadowColor = '#ffe066'; ctx.shadowBlur = 18;
    const eg = ctx.createRadialGradient(this.x, this.y, 2, this.x, this.y, 17);
    eg.addColorStop(0, '#fffbe0'); eg.addColorStop(0.5, '#ffd166'); eg.addColorStop(1, this.enraged ? '#ff2e4c' : '#ff7a45');
    ctx.fillStyle = eg;
    ctx.beginPath(); ctx.arc(this.x, this.y, 13 + pulse * 2, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#1b0a14';
    ctx.beginPath(); ctx.ellipse(this.x, this.y, 4, 8 + pulse * 2, 0, 0, TAU); ctx.fill();

    // 血量裂纹
    if (ratio < 0.66) {
      ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + this.w * 0.2, y + 4); ctx.lineTo(x + this.w * 0.29, y + this.h * 0.52); ctx.lineTo(x + this.w * 0.22, y + this.h - 4);
      ctx.stroke();
    }
    if (ratio < 0.33) {
      ctx.beginPath();
      ctx.moveTo(x + this.w * 0.8, y + 4); ctx.lineTo(x + this.w * 0.71, y + this.h * 0.52); ctx.lineTo(x + this.w * 0.78, y + this.h - 4);
      ctx.stroke();
    }
  }
}

/** 掉落道具 */
export class PowerUp {
  constructor(x, y, type) {
    this.id = nextId(); this.x = x; this.y = y; this.type = type;
    this.vy = 70; this.r = 15; this.alive = true; this.age = 0; this.bob = rand(0, TAU);
  }
  update(dt) {
    this.age += dt;
    this.vy = Math.min(160, this.vy + 90 * dt);
    this.y += this.vy * dt;
    this.x += Math.sin(this.age * 3 + this.bob) * 20 * dt;
    if (this.y > PHYSICS.LOSE_Y + 20) this.alive = false;
  }
  draw(ctx) {
    const def = POWERUPS[this.type];
    ctx.save();
    ctx.shadowColor = def.color; ctx.shadowBlur = 14;
    ctx.fillStyle = 'rgba(10,18,36,0.92)';
    ctx.beginPath(); ctx.arc(this.x, this.y, this.r, 0, TAU); ctx.fill();
    ctx.strokeStyle = def.color; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(this.x, this.y, this.r, 0, TAU); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = def.color;
    ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(def.icon, this.x, this.y + 1);
  }
}

/** 激光弹 */
export class Laser {
  constructor(x, y) { this.x = x; this.y = y; this.vy = -PHYSICS.LASER_SPEED; this.alive = true; }
  update(dt) { this.y += this.vy * dt; if (this.y < PHYSICS.WALL_TOP) this.alive = false; }
  draw(ctx) {
    ctx.save();
    ctx.shadowColor = '#ff5e8b'; ctx.shadowBlur = 12;
    ctx.fillStyle = '#ff8fb1';
    ctx.beginPath(); ctx.roundRect(this.x - 2, this.y - 12, 4, 24, 2); ctx.fill();
    ctx.restore();
  }
}

/* ---------------- 关卡构建器 ---------------- */

const CHAR_TYPE = { N: 'normal', T: 'tough', H: 'hard', S: 'steel', P: 'power', B: 'bomb', G: 'gold' };

/** 关卡构建器：按行/网格生成砖块阵列（每行按列数居中） */
export class LevelBuilder {
  constructor() { this.bricks = []; }

  _cols(count, row, type, top, shift = 0) {
    const step = PHYSICS.BRICK_W + PHYSICS.BRICK_GAP;
    const totalW = count * step - PHYSICS.BRICK_GAP;
    const x0 = (480 - totalW) / 2 + PHYSICS.BRICK_W / 2 + shift * step / 2;
    for (let c = 0; c < count; c++) {
      const x = x0 + c * step;
      const y = top + row * (PHYSICS.BRICK_H + PHYSICS.BRICK_GAP);
      if (x > 16 && x < 464) this.bricks.push(new Brick(x, y, type));
    }
  }
  rect(cols, rows, type, top, shift = 0) {
    for (let r = 0; r < rows; r++) this._cols(cols, r, type, top, shift);
  }
  row(cols, type, top, shift = 0) { this._cols(cols, 0, type, top, shift); }
  pyramid(cols, types, top) {
    for (let r = 0; r < types.length; r++) this._cols(cols - r, r, types[r], top, 0);
  }
  stagger(cols, rows, top) {
    for (let r = 0; r < rows; r++) this._cols(cols, r, r % 2 ? 'tough' : 'normal', top, r % 2 ? 0.6 : 0);
  }
  border(cols, rows, type, top) {
    this._cols(cols, 0, type, top);
    this._cols(cols, rows - 1, type, top);
    for (let r = 1; r < rows - 1; r++) {
      const step = PHYSICS.BRICK_W + PHYSICS.BRICK_GAP;
      const totalW = cols * step - PHYSICS.BRICK_GAP;
      const x0 = (480 - totalW) / 2 + PHYSICS.BRICK_W / 2;
      const y = top + r * (PHYSICS.BRICK_H + PHYSICS.BRICK_GAP);
      this.bricks.push(new Brick(x0, y, type));
      this.bricks.push(new Brick(x0 + (cols - 1) * step, y, type));
    }
  }

  /** 字符画模板：8 列网格，每行字符数可不同（短行自动居中） */
  pattern(rows, top = 96) {
    const stepX = PHYSICS.BRICK_W + PHYSICS.BRICK_GAP;
    const stepY = PHYSICS.BRICK_H + PHYSICS.BRICK_GAP;
    rows.forEach((row, r) => {
      const chars = [...row];
      const totalW = chars.length * stepX - PHYSICS.BRICK_GAP;
      const x0 = (480 - totalW) / 2 + PHYSICS.BRICK_W / 2;
      chars.forEach((ch, c) => {
        const type = CHAR_TYPE[ch];
        if (!type) return;
        const x = x0 + c * stepX, y = top + r * stepY;
        if (x > 18 && x < 462) this.bricks.push(new Brick(x, y, type));
      });
    });
    return this;
  }

  /** 8 列网格坐标（第 col 列、第 row 行） */
  gridPos(col, row, top = 96) {
    const stepX = PHYSICS.BRICK_W + PHYSICS.BRICK_GAP, stepY = PHYSICS.BRICK_H + PHYSICS.BRICK_GAP;
    const x0 = (480 - (8 * stepX - PHYSICS.BRICK_GAP)) / 2 + PHYSICS.BRICK_W / 2;
    return { x: x0 + col * stepX, y: top + row * stepY };
  }
}

/** 远征关卡构建器：随机模板 + 层数强化 + 特殊砖 + 词缀 */
export class RogueBuilder extends LevelBuilder {
  constructor({ floor, nodeType, affixes = [], relic = null, boss = null } = {}) {
    super();
    this.floor = floor || 1;
    this.nodeType = nodeType || 'battle';
    this.affixes = affixes || [];
    this.relic = relic || {};
    this.boss = boss || null;
  }

  build() {
    if (this.boss) return this._buildBoss();
    const pool = ROGUE_PATTERNS.filter(p => p.minFloor <= this.floor);
    const picked = weightedPick(pool.map((p, i) => ({ i, w: p.weight || 10 }))).i;
    const pat = pool[picked];
    this.pattern(pat.rows, 100);
    const maxRow = pat.rows.length;

    // 随层数把普通砖升级为加固 / 坚硬
    const up = Math.min(0.42, 0.03 + this.floor * 0.03 + (this.nodeType === 'elite' ? 0.12 : 0));
    for (const br of this.bricks) {
      if (br.type === 'normal' && Math.random() < up) this._retype(br, 'tough');
      else if (br.type === 'tough' && Math.random() < up * 0.55) this._retype(br, 'hard');
    }

    // 候选砖池（所有非钢块），用于改造特殊砖：星星砖保底，炸弹 / 黄金按层数
    const flex = this._shuffle(this.bricks.filter(b => b.type !== 'steel'));
    // 至少 1 块星星砖
    if (flex.length) this._retype(flex.shift(), 'power');
    if (flex.length && Math.random() < 0.35) this._retype(flex.shift(), 'power');
    // 炸弹砖
    const bombs = this.floor >= 3 ? 2 + (this.nodeType === 'elite' ? 1 : 0) : 0;
    for (let i = 0; i < bombs && flex.length; i++) this._retype(flex.pop(), 'bomb');
    // 高楼层出现黄金砖
    if (this.floor >= 6 && flex.length) this._retype(flex.pop(), 'gold');
    // 遗物「点金术」
    for (let i = 0; i < (this.relic.golden || 0) && flex.length; i++) this._retype(flex.pop(), 'gold');

    // 词缀：铁壁（所有非钢、非星星砖 +1 血）
    if (this.affixes.includes('armor')) {
      for (const br of this.bricks) {
        if (br.type !== 'steel' && br.type !== 'power') { br.hp++; br.maxHp++; }
      }
    }

    // 词缀：钢铁（在空白网格补入钢块，避开已有砖）
    if (this.affixes.includes('steel')) {
      const n = 3 + (this.nodeType === 'elite' ? 1 : 0);
      let placed = 0, tries = 0;
      while (placed < n && tries++ < 70) {
        const col = randInt(0, 7), row = randInt(0, maxRow + 1);
        const p = this.gridPos(col, row, 100);
        if (p.y > 420) continue;
        if (this.bricks.some(b => Math.abs(b.x - p.x) < 54 && Math.abs(b.y - p.y) < 28)) continue;
        this.bricks.push(new Brick(p.x, p.y, 'steel'));
        placed++;
      }
    }
    return this;
  }

  _buildBoss() {
    const def = this.boss;
    this.pattern(def.arena || [], 128);
    const core = new Brick(240, def.coreY || 300, 'boss', def.w, def.h);
    core.isBoss = true;
    core.def = { ...BRICK_TYPES.boss, color: def.color, glow: def.glow, name: def.name };
    core.hp = core.maxHp = def.hp;
    core.bossDef = def;
    core.bossName = def.name;
    core.bossIndex = def.index;
    core.spawnTimer = def.spawnEvery || 9;
    core.baseY = core.y;
    core.enraged = false;
    core.pulse = 0;
    this.bricks.push(core);
    return this;
  }

  _shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  _retype(br, type) {
    br.type = type;
    br.def = BRICK_TYPES[type];
    br.hp = br.maxHp = br.def.hp;
  }
}

/** 陨落防线构建器：按波次随机抽取一行砖块，持续生成并整体下压 */
export class FallBuilder extends LevelBuilder {
  constructor({ wave = 1 } = {}) {
    super();
    this.wave = Math.max(1, wave);
  }

  /** 在指定 y 生成一行，返回新砖块；后续下压由 Game 统一处理 */
  buildRow(top) {
    const pool = FALL.ROW_TEMPLATES.filter(p => p.minWave <= this.wave);
    const pat = pool[Math.min(pool.length - 1, Math.floor(Math.random() * pool.length))];
    const row = pat.rows[Math.floor(Math.random() * pat.rows.length)];
    const before = this.bricks.length;
    this.pattern([row], top);
    const added = this.bricks.slice(before);
    const up = Math.min(0.38, 0.02 + this.wave * 0.03);
    for (const br of added) {
      if (br.type === 'normal' && Math.random() < up) this._retype(br, 'tough');
      else if (br.type === 'tough' && Math.random() < up * 0.4) this._retype(br, 'hard');
    }
    return added;
  }

  _retype(br, type) {
    br.type = type;
    br.def = BRICK_TYPES[type];
    br.hp = br.maxHp = br.def.hp;
  }
}

/** 弹幕狂潮构建器：按难度档抽行；档位有上限，行内保底星星砖（多球/高道具主题） */
export class FrenzyBuilder extends LevelBuilder {
  constructor({ tier = 0 } = {}) {
    super();
    this.tier = clamp(Math.round(tier), 0, FRENZY.TIER_MAX);
  }

  /** 在指定 y 生成一行 */
  buildRow(top) {
    const pool = FRENZY.ROW_TEMPLATES.filter(p => p.minTier <= this.tier);
    const pat = pool[Math.min(pool.length - 1, Math.floor(Math.random() * pool.length))];
    const row = pat.rows[Math.floor(Math.random() * pat.rows.length)];
    const before = this.bricks.length;
    this.pattern([row], top);
    const added = this.bricks.slice(before);
    // 极高概率把一块普通砖变成星星砖：多球主题下道具（尤其分裂）供给充足
    if (!added.some(b => b.type === 'power') && Math.random() < 0.55) {
      const candidates = added.filter(b => b.type === 'normal');
      if (candidates.length) {
        const br = candidates[Math.floor(Math.random() * candidates.length)];
        this._retype(br, 'power');
      }
    }
    return added;
  }

  _retype(br, type) {
    br.type = type;
    br.def = BRICK_TYPES[type];
    br.hp = br.maxHp = br.def.hp;
  }
}

/** 无尽挑战构建器：模板池随机抽取 + 波次强化；每 10 波首领战 */
export class EndlessBuilder extends LevelBuilder {
  constructor({ wave = 1 } = {}) {
    super();
    this.wave = Math.max(1, wave);
  }

  build() {
    if (this.wave % ENDLESS.BOSS_EVERY === 0) return this._buildBoss();
    const pool = ENDLESS.PATTERNS.filter(p => p.minWave <= this.wave);
    const pat = pool[Math.min(pool.length - 1, Math.floor(Math.random() * pool.length))];
    this.pattern(pat.rows, 100);

    // 波次强化：普通砖逐步升级为加固 / 坚硬
    const up = Math.min(0.55, 0.04 + this.wave * 0.035);
    for (const br of this.bricks) {
      if (br.type === 'normal' && Math.random() < up) this._retype(br, 'tough');
      else if (br.type === 'tough' && Math.random() < up * 0.5) this._retype(br, 'hard');
    }

    const flex = this._shuffle(this.bricks.filter(b => b.type !== 'steel'));
    // 保底 2 块星星砖，让无尽模式持续有道具供给
    for (let i = 0; i < 2 && flex.length; i++) this._retype(flex.shift(), 'power');
    if (this.wave >= 3) for (let i = 0; i < (this.wave >= 8 ? 3 : 2) && flex.length; i++) this._retype(flex.pop(), 'bomb');
    if (this.wave >= 4 && flex.length) this._retype(flex.pop(), 'gold');
    // 高波次追加钢块（不计入过关条件）
    if (this.wave >= 6) {
      const n = Math.min(4, Math.floor(this.wave / 6) + 1);
      let placed = 0, tries = 0;
      while (placed < n && tries++ < 60) {
        const col = randInt(0, 7), row = randInt(0, pat.rows.length);
        const p = this.gridPos(col, row, 100);
        if (p.y > 400) continue;
        if (this.bricks.some(b => Math.abs(b.x - p.x) < 54 && Math.abs(b.y - p.y) < 28)) continue;
        this.bricks.push(new Brick(p.x, p.y, 'steel'));
        placed++;
      }
    }
    return this;
  }

  _buildBoss() {
    const rank = Math.min(BOSSES.length - 1, Math.floor(this.wave / ENDLESS.BOSS_EVERY) - 1);
    const base = BOSSES[rank];
    const def = {
      ...base,
      name: `无尽 · ${base.name}`,
      hp: Math.round(base.hp * (1 + this.wave / ENDLESS.BOSS_EVERY * ENDLESS.BOSS_HP_STEP)),
      spawnEvery: Math.max(4.5, base.spawnEvery - this.wave / ENDLESS.BOSS_EVERY * 0.3),
    };
    this.pattern(def.arena || [], 128);
    const flex = this.bricks.filter(b => b.type !== 'steel');
    if (flex.length) this._retype(flex[Math.floor(Math.random() * flex.length)], 'power');
    const core = new Brick(240, def.coreY || 300, 'boss', def.w, def.h);
    core.isBoss = true;
    core.def = { ...BRICK_TYPES.boss, color: def.color, glow: def.glow, name: def.name };
    core.hp = core.maxHp = def.hp;
    core.bossDef = def;
    core.bossName = def.name;
    core.bossIndex = def.index;
    core.spawnTimer = def.spawnEvery || 9;
    core.baseY = core.y;
    core.enraged = false;
    core.pulse = 0;
    this.bricks.push(core);
    return this;
  }

  _shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  _retype(br, type) {
    br.type = type;
    br.def = BRICK_TYPES[type];
    br.hp = br.maxHp = br.def.hp;
  }
}
