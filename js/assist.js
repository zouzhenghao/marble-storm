/**
 * assist.js — 隐藏「战术核心」：口令唤起的弹道推演 + 自动游玩助手
 *
 * 功能：
 *   · 弹道预测：实时推演每颗弹珠到挡板的路径与接球后的最优反弹路径，画在战场上
 *   · 自动挡板 / 全自动：自动把挡板放到最佳接球位（精确控制反弹角）、自动发射、自动开火
 *   · 策略与前瞻：均衡 / 清砖 / 刷分 / 连击；向前推演 1~3 杆
 *   · 自动过场：自动选遗物、选路线、事件抉择、商店采购、营火、下一关
 *   · 快捷作弊：加命、加星币（远征）、清屏、无敌
 *
 * 隐秘性：界面无任何入口；输入口令（默认 xingyuan）或连点舞台右上角 5 下唤起，
 * 再次输入口令休眠；仅当前页面会话有效，不写入存档。
 */
import { ASSIST, PHYSICS, RELICS, VIEW, POWERUPS, TRIAL, DEEP, FRENZY } from './config.js';
import { readState, planLaunch, planFlight, planMultiCatch, simShot, predictPowerup } from './assist_engine.js';
import { clamp } from './utils.js';

const $ = (s, r = document) => r.querySelector(s);

function ballStart(b) {
  // 把真实弹珠的命中冷却（按 ball.age 记录）换算到推演时间轴（从 0 开始）
  let cool = null;
  if (b.hitCooldown && b.hitCooldown.size) {
    cool = new Map();
    for (const [id, age] of b.hitCooldown) cool.set(id, age - b.age);
  }
  return { x: b.x, y: b.y, vx: b.vx, vy: b.vy, r: b.r, type: b.type, combo: b.combo, cool, flightAge: b.flightAge || 0 };
}

export class AssistManager {
  constructor({ game, save, audio, rogue, ui, input }) {
    this.game = game; this.save = save; this.audio = audio; this.rogue = rogue; this.ui = ui; this.input = input;
    this.unlocked = false;
    this.panelOpen = false;
    this.mode = 'observe';     // observe 预判 | paddle 自动板 | auto 全自动
    this.strategy = 'smart';   // smart | clear | score | combo
    this.depth = 1;            // 前瞻杆数 1..3
    this.showTrail = save?.data?.display?.trail !== false;
    this.autoLaser = true;
    this.autoFlow = true;
    this.autoLaunch = true;
    this.god = false;
    this.trialLocked = false;      // 强制接管锁定标记（奇点试炼 / 极限深算 / 自定义演示）
    this.lockedMode = null;
    this.omni = true;              // 最强推算引擎：真实子步精算 + 迭代加深 + 生存优先
    this.launchSamples = 37;       // 发射位粗筛采样数（深算模式 181）
    this.bounceSamples = 33;       // 接球反弹角采样数（深算模式 97）
    this._savedTrialCfg = null;

    this.plan = null;
    this.launchPlan = null;
    this.targetX = null;
    this.puTarget = null;     // 正在顺路去接的道具 { x, t, type, id }
    this._tLandRemain = null; this._tLandAt = 0; // 挡板收敛用的剩余到达时间
    this._critical = false; // AEGIS 防败：临界清底状态
    this._zeroKillStreak = 0; this._lastOffset = null; // 空杆反重复：避免同一偏移无限循环
    this._pvx = 0;            // 平滑挡板的当前速度
    this._ghostX = null;      // 幽灵挡板平滑位置
    this._clock = 0; this._sig = ''; this._planAt = -99; this._dwell = 0; this._laserCd = 0; this._planMs = 0;
    this._flowCur = null; this._flowT = 0; this._flowStage = -1;
    this._buf = ''; this._tapTimes = []; this._holdTimer = null; this._holdFired = false;
    this._domT = 0; this._renderDirty = true; this._prevState = '';
    this._debug = [];          // 测试/调试记录：最近一次规划结果

    this.panel = $('#assistPanel');
    this.chip = $('#assistChip');
    this.hint = $('#assistHint');
    this.stage = $('#stage');
    this._bind();
    this._render();
  }

  /* ---------------- 隐藏触发 ---------------- */

  _hintTitle() {
    if (this.trialLocked) return '🤖 奇点协议 · 战术核心锁定接管中（本模式仅 AI 可通过）';
    return this.unlocked
      ? '战术核心已接入 · 点击折叠/展开（H）'
      : `◈ 战术核心 · 输入口令 ${ASSIST.PASSPHRASE}，或连点 3 下 / 长按此图标`;
  }

  /** 从键盘事件取一个字母：优先 e.key，其次 e.code（非拉丁布局 / IME），再次 keyCode */
  _letterOf(e) {
    const k = e.key;
    if (typeof k === 'string' && k.length === 1 && /[a-z]/i.test(k)) return k.toLowerCase();
    const code = e.code || '';
    if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
    if (/^[a-z]$/i.test(code)) return code.toLowerCase();
    const kc = e.keyCode || e.which || 0;
    if (kc >= 65 && kc <= 90) return String.fromCharCode(kc).toLowerCase();
    return null;
  }

  _bind() {
    window.addEventListener('keydown', e => {
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = typeof e.key === 'string' ? e.key : '';
      // T 键：局内一键切换弹道轨迹显示 / 隐藏（任何模式、锁定模式同样可用）
      if ((k === 't' || k === 'T') && !e.repeat && this.game.state === 'playing') {
        this.ui?.toggleTrail?.(); e.preventDefault();
        return;
      }
      if (this.unlocked && (k === 'h' || k === 'H') && !e.repeat) {
        this._togglePanel(); e.preventDefault(); this._buf = '';
        return;
      }
      // 只处理字母键；Shift / 方向键 / IME 的 Process 等不会打断口令缓冲
      const ch = this._letterOf(e);
      if (!ch) return;
      this._buf = (this._buf + ch).slice(-32);
      if (this._buf.endsWith(ASSIST.PASSPHRASE)) { this._buf = ''; this._hintTapsReset(); this.toggleUnlock(); }
    });

    // 可见但很淡的 ◈ 提示：连点 3 下（3 秒内）或长按 0.85 秒唤起；解锁后单击折叠/展开
    const hint = this.hint;
    if (hint) {
      hint.title = this._hintTitle();
      hint.addEventListener('pointerdown', e => {
        e.preventDefault(); e.stopPropagation();
        this._holdFired = false;
        clearTimeout(this._holdTimer);
        this._holdTimer = setTimeout(() => {
          this._holdFired = true;
          hint.classList.remove('charging');
          if (!this.unlocked) { this._hintTapsReset(); this.toggleUnlock(true); }
        }, ASSIST.HOLD_MS);
        if (!this.unlocked) hint.classList.add('charging');
      });
      const up = e => {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        clearTimeout(this._holdTimer); this._holdTimer = null;
        hint.classList.remove('charging');
        if (this._holdFired) { this._holdFired = false; return; }
        if (this.unlocked) this._togglePanel();
        else this._hintTap();
      };
      hint.addEventListener('pointerup', up);
      hint.addEventListener('pointercancel', () => { clearTimeout(this._holdTimer); this._holdTimer = null; this._holdFired = false; hint.classList.remove('charging'); });
      hint.addEventListener('pointerleave', () => { clearTimeout(this._holdTimer); this._holdTimer = null; hint.classList.remove('charging'); });
      hint.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); this.unlocked ? this._togglePanel() : this.toggleUnlock(true); } });
    }

    // 兼容旧手势：舞台右上角 72px 区域内连点 3 下同样唤起
    this.stage?.addEventListener('pointerdown', e => {
      if (e.target && e.target.closest && e.target.closest('#assistHint, #assistPanel, #assistChip')) return;
      const r = this.stage.getBoundingClientRect();
      const inZone = (r.right - e.clientX) <= ASSIST.TAP_ZONE && (e.clientY - r.top) <= ASSIST.TAP_ZONE
        && e.clientX >= r.left && e.clientY >= r.top;
      if (!inZone) { this._hintTapsReset(); return; }
      if (this.unlocked) return;
      this._hintTap();
    });

    this.panel?.addEventListener('click', e => {
      const btn = e.target.closest('[data-as]');
      if (!btn) return;
      e.stopPropagation();
      this._act(btn.dataset.as, btn.dataset.val);
    });
    this.chip?.addEventListener('click', e => { e.stopPropagation(); this._togglePanel(); });
  }

  _hintTapsReset() { this._tapTimes.length = 0; }

  /** 记一次提示点击；达到次数阈值（默认 3 次 / 3 秒）即解锁 */
  _hintTap() {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    this._tapTimes.push(now);
    this._tapTimes = this._tapTimes.filter(t => now - t <= ASSIST.TAP_WINDOW_MS);
    if (this.hint) {
      this.hint.classList.remove('tap'); void this.hint.offsetWidth; this.hint.classList.add('tap');
    }
    if (this._tapTimes.length >= ASSIST.TAP_COUNT) {
      this._hintTapsReset();
      this.toggleUnlock(true);
    }
  }

  /** 自定义实验室：按玩家配置应用 AI 策略、前瞻与轨迹显隐（不锁定） */
  customApply(cfg) {
    this.strategy = cfg.aiStrategy || 'smart';
    this.depth = clamp(Number(cfg.aiDepth) || 1, 1, 3);
    this.showTrail = cfg.trail !== 'off';
    // 自定义轨迹选项与全局显示自定义保持双向一致，避免按钮文案与实际绘制不符
    if (this.save) this.save.setDisplay('trail', this.showTrail);
    this.ui?._renderDisplayPanel?.();
    this.launchSamples = 37; this.bounceSamples = 33;
    this._sig = ''; this.plan = null; this.launchPlan = null;
  }

  /** 强制锁定战术核心接管（奇点试炼 / 极限深算 / 自定义演示），退出时还原玩家设置 */
  _lockCore(on, mode, message, opts = {}) {
    this.lockedMode = on ? mode : null;
    this.trialLocked = !!on;
    if (on) {
      // 只保存首次进入锁定前的玩家原设置：暂停重开同一模式不会覆盖快照，
      // 否则退出后玩家策略/无敌/轨迹会被锁定态永久污染
      if (!this._savedTrialCfg) {
        this._savedTrialCfg = {
          strategy: this.strategy, depth: this.depth, showTrail: this.showTrail,
          autoLaunch: this.autoLaunch, autoFlow: this.autoFlow, autoLaser: this.autoLaser, god: this.god,
          omni: this.omni, launchSamples: this.launchSamples, bounceSamples: this.bounceSamples,
        };
      }
      if (!this.unlocked) {
        this.unlocked = true;
        this.panelOpen = true;
        if (this.input) this.input.mode = 'pointer';
      }
      this.mode = 'auto';
      this.strategy = opts.strategy || 'clear';
      this.depth = opts.depth || (mode === 'deep' ? DEEP.AI_DEPTH : 2);
      this.omni = true;
      this.launchSamples = opts.launchSamples || (mode === 'deep' ? DEEP.AI_LAUNCH_SAMPLES : 121);
      this.bounceSamples = opts.bounceSamples || (mode === 'deep' ? DEEP.AI_BOUNCE_SAMPLES : 65);
      this.showTrail = opts.trail !== undefined ? (opts.trail !== 'off') : true;
      this.autoLaunch = true;
      this.autoFlow = true;
      this.autoLaser = true;
      this.god = false;
      this._sig = ''; this.plan = null; this.launchPlan = null; this.targetX = null;
      this._dwell = 0; this._pvx = 0; this._ghostX = null;
      // 清空上一局残留的收敛/过场状态，保证新一局开局完全可复现
      this._tLandRemain = null; this._tLandAt = 0;
      this._critical = false;
      this._zeroKillStreak = 0; this._lastOffset = null;
      this._flowCur = null; this._flowT = 0; this._flowStage = -1;
      this._prevState = '';
      this.ui?.toast(message, '#7fd3ff', 3200);
    } else {
      if (this._savedTrialCfg) {
        Object.assign(this, this._savedTrialCfg);
        this._savedTrialCfg = null;
      }
      // 显示自定义以玩家全局设置为准，锁定期间用 T / 面板切换的轨迹不会在退出时被回滚
      if (this.save?.data?.display) this.showTrail = this.save.data.display.trail !== false;
      this.ui?._renderDisplayPanel?.();
      this._sig = ''; this.plan = null; this.launchPlan = null;
    }
    if (this.hint) this.hint.title = this._hintTitle();
    this._renderDirty = true;
    this._syncDom(0);
  }

  lockTrial(on) { this._lockCore(on, 'trial', '🤖 奇点协议：战术核心锁定接管 · 手操与作弊开关已禁用'); }
  lockDeep(on) { this._lockCore(on, 'deep', '🧮 极限深算：OMNI + AEGIS 防败引擎 · 3 杆前瞻 + 181 发射位 × 97 反弹角反复推演 · 超慢放解说启动'); }
  lockCustom(on, cfg) {
    this._lockCore(on, 'custom', '🤖 自定义演示：战术核心接管中',
      on ? { strategy: cfg?.aiStrategy, depth: cfg?.aiDepth, trail: cfg?.trail } : {});
  }

  toggleUnlock(force = false) {
    if (this.trialLocked) { this.ui?.toast('🤖 奇点协议锁定：本模式仅战术核心可接管', '#7fd3ff', 1800); return; }
    if (force && this.unlocked) return;
    this.unlocked = force ? true : !this.unlocked;
    this._sig = ''; this.plan = null; this.launchPlan = null; this.targetX = null; this.puTarget = null;
    this._dwell = 0; this._pvx = 0; this._ghostX = null;
    this._flowCur = null; this._flowStage = -1;
    clearTimeout(this._holdTimer); this._holdTimer = null;
    this.hint?.classList.remove('charging');
    if (this.unlocked) {
      this.panelOpen = true;
      this.mode = 'auto';
      this.audio?.play('powerup');
      this.ui?.toast('🧠 战术核心已接入 · 全自动推演启动', '#ffd166', 2800);
      if (this.input) this.input.mode = 'pointer';
    } else {
      this.panelOpen = false;
      this.audio?.play('ui');
      this.ui?.toast('战术核心已休眠', '#93a9cc', 1600);
    }
    this.hint?.classList.toggle('live', this.unlocked);
    if (this.hint) this.hint.title = this._hintTitle();
    this._renderDirty = true;
    this._syncDom(0);
  }

  _togglePanel() {
    if (!this.unlocked) return;
    this.panelOpen = !this.panelOpen;
    this.audio?.play('ui');
    this._renderDirty = true;
    this._syncDom(0);
  }

  _act(kind, val) {
    const g = this.game;
    // 锁定模式只禁算略/作弊，显示自定义（轨迹等）始终允许玩家切换
    const displayAct = kind === 'collapse' || kind === 'showTrail' || kind === 'display';
    if (this.trialLocked && !displayAct) {
      this.ui?.toast('🤖 奇点协议锁定：战术核心参数不可更改', '#7fd3ff', 1600);
      return;
    }
    switch (kind) {
      case 'collapse': this.panelOpen = false; break;
      case 'mode':
        this.mode = val;
        if (val === 'observe') { this.targetX = null; this.puTarget = null; this._pvx = 0; }
        this._sig = ''; this.plan = null; this.launchPlan = null; this._ghostX = null;
        break;
      case 'strategy':
        this.strategy = val; this._sig = ''; this.plan = null; this.launchPlan = null; break;
      case 'depth':
        this.depth = clamp(Number(val) || 1, 1, 3); this._sig = ''; this.plan = null; this.launchPlan = null; break;
      case 'showTrail': this.ui?.toggleTrail?.(); break;
      case 'display': this.ui?.setDisplay?.(val, !this.save?.data?.display?.[val]); break;
      case 'autoLaser': this.autoLaser = !this.autoLaser; break;
      case 'autoLaunch': this.autoLaunch = !this.autoLaunch; this._dwell = 0; break;
      case 'autoFlow': this.autoFlow = !this.autoFlow; this._flowCur = null; this._flowStage = -1; break;
      case 'god':
        this.god = !this.god;
        this.ui?.toast(this.god ? '🛡 无敌开启：弹珠掉落不损失生命' : '无敌关闭', '#7fd3ff', 1500);
        break;
      case 'heal': g.assistHeal?.(); break;
      case 'coins': if (g.mode === 'rogue') g.assistGold?.(100); break;
      case 'clear': g.assistClear?.(); break;
    }
    this.audio?.play('ui');
    this._renderDirty = true;
    this._syncDom(0);
  }

  /* ---------------- 自动过场（全自动模式） ---------------- */

  tick(dtReal) {
    this._clock += dtReal;
    const g = this.game;
    if (g.state !== this._prevState) { this._prevState = g.state; this._renderDirty = true; }
    if (!this.unlocked) {
      if (this.plan || this.targetX != null || this.puTarget) { this.plan = null; this.launchPlan = null; this.targetX = null; this.puTarget = null; }
      return;
    }
    if (g.state !== 'playing') {
      this.targetX = null; this.plan = null; this.launchPlan = null; this.puTarget = null; this._sig = ''; this._dwell = 0; this._planAt = -99;
      this._pvx = 0; this._ghostX = null;
    }
    if (this.mode === 'auto' && this.autoFlow) this._autoFlow(dtReal);
    else { this._flowCur = null; this._flowStage = -1; }
    // 幽灵挡板位置平滑跟随方案目标（避免方案切换时跳动）
    const wantGhost = (g.state === 'playing' && this.mode !== 'observe' && this.plan && this.plan.paddleX != null) ? this.plan.paddleX : null;
    if (wantGhost == null) this._ghostX = null;
    else if (this._ghostX == null || Math.abs(wantGhost - this._ghostX) > 160) this._ghostX = wantGhost;
    else this._ghostX += (wantGhost - this._ghostX) * Math.min(1, dtReal * 14);
    this._syncDom(dtReal);
  }

  _autoFlow(dt) {
    const ui = this.ui, rg = this.rogue;
    const cur = ui && ui.current;
    if (cur !== this._flowCur) { this._flowCur = cur; this._flowT = 0; this._flowStage = -1; }
    const delay = { levelClear: 950, endlessWave: 800, fallWave: 800, frenzyWave: 750, trialWave: 750, deepWave: 750, customWave: 750, rogueReward: 900, rogueRoute: 600, rogueEvent: 700, rogueShop: 800, rogueCampfire: 650 }[cur];
    if (!delay) return;
    let stage = 0;
    if (cur === 'rogueEvent') stage = (rg && rg.run && rg.run.event && rg.run.event.result) ? 1 : 0;
    if (stage !== this._flowStage) { this._flowStage = stage; this._flowT = 0; }
    this._flowT += dt * 1000;
    if (this._flowT < delay) return;
    this._flowT = 0;
    try {
      switch (cur) {
        case 'levelClear': this.game.nextLevel(); break;
        case 'endlessWave': case 'fallWave': case 'frenzyWave': case 'trialWave': case 'deepWave': case 'customWave': this.game.nextWave(); break;
        case 'rogueReward': this._autoReward(); break;
        case 'rogueRoute': this._autoRoute(); break;
        case 'rogueEvent': if (stage === 1) rg.eventContinue(); else this._autoEvent(); break;
        case 'rogueShop': this._autoShop(); break;
        case 'rogueCampfire': this._autoCampfire(); break;
      }
    } catch (e) { /* 自动过场出错时不阻塞游戏，等待下一次检测 */ }
  }

  _relicScore(id) {
    const def = RELICS[id];
    if (!def) return 0;
    const rarity = { common: 1, rare: 2.1, legendary: 3.6 }[def.rarity] || 1;
    const W = {
      storm: 2.2, infinite: 2.2, multi: 2.0, mirror: 2.4, phoenix: 2.4, supernova: 1.7,
      shield: 1.5, laser: 1.3, wide: 1.25, crit: 1.15, bomb: 1.3, fire: 1.05, vampire: 1.1,
      heart: 1.05, golden: 1.25, bounty: 0.95, lucky: 0.95, magnet: 1.0, time: 0.9, combo: 1.1,
    };
    return rarity * (W[id] || 1);
  }

  _autoReward() {
    const rg = this.rogue, run = rg.run;
    if (!run || !run.offers || !run.offers.length) return;
    let bi = 0, bs = -1;
    run.offers.forEach((id, i) => { const s = this._relicScore(id); if (s > bs) { bs = s; bi = i; } });
    const allCommon = run.offers.every(id => RELICS[id] && RELICS[id].rarity === 'common');
    if (allCommon && run.rerolls > 0 && run.nodeType !== 'boss') { rg.rerollReward(); return; }
    rg.chooseReward(bi);
  }

  _autoRoute() {
    const rg = this.rogue, run = rg.run;
    if (!run || !run.route) return;
    let bi = 0, bs = -1e9;
    run.route.forEach((n, i) => {
      let s = 0;
      if (n.type === 'boss') s = 100;
      else if (n.type === 'battle') s = 5.0;
      else if (n.type === 'elite') s = (run.lives >= 3 ? 4.4 : 1.2) + (this.depth >= 2 ? 0.3 : 0);
      else if (n.type === 'event') s = 4.0 + (run.lives <= 1 ? 0.4 : 0);
      else if (n.type === 'shop') s = run.gold >= 80 ? 5.8 : 1.2;
      else if (n.type === 'campfire') s = run.lives <= run.maxLives - 2 ? 6.8 : (run.lives < run.maxLives ? 4.6 : 2.6);
      if (s > bs) { bs = s; bi = i; }
    });
    rg.chooseNode(bi);
  }

  _autoEvent() {
    const rg = this.rogue, run = rg.run, ev = run && run.event;
    if (!ev) return;
    let bi = 0, bs = -1e9;
    ev.def.choices.forEach((c, i) => {
      const d = c.desc || '';
      let v = 0;
      if (/遗物/.test(d)) v += 4;
      if (/生命上限|回复 \d 点生命|回满/.test(d)) v += 3;
      if (/星币/.test(d)) v += 2;
      if (/分/.test(d)) v += 1.5;
      if (/挡板/.test(d)) v += 3;
      if (/失去 1 点生命|损失 1 点生命/.test(d)) v -= (run.lives <= 2 ? 12 : 3.5);
      if (/随机|50%|未知/.test(d)) v -= 1.2;
      if (/花费/.test(d)) v -= 0.8;
      if (/什么也不做|安全离开|不赌|离开|拒绝|不碰/.test(d)) v -= 0.4;
      if (v > bs) { bs = v; bi = i; }
    });
    rg.eventChoice(bi);
  }

  _autoShop() {
    const rg = this.rogue, run = rg.run;
    if (!run || !run.shop) { rg.leaveShop?.(); return; }
    const offers = run.shop.offers;
    let budget = run.gold;
    const buys = [];
    let hi = offers.findIndex(o => o.kind === 'heal' && !o.sold);
    if (hi >= 0 && run.lives < run.maxLives && budget >= offers[hi].price) { buys.push(hi); budget -= offers[hi].price; }
    const relicIdx = offers.map((o, i) => ({ o, i })).filter(x => x.o.kind === 'relic' && !x.o.sold);
    relicIdx.sort((a, b) => this._relicScore(b.o.id) / b.o.price - this._relicScore(a.o.id) / a.o.price);
    for (const { o, i } of relicIdx) {
      if (buys.includes(i)) continue;
      if (budget >= o.price) { buys.push(i); budget -= o.price; }
    }
    let mi = offers.findIndex(o => o.kind === 'maxlife' && !o.sold);
    if (mi >= 0 && !buys.includes(mi) && budget >= offers[mi].price && run.lives < 8) { buys.push(mi); budget -= offers[mi].price; }
    for (const i of buys) { if (!rg.run || !rg.run.shop) break; rg.shopBuy(i); }
    if (rg.run) rg.leaveShop();
  }

  _autoCampfire() {
    const rg = this.rogue, run = rg.run;
    if (!run) return;
    rg.campfireChoice(run.lives <= run.maxLives - 2 ? 0 : 1);
  }

  /* ---------------- 面板与状态 ---------------- */

  _render() {
    const p = this.panel;
    if (!p) return;
    if (!this.unlocked) { p.innerHTML = ''; return; }
    const m = (k, label) => `<button class="as-b ${this.mode === k ? 'on' : ''}" data-as="mode" data-val="${k}">${label}</button>`;
    const s = k => `<button class="as-b ${this.strategy === k ? 'on' : ''}" data-as="strategy" data-val="${k}">${ASSIST.STRATEGY_LABEL[k]}</button>`;
    const d = n => `<button class="as-b ${this.depth === n ? 'on' : ''}" data-as="depth" data-val="${n}">${n}杆</button>`;
    const t = (k, label) => `<button class="as-b ${this[k] ? 'on' : ''}" data-as="${k}">${label}</button>`;
    const rogue = this.game && this.game.mode === 'rogue';
    const lock = this.trialLocked;
    const lockTitle = this.lockedMode === 'deep' ? '极限深算' : (this.lockedMode === 'custom' ? 'AI 演示' : '奇点协议');
    const lockDesc = this.lockedMode === 'deep'
      ? `🧮 OMNI 最强引擎 · ${DEEP.AI_DEPTH} 杆前瞻 · ${DEEP.AI_LAUNCH_SAMPLES} 发射位 · ${DEEP.AI_BOUNCE_SAMPLES} 反弹角 · 1/240s 精算`
      : '🤖 OMNI + AEGIS 防败引擎锁定接管 · 子步精算 · 禁止手操与作弊';
    const disp = this.save?.data?.display || {};
    const db = k => `<button class="as-b ${disp[k] ? 'on' : ''}" data-as="display" data-val="${k}">${{ trail: '轨迹', ghost: '幽灵', summary: '摘要', redline: '红线', commentary: '解说', engine: '算力' }[k]}</button>`;
    p.innerHTML = `
      <div class="as-head"><span class="as-dot"></span><b>${lock ? lockTitle : '战术核心'}</b><span class="as-tag">OMNI</span><button class="as-min" data-as="collapse" title="折叠">—</button></div>
      ${lock ? `<div class="as-plan" style="color:#7fd3ff">${lockDesc}</div>` : ''}
      ${lock ? '' : `
      <div class="as-seg">${m('observe', '预判')}${m('paddle', '自动板')}${m('auto', '全自动')}</div>
      <div class="as-row"><span class="as-lb">策略</span><div class="as-chips">${s('smart')}${s('clear')}${s('score')}${s('combo')}</div></div>
      <div class="as-row"><span class="as-lb">前瞻</span><div class="as-chips">${d(1)}${d(2)}${d(3)}</div></div>
      <div class="as-row"><span class="as-lb">开关</span><div class="as-chips">${t('autoLaunch', '发射')}${t('autoLaser', '开火')}${t('autoFlow', '过场')}${t('god', '无敌')}</div></div>`}
      <div class="as-row"><span class="as-lb">显示</span><div class="as-chips">${db('trail')}${db('ghost')}${db('summary')}${db('redline')}${db('commentary')}${db('engine')}</div></div>
      <div class="as-plan" id="asPlan">—</div>
      ${lock ? '' : `<div class="as-row"><span class="as-lb">快捷</span><div class="as-chips"><button class="as-b" data-as="heal">♥+1</button>${rogue ? '<button class="as-b" data-as="coins">🪙+100</button>' : ''}<button class="as-b danger" data-as="clear">✸清屏</button></div></div>`}
      <div class="as-foot">${lock ? 'AI 专属试炼 · 显示项可随时切换 · 通关后解锁' : `口令 ${ASSIST.PASSPHRASE} · T 切轨迹 · H 折叠`}</div>`;
  }

  _pickText() {
    const pt = this.puTarget;
    return pt && POWERUPS[pt.type] ? ` · 顺手捡${POWERUPS[pt.type].icon}` : '';
  }

  _statusText() {
    const g = this.game;
    if (g.state !== 'playing') return '待机';
    const plan = this.plan;
    if (!plan) return '推演中…';
    const pick = this._pickText();
    const perf = this._planMs > 0 ? ` · 推演${Math.round(this._planMs)}ms` : '';
    if (plan.kind === 'launch') {
      const s = plan.summary;
      let t = `发射位 x=${Math.round(plan.paddleX)} · 预估击碎 ${s.now.kills} 块 · +${s.now.score} 分`;
      if (s.planned > 0) t += ` · 再推 ${s.planned} 杆共 +${s.total.score}`;
      if (s.total.cleared) t = '✦ 可清场 · ' + t;
      return t + pick + perf;
    }
    if (plan.flightOnly) return '弹道推演中 · 本击即将清场/超时';
    if (!plan.summary || plan.paddleX == null) return '飞行中 · 推演轨迹已更新';
    const s = plan.summary;
    const flying = g.balls.reduce((n, b) => n + (b.alive && !b.stuck ? 1 : 0), 0);
    let t = `落点 x=${Math.round(plan.flight.landing.x)} → 挡板 x=${Math.round(plan.paddleX)} · 预估击碎 ${s.now.kills} 块 · +${s.now.score} 分`;
    if (flying > 1) t += ` · ${flying} 球`;
    if (s.planned > 1) t += ` · 推演 ${s.planned} 杆共 +${s.total.score}`;
    if (s.now.cleared) t = '✦ 可清场 · ' + t;
    return t + pick + perf;
  }

  _syncDom(dt) {
    const playing = this.game.state === 'playing';
    if (this.chip) {
      const show = this.unlocked && playing && !this.panelOpen;
      this.chip.style.display = show ? 'grid' : 'none';
      this.chip.classList.toggle('live', this.unlocked && this.mode !== 'observe');
    }
    if (this.panel) {
      const show = this.unlocked && this.panelOpen && playing;
      this.panel.style.display = show ? 'block' : 'none';
    }
    if (this._renderDirty) {
      this._render();
      this._renderDirty = false;
      this._domT = 0;
    }
    this._domT -= dt;
    if (this._domT <= 0) {
      this._domT = 0.12;
      const el = document.getElementById('asPlan');
      if (el) {
        const txt = this._statusText();
        if (el.textContent !== txt) el.textContent = txt;
      }
    }
  }

  /* ---------------- 每帧控制（由 Game.update 调用） ---------------- */

  /**
   * 自动挡板：平滑阻尼运动到目标位（加速度受限、按剩余时间收敛），
   * 到位后把 paddle.vx 置 0，使真实反弹角与推演（挡板静止）一致。
   */
  drivePaddle(dt) {
    const g = this.game, p = g.paddle;
    if (!this.unlocked || this.mode === 'observe' || g.state !== 'playing' || this.targetX == null || dt <= 0) {
      this._pvx = 0;
      return;
    }
    const minX = p.w / 2 + PHYSICS.WALL_LEFT, maxX = PHYSICS.WALL_RIGHT - p.w / 2;
    const tx = clamp(this.targetX, minX, maxX);
    const dist = tx - p.x;
    // 预计剩余时间：去捡道具用道具落地时间，接球用球到挡板的剩余时间，空闲时 0.34s
    let timeLeft = 0.34;
    if (this._tLandRemain != null) timeLeft = Math.max(0.05, this._tLandRemain - (this._clock - (this._tLandAt || 0)));
    if (Math.abs(dist) < 0.3 && Math.abs(this._pvx) < 24) {
      p.x = tx; this._pvx = 0;
    } else {
      const tl = clamp(timeLeft, 0.06, 0.9);
      // AEGIS 防败：临近接球或临界清底时提高可达速度，确保物理上必定赶到落点
      const emergency = this._critical || tl < 0.35;
      const rate = (emergency ? 8.0 : 6.0) / tl;   // 约在 tl 内收敛到 0.5% 残差
      const vMax = emergency ? 5400 : 4200;
      const desiredV = clamp(dist * rate, -vMax, vMax);
      const accel = emergency ? 26000 : 19000;     // 加速度上限：快，但仍有加减速过程，不瞬移
      this._pvx += clamp(desiredV - this._pvx, -accel * dt, accel * dt);
      let nx = p.x + this._pvx * dt;
      // 只在本帧真的越过目标时贴到目标（此时越界量很小）；p.x - tx 与 nx - tx 异号即越过
      if ((nx - tx) * dist > 0) { nx = tx; this._pvx = 0; }
      p.x = clamp(nx, minX, maxX);
    }
    p.vx = 0;
    p.targetX = p.x;
  }

  /** 顺路捡道具：挑一个追得上、且捡完来得及回到球落点再被接住的道具 */
  _pickPowerup(g, state, busyUntil, busyX, horizon = 3) {
    if (!g.powerups || !g.powerups.length) return null;
    const p = g.paddle;
    const half = p.w / 2;
    const padMin = PHYSICS.WALL_LEFT + half, padMax = PHYSICS.WALL_RIGHT - half;
    const worth = { extraLife: 7, multi: 4.6, laser: 4.2, double: 3.8, expand: 3.4, fire: 3.2, slow: 3.2, brake: g.mode === 'fall' ? 5.4 : 0 };
    let best = null;
    for (const pu of g.powerups) {
      if (!pu.alive || pu.y > state.paddleY + 24) continue;
      const pr = predictPowerup(state, pu, { aimX: p.x });
      if (pr.t > horizon) continue;
      const cx = clamp(pr.x, padMin, padMax);
      if (pr.t > 0.05 && Math.abs(cx - p.x) > 2300 * pr.t) continue; // 追不上
      if (busyUntil != null && busyX != null) {
        const back = Math.abs(busyX - cx) / 1750 + 0.12;             // 回位时间 + 余量
        if (pr.t + back > busyUntil) continue;
      }
      const val = (worth[pu.type] ?? 3) - pr.t * 0.35;
      if (!best || val > best.val) best = { x: cx, t: pr.t, type: pu.type, id: pu.id, val };
    }
    return best ? { x: best.x, t: best.t, type: best.type, id: best.id } : null;
  }

  /** 物理步进前：更新推演方案、自动发射、自动开火、自动捡道具 */
  control(dt) {
    const g = this.game;
    if (!this.unlocked || g.state !== 'playing') return;
    const stuck = [], flying = [];
    for (const b of g.balls) {
      if (!b.alive) continue;
      if (b.stuck) stuck.push(b); else flying.push(b);
    }
    const want = this.mode !== 'observe';
    this._tLandRemain = null;
    // 临界保命：最低砖逼近失控线时，OMNI 引擎自动升级采样密度与清底策略
    const limitY = g.mode === 'deep' ? DEEP.LIMIT_Y : (g.mode === 'trial' ? TRIAL.LIMIT_Y : (g.fall || g.frenzy ? FRENZY.LIMIT_Y : Infinity));
    let lowestBottom = -Infinity;
    for (const br of g.bricks) {
      if (!br.alive || br.steel || br.isBoss || br.guard) continue;
      if (br.y + br.h / 2 > lowestBottom) lowestBottom = br.y + br.h / 2;
    }
    const critDist = g.mode === 'fall' ? 170 : 110;
    const critical = (g.mode === 'deep' || g.mode === 'trial' || g.mode === 'fall' || g.mode === 'frenzy')
      && limitY - lowestBottom < critDist;
    this._critical = critical;
    const strat = critical || g.mode === 'fall' ? 'clear' : this.strategy;
    const isFall = g.mode === 'fall';
    // AEGIS 防线：边列硬砖柱需要深算级采样密度才能覆盖，常规 37/33 会漏掉边列弹道
    let launchN = isFall ? (critical ? 181 : 121)
      : (critical ? Math.round(this.launchSamples * 1.35) : this.launchSamples);
    let bounceN = isFall ? (critical ? 97 : 65)
      : (critical ? Math.round(this.bounceSamples * 1.35) : this.bounceSamples);
    const planDepth = isFall ? Math.max(3, this.depth) : this.depth;
    // AEGIS 边列清剿：贴墙残砖容易被固定反弹角循环跳过，检测到后禁用局部微调并全角度搜索
    const edgeBricks = isFall ? g.bricks.filter(b => b.alive && !b.steel && !b.isBoss
      && (b.x < PHYSICS.WALL_LEFT + 66 || b.x > PHYSICS.WALL_RIGHT - 66)) : [];
    const edgeSweep = isFall && edgeBricks.length > 0
      && (edgeBricks.length <= 4 || Math.min(...edgeBricks.map(b => b.y)) < lowestBottom + 160);
    if (edgeSweep) { launchN = Math.max(launchN, 181); bounceN = Math.max(bounceN, 97); }

    /* ── 弹珠吸附在挡板上：规划发射位（及发射后弹道） ── */
    if (stuck.length && !flying.length) {
      const fallRows = g.fall ? g.fall.spawned : (g.frenzy ? g.frenzy.spawned : 0);
      const rev = g.bricksLeft * 1000 + fallRows * 10000 + (g.boss ? Math.max(0, g.boss.hp) : 0);
      const sig = `L|${g.mode}|${g.levelIndex}|${g.wave}|${fallRows}|${strat}|${critical}|${this.depth}|${stuck.length}|${stuck.map(b => b.type).join(',')}`;
      if (!this.launchPlan || this._sig !== sig || this.launchPlan.rev !== rev || (this._clock - (this.launchPlan.at || 0) > 0.45)) {
        const t0 = performance.now();
        const state = readState(g);
        const lp = planLaunch(state, stuck.map(b => ({ type: b.type, r: b.r })), g.launchAngle,
          { strategy: strat, depth: planDepth, record: this.showTrail, launchSamples: launchN, omni: this.omni, edgeSweep });
        this._planMs = performance.now() - t0;
        g.recordDeepCompute?.(lp.compute ? lp.compute.iterations : 0);
        this._lastCompute = lp.compute || null;
        lp.at = this._clock; lp.rev = rev;
        this.launchPlan = lp; this._sig = sig;
        this._debug.push({ t: this._clock, kind: 'launch', value: Math.round(lp.value), kills: lp.summary.now.kills, planned: lp.summary.planned });
        if (this._debug.length > 40) this._debug.shift();
      }
      this.plan = this.launchPlan;
      // 发射前先顺手接住快要落下的道具（接完挡板会自动回到发射位）
      let pick = null;
      if (!critical && want && g.powerups.length) pick = this._pickPowerup(g, readState(g), null, null, 1.5);
      this.puTarget = pick;
      this.targetX = want ? (pick ? pick.x : this.launchPlan.paddleX) : null;
      if (pick) { this._tLandRemain = pick.t; this._tLandAt = this._clock; }
      if (this.mode === 'auto' && this.autoLaunch && this.targetX != null && !pick) {
        if (Math.abs(g.paddle.x - this.targetX) < 1.6) this._dwell += dt; else this._dwell = 0;
        if (this._dwell >= 0.07) { this._dwell = 0; this.launchPlan = null; g.action(); }
      } else this._dwell = 0;
      return;
    }
    this.launchPlan = null;

    /* ── 飞行中：推演落点并规划接球位置 ── */
    if (flying.length) {
      const state = readState(g);
      const infos = [];
      const infoStep = this.omni ? PHYSICS.SUBSTEP : (1 / 150);
      for (const b of flying) {
        const res = simShot(state, ballStart(b), { record: false, maxTime: 20, step: infoStep });
        infos.push({ ball: b, res });
      }
      const landers = infos.filter(f => f.res.end === 'landing');
      landers.sort((a, b) => a.res.landing.t - b.res.landing.t);
      const baseSig = `F|${g.mode}|${g.levelIndex}|${g.wave}|${g.fall ? g.fall.spawned : (g.frenzy ? g.frenzy.spawned : 0)}|${strat}|${critical}|${this.depth}`;

      if (!landers.length) {
        // AEGIS 防败：即使所有弹道预判失守（res.failed 提前中断），也绝不放弃挡板，
        // 按无砖墙面轨迹继续接球，保住每一次翻盘机会。
        const wallState = { ...state, bricks: [] };
        let catchX = null, catchT = null;
        for (const f of infos) {
          const f2 = simShot(wallState, ballStart(f.ball), { record: false, maxTime: 20, step: PHYSICS.SUBSTEP });
          if (f2.end === 'landing' && (catchT == null || f2.landing.t < catchT)) {
            catchX = f2.landing.x; catchT = f2.landing.t;
          }
        }
        // 这一杆内会清场或超时：不需要规划反弹，只显示飞行轨迹
        if (!this.plan || this.plan.kind !== 'flight' || !this.plan.flightOnly || this._sig !== baseSig || this._clock - this._planAt > 0.25) {
          const others = [];
          for (const f of infos) {
            const rr = simShot(state, ballStart(f.ball), { record: true, maxTime: 20 });
            others.push({ id: f.ball.id, path: rr.path, end: rr.end, landing: rr.landing, marks: rr.marks });
          }
          this.plan = { kind: 'flight', flightOnly: true, flight: { path: others[0]?.path || [], end: others[0]?.end || 'timeout', landing: null }, others, paddleX: catchX, summary: null, primaryId: flying[0].id, value: 0 };
          this._sig = baseSig; this._planAt = this._clock;
        }
        this.targetX = want ? catchX : null; this.puTarget = null;
        this._tLandRemain = catchT; this._tLandAt = this._clock;
        this._autoLaserStep(g, dt, false);
        return;
      }

      // 同一时刻只能接一颗：最早到达的一组里挑飞行收益最高的作为主目标
      const tMin = landers[0].res.landing.t;
      let primary = landers[0];
      if (landers.length > 1) {
        let bestQ = -Infinity;
        for (const f of landers) {
          if (f.res.landing.t - tMin > 0.10) break;
          const q = f.res.kills * 160 + f.res.score + f.res.gold * 2 + f.res.bossDmg * 60;
          if (q > bestQ) { bestQ = q; primary = f; }
        }
      }

      const cur = this.plan;
      const near = primary.res.landing.t < 0.40;
      const sameTarget = cur && cur.kind === 'flight' && !cur.flightOnly && cur.primaryId === primary.ball.id && cur.sigBase === baseSig;
      const interval = this.depth > 1 ? 0.20 : 0.12;
      const due = near ? 0.04 : interval;
      const need = !sameTarget || (this._clock - this._planAt >= due);

      if (need) {
        const t0 = performance.now();
        const opts = { strategy: strat, depth: planDepth, record: true, bounceSamples: bounceN, omni: this.omni, edgeSweep };
        let local = false;
        if (this._zeroKillStreak >= 2 && (g.mode === 'deep' || g.mode === 'trial')) {
          opts.depth = Math.max(3, opts.depth);
          opts.avoidOffset = this._lastOffset;
        }
        if (near && sameTarget && cur.paddleX != null && !edgeSweep && !(this._zeroKillStreak >= 1 && opts.avoidOffset != null)) {
          opts.depth = 1; // 近身修正只微调这一次接球反弹，避免重算前瞻拖慢帧率
          opts.local = this.omni ? { center: cur.offset, range: 0.14, n: 13 } : { center: cur.offset, range: 0.22, n: 7 };
          local = true;
        }
        const fp = planFlight(state, ballStart(primary.ball), opts);
        this._planMs = performance.now() - t0;
        g.recordDeepCompute?.(fp.compute ? fp.compute.iterations : 0);
        this._lastCompute = fp.compute || null;
        fp.primaryId = primary.ball.id; fp.sigBase = baseSig; fp.local = local; fp.tLanding = primary.res.landing.t;
        // 空杆反重复：连续零击碎时强制换偏移，跳出「同一接球角无限循环」
        const killsNow = fp.summary?.now?.kills || 0;
        this._zeroKillStreak = killsNow > 0 ? 0 : this._zeroKillStreak + 1;
        if (fp.offset != null) this._lastOffset = fp.offset;
        fp.others = [];
        for (const f of infos) {
          if (f.ball.id === primary.ball.id) continue;
          const rr = simShot(state, ballStart(f.ball), { record: true, maxTime: 20, step: 1 / 150 });
          fp.others.push({ id: f.ball.id, path: rr.path, end: rr.end, landing: rr.landing, marks: rr.marks });
        }
        // 非近身修正时：若上一方案明显更优且落点接近，保持原方案避免挡板来回抖动
        const keepOld = !local && !opts.avoidOffset && cur && cur.kind === 'flight' && !cur.flightOnly
          && cur.sigBase === baseSig && cur.primaryId === primary.ball.id
          && cur.planValue && fp.value < cur.planValue * 0.99
          && cur.flight && cur.flight.landing && fp.flight && fp.flight.landing
          && Math.abs(cur.flight.landing.t - fp.flight.landing.t) < 0.2
          && cur.paddleX != null && fp.paddleX != null && Math.abs(cur.paddleX - fp.paddleX) < 70;
        // 多球协同：若近期有多颗球将落地，综合所有落点选“接住最多且收益最高”的挡板位，
        // 而不是只按单颗主球定位。这是多球火力保全的关键（基准测试显示旧策略浪费约 26% 接球机会）。
        if (landers.length >= 2 && !local) {
          const soon = landers.filter(f => f.res.landing.t < 1.2);
          if (soon.length >= 2) {
            const samples = g.mode === 'frenzy' ? Math.max(14, 24 - soon.length) : (this.omni ? 36 : 24);
            const multi = planMultiCatch(state, infos, { strategy: strat, samples, omni: this.omni });
            if (multi && multi.paddleX != null && multi.caught >= 2) {
              // 只有在协同位确实更优（接住更多球）时才覆盖，避免为追覆盖牺牲主球高价值反弹
              const primaryCatch = infos.filter(f => f.res.end === 'landing' && f.res.landing
                && Math.abs(f.res.landing.x - (fp.paddleX ?? -999)) <= state.paddleW / 2 + PHYSICS.BALL_RADIUS - 2).length;
              if (multi.caught > primaryCatch || (multi.caught === primaryCatch && multi.total > fp.value)) {
                fp.multiPaddleX = multi.paddleX;
                fp.multiCaught = multi.caught;
              }
            }
          }
        }
        if (!keepOld) {
          fp.planValue = fp.value;
          this.plan = fp;
          this._sig = baseSig;
          this._debug.push({ t: this._clock, kind: 'flight', value: Math.round(fp.value), kills: fp.summary ? fp.summary.now.kills : 0, local, multi: fp.multiCaught || 0 });
          if (this._debug.length > 40) this._debug.shift();
        }
        this._planAt = this._clock;
      }

      // 平顺挡板用：最新的球落点剩余时间
      this._tLandRemain = primary.res.landing.t; this._tLandAt = this._clock;

      // 自动捡道具：只在「捡完还来得及回球落点」时离开接球位
      let pick = null;
      const cp = this.plan;
      if (!critical && want && g.powerups.length && cp && cp.kind === 'flight' && !cp.flightOnly && cp.paddleX != null) {
        pick = this._pickPowerup(g, state, primary.res.landing.t, cp.paddleX, 3.0);
      }
      this.puTarget = pick;
      if (pick) { this._tLandRemain = pick.t; this._tLandAt = this._clock; }
      const ballX = (cp && cp.kind === 'flight' && !cp.flightOnly)
        ? (cp.multiPaddleX != null ? cp.multiPaddleX : (cp.paddleX ?? null)) : null;
      this.targetX = want ? (pick ? pick.x : ballX) : null;
      // AEGIS 防败保险：最早落地球拥有绝对优先权——任何道具拾取 / 多球协同都不得挤掉它
      const catchHalf = state.paddleW / 2 + PHYSICS.BALL_RADIUS - 3;
      if (want && this.targetX != null && Math.abs(primary.res.landing.x - this.targetX) > catchHalf) {
        this.targetX = primary.res.landing.x;
        this.puTarget = null;
        this._tLandRemain = primary.res.landing.t;
        this._tLandAt = this._clock;
      }
      this._autoLaserStep(g, dt, true);
      if (g.mode === 'trial' || g.mode === 'deep' || g.mode === 'custom') this._checkTrialSlowmo(g, infos, state, cp);
    }
  }

  /** 奇点慢放判定：检测人类反应极限不可达的瞬间，并生成逐条推演解说 */
  _checkTrialSlowmo(g, infos, state, cp) {
    if (!g.triggerTrialSlowmo || this.targetX == null || g.trialSlow) return;
    if (g.mode === 'deep') { this._checkDeepSlowmo(g, infos, cp); return; }
    const customCfg = g.mode === 'custom' ? (g.custom && g.custom.cfg) : null;
    if (g.mode === 'custom' && (!customCfg || customCfg.slowmo === 'off')) return;
    const p = g.paddle;
    const landings = infos.filter(f => f.res.landing && f.res.landing.t > 0.05 && f.res.landing.t < 1.0)
      .sort((a, b) => a.res.landing.t - b.res.landing.t);
    if (!landings.length) return;
    const near = landings[0];
    const tRemain = near.res.landing.t;
    const humanReach = TRIAL.HUMAN_SPEED * Math.max(0, tRemain - TRIAL.HUMAN_REACT);
    const need = Math.abs(this.targetX - p.x);
    const soon = landings.filter(f => f.res.landing.t < 0.45);
    const spread = soon.length >= 2
      ? Math.max(...soon.map(f => f.res.landing.x)) - Math.min(...soon.map(f => f.res.landing.x)) : 0;
    const multiWay = soon.length >= 2 && spread > p.w * 1.6 && (cp?.multiCaught || 0) >= 2;
    const unreachable = need > humanReach + 22;
    // 自定义「超慢放」：在高速接球瞬间也主动放慢，展示 AI 如何完成人类看不清的操作
    const customUltra = customCfg && customCfg.slowmo === 'ultra' && tRemain < 0.55;
    if (!unreachable && !multiWay && !customUltra) return;

    const aiX = this.targetX;
    const kills = cp?.summary?.now?.kills || 0;
    const reason = multiWay ? `多球协同 · 同时接 ${cp.multiCaught} 球`
      : customUltra ? `超慢拆解 · ${Math.round(g.ballSpeed)}px/s 高速接球`
      : '极限横移 · 人类来不及';
    const steps = [
      `① 逐帧推演：${tRemain.toFixed(2)}s 后落点 x=${Math.round(near.res.landing.x)}，球速 ${Math.round(g.ballSpeed)}px/s`,
      `② 人类极限：反应 ${TRIAL.HUMAN_REACT}s + ${TRIAL.HUMAN_SPEED}px/s → 仅能移动 ±${Math.round(humanReach)}px，缺口 ${Math.max(0, Math.round(need - humanReach))}px`,
      `③ AI 决策：提前锁定 x=${Math.round(aiX)}，${multiWay ? `用多球协同一次覆盖 ${cp.multiCaught} 颗落地球` : `以 4200px/s 横移 ${Math.round(need)}px 精准到位`}`,
      `④ 反弹规划：${kills ? `控角预判击碎 ${kills} 块砖` : '按挡板偏移控角'}，优先清掉最靠近失控线的威胁砖`,
    ];
    g.triggerTrialSlowmo({ reason, steps, humanReach, need, tRemain, aiX, ballX: near.res.landing.x, caught: cp?.multiCaught || 1 });
  }

  /** 极限深算慢放：展示 AI 反复计算、淘汰候选并锁定唯一突破角的全过程 */
  _checkDeepSlowmo(g, infos, cp) {
    const p = g.paddle;
    const landings = infos.filter(f => f.res.landing && f.res.landing.t > 0.03 && f.res.landing.t < 1.0)
      .sort((a, b) => a.res.landing.t - b.res.landing.t);
    if (!landings.length) return;
    const near = landings[0];
    const tRemain = near.res.landing.t;
    const need = Math.abs(this.targetX - p.x);
    const humanReach = DEEP.HUMAN_SPEED * Math.max(0, tRemain - DEEP.HUMAN_REACT);
    // 深算下球速 1280+，人类几乎必然不可达；也允许“逼近钢墙缺口”触发
    const gapX = g._gridX ? g._gridX(g.deep.gapCol) + (PHYSICS.BRICK_W + PHYSICS.BRICK_GAP) / 2 : 240;
    const nearGap = Math.abs(near.res.landing.x - gapX) < 90;
    if (need <= humanReach + 22 && !nearGap) return;
    const c = this._lastCompute || { iterations: 0, rounds: 3, candidates: DEEP.AI_BOUNCE_SAMPLES, beam: 3, offset: 0 };
    const iterations = c.iterations || 0;
    const rejected = Math.max(0, (c.candidates || 0) - 1);
    const kills = cp?.summary?.now?.kills || 0;
    const aiX = this.targetX;
    const steps = [
      `① 唯一突破口：钢墙仅第 ${g.deep.gapCol + 1}-${g.deep.gapCol + 2} 列留 ${(PHYSICS.BRICK_W + PHYSICS.BRICK_GAP) * 2 - PHYSICS.BRICK_GAP}px 缝，球速 ${Math.round(g.ballSpeed)}px/s`,
      `② 反复计算：本帧 ${iterations} 次推演（OMNI 引擎 · ${DEEP.AI_LAUNCH_SAMPLES} 发射位 / ${c.candidates || DEEP.AI_BOUNCE_SAMPLES} 反弹角 / ${DEEP.AI_DEPTH} 杆前瞻 · 1/240s 子步精算）`,
      `③ 淘汰收敛：剔除 ${rejected} 条撞钢墙弹道，角度收敛至偏移 ${(c.offset ?? 0).toFixed(2)} 的唯一突破角`,
      `④ 人类极限：${tRemain.toFixed(2)}s 内需横移 ${Math.round(need)}px + 约 0.03° 控角，人类仅能 ±${Math.round(humanReach)}px`,
      `⑤ AI 决策：提前锁定 x=${Math.round(aiX)}，预测 3 杆后${kills ? `击碎 ${kills} 块砖` : '穿缝进入目标区'}`,
      `⑥ 执行：挡板 4200px/s 到位，球穿过窄缝完成人类不可能的击打`,
    ];
    g.triggerDeepSlowmo({
      reason: '反复计算 · 唯一突破口', steps, humanReach, need, tRemain,
      aiX, ballX: near.res.landing.x,
      iterations, rounds: c.rounds || 3, candidates: c.candidates || DEEP.AI_BOUNCE_SAMPLES,
    });
  }

  _autoLaserStep(g, dt, canFire) {
    if (this.mode === 'auto' && this.autoLaser && canFire && g.hasLaser && g.laserTimer <= 0) {
      this._laserCd -= dt;
      if (this._laserCd <= 0) { this._laserCd = 0.15; g.action(); }
    } else this._laserCd = 0;
  }

  /* ---------------- 战场叠加绘制（由 Game.render 调用） ---------------- */

  draw(ctx) {
    if (!this.unlocked) return;
    const g = this.game;
    if (g.state !== 'playing') return;
    const plan = this.plan;
    if (!plan) return;
    const disp = this.save?.data?.display || {};
    const showTrail = this.showTrail && !(g.mode === 'custom' && g.custom && g.custom.cfg.trail === 'off');
    const showGhost = disp.ghost !== false;
    const showSummary = disp.summary !== false;
    const time = this._clock;

    const strokePath = (pts, color, width, dash, off, glow) => {
      if (!pts || pts.length < 2) return;
      ctx.save();
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.strokeStyle = color; ctx.lineWidth = width;
      if (dash) { ctx.setLineDash(dash); ctx.lineDashOffset = off; }
      if (glow) { ctx.shadowColor = color; ctx.shadowBlur = glow; }
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      ctx.restore();
    };
    const drawMarks = (res, color) => {
      if (!res || !res.marks || !res.marks.length) return;
      const seen = new Set(); let n = 0;
      ctx.save();
      for (const mk of res.marks) {
        if (n >= 26) break;
        if (mk.kind === 'boom') {
          ctx.strokeStyle = 'rgba(255,138,76,.9)'; ctx.lineWidth = 2;
          ctx.shadowColor = '#ff7a45'; ctx.shadowBlur = 8;
          ctx.beginPath(); ctx.arc(mk.x, mk.y, 17, 0, Math.PI * 2); ctx.stroke();
          n++; continue;
        }
        if (mk.kind !== 'kill' && mk.kind !== 'boomKill' && mk.kind !== 'boss') continue;
        const key = Math.round(mk.x / 6) + ':' + Math.round(mk.y / 6);
        if (seen.has(key)) continue; seen.add(key);
        ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.6;
        ctx.shadowColor = color; ctx.shadowBlur = 7;
        ctx.beginPath(); ctx.arc(mk.x, mk.y, mk.kind === 'boss' ? 15 : 9, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(mk.x, mk.y, 2.2, 0, Math.PI * 2); ctx.fill();
        n++;
      }
      ctx.restore();
    };
    const drawGhost = (px, landing, color) => {
      const p = g.paddle;
      const x = px - p.w / 2, y = p.y - p.h / 2;
      ctx.save();
      if (landing) {
        ctx.strokeStyle = 'rgba(143,211,255,.85)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(landing.x, landing.y + 8, 6, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(143,211,255,.85)';
        ctx.beginPath(); ctx.arc(landing.x, landing.y + 8, 2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = color === '#ffd166' ? 'rgba(255,209,102,.15)' : 'rgba(143,211,255,.13)';
      ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.setLineDash([5, 4]); ctx.lineDashOffset = -time * 18;
      ctx.shadowColor = color; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.roundRect(x, y, p.w, p.h, 7); ctx.fill(); ctx.stroke();
      ctx.setLineDash([]);
      // 指示箭头
      ctx.beginPath(); ctx.moveTo(px, y - 24); ctx.lineTo(px - 5, y - 15); ctx.lineTo(px + 5, y - 15); ctx.closePath();
      ctx.fillStyle = color; ctx.fill();
      ctx.restore();
    };

    ctx.save();
    if (showTrail && plan.kind === 'launch') {
      for (const f of plan.flights || []) strokePath(f.path, 'rgba(143,211,255,.82)', 1.7, [5, 5], -time * 30, 5);
      if (plan.bounce && plan.bounce.path) {
        strokePath(plan.bounce.path, 'rgba(255,209,102,.95)', 2.3, [8, 5], -time * 46, 9);
        drawMarks(plan.bounce, '#ffd166');
        if (plan.bounce.landing) {
          ctx.save();
          ctx.strokeStyle = 'rgba(255,209,102,.9)'; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(plan.bounce.landing.x, plan.bounce.landing.y + 8, 6, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        }
      }
    } else if (showTrail && plan.flightOnly) {
      strokePath(plan.flight?.path, 'rgba(143,211,255,.85)', 1.8, [5, 5], -time * 30, 6);
      for (const o of plan.others || []) strokePath(o.path, 'rgba(143,211,255,.5)', 1.3, [4, 5], -time * 26, 0);
    } else if (showTrail && plan.kind === 'flight') {
      for (const o of plan.others || []) strokePath(o.path, 'rgba(143,211,255,.45)', 1.3, [4, 5], -time * 26, 0);
      strokePath(plan.flight?.path, 'rgba(143,211,255,.82)', 1.7, [5, 5], -time * 30, 5);
      if (plan.bounce && plan.bounce.path) {
        strokePath(plan.bounce.path, 'rgba(255,209,102,.95)', 2.3, [8, 5], -time * 46, 9);
        drawMarks(plan.bounce, '#ffd166');
        if (plan.bounce.landing) {
          ctx.save();
          ctx.strokeStyle = 'rgba(255,209,102,.9)'; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(plan.bounce.landing.x, plan.bounce.landing.y + 8, 6, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        }
      }
    }
    if (showGhost && plan.kind === 'launch') {
      drawGhost(this._ghostX != null ? this._ghostX : plan.paddleX, null, this.mode === 'observe' ? '#8fd3ff' : '#ffd166');
    } else if (showGhost && plan.kind === 'flight' && plan.paddleX != null) {
      drawGhost(this._ghostX != null ? this._ghostX : plan.paddleX, plan.flight && plan.flight.landing, this.mode === 'observe' ? '#8fd3ff' : '#ffd166');
    }

    // 顺路捡道具：目标道具脉冲环 + 下落到挡板的拦截虚线 + 拦截点标记
    if (showTrail && this.puTarget && this.mode !== 'observe') {
      const pt = this.puTarget;
      const pu = g.powerups.find(q => q.id === pt.id || (Math.abs(q.x - pt.x) < 1 && Math.abs(q.y - (pt.y || -999)) < 1));
      const py = g.paddle.y;
      ctx.save();
      ctx.strokeStyle = 'rgba(125,255,207,.8)'; ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]); ctx.lineDashOffset = -time * 22;
      ctx.beginPath(); ctx.roundRect(pt.x - 17, py - g.paddle.h / 2 - 1, 34, g.paddle.h + 2, 5); ctx.stroke();
      ctx.setLineDash([]);
      if (pu) {
        const pr = 17 + Math.sin(time * 9) * 2.5;
        ctx.strokeStyle = '#7dffcf'; ctx.lineWidth = 2; ctx.shadowColor = '#7dffcf'; ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.arc(pu.x, pu.y, pr, 0, Math.PI * 2); ctx.stroke();
        ctx.shadowBlur = 0; ctx.setLineDash([3, 5]); ctx.lineDashOffset = -time * 30;
        ctx.strokeStyle = 'rgba(125,255,207,.5)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(pu.x, pu.y + pr); ctx.lineTo(pt.x, py - g.paddle.h / 2 - 6); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#c8fff0'; ctx.font = 'bold 10px "Segoe UI","PingFang SC",system-ui,sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText(`顺手捡 ${POWERUPS[pt.type]?.name || '道具'}`, pu.x, pu.y - pr - 4);
      }
      ctx.restore();
    }

    // 方案摘要条
    const txt = this._statusText();
    if (showSummary && txt && txt !== '推演中…' && txt !== '待机') {
      ctx.save();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      // 面板展开时避让左侧面板：摘要条右移并收窄，文字过长时自动缩小字号
      const left = this.panelOpen ? 200 : 10;
      const maxW = VIEW.W - left - 10;
      const cx = left + maxW / 2, cy = g.paddle.y - 92;
      let size = 11;
      const font = s => `bold ${s}px "Segoe UI","PingFang SC",system-ui,sans-serif`;
      ctx.font = font(size);
      let tw = ctx.measureText(txt).width;
      while (tw + 22 > maxW && size > 8) { size -= 0.5; ctx.font = font(size); tw = ctx.measureText(txt).width; }
      const w = Math.min(maxW, tw + 22);
      ctx.fillStyle = 'rgba(7,12,26,.82)';
      ctx.strokeStyle = 'rgba(255,209,102,.45)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(cx - w / 2, cy - 11, w, 22, 11); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffe6a3';
      ctx.fillText(txt, cx, cy + 0.5, w - 12);
      ctx.restore();
    }
    ctx.restore();
  }
}
