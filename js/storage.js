/** storage.js — 本地存档：进度、升级、成就、排行榜 + 裂隙远征（星尘/天赋/图鉴/远征榜） */
import { STORAGE_KEY, UPGRADES, ACHIEVEMENTS, META_UPGRADES, CUSTOM_DEFAULT, DISPLAY_DEFAULT } from './config.js';

const DEFAULT = {
  version: 3,
  unlockedLevel: 0,          // 已解锁到第几关（索引）
  totalStars: 0,             // 累计获得的星（货币 + 统计）
  spentStars: 0,
  upgrades: Object.fromEntries(Object.keys(UPGRADES).map(k => [k, 0])),
  achievements: {},          // id -> timestamp
  bestScores: {},            // levelIndex -> best score
  levelStars: {},            // levelIndex -> 0..3
  collectedPowerups: 0,
  totalBallsFired: 0,
  settings: { sound: true, music: true, shake: true },
  leaderboard: [],           // 经典模式 [{name, score, level, date}]
  playerName: '弹珠侠',
  lastPlayed: Date.now(),

  // ── 裂隙远征（Rogue）──
  dust: 0,                   // 可用星尘
  dustTotal: 0,              // 累计获得星尘
  meta: Object.fromEntries(Object.keys(META_UPGRADES).map(k => [k, 0])),
  relicsSeen: {},            // relicId -> timestamp（图鉴）
  rogueBest: { bestScore: 0, bestFloor: 0, wins: 0, runs: 0 },
  rogueLeaderboard: [],      // [{name, score, floor, victory, date}]

  // ── 无尽挑战（Endless）──
  endlessBest: { bestWave: 0, bestScore: 0, runs: 0 },
  endlessLeaderboard: [],    // [{name, score, wave, date}]

  // ── 陨落防线（Falling）──
  fallBest: { bestWave: 0, bestScore: 0, runs: 0 },
  fallLeaderboard: [],       // [{name, score, wave, date}]

  // ── 弹幕狂潮（Frenzy）──
  frenzyBest: { bestWave: 0, bestScore: 0, runs: 0 },
  frenzyLeaderboard: [],     // [{name, score, wave, date}]

  // ── 奇点试炼（AI 专属）──
  trialBest: { bestWave: 0, bestScore: 0, wins: 0, runs: 0 },
  trialLeaderboard: [],      // [{name, score, wave, date}]

  // ── 极限深算（AI 计算极限）──
  deepBest: { bestWave: 0, bestScore: 0, wins: 0, runs: 0 },
  deepLeaderboard: [],       // [{name, score, wave, date}]

  // ── 自定义显示（全模式通用） ──
  display: { ...DISPLAY_DEFAULT },

  // ── 自定义实验室 ──
  customConfig: { ...CUSTOM_DEFAULT },
};

function deepMerge(base, patch) {
  const out = { ...base };
  for (const k of Object.keys(patch || {})) {
    if (patch[k] && typeof patch[k] === 'object' && !Array.isArray(patch[k]) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      out[k] = deepMerge(base[k], patch[k]);
    } else out[k] = patch[k];
  }
  return out;
}

const fresh = () => ({
  ...DEFAULT,
  upgrades: { ...DEFAULT.upgrades },
  settings: { ...DEFAULT.settings },
  meta: { ...DEFAULT.meta },
  relicsSeen: {},
  rogueBest: { ...DEFAULT.rogueBest },
  endlessBest: { ...DEFAULT.endlessBest },
  fallBest: { ...DEFAULT.fallBest },
  frenzyBest: { ...DEFAULT.frenzyBest },
  trialBest: { ...DEFAULT.trialBest },
  deepBest: { ...DEFAULT.deepBest },
  display: { ...DEFAULT.display },
  customConfig: { ...DEFAULT.customConfig },
  leaderboard: [],
  rogueLeaderboard: [],
  endlessLeaderboard: [],
  fallLeaderboard: [],
  frenzyLeaderboard: [],
  trialLeaderboard: [],
  deepLeaderboard: [],
});

export class SaveManager {
  constructor() { this.data = this.load(); }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fresh();
      const parsed = JSON.parse(raw);
      const merged = deepMerge(DEFAULT, parsed);
      merged.upgrades = deepMerge(DEFAULT.upgrades, parsed.upgrades || {});
      merged.settings = deepMerge(DEFAULT.settings, parsed.settings || {});
      merged.meta = deepMerge(DEFAULT.meta, parsed.meta || {});
      merged.rogueBest = deepMerge(DEFAULT.rogueBest, parsed.rogueBest || {});
      merged.endlessBest = deepMerge(DEFAULT.endlessBest, parsed.endlessBest || {});
      merged.fallBest = deepMerge(DEFAULT.fallBest, parsed.fallBest || {});
      merged.frenzyBest = deepMerge(DEFAULT.frenzyBest, parsed.frenzyBest || {});
      merged.trialBest = deepMerge(DEFAULT.trialBest, parsed.trialBest || {});
      merged.deepBest = deepMerge(DEFAULT.deepBest, parsed.deepBest || {});
      merged.display = deepMerge(DEFAULT.display, parsed.display || {});
      merged.customConfig = deepMerge(DEFAULT.customConfig, parsed.customConfig || {});
      merged.relicsSeen = { ...(parsed.relicsSeen || {}) };
      if (!Array.isArray(merged.leaderboard)) merged.leaderboard = [];
      if (!Array.isArray(merged.rogueLeaderboard)) merged.rogueLeaderboard = [];
      if (!Array.isArray(merged.endlessLeaderboard)) merged.endlessLeaderboard = [];
      if (!Array.isArray(merged.fallLeaderboard)) merged.fallLeaderboard = [];
      if (!Array.isArray(merged.frenzyLeaderboard)) merged.frenzyLeaderboard = [];
      if (!Array.isArray(merged.trialLeaderboard)) merged.trialLeaderboard = [];
      if (!Array.isArray(merged.deepLeaderboard)) merged.deepLeaderboard = [];
      return merged;
    } catch (e) {
      console.warn('存档读取失败，使用默认存档', e);
      return fresh();
    }
  }

  save() {
    try {
      this.data.lastPlayed = Date.now();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      return true;
    } catch (e) { console.warn('存档写入失败', e); return false; }
  }

  reset() {
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
    this.data = fresh();
    this.save();
  }

  /** 显示自定义：局内随时开关轨迹 / 幽灵板 / 摘要 / 红线 / 解说 / 算力角标 */
  setDisplay(key, val) {
    if (!(key in DISPLAY_DEFAULT)) return false;
    this.data.display[key] = !!val;
    this.save();
    return true;
  }

  /* ---------------- 经典模式 ---------------- */

  upgradeLevel(key) { return this.data.upgrades[key] || 0; }

  buyUpgrade(key) {
    const def = UPGRADES[key];
    if (!def) return false;
    const lv = this.upgradeLevel(key);
    if (lv >= def.max) return false;
    const cost = def.cost(lv);
    if (this.data.totalStars - this.data.spentStars < cost) return false;
    this.data.spentStars += cost;
    this.data.upgrades[key] = lv + 1;
    this.save();
    return true;
  }

  get availableStars() { return this.data.totalStars - this.data.spentStars; }

  awardAchievement(id) {
    if (this.data.achievements[id]) return false;
    this.data.achievements[id] = Date.now();
    this.save();
    return true;
  }

  hasAchievement(id) { return !!this.data.achievements[id]; }

  addStars(n) { this.data.totalStars += Math.max(0, Math.round(n)); this.save(); }

  saveLevelResult(levelIndex, stars, score) {
    this.data.levelStars[levelIndex] = Math.max(this.data.levelStars[levelIndex] || 0, stars);
    this.data.bestScores[levelIndex] = Math.max(this.data.bestScores[levelIndex] || 0, score);
    this.data.unlockedLevel = Math.max(this.data.unlockedLevel, Math.min(levelIndex + 1, 99));
    this.save();
  }

  addLeaderboard(entry) {
    this.data.leaderboard.push(entry);
    this.data.leaderboard.sort((a, b) => b.score - a.score);
    this.data.leaderboard = this.data.leaderboard.slice(0, 10);
    this.save();
    return this.data.leaderboard.findIndex(e => e === entry);
  }

  achievementList() {
    return ACHIEVEMENTS.map(a => ({ ...a, unlocked: !!this.data.achievements[a.id] }));
  }

  /* ---------------- 裂隙远征（Rogue） ---------------- */

  metaLevel(key) { return this.data.meta[key] || 0; }

  buyMeta(key) {
    const def = META_UPGRADES[key];
    if (!def) return false;
    const lv = this.metaLevel(key);
    if (lv >= def.max) return false;
    const cost = def.cost(lv);
    if ((this.data.dust || 0) < cost) return false;
    this.data.dust -= cost;
    this.data.meta[key] = lv + 1;
    this.save();
    return true;
  }

  markRelicSeen(id) {
    if (id && !this.data.relicsSeen[id]) {
      this.data.relicsSeen[id] = Date.now();
      this.save();
    }
  }

  /* ---------------- 无尽挑战（Endless） ---------------- */

  /** 记录一次无尽失败：更新最佳波次/得分并写入独立榜单，返回本地名次 */
  addEndlessResult(entry) {
    const best = this.data.endlessBest || (this.data.endlessBest = {});
    best.bestWave = Math.max(best.bestWave || 0, entry.wave || 0);
    best.bestScore = Math.max(best.bestScore || 0, entry.score || 0);
    if (!Array.isArray(this.data.endlessLeaderboard)) this.data.endlessLeaderboard = [];
    this.data.endlessLeaderboard.push(entry);
    this.data.endlessLeaderboard.sort((a, b) => (b.score - a.score) || ((b.wave || 0) - (a.wave || 0)));
    this.data.endlessLeaderboard = this.data.endlessLeaderboard.slice(0, 10);
    this.save();
    return this.data.endlessLeaderboard.findIndex(e => e === entry);
  }

  /** 记录一次陨落防线失败：更新最佳波次/得分并写入独立榜单 */
  addFallResult(entry) {
    const best = this.data.fallBest || (this.data.fallBest = {});
    best.bestWave = Math.max(best.bestWave || 0, entry.wave || 0);
    best.bestScore = Math.max(best.bestScore || 0, entry.score || 0);
    if (!Array.isArray(this.data.fallLeaderboard)) this.data.fallLeaderboard = [];
    this.data.fallLeaderboard.push(entry);
    this.data.fallLeaderboard.sort((a, b) => (b.score - a.score) || ((b.wave || 0) - (a.wave || 0)));
    this.data.fallLeaderboard = this.data.fallLeaderboard.slice(0, 10);
    this.save();
    return this.data.fallLeaderboard.findIndex(e => e === entry);
  }

  /** 记录一次弹幕狂潮失败：更新最佳波次/得分并写入独立榜单 */
  addFrenzyResult(entry) {
    const best = this.data.frenzyBest || (this.data.frenzyBest = {});
    best.bestWave = Math.max(best.bestWave || 0, entry.wave || 0);
    best.bestScore = Math.max(best.bestScore || 0, entry.score || 0);
    if (!Array.isArray(this.data.frenzyLeaderboard)) this.data.frenzyLeaderboard = [];
    this.data.frenzyLeaderboard.push(entry);
    this.data.frenzyLeaderboard.sort((a, b) => (b.score - a.score) || ((b.wave || 0) - (a.wave || 0)));
    this.data.frenzyLeaderboard = this.data.frenzyLeaderboard.slice(0, 10);
    this.save();
    return this.data.frenzyLeaderboard.findIndex(e => e === entry);
  }

  addTrialResult(entry) {
    const best = this.data.trialBest || (this.data.trialBest = {});
    best.bestWave = Math.max(best.bestWave || 0, entry.wave || 0);
    best.bestScore = Math.max(best.bestScore || 0, entry.score || 0);
    if (!Array.isArray(this.data.trialLeaderboard)) this.data.trialLeaderboard = [];
    this.data.trialLeaderboard.push(entry);
    this.data.trialLeaderboard.sort((a, b) => (b.score - a.score) || ((b.wave || 0) - (a.wave || 0)));
    this.data.trialLeaderboard = this.data.trialLeaderboard.slice(0, 10);
    this.save();
    return this.data.trialLeaderboard.findIndex(e => e === entry);
  }

  addDeepResult(entry) {
    const best = this.data.deepBest || (this.data.deepBest = {});
    best.bestWave = Math.max(best.bestWave || 0, entry.wave || 0);
    best.bestScore = Math.max(best.bestScore || 0, entry.score || 0);
    if (!Array.isArray(this.data.deepLeaderboard)) this.data.deepLeaderboard = [];
    this.data.deepLeaderboard.push(entry);
    this.data.deepLeaderboard.sort((a, b) => (b.score - a.score) || ((b.wave || 0) - (a.wave || 0)));
    this.data.deepLeaderboard = this.data.deepLeaderboard.slice(0, 10);
    this.save();
    return this.data.deepLeaderboard.findIndex(e => e === entry);
  }

  saveCustomConfig(cfg) {
    this.data.customConfig = { ...DEFAULT.customConfig, ...cfg };
    this.save();
  }
}
