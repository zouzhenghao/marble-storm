/** storage.js — 本地存档：进度、升级、成就、排行榜 */
import { STORAGE_KEY, UPGRADES, ACHIEVEMENTS } from './config.js';

const DEFAULT = {
  version: 2,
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
  leaderboard: [],           // [{name, score, level, date}]
  playerName: '弹珠侠',
  lastPlayed: Date.now(),
};

function deepMerge(base, patch) {
  const out = { ...base };
  for (const k of Object.keys(patch || {})) {
    if (patch[k] && typeof patch[k] === 'object' && !Array.isArray(patch[k]) && base[k] && typeof base[k] === 'object') {
      out[k] = deepMerge(base[k], patch[k]);
    } else out[k] = patch[k];
  }
  return out;
}

export class SaveManager {
  constructor() { this.data = this.load(); }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT, upgrades: { ...DEFAULT.upgrades }, settings: { ...DEFAULT.settings } };
      const parsed = JSON.parse(raw);
      const merged = deepMerge(DEFAULT, parsed);
      merged.upgrades = deepMerge(DEFAULT.upgrades, parsed.upgrades || {});
      merged.settings = deepMerge(DEFAULT.settings, parsed.settings || {});
      return merged;
    } catch (e) {
      console.warn('存档读取失败，使用默认存档', e);
      return { ...DEFAULT, upgrades: { ...DEFAULT.upgrades }, settings: { ...DEFAULT.settings } };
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
    this.data = { ...DEFAULT, upgrades: { ...DEFAULT.upgrades }, settings: { ...DEFAULT.settings } };
    this.save();
  }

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
}
