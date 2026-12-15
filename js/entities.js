/** entities.js — 弹珠、挡板、砖块、道具、激光 + 关卡构建器 */
import { PHYSICS, BALL_TYPES, POWERUPS, BRICK_TYPES } from './config.js';
import { rand, TAU } from './utils.js';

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
  }
  launch(angle, speed) {
    this.stuck = false;
    this.vx = Math.sin(angle) * speed;
    this.vy = -Math.cos(angle) * speed;   // 向上发射
  }
  update(dt) {
    this.age += dt;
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
    ctx.save();
    ctx.shadowColor = def.glow; ctx.shadowBlur = this.r * 2.4;
    const g = ctx.createRadialGradient(this.x - this.r * 0.3, this.y - this.r * 0.3, 1, this.x, this.y, this.r);
    g.addColorStop(0, '#fff'); g.addColorStop(0.35, def.color); g.addColorStop(1, def.glow);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(this.x, this.y, this.r, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(this.x - this.r * 0.32, this.y - this.r * 0.34, this.r * 0.22, 0, TAU); ctx.fill();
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
    ctx.shadowColor = '#4aa8ff'; ctx.shadowBlur = 16 + this.flash * 20;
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

/** 砖块 */
export class Brick {
  constructor(x, y, type, w = PHYSICS.BRICK_W, h = PHYSICS.BRICK_H) {
    this.id = nextId();
    this.x = x; this.y = y; this.w = w; this.h = h;
    this.type = type;
    this.def = BRICK_TYPES[type];
    this.hp = this.def.hp;
    this.maxHp = this.def.hp;
    this.alive = true;
    this.flash = 0;
  }
  update(dt) { if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 4); }
  draw(ctx) {
    if (!this.alive) return;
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
    // 高光与血量
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath(); ctx.roundRect(x + 3, y + 2, this.w - 6, 5, 2); ctx.fill();
    if (d.label) {
      ctx.fillStyle = this.type === 'steel' ? 'rgba(255,255,255,0.6)' : 'rgba(10,20,40,0.75)';
      ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(this.type === 'steel' ? '▩' : String(Math.max(1, this.hp)), this.x, this.y + 2);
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

/** 关卡构建器：生成砖块阵列（每行按列数居中） */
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
}
