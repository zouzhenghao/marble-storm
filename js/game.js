/** game.js — 打砖块核心编排：状态机、挡板接球、砖块击破、遗物/词缀/首领、计分、渲染 */
import {
  VIEW, PHYSICS, FEEL, LEVELS, POWERUPS, BRICK_TYPES, SCORE, ACHIEVEMENTS,
  ROGUE, ROGUE_ACTS, AFFIXES, BOSSES, ENDLESS, FALL, FRENZY, TRIAL, DEEP, CUSTOM_DEFAULT,
} from './config.js';
import { clamp, rand, pick, randInt, TAU } from './utils.js';
import { collideBrick, resolveWalls, collidePaddle, normalizeSpeed, deflectDeepWall } from './physics.js';
import { Ball, Paddle, Brick, PowerUp, Laser, LevelBuilder, RogueBuilder, EndlessBuilder, FallBuilder, FrenzyBuilder } from './entities.js';
import { Effects } from './particles.js';

export class Game {
  constructor({ save, audio, input, rogue, on }) {
    this.save = save; this.audio = audio; this.input = input; this.rogue = rogue || null;
    this.on = on || {};
    this.fx = new Effects();

    this.state = 'menu';   // menu|playing|paused|levelClear|gameOver|summary|...
    this.mode = 'classic'; // classic | rogue | endless | fall | frenzy | trial | deep | custom
    this.wave = 0;         // 无尽挑战/陨落防线/弹幕狂潮/奇点试炼/极限深算当前波次
    this.deep = null;      // 极限深算运行态（AI 计算极限）
    this.custom = null;    // 自定义实验室运行态
    this.trial = null;     // 奇点试炼运行态（AI 专属）
    this.fall = null;      // 陨落防线运行态：下压速度、生成计时、已生成行数
    this.frenzy = null;    // 弹幕狂潮运行态：随时间加速、难度档、分裂计时、狂热时刻
    this.assist = null;    // 隐藏战术辅助（由 main.js 注入；未解锁时为 null 行为）
    this.relic = null;     // 远征战斗中的遗物效果表
    this.affixes = [];     // 当前战斗词缀
    this.actIndex = 0;     // 远征幕（背景配色）

    this.levelIndex = 0;
    this.level = null;
    this.bricks = [];
    this.balls = [];
    this.powerups = [];
    this.lasers = [];
    this.boss = null;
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
    this.brakeUntil = 0;
    this.nextBallType = 'normal';
    this.laserTimer = 0;
    this.launchAngle = -0.28;
    this.lostThisLevel = 0;
    this.stars = [];
    this._initStars();
    this._resetBattleCounters();

    this.input.onPaddle = x => { if (this.state === 'playing') this.paddle.targetX = x; };
    this.input.onPause = () => this.togglePause();
    this.input.onAction = key => {
      if (key === 'launch') this.action();
      else if (key === 'restart') { if (this.state === 'playing' && this.mode === 'classic') this.startLevel(this.levelIndex, true); }
    };
  }

  _initStars() {
    for (let i = 0; i < 70; i++) this.stars.push({ x: rand(0, VIEW.W), y: rand(0, VIEW.H), r: rand(0.4, 1.6), p: rand(0, TAU), s: rand(0.5, 2) });
  }

  get paddleMul() {
    if (this.mode === 'trial') return TRIAL.PADDLE_MUL; // 奇点试炼：固定收窄，局外升级无效
    const base = 1 + this.save.upgradeLevel('paddle') * 0.08;
    return base + (this.mode === 'rogue' && this.relic ? this.relic.wide * 0.2 : 0);
  }
  get controlMul() { return 1 + this.save.upgradeLevel('control') * 0.10; }
  get comboBonus() { return 1 + this.save.upgradeLevel('combo') * 0.25; }
  get rewardMul() { return 1 + this.save.upgradeLevel('reward') * 0.1; }
  get extraLives() { return this.save.upgradeLevel('life'); }
  get shakeOn() { return this.save.data.settings.shake; }
  get hasLaser() {
    return this.time < this.laserUntil || !!(this.mode === 'rogue' && this.relic && this.relic.infinite);
  }

  /* ---------------- 战斗共享状态 ---------------- */

  _resetBattleCounters() {
    this.affixes = [];
    this.affixRegen = false; this.affixWind = false; this.battleNarrow = 1;
    this.windT = 0; this.windAccel = 0;
    this.regenPool = []; this.regenTimer = 7; this.regenLeft = 3;
    this.battleGold = 0;
    this.battleShield = (this.mode === 'rogue' && this.relic) ? (this.relic.shield || 0) : 0;
    this.bombCounter = 0;
    this.fireCharge = 0;
    this.stormUsed = false;
    this.vampireCounter = 0; this.vampireHeals = 0;
    this.autoLaserTimer = this.relic && this.relic.laserInterval ? this.relic.laserInterval : 0;
    this.boss = null;
  }

  /** 进入任何新对局前先还原 AI 锁定快照，避免跨模式/重开污染玩家设置 */
  _clearRunLocks() {
    this.on.trialLock?.(false);
    this.on.deepLock?.(false);
    this.on.customLock?.(false);
  }

  /** 清理慢放/狂热瞬态，避免从 AI 专属模式退出后解说卡或时间缩放残留到下一局 */
  _clearTransient() {
    this.trialSlow = null;
    this.slowUntil = 0;
    this.feverUntil = 0;
    this.feverCdUntil = 0;
  }

  /* ---------------- 经典模式流程 ---------------- */

  startLevel(index, resetScore = false) {
    this._clearRunLocks();
    this._clearTransient();
    this.mode = 'classic';
    this.relic = null;
    this.actIndex = 0;
    this._resetBattleCounters();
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
    this.expandUntil = this.laserUntil = this.doubleUntil = this.slowUntil = this.brakeUntil = 0;
    this.nextBallType = 'normal';
    this.time = 0;
    this.laserTimer = 0;
    this.paddle = new Paddle();
    this.paddle.setWidth(PHYSICS.PADDLE_W * this.paddleMul);
    this._spawnStuckBalls(1);
    this.fx.clear();
    this.state = 'playing';
    this.audio.init(); this.audio.resume(); this.audio.startMusic();
    this.on.screen?.('playing');
    if (this.level.tip) this.on.toast?.(`第 ${this.levelIndex + 1} 关 · ${this.level.name}：${this.level.tip}`, '#8fd3ff', 4200);
    this.emitHud();
  }

  nextLevel() {
    if (this.levelIndex + 1 < LEVELS.length) this.startLevel(this.levelIndex + 1, false);
    else { this.on.screen?.('menu'); this.on.toast?.('全部关卡通关！你是打砖大师 👑', '#ffd166', 5000); }
  }
  retryLevel() { this.startLevel(this.levelIndex, true); }

  /* ---------------- 无尽挑战流程 ---------------- */

  startEndless() {
    this._clearRunLocks();
    this._clearTransient();
    this.mode = 'endless';
    this.relic = null;
    this.wave = 0;
    this.score = 0;
    this.maxCombo = 0;
    this.lives = Math.min(ENDLESS.MAX_LIVES, ENDLESS.START_LIVES + this.extraLives);
    const best = this.save.data.endlessBest || (this.save.data.endlessBest = {});
    best.runs = (best.runs || 0) + 1;
    this.save.save();
    this._nextEndlessWave();
  }

  _nextEndlessWave() {
    this.mode = 'endless';
    this.wave++;
    const isBoss = this.wave % ENDLESS.BOSS_EVERY === 0;
    this._resetBattleCounters();
    this.actIndex = isBoss ? 2 : (this.wave % (ENDLESS.BOSS_EVERY * 2) < ENDLESS.BOSS_EVERY ? 0 : 1);
    this.level = { name: `无尽 · 第 ${this.wave} 波${isBoss ? ' · 首领' : ''}`, tip: null };

    const b = new EndlessBuilder({ wave: this.wave });
    this.bricks = b.build().bricks;
    this.boss = this.bricks.find(x => x.isBoss) || null;
    this.brickTotal = this.bricks.filter(br => br.type !== 'steel' && !br.isBoss && !br.guard).length;
    this.bricksLeft = this.brickTotal;
    this.livesPerLevel = Math.max(1, this.lives);
    this.ballSpeed = Math.min(PHYSICS.SPEED_MAX, PHYSICS.BALL_SPEED + (this.wave - 1) * ENDLESS.SPEED_STEP + (isBoss ? 10 : 0));
    this.levelScore = 0;
    this.maxCombo = 0;
    this.lostThisLevel = 0;
    this.expandUntil = this.laserUntil = this.doubleUntil = this.slowUntil = this.brakeUntil = 0;
    this.nextBallType = 'normal';
    this.time = 0; this.laserTimer = 0;

    // 每 5 波小幅回血，保持长局可持续性（不超过上限）
    if (this.wave > 1 && (this.wave - 1) % ENDLESS.HEAL_EVERY === 0 && this.lives < ENDLESS.MAX_LIVES) {
      this.lives = Math.min(ENDLESS.MAX_LIVES, this.lives + 1);
      this.on.toast?.(`♥ 休整回复：生命 +1（${this.lives}/${ENDLESS.MAX_LIVES}）`, '#7dffcf', 2200);
    }
    this.livesPerLevel = Math.max(1, this.lives);

    const px = this.paddle.x;
    this.paddle = new Paddle();
    this.paddle.x = clamp(px, PHYSICS.PADDLE_W * this.paddleMul / 2 + PHYSICS.WALL_LEFT, PHYSICS.WALL_RIGHT - PHYSICS.PADDLE_W * this.paddleMul / 2 - 0.1);
    this.paddle.setWidth(PHYSICS.PADDLE_W * this.paddleMul);
    this.paddle.targetX = this.paddle.x;
    this.balls = []; this.powerups = []; this.lasers = [];
    this._spawnStuckBalls(1);
    this.fx.clear();
    this.state = 'playing';
    this.audio.init(); this.audio.resume(); this.audio.startMusic();
    this.on.screen?.('playing');
    this.on.toast?.(isBoss
      ? `♾ 第 ${this.wave} 波 · ${this.boss?.bossName || '首领'} 来袭！`
      : `♾ 第 ${this.wave} 波 · ${this.brickTotal} 块砖`, isBoss ? '#ffd166' : '#8fd3ff', 2600);
    this.emitHud();
  }

  nextWave() {
    if (this.state !== 'levelClear') return;
    if (this.mode === 'endless') this._nextEndlessWave();
    else if (this.mode === 'fall') this._nextFallWave();
    else if (this.mode === 'frenzy') this._frenzyBeginWave(true);
    else if (this.mode === 'trial') this._trialBeginWave(true);
    else if (this.mode === 'deep') this._deepBeginWave(true);
    else if (this.mode === 'custom') this._customNextWave();
  }

  /* ---------------- 弹幕狂潮流程（下坠 + 无尽 + 多球） ---------------- */

  startFrenzy() {
    this._clearRunLocks();
    this._clearTransient();
    this.mode = 'frenzy';
    this.relic = null;
    this.wave = 1;   // 从第一波开始（与无尽/防线一致，避免结算显示“第 0 波”）
    this.score = 0;
    this.maxCombo = 0;
    this.lives = Math.min(FRENZY.MAX_LIVES, FRENZY.START_LIVES + this.extraLives);
    const best = this.save.data.frenzyBest || (this.save.data.frenzyBest = {});
    best.runs = (best.runs || 0) + 1;
    this.save.save();
    this._resetBattleCounters();
    const px = (this.paddle && this.paddle.x) || 240;
    this.paddle = new Paddle();
    this.paddle.x = clamp(px, PHYSICS.PADDLE_W * this.paddleMul / 2 + PHYSICS.WALL_LEFT, PHYSICS.WALL_RIGHT - PHYSICS.PADDLE_W * this.paddleMul / 2 - 0.1);
    this.paddle.setWidth(PHYSICS.PADDLE_W * this.paddleMul);
    this.paddle.targetX = this.paddle.x;
    this.balls = []; this.powerups = []; this.lasers = []; this.bricks = [];
    this.livesPerLevel = Math.max(1, this.lives);
    this.levelScore = 0; this.lostThisLevel = 0;
    this.expandUntil = this.laserUntil = this.doubleUntil = this.slowUntil = this.brakeUntil = 0;
    this.nextBallType = 'normal';
    this.feverUntil = 0; this.feverCdUntil = 0;
    this.frenzy = {
      elapsed: 0,            // 本局累计时间（驱动加速/难度，封顶）
      waveTime: 0,           // 本波已存活时间
      speed: FRENZY.SPEED_BASE,
      spawnEvery: FRENZY.SPAWN_BASE,
      tier: 0,
      spawnTimer: FRENZY.SPAWN_BASE,
      splitTimer: FRENZY.SPLIT_INTERVAL,
      spawned: 0,
      rowCounts: {}, nextRowId: 1,
      splits: 0, feverCount: 0,
      builder: new FrenzyBuilder({ tier: 0 }),
    };
    this._frenzyWarned = false;
    this.fx.clear();
    // 开局铺 START_ROWS 行
    for (let i = 0; i < FRENZY.START_ROWS; i++) this._frenzySpawnRow(100 - i * 32);
    this._spawnStuckBalls(1);
    this.level = { name: '弹幕狂潮 · 第 1 波', tip: null };
    this.state = 'playing';
    this.audio.init(); this.audio.resume(); this.audio.startMusic();
    this.on.screen?.('playing');
    this.on.toast?.('🔥 弹幕狂潮：砖块持续下坠，每 32 秒过一波；接「●●●」狂分裂，球够多进入狂热时刻！', '#ff9f43', 4200);
    this.emitHud();
  }

  /** 开始新波（过波后 / 开局） */
  _frenzyBeginWave(fromClear = false) {
    this.mode = 'frenzy';
    this.wave++;
    const f = this.frenzy;
    if (!f) return;
    // 每波小幅回血、奖励与星星
    if (this.wave > 1 && (this.wave - 1) % FRENZY.HEAL_EVERY === 0 && this.lives < FRENZY.MAX_LIVES) {
      this.lives = Math.min(FRENZY.MAX_LIVES, this.lives + 1);
      this.on.toast?.(`♥ 狂潮休整：生命 +1（${this.lives}/${FRENZY.MAX_LIVES}）`, '#7dffcf', 2000);
    }
    this.livesPerLevel = Math.max(1, this.lives);
    this.level = { name: `弹幕狂潮 · 第 ${this.wave} 波`, tip: null };
    this.feverUntil = 0; // 波间重置狂热，避免跨波连算
    this.state = 'playing';
    this.on.screen?.('playing');
    if (fromClear) {
      const bonus = Math.round((FRENZY.WAVE_BONUS(this.wave - 1) + this.lives * 70) * this.rewardMul);
      this.score += bonus; this.levelScore += bonus;
      const stars = (this.wave - 1) % FRENZY.STAR_EVERY === 0 ? Math.round((2 + this.wave / FRENZY.STAR_EVERY) * this.rewardMul) : 0;
      if (stars) this.save.addStars(stars);
      this.fx.screenFlash('#ffd166', 0.4);
      this.on.toast?.(`🔥 第 ${this.wave - 1} 波守住了！+${bonus} 分${stars ? ` · +${stars}★` : ''}`, '#ffd166', 2200);
    }
    this._frenzyWarned = false;
    this.emitHud();
  }

  /** 生成一行新砖（狂潮：无限生成，受场上行数上限约束） */
  _frenzySpawnRow(top) {
    const f = this.frenzy;
    if (!f) return;
    const aliveRows = new Set(this.bricks.filter(b => b.alive && b.rowId != null).map(b => b.rowId));
    if (aliveRows.size >= FRENZY.MAX_ROWS_ON_FIELD) return; // 难度上限：场上行数封顶
    const alive = this.bricks.filter(b => b.alive);
    const minY = alive.length ? Math.min(...alive.map(b => b.y)) : 140;
    const y = Math.min(top, minY - 30);
    const added = f.builder.buildRow(Math.max(50, y));
    const rowId = f.nextRowId++;
    f.rowCounts[rowId] = 0;
    for (const br of added) {
      br.rowId = rowId;
      br._rowCounted = true;
      if (br.type !== 'steel') { this.brickTotal++; f.rowCounts[rowId]++; }
    }
    this.bricks.push(...added);
    this.bricksLeft = this.bricks.filter(b => b.alive && b.type !== 'steel').length;
    f.spawned++;
  }

  /** 每帧：下坠 + 随时间加速/提档 + 生成新行 + 自动分裂 + 狂热判定 + 触底失败 + 过波 */
  _updateFrenzy(dt) {
    const f = this.frenzy;
    if (!f || this.state !== 'playing') return;
    f.elapsed += dt;
    f.waveTime += dt;

    // 随时间缓慢加速（全部封顶）
    f.speed = Math.min(FRENZY.SPEED_MAX, FRENZY.SPEED_BASE + f.elapsed * FRENZY.SPEED_PER_SEC);
    f.spawnEvery = Math.max(FRENZY.SPAWN_MIN, FRENZY.SPAWN_BASE - f.elapsed * FRENZY.SPAWN_PER_SEC);
    const tier = Math.min(FRENZY.TIER_MAX, Math.floor(f.elapsed / FRENZY.TIER_SECONDS));
    if (tier !== f.tier) {
      f.tier = tier;
      f.builder = new FrenzyBuilder({ tier });
      this.on.toast?.(`⬆ 狂潮升级 · 难度档 ${tier}/${FRENZY.TIER_MAX}`, '#ff6b9d', 1600);
    }
    this.ballSpeed = Math.min(FRENZY.BALL_SPEED_MAX, FRENZY.BALL_SPEED_BASE + f.elapsed * FRENZY.BALL_SPEED_PER_SEC);

    // 砖块下压（缓降力场减半），触底即失败
    const brake = this.time < this.brakeUntil ? 0.5 : 1;
    let lowest = 0;
    for (const br of this.bricks) {
      if (!br.alive) continue;
      br.y += f.speed * brake * dt;
      if (br.y + br.h / 2 > lowest) lowest = br.y + br.h / 2;
    }
    if (!this._frenzyWarned && lowest >= FRENZY.LIMIT_Y - 110) {
      this._frenzyWarned = true;
      this.on.toast?.('⚠ 砖块逼近底线！多球清场或接「⏬ 缓降力场」', '#ff5e6c', 2400);
    }
    if (lowest >= FRENZY.LIMIT_Y) {
      this.on.toast?.('🔥 狂潮失控！砖块触及底线', '#ff5e6c', 2400);
      this.fx.screenFlash('#ff2e4c', 0.7);
      this._gameOver();
      return;
    }

    // 定时生成新行
    f.spawnTimer -= dt;
    if (f.spawnTimer <= 0) {
      f.spawnTimer += f.spawnEvery;
      this._frenzySpawnRow(100);
    }

    // 自动分裂（主打多球）：球数小于上限时定时一分为二
    f.splitTimer -= dt;
    if (f.splitTimer <= 0) {
      f.splitTimer += FRENZY.SPLIT_INTERVAL;
      this._frenzyAutoSplit();
    }

    // 狂热时刻：场上球数达标且冷却结束 → 短时得分×2 + 挡板加宽
    const liveBalls = this.balls.filter(b => b.alive && !b.stuck).length;
    if (liveBalls >= FRENZY.FEVER_BALLS && this.time >= this.feverCdUntil && this.time >= this.feverUntil) {
      this._triggerFever();
    }
    // 满弹天幕：场上同时达到球数上限（含吸附球，与“满弹停刷多重弹”口径一致）
    if (this.balls.filter(b => b.alive).length >= FRENZY.SPLIT_MAX_BALLS) {
      this._unlock('frenzyFull');
    }

    // 过波：每存活 WAVE_SECONDS 秒
    if (f.waveTime >= FRENZY.WAVE_SECONDS) {
      f.waveTime -= FRENZY.WAVE_SECONDS;
      this.state = 'levelClear';
      this._frenzyWaveClear();
      return;
    }
    this.emitHud();
  }

  /** 自动分裂：把场上每颗合适的球一分为二（限总球数上限） */
  _frenzyAutoSplit() {
    const f = this.frenzy;
    const room = FRENZY.SPLIT_MAX_BALLS - this.balls.filter(b => b.alive).length;
    if (room <= 0) return;
    const src = this.balls.filter(b => b.alive && !b.stuck);
    if (!src.length) return;
    let split = 0;
    const s = this.ballSpeed;
    for (const b of src.slice(0, room)) {
      const a = Math.atan2(b.vx, -b.vy);
      const d = 0.32;
      const nb = new Ball(b.x, b.y, 0, 0, b.type, b.r);
      nb.stuck = false;
      nb.vx = Math.sin(a + d) * s; nb.vy = -Math.cos(a + d) * s;
      nb.combo = b.combo;
      this.balls.push(nb);
      split++;
    }
    f.splits += split;
    this.audio.play('powerup');
    this.fx.text(VIEW.W / 2, 200, `●●● 狂潮分裂 ×${split}`, { color: '#c9a3ff', size: 20, life: 1.2 });
    this.fx.ring(VIEW.W / 2, 220, '#c9a3ff', { maxR: 220, width: 5, life: 0.6 });
    this.on.toast?.(`●●● 狂潮分裂！场上 ${this.balls.filter(b => b.alive).length} 球`, '#c9a3ff', 1500);
    this.emitHud();
  }

  /** 狂热时刻：短时得分×2 + 挡板加宽（不降球速，保持爽快） */
  _triggerFever() {
    const d = FRENZY.FEVER_DURATION;
    this.feverUntil = this.time + d;
    this.feverCdUntil = this.time + d + FRENZY.FEVER_COOLDOWN;
    this.frenzy.feverCount++;
    this.expandUntil = Math.max(this.expandUntil, this.time + d);
    this.audio.play('win');
    this.fx.screenFlash('#c9a3ff', 0.6);
    this.fx.burst(VIEW.W / 2, 260, '#ffd166', 40, { speed: 320, life: 1.1 });
    this.fx.text(VIEW.W / 2, 230, '🔥 狂热时刻 ×2！', { color: '#ffd166', size: 26, life: 1.6 });
    this.on.toast?.(`🔥 狂热时刻！得分 ×2 持续 ${d} 秒`, '#ffd166', 2200);
    this._unlock('fever');
    this.emitHud();
  }

  /** 狂潮 / 奇点试炼 / 极限深算砖块销毁登记（复用整行清除逻辑） */
  _frenzyBrickDestroyed(br) {
    const isTrial = this.mode === 'trial';
    const isDeep = this.mode === 'deep';
    const f = isDeep ? this.deep : (isTrial ? this.trial : this.frenzy);
    if ((this.mode !== 'frenzy' && !isTrial && !isDeep) || !f || br.rowId == null || br._rowCounted === false) return;
    const counts = f.rowCounts || (f.rowCounts = {});
    if (!(br.rowId in counts)) return;
    br._rowCounted = false;
    counts[br.rowId]--;
    if (counts[br.rowId] <= 0) {
      delete counts[br.rowId];
      this._frenzyRowSwept(br.rowId);
    }
  }

  _frenzyRowSwept(rowId) {
    const isTrial = this.mode === 'trial';
    const isDeep = this.mode === 'deep';
    if (this.state !== 'playing' || !(isDeep ? this.deep : (isTrial ? this.trial : this.frenzy))) return;
    const base = isDeep ? 260 + this.wave * 60 : (isTrial ? 160 + this.wave * 40 : 90 + this.wave * 20);
    const bonus = Math.round(base * this.rewardMul * (this.time < this.feverUntil ? FRENZY.FEVER_SCORE_MUL : 1));
    this.score += bonus; this.levelScore += bonus;
    this.audio.play('win');
    this.fx.text(VIEW.W / 2, 250, `🧹 第 ${rowId} 行清空 +${bonus}`, { color: '#ffd166', size: 16, life: 1.1 });
    this.fx.ring(VIEW.W / 2, 260, isTrial ? '#7fd3ff' : '#ffd166', { maxR: 180, width: 4, life: 0.5 });
    this.emitHud();
  }

  /** 守满一波结算 */
  _frenzyWaveClear() {
    const f = this.frenzy;
    const bonus = Math.round((FRENZY.WAVE_BONUS(this.wave) + this.lives * 70) * this.rewardMul);
    this.score += bonus; this.levelScore += bonus;
    const stars = this.wave % FRENZY.STAR_EVERY === 0 ? Math.round((2 + this.wave / FRENZY.STAR_EVERY) * this.rewardMul) : 0;
    if (stars) this.save.addStars(stars);
    const best = this.save.data.frenzyBest || (this.save.data.frenzyBest = {});
    best.bestWave = Math.max(best.bestWave || 0, this.wave);
    best.bestScore = Math.max(best.bestScore || 0, this.score);
    this.save.save();
    if (this.wave >= 10) this._unlock('frenzy10');
    this.audio.play('win');
    this.fx.screenFlash('#ffd166', 0.5);
    this.fx.burst(VIEW.W / 2, 300, '#ffd166', 36, { speed: 300, life: 1.0 });
    this.emitHud();
    this.on.screen?.('frenzyWave', {
      wave: this.wave, score: this.score, bonus, stars,
      lives: this.lives, maxCombo: this.maxCombo,
      balls: this.balls.filter(b => b.alive).length,
      tier: f ? f.tier : 0, splits: f ? f.splits : 0, fever: f ? f.feverCount : 0,
    });
  }

  /* ---------------- 自定义实验室（Custom Lab） ---------------- */

  startCustom(cfg, demo = false) {
    this._clearRunLocks();
    this._clearTransient();
    const c = { ...CUSTOM_DEFAULT, ...(cfg || {}) };
    this.mode = 'custom';
    this.relic = null;
    this.wave = 1;
    this.score = 0;
    this.maxCombo = 0;
    this.lives = Math.min(9, 4 + this.extraLives);
    this.save.saveCustomConfig(c);
    this._resetBattleCounters();
    // 固定居中开局，避免沿用上一局挡板位置造成结果不可复现
    this.paddle = new Paddle();
    this.paddle.x = VIEW.W / 2;
    this.paddle.setWidth(PHYSICS.PADDLE_W * this.paddleMul);
    this.paddle.targetX = this.paddle.x;
    this.balls = []; this.powerups = []; this.lasers = []; this.bricks = [];
    this.livesPerLevel = this.lives;
    this.levelScore = 0; this.lostThisLevel = 0;
    this.expandUntil = this.laserUntil = this.doubleUntil = this.slowUntil = this.brakeUntil = 0;
    this.nextBallType = 'normal';
    this.ballSpeed = { slow: 340, normal: 430, fast: 620, extreme: 1280 }[c.speed] || 430;
    this.custom = {
      cfg: c, elapsed: 0, waveTime: 0,
      fallSpeed: { off: 0, slow: 8, normal: 16, fast: 30 }[c.fall] || 0,
      spawnTimer: 4.5, splitTimer: 2.5, spawned: 0, slowmos: 0, lastSlowAt: -99,
    };
    this.trialSlow = null;
    this.fx.clear();
    this._customBuildBricks();
    const cap = Math.min(15, Math.max(1, Number(c.balls) || 6));
    this._spawnStuckBalls(cap);
    this.level = { name: `自定义实验室 · 第 ${this.wave} 波`, tip: null };
    this.state = 'playing';
    this.audio.init(); this.audio.resume(); this.audio.startMusic();
    // 演示模式先锁定并保存玩家原配置，再应用本次自定义参数，退出后才会完整还原
    if (demo) this.on.customLock?.(true, c);
    if (this.on.customApply) this.on.customApply(c);
    this.on.screen?.('playing');
    this.on.toast?.(`⚙ 自定义生效 · ${cap} 球 · 球速 ${Math.round(this.ballSpeed)} · 道具${c.power} · 下坠${c.fall} · 轨迹${c.trail === 'on' ? '开' : '关'}`, '#7fd3ff', 2800);
    this.emitHud();
  }

  /** 按当前配置重建一波砖块（首波与「下一波」共用，避免下一波空场） */
  _customBuildBricks() {
    const c = this.custom;
    if (!c) return;
    this.bricks = [];
    if (c.cfg.fall === 'off') {
      const lb = new LevelBuilder();
      lb.rect(8, 4, 'normal', 110);
      lb.row(6, 'tough', 96, 0.5);
      this.bricks.push(...lb.bricks);
    } else {
      this._customSpawnRow(100);
      this._customSpawnRow(140);
    }
    this.brickTotal = this.bricks.filter(b => b.alive && b.type !== 'steel').length;
    this.bricksLeft = this.brickTotal;
    c.spawned = 0;
    c.spawnTimer = 4.5;
  }

  _customSpawnRow(top) {
    const c = this.custom;
    if (!c || c.cfg.fall === 'off') return;
    const alive = this.bricks.filter(b => b.alive);
    const minY = alive.length ? Math.min(...alive.map(b => b.y)) : 150;
    const y = Math.min(top, minY - 30);
    const builder = new FrenzyBuilder({ tier: Math.min(5, (this.wave - 1) % 6) });
    const added = builder.buildRow(Math.max(50, y));
    this.bricks.push(...added);
    this.brickTotal += added.filter(b => b.type !== 'steel').length;
    this.bricksLeft = this.bricks.filter(b => b.alive && b.type !== 'steel').length;
    c.spawned++;
  }

  _updateCustom(dt) {
    const c = this.custom;
    if (!c || this.state !== 'playing') return;
    c.elapsed += dt;
    c.waveTime += dt;
    if (c.fallSpeed > 0) {
      let lowest = 0;
      for (const br of this.bricks) {
        if (!br.alive) continue;
        br.y += c.fallSpeed * dt;
        if (br.y + br.h / 2 > lowest) lowest = br.y + br.h / 2;
      }
      if (lowest >= FALL.LIMIT_Y) {
        this.on.toast?.('⚙ 自定义：砖块触及底线', '#ff5e6c', 2000);
        this._gameOver();
        return;
      }
      c.spawnTimer -= dt;
      if (c.spawnTimer <= 0) { c.spawnTimer = 5; this._customSpawnRow(100); }
    }
    // 球数上限：自动补齐分裂；道具分裂与自动分裂共用同一上限
    const cap = Math.min(15, Math.max(1, Number(c.cfg.balls) || 6));
    const alive = this.balls.filter(b => b.alive);
    if (cap > 1 && alive.length < cap) {
      c.splitTimer -= dt;
      if (c.splitTimer <= 0) {
        c.splitTimer = 2.5;
        const src = alive.find(b => !b.stuck);
        if (src) {
          const a = Math.atan2(src.vx, -src.vy);
          const nb = new Ball(src.x, src.y, 0, 0, src.type, src.r);
          nb.stuck = false;
          nb.vx = Math.sin(a + 0.3) * this.ballSpeed;
          nb.vy = -Math.cos(a + 0.3) * this.ballSpeed;
          this.balls.push(nb);
        }
      }
    } else c.splitTimer = 2.5;
    this.emitHud();
  }

  _customWaveClear() {
    const bonus = 300 + this.wave * 120;
    this.score += bonus; this.levelScore += bonus;
    // 自定义对局只用于实验，不产出经典星星，避免刷星污染存档
    this.audio.play('win');
    this.fx.screenFlash('#7fd3ff', 0.5);
    this.emitHud();
    this.on.screen?.('customWave', { wave: this.wave, score: this.score, bonus, stars: 0, lives: this.lives });
  }

  _customNextWave() {
    if (this.mode !== 'custom' || !this.custom) return;
    const c = this.custom;
    this.wave++;
    this.ballSpeed = { slow: 340, normal: 430, fast: 620, extreme: 1280 }[c.cfg.speed] || 430;
    this.powerups = []; this.lasers = [];
    c.waveTime = 0; c.splitTimer = 2.5;
    this._customBuildBricks();
    this.balls = [];
    this._spawnStuckBalls(Math.min(15, Math.max(1, Number(c.cfg.balls) || 6)));
    this.level = { name: `自定义实验室 · 第 ${this.wave} 波`, tip: null };
    this.state = 'playing';
    this.on.screen?.('playing');
    this.emitHud();
  }

  /* ---------------- 奇点试炼流程（AI 专属：仅战术核心可通过） ---------------- */

  startTrial() {
    this._clearRunLocks();
    this._clearTransient();
    this.mode = 'trial';
    this.relic = null;
    this.wave = 1;
    this.score = 0;
    this.maxCombo = 0;
    this.lives = TRIAL.START_LIVES;
    const best = this.save.data.trialBest || (this.save.data.trialBest = {});
    best.runs = (best.runs || 0) + 1;
    this.save.save();
    this._resetBattleCounters();
    // AI 专属模式：固定居中开局，避免沿用上一局挡板位置造成结果不可复现
    this.paddle = new Paddle();
    this.paddle.x = VIEW.W / 2;
    this.paddle.setWidth(PHYSICS.PADDLE_W * this.paddleMul);
    this.paddle.targetX = this.paddle.x;
    this.balls = []; this.powerups = []; this.lasers = []; this.bricks = [];
    this.livesPerLevel = this.lives;
    this.levelScore = 0; this.lostThisLevel = 0;
    this.expandUntil = this.laserUntil = this.doubleUntil = this.slowUntil = this.brakeUntil = 0;
    this.nextBallType = 'normal';
    this.feverUntil = 0; this.feverCdUntil = 0;
    this.ballSpeed = TRIAL.BALL_SPEED_BASE;
    this.trial = {
      elapsed: 0, waveTime: 0, speed: TRIAL.SPEED_BASE,
      spawnEvery: TRIAL.SPAWN_BASE, spawnTimer: TRIAL.SPAWN_BASE,
      splitTimer: TRIAL.SPLIT_INTERVAL, spawned: 0, tier: 2,
      rowCounts: {}, nextRowId: 1, splits: 0,
      lost: 0, slowmos: 0, lastSlowAt: -99,
      builder: new FrenzyBuilder({ tier: 2 }),
    };
    this.trialSlow = null;
    this._trialWarned = false;
    this.fx.clear();
    for (let i = 0; i < TRIAL.START_ROWS; i++) this._trialSpawnRow(100 - i * 32);
    // 开局即多球齐射：把球以扇形向上发出，人类无法同步追踪，AI 靠多球协同规划接球
    for (let i = 0; i < TRIAL.START_BALLS; i++) {
      const spread = (i - (TRIAL.START_BALLS - 1) / 2) * 0.16;
      const b = new Ball(this.paddle.x, this.paddle.y - 16, 0, 0, 'normal', PHYSICS.BALL_RADIUS);
      b.stuck = false;
      b.vx = Math.sin(spread) * this.ballSpeed;
      b.vy = -Math.cos(spread) * this.ballSpeed;
      this.balls.push(b);
    }
    this.level = { name: `奇点试炼 · 第 ${this.wave}/${TRIAL.GOAL_WAVES} 波`, tip: null };
    this.state = 'playing';
    this.audio.init(); this.audio.resume(); this.audio.startMusic();
    this.on.trialLock?.(true); // 强制战术核心接管，禁用手操与关闭 AI
    this.on.screen?.('playing');
    this.on.toast?.('🤖 奇点协议启动：战术核心已锁定接管 · 守住 5 波完成推演认证', '#7fd3ff', 4200);
    this.emitHud();
  }

  /** 生成一行试炼砖（复用狂潮阵型池，受场上行数上限约束） */
  _trialSpawnRow(top) {
    const t = this.trial;
    if (!t) return;
    const aliveRows = new Set(this.bricks.filter(b => b.alive && b.rowId != null).map(b => b.rowId));
    if (aliveRows.size >= TRIAL.MAX_ROWS_ON_FIELD) return;
    const alive = this.bricks.filter(b => b.alive);
    const minY = alive.length ? Math.min(...alive.map(b => b.y)) : 140;
    const y = Math.min(top, minY - 30);
    const added = t.builder.buildRow(Math.max(50, y));
    const rowId = t.nextRowId++;
    t.rowCounts[rowId] = 0;
    for (const br of added) {
      br.rowId = rowId;
      br._rowCounted = true;
      if (br.type !== 'steel') { this.brickTotal++; t.rowCounts[rowId]++; }
    }
    this.bricks.push(...added);
    this.bricksLeft = this.bricks.filter(b => b.alive && b.type !== 'steel').length;
    t.spawned++;
  }

  /** 每帧：下坠加速、提档、生成新行、多球分裂、触底判负、过波 */
  _updateTrial(dt) {
    const t = this.trial;
    if (!t || this.state !== 'playing') return;
    if (this.trialSlow && this.time >= this.trialSlow.end) this.trialSlow = null;
    t.elapsed += dt;
    t.waveTime += dt;
    t.speed = Math.min(TRIAL.SPEED_MAX, TRIAL.SPEED_BASE + t.elapsed * TRIAL.SPEED_PER_SEC);
    t.spawnEvery = Math.max(TRIAL.SPAWN_MIN, TRIAL.SPAWN_BASE - t.elapsed * TRIAL.SPAWN_PER_SEC);
    const tier = Math.min(TRIAL.TIER_MAX, TRIAL.TIER_SECONDS ? (2 + Math.floor(t.elapsed / TRIAL.TIER_SECONDS)) : 2);
    if (tier !== t.tier) {
      t.tier = tier;
      t.builder = new FrenzyBuilder({ tier });
      this.on.toast?.(`⬆ 奇点压力 · 难度档 ${tier}/${TRIAL.TIER_MAX}`, '#7fd3ff', 1500);
    }
    const wantSpeed = Math.min(TRIAL.BALL_SPEED_MAX, TRIAL.BALL_SPEED_BASE + t.elapsed * TRIAL.BALL_SPEED_PER_SEC);
    if (Math.abs(wantSpeed - this.ballSpeed) > 0.5) {
      this.ballSpeed = wantSpeed;
      for (const b of this.balls) {
        if (b.alive && !b.stuck) normalizeSpeed(b, wantSpeed);
      }
    }

    let lowest = 0;
    for (const br of this.bricks) {
      if (!br.alive) continue;
      br.y += t.speed * dt;
      if (br.y + br.h / 2 > lowest) lowest = br.y + br.h / 2;
    }
    if (!this._trialWarned && lowest >= TRIAL.LIMIT_Y - 100) {
      this._trialWarned = true;
      this.on.toast?.('⚠ 奇点临界：砖块逼近失控线', '#ff5e6c', 1800);
    }
    if (lowest >= TRIAL.LIMIT_Y) {
      this.on.toast?.('🤖 推演失败：砖块触及失控线', '#ff5e6c', 2200);
      this.fx.screenFlash('#ff2e4c', 0.7);
      this._gameOver();
      return;
    }

    t.spawnTimer -= dt;
    if (t.spawnTimer <= 0) {
      t.spawnTimer += t.spawnEvery;
      this._trialSpawnRow(100);
    }
    t.splitTimer -= dt;
    if (t.splitTimer <= 0) {
      t.splitTimer += TRIAL.SPLIT_INTERVAL;
      this._trialAutoSplit();
    }

    if (t.waveTime >= TRIAL.WAVE_SECONDS) {
      t.waveTime -= TRIAL.WAVE_SECONDS;
      this.state = 'levelClear';
      this._trialWaveClear();
      return;
    }
    this.emitHud();
  }

  /** 试炼定时分裂：补齐到球数上限，保持多球高压 */
  _trialAutoSplit() {
    const t = this.trial;
    const room = TRIAL.SPLIT_MAX_BALLS - this.balls.filter(b => b.alive).length;
    if (room <= 0) return;
    const src = this.balls.filter(b => b.alive && !b.stuck);
    if (!src.length) return;
    let split = 0;
    for (const b of src.slice(0, room)) {
      const a = Math.atan2(b.vx, -b.vy);
      const nb = new Ball(b.x, b.y, 0, 0, b.type, b.r);
      nb.stuck = false;
      nb.vx = Math.sin(a + 0.3) * this.ballSpeed;
      nb.vy = -Math.cos(a + 0.3) * this.ballSpeed;
      nb.combo = b.combo;
      this.balls.push(nb);
      split++;
    }
    t.splits += split;
    this.audio.play('powerup');
    this.fx.text(VIEW.W / 2, 200, `🤖 奇点分裂 ×${split}`, { color: '#7fd3ff', size: 18, life: 1.0 });
    this.on.toast?.(`🤖 奇点分裂：场上 ${this.balls.filter(b => b.alive).length} 球`, '#7fd3ff', 1300);
  }

  /** 守满一波结算；守住最后一波即通关 */
  _trialWaveClear() {
    const t = this.trial;
    const bonus = Math.round(TRIAL.WAVE_BONUS(this.wave) * this.rewardMul);
    this.score += bonus; this.levelScore += bonus;
    const stars = this.wave % TRIAL.STAR_EVERY === 0 ? Math.round((2 + this.wave / TRIAL.STAR_EVERY) * this.rewardMul) : 0;
    if (stars) this.save.addStars(stars);
    const best = this.save.data.trialBest || (this.save.data.trialBest = {});
    best.bestWave = Math.max(best.bestWave || 0, this.wave);
    best.bestScore = Math.max(best.bestScore || 0, this.score);
    this.save.save();
    this.audio.play('win');
    this.fx.screenFlash('#7fd3ff', 0.5);
    this.fx.burst(VIEW.W / 2, 300, '#7fd3ff', 36, { speed: 300, life: 1.0 });
    this.emitHud();
    this.on.screen?.('trialWave', {
      wave: this.wave, goal: TRIAL.GOAL_WAVES, score: this.score, bonus, stars,
      lives: this.lives, maxCombo: this.maxCombo,
      balls: this.balls.filter(b => b.alive).length,
      tier: t ? t.tier : 2, splits: t ? t.splits : 0, slowmos: t ? t.slowmos : 0,
    });
  }

  /** 过波：若刚守住最后一波则认证通关，否则进入下一波 */
  _trialBeginWave(fromClear = false) {
    if (this.mode !== 'trial' || !this.trial) return;
    if (this.wave >= TRIAL.GOAL_WAVES) { this._trialVictory(); return; }
    this.wave++;
    const t = this.trial;
    if (this.wave > 1 && (this.wave - 1) % 2 === 0 && this.lives < TRIAL.START_LIVES) {
      this.lives = Math.min(TRIAL.START_LIVES, this.lives + 1);
    }
    this.livesPerLevel = Math.max(1, this.lives);
    this.level = { name: `奇点试炼 · 第 ${this.wave}/${TRIAL.GOAL_WAVES} 波`, tip: null };
    this.state = 'playing';
    this.on.screen?.('playing');
    if (fromClear) {
      this.on.toast?.(`🤖 第 ${this.wave - 1} 波推演通过 · 进入第 ${this.wave} 波`, '#7fd3ff', 2000);
    }
    this._trialWarned = false;
    this.emitHud();
  }

  /** 5 波全守住：AI 认证通关 */
  _trialVictory() {
    const t = this.trial;
    const best = this.save.data.trialBest || (this.save.data.trialBest = {});
    best.wins = (best.wins || 0) + 1;
    best.bestWave = Math.max(best.bestWave || 0, TRIAL.GOAL_WAVES);
    best.bestScore = Math.max(best.bestScore || 0, this.score);
    const rank = this.save.addTrialResult({ name: this.save.data.playerName || '弹珠侠', score: this.score, wave: TRIAL.GOAL_WAVES, date: Date.now() });
    this.save.save();
    this._unlock('trialPass');
    if (!t || t.lost === 0) this._unlock('trialAce');
    this.state = 'levelClear';
    this.audio.play('win');
    this.fx.screenFlash('#7fd3ff', 0.8);
    this.fx.burst(VIEW.W / 2, 280, '#7fd3ff', 60, { speed: 360, life: 1.4 });
    this.on.trialLock?.(false);
    this.emitHud();
    this.on.screen?.('trialWin', {
      wave: TRIAL.GOAL_WAVES, score: this.score, rank,
      lost: t ? t.lost : 0, splits: t ? t.splits : 0, maxCombo: this.maxCombo,
      slowmos: t ? t.slowmos : 0, ace: !t || t.lost === 0,
    });
  }

  /* ---------------- 极限深算流程（AI 计算极限 · 单球 · 唯一突破缝） ---------------- */

  /** 8 列网格中第 c 列的中心 x（与 LevelBuilder.pattern 一致） */
  _gridX(c) {
    const step = PHYSICS.BRICK_W + PHYSICS.BRICK_GAP;
    return (VIEW.W - (8 * step - PHYSICS.BRICK_GAP)) / 2 + PHYSICS.BRICK_W / 2 + c * step;
  }

  startDeep() {
    this._clearRunLocks();
    this._clearTransient();
    this.mode = 'deep';
    this.relic = null;
    this.wave = 1;
    this.score = 0;
    this.maxCombo = 0;
    this.lives = DEEP.START_LIVES;
    const best = this.save.data.deepBest || (this.save.data.deepBest = {});
    best.runs = (best.runs || 0) + 1;
    this.save.save();
    this._resetBattleCounters();
    // AI 专属模式：固定居中开局，避免沿用上一局挡板位置造成结果不可复现
    this.paddle = new Paddle();
    this.paddle.x = VIEW.W / 2;
    this.paddle.setWidth(PHYSICS.PADDLE_W * DEEP.PADDLE_MUL);
    this.paddle.targetX = this.paddle.x;
    this.balls = []; this.powerups = []; this.lasers = []; this.bricks = [];
    this.livesPerLevel = this.lives;
    this.levelScore = 0; this.lostThisLevel = 0;
    this.expandUntil = this.laserUntil = this.doubleUntil = this.slowUntil = this.brakeUntil = 0;
    this.nextBallType = 'normal';
    this.ballSpeed = DEEP.BALL_SPEED_BASE;
    this.deep = {
      elapsed: 0, waveTime: 0, speed: DEEP.SPEED_BASE,
      spawnEvery: DEEP.SPAWN_BASE, spawnTimer: DEEP.SPAWN_BASE,
      spawned: 0, nextGap: 0, gapCol: DEEP.GAP_COLS[0], lastKind: 'target',
      iterations: 0, slowmos: 0, lastSlowAt: -99, lost: 0,
      rowCounts: {}, nextRowId: 1,
    };
    this.trialSlow = null;
    this._deepWarned = false;
    this.fx.clear();
    // 开局：固定钢墙闸门在下、可击破目标在上——球必须穿过唯一窄缝才能打到目标砖
    this._deepSpawnRow(104, 'target');
    this._deepSpawnWall();
    this._spawnStuckBalls(1);
    this.level = { name: `极限深算 · 第 ${this.wave}/${DEEP.GOAL_WAVES} 波`, tip: null };
    this.state = 'playing';
    this.audio.init(); this.audio.resume(); this.audio.startMusic();
    this.on.deepLock?.(true);
    this.on.screen?.('playing');
    this.on.toast?.('🧮 极限深算：道具近乎为零 · 钢墙仅留唯一突破口 · 战术核心 3 杆反复推演', '#7fd3ff', 4200);
    this.emitHud();
  }

  /** 固定钢墙闸门：永远只留一处缺口，缺口位置随波次交替；钢墙不下压、不计入触底失败 */
  _deepSpawnWall() {
    const d = this.deep;
    if (!d) return;
    // 清除上一波钢墙
    for (const br of this.bricks) if (br.type === 'steel') br.alive = false;
    this.bricks = this.bricks.filter(b => b.alive);
    const gapCol = DEEP.GAP_COLS[d.nextGap % DEEP.GAP_COLS.length];
    d.nextGap++;
    d.gapCol = gapCol;
    const gapCols = new Set([gapCol, (gapCol + 1) % 8]);
    for (let c = 0; c < 8; c++) {
      if (gapCols.has(c)) continue; // 唯一突破口（2 格宽）
      const br = new Brick(this._gridX(c), DEEP.WALL_Y, 'steel');
      br.deepWall = true;
      this.bricks.push(br);
    }
    this.on.toast?.(`🧱 钢墙唯一突破口：第 ${gapCol + 1}-${gapCol + 2} 列（宽 ${(PHYSICS.BRICK_W + PHYSICS.BRICK_GAP) * 2 - PHYSICS.BRICK_GAP}px）`, '#7fd3ff', 1800);
  }

  /** 生成一行可击破目标砖（从上方持续下压，逼近失控线即失败） */
  _deepSpawnRow(top) {
    const d = this.deep;
    if (!d) return;
    const alive = this.bricks.filter(b => b.alive && b.type !== 'steel');
    const minY = alive.length ? Math.min(...alive.map(b => b.y)) : 160;
    const y = Math.min(top, minY - 34);
    const rowId = d.nextRowId++;
    d.rowCounts[rowId] = 0;
    const pool = ['normal', 'normal', 'tough', 'tough', 'hard', 'bomb', 'gold'];
    const added = [];
    for (let c = 0; c < 8; c++) {
      const type = pool[(c + d.spawned + this.wave) % pool.length];
      added.push(new Brick(this._gridX(c), y, type));
    }
    for (const br of added) {
      br.rowId = rowId;
      br._rowCounted = true;
      this.brickTotal++;
      d.rowCounts[rowId]++;
    }
    this.bricks.push(...added);
    this.bricksLeft = this.bricks.filter(b => b.alive && b.type !== 'steel').length;
    d.spawned++;
  }

  /** 记录 AI 的单帧推演次数（用于「千锤百炼」成就与慢放解说） */
  recordDeepCompute(n) {
    if (this.mode !== 'deep' || !this.deep || !n) return;
    this.deep.iterations += n;
    if (this.deep.iterations >= 2000) this._unlock('deepIter');
  }

  /** 极限深算专属超慢放 + 反复计算解说 */
  triggerDeepSlowmo(info) {
    if (this.mode !== 'deep' || this.state !== 'playing' || !this.deep) return false;
    const now = this.deep.elapsed;
    if (this.trialSlow || now - (this.deep.lastSlowAt ?? -99) < DEEP.SLOWMO_COOLDOWN) return false;
    this.deep.lastSlowAt = now;
    this.deep.slowmos++;
    this.slowUntil = Math.max(this.slowUntil, this.time + DEEP.SLOWMO_GAME_TIME);
    this.trialSlow = { start: this.time, end: this.time + DEEP.SLOWMO_GAME_TIME, info, deep: true };
    this.audio.play('powerup');
    this.fx.screenFlash('#7fd3ff', 0.35);
    this.on.toast?.(`⏱ 极限慢放 0.078× · ${info.steps[0]}`, '#7fd3ff', 2800);
    this.emitHud();
    return true;
  }

  _updateDeep(dt) {
    const d = this.deep;
    if (!d || this.state !== 'playing') return;
    if (this.trialSlow && this.time >= this.trialSlow.end) this.trialSlow = null;
    d.elapsed += dt;
    d.waveTime += dt;
    d.speed = Math.min(DEEP.SPEED_MAX, DEEP.SPEED_BASE + d.elapsed * DEEP.SPEED_PER_SEC);
    d.spawnEvery = Math.max(DEEP.SPAWN_MIN, DEEP.SPAWN_BASE - d.elapsed * DEEP.SPAWN_PER_SEC);
    const wantSpeed = Math.min(DEEP.BALL_SPEED_MAX, DEEP.BALL_SPEED_BASE + d.elapsed * DEEP.BALL_SPEED_PER_SEC);
    if (Math.abs(wantSpeed - this.ballSpeed) > 0.5) {
      this.ballSpeed = wantSpeed;
      for (const b of this.balls) if (b.alive && !b.stuck) normalizeSpeed(b, wantSpeed);
    }

    let lowest = 0;
    for (const br of this.bricks) {
      if (!br.alive || br.type === 'steel') continue; // 固定钢墙不下压、不触底
      br.y += d.speed * dt;
      if (br.y + br.h / 2 > lowest) lowest = br.y + br.h / 2;
    }
    if (!this._deepWarned && lowest >= DEEP.LIMIT_Y - 70) {
      this._deepWarned = true;
      this.on.toast?.('⚠ 钢墙逼近失控线：必须命中唯一突破口', '#ff5e6c', 1800);
    }
    if (lowest >= DEEP.LIMIT_Y) {
      this.on.toast?.('🧮 推演中断：砖块触及失控线', '#ff5e6c', 2200);
      this.fx.screenFlash('#ff2e4c', 0.7);
      this._gameOver();
      return;
    }

    d.spawnTimer -= dt;
    if (d.spawnTimer <= 0) {
      d.spawnTimer += d.spawnEvery;
      this._deepSpawnRow(100);
    }
    if (d.waveTime >= DEEP.WAVE_SECONDS) {
      d.waveTime -= DEEP.WAVE_SECONDS;
      this.state = 'levelClear';
      this._deepWaveClear();
      return;
    }
    this.emitHud();
  }

  _deepWaveClear() {
    const d = this.deep;
    const bonus = Math.round(DEEP.WAVE_BONUS(this.wave) * this.rewardMul);
    this.score += bonus; this.levelScore += bonus;
    const stars = Math.round((2 + this.wave) * this.rewardMul);
    this.save.addStars(stars);
    const best = this.save.data.deepBest || (this.save.data.deepBest = {});
    best.bestWave = Math.max(best.bestWave || 0, this.wave);
    best.bestScore = Math.max(best.bestScore || 0, this.score);
    this.save.save();
    this.audio.play('win');
    this.fx.screenFlash('#7fd3ff', 0.5);
    this.fx.burst(VIEW.W / 2, 300, '#7fd3ff', 36, { speed: 300, life: 1.0 });
    this.emitHud();
    this.on.screen?.('deepWave', {
      wave: this.wave, goal: DEEP.GOAL_WAVES, score: this.score, bonus, stars,
      lives: this.lives, maxCombo: this.maxCombo, iterations: d ? d.iterations : 0,
      slowmos: d ? d.slowmos : 0,
    });
  }

  _deepBeginWave(fromClear = false) {
    if (this.mode !== 'deep' || !this.deep) return;
    if (this.wave >= DEEP.GOAL_WAVES) { this._deepVictory(); return; }
    this.wave++;
    this.livesPerLevel = Math.max(1, this.lives);
    this.level = { name: `极限深算 · 第 ${this.wave}/${DEEP.GOAL_WAVES} 波`, tip: null };
    this._deepSpawnWall(); // 新波切换突破口位置
    this.state = 'playing';
    this.on.screen?.('playing');
    if (fromClear) this.on.toast?.(`🧮 第 ${this.wave - 1} 波推演通过 · 进入第 ${this.wave} 波`, '#7fd3ff', 2000);
    this._deepWarned = false;
    this.emitHud();
  }

  _deepVictory() {
    const d = this.deep;
    const best = this.save.data.deepBest || (this.save.data.deepBest = {});
    best.wins = (best.wins || 0) + 1;
    best.bestWave = Math.max(best.bestWave || 0, DEEP.GOAL_WAVES);
    best.bestScore = Math.max(best.bestScore || 0, this.score);
    const rank = this.save.addDeepResult({ name: this.save.data.playerName || '弹珠侠', score: this.score, wave: DEEP.GOAL_WAVES, date: Date.now() });
    this.save.save();
    this._unlock('deepPass');
    if (d && d.iterations >= 2000) this._unlock('deepIter');
    this.state = 'levelClear';
    this.audio.play('win');
    this.fx.screenFlash('#7fd3ff', 0.8);
    this.fx.burst(VIEW.W / 2, 280, '#7fd3ff', 60, { speed: 360, life: 1.4 });
    this.on.deepLock?.(false);
    this.emitHud();
    this.on.screen?.('deepWin', {
      wave: DEEP.GOAL_WAVES, score: this.score, rank,
      iterations: d ? d.iterations : 0, slowmos: d ? d.slowmos : 0,
      lost: d ? d.lost : 0,
    });
  }

  /* ---------------- 陨落防线流程 ---------------- */

  startFall() {
    this._clearRunLocks();
    this._clearTransient();
    this.mode = 'fall';
    this.relic = null;
    this.wave = 0;
    this.score = 0;
    this.maxCombo = 0;
    this.lives = Math.min(FALL.MAX_LIVES, FALL.START_LIVES + this.extraLives);
    const best = this.save.data.fallBest || (this.save.data.fallBest = {});
    best.runs = (best.runs || 0) + 1;
    this.save.save();
    this._nextFallWave();
  }

  _nextFallWave() {
    this.mode = 'fall';
    this.wave++;
    this._resetBattleCounters();
    this.level = { name: `陨落防线 · 第 ${this.wave} 波`, tip: null };
    const speed = Math.min(FALL.SPEED_MAX, FALL.SPEED_BASE + (this.wave - 1) * FALL.SPEED_STEP);
    const spawnEvery = Math.max(FALL.SPAWN_MIN, FALL.SPAWN_BASE - (this.wave - 1) * FALL.SPAWN_STEP);
    const totalRows = Math.min(5, FALL.ROWS_BASE + this.wave - 1);
    this.fall = { speed, spawnEvery, spawned: 0, totalRows, timer: spawnEvery, sweeps: 0, rowCounts: {}, builder: new FallBuilder({ wave: this.wave }) };
    this._fallWarned = false;
    this.brickTotal = 0; this.bricksLeft = 0;
    this.bricks = [];
    for (let i = 0; i < Math.min(FALL.START_ROWS, totalRows); i++) this._fallSpawnRow(110 - i * 34);

    this.livesPerLevel = Math.max(1, this.lives);
    this.ballSpeed = PHYSICS.BALL_SPEED + 90 + Math.min(90, (this.wave - 1) * 6);
    this.levelScore = 0; this.maxCombo = 0; this.lostThisLevel = 0;
    this.expandUntil = this.laserUntil = this.doubleUntil = this.slowUntil = this.brakeUntil = 0;
    this.nextBallType = 'normal';
    this.time = 0; this.laserTimer = 0;

    const px = this.paddle.x;
    this.paddle = new Paddle();
    this.paddle.x = clamp(px, PHYSICS.PADDLE_W * this.paddleMul / 2 + PHYSICS.WALL_LEFT, PHYSICS.WALL_RIGHT - PHYSICS.PADDLE_W * this.paddleMul / 2 - 0.1);
    this.paddle.setWidth(PHYSICS.PADDLE_W * this.paddleMul);
    this.paddle.targetX = this.paddle.x;
    this.balls = []; this.powerups = []; this.lasers = [];
    this._spawnStuckBalls(1);
    this.fx.clear();
    this.state = 'playing';
    this.audio.init(); this.audio.resume(); this.audio.startMusic();
    this.on.screen?.('playing');
    this.on.toast?.(`☄ 陨落防线 · 第 ${this.wave} 波：每 ${spawnEvery.toFixed(1)} 秒生成新行，砖块触及红线即失败`, '#ff9f43', 3400);
    this.emitHud();
  }

  _fallSpawnRow(top) {
    const f = this.fall;
    if (!f || f.spawned >= f.totalRows) return;
    const alive = this.bricks.filter(b => b.alive);
    const minY = alive.length ? Math.min(...alive.map(b => b.y)) : 140;
    const y = Math.min(top, minY - 32);
    const added = f.builder.buildRow(Math.max(50, y));
    const rowId = f.spawned + 1;
    if (!f.rowCounts) f.rowCounts = {};
    f.rowCounts[rowId] = 0;
    for (const br of added) {
      br.rowId = rowId;
      br._rowCounted = true;
      if (br.type !== 'steel') { this.brickTotal++; f.rowCounts[rowId]++; }
    }
    this.bricks.push(...added);
    this.bricksLeft = this.bricks.filter(b => b.alive && b.type !== 'steel').length;
    f.spawned++;
  }

  _updateFall(dt) {
    const f = this.fall;
    if (!f || this.state !== 'playing') return;
    const factor = this.time < this.brakeUntil ? 0.5 : 1;
    let lowest = 0;
    for (const br of this.bricks) {
      if (!br.alive) continue;
      br.y += f.speed * factor * dt;
      if (br.y + br.h / 2 > lowest) lowest = br.y + br.h / 2;
    }
    if (!this._fallWarned && lowest >= FALL.LIMIT_Y - 110) {
      this._fallWarned = true;
      this.on.toast?.('⚠ 砖块逼近失败线！接住「⏬ 缓降力场」可以减速', '#ff5e6c', 2600);
    }
    if (lowest >= FALL.LIMIT_Y) {
      this.on.toast?.('☄ 防线失守！砖块触及底线', '#ff5e6c', 2400);
      this.fx.screenFlash('#ff2e4c', 0.7);
      this._gameOver();
      return;
    }
    f.timer -= dt;
    if (f.timer <= 0) {
      f.timer += f.spawnEvery;
      this._fallSpawnRow(100);
      this.on.toast?.(`☄ 新砖块降临（${f.spawned}/${f.totalRows}）`, '#ffd166', 1200);
    }
    this.emitHud();
  }

  /** 统一登记防线砖块被摧毁：用于「整行清除」判定，所有销毁路径都要调用 */
  _fallBrickDestroyed(br) {
    const f = this.fall;
    if (this.mode !== 'fall' || !f || br.rowId == null || br._rowCounted === false) return;
    const counts = f.rowCounts || (f.rowCounts = {});
    if (!(br.rowId in counts)) return;
    br._rowCounted = false;
    counts[br.rowId]--;
    if (counts[br.rowId] <= 0) {
      delete counts[br.rowId];
      this._fallRowSwept(br.rowId);
    }
  }

  /** 一整行被清空：奖励、反馈与成就 */
  _fallRowSwept(rowId) {
    if (this.state !== 'playing' || !this.fall) return;
    const bonus = Math.round((120 + this.wave * 30) * this.rewardMul);
    this.score += bonus;
    this.levelScore += bonus;
    this.fall.sweeps++;
    this.audio.play('win');
    this.fx.text(VIEW.W / 2, 230, `🧹 第 ${rowId} 行清空 +${bonus}`, { color: '#ffd166', size: 16, life: 1.2 });
    this.fx.ring(VIEW.W / 2, 250, '#ffd166', { maxR: 190, width: 4, life: 0.55 });
    this.fx.screenFlash('#ffd166', 0.2);
    if (this.fall.sweeps >= 3) this._unlock('fallSweep');
    this.on.toast?.(`🧹 整行清除！本局已清空 ${this.fall.sweeps} 行`, '#ffd166', 1500);
    this.emitHud();
  }

  _fallCheckClear() {
    const f = this.fall;
    if (!f || this.state !== 'playing') return;
    if (f.spawned < f.totalRows) return;
    if (this.bricks.some(b => b.alive && b.type !== 'steel')) return;
    this._fallWaveClear();
  }

  _fallWaveClear() {
    const bonus = Math.round((FALL.WAVE_BONUS(this.wave) + this.lives * 80) * this.rewardMul);
    this.score += bonus; this.levelScore += bonus;
    const stars = this.wave % FALL.STAR_EVERY === 0 ? Math.round((2 + this.wave / FALL.STAR_EVERY) * this.rewardMul) : 0;
    if (stars) this.save.addStars(stars);
    const best = this.save.data.fallBest || (this.save.data.fallBest = {});
    best.bestWave = Math.max(best.bestWave || 0, this.wave);
    best.bestScore = Math.max(best.bestScore || 0, this.score);
    this.save.save();
    if (this.wave >= 1) this._unlock('fallClear');
    if (this.wave >= 10) this._unlock('fall10');
    this.audio.play('win');
    this.fx.screenFlash('#ffd166', 0.45);
    this.fx.burst(VIEW.W / 2, 300, '#ffd166', 32, { speed: 280, life: 0.9 });
    this.emitHud();
    this.on.screen?.('fallWave', { wave: this.wave, score: this.score, bonus, stars, lives: this.lives, maxCombo: this.maxCombo });
  }
  togglePause() {
    if (this.state === 'playing') { this.state = 'paused'; this.on.screen?.('paused'); }
    else if (this.state === 'paused') { this.state = 'playing'; this.on.screen?.('playing'); }
  }
  toMenu() {
    this._clearRunLocks();
    this._clearTransient();
    this.state = 'menu'; this.audio.stopMusic(); this.on.screen?.('menu');
  }

  /* ---------------- 裂隙远征（Rogue）战斗流程 ---------------- */

  startRogueBattle() {
    const run = this.rogue && this.rogue.run;
    if (!run) return;
    this._clearRunLocks();
    this._clearTransient();
    this.mode = 'rogue';
    this.relic = this.rogue.buildCombatMods();
    this._resetBattleCounters();

    const floor = run.floor, nodeType = run.nodeType;
    const isBoss = nodeType === 'boss';
    const affixes = isBoss ? [] : (run.affixes || []);
    this.actIndex = floor <= 5 ? 0 : floor <= 10 ? 1 : 2;
    this.affixes = affixes;
    this.affixRegen = affixes.includes('regen');
    this.affixWind = affixes.includes('wind');
    this.battleNarrow = affixes.includes('narrow') ? 0.85 : 1;

    const nodeLabel = isBoss ? '首领' : nodeType === 'elite' ? '精英' : '战斗';
    this.levelIndex = clamp(floor - 1, 0, 98);
    this.level = { name: `第 ${floor} 层 · ${nodeLabel}`, tip: null };

    const bossDef = isBoss ? (BOSSES[ROGUE.BOSS_FLOORS.indexOf(floor)] || BOSSES[0]) : null;
    const b = new RogueBuilder({ floor, nodeType, affixes, relic: this.relic, boss: bossDef });
    this.bricks = b.build().bricks;
    this.boss = this.bricks.find(x => x.isBoss) || null;
    this.brickTotal = this.bricks.filter(br => br.type !== 'steel' && !br.isBoss).length;
    this.bricksLeft = this.brickTotal;

    this.livesPerLevel = run.maxLives;
    this.lives = run.lives;
    this.score = run.score;
    this.balls = []; this.powerups = []; this.lasers = [];
    const baseSpeed = PHYSICS.BALL_SPEED + Math.min(120, (floor - 1) * ROGUE.FLOOR_SPEED) + (nodeType === 'elite' ? ROGUE.ELITE_SPEED : 0);
    this.ballSpeed = Math.min(PHYSICS.SPEED_MAX, baseSpeed * (affixes.includes('speed') ? 1.12 : 1));
    this.levelScore = 0; this.maxCombo = 0; this.lostThisLevel = 0;
    this.expandUntil = this.laserUntil = this.doubleUntil = this.slowUntil = this.brakeUntil = 0;
    this.nextBallType = 'normal';
    this.time = 0; this.laserTimer = 0;
    this.paddle = new Paddle();
    this.paddle.setWidth(PHYSICS.PADDLE_W * this.paddleMul * this.battleNarrow);
    this._spawnStuckBalls(1 + (this.relic.multi || 0) + (this.relic.mirror || 0));
    this.fx.clear();
    this.state = 'playing';
    this.audio.init(); this.audio.resume(); this.audio.startMusic();
    this.on.screen?.('playing');

    const parts = [`第 ${floor} 层 · ${nodeLabel}`];
    if (affixes.length) parts.push(affixes.map(k => `${AFFIXES[k].icon}${AFFIXES[k].name}`).join(' '));
    if (isBoss && bossDef) parts.push(`👑 ${bossDef.name} 现身！`);
    this.on.toast?.(parts.join(' · '), isBoss ? '#ffd166' : affixes.length ? '#ff9f43' : '#8fd3ff', 3200);
    this.emitHud();
  }

  _spawnStuckBalls(n = 1) {
    for (let i = 0; i < n; i++) {
      const ball = new Ball(this.paddle.x, this.paddle.y - PHYSICS.PADDLE_H / 2 - PHYSICS.BALL_RADIUS - 2, 0, 0, this.nextBallType, PHYSICS.BALL_RADIUS);
      ball.stuck = true;
      this.balls.push(ball);
    }
    this.nextBallType = 'normal';
  }

  action() {
    if (this.state !== 'playing') return;
    const stuck = this.balls.filter(b => b.stuck);
    if (stuck.length) {
    const slow = this._slowFactor();
    const n = stuck.length;
      stuck.forEach((b, i) => {
        b.stuck = false;
        b.launch(this.launchAngle + (i - (n - 1) / 2) * 0.2, this.ballSpeed * slow);
      });
      this.save.data.totalBallsFired = (this.save.data.totalBallsFired || 0) + 1;
      this.audio.play('launch');
      this.fx.addShake(2, this.shakeOn);
      return;
    }
    if (this.hasLaser && this.laserTimer <= 0) {
      this._fireLasers();
      this.laserTimer = this.mode === 'rogue' && this.relic && this.relic.infinite ? 0.42 : PHYSICS.LASER_COOLDOWN;
      this.audio.play('laser');
    }
  }

  _fireLasers() {
    const y = this.paddle.y - this.paddle.h / 2 - 10;
    this.lasers.push(new Laser(this.paddle.x - this.paddle.w / 2 + 8, y));
    this.lasers.push(new Laser(this.paddle.x + this.paddle.w / 2 - 8, y));
  }

  /* ---------------- 主循环 ---------------- */

  /** 当前时间流速倍率：奇点慢放使用专属倍率，其余模式保持原手感 */
  _slowFactor() {
    if (this.time >= this.slowUntil) return 1;
    if (this.mode === 'deep') return DEEP.SLOWMO_SCALE;
    if (this.mode === 'trial') return TRIAL.SLOWMO_SCALE;
    if (this.mode === 'custom' && this.custom) {
      const sm = this.custom.cfg.slowmo;
      return sm === 'ultra' ? DEEP.SLOWMO_SCALE : sm === 'normal' ? TRIAL.SLOWMO_SCALE : 1;
    }
    return FEEL.SLOWMO_SCALE;
  }

  /** 奇点慢放：AI 抵达人类反应极限不可达的位置时，自动放慢并展示推演过程 */
  triggerTrialSlowmo(info) {
    if (this.state !== 'playing') return false;
    const isTrial = this.mode === 'trial' && !!this.trial;
    const isCustom = this.mode === 'custom' && !!this.custom && this.custom.cfg.slowmo !== 'off';
    if (!isTrial && !isCustom) return false;
    const src = isTrial ? this.trial : this.custom;
    const now = src.elapsed; // 用累计游戏时间做冷却，慢放期间不会重复触发
    const cooldown = isTrial ? TRIAL.SLOWMO_COOLDOWN : 8;
    if (this.trialSlow || now - (src.lastSlowAt ?? -99) < cooldown) return false;
    src.lastSlowAt = now;
    src.slowmos = (src.slowmos || 0) + 1;
    const gameTime = isTrial ? TRIAL.SLOWMO_GAME_TIME
      : (this.custom.cfg.slowmo === 'ultra' ? DEEP.SLOWMO_GAME_TIME : TRIAL.SLOWMO_GAME_TIME);
    this.slowUntil = Math.max(this.slowUntil, this.time + gameTime);
    this.trialSlow = { start: this.time, end: this.time + gameTime, info, custom: isCustom };
    this.audio.play('powerup');
    this.fx.screenFlash('#7fd3ff', 0.35);
    this.on.toast?.(`⏱ ${isTrial ? '奇点慢放' : '自定义慢放'}：${info.reason}`, '#7fd3ff', 2600);
    if (isTrial && this.trial.slowmos >= 3) this._unlock('timeFold');
    this.emitHud();
    return true;
  }

  update(dtReal) {
    if (this.state !== 'playing') { this.fx.update(dtReal); return; }
    if (this.fx.hitstop > 0) { this.fx.update(dtReal); return; }

    const slow = this._slowFactor();
    const dt = dtReal * slow;
    this.time += dt;
    this.laserTimer = Math.max(0, this.laserTimer - dt);

    // 陨落防线：砖块持续下压、定时生成新行、触及底线即失败
    if (this.mode === 'fall') {
      this._updateFall(dt);
      if (this.state !== 'playing') { this.fx.update(dtReal); this.emitHud(); return; }
    }
    // 弹幕狂潮：下坠 + 随时间加速 + 自动分裂 + 狂热时刻
    if (this.mode === 'frenzy') {
      this._updateFrenzy(dt);
      if (this.state !== 'playing') { this.fx.update(dtReal); this.emitHud(); return; }
    }
    // 奇点试炼：AI 专属高压下坠 + 多球齐射
    if (this.mode === 'trial') {
      this._updateTrial(dt);
      if (this.state !== 'playing') { this.fx.update(dtReal); this.emitHud(); return; }
    }
    // 极限深算：单球 + 唯一突破缝 + 超慢慢放
    if (this.mode === 'deep') {
      this._updateDeep(dt);
      if (this.state !== 'playing') { this.fx.update(dtReal); this.emitHud(); return; }
    }
    // 自定义实验室：按玩家配置运行
    if (this.mode === 'custom') {
      this._updateCustom(dt);
      if (this.state !== 'playing') { this.fx.update(dtReal); this.emitHud(); return; }
    }

    // 挡板宽度（加宽道具 / 窄屏词缀平滑过渡）
    const wantW = PHYSICS.PADDLE_W * this.paddleMul * this.battleNarrow * (this.time < this.expandUntil ? 1.6 : 1);
    this.paddle.w += (wantW - this.paddle.w) * Math.min(1, dt * 8);

    if (this.input.mode === 'keyboard') {
      const dir = this.input.keyDir;
      this.paddle.x = clamp(this.paddle.x + dir * 470 * dt, this.paddle.w / 2 + PHYSICS.WALL_LEFT, PHYSICS.WALL_RIGHT - this.paddle.w / 2);
      this.paddle.vx = dir * 470;
    } else {
      this.paddle.update(dt, 'pointer', this.paddle.targetX);
    }
    if (this.paddle.flash > 0) this.paddle.flash = Math.max(0, this.paddle.flash - dt * 4);

    // 隐藏辅助：同一帧内先更新推演方案，再自动挡板（吸附球跟随与物理步进都使用新位置）
    if (this.assist) { this.assist.control(dt); this.assist.drivePaddle(dt); }

    // 吸附球跟随挡板（多球横向排开）
    let si = 0;
    const stuckN = this.balls.filter(b => b.stuck).length;
    for (const ball of this.balls) if (ball.stuck) {
      ball.x = this.paddle.x + (si - (stuckN - 1) / 2) * (ball.r * 2 + 6);
      ball.y = this.paddle.y - PHYSICS.PADDLE_H / 2 - ball.r - 2;
      ball.trail.length = 0;
      si++;
    }

    // 遗物「脉冲模块」：自动激光
    if (this.relic && this.relic.laserInterval) {
      this.autoLaserTimer -= dt;
      if (this.autoLaserTimer <= 0) {
        this.autoLaserTimer = this.relic.laserInterval;
        this._fireLasers();
        this.audio.play('laser');
      }
    }

    // 首领移动与召唤
    if (this.boss && this.boss.alive) this._updateBoss(dt);

    // 词缀：乱流
    if (this.affixWind) {
      this.windT += dt;
      this.windAccel = Math.sin(this.windT * 0.9) * 130;
    }
    // 词缀：再生
    if (this.affixRegen && this.regenLeft > 0 && this.bricksLeft > 0) {
      this.regenTimer -= dt;
      if (this.regenTimer <= 0) this._regenTick();
    }

    const steps = clamp(Math.ceil(dt / PHYSICS.SUBSTEP), 1, 16);
    const h = dt / steps;
    for (let s = 0; s < steps && this.state === 'playing'; s++) this._physicsStep(h);

    for (const br of this.bricks) br.update(dt);

    if (this.state === 'playing') {
      // 道具（磁力线圈：减速 + 向挡板漂移）
      const mag = this.mode === 'rogue' && this.relic ? (this.relic.magnet || 0) : 0;
      for (let i = this.powerups.length - 1; i >= 0; i--) {
        const pu = this.powerups[i];
        pu.update(dt * (1 - Math.min(0.75, 0.3 * mag)));
        if (mag) pu.x += clamp(this.paddle.x - pu.x, -1, 1) * 70 * mag * dt;
        if (!pu.alive) { this.powerups.splice(i, 1); continue; }
        if (Math.abs(pu.x - this.paddle.x) < this.paddle.w / 2 + pu.r && Math.abs(pu.y - this.paddle.y) < 22 + pu.r) {
          this._collectPowerup(pu); pu.alive = false; this.powerups.splice(i, 1);
        }
      }
      // 激光
      for (let i = this.lasers.length - 1; i >= 0; i--) {
        const ls = this.lasers[i]; ls.update(dt);
        if (!ls.alive) { this.lasers.splice(i, 1); continue; }
        for (const br of this.bricks) {
          if (!br.alive) continue;
          if (Math.abs(ls.x - br.x) < br.w / 2 && Math.abs(ls.y - br.y) < br.h / 2) {
            this._hitBrick(br, null, true); ls.alive = false; break;
          }
        }
        if (this.state !== 'playing') break;
      }
      // 掉出界外的球
      if (this.state === 'playing') {
        for (let i = this.balls.length - 1; i >= 0; i--) {
          const ball = this.balls[i];
          if (ball.y - ball.r > PHYSICS.LOSE_Y) { ball.alive = false; this.balls.splice(i, 1); }
        }
        if (this.balls.length === 0) this._loseLife();
      }
      if (this.state === 'playing' && this.mode === 'fall') this._fallCheckClear();
    }

    this.fx.update(dtReal);
    this.emitHud();
  }

  _regenTick() {
    while (this.regenPool.length) {
      const idx = Math.floor(Math.random() * this.regenPool.length);
      const b = this.regenPool.splice(idx, 1)[0];
      if (b.alive || b.isBoss || b.type === 'steel' || b.guard) continue;
      b.alive = true; b.hp = 1; b.flash = 1; this.bricksLeft++;
      this.regenLeft--;
      this.regenTimer = 7;
      this.audio.play('powerup');
      this.fx.ring(b.x, b.y, '#7dffcf', { maxR: 46, width: 3 });
      this.fx.text(b.x, b.y - 16, '再生', { color: '#7dffcf', size: 12 });
      this.on.toast?.(`♻ 再生词缀：砖块复原（剩余 ${this.regenLeft} 次）`, '#7dffcf', 1600);
      return;
    }
    this.regenTimer = 2;
  }

  _updateBoss(dt) {
    const boss = this.boss, bd = boss.bossDef || {};
    const sp = (bd.moveSpeed || 1.2) * (boss.enraged ? 1.4 : 1);
    const amp = (PHYSICS.WALL_RIGHT - PHYSICS.WALL_LEFT) / 2 - boss.w / 2 - 10;
    boss.x = VIEW.W / 2 + Math.sin(this.time * sp) * amp;
    boss.y = boss.baseY + Math.sin(this.time * sp * 0.7) * 7;
    boss.pulse = this.time;
    boss.spawnTimer -= dt;
    if (boss.spawnTimer <= 0) {
      boss.spawnTimer = (bd.spawnEvery || 9) * (boss.enraged ? 0.62 : 1);
      this._bossSpawnGuards();
    }
  }

  _bossSpawnGuards() {
    const boss = this.boss;
    if (!boss || !boss.alive) return;
    const bd = boss.bossDef || {};
    const aliveGuards = this.bricks.reduce((n, b) => n + (b.alive && b.guard ? 1 : 0), 0);
    const room = Math.max(0, (bd.maxGuards || 4) - aliveGuards);
    if (room <= 0) return;
    const n = Math.min(room, 2);
    let made = 0;
    for (let k = 0; k < n; k++) {
      for (let tries = 0; tries < 10; tries++) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const gx = clamp(boss.x + side * (boss.w / 2 + 30 + randInt(0, 2) * 58), 46, 434);
        const gy = boss.y + boss.h / 2 + 26 + randInt(0, 1) * 31;
        if (gy > 460) continue;
        if (this.bricks.some(b => b.alive && Math.abs(b.x - gx) < 50 && Math.abs(b.y - gy) < 26)) continue;
        const type = (bd.guardHp || 1) > 1 ? 'tough' : 'normal';
        const g = new Brick(gx, gy, type);
        g.guard = true;
        if (type === 'tough') g.hp = g.maxHp = bd.guardHp;
        g.flash = 1;
        this.bricks.push(g);
        this.fx.ring(gx, gy, bd.color || '#ff8a4c', { maxR: 34, width: 2 });
        made++;
        break;
      }
    }
    if (made) this.audio.play('block');
  }

  _physicsStep(h) {
    for (const ball of this.balls) {
      if (this.state !== 'playing') break;
      if (!ball.alive || ball.stuck) continue;
      ball.update(h);
      ball.x += ball.vx * h; ball.y += ball.vy * h;
      if (resolveWalls(ball)) this.audio.play('peg');

      // 贯穿 / 烈焰：记录撞击前方向，碰撞后恢复（不改变弹道）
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
          this._hitBrick(br, ball, false);
          if (this.state !== 'playing') break;
          if (isPierce || isFire) { ball.vx = preVx; ball.vy = preVy; }
          // 极限深算漏斗钢墙：从上方撞钢墙顶面时朝唯一缺口导流，避免弹珠困在上层腔体
          if (this.mode === 'deep' && br.deepWall && normal.ny === -1 && this.deep) {
            const step = PHYSICS.BRICK_W + PHYSICS.BRICK_GAP;
            const gapCenter = this._gridX(this.deep.gapCol) + step / 2;
            deflectDeepWall(ball, gapCenter, step - PHYSICS.BRICK_GAP / 2);
          }
        }
      }
      if (this.state !== 'playing') break;

      if (collidePaddle(ball, this.paddle, this.controlMul)) {
        this.paddle.flash = 1;
        ball.flightAge = 0;
        this.audio.play('bumper');
        this.fx.burst(ball.x, this.paddle.y - 8, '#7fd3ff', 6, { speed: 120, angle: -Math.PI / 2 });
        ball.combo = 0;   // 新一次飞行，连击重置
        if (ball.relicFire) { ball.relicFire = false; ball.type = 'normal'; }
        // 遗物「烈焰涂装」：每 N 次接球附加烈焰
        if (this.mode === 'rogue' && this.relic && this.relic.fireEvery) {
          this.fireCharge++;
          if (this.fireCharge >= this.relic.fireEvery) {
            this.fireCharge = 0;
            ball.type = 'fire'; ball.relicFire = true;
            this.fx.text(ball.x, ball.y - 26, '🔥 烈焰充能', { color: '#ffb347', size: 14 });
            this.audio.play('powerup');
          }
        }
      }

      if (this.affixWind) ball.vx += this.windAccel * h;
      // 反卡死：单次飞行过久（近水平来回弹）时施加向下的引导气流，保证弹珠回到挡板
      if (ball.flightAge > PHYSICS.STALL_TIME) ball.vy += PHYSICS.STALL_PUSH * h;
      const speed = this.ballSpeed * this._slowFactor();
      normalizeSpeed(ball, speed);
    }
  }

  _multiplier(ball) {
    const combo = ball ? ball.combo : 0;
    const per = this.relic && this.relic.comboPer ? this.relic.comboPer : SCORE.COMBO_PER;
    const lv = Math.min(SCORE.COMBO_MAX, 1 + Math.floor(combo / per) * SCORE.COMBO_STEP);
    const fever = this.mode === 'frenzy' && this.time < this.feverUntil ? FRENZY.FEVER_SCORE_MUL : 1;
    const trial = this.mode === 'trial' ? TRIAL.SCORE_MUL : (this.mode === 'deep' ? DEEP.SCORE_MUL : 1);
    return lv * this.comboBonus * (this.time < this.doubleUntil ? 2 : 1) * fever * trial;
  }

  _addScore(base, ball, x, y, color) {
    const gained = Math.round(base * this._multiplier(ball));
    this.score += gained; this.levelScore += gained;
    if (ball && ball.combo >= 2) this.fx.text(x, y - 10, `+${gained} ×${ball.combo}`, { color, size: 16 });
    else this.fx.text(x, y - 10, `+${gained}`, { color, size: 15 });
    return gained;
  }

  /** 击碎砖块计分（远征暴击：得分 ×3） */
  _scoreBrick(br, ball) {
    const base = br.def.score;
    const crit = this.mode === 'rogue' && this.relic && this.relic.critChance && Math.random() < this.relic.critChance;
    const gained = Math.round(base * (crit ? 3 : 1) * this._multiplier(ball));
    this.score += gained; this.levelScore += gained;
    const color = crit ? '#ffe066' : br.def.color;
    if (crit) {
      this.fx.text(br.x, br.y - 34, '暴击 ×3', { color, size: 14 });
      this.fx.ring(br.x, br.y, '#ffe066', { maxR: 46, width: 2.5 });
      this.fx.addShake(2, this.shakeOn);
    }
    if (ball && ball.combo >= 2) this.fx.text(br.x, br.y - 10, `+${gained} ×${ball.combo}`, { color, size: 16 });
    else this.fx.text(br.x, br.y - 10, `+${gained}`, { color, size: 15 });
    return gained;
  }

  _gainGold(br) {
    let g = (ROGUE.GOLD_PER_BRICK[br.type] || 3) + (br.def.gold || 0);
    if (this.relic && this.relic.bounty) g += this.relic.bounty * 10;
    g = Math.round(g);
    this.battleGold += g;
    return g;
  }

  _powerupChance() {
    if (this.mode === 'deep') return DEEP.POWER_CHANCE;
    if (this.mode === 'custom' && this.custom) {
      return { none: 0, low: 0.02, normal: 0.07, high: 0.30 }[this.custom.cfg.power] ?? 0.07;
    }
    if (this.mode === 'trial') return TRIAL.POWER_CHANCE;
    if (this.mode === 'frenzy') {
      const tier = this.frenzy ? this.frenzy.tier : 0;
      return Math.min(FRENZY.POWER_CHANCE_MAX, FRENZY.POWER_CHANCE + tier * FRENZY.POWER_CHANCE_PER_TIER);
    }
    return this.mode === 'rogue' && this.relic ? 0.07 + (this.relic.lucky || 0) * 0.12 : 0.07;
  }

  _dropPowerup(x, y, force = false) {
    if (!force && this.powerups.length >= 7) return;
    if (this.powerups.length >= 10) return;
    const isTrial = this.mode === 'trial';
    if (this.mode === 'deep') {
      this.powerups.push(new PowerUp(x, y, pick(DEEP.POWERUP_POOL)));
      return;
    }
    const allowBrake = this.mode === 'fall' || this.mode === 'frenzy';
    const ballsAlive = this.balls.filter(b => b.alive).length;
    // 满球（≥上限）时不再刷新多重弹道具：刷出来也分裂不了，只会变成无效道具；
    // 一旦掉球降到上限以下就立即恢复刷新，形成“满弹停刷、缺弹补刷”的动态平衡。
    const cap = isTrial ? TRIAL.SPLIT_MAX_BALLS : FRENZY.SPLIT_MAX_BALLS;
    const multiFull = (this.mode === 'frenzy' || isTrial) && ballsAlive >= cap;
    const pool = Object.keys(POWERUPS).filter(k => (allowBrake || k !== 'brake') && !(multiFull && k === 'multi'));
    // 狂潮 / 试炼：提高分裂/加宽等“多球向”道具权重，呼应主题
    let key = pick(pool);
    if ((this.mode === 'frenzy' || isTrial) && Math.random() < 0.5) {
      const weighted = isTrial
        ? (multiFull ? ['expand', 'extraLife'] : ['multi', 'multi', 'expand', 'extraLife'])
        : (multiFull ? ['expand', 'extraLife', 'brake'] : ['multi', 'multi', 'expand', 'extraLife', 'brake']);
      key = pick(weighted);
    }
    this.powerups.push(new PowerUp(x, y, key));
  }

  _hitBrick(br, ball, byLaser) {
    if (br.type === 'steel') {
      br.flash = 1;
      if (ball) this.audio.play('block');
      this.fx.burst(br.x, br.y, '#c7d3e0', 5, { speed: 90, shape: 'square' });
      if (ball) this.fx.addShake(FEEL.SHAKE_STEEL, this.shakeOn);
      return;
    }

    // 首领核心
    if (br.isBoss) {
      if (ball && ball.type === 'bomb' && !ball.exploded) {
        ball.exploded = true;
        this._explode(br.x, br.y, ball, 1);
        if (this.state !== 'playing') return;
        if (br.hp <= 0) { if (br.alive) this._bossDown(br, ball); return; }
        this._bossAfterDamage(br);
        return;
      }
      br.hp -= 1; br.flash = 1;
      this.audio.play('bossHit');
      this.fx.burst(br.x, br.y, '#ffb26b', 10, { speed: 190, shape: 'spark' });
      this.fx.addShake(FEEL.SHAKE_BRICK + 1, this.shakeOn);
      this.fx.text(br.x + rand(-26, 26), br.y + br.h / 2 + 10, '-1', { color: '#ffd166', size: 16 });
      this._addScore(60, ball, br.x + rand(-20, 20), br.y - br.h / 2 - 6, '#ffd166');
      if (br.hp <= 0) { this._bossDown(br, ball); return; }
      this._bossAfterDamage(br);
      return;
    }

    if (ball && ball.type === 'bomb' && !ball.exploded) {
      ball.exploded = true;
      this._explode(br.x, br.y, ball, 1);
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

    // 击碎
    br.alive = false;
    this._fallBrickDestroyed(br);
    this._frenzyBrickDestroyed(br);
    if (!br.guard) this.bricksLeft--;
    if (ball) { ball.combo++; this.maxCombo = Math.max(this.maxCombo, ball.combo); }
    this.audio.play('goal', { combo: ball ? ball.combo : 1 });
    this.fx.burst(br.x, br.y, br.def.color, 14, { speed: 200 });
    this.fx.ring(br.x, br.y, br.def.glow, { maxR: 40 });
    this.fx.addHitstop(FEEL.HITSTOP_MS / 1000);
    this.fx.addShake(FEEL.SHAKE_BRICK, this.shakeOn);
    this._scoreBrick(br, ball);

    this._unlock('first_break');
    if (ball && ball.combo === 5) this._unlock('combo5');
    if (ball && ball.combo >= 10) this._unlock('combo10');
    if (ball && ball.combo >= 15) this._unlock('combo15');

    if (this.mode === 'rogue') {
      const g = this._gainGold(br);
      if (br.type === 'gold') this.fx.text(br.x, br.y - 32, `黄金 +${g}🪙`, { color: '#ffd166', size: 13 });
      if (this.affixRegen && !br.guard && ['normal', 'tough', 'hard'].includes(br.type)) this.regenPool.push(br);
    }

    // 星星砖固定掉道具，其余按概率
    const dropChance = br.type === 'power' ? 1 : this._powerupChance();
    if (Math.random() < dropChance) this._dropPowerup(br.x, br.y, br.type === 'power');

    // 遗物结算（可能触发爆炸 / 冲击波 / 回复）
    if (this.mode === 'rogue') this._relicOnDestroy(br, ball);
    if (this.state !== 'playing') return;

    // 炸弹砖连锁
    if (br.type === 'bomb') { this._explode(br.x, br.y, ball, 1); if (this.state !== 'playing') return; }

    if (this.bricksLeft <= 0 && !(this.boss && this.boss.alive)) this._levelClear();
  }

  _bossAfterDamage(br) {
    if (br.bossDef && br.bossDef.enrageAt && !br.enraged && br.hp <= br.maxHp * br.bossDef.enrageAt) {
      br.enraged = true;
      this.audio.play('explode');
      this.fx.screenFlash('#ff2e4c', 0.45);
      this.fx.addShake(10, this.shakeOn);
      this.on.toast?.(`🔥 ${br.bossName} 狂暴了！`, '#ff5e6c', 2400);
    }
    if (Math.random() < this._powerupChance() * 0.6) this._dropPowerup(br.x, br.y + br.h / 2 + 10);
  }

  _bossDown(br, ball) {
    if (!br.alive) return;
    br.alive = false;
    this.audio.play('explode'); this.audio.play('win');
    this.fx.screenFlash('#ffd166', 0.7);
    this.fx.addShake(16, this.shakeOn);
    this.fx.addHitstop(0.09);
    for (let i = 0; i < 3; i++) this.fx.ring(br.x, br.y, '#ffd166', { maxR: 110 + i * 46, width: 6, life: 0.7 });
    this.fx.burst(br.x, br.y, '#ffd166', 46, { speed: 380, life: 0.9, shape: 'spark' });
    this._addScore(800, ball, br.x, br.y, '#ffd166');
    if (this.mode === 'rogue') {
      const g = ROGUE.BOSS_GOLD + (this.relic && this.relic.bounty ? this.relic.bounty * 10 : 0);
      this.battleGold += g;
      this.fx.text(br.x, br.y - 46, `首领击破 +${g}🪙`, { color: '#ffd166', size: 16, life: 1.5 });
    }
    for (const b of this.bricks) if (b.alive && !b.isBoss) b.alive = false;
    this.bricksLeft = 0;
    this._levelClear();
  }

  _relicOnDestroy(br, ball) {
    const R = this.relic;
    if (!R) return;
    if (R.bombEvery) {
      this.bombCounter++;
      if (this.bombCounter >= R.bombEvery) {
        this.bombCounter = 0;
        this.fx.text(br.x, br.y - 20, '💣 爆裂核心', { color: '#ff7a45', size: 12 });
        this._explode(br.x, br.y, null, 1);
        if (this.state !== 'playing') return;
      }
    }
    if (R.vampireEvery) {
      this.vampireCounter++;
      if (this.vampireCounter >= R.vampireEvery && this.vampireHeals < R.vampireMax) {
        this.vampireCounter = 0; this.vampireHeals++;
        this._rogueHeal(1);
        this.fx.text(br.x, br.y - 42, '🩸 汲取 +1 ♥', { color: '#ff8fb1', size: 14 });
        this.audio.play('powerup');
      }
    }
    if (R.stormThreshold && !this.stormUsed && ball && ball.combo >= R.stormThreshold) {
      this._storm(ball);
    }
  }

  _storm(ball) {
    if (this.state !== 'playing') return;
    this.stormUsed = true;
    this.audio.play('explode');
    this.fx.screenFlash('#ffd166', 0.72);
    this.fx.addShake(14, this.shakeOn);
    this.fx.addHitstop(0.08);
    this.fx.ring(VIEW.W / 2, 350, '#ffd166', { maxR: 430, width: 8, life: 0.8 });
    this.fx.ring(VIEW.W / 2, 350, '#ff8fb1', { maxR: 300, width: 4, life: 0.6 });
    this.fx.burst(VIEW.W / 2, 350, '#ffd166', 40, { speed: 360, life: 0.9, shape: 'spark' });
    this.on.toast?.('👑 星爆王冠：全屏冲击波！', '#ffd166', 2400);
    let n = 0;
    for (const b of this.bricks) {
      if (!b.alive || b.isBoss || b.type === 'steel' || b.hp > 1) continue;
      b.alive = false;
      this._fallBrickDestroyed(b);
      this._frenzyBrickDestroyed(b);
      if (!b.guard) this.bricksLeft--;
      n++;
      this._scoreBrick(b, ball);
      this.fx.burst(b.x, b.y, b.def.color, 8, { speed: 180 });
      if (this.mode === 'rogue') {
        const g = this._gainGold(b);
        if (b.type === 'gold') this.fx.text(b.x, b.y - 26, `+${g}🪙`, { color: '#ffd166', size: 12 });
      }
      if (b.type === 'power') this._dropPowerup(b.x, b.y, true);
    }
    if (n === 0) this.on.toast?.('冲击波扫过……但没有 1 血砖块可摧毁', '#93a9cc', 1800);
    if (this.bricksLeft <= 0 && !(this.boss && this.boss.alive)) this._levelClear();
  }

  _explode(x, y, ball, depth = 0) {
    const R = 92 * (this.relic && this.relic.supernova ? 1.5 : 1);
    this.audio.play('explode');
    this.fx.addShake(FEEL.SHAKE_EXPLODE, this.shakeOn);
    this.fx.addHitstop(0.06);
    this.fx.screenFlash('#ff5a3c', 0.55);
    this.fx.ring(x, y, '#ff7043', { maxR: R * 1.6, width: 6, life: 0.5 });
    this.fx.burst(x, y, '#ff8a4c', 28, { speed: 320, life: 0.7, shape: 'spark' });
    let killed = 0;
    const chain = [];
    for (const br of this.bricks) {
      if (!br.alive) continue;
      const d = Math.hypot(x - br.x, y - br.y);
      if (br.isBoss) {
        if (d < R + 40) {
          br.hp -= 4; br.flash = 1;
          this.audio.play('bossHit');
          this.fx.text(br.x + rand(-20, 20), br.y + br.h / 2 + 10, '-4', { color: '#ffd166', size: 18 });
          if (br.hp <= 0) { this._bossDown(br, ball); return; }
          this._bossAfterDamage(br);
        }
        continue;
      }
      if (br.type === 'steel') continue;
      if (d >= R) continue;
      br.alive = false;
      this._fallBrickDestroyed(br);
      this._frenzyBrickDestroyed(br);
      if (!br.guard) this.bricksLeft--;
      killed++;
      if (ball) ball.combo++;
      this._scoreBrick(br, ball);
      if (this.mode === 'rogue') {
        const g = this._gainGold(br);
        if (this.relic && this.relic.supernova) this.battleGold += 8;
        if (br.type === 'gold') this.fx.text(br.x, br.y - 26, `+${g}🪙`, { color: '#ffd166', size: 12 });
        if (this.affixRegen && !br.guard && ['normal', 'tough', 'hard'].includes(br.type)) this.regenPool.push(br);
      }
      if (br.type === 'power') this._dropPowerup(br.x, br.y, true);
      else if (Math.random() < this._powerupChance() * 0.6) this._dropPowerup(br.x, br.y);
      if (br.type === 'bomb' && depth < 3) chain.push(br);
    }
    if (ball) this.maxCombo = Math.max(this.maxCombo, ball.combo);
    if (killed >= 8) this._unlock('bombKill');
    for (const cb of chain) {
      if (this.state !== 'playing') break;
      this._explode(cb.x, cb.y, null, depth + 1);
    }
    if (this.state === 'playing' && this.bricksLeft <= 0 && !(this.boss && this.boss.alive)) this._levelClear();
  }

  _collectPowerup(pu) {
    const def = POWERUPS[pu.type];
    this.audio.play('powerup');
    this.fx.burst(pu.x, pu.y, def.color, 12, { speed: 150 });
    this.fx.text(pu.x, pu.y - 20, def.name, { color: def.color, size: 17 });
    this.save.data.collectedPowerups++;
    if (this.save.data.collectedPowerups >= 10) this._unlock('collector');
    const dur = s => Math.round(s * (this.relic && this.relic.timeMul ? this.relic.timeMul : 1));
    switch (pu.type) {
      case 'expand': { const d = dur(18); this.expandUntil = this.time + d; this.on.toast?.(`↔ 挡板加宽 ${d} 秒`, def.color); break; }
      case 'laser': { const d = dur(16); this.laserUntil = this.time + d; this.on.toast?.(`⚡ 激光炮启动！点击发射（${d} 秒）`, def.color); break; }
      case 'multi': {
        const src = this.balls.find(b => !b.stuck && b.alive) || this.balls.find(b => b.alive) || this.balls[0];
        // 狂潮 / 奇点试炼 / 自定义：道具分裂同样受球数上限约束，避免与自动分裂叠加导致球数失控
        const cap = this.mode === 'trial' ? TRIAL.SPLIT_MAX_BALLS
          : this.mode === 'frenzy' ? FRENZY.SPLIT_MAX_BALLS
          : (this.mode === 'custom' && this.custom ? Math.min(15, Math.max(1, Number(this.custom.cfg.balls) || 6)) : 2);
        const room = (this.mode === 'frenzy' || this.mode === 'trial' || this.mode === 'custom')
          ? Math.max(0, cap - this.balls.filter(b => b.alive).length) : 2;
        let made = 0;
        if (src && room > 0) {
          if (src.stuck) {
            // 吸附阶段拾取：变成待发射的多颗弹珠，随挡板排开、一起发射
            for (const d of [-1, 1]) {
              if (made >= room) break;
              const nb = new Ball(src.x, src.y, 0, 0, src.type, src.r);
              nb.stuck = true;
              this.balls.push(nb); made++;
            }
          } else {
            const s = this.ballSpeed;
            const a = Math.atan2(src.vx, -src.vy);
            for (const d of [-0.28, 0.28]) {
              if (made >= room) break;
              const nb = new Ball(src.x, src.y, 0, 0, src.type, src.r);
              nb.stuck = false;
              nb.vx = Math.sin(a + d) * s; nb.vy = -Math.cos(a + d) * s;
              this.balls.push(nb); made++;
            }
          }
        }
        this.on.toast?.(made ? '●●● 多重弹！' : '●●● 弹幕已满！', def.color); break;
      }
      case 'slow': { const d = dur(8); this.slowUntil = this.time + d; this.on.toast?.(`◷ 慢动作 ${d} 秒`, def.color); break; }
      case 'extraLife': this._rogueHeal(1); this.on.toast?.('♥ 额外生命 +1', def.color); break;
      case 'double': { const d = dur(12); this.doubleUntil = this.time + d; this.on.toast?.(`×2 双倍积分 ${d} 秒！`, def.color); break; }
      case 'fire':
        this.nextBallType = 'fire';
        for (const b of this.balls) if (!b.stuck) b.type = 'fire';
        this.on.toast?.('★ 烈焰弹装填！', def.color); break;
      case 'brake': {
        const d = dur(8);
        this.brakeUntil = this.time + d;
        this._fallWarned = false;
        this.on.toast?.(`⏬ 缓降力场：砖块下压减半 ${d} 秒`, def.color);
        break;
      }
    }
    this.save.save();
  }

  _rogueHeal(n) {
    const run = this.mode === 'rogue' && this.rogue && this.rogue.run;
    if (run) {
      const cap = Math.max(1, run.maxLives || 9);
      run.lives = Math.min(cap, run.lives + n);
      this.lives = run.lives;
    } else {
      this.lives = Math.min(Math.max(1, this.livesPerLevel), this.lives + n);
    }
  }

  _loseLife() {
    if (this.state !== 'playing') return;
    // 隐藏辅助：无敌——弹珠掉落不扣生命，直接补发一颗
    if (this.assist && this.assist.god) {
      this.nextBallType = 'normal';
      this._spawnStuckBalls(1);
      this.audio.play('shield');
      this.fx.text(this.paddle.x, this.paddle.y - 50, '🛡 无敌', { color: '#7fd3ff', size: 15 });
      this.emitHud();
      return;
    }
    if (this.mode === 'rogue') { this._rogueLoseLife(); return; }
    this.lives--;
    this.lostThisLevel++;
    this.audio.play('lose');
    this.fx.addShake(FEEL.SHAKE_LOSE, this.shakeOn);
    this.fx.screenFlash('#ff5e6c', 0.4);
    if (this.lives > 0) {
      if (this.mode === 'trial' && this.trial) this.trial.lost++;
      this.on.toast?.(`弹珠掉落！剩余 ${this.lives} 条生命`, '#ff8fb1');
      this.nextBallType = 'normal';
      // 狂潮 / 试炼主打多球：掉命后至少补 2 颗，保持火力与爽感
      this._spawnStuckBalls(this.mode === 'frenzy' || this.mode === 'trial' ? 2 : 1);
    } else {
      this._gameOver();
    }
    this.emitHud();
  }

  _rogueLoseLife() {
    const run = this.rogue && this.rogue.run;
    if (!run) { this._gameOver(); return; }
    const ballCount = 1 + (this.relic.multi || 0) + (this.relic.mirror || 0);

    // 隐藏辅助：无敌
    if (this.assist && this.assist.god) {
      this._spawnStuckBalls(ballCount);
      this.audio.play('shield');
      this.fx.text(this.paddle.x, this.paddle.y - 50, '🛡 无敌', { color: '#7fd3ff', size: 15 });
      this.emitHud();
      return;
    }

    // 遗物「相位护盾」
    if (this.battleShield > 0) {
      this.battleShield--;
      this.audio.play('shield');
      this.fx.ring(this.paddle.x, this.paddle.y - 20, '#7fd3ff', { maxR: 90, width: 5, life: 0.5 });
      this.fx.text(this.paddle.x, this.paddle.y - 60, '🛡 护盾抵挡！', { color: '#7fd3ff', size: 16 });
      this.on.toast?.(`🛡 相位护盾抵挡了这次掉落（剩余 ${this.battleShield} 次）`, '#7fd3ff', 1800);
      this._spawnStuckBalls(ballCount);
      this.emitHud();
      return;
    }

    run.lives--;
    this.lives = run.lives;
    this.lostThisLevel++;
    this.audio.play('lose');
    this.fx.addShake(FEEL.SHAKE_LOSE, this.shakeOn);
    this.fx.screenFlash('#ff5e6c', 0.4);

    if (run.lives > 0) {
      this.on.toast?.(`弹珠掉落！剩余 ${run.lives} 条生命`, '#ff8fb1');
      this.nextBallType = 'normal';
      this._spawnStuckBalls(ballCount);
      this.emitHud();
      return;
    }

    // 遗物「不死鸟之羽」
    if (this.relic && this.relic.phoenix && !run.phoenixUsed) {
      run.phoenixUsed = true;
      run.lives = 2; this.lives = 2;
      this.audio.play('win');
      this.fx.screenFlash('#ffd166', 0.7);
      this.fx.ring(this.paddle.x, this.paddle.y - 30, '#ffd166', { maxR: 160, width: 6, life: 0.8 });
      this.on.toast?.('🪶 不死鸟之羽：浴火重生！生命回复至 2', '#ffd166', 3200);
      this._spawnStuckBalls(ballCount);
      this.emitHud();
      return;
    }
    // 星尘祭坛「星尘祝福」
    if (this.rogue.useMetaRevive()) {
      this._spawnStuckBalls(ballCount);
      this.emitHud();
      return;
    }
    this._gameOver();
  }

  _levelClear() {
    if (this.state !== 'playing') return;
    if (this.mode === 'custom') {
      // 无论是否下坠，清空当前砖块即过波；「下一波」会按当前配置重建砖阵
      this.state = 'levelClear';
      this._customWaveClear();
      return;
    }
    if (this.mode === 'deep') {
      if (this.deep) {
        this.deep.spawnTimer = Math.min(this.deep.spawnTimer, 0.3);
        this.on.toast?.('🧮 目标清空！下一道钢墙即将降临', '#7fd3ff', 1200);
      }
      return;
    }
    if (this.mode === 'trial') {
      // 奇点试炼：清空砖块不算过关，立即催生新行；过波只看存活时间
      if (this.trial) {
        this.trial.spawnTimer = Math.min(this.trial.spawnTimer, 0.3);
        this.on.toast?.('🤖 清场！下一行砖块马上降临', '#7fd3ff', 1200);
      }
      return;
    }
    if (this.mode === 'frenzy') {
      // 弹幕狂潮：清空当前砖块不算过关，立即催生新行，过波只看存活时间
      if (this.frenzy) {
        this.frenzy.spawnTimer = Math.min(this.frenzy.spawnTimer, 0.35);
        this.on.toast?.('🔥 清场！下一波砖块马上降临', '#7dffcf', 1200);
      }
      return;
    }
    if (this.mode === 'fall') {
      // 陨落防线：提前清空当前砖块不算过关，继续等待后续行生成
      if (this.fall && this.fall.spawned >= this.fall.totalRows) {
        this.state = 'levelClear';
        this._fallWaveClear();
      } else if (this.fall) {
        this.fall.timer = Math.min(this.fall.timer, 0.8);
        this.on.toast?.('☄ 砖块清空，下一行即将降临', '#7dffcf', 1400);
      }
      return;
    }
    this.state = 'levelClear';
    if (this.mode === 'rogue') { this._rogueClear(); return; }
    if (this.mode === 'endless') { this._endlessClear(); return; }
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
    if (this.levelIndex >= 7) this._unlock('clear8');
    if (this.levelIndex >= 10) this._unlock('spiral');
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

  _endlessClear() {
    const bonus = Math.round((ENDLESS.WAVE_BONUS(this.wave) + this.lives * ENDLESS.LIFE_BONUS) * this.rewardMul);
    this.score += bonus; this.levelScore += bonus;
    const stars = this.wave % ENDLESS.STAR_EVERY === 0 ? Math.round((2 + this.wave / ENDLESS.STAR_EVERY) * this.rewardMul) : 0;
    if (stars) this.save.addStars(stars);
    const best = this.save.data.endlessBest || (this.save.data.endlessBest = {});
    best.bestWave = Math.max(best.bestWave || 0, this.wave);
    best.bestScore = Math.max(best.bestScore || 0, this.score);
    this.save.save();
    if (this.wave >= 10) this._unlock('endless10');
    if (this.wave >= 20) this._unlock('endless20');
    this.audio.play('win');
    this.fx.screenFlash('#ffd166', 0.5);
    this.fx.burst(VIEW.W / 2, 300, '#ffd166', 36, { speed: 300, life: 1.0 });
    this.emitHud();
    this.on.screen?.('endlessWave', {
      wave: this.wave, score: this.score, bonus, stars,
      lives: this.lives, maxCombo: this.maxCombo,
      isBoss: this.wave % ENDLESS.BOSS_EVERY === 0,
    });
  }

  _rogueClear() {
    const run = this.rogue && this.rogue.run;
    if (!run) return;
    this.audio.play('win');
    this.fx.screenFlash('#ffd166', 0.5);
    this.fx.burst(VIEW.W / 2, 300, '#ffd166', 32, { speed: 300, life: 1.0 });
    const isBoss = run.nodeType === 'boss';
    const clearGold = isBoss ? ROGUE.BOSS_GOLD : (ROGUE.CLEAR_GOLD(run.floor) + (run.nodeType === 'elite' ? 35 : 0));
    const bonus = clearGold + this.lives * 15;
    run.score = this.score + bonus;
    run.lives = this.lives;
    this.score = run.score;
    this.on.rogueClear?.({
      nodeType: run.nodeType, floor: run.floor, isBoss,
      score: run.score, bonus, battleGold: this.battleGold + bonus,
      maxCombo: this.maxCombo, lives: run.lives,
    });
  }

  _gameOver() {
    this.state = 'gameOver';
    this.audio.play('lose');
    if (this.mode === 'rogue') { this.on.rogueDefeat?.(); return; }
    if (this.mode === 'custom') {
      this.on.customLock?.(false);
      this.on.screen?.('customOver', { wave: this.wave, score: this.score, cfg: this.custom ? this.custom.cfg : null });
      return;
    }
    if (this.mode === 'endless') {
      const rank = this.save.addEndlessResult({ name: this.save.data.playerName || '弹珠侠', score: this.score, wave: this.wave, date: Date.now() });
      this.on.screen?.('endlessOver', { wave: this.wave, score: this.score, bricksLeft: this.bricksLeft, rank });
      return;
    }
    if (this.mode === 'fall') {
      const rank = this.save.addFallResult({ name: this.save.data.playerName || '弹珠侠', score: this.score, wave: this.wave, date: Date.now() });
      this.on.screen?.('fallOver', { wave: this.wave, score: this.score, bricksLeft: this.bricksLeft, rank });
      return;
    }
    if (this.mode === 'frenzy') {
      const rank = this.save.addFrenzyResult({ name: this.save.data.playerName || '弹珠侠', score: this.score, wave: this.wave, date: Date.now() });
      this.on.screen?.('frenzyOver', { wave: this.wave, score: this.score, bricksLeft: this.bricksLeft, rank,
        tier: this.frenzy ? this.frenzy.tier : 0, splits: this.frenzy ? this.frenzy.splits : 0 });
      return;
    }
    if (this.mode === 'trial') {
      const rank = this.save.addTrialResult({ name: this.save.data.playerName || '弹珠侠', score: this.score, wave: this.wave, date: Date.now() });
      this.on.trialLock?.(false);
      this.on.screen?.('trialOver', { wave: this.wave, goal: TRIAL.GOAL_WAVES, score: this.score, rank,
        lost: this.trial ? this.trial.lost : 0, splits: this.trial ? this.trial.splits : 0,
        slowmos: this.trial ? this.trial.slowmos : 0 });
      return;
    }
    if (this.mode === 'deep') {
      const rank = this.save.addDeepResult({ name: this.save.data.playerName || '弹珠侠', score: this.score, wave: this.wave, date: Date.now() });
      this.on.deepLock?.(false);
      this.on.screen?.('deepOver', { wave: this.wave, goal: DEEP.GOAL_WAVES, score: this.score, rank,
        iterations: this.deep ? this.deep.iterations : 0, slowmos: this.deep ? this.deep.slowmos : 0 });
      return;
    }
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
    const combo = this.balls.reduce((m, b) => (!b.stuck && b.combo > m ? b.combo : m), 0);
    const d = {
      mode: this.mode,
      endless: this.mode === 'endless', fall: this.mode === 'fall', frenzy: this.mode === 'frenzy',
      trial: this.mode === 'trial', trialGoal: TRIAL.GOAL_WAVES, wave: this.wave,
      deep: this.mode === 'deep', deepGoal: DEEP.GOAL_WAVES,
      custom: this.mode === 'custom', customCfg: this.custom ? this.custom.cfg : null,
      gapCol: this.deep ? this.deep.gapCol : -1, iterations: this.deep ? this.deep.iterations : 0,
      slowmo: this.trialSlow ? Math.max(0, this.trialSlow.end - this.time) : 0,
      slowmos: this.trial ? this.trial.slowmos : (this.deep ? this.deep.slowmos : 0),
      fallLimit: this.mode === 'deep' ? DEEP.LIMIT_Y : (this.mode === 'trial' ? TRIAL.LIMIT_Y : (this.mode === 'frenzy' ? FRENZY.LIMIT_Y : FALL.LIMIT_Y)),
      fallRows: this.fall ? `${this.fall.spawned}/${this.fall.totalRows}` : '',
      ballCount: this.balls.filter(b => b.alive).length,
      fever: Math.max(0, this.feverUntil - this.time),
      tier: this.mode === 'trial' ? (this.trial ? this.trial.tier : 2) : (this.frenzy ? this.frenzy.tier : 0),
      fallSpeed: this.mode === 'custom' ? (this.custom ? this.custom.fallSpeed : 0) : (this.mode === 'deep' ? (this.deep ? this.deep.speed : 0) : (this.mode === 'trial' ? (this.trial ? this.trial.speed : 0) : (this.frenzy ? this.frenzy.speed : (this.fall ? this.fall.speed : 0)))),
      waveProgress: this.mode === 'deep' ? (this.deep ? clamp(this.deep.waveTime / DEEP.WAVE_SECONDS, 0, 1) : 0)
        : (this.mode === 'trial' ? (this.trial ? clamp(this.trial.waveTime / TRIAL.WAVE_SECONDS, 0, 1) : 0)
          : (this.frenzy ? clamp(this.frenzy.waveTime / FRENZY.WAVE_SECONDS, 0, 1) : 0)),
      level: this.levelIndex + 1, levelName: this.level?.name || '',
      score: this.score, lives: this.lives, livesTotal: this.livesPerLevel,
      bricksLeft: this.bricksLeft, brickTotal: this.brickTotal, combo,
      double: Math.max(0, this.doubleUntil - this.time),
      slow: Math.max(0, this.slowUntil - this.time),
      brake: Math.max(0, this.brakeUntil - this.time),
      laser: Math.max(0, this.laserUntil - this.time),
      laserPerm: !!(this.mode === 'rogue' && this.relic && this.relic.infinite),
      expand: Math.max(0, this.expandUntil - this.time),
      shieldLeft: this.mode === 'rogue' ? this.battleShield : 0,
      stuck: this.balls.some(b => b.stuck),
      affixes: this.affixes || [],
      relics: [],
      boss: null,
      floor: 0, floorMax: ROGUE.FLOORS, gold: 0, nodeType: 'battle',
    };
    if (this.mode === 'rogue' && this.rogue && this.rogue.run) {
      const run = this.rogue.run;
      d.floor = run.floor; d.floorMax = run.floorMax; d.nodeType = run.nodeType;
      d.gold = run.gold + this.battleGold;
      d.relics = run.relics;
    }
    if ((this.mode === 'rogue' || this.mode === 'endless') && this.boss && this.boss.alive) {
      d.boss = { name: this.boss.bossName, hp: Math.max(0, this.boss.hp), maxHp: this.boss.maxHp, enraged: !!this.boss.enraged };
    }
    this.on.hud?.(d);
  }

  /* ---------------- 渲染 ---------------- */

  render(ctx) {
    const W = VIEW.W, H = VIEW.H;
    const pal = this.mode === 'rogue'
      ? (ROGUE_ACTS[this.actIndex] || ROGUE_ACTS[0])
      : (this.mode === 'endless' && this.boss && this.boss.alive ? ROGUE_ACTS[2] : null);
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, pal ? pal.bg[0] : '#0b1430');
    bg.addColorStop(0.6, pal ? pal.bg[1] : '#101d3f');
    bg.addColorStop(1, pal ? pal.bg[2] : '#0a1024');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    for (const s of this.stars) {
      ctx.globalAlpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(this.time * s.s + s.p));
      ctx.fillStyle = '#bcd6ff';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.save();
    ctx.translate(this.fx.shakeX, this.fx.shakeY);
    ctx.fillStyle = pal ? 'rgba(140,150,220,0.16)' : 'rgba(90,130,200,0.16)';
    ctx.fillRect(0, 0, PHYSICS.WALL_LEFT, H);
    ctx.fillRect(PHYSICS.WALL_RIGHT, 0, W - PHYSICS.WALL_RIGHT, H);
    ctx.fillRect(0, 0, W, PHYSICS.WALL_TOP);
    ctx.strokeStyle = pal ? pal.wall : 'rgba(120,170,255,0.4)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(PHYSICS.WALL_LEFT, 0); ctx.lineTo(PHYSICS.WALL_LEFT, H);
    ctx.moveTo(PHYSICS.WALL_RIGHT, 0); ctx.lineTo(PHYSICS.WALL_RIGHT, H);
    ctx.moveTo(0, PHYSICS.WALL_TOP); ctx.lineTo(W, PHYSICS.WALL_TOP);
    ctx.stroke();

    // 词缀「乱流」方向提示
    if (this.affixWind) {
      const a = Math.min(1, Math.abs(this.windAccel) / 60);
      ctx.save();
      ctx.globalAlpha = 0.2 + a * 0.65;
      ctx.fillStyle = '#c9a3ff'; ctx.font = 'bold 20px system-ui';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const arrow = this.windAccel >= 0 ? '»»»' : '«««';
      ctx.fillText(arrow, W / 2, 62);
      ctx.restore();
    }

    // 陨落防线 / 弹幕狂潮 / 奇点试炼 / 极限深算：底部危险线，越接近越醒目
    if (this.mode === 'fall' || this.mode === 'frenzy' || this.mode === 'trial' || this.mode === 'deep'
      || (this.mode === 'custom' && this.custom && this.custom.fallSpeed > 0)) {
      const isCu = this.mode === 'custom';
      const isDp = this.mode === 'deep';
      const isTr = this.mode === 'trial';
      const isFr = this.mode === 'frenzy';
      const limitY = isDp ? DEEP.LIMIT_Y : (isTr ? TRIAL.LIMIT_Y : (isFr ? FRENZY.LIMIT_Y : FALL.LIMIT_Y));
      const warnY = isDp ? DEEP.WARN_Y : (isTr ? TRIAL.WARN_Y : (isFr ? FRENZY.WARN_Y : FALL.WARN_Y));
      let lowest = 0;
      for (const br of this.bricks) if (br.alive) lowest = Math.max(lowest, br.y + br.h / 2);
      const danger = clamp((lowest - warnY) / (limitY - warnY), 0, 1);
      ctx.save();
      ctx.globalAlpha = 0.35 + danger * (0.45 + 0.2 * Math.sin(this.time * 6));
      ctx.strokeStyle = danger > 0.75 ? '#ff4b6b' : '#ff9f43';
      ctx.lineWidth = 2 + danger * 2;
      ctx.setLineDash([12, 8]);
      ctx.beginPath(); ctx.moveTo(PHYSICS.WALL_LEFT, limitY); ctx.lineTo(PHYSICS.WALL_RIGHT, limitY); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = ctx.strokeStyle; ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'right'; ctx.fillText(isDp ? '🧮 深算失控线' : (isCu ? '⚙ 自定义底线' : (isTr ? '🤖 奇点失控线' : (isFr ? '🔥 失控线' : '☄ 失败线'))), PHYSICS.WALL_RIGHT - 6, limitY - 8);
      if (this.time < this.brakeUntil) {
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = '#9ad9ff'; ctx.font = 'bold 13px system-ui';
        ctx.textAlign = 'left'; ctx.fillText(`⏬ 缓降力场 ${Math.ceil(this.brakeUntil - this.time)}s`, PHYSICS.WALL_LEFT + 8, limitY - 8);
      }
      const w = PHYSICS.WALL_RIGHT - PHYSICS.WALL_LEFT;
      if (!isFr && this.fall && this.fall.spawned < this.fall.totalRows) {
        // 防线：下一行生成倒计时
        const p = clamp(1 - this.fall.timer / this.fall.spawnEvery, 0, 1);
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(PHYSICS.WALL_LEFT, limitY + 12, w, 5);
        ctx.fillStyle = '#ffd166';
        ctx.fillRect(PHYSICS.WALL_LEFT, limitY + 12, w * p, 5);
        ctx.font = '10px system-ui'; ctx.fillStyle = '#93a9cc';
        ctx.textAlign = 'right'; ctx.fillText(`下一行 ${Math.ceil(this.fall.timer)}s`, PHYSICS.WALL_RIGHT - 6, limitY + 27);
      } else if (isFr && this.frenzy) {
        // 狂潮：过波进度条 + 下压速度刻度
        const p = clamp(this.frenzy.waveTime / FRENZY.WAVE_SECONDS, 0, 1);
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(PHYSICS.WALL_LEFT, limitY + 12, w, 5);
        const grad = ctx.createLinearGradient(PHYSICS.WALL_LEFT, 0, PHYSICS.WALL_RIGHT, 0);
        grad.addColorStop(0, '#7dffcf'); grad.addColorStop(1, '#ffd166');
        ctx.fillStyle = grad;
        ctx.fillRect(PHYSICS.WALL_LEFT, limitY + 12, w * p, 5);
        ctx.font = '10px system-ui'; ctx.fillStyle = '#93a9cc';
        ctx.textAlign = 'right'; ctx.fillText(`下一波 ${Math.ceil(FRENZY.WAVE_SECONDS - this.frenzy.waveTime)}s · 下压 ${this.frenzy.speed.toFixed(0)}px/s`, PHYSICS.WALL_RIGHT - 6, limitY + 27);
      } else if (isTr && this.trial) {
        // 奇点试炼：过波进度条 + 下压速度 + 球速刻度
        const p = clamp(this.trial.waveTime / TRIAL.WAVE_SECONDS, 0, 1);
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(PHYSICS.WALL_LEFT, limitY + 12, w, 5);
        const grad = ctx.createLinearGradient(PHYSICS.WALL_LEFT, 0, PHYSICS.WALL_RIGHT, 0);
        grad.addColorStop(0, '#7fd3ff'); grad.addColorStop(1, '#c9a3ff');
        ctx.fillStyle = grad;
        ctx.fillRect(PHYSICS.WALL_LEFT, limitY + 12, w * p, 5);
        ctx.font = '10px system-ui'; ctx.fillStyle = '#93a9cc';
        ctx.textAlign = 'right'; ctx.fillText(`第 ${this.wave}/${TRIAL.GOAL_WAVES} 波 ${Math.ceil(TRIAL.WAVE_SECONDS - this.trial.waveTime)}s · 下压 ${this.trial.speed.toFixed(0)}px/s · 球速 ${this.ballSpeed.toFixed(0)}`, PHYSICS.WALL_RIGHT - 6, limitY + 27);
      } else if (isDp && this.deep) {
        const p = clamp(this.deep.waveTime / DEEP.WAVE_SECONDS, 0, 1);
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(PHYSICS.WALL_LEFT, limitY + 12, w, 5);
        ctx.fillStyle = '#7fd3ff';
        ctx.fillRect(PHYSICS.WALL_LEFT, limitY + 12, w * p, 5);
        ctx.font = '10px system-ui'; ctx.fillStyle = '#93a9cc';
        ctx.textAlign = 'right'; ctx.fillText(`第 ${this.wave}/${DEEP.GOAL_WAVES} 波 · 球速 ${this.ballSpeed.toFixed(0)} · 推演 ${this.deep.iterations} 次`, PHYSICS.WALL_RIGHT - 6, limitY + 27);
      }
      ctx.restore();
    }
    // 极限深算：高亮钢墙唯一突破口
    if (this.mode === 'deep' && this.deep) {
      const gapX = this._gridX(this.deep.gapCol) + (PHYSICS.BRICK_W + PHYSICS.BRICK_GAP) / 2;
      const gapW = (PHYSICS.BRICK_W + PHYSICS.BRICK_GAP) * 2 - PHYSICS.BRICK_GAP;
      ctx.save();
      ctx.globalAlpha = 0.18 + 0.1 * Math.sin(this.time * 5);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(gapX - gapW / 2 + 2, PHYSICS.WALL_TOP, gapW - 4, DEEP.WALL_Y - PHYSICS.WALL_TOP);
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 6]);
      ctx.beginPath(); ctx.moveTo(gapX, PHYSICS.WALL_TOP + 50); ctx.lineTo(gapX, DEEP.WALL_Y - 12); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = 'bold 10px system-ui'; ctx.fillStyle = '#ffd166'; ctx.textAlign = 'center';
      ctx.fillText('▼ 唯一突破口', gapX, PHYSICS.WALL_TOP + 46);
      ctx.restore();
    }
    // 狂热时刻：画面顶部脉动光带 + 球数提示
    if (this.mode === 'frenzy' && this.time < this.feverUntil) {
      ctx.save();
      const pulse = 0.25 + 0.2 * Math.sin(this.time * 8);
      ctx.globalAlpha = pulse;
      const g2 = ctx.createLinearGradient(0, PHYSICS.WALL_TOP, 0, PHYSICS.WALL_TOP + 70);
      g2.addColorStop(0, '#c9a3ff'); g2.addColorStop(1, 'rgba(201,163,255,0)');
      ctx.fillStyle = g2; ctx.fillRect(0, PHYSICS.WALL_TOP, W, 70);
      ctx.restore();
    }

    for (const br of this.bricks) br.draw(ctx);
    for (const pu of this.powerups) pu.draw(ctx);
    for (const ls of this.lasers) ls.draw(ctx);
    this.paddle.draw(ctx, this.hasLaser);
    for (const b of this.balls) b.draw(ctx);

    // 奇点 / 极限慢放：人类可达范围 vs AI 实际落位 + 反复计算过程与逐条推演解说
    if ((this.mode === 'trial' || this.mode === 'deep'
      || (this.mode === 'custom' && this.custom && this.custom.cfg.commentary === 'on')) && this.trialSlow) {
      const sl = this.trialSlow, info = sl.info || {};
      const isDeep = !!(sl.deep || this.mode === 'deep');
      const prog = clamp((this.time - sl.start) / Math.max(0.01, sl.end - sl.start), 0, 1);
      const disp = (this.save && this.save.data && this.save.data.display) || {};
      const showRedline = disp.redline !== false;
      const showCommentary = disp.commentary !== false;
      const showEngine = disp.engine !== false;
      const reach = clamp(info.humanReach ?? 0, 0, VIEW.W / 2);
      const px = this.paddle.x;
      const aiX = clamp(info.aiX ?? px, PHYSICS.WALL_LEFT + 20, PHYSICS.WALL_RIGHT - 20);
      ctx.save();
      // 慢放边框
      ctx.strokeStyle = '#7fd3ff'; ctx.lineWidth = 2; ctx.globalAlpha = 0.75;
      ctx.strokeRect(3, 3, VIEW.W - 6, VIEW.H - 6);
      if (showRedline) {
        // 人类可达区（以当前挡板为中心，人类在剩余时间内最多能移动的距离）
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = 'rgba(255,91,108,0.14)';
        ctx.fillRect(clamp(px - reach, PHYSICS.WALL_LEFT, PHYSICS.WALL_RIGHT), PHYSICS.PADDLE_Y - 22,
          clamp(reach * 2, 0, PHYSICS.WALL_RIGHT - PHYSICS.WALL_LEFT), 46);
        ctx.strokeStyle = '#ff5e6c'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
        ctx.strokeRect(clamp(px - reach, PHYSICS.WALL_LEFT, PHYSICS.WALL_RIGHT), PHYSICS.PADDLE_Y - 22,
          clamp(reach * 2, 0, PHYSICS.WALL_RIGHT - PHYSICS.WALL_LEFT), 46);
        ctx.setLineDash([]);
        // AI 目标落位标记
        ctx.globalAlpha = 0.95;
        ctx.strokeStyle = '#7fd3ff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(aiX, PHYSICS.PADDLE_Y - 38); ctx.lineTo(aiX, PHYSICS.PADDLE_Y + 22); ctx.stroke();
        ctx.fillStyle = '#7fd3ff';
        ctx.beginPath(); ctx.moveTo(aiX, PHYSICS.PADDLE_Y - 40); ctx.lineTo(aiX - 5, PHYSICS.PADDLE_Y - 48); ctx.lineTo(aiX + 5, PHYSICS.PADDLE_Y - 48); ctx.closePath(); ctx.fill();
        ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center';
        ctx.fillText('AI 已就位', aiX, PHYSICS.PADDLE_Y + 36);
      }

      // 推演解说卡：逐条揭示 AI 的完成路径（深算模式展示反复迭代）
      if (showCommentary) {
        const steps = info.steps || [];
        const bx = 32, by = isDeep ? 316 : 412, bw = VIEW.W - 64;
        const bh = isDeep ? (72 + steps.length * 25 + 34) : 162;
        ctx.globalAlpha = 0.94;
        ctx.fillStyle = 'rgba(9,18,42,0.94)';
        ctx.strokeStyle = isDeep ? '#ffd166' : '#7fd3ff'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 12); ctx.fill(); ctx.stroke();
        ctx.textAlign = 'left';
        ctx.fillStyle = isDeep ? '#ffd166' : '#7fd3ff'; ctx.font = 'bold 13px system-ui';
        ctx.fillText(isDeep ? `⏱ 极限慢放 0.078× · ${info.reason || '唯一突破口'}`
          : (sl.custom ? `⏱ 自定义慢放 ${this._slowFactor().toFixed(2)}× · ${info.reason || 'AI 极限操作'}`
            : `⏱ 奇点慢放 · ${info.reason || '人类不可达'}`), bx + 14, by + 24);
        ctx.fillStyle = '#93a9cc'; ctx.font = '10px system-ui';
        ctx.fillText(isDeep
          ? `OMNI 最强引擎反复推演 · 累计 ${this.deep ? this.deep.iterations : 0} 次 · 本帧 ${info.iterations || 0} 次`
          : '战术核心推演解说（AI 如何完成）', bx + 14, by + 40);
        if (isDeep && showEngine) {
          // 迭代进度条：把“反复计算”的过程可视化
          const bw2 = bw - 28;
          ctx.globalAlpha = 0.85;
          ctx.fillStyle = 'rgba(255,255,255,0.12)';
          ctx.fillRect(bx + 14, by + 48, bw2, 4);
          ctx.fillStyle = '#ffd166';
          ctx.fillRect(bx + 14, by + 48, bw2 * clamp(prog * 1.15, 0, 1), 4);
          ctx.fillStyle = '#93a9cc'; ctx.font = '9px system-ui';
          ctx.fillText(`${info.rounds || 3} 轮迭代 · ${info.candidates || 0} 个候选角 → 1 个突破角`, bx + 14, by + 62);
        }
        const stepTop = isDeep ? by + 78 : by + 62;
        const stepGap = isDeep ? 25 : 27;
        for (let i = 0; i < steps.length; i++) {
          if (prog < i * (isDeep ? 0.085 : 0.11)) continue;
          ctx.globalAlpha = 0.95;
          ctx.fillStyle = i === 1 ? '#ffb3c1' : (isDeep && i === 2 ? '#ffd166' : '#e6f1ff');
          ctx.font = isDeep ? '10.5px system-ui' : '11px system-ui';
          ctx.fillText(steps[i], bx + 14, stepTop + i * stepGap);
        }
        // 图例：放在解说卡下方，避免被左下角战术核心面板遮挡；跟随红线开关
        if (showRedline) {
          ctx.globalAlpha = 0.95;
          ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'left';
          ctx.fillStyle = '#ff8fb1';
          ctx.fillText(`■ 红色：人类可达 ±${Math.round(reach)}px`, bx + 8, by + bh + 18);
          ctx.fillStyle = '#7fd3ff';
          ctx.fillText(`│ 蓝色：AI 已就位 x=${Math.round(aiX)}`, bx + 8, by + bh + 34);
        }
      }
      ctx.restore();
    }

    const stuck = this.balls.find(b => b.stuck);
    if (stuck && this.state === 'playing') this._drawAimGuide(ctx, stuck);
    this.fx.drawWorld(ctx);
    if (this.assist) this.assist.draw(ctx);
    ctx.restore();
    this.fx.drawScreen(ctx, W, H);
  }

  /* ---------------- 隐藏辅助的快捷功能 ---------------- */

  assistHeal() {
    if (this.state !== 'playing') return 0;
    const before = this.lives;
    if (this.mode === 'rogue') this._rogueHeal(1);
    else { this.lives = Math.min(9, this.lives + 1); if (this.lives > this.livesPerLevel) this.livesPerLevel = this.lives; }
    const gained = this.lives > before;
    this.audio.play('powerup');
    this.fx.text(this.paddle.x, this.paddle.y - 56, gained ? '♥ 生命 +1' : '♥ 生命已满', { color: '#7dffcf', size: 15 });
    this.fx.ring(this.paddle.x, this.paddle.y - 20, '#7dffcf', { maxR: 70, width: 3 });
    this.save.save();
    this.emitHud();
    return gained ? 1 : 0;
  }

  assistGold(n = 100) {
    if (this.state !== 'playing' || this.mode !== 'rogue' || !this.rogue || !this.rogue.run) return 0;
    const run = this.rogue.run;
    run.gold += n; run.goldEarned += n;
    this.audio.play('powerup');
    this.fx.text(this.paddle.x, this.paddle.y - 56, `🪙 星币 +${n}`, { color: '#ffd166', size: 15 });
    this.save.save();
    this.emitHud();
    return n;
  }

  /** 清屏：摧毁场上所有可破坏砖块（首领直接击破）；钢块与不可破坏要素不受影响 */
  assistClear() {
    if (this.state !== 'playing') return 0;
    const boss = this.bricks.find(b => b.alive && b.isBoss);
    if (boss) {
      this.audio.play('explode');
      boss.hp = 0;
      this._bossDown(boss, null);
      return 1;
    }
    this.audio.play('explode');
    this.fx.screenFlash('#ffd166', 0.55);
    this.fx.addShake(10, this.shakeOn);
    this.fx.addHitstop(0.05);
    let n = 0;
    for (const br of this.bricks) {
      if (!br.alive || br.type === 'steel') continue;
      br.alive = false;
      this._fallBrickDestroyed(br);
      this._frenzyBrickDestroyed(br);
      if (!br.guard) this.bricksLeft = Math.max(0, this.bricksLeft - 1);
      n++;
      this.fx.burst(br.x, br.y, br.def.color, 8, { speed: 190 });
      this.fx.ring(br.x, br.y, br.def.glow, { maxR: 34 });
      this._scoreBrick(br, null);
      if (this.mode === 'rogue') {
        const g = this._gainGold(br);
        if (br.type === 'gold') this.fx.text(br.x, br.y - 26, `+${g}🪙`, { color: '#ffd166', size: 12 });
        if (this.affixRegen && !br.guard && ['normal', 'tough', 'hard'].includes(br.type)) this.regenPool.push(br);
      }
      if (br.type === 'power') this._dropPowerup(br.x, br.y, true);
    }
    this.regenPool = []; this.regenLeft = 0; this.bricksLeft = 0;
    if (!(this.boss && this.boss.alive)) this._levelClear();
    this.emitHud();
    return n;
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
