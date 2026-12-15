/** game.js — 打砖块核心编排：状态机、挡板接球、砖块击破、道具、计分、渲染 */
import { VIEW, PHYSICS, FEEL, LEVELS, BALL_TYPES, POWERUPS, SCORE, ACHIEVEMENTS } from './config.js';
import { clamp, rand, pick, weightedPick, TAU } from './utils.js';
import { collideBrick, resolveWalls, collidePaddle, normalizeSpeed } from './physics.js';
import { Ball, Paddle, PowerUp, Laser, LevelBuilder } from './entities.js';
import { Effects } from './particles.js';

export class Game {
  constructor({ save, audio, input, on }) {
    this.save = save; this.audio = audio; this.input = input;
    this.on = on || {};
    this.fx = new Effects();

    this.state = 'menu';   // menu|playing|paused|levelClear|gameOver|shop|achievements|leaderboard|tutorial|settings
    this.levelIndex = 0;
    this.level = null;
    this.bricks = [];
    this.balls = [];
    this.powerups = [];
    this.lasers = [];
    this.paddle = new Paddle();
    this.lives = 0;
    this.livesPerLevel = 0;
    this.brickTotal = 0; this.bricksLeft = 0;
    this.score = 0; this.levelScore = 0;
    this.maxCombo = 0;
    this.time = 0;
    this.ballSpeed = PHYSICS.BALL_SPEED;
    this.expandUntil = 0; this.laserUntil = 0;
    this.doubleUntil = 0; this.slowUntil = 0;
    this.nextBallType = 'normal';
    this.laserTimer = 0;
    this.launchAngle = -0.28;
    this.lostThisLevel = 0;
    this.stars = [];
    this._initStars();

    this.input.onPaddle = x => { if (this.state === 'playing') this.paddle.targetX = x; };
    this.input.onPause = () => this.togglePause();
    this.input.onAction = key => {
      if (key === 'launch') this.action();
      else if (key === 'left') this.paddle.vx = -380;
      else if (key === 'right') this.paddle.vx = 380;
      else if (key === 'restart') { if (this.state === 'playing') this.startLevel(this.levelIndex, true); }
    };
  }

  _initStars() {
    for (let i = 0; i < 70; i++) this.stars.push({ x: rand(0, VIEW.W), y: rand(0, VIEW.H), r: rand(0.4, 1.6), p: rand(0, TAU), s: rand(0.5, 2) });
  }

  get paddleMul() { return 1 + this.save.upgradeLevel('paddle') * 0.08; }
  get controlMul() { return 1 + this.save.upgradeLevel('control') * 0.10; }
  get comboBonus() { return 1 + this.save.upgradeLevel('combo') * 0.25; }
  get rewardMul() { return 1 + this.save.upgradeLevel('reward') * 0.1; }
  get extraLives() { return this.save.upgradeLevel('life'); }
  get shakeOn() { return this.save.data.settings.shake; }

  /* ---------------- 关卡流程 ---------------- */

  startLevel(index, resetScore = false) {
    this.levelIndex = clamp(index, 0, LEVELS.length - 1);
    this.level = LEVELS[this.levelIndex];
    const b = new LevelBuilder();
    this.level.build(b);
    this.bricks = b.bricks;
    this.brickTotal = this.bricks.filter(br => br.type !== 'steel').length;
    this.bricksLeft = this.brickTotal;
    this.livesPerLevel = this.level.lives + this.extraLives;
    this.lives = this.livesPerLevel;
    this.balls = []; this.powerups = []; this.lasers = [];
    this.ballSpeed = Math.min(PHYSICS.SPEED_MAX, PHYSICS.BALL_SPEED + this.level.speedAdd);
    if (resetScore) this.score = 0;
    this.levelScore = 0;
    this.maxCombo = 0;
    this.lostThisLevel = 0;
    this.expandUntil = this.laserUntil = this.doubleUntil = this.slowUntil = 0;
    this.nextBallType = 'normal';
    this.time = 0;
    this.paddle = new Paddle();
    this.paddle.setWidth(PHYSICS.PADDLE_W * this.paddleMul);
    this._spawnBall();
    this.fx.clear();
    this.state = 'playing';
    this.audio.init(); this.audio.resume(); this.audio.startMusic();
    this.on.screen?.('playing');
    if (this.level.tip) this.on.toast?.(`第 ${this.levelIndex + 1} 关 · ${this.level.name}：${this.level.tip}`, '#8fd3ff', 4200);
    this.emitHud();
  }

  _spawnBall() {
    const ball = new Ball(this.paddle.x, this.paddle.y - PHYSICS.PADDLE_H / 2 - PHYSICS.BALL_RADIUS - 2, 0, 0, this.nextBallType, PHYSICS.BALL_RADIUS);
    ball.stuck = true;
    this.balls.push(ball);
    this.nextBallType = 'normal';
  }

  action() {
    if (this.state !== 'playing') return;
    const stuck = this.balls.find(b => b.stuck);
    if (stuck) {
      stuck.launch(this.launchAngle, this.ballSpeed * (this.time < this.slowUntil ? FEEL.SLOWMO_SCALE : 1));
      this.audio.play('launch');
      this.fx.addShake(2, this.shakeOn);
      return;
    }
    if (this.laserUntil > this.time && this.laserTimer <= 0) {
      this.lasers.push(new Laser(this.paddle.x - this.paddle.w / 2 + 6, this.paddle.y - 12));
      this.lasers.push(new Laser(this.paddle.x + this.paddle.w / 2 - 6, this.paddle.y - 12));
      this.laserTimer = PHYSICS.LASER_COOLDOWN;
      this.audio.play('ui');
    }
  }

  nextLevel() {
    if (this.levelIndex + 1 < LEVELS.length) this.startLevel(this.levelIndex + 1, false);
    else { this.on.screen?.('menu'); this.on.toast?.('全部关卡通关！你是打砖大师 👑', '#ffd166', 5000); }
  }
  retryLevel() { this.startLevel(this.levelIndex, true); }
  togglePause() {
    if (this.state === 'playing') { this.state = 'paused'; this.on.screen?.('paused'); }
    else if (this.state === 'paused') { this.state = 'playing'; this.on.screen?.('playing'); }
  }
  toMenu() { this.state = 'menu'; this.audio.stopMusic(); this.on.screen?.('menu'); }

  /* ---------------- 主循环 ---------------- */

  update(dtReal) {
    if (this.state !== 'playing') { this.fx.update(dtReal); return; }
    if (this.fx.hitstop > 0) { this.fx.update(dtReal); return; }

    const slow = this.time < this.slowUntil ? FEEL.SLOWMO_SCALE : 1;
    const dt = dtReal * slow;
    this.time += dt;
    this.laserTimer = Math.max(0, this.laserTimer - dt);

    // 挡板宽度（加宽道具平滑过渡）
    const wantW = PHYSICS.PADDLE_W * this.paddleMul * (this.time < this.expandUntil ? 1.6 : 1);
    this.paddle.w += (wantW - this.paddle.w) * Math.min(1, dt * 8);

    if (this.input.mode === 'keyboard') this.paddle.x += this.input.keyDir * 460 * dt;
    this.paddle.update(dt, this.input.mode, this.paddle.targetX);

    // 吸咐球跟随挡板
    for (const ball of this.balls) if (ball.stuck) {
      ball.x = this.paddle.x;
      ball.y = this.paddle.y - PHYSICS.PADDLE_H / 2 - ball.r - 2;
      ball.trail.length = 0;
    }

    const steps = clamp(Math.ceil(dt / PHYSICS.SUBSTEP), 1, 16);
    const h = dt / steps;
    for (let s = 0; s < steps; s++) this._physicsStep(h);

    for (const br of this.bricks) br.update(dt);
    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const pu = this.powerups[i]; pu.update(dt);
      if (!pu.alive) { this.powerups.splice(i, 1); continue; }
      if (Math.abs(pu.x - this.paddle.x) < this.paddle.w / 2 + pu.r && Math.abs(pu.y - this.paddle.y) < 22 + pu.r) {
        this._collectPowerup(pu); pu.alive = false; this.powerups.splice(i, 1);
      }
    }
    for (let i = this.lasers.length - 1; i >= 0; i--) {
      const ls = this.lasers[i]; ls.update(dt);
      if (!ls.alive) { this.lasers.splice(i, 1); continue; }
      for (const br of this.bricks) {
        if (br.alive && Math.abs(ls.x - br.x) < br.w / 2 && Math.abs(ls.y - br.y) < br.h / 2) {
          this._hitBrick(br, null, true); ls.alive = false; break;
        }
      }
    }

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const ball = this.balls[i];
      if (ball.y - ball.r > PHYSICS.LOSE_Y) { ball.alive = false; this.balls.splice(i, 1); }
    }
    if (this.balls.length === 0) this._loseLife();

    this.fx.update(dtReal);
    this.emitHud();
  }

  _physicsStep(h) {
    for (const ball of this.balls) {
      if (!ball.alive || ball.stuck) continue;
      ball.update(h);
      ball.x += ball.vx * h; ball.y += ball.vy * h;
      if (resolveWalls(ball)) this.audio.play('peg');

      // 贯穿弹：记录撞击前的方向，碰撞后恢复（保持直线）
      const preVx = ball.vx, preVy = ball.vy;
      const isPierce = ball.type === 'pierce';
      const isFire = ball.type === 'fire';

      for (const br of this.bricks) {
        if (!br.alive) continue;
        if (Math.abs(ball.x - br.x) > br.w / 2 + ball.r + 2) continue;
        if (Math.abs(ball.y - br.y) > br.h / 2 + ball.r + 2) continue;
        const last = ball.hitCooldown.get(br.id) || -1;
        if (ball.age - last < 0.04) continue;
        const normal = collideBrick(ball, br);
        if (normal) {
          ball.hitCooldown.set(br.id, ball.age);
          this._hitBrick(br, ball, false, normal);
          if (isPierce || isFire) { ball.vx = preVx; ball.vy = preVy; }
        }
      }

      if (collidePaddle(ball, this.paddle, this.controlMul)) {
        this.paddle.flash = 1;
        this.audio.play('bumper');
        this.fx.burst(ball.x, this.paddle.y - 8, '#7fd3ff', 6, { speed: 120, angle: -Math.PI / 2 });
        ball.combo = 0;   // 新一次飞行，连击重置
      }

      const speed = this.ballSpeed * (this.time < this.slowUntil ? FEEL.SLOWMO_SCALE : 1);
      normalizeSpeed(ball, speed);
    }
  }

  _multiplier(ball) {
    const combo = ball ? ball.combo : 0;
    const lv = Math.min(SCORE.COMBO_MAX, 1 + Math.floor(combo / SCORE.COMBO_PER) * SCORE.COMBO_STEP);
    return lv * this.comboBonus * (this.time < this.doubleUntil ? 2 : 1);
  }

  _addScore(base, ball, x, y, color) {
    const gained = Math.round(base * this._multiplier(ball));
    this.score += gained; this.levelScore += gained;
    if (ball && ball.combo >= 2) this.fx.text(x, y - 10, `+${gained} ×${ball.combo}`, { color, size: 16 });
    else this.fx.text(x, y - 10, `+${gained}`, { color, size: 15 });
    return gained;
  }

  _hitBrick(br, ball, byLaser) {
    if (br.type === 'steel') {
      br.flash = 1;
      if (ball) this.audio.play('block');
      this.fx.burst(br.x, br.y, '#c7d3e0', 5, { speed: 90, shape: 'square' });
      if (ball) this.fx.addShake(FEEL.SHAKE_STEEL, this.shakeOn);
      return;
    }

    if (ball && ball.type === 'bomb' && !ball.exploded) {
      ball.exploded = true;
      this._explode(br.x, br.y, ball);
      return;
    }

    br.hp--;
    br.flash = 1;
    this.audio.play('peg');
    if (br.hp > 0) {
      this.fx.burst(br.x, br.y, br.def.color, 4, { speed: 90 });
      this._addScore(30, ball, br.x, br.y, br.def.color);
      return;
    }

    br.alive = false;
    this.bricksLeft--;
    if (ball) { ball.combo++; this.maxCombo = Math.max(this.maxCombo, ball.combo); }
    this.audio.play('goal', { combo: ball ? ball.combo : 1 });
    this.fx.burst(br.x, br.y, br.def.color, 14, { speed: 200 });
    this.fx.ring(br.x, br.y, br.def.glow, { maxR: 40 });
    this.fx.addHitstop(FEEL.HITSTOP_MS / 1000);
    this.fx.addShake(FEEL.SHAKE_BRICK, this.shakeOn);
    this._addScore(br.def.score, ball, br.x, br.y, br.def.color);

    this._unlock('first_break');
    if (ball && ball.combo === 5) this._unlock('combo5');
    if (ball && ball.combo >= 10) this._unlock('combo10');

    if (br.type === 'power') {
      this.powerups.push(new PowerUp(br.x, br.y, weightedPick(Object.keys(POWERUPS).map(k => ({ key: k, w: 1 }))).key));
    } else if (Math.random() < 0.07 && this.powerups.length < 5) {
      this.powerups.push(new PowerUp(br.x, br.y, pick(Object.keys(POWERUPS))));
    }

    if (this.bricksLeft <= 0) this._levelClear();
  }

  _explode(x, y, ball) {
    const R = 92;
    this.audio.play('explode');
    this.fx.addShake(FEEL.SHAKE_EXPLODE, this.shakeOn);
    this.fx.addHitstop(0.06);
    this.fx.screenFlash('#ff5a3c', 0.55);
    this.fx.ring(x, y, '#ff7043', { maxR: R * 1.6, width: 6, life: 0.5 });
    this.fx.burst(x, y, '#ff8a4c', 28, { speed: 320, life: 0.7, shape: 'spark' });
    let killed = 0;
    for (const br of this.bricks) {
      if (!br.alive || br.type === 'steel') continue;
      if (Math.hypot(x - br.x, y - br.y) < R) {
        br.alive = false; this.bricksLeft--; killed++;
        if (ball) ball.combo++;
        this._addScore(br.def.score, ball, br.x, br.y, '#ffb26b');
        if (br.type === 'power') this.powerups.push(new PowerUp(br.x, br.y, pick(Object.keys(POWERUPS))));
      }
    }
    if (ball) this.maxCombo = Math.max(this.maxCombo, ball.combo);
    if (killed >= 8) this._unlock('bombKill');
    if (this.bricksLeft <= 0) this._levelClear();
  }

  _collectPowerup(pu) {
    const def = POWERUPS[pu.type];
    this.audio.play('powerup');
    this.fx.burst(pu.x, pu.y, def.color, 12, { speed: 150 });
    this.fx.text(pu.x, pu.y - 20, def.name, { color: def.color, size: 17 });
    this.save.data.collectedPowerups++;
    if (this.save.data.collectedPowerups >= 10) this._unlock('collector');
    switch (pu.type) {
      case 'expand': this.expandUntil = this.time + 18; this.on.toast?.('↔ 挡板加宽 18 秒', def.color); break;
      case 'laser': this.laserUntil = this.time + 16; this.on.toast?.('⚡ 激光炮启动！点击发射', def.color); break;
      case 'multi': {
        const src = this.balls.find(b => !b.stuck) || this.balls[0];
        if (src) {
          const s = this.ballSpeed;
          const a = Math.atan2(src.vx, -src.vy);
          for (const d of [-0.28, 0.28]) {
            const nb = new Ball(src.x, src.y, 0, 0, src.type, src.r);
            nb.stuck = false;
            nb.vx = Math.sin(a + d) * s; nb.vy = -Math.cos(a + d) * s;
            this.balls.push(nb);
          }
        }
        this.on.toast?.('●●● 多重弹！', def.color); break;
      }
      case 'slow': this.slowUntil = this.time + 8; this.on.toast?.('◷ 慢动作 8 秒', def.color); break;
      case 'extraLife': this.lives++; this.on.toast?.('♥ 额外生命 +1', def.color); break;
      case 'double': this.doubleUntil = this.time + 12; this.on.toast?.('×2 双倍积分 12 秒！', def.color); break;
      case 'fire':
        this.nextBallType = 'fire';
        for (const b of this.balls) if (!b.stuck) b.type = 'fire';
        this.on.toast?.('★ 烈焰弹装填！', def.color); break;
    }
    this.save.save();
  }

  _loseLife() {
    if (this.state !== 'playing') return;
    this.lives--;
    this.lostThisLevel++;
    this.audio.play('lose');
    this.fx.addShake(FEEL.SHAKE_LOSE, this.shakeOn);
    this.fx.screenFlash('#ff5e6c', 0.4);
    if (this.lives > 0) {
      this.on.toast?.(`弹珠掉落！剩余 ${this.lives} 条生命`, '#ff8fb1');
      this.nextBallType = 'normal';
      this._spawnBall();
    } else {
      this._gameOver();
    }
    this.emitHud();
  }

  _levelClear() {
    if (this.state !== 'playing') return;
    this.state = 'levelClear';
    const livesLeft = Math.max(0, this.lives);
    const bonus = Math.round(livesLeft * SCORE.LIFE_BONUS * this.rewardMul);
    this.score += bonus; this.levelScore += bonus;
    let stars = 1;
    if (this.lostThisLevel === 0) stars = 3;
    else if (this.lostThisLevel <= 1) stars = 2;
    const starsEarned = Math.round((3 + this.levelIndex * 2 + stars * 2 + this.levelScore / 900) * this.rewardMul);
    this.save.addStars(starsEarned);
    this.save.saveLevelResult(this.levelIndex, stars, this.score);
    this.audio.play('win');
    this.fx.screenFlash('#ffd166', 0.5);
    this.fx.burst(VIEW.W / 2, 300, '#ffd166', 40, { speed: 300, life: 1.1 });
    this._unlock('clear1');
    if (this.levelIndex >= 4) this._unlock('clear5');
    if (this.levelIndex >= LEVELS.length - 1) this._unlock('clearAll');
    if (this.lostThisLevel === 0) this._unlock('perfect');
    if (this.save.data.totalStars >= 60) this._unlock('rich');
    this.on.screen?.('levelClear', {
      levelIndex: this.levelIndex, levelName: this.level.name,
      score: this.score, levelScore: this.levelScore, bonus, stars,
      starsEarned, maxCombo: this.maxCombo, livesLeft,
      isLast: this.levelIndex >= LEVELS.length - 1,
    });
  }

  _gameOver() {
    this.state = 'gameOver';
    this.audio.play('lose');
    const entry = { name: this.save.data.playerName || '弹珠侠', score: this.score, level: this.levelIndex + 1, date: Date.now() };
    const rank = this.save.addLeaderboard(entry);
    this.on.screen?.('gameOver', { score: this.score, level: this.levelIndex + 1, bricksLeft: this.bricksLeft, rank });
  }

  _unlock(id) {
    if (this.save.awardAchievement(id)) {
      const a = ACHIEVEMENTS.find(x => x.id === id);
      if (a) { this.audio.play('achievement'); this.on.achievement?.(a); }
    }
  }

  emitHud() {
    this.on.hud?.({
      level: this.levelIndex + 1, levelName: this.level?.name || '',
      score: this.score, lives: this.lives, livesTotal: this.livesPerLevel,
      bricksLeft: this.bricksLeft, brickTotal: this.brickTotal,
      combo: this.balls.find(b => !b.stuck)?.combo || 0,
      double: Math.max(0, this.doubleUntil - this.time),
      slow: Math.max(0, this.slowUntil - this.time),
      laser: Math.max(0, this.laserUntil - this.time),
      expand: Math.max(0, this.expandUntil - this.time),
      stuck: this.balls.some(b => b.stuck),
    });
  }

  /* ---------------- 渲染 ---------------- */

  render(ctx) {
    const W = VIEW.W, H = VIEW.H;
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0b1430'); bg.addColorStop(0.6, '#101d3f'); bg.addColorStop(1, '#0a1024');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    for (const s of this.stars) {
      ctx.globalAlpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(this.time * s.s + s.p));
      ctx.fillStyle = '#bcd6ff';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.save();
    ctx.translate(this.fx.shakeX, this.fx.shakeY);
    ctx.fillStyle = 'rgba(90,130,200,0.16)';
    ctx.fillRect(0, 0, PHYSICS.WALL_LEFT, H);
    ctx.fillRect(PHYSICS.WALL_RIGHT, 0, W - PHYSICS.WALL_RIGHT, H);
    ctx.fillRect(0, 0, W, PHYSICS.WALL_TOP);
    ctx.strokeStyle = 'rgba(120,170,255,0.4)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(PHYSICS.WALL_LEFT, 0); ctx.lineTo(PHYSICS.WALL_LEFT, H);
    ctx.moveTo(PHYSICS.WALL_RIGHT, 0); ctx.lineTo(PHYSICS.WALL_RIGHT, H);
    ctx.moveTo(0, PHYSICS.WALL_TOP); ctx.lineTo(W, PHYSICS.WALL_TOP);
    ctx.stroke();

    for (const br of this.bricks) br.draw(ctx);
    for (const pu of this.powerups) pu.draw(ctx);
    for (const ls of this.lasers) ls.draw(ctx);
    this.paddle.draw(ctx, this.time < this.laserUntil);
    for (const b of this.balls) b.draw(ctx);

    const stuck = this.balls.find(b => b.stuck);
    if (stuck && this.state === 'playing') this._drawAimGuide(ctx, stuck);
    this.fx.drawWorld(ctx);
    ctx.restore();
    this.fx.drawScreen(ctx, W, H);
  }

  _drawAimGuide(ctx, ball) {
    const angle = this.launchAngle;
    const len = 90;
    const ex = ball.x + Math.sin(angle) * len;
    const ey = ball.y - Math.cos(angle) * len;
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = 'rgba(150,220,255,0.7)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(ball.x, ball.y); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(150,220,255,0.85)';
    ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('点击 / 空格 发射', ball.x, ball.y - 108);
    ctx.restore();
  }
}
