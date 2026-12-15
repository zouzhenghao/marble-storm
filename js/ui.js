/** ui.js — 界面层：HUD + 菜单/暂停/结算/引导/商店/成就/排行榜/设置 */
import { LEVELS, UPGRADES, BALL_TYPES, ACHIEVEMENTS } from './config.js';
import { clamp } from './utils.js';

const $ = (sel, root = document) => root.querySelector(sel);
const stars = n => '★'.repeat(n) + '☆'.repeat(Math.max(0, 3 - n));

export class UI {
  constructor({ save, audio, game, input }) {
    this.save = save; this.audio = audio; this.game = game; this.input = input;
    this.root = $('#overlay');
    this.hud = $('#hud');
    this.toastBox = $('#toastBox');
    this.achieveBox = $('#achieveBox');
    this.current = null;
    this._bindStatic();
  }

  _bindStatic() {
    $('#btnPause')?.addEventListener('click', () => { this.audio.play('ui'); this.game.togglePause(); });
  }

  show(name, data) {
    this.current = name;
    this.input.setActive(name === 'playing');
    this.hud.style.display = name === 'playing' ? 'flex' : 'none';
    if (name === 'playing') { this.root.innerHTML = ''; this.root.classList.add('hidden'); return; }
    this.root.classList.remove('hidden');
    const render = {
      menu: () => this._menu(),
      levelSelect: () => this._levelSelect(),
      tutorial: () => this._tutorial(),
      paused: () => this._paused(),
      levelClear: () => this._levelClear(data),
      gameOver: () => this._gameOver(data),
      shop: () => this._shop(),
      achievements: () => this._achievements(),
      leaderboard: () => this._leaderboard(),
      settings: () => this._settings(),
    }[name];
    if (render) { this.root.innerHTML = render(); this._wire(); }
  }

  _wire() {
    this.root.querySelectorAll('[data-act]').forEach(btn => {
      btn.addEventListener('click', () => { this.audio.init(); this.audio.play('ui'); this._act(btn.dataset.act, btn.dataset.val); });
    });
  }

  _act(act, val) {
    const g = this.game;
    switch (act) {
      case 'play': g.startLevel(0, true); break;
      case 'continue': g.startLevel(clamp(this.save.data.unlockedLevel, 0, LEVELS.length - 1), true); break;
      case 'levels': this.show('levelSelect'); break;
      case 'level': g.startLevel(Number(val), true); break;
      case 'tutorial': this.show('tutorial'); break;
      case 'shop': this.show('shop'); break;
      case 'achievements': this.show('achievements'); break;
      case 'leaderboard': this.show('leaderboard'); break;
      case 'settings': this.show('settings'); break;
      case 'menu': g.toMenu(); break;
      case 'resume': g.togglePause(); break;
      case 'retry': g.retryLevel(); break;
      case 'restart': g.startLevel(g.levelIndex, true); break;
      case 'next': g.nextLevel(); break;
      case 'buy': if (this.save.buyUpgrade(val)) { this.audio.play('powerup'); this.toast(`${UPGRADES[val].name} 升级成功！`, '#7dffcf'); this.show('shop'); } else this.toast('星星不足或已满级', '#ff8fb1'); break;
      case 'toggleSound': this.save.data.settings.sound = !this.save.data.settings.sound; this.save.save(); this.audio.syncSettings(); this.show('settings'); break;
      case 'toggleMusic': this.save.data.settings.music = !this.save.data.settings.music; this.save.save(); this.audio.syncSettings(); this.show('settings'); break;
      case 'toggleShake': this.save.data.settings.shake = !this.save.data.settings.shake; this.save.save(); this.show('settings'); break;
      case 'reset':
        if (window.confirm('确定要清空全部存档、成就和排行榜吗？此操作不可撤销。')) { this.save.reset(); this.audio.syncSettings(); this.toast('存档已清空', '#ff8fb1'); this.show('menu'); }
        break;
      case 'setName': {
        const inp = $('#nameInput'); const v = inp?.value.trim();
        if (v) { this.save.data.playerName = v.slice(0, 12); this.save.save(); this.toast('昵称已保存', '#7dffcf'); }
        this.show('settings');
        break;
      }
    }
  }

  updateHud(d) {
    if (this.current !== 'playing') return;
    const set = (id, v) => { const el = document.getElementById(id); if (el && el.textContent !== String(v)) el.textContent = v; };
    set('hudScore', d.score.toLocaleString());
    set('hudBalls', '♥'.repeat(Math.max(0, d.lives)));
    set('hudGoals', `${d.brickTotal - d.bricksLeft}/${d.brickTotal}`);
    set('hudLevel', `${d.level} · ${d.levelName}`);
    const combo = $('#hudCombo');
    if (combo) { combo.textContent = d.combo >= 2 ? `${d.combo} 连击` : ''; combo.style.opacity = d.combo >= 2 ? '1' : '0'; }
    const buffs = $('#hudBuffs');
    if (buffs) {
      let s = '';
      if (d.double > 0) s += `<span class="buff buff-double">×2 ${Math.ceil(d.double)}s</span>`;
      if (d.slow > 0) s += `<span class="buff buff-slow">◷ ${Math.ceil(d.slow)}s</span>`;
      if (d.laser > 0) s += `<span class="buff buff-ball">⚡ ${Math.ceil(d.laser)}s</span>`;
      if (d.expand > 0) s += `<span class="buff buff-double">↔ ${Math.ceil(d.expand)}s</span>`;
      buffs.innerHTML = s;
    }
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
    this.audio.play('achievement');
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 500); }, 3200);
  }

  /* ---------------- 各屏幕模板 ---------------- */

  _header(title, sub) {
    return `<div class="screen-head"><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>`;
  }

  _menu() {
    const d = this.save.data;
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
        <button class="btn" data-act="levels">🗺 关卡选择</button>
        <button class="btn" data-act="shop">✨ 技能升级 <em>${this.save.availableStars}★ 可用</em></button>
      </div>
      <div class="btn-row">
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
    return `<div class="screen">${this._header('新手引导', '3 分钟上手打砖块')}
      <div class="tut-scroll">
        <div class="tut-card"><b>① 控制挡板</b><p>移动鼠标或手指拖动即可左右移动底部<b>挡板</b>，键盘用 <kbd>←</kbd><kbd>→</kbd> 或 <kbd>A</kbd><kbd>D</kbd> 移动。弹珠落在挡板上会自动弹起。</p></div>
        <div class="tut-card"><b>② 发射与接球</b><p>弹珠开始时吸附在挡板上，<b>点击画面或按 <kbd>空格</kbd></b> 即可发射。用挡板接住弹珠，别让它掉下去——掉落会损失一条生命。</p></div>
        <div class="tut-card"><b>③ 击碎砖块</b><p>击破全部可破坏砖块即可过关。蓝色普通砖 1 次碎、橙色 2 次、粉色 3 次；<b>灰色钢块</b>无法击碎，只能绕过。绿色星星砖会掉落道具。</p></div>
        <div class="tut-card"><b>④ 角度与连击</b><p>用挡板<b>边缘</b>接球可打出更大反弹角度，掌控方向。弹珠连续击砖不断累积连击，每 3 连击提升倍率，最高 5 倍。剩余生命越多，星级奖励越高。</p></div>
        <div class="tut-card"><b>⑤ 道具与特殊弹</b><div class="tut-grid">${types}</div><p>道具还包括加宽挡板、激光炮、多重弹、慢动作、额外生命与双倍积分。</p></div>
      </div>
      <button class="btn btn-primary" data-act="menu">明白了，开始冒险 ▶</button>
    </div>`;
  }

  _paused() {
    return `<div class="screen modal-screen">${this._header('⏸ 游戏暂停', `关卡 ${this.game.levelIndex + 1} · ${this.game.level.name}`)}
      <div class="pause-stat"><span>当前得分 <b>${this.game.score.toLocaleString()}</b></span><span>剩余生命 <b>${this.game.lives}</b></span></div>
      <div class="btn-col">
        <button class="btn btn-primary" data-act="resume">▶ 继续游戏</button>
        <button class="btn" data-act="restart">↻ 重新开始本关</button>
        <button class="btn" data-act="settings">⚙ 设置</button>
        <button class="btn btn-danger" data-act="menu">⌂ 返回主菜单</button>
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
      <span class="lb-name">${e.name}</span>
      <span class="lb-level">第 ${e.level} 关</span>
      <span class="lb-score">${e.score.toLocaleString()}</span>
    </div>`).join('') : '<p class="empty">暂无记录，快去创造第一名吧！</p>';
    return `<div class="screen">${this._header('📊 本地排行榜', '记录保存在此设备 · TOP 10')}
      <div class="scroll-list">${items}</div>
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
        <div class="name-row"><span>玩家昵称</span><div><input id="nameInput" maxlength="12" value="${this.save.data.playerName}"><button class="btn btn-sm" data-act="setName">保存</button></div></div>
      </div>
      <button class="btn btn-danger btn-sm" data-act="reset">🗑 清空存档</button>
      <button class="btn btn-back" data-act="menu">← 返回主菜单</button>
    </div>`;
  }
}
