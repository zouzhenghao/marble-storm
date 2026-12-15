/**
 * rogue.js — 裂隙远征（Rogue 模式）总控
 * 负责：开局构筑 → 路线选择 → 节点执行（战斗/精英/首领/事件/商店/营火）
 *      → 遗物三选一 → 结算（星尘、排行榜、成就）；并为 game.js 提供遗物效果表。
 */
import { RELICS, RARITY, META_UPGRADES, BOSSES, ROGUE, NODE_TYPES, AFFIXES, ACHIEVEMENTS } from './config.js';
import { pick, weightedPick } from './utils.js';

/** 随机事件：每个选项的 apply(ctx) 返回 { text, color }；ctx 见 _ctx() */
const EVENTS = [
  {
    icon: '⛲', title: '星尘喷泉', text: '一汪泛着微光的泉水映入眼帘，水面倒映着流动的星海，似乎蕴含着某种力量。',
    choices: [
      { label: '痛饮泉水', desc: '回复 2 点生命', apply: ctx => { const n = ctx.heal(2); return { text: n > 0 ? `暖流涌遍全身，生命 +${n}。` : '你的生命已满，泉水只是解了渴。', color: '#7dffcf' }; } },
      { label: '打捞星币', desc: '获得 35 星币', apply: ctx => { ctx.gold(35); return { text: '泉底沉着不少星币，你捞起了 35 枚。', color: '#ffd166' }; } },
      { label: '投币许愿', desc: '花费 20 星币，随机获得一件普通 / 稀有遗物', apply: ctx => { if (ctx.run.gold < 20) return { text: '你摸遍口袋也凑不出 20 星币，只好默默许了个愿。', color: '#93a9cc' }; ctx.gold(-20); const id = ctx.relic(['common', 'rare']); return id ? { text: `星愿成真！你获得了「${RELICS[id].name}」。`, color: RARITY[RELICS[id].rarity].color } : { text: '遗物栏已满，星愿化作了 25 枚星币。', color: '#ffd166' }; } },
    ],
  },
  {
    icon: '🗿', title: '古老祭坛', text: '一座刻满未知符文的祭坛矗立在裂隙深处，低语声在耳边回荡：「以血为契，以力相赠。」',
    choices: [
      { label: '献祭生命', desc: '失去 1 点生命，获得一件稀有 / 传说遗物', apply: ctx => { if (ctx.run.lives <= 1) return { text: '你已是强弩之末，祭坛对你的血毫无兴趣。', color: '#93a9cc' }; ctx.damage(1); const id = ctx.relic(['rare', 'legendary', 'rare', 'legendary', 'legendary']); return id ? { text: `祭坛光芒大作，你获得了「${RELICS[id].name}」。`, color: RARITY[RELICS[id].rarity].color } : { text: '祭坛沉默了，留下 25 星币作为补偿。', color: '#ffd166' }; } },
      { label: '虔诚祈祷', desc: '获得 500 分', apply: ctx => { ctx.score(500); return { text: '低语平息，你感到心神宁静。+500 分。', color: '#8fd3ff' }; } },
      { label: '转身离开', desc: '什么也不做', apply: () => ({ text: '你决定不被低语诱惑，继续赶路。', color: '#93a9cc' }) },
    ],
  },
  {
    icon: '🎲', title: '赌徒的骰子', text: '一个戴着兜帽的身影拦住你，摇晃着手中的骨质骰子：「押一把？赢了翻倍，输了可要留下点东西。」',
    choices: [
      { label: '押 30 星币', desc: '50% 赢得 75 星币，50% 损失 30 星币', apply: ctx => { if (ctx.run.gold < 30) return { text: '你连 30 星币都拿不出来，兜帽人嗤笑着消失了。', color: '#93a9cc' }; ctx.gold(-30); if (Math.random() < 0.5) { ctx.gold(75); return { text: '骰子停在六点！你赢得 75 星币！', color: '#ffd166' }; } return { text: '骰子只掷出两点……你损失了 30 星币。', color: '#ff8fb1' }; } },
      { label: '拒绝', desc: '不赌为赢', apply: () => ({ text: '你摇了摇头，兜帽人耸耸肩隐入阴影。', color: '#93a9cc' }) },
    ],
  },
  {
    icon: '🔮', title: '命运水晶球', text: '一颗悬浮的水晶球在你面前缓缓旋转，球中浮现出几件若隐若现的宝物。',
    choices: [
      { label: '触碰水晶球', desc: '获得一件随机普通 / 稀有遗物', apply: ctx => { const id = ctx.relic(['common', 'common', 'rare']); return id ? { text: `宝光散去，你获得了「${RELICS[id].name}」。`, color: RARITY[RELICS[id].rarity].color } : { text: '水晶球碎裂成 25 枚星币。', color: '#ffd166' }; } },
      { label: '汲取星能', desc: '获得 40 星币', apply: ctx => { ctx.gold(40); return { text: '你把水晶球里的星能装进了口袋，+40 星币。', color: '#ffd166' }; } },
    ],
  },
  {
    icon: '🛠', title: '流浪工匠', text: '一位背着工具箱的工匠正在修补一块破损的弹珠台：「要加固一下你的装备吗？」',
    choices: [
      { label: '强化挡板', desc: '本局挡板永久加宽 8%', apply: ctx => { ctx.run.bonusWide = (ctx.run.bonusWide || 0) + 1; return { text: '工匠为挡板加装了一层合金，本局挡板宽度永久 +8%！', color: '#8fd3ff' }; } },
      { label: '购买生命核心', desc: '花费 25 星币，生命上限 +1 并回满生命', apply: ctx => { if (ctx.run.gold < 25) return { text: '工匠摊手：「没星币可不干活。」', color: '#93a9cc' }; ctx.gold(-25); ctx.run.maxLives = Math.min(9, ctx.run.maxLives + 1); ctx.run.lives = ctx.run.maxLives; ctx.heal(0); return { text: `工匠递给你一枚能量核心：生命上限 +1 并回满（当前 ${ctx.run.lives} 点）。`, color: '#7dffcf' }; } },
      { label: '离开', desc: '什么也不做', apply: () => ({ text: '你谢过工匠，继续上路。', color: '#93a9cc' }) },
    ],
  },
  {
    icon: '🌌', title: '裂隙回响', text: '空气中传来奇异的回响，仿佛另一个时空的你正在战斗。',
    choices: [
      { label: '倾听回响', desc: '获得 800 分', apply: ctx => { ctx.score(800); return { text: '你从回响中领悟了弹珠的韵律，+800 分。', color: '#c9a3ff' }; } },
      { label: '汲取余波', desc: '回复 1 点生命并获得 20 星币', apply: ctx => { const n = ctx.heal(1); ctx.gold(20); return { text: `回响治愈了你${n ? '（生命 +1）' : ''}，还留下 20 星币。`, color: '#7dffcf' }; } },
    ],
  },
  {
    icon: '🧪', title: '不稳定药剂', text: '一瓶冒着气泡的紫色药剂放在石台上，标签潦草地写着：「效果未知，后果自负。」',
    choices: [
      { label: '一饮而尽', desc: '随机：回复 2 生命 / 获得普通遗物 / 损失 1 生命', apply: ctx => { const r = Math.random(); if (r < 0.4) { const n = ctx.heal(2); return { text: n > 0 ? `药剂意外地甘甜，生命 +${n}。` : '药剂意外地甘甜，但你的生命已经满了。', color: '#7dffcf' }; } if (r < 0.75) { const id = ctx.relic(['common']); return id ? { text: `药剂在你体内结晶成一件遗物：「${RELICS[id].name}」。`, color: '#8fd3ff' } : { text: '药剂化作了 25 枚星币。', color: '#ffd166' }; } const before = ctx.run.lives; ctx.damage(1); return { text: before > ctx.run.lives ? '翻江倒海的腹痛……生命 -1。' : '翻江倒海的腹痛……你只剩最后一口气，药剂没能再夺走什么。', color: '#ff8fb1' }; } },
      { label: '不碰为妙', desc: '安全离开', apply: () => ({ text: '你明智地绕开了那瓶药剂。', color: '#93a9cc' }) },
    ],
  },
  {
    icon: '🧳', title: '星尘商队', text: '一队披着星纹斗篷的商人在裂隙边扎营，为首的商人掀开箱盖：「生命核心、护身宝物——当然，都要星币。」',
    choices: [
      { label: '购买生命核心', desc: '花费 35 星币，生命上限 +1 并回满生命', apply: ctx => { if (ctx.run.gold < 35) return { text: '你数了数星币，商人的笑容淡了下去：「下次带够了再来。」', color: '#93a9cc' }; ctx.gold(-35); ctx.run.maxLives = Math.min(9, ctx.run.maxLives + 1); ctx.run.lives = ctx.run.maxLives; ctx.heal(0); return { text: `商人递来一枚温热的生命核心：生命上限 +1 并回满（当前 ${ctx.run.lives} 点）。`, color: '#7dffcf' }; } },
      { label: '护送商队', desc: '获得 45 星币', apply: ctx => { ctx.gold(45); return { text: '你护送商队穿过了一段乱流，商人塞给你 45 枚星币作为谢礼。', color: '#ffd166' }; } },
      { label: '以血换宝', desc: '失去 1 点生命，获得一件随机普通 / 稀有遗物', apply: ctx => { if (ctx.run.lives <= 1) return { text: '商人看了看你苍白的脸色，摇摇头：「这买卖还是算了。」', color: '#93a9cc' }; ctx.damage(1); const id = ctx.relic(['common', 'common', 'rare']); return id ? { text: `商人取走一缕星辉，递上一件遗物：「${RELICS[id].name}」。`, color: RARITY[RELICS[id].rarity].color } : { text: '商人的宝箱已经空了，他赔给你 25 枚星币。', color: '#ffd166' }; } },
    ],
  },
  {
    icon: '🔭', title: '观星台', text: '一座废弃的观星台悬在裂隙边缘，星图仪仍在缓慢转动，镜片里映出无数条弹珠的轨迹。',
    choices: [
      { label: '观测星轨', desc: '获得 600 分并回复 1 点生命', apply: ctx => { ctx.score(600); const n = ctx.heal(1); return { text: `你在星轨中看清了弹珠的去向，+600 分${n ? '，生命 +1' : ''}。`, color: '#8fd3ff' }; } },
      { label: '拆解镜片', desc: '获得 30 星币', apply: ctx => { ctx.gold(30); return { text: '你把仍然完好的星图镜片拆下来卖给了商会，+30 星币。', color: '#ffd166' }; } },
      { label: '纵身跃入星图', desc: '50% 获得一件稀有 / 传说遗物，否则失去 1 点生命', apply: ctx => { if (ctx.run.lives <= 1) return { text: '星图的光芒太过危险，你现在的状态承受不起一次跌落。', color: '#93a9cc' }; if (Math.random() < 0.5) { const id = ctx.relic(['rare', 'rare', 'legendary']); return id ? { text: `星图将一件遗物送到了你手中：「${RELICS[id].name}」。`, color: RARITY[RELICS[id].rarity].color } : { text: '星图化作了 25 枚星币，轻轻落在你掌心。', color: '#ffd166' }; } ctx.damage(1); return { text: '星光骤然熄灭，你从半空跌落——生命 -1。', color: '#ff8fb1' }; } },
    ],
  },
];

export class RogueManager {
  constructor({ save, audio, game }) {
    this.save = save;
    this.audio = audio;
    this.game = game;
    this.run = null;
  }

  /* ---------------- 查询 ---------------- */

  metaLv(key) { return this.save.metaLevel(key); }
  has(id) { return !!(this.run && this.run.relics.some(r => r.id === id)); }
  stacks(id) {
    const cur = this.run && this.run.relics.find(r => r.id === id);
    return cur ? cur.stacks : 0;
  }
  _canTake(id) {
    const def = RELICS[id];
    if (!def) return false;
    const cur = this.run.relics.find(r => r.id === id);
    return !cur || cur.stacks < def.max;
  }

  _grant(id, silent = false) {
    const def = RELICS[id];
    if (!def || !this.run) return false;
    const cur = this.run.relics.find(r => r.id === id);
    if (cur) {
      if (cur.stacks >= def.max) return false;
      cur.stacks++;
    } else this.run.relics.push({ id, stacks: 1 });
    this.save.markRelicSeen(id);
    if (!silent) this.audio.play('relic');
    return true;
  }

  _unlock(id) {
    if (this.save.awardAchievement(id)) {
      const a = ACHIEVEMENTS.find(x => x.id === id);
      if (a) { this.audio.play('achievement'); this.game.on.achievement?.(a); }
    }
  }

  status() {
    const run = this.run;
    if (!run) return null;
    return {
      floor: run.floor, floorMax: run.floorMax, score: run.score, gold: run.gold,
      lives: run.lives, maxLives: run.maxLives,
      relics: run.relics.map(r => ({
        id: r.id, stacks: r.stacks, icon: RELICS[r.id].icon, name: RELICS[r.id].name,
        rarity: RELICS[r.id].rarity, desc: RELICS[r.id].desc,
      })),
    };
  }

  /** 组装本场战斗的遗物效果表（game.js 直接读取） */
  buildCombatMods() {
    const s = id => this.stacks(id), h = id => this.has(id);
    const run = this.run;
    return {
      wide: s('wide') + (run ? (run.bonusWide || 0) : 0),
      bounty: s('bounty'),
      comboPer: Math.max(1, 3 - s('combo')),
      critChance: s('crit') ? 0.15 + 0.10 * (s('crit') - 1) : 0,
      lucky: s('lucky'),
      magnet: s('magnet'),
      heart: s('heart'),
      laserInterval: s('laser') ? Math.max(2.4, 6 - 1.2 * s('laser')) : 0,
      shield: s('shield'),
      bombEvery: s('bomb') ? Math.max(4, 10 - 2 * s('bomb')) : 0,
      fireEvery: s('fire') ? Math.max(2, 5 - s('fire')) : 0,
      golden: s('golden') ? 1 + 2 * s('golden') : 0,
      multi: s('multi'),
      mirror: h('mirror') ? 1 : 0,
      vampireEvery: s('vampire') ? 40 - 10 * s('vampire') : 0,
      vampireMax: s('vampire'),
      timeMul: 1 + (s('time') ? 0.4 + 0.3 * (s('time') - 1) : 0),
      stormThreshold: h('storm') ? 12 : 0,
      supernova: h('supernova'),
      infinite: h('infinite'),
      phoenix: h('phoenix'),
    };
  }

  /* ---------------- 开局 ---------------- */

  startRun() {
    const meta = this.save.data.meta || {};
    const maxLives = 3 + (meta.vigor || 0);
    const gold = 20 + 30 * (meta.purse || 0);
    this.run = {
      floor: 1, floorMax: ROGUE.FLOORS, score: 0,
      gold, goldEarned: 0, lives: maxLives, maxLives,
      relics: [], rerolls: meta.reroll || 0,
      phoenixUsed: false, metaReviveUsed: false, bonusWide: 0,
      nodeType: 'battle', affixes: [], route: null, offers: null, event: null, shop: null,
      rewardTitle: '', rewardSub: '', maxCombo: 0, startTime: Date.now(),
    };
    if (meta.vault) {
      const commons = Object.values(RELICS).filter(r => r.rarity === 'common');
      this._grant(pick(commons).id, true);
    }
    this._unlock('rogueStart');
    this.save.data.rogueBest.runs = (this.save.data.rogueBest.runs || 0) + 1;
    this.save.save();
    this.audio.play('ui');
    this.game.startRogueBattle();
  }

  /* ---------------- 战斗结算（由 game._rogueClear 触发） ---------------- */

  onBattleClear(data) {
    const run = this.run;
    if (!run) return;
    run.score = data.score;
    run.maxCombo = Math.max(run.maxCombo || 0, data.maxCombo || 0);
    const totalGold = data.battleGold;
    run.gold += totalGold;
    run.goldEarned += totalGold;
    run.lastBattleGold = totalGold;

    const heart = this.stacks('heart');
    if (heart) this._ctx().heal(heart);

    const isBoss = data.nodeType === 'boss';
    if (isBoss) {
      this._unlock('rogueBoss');
      this._ctx().heal(1);
      let offers = this.rollRelics(3, { legendaryOnly: true });
      if (!offers.length) offers = this.rollRelics(3, { bias: 20 });
      run.offers = offers;
      const bi = ROGUE.BOSS_FLOORS.indexOf(data.floor);
      const bossName = BOSSES[bi] ? BOSSES[bi].name : '首领';
      run.rewardTitle = `👑 ${bossName} 击破！`;
      run.rewardSub = `本场收获 +${totalGold} 🪙 · 选择一件传说遗物`;
    } else {
      run.offers = this.rollRelics(3, { bias: data.nodeType === 'elite' ? 18 : 0 });
      run.rewardTitle = data.nodeType === 'elite' ? '💀 精英击破！' : '⚔ 战斗胜利！';
      run.rewardSub = `本场收获 +${totalGold} 🪙 · 选择一件遗物带走`;
    }
    this.save.save();
    this.game.on.screen?.('rogueReward', this.rewardData());
  }

  rewardData() {
    const run = this.run;
    return {
      title: run.rewardTitle, sub: run.rewardSub,
      offers: (run.offers || []).map(id => ({ ...RELICS[id], id, owned: this.stacks(id) })),
      rerolls: run.rerolls, skipGold: ROGUE.SKIP_GOLD,
      status: this.status(),
    };
  }

  /** 按稀有度随机滚动遗物（去重、跳过已满层） */
  rollRelics(count, { legendaryOnly = false, bias = 0, exclude = [] } = {}) {
    const fortune = this.metaLv('fortune');
    const out = [];
    const taken = new Set(exclude);
    let guard = 0;
    while (out.length < count && guard++ < 80) {
      let rarity;
      if (legendaryOnly) rarity = 'legendary';
      else {
        const w = {
          common: Math.max(18, 64 - fortune * 10 - bias * 0.5),
          rare: 30 + fortune * 10 + bias * 0.5,
          legendary: 5 + bias * 0.3 + fortune * 1.5,
        };
        rarity = weightedPick(Object.entries(w).map(([k, v]) => ({ k, w: Math.max(0, v) }))).k;
      }
      const entries = Object.entries(RELICS).filter(([id, r]) => r.rarity === rarity && !taken.has(id) && this._canTake(id));
      if (!entries.length) {
        if (legendaryOnly) break;
        continue;
      }
      const [id] = pick(entries);
      out.push(id); taken.add(id);
    }
    out.forEach(id => this.save.markRelicSeen(id));
    return out;
  }

  chooseReward(idx) {
    const run = this.run;
    if (!run || !run.offers) return;
    const id = run.offers[idx];
    if (!id) return;
    this._grant(id, true);
    this.audio.play('relic');
    this.game.on.toast?.(`获得遗物：${RELICS[id].name}`, RARITY[RELICS[id].rarity].color, 2400);
    run.offers = null;
    this.save.save();
    this._afterNode();
  }

  skipReward() {
    const run = this.run;
    if (!run || !run.offers) return;
    run.gold += ROGUE.SKIP_GOLD;
    run.goldEarned += ROGUE.SKIP_GOLD;
    run.offers = null;
    this.audio.play('powerup');
    this.game.on.toast?.(`跳过奖励：+${ROGUE.SKIP_GOLD} 星币`, '#ffd166');
    this.save.save();
    this._afterNode();
  }

  rerollReward() {
    const run = this.run;
    if (!run || !run.offers || run.rerolls <= 0) return;
    run.rerolls--;
    let offers = run.nodeType === 'boss' ? this.rollRelics(3, { legendaryOnly: true }) : this.rollRelics(3, { bias: run.nodeType === 'elite' ? 18 : 0 });
    if (!offers.length) offers = this.rollRelics(3, { bias: 20 });
    run.offers = offers;
    this.audio.play('ui');
    this.save.save();
    this.game.on.screen?.('rogueReward', this.rewardData());
  }

  /* ---------------- 路线 ---------------- */

  _afterNode() {
    const run = this.run;
    if (!run) return;
    if (run.floor >= run.floorMax) { this.finish('victory'); return; }
    this.generateRoute(run.floor + 1);
    this.game.on.screen?.('rogueRoute', this.routeData());
  }

  _rollAffixes(floor, nodeType) {
    const count = nodeType === 'elite' ? 2 : (floor >= 3 && Math.random() < 0.65 ? 1 : 0);
    const pool = Object.keys(AFFIXES);
    const out = [];
    while (out.length < count && out.length < pool.length) {
      const k = pick(pool);
      if (!out.includes(k)) out.push(k);
    }
    return out;
  }

  generateRoute(nextFloor) {
    const run = this.run;
    if (ROGUE.BOSS_FLOORS.includes(nextFloor)) {
      const bi = ROGUE.BOSS_FLOORS.indexOf(nextFloor);
      const boss = BOSSES[bi] || BOSSES[0];
      run.route = [{ ...NODE_TYPES.boss, type: 'boss', name: `首领 · ${boss.name}`, icon: boss.icon, desc: boss.desc, floor: nextFloor, risk: '极高', affixes: [] }];
      return;
    }
    const bag = ['battle', ...(nextFloor >= 2 ? ['elite', 'event', 'shop'] : []), ...(nextFloor >= 3 ? ['campfire'] : [])];
    const W = { battle: 46, elite: 20, event: 15, shop: 11, campfire: 10 };
    const chosen = [];
    let pool = bag.slice();
    while (chosen.length < 3 && pool.length) {
      const t = weightedPick(pool.map(k => ({ k, w: W[k] }))).k;
      pool = pool.filter(x => x !== t);
      chosen.push({ ...NODE_TYPES[t], type: t, floor: nextFloor, affixes: [] });
    }
    if (!chosen.some(n => n.type === 'battle' || n.type === 'elite')) {
      chosen[0] = { ...NODE_TYPES.battle, type: 'battle', floor: nextFloor, affixes: [] };
    }
    for (const n of chosen) {
      if (n.type === 'battle' || n.type === 'elite') n.affixes = this._rollAffixes(nextFloor, n.type);
    }
    run.route = chosen;
  }

  routeData() {
    const run = this.run;
    const nextFloor = run.route && run.route[0] ? run.route[0].floor : run.floor + 1;
    return { nextFloor, route: run.route || [], status: this.status() };
  }

  chooseNode(idx) {
    const run = this.run;
    if (!run || !run.route) return;
    const node = run.route[idx];
    if (!node) return;
    run.floor = node.floor;
    run.nodeType = node.type;
    run.affixes = node.affixes || [];
    run.route = null;
    this.audio.play('ui');
    switch (node.type) {
      case 'battle': case 'elite': case 'boss':
        this.game.startRogueBattle(); break;
      case 'event':
        this._openEvent(); break;
      case 'shop':
        this._openShop(); break;
      case 'campfire':
        this.game.on.screen?.('rogueCampfire', { status: this.status() }); break;
    }
  }

  /* ---------------- 事件 ---------------- */

  _ctx() {
    const run = this.run;
    const heal = n => {
      const before = run.lives;
      const cap = Math.max(1, run.maxLives || 9);
      run.lives = Math.min(cap, run.lives + n);
      this.game.lives = run.lives;
      return run.lives - before;
    };
    const gold = n => { run.gold = Math.max(0, run.gold + n); if (n > 0) run.goldEarned += n; };
    // 事件里的「失去生命」最低留 1 点：生命归零只应发生在战斗掉球
    const damage = n => { run.lives = Math.max(1, run.lives - n); this.game.lives = run.lives; return run.lives; };
    const score = n => { run.score = Math.max(0, run.score + n); this.game.score = run.score; };
    const relic = rar => {
      const set = Array.isArray(rar) ? rar : [rar];
      const entries = Object.entries(RELICS).filter(([id, r]) => set.includes(r.rarity) && this._canTake(id));
      if (!entries.length) { gold(25); return null; }
      const [id] = pick(entries);
      this._grant(id, true);
      return id;
    };
    return { run, heal, gold, damage, score, relic };
  }

  _openEvent() {
    const ev = pick(EVENTS);
    this.run.event = { def: ev, result: null };
    this.game.on.screen?.('rogueEvent', {
      event: { icon: ev.icon, title: ev.title, text: ev.text, choices: ev.choices.map(c => ({ label: c.label, desc: c.desc })) },
      status: this.status(),
    });
  }

  eventChoice(i) {
    const run = this.run;
    const st = run && run.event;
    if (!st || st.result) return;
    const ch = st.def.choices[i];
    if (!ch) return;
    const res = ch.apply(this._ctx()) || { text: '……什么也没有发生。', color: '#93a9cc' };
    st.result = res;
    this.audio.play('ui');
    this.save.save();
    this.game.on.screen?.('rogueEvent', {
      event: { icon: st.def.icon, title: st.def.title, text: st.def.text, choices: [] },
      result: res, status: this.status(),
    });
  }

  eventContinue() {
    if (!this.run || !this.run.event) return;
    this.run.event = null;
    this._afterNode();
  }

  /* ---------------- 商店 ---------------- */

  _openShop() {
    const run = this.run;
    const offers = [];
    for (let k = 0; k < 2; k++) {
      const ids = this.rollRelics(1, { bias: 8 + run.floor + k * 10, exclude: offers.map(o => o.id).filter(Boolean) });
      if (!ids.length) continue;
      const r = RELICS[ids[0]];
      const price = { common: 42, rare: 74, legendary: 118 }[r.rarity] || 42;
      offers.push({ kind: 'relic', id: ids[0], price, sold: false });
    }
    offers.push({ kind: 'heal', name: '生命修复', icon: '❤', desc: '回复 1 点生命', price: 28, color: '#ff8fb1', sold: false });
    offers.push({ kind: 'maxlife', name: '生命扩容', icon: '✚', desc: '生命上限 +1 并回满生命', price: 58, color: '#7dffcf', sold: false });
    run.shop = { offers };
    this.game.on.screen?.('rogueShop', this.shopData());
  }

  shopData() {
    const run = this.run;
    if (!run || !run.shop) return null;
    return {
      gold: run.gold, status: this.status(),
      offers: run.shop.offers.map(o => o.kind === 'relic' ? { ...RELICS[o.id], kind: 'relic', price: o.price, sold: o.sold } : { ...o }),
    };
  }

  shopBuy(idx) {
    const run = this.run;
    const o = run && run.shop && run.shop.offers[idx];
    if (!o || o.sold) return;
    if (run.gold < o.price) { this.game.on.toast?.('星币不足！', '#ff8fb1'); return; }
    run.gold -= o.price;
    o.sold = true;
    if (o.kind === 'relic') {
      this._grant(o.id, true);
      this.audio.play('relic');
      this.game.on.toast?.(`购得遗物：${RELICS[o.id].name}`, RARITY[RELICS[o.id].rarity].color, 2200);
    } else if (o.kind === 'heal') {
      const n = this._ctx().heal(1);
      this.audio.play('powerup');
      this.game.on.toast?.(`生命 +${n}`, '#7dffcf');
    } else if (o.kind === 'maxlife') {
      run.maxLives = Math.min(9, run.maxLives + 1);
      run.lives = run.maxLives;
      this.game.lives = run.lives;
      this.audio.play('powerup');
      this.game.on.toast?.('生命上限 +1 并回满！', '#7dffcf');
    }
    this.save.save();
    this.game.on.screen?.('rogueShop', this.shopData());
  }

  leaveShop() {
    if (!this.run) return;
    this.run.shop = null;
    this._afterNode();
  }

  /* ---------------- 营火 ---------------- */

  campfireChoice(i) {
    const run = this.run;
    if (!run) return;
    if (i === 0) {
      const n = this._ctx().heal(2);
      this.audio.play('powerup');
      this.game.on.toast?.(`🔥 休整完毕：生命 +${n}`, '#7dffcf', 2200);
    } else {
      const id = this._ctx().relic(['common', 'rare']);
      if (id) {
        this.audio.play('relic');
        this.game.on.toast?.(`🔨 锻造成功：获得「${RELICS[id].name}」`, RARITY[RELICS[id].rarity].color, 2400);
      } else {
        this.audio.play('powerup');
        this.game.on.toast?.('🔨 遗物栏已满，获得 25 星币', '#ffd166', 2200);
      }
    }
    this.save.save();
    this._afterNode();
  }

  /* ---------------- 复活 / 结束 ---------------- */

  useMetaRevive() {
    const run = this.run;
    if (!run || !this.metaLv('revive') || run.metaReviveUsed) return false;
    run.metaReviveUsed = true;
    run.lives = 1;
    this.game.lives = 1;
    this.audio.play('win');
    this.game.on.toast?.('🕊 星尘祝福：你被星光拉回了战场！', '#7dffcf', 3000);
    return true;
  }

  defeat() { this.finish('defeat'); }
  abandon() { this.finish('abandon'); }

  finish(reason) {
    const run = this.run;
    if (!run) return;
    this.run = null;
    const victory = reason === 'victory';
    const dust = Math.round(run.floor * 8 + run.score / 700 + (victory ? 80 : 0));
    const d = this.save.data;
    d.dust = (d.dust || 0) + dust;
    d.dustTotal = (d.dustTotal || 0) + dust;
    const prevBest = d.rogueBest.bestScore || 0;
    const isRecord = run.score > prevBest;
    d.rogueBest.bestScore = Math.max(prevBest, run.score);
    d.rogueBest.bestFloor = Math.max(d.rogueBest.bestFloor || 0, run.floor);
    if (victory) d.rogueBest.wins = (d.rogueBest.wins || 0) + 1;

    const entry = { name: d.playerName || '弹珠侠', score: run.score, floor: run.floor, victory, date: Date.now() };
    d.rogueLeaderboard.push(entry);
    d.rogueLeaderboard.sort((a, b) => b.score - a.score);
    d.rogueLeaderboard = d.rogueLeaderboard.slice(0, 10);
    const rank = d.rogueLeaderboard.indexOf(entry);

    if (victory) this._unlock('rogueWin');
    if (run.floor >= 10) this._unlock('rogueFloor10');
    this.save.save();

    this.audio.stopMusic();
    this.audio.play(victory ? 'win' : 'lose');
    this.game.state = 'summary';
    this.game.on.screen?.('rogueSummary', {
      reason, victory, floor: run.floor, floorMax: run.floorMax,
      score: run.score, gold: run.gold, goldEarned: run.goldEarned,
      dust, isRecord, rank,
      relics: run.relics.map(r => ({ ...RELICS[r.id], id: r.id, stacks: r.stacks })),
      best: d.rogueBest.bestScore,
    });
  }
}
