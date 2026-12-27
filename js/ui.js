/** ui.js — 界面层：HUD + 经典菜单/暂停/结算/引导/商店/成就/排行/设置 + 远征（Rogue）全套界面 */
import {
  LEVELS, UPGRADES, BALL_TYPES, ACHIEVEMENTS, RELICS, RARITY, META_UPGRADES,
  ROGUE, NODE_TYPES, AFFIXES, CUSTOM_OPTIONS, CUSTOM_PRESETS, DISPLAY_DEFAULT,
} from './config.js';
import { clamp } from './utils.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const stars = n => '★'.repeat(n) + '☆'.repeat(Math.max(0, 3 - n));
const DISPLAY_LABELS = {
  trail: '弹道轨迹', ghost: '幽灵挡板', summary: '推演摘要',
  redline: '人类红线', commentary: '慢放解说', engine: '算力角标',
};

export class UI {
  constructor({ save, audio, game, input, rogue }) {
    this.save = save; this.audio = audio; this.game = game; this.input = input; this.rogue = rogue;
    this.assist = null;
    this.root = $('#overlay');
    this.hud = $('#hud');
    this.toastBox = $('#toastBox');
    this.achieveBox = $('#achieveBox');
    this.displayOpen = false;
    this.current = null;
    this._relicKey = '';
    this._buffKey = '';
    this._bindStatic();
    this._renderDisplayPanel();
  }

  _bindStatic() {
    $('#btnPause')?.addEventListener('click', () => { this.audio.play('ui'); this.game.togglePause(); });
    $('#btnDisplay')?.addEventListener('click', e => {
      e.stopPropagation();
      this.audio.play('ui');
      this.displayOpen = !this.displayOpen;
      this._renderDisplayPanel();
    });
    $('#displayPanel')?.addEventListener('click', e => {
      e.stopPropagation();
      const btn = e.target.closest('[data-disp]');
      if (btn) {
        const k = btn.dataset.disp;
        this.setDisplay(k, !this.save.data.display[k]);
      } else if (e.target.closest('.dp-close')) {
        this.displayOpen = false;
        this._renderDisplayPanel();
      }
    });
  }

  /** 显示自定义：任何模式、包括 AI 锁定接管的试炼/深算中都可随时切换 */
  setDisplay(key, val) {
    if (!this.save.setDisplay(key, val)) return;
    const d = this.save.data.display;
    if (this.assist) this.assist.showTrail = d.trail;
    if (this.game.custom && this.game.custom.cfg) this.game.custom.cfg.trail = d.trail ? 'on' : 'off';
    // 局内切换轨迹后同步自定义配置，返回实验室时摘要与选项保持一致
    if (key === 'trail') {
      const cfg = { ...this.save.data.customConfig, trail: d.trail ? 'on' : 'off' };
      this.save.saveCustomConfig(cfg);
    }
    this._renderDisplayPanel();
    this.toast(`${DISPLAY_LABELS[key] || '显示项'}：${d[key] ? '已显示' : '已隐藏'}`, '#8fd3ff', 1200);
  }

  toggleTrail() { this.setDisplay('trail', !this.save.data.display.trail); }

  _renderDisplayPanel() {
    const btn = $('#btnDisplay'), panel = $('#displayPanel');
    if (!btn || !panel) return;
    const d = this.save.data.display;
    btn.style.display = this.current === 'playing' ? '' : 'none';
    btn.classList.toggle('off', !d.trail);
    const btnTxt = d.trail ? '◈ 显示' : '◈ 隐藏轨迹';
    if (btn.textContent !== btnTxt) btn.textContent = btnTxt;
    panel.style.display = (this.displayOpen && this.current === 'playing') ? 'block' : 'none';
    const key = Object.keys(DISPLAY_DEFAULT).map(k => `${k}:${d[k] ? 1 : 0}`).join('|');
    if (this._dispKey === key) return;
    this._dispKey = key;
    const chips = Object.keys(DISPLAY_DEFAULT).map(k =>
      `<button class="dp-chip ${d[k] ? 'on' : ''}" data-disp="${k}">${d[k] ? '✓ ' : ''}${DISPLAY_LABELS[k]}</button>`).join('');
    panel.innerHTML = `<div class="dp-head"><b>⚙ 显示自定义</b><span>全模式通用</span><button class="dp-close" title="收起">×</button></div>
      <div class="dp-row">${chips}</div>
      <div class="dp-foot">随时显示 / 隐藏 AI 弹道轨迹、落点幽灵板与慢放解说 · 按 <b>T</b> 一键切换轨迹</div>`;
  }

  show(name, data) {
    this.current = name;
    this.input.setActive(name === 'playing');
    this.hud.style.display = name === 'playing' ? 'flex' : 'none';
    if (name !== 'playing') this.displayOpen = false;
    this._renderDisplayPanel();
    if (name === 'playing') { this.root.innerHTML = ''; this.root.classList.add('hidden'); return; }
    this.root.classList.remove('hidden');
    const render = {
      menu: () => this._menu(),
      levelSelect: () => this._levelSelect(),
      tutorial: () => this._tutorial(),
      paused: () => this._paused(),
      levelClear: () => this._levelClear(data),
      gameOver: () => this._gameOver(data),
      endlessWave: () => this._endlessWave(data),
      endlessOver: () => this._endlessOver(data),
      endlessBoard: () => this._endlessBoard(),
      fallWave: () => this._fallWave(data),
      fallOver: () => this._fallOver(data),
      fallBoard: () => this._fallBoard(),
      frenzyWave: () => this._frenzyWave(data),
      frenzyOver: () => this._frenzyOver(data),
      frenzyBoard: () => this._frenzyBoard(),
      trialWave: () => this._trialWave(data),
      trialOver: () => this._trialOver(data),
      trialWin: () => this._trialWin(data),
      trialBoard: () => this._trialBoard(),
      deepWave: () => this._deepWave(data),
      deepOver: () => this._deepOver(data),
      deepWin: () => this._deepWin(data),
      deepBoard: () => this._deepBoard(),
      customLab: () => this._customLab(),
      customWave: () => this._customWave(data),
      customOver: () => this._customOver(data),
      shop: () => this._shop(),
      achievements: () => this._achievements(),
      leaderboard: () => this._leaderboard(),
      settings: () => this._settings(),
      // ── 远征 ──
      rogueHub: () => this._rogueHub(),
      rogueReward: () => this._rogueReward(data),
      rogueRoute: () => this._rogueRoute(data),
      rogueEvent: () => this._rogueEvent(data),
      rogueShop: () => this._rogueShop(data),
      rogueCampfire: () => this._rogueCampfire(data),
      rogueSummary: () => this._rogueSummary(data),
      metaShop: () => this._metaShop(),
      relicCodex: () => this._relicCodex(),
      rogueBoard: () => this._rogueBoard(),
    }[name];
    if (render) { this.root.innerHTML = render(); this._wire(); }
  }

  _wire() {
    this.root.querySelectorAll('[data-act]').forEach(btn => {
      btn.addEventListener('click', () => { this.audio.init(); this.audio.play('ui'); this._act(btn.dataset.act, btn.dataset.val); });
    });
  }

  _act(act, val) {
    const g = this.game, rg = this.rogue;
    switch (act) {
      /* 经典 */
      case 'play': g.startLevel(0, true); break;
      case 'continue': g.startLevel(clamp(this.save.data.unlockedLevel, 0, LEVELS.length - 1), true); break;
      case 'endless': case 'endlessAgain': g.startEndless(); break;
      case 'endlessNext': g.nextWave(); break;
      case 'endlessBoard': this.show('endlessBoard'); break;
      case 'fall': case 'fallAgain': g.startFall(); break;
      case 'fallNext': g.nextWave(); break;
      case 'fallBoard': this.show('fallBoard'); break;
      case 'frenzy': case 'frenzyAgain': g.startFrenzy(); break;
      case 'frenzyNext': g.nextWave(); break;
      case 'frenzyBoard': this.show('frenzyBoard'); break;
      case 'trial': case 'trialAgain': g.startTrial(); break;
      case 'trialNext': g.nextWave(); break;
      case 'trialBoard': this.show('trialBoard'); break;
      case 'deep': case 'deepAgain': g.startDeep(); break;
      case 'deepNext': g.nextWave(); break;
      case 'deepBoard': this.show('deepBoard'); break;
      case 'customLab': this.show('customLab'); break;
      case 'displaySet': {
        this.setDisplay(val, !this.save.data.display[val]);
        this.show('customLab');
        break;
      }
      case 'customPreset': {
        const preset = CUSTOM_PRESETS.find(p => p.id === val);
        if (preset) {
          this.save.saveCustomConfig(preset.cfg);
          if (preset.cfg.trail) this.setDisplay('trail', preset.cfg.trail === 'on');
          this.show('customLab');
        }
        break;
      }
      case 'customSet': {
        const [key, raw] = (val || '').split('=');
        if (key && raw !== undefined) {
          const cfg = { ...this.save.data.customConfig };
          cfg[key] = (key === 'balls' || key === 'aiDepth') ? Number(raw) : raw;
          this.save.saveCustomConfig(cfg);
          if (key === 'trail') this.setDisplay('trail', raw === 'on');
          this.show('customLab');
        }
        break;
      }
      case 'customStart': g.startCustom(this.save.data.customConfig); break;
      case 'customDemo': g.startCustom(this.save.data.customConfig, true); break;
      case 'customNext': g.nextWave(); break;
      case 'levels': this.show('levelSelect'); break;
      case 'level': g.startLevel(Number(val), true); break;
      case 'tutorial': this.show('tutorial'); break;
      case 'shop': this.show('shop'); break;
      case 'achievements': this.show('achievements'); break;
      case 'leaderboard': this.show('leaderboard'); break;
      case 'settings': this.show('settings'); break;
      case 'menu': g.toMenu(); break;
      case 'backToPause': this.show('paused'); break;
      case 'resume': g.togglePause(); break;
      case 'retry': g.retryLevel(); break;
      case 'restart': g.startLevel(g.levelIndex, true); break;
      case 'next': g.nextLevel(); break;
      case 'buy': if (this.save.buyUpgrade(val)) { this.audio.play('powerup'); this.toast(`${UPGRADES[val].name} 升级成功！`, '#7dffcf'); this.show('shop'); } else this.toast('星星不足或已满级', '#ff8fb1'); break;
      case 'toggleSound': this.save.data.settings.sound = !this.save.data.settings.sound; this.save.save(); this.audio.syncSettings(); this.show('settings'); break;
      case 'toggleMusic': this.save.data.settings.music = !this.save.data.settings.music; this.save.save(); this.audio.syncSettings(); this.show('settings'); break;
      case 'toggleShake': this.save.data.settings.shake = !this.save.data.settings.shake; this.save.save(); this.show('settings'); break;
      case 'reset':
        if (window.confirm('确定要清空全部存档、成就、排行榜和远征进度吗？此操作不可撤销。')) { this.save.reset(); this.audio.syncSettings(); this.toast('存档已清空', '#ff8fb1'); this.show('menu'); }
        break;
      case 'setName': {
        const inp = $('#nameInput'); const v = inp?.value.trim();
        if (v) { this.save.data.playerName = v.slice(0, 12); this.save.save(); this.toast('昵称已保存', '#7dffcf'); }
        this.show('settings');
        break;
      }

      /* 远征 */
      case 'rogueHub': this.show('rogueHub'); break;
      case 'rogueStart': case 'rogueAgain': rg.startRun(); break;
      case 'rogueMeta': this.show('metaShop'); break;
      case 'rogueCodex': this.show('relicCodex'); break;
      case 'rogueBoard': this.show('rogueBoard'); break;
      case 'rogueChooseReward': rg.chooseReward(Number(val)); break;
      case 'rogueSkipReward': rg.skipReward(); break;
      case 'rogueReroll': rg.rerollReward(); break;
      case 'rogueRoute': rg.chooseNode(Number(val)); break;
      case 'rogueEventChoice': rg.eventChoice(Number(val)); break;
      case 'rogueEventContinue': rg.eventContinue(); break;
      case 'rogueShopBuy': rg.shopBuy(Number(val)); break;
      case 'rogueShopLeave': rg.leaveShop(); break;
      case 'rogueCampfire': rg.campfireChoice(Number(val)); break;
      case 'buyMeta':
        if (this.save.buyMeta(val)) { this.audio.play('powerup'); this.toast(`${META_UPGRADES[val].name} 强化成功！`, '#7dffcf'); }
        else this.toast('星尘不足或已满级', '#ff8fb1');
        this.show('metaShop');
        break;
      case 'abandon':
        if (window.confirm('确定放弃本次远征吗？将按当前进度结算星尘。')) rg.abandon();
        break;
    }
  }

  /* ---------------- HUD ---------------- */

  updateHud(d) {
    if (this.current !== 'playing') return;
    const set = (id, v) => { const el = document.getElementById(id); if (el && el.textContent !== String(v)) el.textContent = v; };
    const rogue = d.mode === 'rogue';
    const endless = d.mode === 'endless';
    const fall = d.mode === 'fall';
    const frenzy = d.mode === 'frenzy';
    const trial = d.mode === 'trial';
    const deep = d.mode === 'deep';
    const custom = d.mode === 'custom';
    set('hudScore', d.score.toLocaleString());
    set('hudBalls', '♥'.repeat(Math.max(0, d.lives)));

    const goldChip = $('#hudGoldChip');
    const brickChip = $('#hudBrickChip');
    const bossBox = $('#hudBoss');
    const relicBox = $('#hudRelics');

    if (rogue) {
      const nodeName = d.nodeType === 'boss' ? '首领' : d.nodeType === 'elite' ? '精英' : '战斗';
      set('hudLevel', `第 ${d.floor}/${d.floorMax} 层 · ${nodeName}`);
      set('hudGold', d.gold);
      set('hudGoals', `${d.brickTotal - d.bricksLeft}/${d.brickTotal}`);
      if (goldChip) goldChip.style.display = '';
      if (brickChip) brickChip.style.display = d.boss ? 'none' : '';
      if (relicBox) {
        const list = d.relics || [];
        const key = list.map(r => `${r.id}x${r.stacks}`).join(',');
        if (this._relicKey !== key) {
          this._relicKey = key;
          const chips = list.slice(0, 14).map(r => {
            const def = RELICS[r.id];
            if (!def) return '';
            return `<span class="relic-chip" style="--rc:${RARITY[def.rarity].color}" title="${def.name}：${def.desc}">${def.icon}${r.stacks > 1 ? `<i>${r.stacks}</i>` : ''}</span>`;
          }).join('');
          const more = list.length > 14 ? `<span class="relic-more">+${list.length - 14}</span>` : '';
          relicBox.innerHTML = chips + more;
        }
      }
    } else {
      set('hudLevel', deep ? `🧮 第 ${d.wave}/${d.deepGoal} 波 · 极限深算 · 缝${d.gapCol + 1}`
        : custom ? `⚙ 第 ${d.wave} 波 · 自定义实验室 · 轨迹${d.customCfg?.trail === 'off' ? '关' : '开'}`
        : trial ? `🤖 第 ${d.wave}/${d.trialGoal} 波 · 奇点试炼 · 档${d.tier}/5`
        : frenzy ? `第 ${d.wave} 波 · 弹幕狂潮 · 档${d.tier}/5`
        : endless ? `第 ${d.wave} 波 · 无尽挑战`
        : fall ? `第 ${d.wave} 波 · 陨落防线 ${d.fallRows} 行` : `${d.level} · ${d.levelName}`);
      set('hudGoals', deep ? (d.slowmo > 0 ? `⏱ 0.078× 慢放 · 推演 ${d.iterations}` : `🧮 AI 深算 · ${d.iterations} 次 ×3`)
        : custom ? (d.slowmo > 0 ? `⏱ 慢放 · ${d.ballCount} 球` : `●●● ${d.ballCount} 球`)
        : trial ? (d.slowmo > 0 ? `⏱ 奇点慢放 · ${d.ballCount} 球` : `🤖 AI 锁定 · ●●● ${d.ballCount} 球 ×2`)
        : frenzy ? `●●● ${d.ballCount} 球${d.fever > 0 ? ' 🔥×2' : ''}` : `${d.brickTotal - d.bricksLeft}/${d.brickTotal}`);
      if (goldChip) goldChip.style.display = 'none';
      if (brickChip) brickChip.style.display = '';
      if (relicBox && this._relicKey !== '') { this._relicKey = ''; relicBox.innerHTML = ''; }
    }
    if (bossBox) {
      if (d.boss) {
        bossBox.style.display = 'block';
        set('hudBossName', d.boss.name + (d.boss.enraged ? ' · 狂暴' : ''));
        set('hudBossHp', `${d.boss.hp} / ${d.boss.maxHp}`);
        const fill = $('#hudBossFill'); if (fill) fill.style.width = `${Math.max(0, d.boss.hp / d.boss.maxHp * 100)}%`;
        bossBox.classList.toggle('enraged', !!d.boss.enraged);
      } else bossBox.style.display = 'none';
    }

    const combo = $('#hudCombo');
    if (combo) { combo.textContent = d.combo >= 2 ? `${d.combo} 连击` : ''; combo.style.opacity = d.combo >= 2 ? '1' : '0'; }

    const buffs = $('#hudBuffs');
    if (buffs) {
      let s = '';
      if (d.double > 0) s += `<span class="buff buff-double">×2 ${Math.ceil(d.double)}s</span>`;
      if (d.slow > 0) s += `<span class="buff buff-slow">◷ ${Math.ceil(d.slow)}s</span>`;
      if (d.brake > 0) s += `<span class="buff buff-slow">⏬ ${Math.ceil(d.brake)}s</span>`;
      if (d.laserPerm) s += `<span class="buff buff-ball">∞ 弹幕</span>`;
      else if (d.laser > 0) s += `<span class="buff buff-ball">⚡ ${Math.ceil(d.laser)}s</span>`;
      if (d.expand > 0) s += `<span class="buff buff-double">↔ ${Math.ceil(d.expand)}s</span>`;
      if (d.shieldLeft > 0) s += `<span class="buff buff-shield">🛡 ${d.shieldLeft}</span>`;
      if (rogue && d.affixes && d.affixes.length) {
        s += d.affixes.map(k => `<span class="buff buff-curse" title="${AFFIXES[k].desc}">${AFFIXES[k].icon} ${AFFIXES[k].name}</span>`).join('');
      }
      if (this._buffKey !== s) { this._buffKey = s; buffs.innerHTML = s; }
    }
    this._renderDisplayPanel();
  }

  toast(text, color = '#8fd3ff', ms = 2200) {
    const el = document.createElement('div');
    el.className = 'toast'; el.style.borderColor = color; el.style.color = color;
    el.textContent = text;
    this.toastBox.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, ms);
  }

  achievement(a) {
    const el = document.createElement('div');
    el.className = 'achieve-pop';
    el.innerHTML = `<span class="ach-ico">${a.icon}</span><div><b>成就解锁</b><div>${a.name} · ${a.desc}</div></div>`;
    this.achieveBox.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 500); }, 3200);
  }

  /* ---------------- 模板工具 ---------------- */

  _header(title, sub) {
    return `<div class="screen-head"><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>`;
  }

  _statusStrip(s) {
    if (!s) return '';
    return `<div class="run-strip">
      <span>🗼 第 <b>${s.floor}</b>/${s.floorMax} 层</span>
      <span>🪙 <b>${s.gold}</b></span>
      <span>♥ <b>${s.lives}</b>/${s.maxLives}</span>
      <span>🏅 <b>${s.score.toLocaleString()}</b></span>
    </div>`;
  }

  _relicRow(relics, max = 16) {
    if (!relics || !relics.length) return '';
    return `<div class="relic-row">${relics.slice(0, max).map(r => `<span class="relic-chip" style="--rc:${RARITY[r.rarity].color}" title="${r.name}：${r.desc}">${r.icon}${r.stacks > 1 ? `<i>${r.stacks}</i>` : ''}</span>`).join('')}</div>`;
  }

  /* ---------------- 经典界面 ---------------- */

  _menu() {
    const d = this.save.data;
    const rogueBest = d.rogueBest || {};
    const endlessBest = d.endlessBest || {};
    const fallBest = d.fallBest || {};
    const frenzyBest = d.frenzyBest || {};
    const trialBest = d.trialBest || {};
    const deepBest = d.deepBest || {};
    return `<div class="screen menu-screen">
      <div class="logo">
        <div class="logo-orbit"><span>●</span></div>
        <h1>弹珠风暴</h1>
        <p>MARBLE STORM · 物理打砖块</p>
      </div>
      <div class="stat-strip">
        <div><b>${d.totalStars}</b><small>累计星星</small></div>
        <div><b>${Math.min(d.unlockedLevel + 1, LEVELS.length)}/${LEVELS.length}</b><small>已解锁关卡</small></div>
        <div><b>${Object.keys(d.achievements).length}/${ACHIEVEMENTS.length}</b><small>成就</small></div>
      </div>
      <div class="btn-col">
        <button class="btn btn-primary" data-act="play">▶ 开始游戏</button>
        ${d.unlockedLevel > 0 ? `<button class="btn" data-act="continue">⏩ 从第 ${clamp(d.unlockedLevel + 1, 1, LEVELS.length)} 关继续</button>` : ''}
        <button class="btn btn-rogue" data-act="rogueHub">🌀 裂隙远征 <em>ROGUE · 最远 ${rogueBest.bestFloor || 0} 层</em></button>
        <button class="btn btn-endless" data-act="endless">♾ 无尽挑战 <em>ENDLESS · 最高 ${endlessBest.bestWave || 0} 波</em></button>
        <button class="btn btn-fall" data-act="fall">☄ 陨落防线 <em>FALLING · 最高 ${fallBest.bestWave || 0} 波</em></button>
        <button class="btn btn-frenzy" data-act="frenzy">🔥 弹幕狂潮 <em>FRENZY · 多球爽局 · 最高 ${frenzyBest.bestWave || 0} 波</em></button>
        <button class="btn btn-trial" data-act="trial">🤖 奇点试炼 <em>AI ONLY · 仅战术核心可通过 · 通关 ${trialBest.wins || 0} 次</em></button>
        <button class="btn btn-deep" data-act="deep">🧮 极限深算 <em>DEEP · 唯一突破口 · 通关 ${deepBest.wins || 0} 次</em></button>
        <button class="btn btn-custom" data-act="customLab">⚙ 自定义模式 <em>CUSTOM · 轨迹显示 / 隐藏 · 全模式通用</em></button>
      </div>
      <div class="btn-row">
        <button class="btn btn-sm" data-act="levels">🗺 关卡</button>
        <button class="btn btn-sm" data-act="shop">✨ 升级 ${this.save.availableStars}★</button>
        <button class="btn btn-sm" data-act="tutorial">❓ 玩法</button>
        <button class="btn btn-sm" data-act="achievements">🏆 成就</button>
        <button class="btn btn-sm" data-act="leaderboard">📊 排行</button>
        <button class="btn btn-sm" data-act="settings">⚙ 设置</button>
      </div>
      <p class="hint">鼠标移动控制挡板 · 点击发射　|　键盘 ← → 移动 · 空格发射　|　触屏拖动挡板 · 松手发射 · P 暂停</p>
    </div>`;
  }

  _levelSelect() {
    const d = this.save.data;
    const items = LEVELS.map((lv, i) => {
      const unlocked = i <= d.unlockedLevel;
      const s = d.levelStars[i] || 0;
      const best = d.bestScores[i] || 0;
      return `<button class="level-card ${unlocked ? '' : 'locked'}" ${unlocked ? `data-act="level" data-val="${i}"` : 'disabled'}>
        <div class="lc-num">${String(i + 1).padStart(2, '0')}</div>
        <div class="lc-body"><b>${lv.name}</b><small>${unlocked ? `生命 ${lv.lives} · 速度 +${lv.speedAdd}` : '🔒 未解锁'}</small></div>
        <div class="lc-stars">${unlocked ? stars(s) : '—'}<small>${best ? best.toLocaleString() : ''}</small></div>
      </button>`;
    }).join('');
    return `<div class="screen">${this._header('关卡选择', '逐步解锁，挑战更高连击与评分')}
      <div class="scroll-list">${items}</div>
      <button class="btn btn-back" data-act="menu">← 返回主菜单</button>
    </div>`;
  }

  _tutorial() {
    const types = Object.entries(BALL_TYPES).map(([k, v]) => `<div class="tut-item"><span class="dot" style="background:${v.color};box-shadow:0 0 10px ${v.glow}"></span><div><b>${v.name}</b><small>${v.desc}</small></div></div>`).join('');
    return `<div class="screen">${this._header('新手引导', '3 分钟上手弹珠风暴')}
      <div class="tut-scroll">
        <div class="tut-card"><b>① 控制挡板</b><p>移动鼠标或手指拖动即可左右移动底部<b>挡板</b>，键盘用 <kbd>←</kbd><kbd>→</kbd> 或 <kbd>A</kbd><kbd>D</kbd> 移动。弹珠落在挡板上会自动弹起。</p></div>
        <div class="tut-card"><b>② 发射与接球</b><p>弹珠开始时吸附在挡板上，<b>点击画面或按 <kbd>空格</kbd></b> 即可发射。用挡板接住弹珠，别让它掉下去——掉落会损失一条生命。</p></div>
        <div class="tut-card"><b>③ 击碎砖块</b><p>击破全部可破坏砖块即可过关。蓝色普通砖 1 次碎、橙色 2 次、粉色 3 次；<b>灰色钢块</b>无法击碎，只能绕过。<b>绿色星星砖</b>必掉道具；<b>橙色炸弹砖</b>碎裂时会引爆周围砖块；<b>黄金砖</b>高分高星币。</p></div>
        <div class="tut-card"><b>④ 角度与连击</b><p>用挡板<b>边缘</b>接球可打出更大反弹角度，掌控方向。弹珠连续击砖不断累积连击，每 3 连击提升倍率，最高 5 倍。剩余生命越多，星级奖励越高。</p></div>
        <div class="tut-card"><b>⑤ 道具与特殊弹</b><div class="tut-grid">${types}</div><p>道具还包括加宽挡板、激光炮、多重弹、慢动作、额外生命与双倍积分。</p></div>
        <div class="tut-card"><b>⑥ 裂隙远征（Rogue）</b><p>主菜单进入 <b>🌀 裂隙远征</b>：15 层随机路线，每场胜利三选一遗物构筑流派，战斗带随机词缀，第 5 / 10 / 15 层挑战首领赢取传说遗物。失败也能获得<b>星尘</b>，在星尘祭坛永久变强。</p></div>
        <div class="tut-card"><b>⑦ ♾ 无尽挑战</b><p>波次无限递进：每波砖阵更难、球速更快，每 5 波回复 1 命并奖励星星，每 <b>10 波一场首领战</b>。生命跨波保留，掉光即结算得分与波次，并写入独立的「无尽榜」。</p></div>
        <div class="tut-card"><b>⑧ ☄ 陨落防线</b><p>砖块从上方<b>持续下压</b>，每过几秒随机生成一行新砖。把它们全部打掉才能结束当前波次；只要任意砖块触到底部红线就<b>立即失败</b>，与剩余生命无关。每 3 波奖励星星，并有独立「防线榜」。</p></div>
        <div class="tut-card"><b>⑨ 🔥 弹幕狂潮</b><p>下坠 + 无尽的<b>多球爽局</b>：砖块持续下压且随时间<b>缓慢加速</b>（有上限），每存活 32 秒过一波，难度档最高封顶。每隔一段时间<b>自动分裂</b>、道具掉落率大幅提高；场上球数够多即触发<b>狂热时刻（得分 ×2）</b>。砖块触及失控线即失败，成绩写入独立「狂潮榜」。</p></div>
        <div class="tut-card"><b>⑩ 🤖 奇点试炼 · AI 专属</b><p>球速 980+px/s、挡板缩至 58%、开局 8 球齐射、砖块持续下坠——<b>人类反应极限（220ms）根本来不及</b>。进入即由<b>战术核心强制锁定接管</b>，手操与关闭 AI 均被禁用。每当出现人类躲不掉的瞬间，会自动开启<b>⏱ 奇点慢放</b>并标出「人类可达范围 vs AI 实际落位」，让你看清 AI 如何完成人类做不到的事。守住全部 5 波即获「🧠 奇点突破」认证，成绩写入独立「奇点榜」。</p></div>
        <div class="tut-card"><b>⑪ 🧮 极限深算 · AI 的计算极限</b><p>道具概率仅 <b>2%</b>（且无分裂 / 加宽 / 缓降 / 慢动作）、单球无火力兜底、球速 <b>1280→1520px/s</b>、挡板 55%；固定钢墙<b>只留一处 2 格缺口</b>，且每波换列。AI 被逼启用 <b>OMNI 引擎：3 杆前瞻 + 181 发射位 + 97 反弹角 + 1/240s 子步精算</b>反复计算，慢放至 <b>0.078× 位移</b>（约 3 秒实时）并用六步解说展示「枚举候选 → 淘汰撞钢墙弹道 → 收敛唯一突破角」的全过程。守住 3 波即获「🧮 极限深算」认证。</p></div>
        <div class="tut-card"><b>⑫ ⚙ 自定义：显示轨迹 / 隐藏轨迹</b><p>自定义的核心就是<b>显示选项</b>：局内右上角点「◈ 显示」或按 <b>T</b>，即可在任意模式（含奇点试炼、极限深算的 AI 锁定接管）随时切换 <b>弹道轨迹显示 / 隐藏</b>、幽灵挡板、推演摘要、人类可达红线、慢放解说与算力角标，设置自动保存。自定义模式另有 9 项真实生效的玩法参数：轨迹显隐、道具密度、球速、砖块下坠、开局球数 / 上限、AI 策略与前瞻、慢放倍率与推演解说；点「交给 AI 演示」即可按当前配置实时表演并触发慢放拆解。</p></div>
      </div>
      <button class="btn btn-primary" data-act="menu">明白了，开始冒险 ▶</button>
    </div>`;
  }

  _paused() {
    const g = this.game;
    const rogue = g.mode === 'rogue';
    const endless = g.mode === 'endless';
    const fall = g.mode === 'fall';
    const frenzy = g.mode === 'frenzy';
    const trial = g.mode === 'trial';
    const deep = g.mode === 'deep';
    const custom = g.mode === 'custom';
    const stats = rogue
      ? `<div class="pause-stat"><span>当前得分 <b>${g.score.toLocaleString()}</b></span><span>生命 <b>${g.lives}</b></span></div>
         ${this._statusStrip(this.rogue.status())}`
      : `<div class="pause-stat"><span>当前得分 <b>${g.score.toLocaleString()}</b></span><span>剩余生命 <b>${g.lives}</b></span></div>`;
    const subtitle = rogue
      ? `第 ${g.rogue.run?.floor || '?'} 层 · ${g.rogue.run?.nodeType === 'boss' ? '首领' : g.rogue.run?.nodeType === 'elite' ? '精英' : '战斗'}`
      : deep ? `🧮 第 ${g.wave}/3 波 · 极限深算（唯一突破口 · 推演 ${g.deep?.iterations || 0} 次）`
        : custom ? `⚙ 第 ${g.wave} 波 · 自定义实验室（轨迹${g.custom?.cfg.trail === 'off' ? '关' : '开'}）`
        : trial ? `🤖 第 ${g.wave}/5 波 · 奇点试炼（AI 锁定接管 · ${g.balls.filter(b => b.alive).length} 球）`
        : endless ? `♾ 第 ${g.wave} 波 · 无尽挑战`
        : fall ? `☄ 第 ${g.wave} 波 · 陨落防线（${g.fall?.spawned || 0}/${g.fall?.totalRows || 0} 行）`
        : frenzy ? `🔥 第 ${g.wave} 波 · 弹幕狂潮（${g.balls.filter(b => b.alive).length} 球 · 档 ${g.frenzy?.tier || 0}/5）`
          : `关卡 ${g.levelIndex + 1} · ${g.level.name}`;
    return `<div class="screen modal-screen">${this._header('⏸ 游戏暂停', subtitle)}
      ${stats}
      <div class="btn-col">
        <button class="btn btn-primary" data-act="resume">▶ 继续游戏</button>
        ${rogue ? '' : endless ? '<button class="btn" data-act="endless">↻ 重新开始无尽</button>' : fall ? '<button class="btn" data-act="fall">↻ 重新开始防线</button>' : frenzy ? '<button class="btn" data-act="frenzy">↻ 重新开始狂潮</button>' : trial ? '<button class="btn" data-act="trial">↻ 重新开始奇点试炼</button>' : deep ? '<button class="btn" data-act="deep">↻ 重新开始极限深算</button>' : custom ? '<button class="btn" data-act="customStart">↻ 重新开始自定义</button>' : '<button class="btn" data-act="restart">↻ 重新开始本关</button>'}
        <button class="btn" data-act="settings">⚙ 设置</button>
        <button class="btn btn-danger" data-act="${rogue ? 'abandon' : 'menu'}">${rogue ? '🏳 放弃远征' : '⌂ 返回主菜单'}</button>
      </div>
    </div>`;
  }

  _levelClear(d) {
    return `<div class="screen modal-screen">${this._header('🎉 关卡通过！', `${d.levelIndex + 1}. ${d.levelName}`)}
      <div class="result-stars">${stars(d.stars)}</div>
      <div class="result-grid">
        <div><small>本关得分</small><b>${d.levelScore.toLocaleString()}</b></div>
        <div><small>剩余奖励</small><b>+${d.bonus.toLocaleString()}</b></div>
        <div><small>最高连击</small><b>${d.maxCombo}</b></div>
        <div><small>获得星星</small><b class="gold">+${d.starsEarned}★</b></div>
      </div>
      <div class="btn-col">
        <button class="btn btn-primary" data-act="next">${d.isLast ? '🏆 完成全部关卡' : '下一关 ▶'}</button>
        <button class="btn" data-act="retry">↻ 再玩一次</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _gameOver(d) {
    return `<div class="screen modal-screen">${this._header('💥 生命耗尽', `止步于第 ${d.level} 关 · 还剩 ${d.bricksLeft} 块砖`)}
      <div class="result-big"><small>最终得分</small><b>${d.score.toLocaleString()}</b></div>
      ${d.rank >= 0 && d.rank < 10 ? `<p class="rank-note">🏅 进入本地排行榜第 ${d.rank + 1} 名！</p>` : ''}
      <div class="btn-col">
        <button class="btn btn-primary" data-act="retry">↻ 重试本关</button>
        <button class="btn" data-act="levels">🗺 关卡选择</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _endlessWave(d) {
    const next = d.wave + 1;
    const bossNext = next % 10 === 0;
    return `<div class="screen modal-screen">${this._header('♾ 波次通过！', `第 ${d.wave} 波${d.isBoss ? ' · 首领击破' : ''} · 乘胜追击`)}
      <div class="result-grid">
        <div><small>本波得分</small><b>${d.score.toLocaleString()}</b></div>
        <div><small>过关奖励</small><b>+${d.bonus.toLocaleString()}</b></div>
        <div><small>剩余生命</small><b>♥ ${d.lives}</b></div>
        <div><small>最高连击</small><b>${d.maxCombo}</b></div>
      </div>
      ${d.stars ? `<p class="rank-note">🌟 额外获得 ${d.stars} 颗星星</p>` : ''}
      <p class="hint">下一波：第 ${next} 波${bossNext ? ' · 👑 首领战！' : ' · 砖阵更强、球速更快'}${next % 5 === 1 ? ' · ♥ 休整回血' : ''}</p>
      <div class="btn-col">
        <button class="btn btn-primary" data-act="endlessNext">下一波 ▶</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _endlessOver(d) {
    const best = this.save.data.endlessBest || {};
    return `<div class="screen modal-screen">${this._header('💥 无尽挑战结束', `抵达第 ${d.wave} 波 · 历史最高 ${best.bestWave || 0} 波`)}
      <div class="result-big"><small>最终得分</small><b>${d.score.toLocaleString()}</b></div>
      ${d.rank >= 0 && d.rank < 10 ? `<p class="rank-note">🏅 进入无尽榜第 ${d.rank + 1} 名！</p>` : ''}
      <div class="btn-col">
        <button class="btn btn-primary" data-act="endlessAgain">↻ 再来一局</button>
        <button class="btn" data-act="endlessBoard">📊 无尽榜</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _endlessBoard() {
    const best = this.save.data.endlessBest || {};
    const list = this.save.data.endlessLeaderboard || [];
    const items = list.length ? list.map((e, i) => `<div class="lb-item ${i < 3 ? 'top' : ''}">
      <span class="lb-rank">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</span>
      <span class="lb-name">${esc(e.name)}</span>
      <span class="lb-level">第 ${e.wave} 波</span>
      <span class="lb-score">${e.score.toLocaleString()}</span>
    </div>`).join('') : '<p class="empty">暂无记录，去无尽挑战创造第一名吧！</p>';
    return `<div class="screen">${this._header('♾ 无尽榜', `最高 ${best.bestWave || 0} 波 · 最高 ${(best.bestScore || 0).toLocaleString()} 分 · 本地 TOP 10`)}
      <div class="scroll-list">${items}</div>
      <button class="btn btn-back" data-act="menu">← 返回主菜单</button>
    </div>`;
  }

  _fallWave(d) {
    const next = d.wave + 1;
    return `<div class="screen modal-screen">${this._header('☄ 防线守住！', `第 ${d.wave} 波 · 全部砖块清除`)}
      <div class="result-grid">
        <div><small>当前得分</small><b>${d.score.toLocaleString()}</b></div>
        <div><small>过关奖励</small><b>+${d.bonus.toLocaleString()}</b></div>
        <div><small>剩余生命</small><b>♥ ${d.lives}</b></div>
        <div><small>最高连击</small><b>${d.maxCombo}</b></div>
      </div>
      ${d.stars ? `<p class="rank-note">🌟 额外获得 ${d.stars} 颗星星</p>` : ''}
      <p class="hint">下一波：砖阵生成更快、下压更猛 · 每 3 波奖励星星</p>
      <div class="btn-col">
        <button class="btn btn-primary" data-act="fallNext">下一波 ▶</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _fallOver(d) {
    const best = this.save.data.fallBest || {};
    return `<div class="screen modal-screen">${this._header('☄ 防线失守', `第 ${d.wave} 波 · 砖块触及底线 · 历史最高 ${best.bestWave || 0} 波`)}
      <div class="result-big"><small>最终得分</small><b>${d.score.toLocaleString()}</b></div>
      ${d.rank >= 0 && d.rank < 10 ? `<p class="rank-note">🏅 进入防线榜第 ${d.rank + 1} 名！</p>` : ''}
      <div class="btn-col">
        <button class="btn btn-primary" data-act="fallAgain">↻ 再来一局</button>
        <button class="btn" data-act="fallBoard">📊 防线榜</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _fallBoard() {
    const best = this.save.data.fallBest || {};
    const list = this.save.data.fallLeaderboard || [];
    const items = list.length ? list.map((e, i) => `<div class="lb-item ${i < 3 ? 'top' : ''}">
      <span class="lb-rank">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</span>
      <span class="lb-name">${esc(e.name)}</span>
      <span class="lb-level">第 ${e.wave} 波</span>
      <span class="lb-score">${e.score.toLocaleString()}</span>
    </div>`).join('') : '<p class="empty">暂无记录，去陨落防线守住第一条底线吧！</p>';
    return `<div class="screen">${this._header('☄ 防线榜', `最高 ${best.bestWave || 0} 波 · 最高 ${(best.bestScore || 0).toLocaleString()} 分 · 本地 TOP 10`)}
      <div class="scroll-list">${items}</div>
      <button class="btn btn-back" data-act="menu">← 返回主菜单</button>
    </div>`;
  }

  _frenzyWave(d) {
    return `<div class="screen modal-screen">${this._header('🔥 狂潮继续！', `第 ${d.wave} 波守住 · 难度档 ${d.tier}/5 · 场上 ${d.balls} 球`)}
      <div class="result-grid">
        <div><small>当前得分</small><b>${d.score.toLocaleString()}</b></div>
        <div><small>过关奖励</small><b>+${d.bonus.toLocaleString()}</b></div>
        <div><small>剩余生命</small><b>♥ ${d.lives}</b></div>
        <div><small>最高连击</small><b>${d.maxCombo}</b></div>
        <div><small>本局分裂</small><b>●●● ${d.splits}</b></div>
        <div><small>狂热次数</small><b>🔥 ${d.fever}</b></div>
      </div>
      ${d.stars ? `<p class="rank-note">🌟 额外获得 ${d.stars} 颗星星</p>` : ''}
      <p class="hint">下一波：下压更快、砖阵更硬（有上限）· 保持多球，球够多触发狂热时刻得分 ×2</p>
      <div class="btn-col">
        <button class="btn btn-primary" data-act="frenzyNext">下一波 ▶</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _frenzyOver(d) {
    const best = this.save.data.frenzyBest || {};
    return `<div class="screen modal-screen">${this._header('🔥 狂潮失控', `第 ${d.wave} 波 · 砖块触及失控线 · 历史最高 ${best.bestWave || 0} 波`)}
      <div class="result-big"><small>最终得分</small><b>${d.score.toLocaleString()}</b></div>
      <p class="rank-note">●●● 本局自动分裂 ${d.splits} 次 · 难度档 ${d.tier}/5</p>
      ${d.rank >= 0 && d.rank < 10 ? `<p class="rank-note">🏅 进入狂潮榜第 ${d.rank + 1} 名！</p>` : ''}
      <div class="btn-col">
        <button class="btn btn-primary" data-act="frenzyAgain">↻ 再来一局</button>
        <button class="btn" data-act="frenzyBoard">📊 狂潮榜</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _frenzyBoard() {
    const best = this.save.data.frenzyBest || {};
    const list = this.save.data.frenzyLeaderboard || [];
    const items = list.length ? list.map((e, i) => `<div class="lb-item ${i < 3 ? 'top' : ''}">
      <span class="lb-rank">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</span>
      <span class="lb-name">${esc(e.name)}</span>
      <span class="lb-level">第 ${e.wave} 波</span>
      <span class="lb-score">${e.score.toLocaleString()}</span>
    </div>`).join('') : '<p class="empty">暂无记录，去弹幕狂潮开启一场多球爽局吧！</p>';
    return `<div class="screen">${this._header('🔥 狂潮榜', `最高 ${best.bestWave || 0} 波 · 最高 ${(best.bestScore || 0).toLocaleString()} 分 · 本地 TOP 10`)}
      <div class="scroll-list">${items}</div>
      <button class="btn" data-act="endlessBoard">♾ 查看无尽榜</button>
      <button class="btn" data-act="fallBoard">☄ 查看防线榜</button>
      <button class="btn" data-act="trialBoard">🤖 查看奇点榜</button>
      <button class="btn btn-back" data-act="menu">← 返回主菜单</button>
    </div>`;
  }

  /* ---------------- 奇点试炼（AI 专属）界面 ---------------- */

  _trialWave(d) {
    return `<div class="screen modal-screen">${this._header('🤖 奇点推演继续', `第 ${d.wave}/${d.goal} 波通过 · 难度档 ${d.tier}/5 · 场上 ${d.balls} 球`)}
      <div class="result-grid">
        <div><small>当前得分</small><b>${d.score.toLocaleString()}</b></div>
        <div><small>过波奖励</small><b>+${d.bonus.toLocaleString()}</b></div>
        <div><small>剩余生命</small><b>♥ ${d.lives}</b></div>
        <div><small>最高连击</small><b>${d.maxCombo}</b></div>
        <div><small>本局分裂</small><b>●●● ${d.splits}</b></div>
        <div><small>慢放救场</small><b>⏱ ${d.slowmos || 0} 次</b></div>
      </div>
      ${d.stars ? `<p class="rank-note">🌟 额外获得 ${d.stars} 颗星星</p>` : ''}
      <p class="hint">下一波：球速与下压继续爬升 · 战术核心持续锁定接管，遇到人类躲不掉的瞬间将自动慢放</p>
      <div class="btn-col">
        <button class="btn btn-primary" data-act="trialNext">下一波 ▶</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _trialOver(d) {
    const best = this.save.data.trialBest || {};
    return `<div class="screen modal-screen">${this._header('🤖 推演中断', `第 ${d.wave}/${d.goal} 波 · 砖块触及奇点失控线 · 历史最高 ${best.bestWave || 0} 波`)}
      <div class="result-big"><small>最终得分</small><b>${d.score.toLocaleString()}</b></div>
      <p class="rank-note">⏱ 慢放救场 ${d.slowmos || 0} 次 · 分裂 ${d.splits || 0} 次 · 掉命 ${d.lost || 0} 次</p>
      ${d.rank >= 0 && d.rank < 10 ? `<p class="rank-note">🏅 进入奇点榜第 ${d.rank + 1} 名！</p>` : ''}
      <div class="btn-col">
        <button class="btn btn-primary" data-act="trialAgain">↻ 重新挑战奇点</button>
        <button class="btn" data-act="trialBoard">📊 奇点榜</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _trialWin(d) {
    const best = this.save.data.trialBest || {};
    return `<div class="screen modal-screen">${this._header('🧠 奇点突破 · AI 认证', `守住全部 ${d.wave} 波 · 仅战术核心可通过的极限推演`)}
      <div class="result-big"><small>最终得分</small><b>${d.score.toLocaleString()}</b></div>
      <p class="rank-note">⏱ 慢放救场 ${d.slowmos || 0} 次 · 分裂 ${d.splits || 0} 次 · 掉命 ${d.lost} 次${d.ace ? ' · 🧠 零误差推演' : ''}</p>
      ${d.rank >= 0 && d.rank < 10 ? `<p class="rank-note">🏅 奇点榜第 ${d.rank + 1} 名！</p>` : ''}
      <p class="hint">已完成 ${best.wins || 1} 次奇点认证 · 人类反应极限 220ms 无法抵达的瞬间，已由战术核心逐一化解</p>
      <div class="btn-col">
        <button class="btn btn-primary" data-act="trialAgain">↻ 再跑一次推演</button>
        <button class="btn" data-act="trialBoard">📊 奇点榜</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _trialBoard() {
    const best = this.save.data.trialBest || {};
    const list = this.save.data.trialLeaderboard || [];
    const items = list.length ? list.map((e, i) => `<div class="lb-item ${i < 3 ? 'top' : ''}">
      <span class="lb-rank">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</span>
      <span class="lb-name">${esc(e.name)}</span>
      <span class="lb-level">第 ${e.wave} 波</span>
      <span class="lb-score">${e.score.toLocaleString()}</span>
    </div>`).join('') : '<p class="empty">暂无记录，进入「奇点试炼」看 AI 完成人类做不到的事吧！</p>';
    return `<div class="screen">${this._header('🤖 奇点榜', `通关 ${best.wins || 0} 次 · 最高 ${(best.bestScore || 0).toLocaleString()} 分 · 仅战术核心认证`)}
      <div class="scroll-list">${items}</div>
      <button class="btn" data-act="frenzyBoard">🔥 查看狂潮榜</button>
      <button class="btn" data-act="deepBoard">🧮 查看深算榜</button>
      <button class="btn btn-back" data-act="menu">← 返回主菜单</button>
    </div>`;
  }

  /* ---------------- 极限深算（AI 计算极限）界面 ---------------- */

  _deepWave(d) {
    return `<div class="screen modal-screen">${this._header('🧮 深算继续', `第 ${d.wave}/${d.goal} 波通过 · 累计推演 ${d.iterations.toLocaleString()} 次`)}
      <div class="result-grid">
        <div><small>当前得分</small><b>${d.score.toLocaleString()}</b></div>
        <div><small>过波奖励</small><b>+${d.bonus.toLocaleString()}</b></div>
        <div><small>剩余生命</small><b>♥ ${d.lives}</b></div>
        <div><small>最高连击</small><b>${d.maxCombo}</b></div>
        <div><small>极限慢放</small><b>⏱ ${d.slowmos} 次</b></div>
        <div><small>额外星星</small><b>🌟 ${d.stars}</b></div>
      </div>
      <p class="hint">下一波：钢墙唯一突破口将换列 · AI 用 OMNI 引擎重新枚举 181 发射位与 97 反弹角，3 杆前瞻反复计算</p>
      <div class="btn-col">
        <button class="btn btn-primary" data-act="deepNext">下一波 ▶</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _deepOver(d) {
    const best = this.save.data.deepBest || {};
    return `<div class="screen modal-screen">${this._header('🧮 深算中断', `第 ${d.wave}/${d.goal} 波 · 目标砖触及失控线 · 历史最高 ${best.bestWave || 0} 波`)}
      <div class="result-big"><small>最终得分</small><b>${d.score.toLocaleString()}</b></div>
      <p class="rank-note">🔬 累计推演 ${(d.iterations || 0).toLocaleString()} 次 · 极限慢放 ${d.slowmos || 0} 次</p>
      ${d.rank >= 0 && d.rank < 10 ? `<p class="rank-note">🏅 进入深算榜第 ${d.rank + 1} 名！</p>` : ''}
      <div class="btn-col">
        <button class="btn btn-primary" data-act="deepAgain">↻ 再算一次</button>
        <button class="btn" data-act="deepBoard">📊 深算榜</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _deepWin(d) {
    return `<div class="screen modal-screen">${this._header('🧠 极限深算 · AI 认证', `守住全部 ${d.wave} 波 · 道具 2% · 单球 · 唯一突破口`)}
      <div class="result-big"><small>最终得分</small><b>${d.score.toLocaleString()}</b></div>
      <p class="rank-note">🔬 累计推演 ${(d.iterations || 0).toLocaleString()} 次 · ⏱ 极限慢放 ${d.slowmos || 0} 次 · 掉命 ${d.lost} 次</p>
      ${d.rank >= 0 && d.rank < 10 ? `<p class="rank-note">🏅 深算榜第 ${d.rank + 1} 名！</p>` : ''}
      <p class="hint">181 个发射位 × 97 个反弹角 × 3 杆前瞻 × 1/240s 子步精算，AI 靠反复计算穿过钢墙唯一突破口完成人类不可能的击打</p>
      <div class="btn-col">
        <button class="btn btn-primary" data-act="deepAgain">↻ 再跑一次深算</button>
        <button class="btn" data-act="deepBoard">📊 深算榜</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _deepBoard() {
    const best = this.save.data.deepBest || {};
    const list = this.save.data.deepLeaderboard || [];
    const items = list.length ? list.map((e, i) => `<div class="lb-item ${i < 3 ? 'top' : ''}">
      <span class="lb-rank">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</span>
      <span class="lb-name">${esc(e.name)}</span>
      <span class="lb-level">第 ${e.wave} 波</span>
      <span class="lb-score">${e.score.toLocaleString()}</span>
    </div>`).join('') : '<p class="empty">暂无记录，进入「极限深算」看 AI 反复计算吧！</p>';
    return `<div class="screen">${this._header('🧮 深算榜', `通关 ${best.wins || 0} 次 · 最高 ${(best.bestScore || 0).toLocaleString()} 分 · 仅战术核心认证`)}
      <div class="scroll-list">${items}</div>
      <button class="btn" data-act="trialBoard">🤖 查看奇点榜</button>
      <button class="btn btn-back" data-act="menu">← 返回主菜单</button>
    </div>`;
  }

  /* ---------------- 自定义实验室 ---------------- */

  _customLab() {
    const cfg = { ...this.save.data.customConfig };
    const disp = this.save.data.display;
    const labels = {
      trail: '弹道轨迹', power: '道具密度', speed: '弹珠球速', fall: '砖块下坠',
      balls: '开局球数 / 上限', aiStrategy: 'AI 策略', aiDepth: 'AI 前瞻', slowmo: '慢放倍率', commentary: '推演解说',
    };
    const hints = {
      trail: '开局即按此显示或隐藏 AI 弹道；局内按 T 或「◈ 显示」随时切换',
      power: '控制砖块掉落道具的概率：无 / 2% / 7% / 30%',
      speed: '开局与每波的实际弹珠速率（像素/秒），会被慢放倍率实时缩放',
      fall: '砖块持续下压速度（像素/秒）；选「不下坠」则清空砖块即过波',
      balls: '开局立即发射对应球数，道具分裂与自动补齐共用此上限（最高 15）',
      aiStrategy: '战术核心的击砖评估权重：均衡 / 清砖 / 刷分 / 连击',
      aiDepth: '接球后向前推演的杆数：1 / 2 / 3 杆前瞻',
      slowmo: 'AI 极限接球时自动触发的慢放：关 / 0.5× / 0.078× 超慢放',
      commentary: '慢放时显示人类可达红线、AI 就位标线与逐条推演解说',
    };
    const curLabel = (key) => {
      const opts = CUSTOM_OPTIONS[key] || [];
      const hit = opts.find(([v]) => String(v) === String(cfg[key]));
      return hit ? hit[1] : String(cfg[key]);
    };
    const summary = Object.keys(CUSTOM_OPTIONS).map(k => `${labels[k].replace(' / 上限', '')}：${curLabel(k)}`).join(' · ');
    const rows = Object.entries(CUSTOM_OPTIONS).map(([key, opts]) => `
      <div class="lab-row"><div class="lab-lb"><b>${labels[key]}</b><span class="lab-hint">${hints[key]}</span></div><div class="lab-chips">
        ${opts.map(([v, label]) => `<button class="lab-chip ${String(cfg[key]) === String(v) ? 'on' : ''}" data-act="customSet" data-val="${key}=${v}">${label}</button>`).join('')}
      </div></div>`).join('');
    const dispChips = Object.keys(DISPLAY_DEFAULT).map(k =>
      `<button class="lab-chip ${disp[k] ? 'on' : ''}" data-act="displaySet" data-val="${k}">${disp[k] ? '✓ ' : ''}${DISPLAY_LABELS[k]}</button>`).join('');
    const presets = CUSTOM_PRESETS.map(p => `<button class="lab-chip" data-act="customPreset" data-val="${p.id}" title="${p.desc}">${p.name}</button>`).join('');
    return `<div class="screen">
      ${this._header('⚙ 自定义模式', '9 项玩法 + 6 项显示全可自定义，改动即时生效并自动保存')}
      <div class="lab-scroll">
        <div class="lab-section"><b>当前生效配置</b><div class="lab-summary">${summary}</div></div>
        <div class="lab-section"><b>显示自定义（所有模式通用，局内按 ◈ 显示 / T 随时切换）</b><div class="lab-chips">${dispChips}</div></div>
        <div class="lab-section"><b>快速预设</b><div class="lab-chips">${presets}</div></div>
        ${rows}
      </div>
      <div class="btn-col">
        <button class="btn btn-primary" data-act="customStart">▶ 按当前配置开始</button>
        <button class="btn btn-deep" data-act="customDemo">🤖 交给 AI 演示（含慢放解说）</button>
        <button class="btn btn-back" data-act="menu">← 返回主菜单</button>
      </div>
    </div>`;
  }

  _customWave(d) {
    return `<div class="screen modal-screen">${this._header('⚙ 自定义 · 清场', `第 ${d.wave} 波清空 · +${d.bonus} 分 · 不产出星星`)}
      <div class="btn-col">
        <button class="btn btn-primary" data-act="customNext">下一波 ▶</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _customOver(d) {
    return `<div class="screen modal-screen">${this._header('⚙ 自定义结束', `第 ${d.wave} 波 · 本局未写入排行榜`)}
      <div class="result-big"><small>最终得分</small><b>${d.score.toLocaleString()}</b></div>
      <div class="btn-col">
        <button class="btn btn-primary" data-act="customStart">↻ 再玩一次</button>
        <button class="btn" data-act="customLab">⚙ 调整配置</button>
        <button class="btn btn-sm" data-act="menu">⌂ 主菜单</button>
      </div>
    </div>`;
  }

  _shop() {
    const available = this.save.availableStars;
    const items = Object.entries(UPGRADES).map(([key, u]) => {
      const lv = this.save.upgradeLevel(key);
      const maxed = lv >= u.max;
      const cost = u.cost(lv);
      const pips = Array.from({ length: u.max }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('');
      return `<div class="shop-item">
        <div class="shop-ico">${u.icon}</div>
        <div class="shop-info"><b>${u.name}</b><small>${u.desc}</small><div class="pips">${pips}</div></div>
        <button class="btn btn-sm ${maxed || available < cost ? 'disabled' : ''}" ${maxed || available < cost ? 'disabled' : `data-act="buy" data-val="${key}"`}>${maxed ? '已满级' : `${cost}★`}</button>
      </div>`;
    }).join('');
    return `<div class="screen">${this._header('✨ 技能升级', `可用星星 <b class="gold">${available}★</b> · 通过关卡获得更多`)}
      <div class="scroll-list">${items}</div>
      <button class="btn btn-back" data-act="menu">← 返回主菜单</button>
    </div>`;
  }

  _achievements() {
    const list = this.save.achievementList();
    const items = list.map(a => `<div class="ach-item ${a.unlocked ? 'unlocked' : ''}">
      <span class="ach-ico">${a.unlocked ? a.icon : '🔒'}</span>
      <div><b>${a.name}</b><small>${a.desc}</small></div>
      <span class="ach-flag">${a.unlocked ? '已解锁' : '未解锁'}</span>
    </div>`).join('');
    const n = list.filter(a => a.unlocked).length;
    return `<div class="screen">${this._header('🏆 成就任务', `已解锁 ${n} / ${list.length}`)}
      <div class="scroll-list">${items}</div>
      <button class="btn btn-back" data-act="menu">← 返回主菜单</button>
    </div>`;
  }

  _leaderboard() {
    const list = this.save.data.leaderboard;
    const items = list.length ? list.map((e, i) => `<div class="lb-item ${i < 3 ? 'top' : ''}">
      <span class="lb-rank">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</span>
      <span class="lb-name">${esc(e.name)}</span>
      <span class="lb-level">第 ${e.level} 关</span>
      <span class="lb-score">${e.score.toLocaleString()}</span>
    </div>`).join('') : '<p class="empty">暂无记录，快去创造第一名吧！</p>';
    return `<div class="screen">${this._header('📊 本地排行榜', '经典模式 · 记录保存在此设备 · TOP 10')}
      <div class="scroll-list">${items}</div>
      <button class="btn" data-act="endlessBoard">♾ 查看无尽榜</button>
      <button class="btn" data-act="fallBoard">☄ 查看防线榜</button>
      <button class="btn" data-act="frenzyBoard">🔥 查看狂潮榜</button>
      <button class="btn btn-back" data-act="menu">← 返回主菜单</button>
    </div>`;
  }

  _settings() {
    const s = this.save.data.settings;
    const toggle = (act, on, label, icon) => `<button class="toggle-row" data-act="${act}"><span>${icon} ${label}</span><b class="switch ${on ? 'on' : ''}"><i></i></b></button>`;
    return `<div class="screen">${this._header('⚙ 设置', '偏好设置即时保存')}
      <div class="settings-list">
        ${toggle('toggleSound', s.sound, '游戏音效', '🔊')}
        ${toggle('toggleMusic', s.music, '背景音乐', '🎵')}
        ${toggle('toggleShake', s.shake, '屏幕震动', '📳')}
        <div class="name-row"><span>玩家昵称</span><div><input id="nameInput" maxlength="12" value="${esc(this.save.data.playerName)}"><button class="btn btn-sm" data-act="setName">保存</button></div></div>
      </div>
      <button class="btn btn-danger btn-sm" data-act="reset">🗑 清空存档</button>
      ${this.game.state === 'paused'
        ? '<button class="btn btn-primary" data-act="backToPause">← 返回暂停 / 继续游戏</button>'
        : ''}
      <button class="btn btn-back" data-act="menu">← 返回主菜单</button>
    </div>`;
  }

  /* ---------------- 远征（Rogue）界面 ---------------- */

  _rogueHub() {
    const d = this.save.data;
    const best = d.rogueBest || {};
    const seen = Object.keys(d.relicsSeen || {}).length;
    const total = Object.keys(RELICS).length;
    return `<div class="screen rogue-hub">
      <div class="screen-head"><h1>🌀 裂隙远征</h1><p>ROGUE 模式 · 15 层随机远征 · 遗物构筑 · 每局都不同</p></div>
      <div class="stat-strip">
        <div><b>${(best.bestScore || 0).toLocaleString()}</b><small>最高得分</small></div>
        <div><b>${best.bestFloor || 0}/${ROGUE.FLOORS}</b><small>最深层数</small></div>
        <div><b>${d.dust || 0} ✨</b><small>可用星尘</small></div>
      </div>
      <div class="rogue-rules">
        选择路线 → 战斗 / 精英 / 事件 / 商店 / 营火 → 击败 3 名首领通关。<br>
        每场胜利三选一遗物，战斗附带随机词缀；失败也会获得星尘，用来在祭坛永久变强。
      </div>
      <div class="btn-col">
        <button class="btn btn-rogue" data-act="rogueStart">🚀 开始远征</button>
        <button class="btn" data-act="rogueMeta">✨ 星尘祭坛 <em>${d.dust || 0} 星尘可用</em></button>
        <button class="btn" data-act="rogueCodex">📖 遗物图鉴 <em>${seen}/${total}</em></button>
      </div>
      <div class="btn-row">
        <button class="btn btn-sm" data-act="rogueBoard">🏆 远征排行</button>
        <button class="btn btn-sm" data-act="menu">← 主菜单</button>
      </div>
      <p class="hint">已通关 ${best.wins || 0} 次 · 已进行 ${best.runs || 0} 次远征 · 每局随机词缀与遗物组合</p>
    </div>`;
  }

  _rogueReward(d) {
    const offers = d.offers || [];
    const cards = offers.length ? offers.map((r, i) => `<button class="relic-card r-${r.rarity}" data-act="rogueChooseReward" data-val="${i}">
      <span class="r-ico">${r.icon}</span>
      <div class="r-body">
        <b>${r.name}${r.owned ? ` <em>已有 ×${r.owned}</em>` : ''}</b>
        <small class="r-rar">${RARITY[r.rarity].name}${r.max > 1 ? ` · 可叠至 ${r.max} 层` : ''}</small>
        <p>${r.desc}</p>
      </div>
      <span class="r-pick">选择 ▸</span>
    </button>`).join('') : '<p class="empty">所有可叠加的遗物都已收集满了！跳过领取星币吧。</p>';
    return `<div class="screen reward-screen">
      ${this._header(d.title || '战斗胜利！', d.sub || '选择一件遗物带走')}
      ${this._statusStrip(d.status)}
      ${this._relicRow(d.status?.relics)}
      <div class="scroll-list"><div class="card-grid">${cards}</div></div>
      <div class="btn-row">
        ${d.rerolls > 0 ? `<button class="btn btn-sm" data-act="rogueReroll">🎲 刷新（剩 ${d.rerolls} 次）</button>` : ''}
        <button class="btn btn-sm" data-act="rogueSkipReward">跳过 · 换 ${d.skipGold || 30} 星币</button>
      </div>
    </div>`;
  }

  _rogueRoute(d) {
    const track = Array.from({ length: ROGUE.FLOORS }, (_, i) => {
      const f = i + 1;
      const boss = ROGUE.BOSS_FLOORS.includes(f);
      const cls = f < d.nextFloor ? 'done' : f === d.nextFloor ? 'now' : '';
      return `<span class="ft-dot ${cls} ${boss ? 'boss' : ''}" title="第 ${f} 层">${boss ? '👑' : f}</span>`;
    }).join('');
    const cards = d.route.map((n, i) => {
      const aff = n.affixes && n.affixes.length ? `<div class="node-affixes">${n.affixes.map(k => `<span class="affix-tag" style="color:${AFFIXES[k].color}">${AFFIXES[k].icon} ${AFFIXES[k].name}：${AFFIXES[k].desc}</span>`).join('')}</div>` : '';
      return `<button class="node-card node-${n.type}" data-act="rogueRoute" data-val="${i}">
        <span class="node-ico">${n.icon}</span>
        <div class="node-body">
          <b>${n.name} <small>· 第 ${n.floor} 层</small></b>
          <p>${n.desc}</p>
          ${aff}
        </div>
        <span class="node-risk">${n.risk}</span>
      </button>`;
    }).join('');
    const boss = ROGUE.BOSS_FLOORS.includes(d.nextFloor);
    return `<div class="screen">
      ${this._header(`第 ${d.nextFloor} 层 · 选择路线`, boss ? '首领层：击败首领可获得传说遗物' : '不同路线带来不同的遭遇与奖励')}
      <div class="floor-track">${track}</div>
      ${this._statusStrip(d.status)}
      ${this._relicRow(d.status?.relics)}
      <div class="scroll-list">${cards}</div>
    </div>`;
  }

  _rogueEvent(d) {
    const ev = d.event;
    const status = this._statusStrip(d.status);
    if (d.result) {
      return `<div class="screen modal-screen">
        ${this._header(`${ev.icon} ${ev.title}`, '事件结果')}
        ${status}
        <div class="event-card"><p>${ev.text}</p></div>
        <div class="event-result" style="border-color:${d.result.color || '#8fd3ff'}">
          <b>结果</b><p>${d.result.text}</p>
        </div>
        <button class="btn btn-primary" data-act="rogueEventContinue">继续前进 ▶</button>
      </div>`;
    }
    return `<div class="screen modal-screen">
      ${this._header(`${ev.icon} ${ev.title}`, '裂隙中的随机事件')}
      ${status}
      <div class="event-card"><p>${ev.text}</p></div>
      <div class="event-choices">
        ${ev.choices.map((c, i) => `<button class="event-choice" data-act="rogueEventChoice" data-val="${i}"><b>${c.label}</b><small>${c.desc}</small></button>`).join('')}
      </div>
    </div>`;
  }

  _rogueShop(d) {
    const items = d.offers.map((o, i) => {
      const afford = d.gold >= o.price && !o.sold;
      const btn = `<button class="btn btn-sm ${afford ? '' : 'disabled'}" ${afford ? `data-act="rogueShopBuy" data-val="${i}"` : 'disabled'}>${o.sold ? '已售出' : `${o.price} 🪙`}</button>`;
      if (o.kind === 'relic') {
        const rar = RARITY[o.rarity];
        return `<div class="shop-item r-${o.rarity} ${o.sold ? 'sold' : ''}">
          <div class="shop-ico" style="color:${rar.color}">${o.icon}</div>
          <div class="shop-info"><b>${o.name} <small class="r-rar" style="color:${rar.color}">· ${rar.name}</small></b><small>${o.desc}</small></div>
          ${btn}
        </div>`;
      }
      return `<div class="shop-item ${o.sold ? 'sold' : ''}">
        <div class="shop-ico" style="color:${o.color}">${o.icon}</div>
        <div class="shop-info"><b>${o.name}</b><small>${o.desc}</small></div>
        ${btn}
      </div>`;
    }).join('');
    return `<div class="screen">
      ${this._header('🛒 裂隙商店', `持有星币 <b class="gold">${d.gold} 🪙</b> · 每次路过仅此一回`)}
      ${this._statusStrip(d.status)}
      <div class="scroll-list">${items}</div>
      <button class="btn btn-back" data-act="rogueShopLeave">离开商店 ▶</button>
    </div>`;
  }

  _rogueCampfire(d) {
    return `<div class="screen modal-screen">
      ${this._header('🔥 营火', '短暂的喘息，为下一场战斗做准备')}
      ${this._statusStrip(d.status)}
      <div class="event-card"><p>温暖的火焰噼啪作响。你可以在这里恢复生命，或者利用余烬锻造一件遗物。</p></div>
      <div class="event-choices">
        <button class="event-choice" data-act="rogueCampfire" data-val="0"><b>😴 休整</b><small>回复 2 点生命</small></button>
        <button class="event-choice" data-act="rogueCampfire" data-val="1"><b>🔨 锻造</b><small>获得一件随机普通 / 稀有遗物</small></button>
      </div>
    </div>`;
  }

  _rogueSummary(d) {
    const title = d.victory ? '🏆 远征通关！' : d.reason === 'abandon' ? '🏳 放弃远征' : '💀 远征失败';
    const sub = d.victory ? '你击败了星渊主宰，征服了整条裂隙' : `止步于第 ${d.floor} 层 · 星尘已入账，下次会更强`;
    const relics = this._relicRow(d.relics, 20);
    return `<div class="screen modal-screen">
      ${this._header(title, sub)}
      <div class="result-big">
        <small>本局总分</small><b>${d.score.toLocaleString()}</b>
        ${d.isRecord ? '<span class="new-record">✨ 新纪录！</span>' : ''}
      </div>
      <div class="result-grid">
        <div><small>抵达层数</small><b>${d.floor}/${d.floorMax}</b></div>
        <div><small>累计星币</small><b>${d.goldEarned}</b></div>
        <div><small>遗物收集</small><b>${d.relics.length}</b></div>
        <div><small>获得星尘</small><b class="gold">+${d.dust} ✨</b></div>
      </div>
      ${relics}
      ${d.rank >= 0 && d.rank < 10 ? `<p class="rank-note">🏅 进入远征排行榜第 ${d.rank + 1} 名！</p>` : ''}
      <div class="btn-col">
        <button class="btn btn-primary" data-act="rogueAgain">🚀 再来一局</button>
        <button class="btn" data-act="rogueMeta">✨ 星尘祭坛</button>
        <button class="btn btn-sm" data-act="rogueHub">← 远征大厅</button>
      </div>
    </div>`;
  }

  _metaShop() {
    const d = this.save.data;
    const items = Object.entries(META_UPGRADES).map(([key, u]) => {
      const lv = this.save.metaLevel(key);
      const maxed = lv >= u.max;
      const cost = u.cost(lv);
      const pips = Array.from({ length: u.max }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('');
      const can = !maxed && (d.dust || 0) >= cost;
      return `<div class="shop-item">
        <div class="shop-ico">${u.icon}</div>
        <div class="shop-info"><b>${u.name}</b><small>${u.desc}</small><div class="pips">${pips}</div></div>
        <button class="btn btn-sm ${can ? '' : 'disabled'}" ${can ? `data-act="buyMeta" data-val="${key}"` : 'disabled'}>${maxed ? '已满级' : `${cost} ✨`}</button>
      </div>`;
    }).join('');
    return `<div class="screen">
      ${this._header('✨ 星尘祭坛', `持有星尘 <b class="gold">${d.dust || 0} ✨</b> · 永久强化，每局生效`)}
      <div class="scroll-list">${items}</div>
      <button class="btn btn-back" data-act="rogueHub">← 返回远征大厅</button>
    </div>`;
  }

  _relicCodex() {
    const seenMap = this.save.data.relicsSeen || {};
    const groups = ['common', 'rare', 'legendary'].map(rar => {
      const list = Object.entries(RELICS).filter(([, r]) => r.rarity === rar);
      const seenN = list.filter(([id]) => seenMap[id]).length;
      const cards = list.map(([id, r]) => {
        const seen = !!seenMap[id];
        return `<div class="codex-item r-${rar} ${seen ? '' : 'unseen'}">
          <span class="codex-ico">${seen ? r.icon : '❔'}</span>
          <div><b>${seen ? r.name : '未知遗物'}</b><small>${seen ? r.desc : `在远征中遇见后解锁 · ${RARITY[rar].name}`}</small></div>
        </div>`;
      }).join('');
      return `<div class="codex-group"><h3 style="color:${RARITY[rar].color}">${RARITY[rar].name} · ${seenN}/${list.length}</h3>${cards}</div>`;
    }).join('');
    return `<div class="screen">${this._header('📖 遗物图鉴', '在远征中遇见或获得遗物即可解锁图鉴')}
      <div class="scroll-list">${groups}</div>
      <button class="btn btn-back" data-act="rogueHub">← 返回远征大厅</button>
    </div>`;
  }

  _rogueBoard() {
    const list = this.save.data.rogueLeaderboard || [];
    const items = list.length ? list.map((e, i) => `<div class="lb-item ${i < 3 ? 'top' : ''}">
      <span class="lb-rank">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</span>
      <span class="lb-name">${esc(e.name)}${e.victory ? ' 👑' : ''}</span>
      <span class="lb-level">第 ${e.floor} 层</span>
      <span class="lb-score">${e.score.toLocaleString()}</span>
    </div>`).join('') : '<p class="empty">暂无远征记录，快去开启第一次远征吧！</p>';
    return `<div class="screen">${this._header('🏆 远征排行榜', '裂隙远征 · 本地记录 · TOP 10')}
      <div class="scroll-list">${items}</div>
      <button class="btn btn-back" data-act="rogueHub">← 返回远征大厅</button>
    </div>`;
  }
}
