/** particles.js — 粒子、拖尾、飘字、屏幕震动、顿帧（game feel 层） */
import { rand, randInt, clamp, rgba, TAU } from './utils.js';

export class Particle {
  constructor(x, y, opt = {}) {
    this.x = x; this.y = y;
    const a = opt.angle != null ? opt.angle : rand(0, TAU);
    const sp = opt.speed != null ? opt.speed : rand(60, 220);
    this.vx = Math.cos(a) * sp;
    this.vy = Math.sin(a) * sp;
    this.life = this.maxLife = opt.life != null ? opt.life : rand(0.3, 0.7);
    this.size = opt.size != null ? opt.size : rand(2, 5);
    this.color = opt.color || '#fff';
    this.gravity = opt.gravity != null ? opt.gravity : 260;
    this.shape = opt.shape || 'circle';
    this.spin = rand(-8, 8);
    this.rot = rand(0, TAU);
    this.drag = opt.drag != null ? opt.drag : 0.94;
  }
  update(dt) {
    this.vy += this.gravity * dt;
    this.vx *= Math.pow(this.drag, dt * 60);
    this.vy *= Math.pow(this.drag, dt * 60);
    this.x += this.vx * dt; this.y += this.vy * dt;
    this.rot += this.spin * dt;
    this.life -= dt;
  }
  draw(ctx) {
    const a = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = this.color;
    ctx.translate(this.x, this.y);
    if (this.shape === 'spark') {
      ctx.rotate(this.rot);
      ctx.fillRect(-this.size * 1.6, -this.size * 0.4, this.size * 3.2, this.size * 0.8);
    } else if (this.shape === 'square') {
      ctx.rotate(this.rot); ctx.fillRect(-this.size / 2, -this.size / 2, this.size, this.size);
    } else {
      ctx.beginPath(); ctx.arc(0, 0, this.size * a, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
}

export class FloatingText {
  constructor(x, y, text, opt = {}) {
    this.x = x; this.y = y; this.text = text;
    this.vy = opt.vy != null ? opt.vy : -46;
    this.life = this.maxLife = opt.life != null ? opt.life : 0.9;
    this.color = opt.color || '#fff';
    this.size = opt.size || 18;
    this.weight = opt.weight || 800;
  }
  update(dt) { this.y += this.vy * dt; this.vy *= 0.96; this.life -= dt; }
  draw(ctx) {
    const t = 1 - this.life / this.maxLife;
    const scale = t < 0.18 ? 0.6 + 0.4 * (t / 0.18) : 1;
    ctx.save();
    ctx.globalAlpha = clamp(this.life / (this.maxLife * 0.5), 0, 1);
    ctx.translate(this.x, this.y); ctx.scale(scale, scale);
    ctx.font = `${this.weight} ${this.size}px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.strokeText(this.text, 0, 0);
    ctx.fillStyle = this.color; ctx.fillText(this.text, 0, 0);
    ctx.restore();
  }
}

export class Effects {
  constructor() {
    this.particles = [];
    this.texts = [];
    this.rings = [];
    this.shake = 0;
    this.shakeX = 0; this.shakeY = 0;
    this.hitstop = 0;       // 秒
    this.flash = 0;
    this.flashColor = '#fff';
  }

  clear() { this.particles.length = 0; this.texts.length = 0; this.rings.length = 0; this.shake = 0; this.hitstop = 0; this.flash = 0; }

  burst(x, y, color, count = 12, opt = {}) {
    for (let i = 0; i < count; i++) {
      this.particles.push(new Particle(x, y, { color, ...opt, angle: opt.angle != null ? opt.angle + rand(-0.6, 0.6) : undefined }));
    }
  }

  ring(x, y, color, opt = {}) {
    this.rings.push({ x, y, r: opt.r0 || 4, maxR: opt.maxR || 70, life: opt.life || 0.45, maxLife: opt.life || 0.45, color, width: opt.width || 3 });
  }

  text(x, y, text, opt = {}) { this.texts.push(new FloatingText(x, y, text, opt)); }

  addShake(amount, shakeEnabled = true) { if (shakeEnabled) this.shake = Math.min(28, this.shake + amount); }
  addHitstop(sec) { this.hitstop = Math.max(this.hitstop, sec); }
  screenFlash(color = '#fff', amount = 0.5) { this.flash = Math.max(this.flash, amount); this.flashColor = color; }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]; p.update(dt);
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i]; t.update(dt);
      if (t.life <= 0) this.texts.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      r.r += (r.maxR - r.r) * Math.min(1, dt * 9);
      if (r.life <= 0) this.rings.splice(i, 1);
    }
    if (this.shake > 0.05) {
      this.shakeX = rand(-this.shake, this.shake);
      this.shakeY = rand(-this.shake, this.shake);
      this.shake *= 0.86;
    } else { this.shake = this.shakeX = this.shakeY = 0; }
    if (this.hitstop > 0) this.hitstop = Math.max(0, this.hitstop - dt);
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.2);
  }

  /** 在世界坐标系下绘制（已应用震动偏移） */
  drawWorld(ctx) {
    for (const r of this.rings) {
      ctx.save(); ctx.globalAlpha = clamp(r.life / r.maxLife, 0, 1);
      ctx.strokeStyle = r.color; ctx.lineWidth = r.width;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, TAU); ctx.stroke(); ctx.restore();
    }
    for (const p of this.particles) p.draw(ctx);
    for (const t of this.texts) t.draw(ctx);
  }

  /** 在屏幕坐标系下绘制（不受震动影响） */
  drawScreen(ctx, w, h) {
    if (this.flash > 0.01) {
      ctx.save(); ctx.globalAlpha = this.flash * 0.5;
      ctx.fillStyle = this.flashColor; ctx.fillRect(0, 0, w, h); ctx.restore();
    }
  }
}
