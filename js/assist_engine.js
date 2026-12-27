/**
 * assist_engine.js — 弹道推演与最优解搜索（纯函数、无 DOM、无副作用）
 *
 * 用与真实战斗相同的物理（physics.js 的 collideBrick / resolveWalls / normalizeSpeed，
 * 固定 1/240s 子步）向前模拟一颗或一组弹珠：
 *   · 墙壁反弹、砖块弹性碰撞、砖块血量/摧毁、连击倍率计分
 *   · 炸弹砖连锁爆炸、爆裂弹、贯穿/烈焰弹不改变弹道、首领移动与受伤/狂暴、乱流词缀
 *   · 暴击按期望值计入（不掷随机数，结果稳定可复现）
 *
 * 规划器：
 *   planLaunch()  —— 弹珠吸附在挡板上时：搜索最佳发射位 x 与发射后的整条弹道
 *   planFlight()  —— 弹珠飞行中：先推演到挡板的落点，再搜索最佳接球偏移（反弹角度）
 *   searchAfterLanding() —— 递归前瞻（1~3 杆），每层用束搜索控制算量
 *
 * 简化说明：随机触发的遗物（星爆王冠 / 爆裂核心计数）与道具掉落不纳入推演；
 * 每次决策都会基于最新战场状态重算，偏差会在下一次重算中被纠正。
 */
import { PHYSICS, SCORE, ROGUE, FALL, FRENZY, TRIAL, DEEP } from './config.js';
import { collideBrick, resolveWalls, normalizeSpeed, deflectDeepWall } from './physics.js';

const R = PHYSICS.BALL_RADIUS;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const DISC = 0.72; // 前瞻折扣：越远的收益权重越低

/** 各策略的评估权重 */
export const STRATEGIES = {
  smart: { score: 1.0, kill: 130, gold: 3.0, boss: 55, combo: 10, powerup: 55, clear: 1e6, bossKill: 2500, threat: 240, deepThreat: 1100, gapPass: 900, urgentHit: 260 },
  clear: { score: 0.35, kill: 420, gold: 1.2, boss: 140, combo: 3, powerup: 45, clear: 1e6, bossKill: 3000, threat: 340, deepThreat: 1500, gapPass: 1400, urgentHit: 380 },
  score: { score: 2.4, kill: 25, gold: 1.0, boss: 20, combo: 26, powerup: 40, clear: 1e6, bossKill: 2000, threat: 170, deepThreat: 950, gapPass: 800, urgentHit: 200 },
  combo: { score: 0.7, kill: 110, gold: 1.0, boss: 30, combo: 85, powerup: 55, clear: 1e6, bossKill: 2200, threat: 210, deepThreat: 1150, gapPass: 1000, urgentHit: 240 },
};
/** 候选粗筛步长：比最终方案（1/240）粗 1.6 倍，碰撞检测仍有 4px 以上余量 */
const ROUGH_STEP = 1 / 150;

const KILL_W = { normal: 1, tough: 1.15, hard: 1.3, power: 1.75, bomb: 1.7, gold: 2.0 };

/* =========================================================================
 * 战场快照
 * ========================================================================= */

/** 从运行中的 Game 读取一份可用于推演的纯数据战场快照 */
export function readState(game) {
  const relic = game.relic || null;
  const slow = game.time < game.slowUntil ? 0.55 : 1;
  const bricks = [];
  for (const b of game.bricks) {
    if (!b.alive) continue;
    bricks.push({
      id: b.id, x: b.x, y: b.y, w: b.w, h: b.h,
      hp: b.hp, maxHp: b.maxHp, type: b.type,
      steel: b.type === 'steel', isBoss: !!b.isBoss, guard: !!b.guard,
      alive: true,
      score: b.def && b.def.score ? b.def.score : 0,
      goldDef: b.def && b.def.gold ? b.def.gold : 0,
    });
  }
  let bossAi = null;
  if (game.boss && game.boss.alive) {
    const bd = game.boss.bossDef || {};
    const sp = (bd.moveSpeed || 1.2) * (game.boss.enraged ? 1.4 : 1);
    bossAi = {
      id: game.boss.id, sp,
      amp: (PHYSICS.WALL_RIGHT - PHYSICS.WALL_LEFT) / 2 - game.boss.w / 2 - 10,
      baseY: game.boss.baseY, t0: game.time,
    };
  }
  const critChance = relic && relic.critChance ? relic.critChance : 0;
  return {
    bricks,
    paddleY: game.paddle.y, paddleH: game.paddle.h, paddleW: game.paddle.w,
    launchAngle: game.launchAngle,
    speed: game.ballSpeed * slow,
    maxAngle: Math.min(1.32, PHYSICS.BOUNCE_ANGLE * game.controlMul),
    comboPer: relic && relic.comboPer ? relic.comboPer : SCORE.COMBO_PER,
    comboBonus: 1 + game.save.upgradeLevel('combo') * 0.25,
    double: game.time < game.doubleUntil ? 2 : 1,
    critExpected: 1 + 2 * critChance, // 暴击 ×3 的期望倍率
    rogue: game.mode === 'rogue',
    relic: relic ? { ...relic } : {},
    affixWind: !!game.affixWind,
    windT: game.windT || 0,
    powerups: game.powerups.map(p => ({
      x: p.x, y: p.y, r: p.r || 15, type: p.type,
      vy: p.vy ?? 70, age: p.age ?? 0, bob: p.bob ?? 0, id: p.id,
    })),
    bossAi,
    fall: (game.mode === 'fall' && game.fall) ? {
      speed: game.fall.speed * (game.time < game.brakeUntil ? 0.5 : 1),
      topY: FALL.TOP_Y, warnY: FALL.WARN_Y, limitY: FALL.LIMIT_Y,
      spawned: game.fall.spawned, totalRows: game.fall.totalRows,
    } : (game.mode === 'frenzy' && game.frenzy) ? {
      // 弹幕狂潮：同样有下坠，AI 需预判下压并按深度优先清底部砖
      speed: game.frenzy.speed * (game.time < game.brakeUntil ? 0.5 : 1),
      topY: FRENZY.TOP_Y, warnY: FRENZY.WARN_Y, limitY: FRENZY.LIMIT_Y,
      spawned: game.frenzy.spawned, totalRows: Infinity,
    } : (game.mode === 'trial' && game.trial) ? {
      // 奇点试炼：高压下坠 + 极速，纳入弹道同步与深度威胁
      speed: game.trial.speed * (game.time < game.brakeUntil ? 0.5 : 1),
      topY: TRIAL.TOP_Y, warnY: TRIAL.WARN_Y, limitY: TRIAL.LIMIT_Y,
      spawned: game.trial.spawned, totalRows: Infinity,
    } : null,
    // 极限深算：目标砖持续下压、钢墙固定、仅一处 2 格缺口；推演必须与真实完全同步
    deep: (game.mode === 'deep' && game.deep) ? {
      speed: game.deep.speed * (game.time < game.brakeUntil ? 0.5 : 1),
      topY: DEEP.TOP_Y, warnY: DEEP.WARN_Y, limitY: DEEP.LIMIT_Y,
      wallY: DEEP.WALL_Y, gapCol: game.deep.gapCol,
      gapMin: game._gridX(game.deep.gapCol) - (PHYSICS.BRICK_W + PHYSICS.BRICK_GAP) / 2,
      gapMax: game._gridX((game.deep.gapCol + 1) % 8) + (PHYSICS.BRICK_W + PHYSICS.BRICK_GAP) / 2,
      gapCenter: (game._gridX(game.deep.gapCol) + game._gridX((game.deep.gapCol + 1) % 8)) / 2,
      gapHalf: PHYSICS.BRICK_W + PHYSICS.BRICK_GAP / 2,
    } : null,
  };
}

/**
 * 推演一枚下落道具何时落到挡板高度、届时横向位置在哪。
 * 与 PowerUp.update 同一套运动（加速下落到 160、正弦横移；磁力线圈时向挡板漂移）。
 * @returns {{t:number, x:number}} t 为剩余秒数（道具在挡板高度或更低时为 0）
 */
export function predictPowerup(state, pu, opts = {}) {
  const dt = 1 / 120;
  const maxT = opts.maxTime || 6;
  const r = pu.r || 15;
  const catchY = state.paddleY - 22 - r + 4; // 进入挡板接取带上沿（留 4px 提前量）
  let x = pu.x, y = pu.y, vy = pu.vy ?? 70, age = pu.age ?? 0;
  const bob = pu.bob ?? 0;
  const magnet = state.rogue && state.relic ? (state.relic.magnet || 0) : 0;
  const aimX = opts.aimX;
  let t = 0;
  if (y >= catchY) return { t: 0, x };
  while (t < maxT) {
    t += dt; age += dt;
    vy = Math.min(160, vy + 90 * dt);
    y += vy * dt;
    x += Math.sin(age * 3 + bob) * 20 * dt;
    if (magnet) x += clamp((aimX ?? x) - x, -1, 1) * 70 * magnet * dt;
    if (y >= catchY) break;
  }
  return { t, x };
}

/* =========================================================================
 * 单次飞行推演
 * ========================================================================= */

function multOf(combo, st) {
  const lv = Math.min(SCORE.COMBO_MAX, 1 + Math.floor(combo / st.comboPer) * SCORE.COMBO_STEP);
  return lv * st.comboBonus * st.double;
}
function addScoreOf(base, ball, st) {
  return Math.round(base * multOf(ball ? ball.combo : 0, st));
}
function brickScoreOf(base, ball, st) {
  return Math.round(base * st.critExpected * multOf(ball ? ball.combo : 0, st));
}
function goldOf(br, st) {
  if (!st.rogue) return 0;
  let g = (ROGUE.GOLD_PER_BRICK[br.type] || 3) + (br.goldDef || 0);
  if (st.relic.bounty) g += st.relic.bounty * 10;
  return Math.round(g);
}

/**
 * 从 start 状态推演一颗弹珠，直到：回到挡板平面（end:'landing'）、清屏（'clear'）或超时（'timeout'）。
 * @param {object} state  readState() 的快照（只读）
 * @param {object} start  { x,y,vx,vy,r,type,combo,cool? }
 * @param {object} opts   { bricks?, record?, maxTime? }  bricks 可传入上一段推演后的砖块副本以续算
 */
export function simShot(state, start, opts = {}) {
  const bricks = opts.bricks ? opts.bricks.map(b => ({ ...b })) : state.bricks.map(b => ({ ...b }));
  const record = !!opts.record;
  const maxTime = opts.maxTime || 20;
  const step = opts.step || PHYSICS.SUBSTEP; // 粗筛候选可用更大的步长，最终方案仍按 1/240 精算
  const ball = {
    x: start.x, y: start.y, vx: start.vx, vy: start.vy, r: start.r || R,
    type: start.type || 'normal', combo: start.combo || 0, age: 0, exploded: false,
  };
  let flightAge = start.flightAge || 0;
  const cool = new Map();
  if (start.cool) for (const [k, v] of start.cool) cool.set(k, v);

  const res = {
    bricks, end: 'timeout', landing: null, time: 0,
    kills: 0, killW: 0, hits: 0, score: 0, gold: 0,
    bossDmg: 0, bossKilled: false, cleared: false, explosions: 0,
    threatW: 0, threatKills: 0, deepThreatW: 0, gapPasses: 0, urgentHits: 0, failed: false,
    comboMax: ball.combo,
    path: record ? [{ x: ball.x, y: ball.y }] : null,
    marks: record ? [] : null,
  };

  // 下压类模式：锁定当前最靠下的“可击破”砖块作为头号清剿目标。
  // 钢块打不掉（防线中同样会触底判负，深算中固定为闸门），不计入优先目标，由 failed 判定负责规避。
  let priorityId = -1, lowestBottom = -Infinity;
  for (const b0 of bricks) {
    if (!b0.alive || b0.steel || b0.isBoss || b0.guard) continue;
    const bot = b0.y + b0.h / 2;
    if (bot > lowestBottom) { lowestBottom = bot; priorityId = b0.id; }
  }
  // 临界紧急系数：最低砖距失控线不足 110px 时，生存清底权重自动升到 6 倍
  const urgency = state.deep
    ? 1 + 5 * clamp(1 - (state.deep.limitY - lowestBottom) / 110, 0, 1) : 1;

  let bossRef = null;
  if (state.bossAi) bossRef = bricks.find(b => b.id === state.bossAi.id) || null;
  const paddleTop = state.paddleY - state.paddleH / 2;
  const speed = state.speed;
  const mark = (x, y, kind) => { if (record) res.marks.push({ x, y, kind }); };

  const isCleared = () => {
    if (res.cleared) return true;
    if (bossRef && bossRef.alive) return false;
    for (const b of bricks) {
      if (b.alive && !b.steel && !b.isBoss && !b.guard) return false;
    }
    res.cleared = true;
    return true;
  };

  const bossDown = (br, b) => {
    if (!br.alive) return;
    br.alive = false;
    res.bossKilled = true;
    res.score += addScoreOf(800, b, state);
    if (state.rogue) res.gold += ROGUE.BOSS_GOLD + (state.relic.bounty || 0) * 10;
    for (const o of bricks) if (o !== br && o.alive) o.alive = false;
    res.cleared = true;
    mark(br.x, br.y, 'boss');
  };

  const destroy = (br, b, viaExplosion) => {
    if (!br.alive) return;
    br.alive = false;
    res.kills++;
    res.killW += KILL_W[br.type] || 1;
    if (b) { b.combo++; if (b.combo > res.comboMax) res.comboMax = b.combo; }
    res.score += brickScoreOf(br.score, b, state);
    res.gold += goldOf(br, state);
    if (viaExplosion && state.rogue && state.relic.supernova) res.gold += 8;
    const s = state.fall || state.deep;
    if (s) {
      // 深度梯度：以砖块底边为准，从战场顶部到失败线连续加权，越靠下越优先清。
      const depth = clamp((br.y + br.h / 2 - s.topY) / Math.max(1, s.limitY - s.topY), 0, 1);
      // 警戒线以下二次放大：越接近失守越不惜代价清除。
      const danger = clamp((br.y + br.h / 2 - s.warnY) / Math.max(1, s.limitY - s.warnY), 0, 1);
      // 头号目标（当前最低可击破砖）额外加权，确保 AI 先打最下面那块。
      const isPriority = br.id === priorityId ? 1 : 0;
      // 防线紧急系数：最低砖距失控线 170px 内逐级放大清底权重，避免边缘残砖一路下压触线
      const fallUrgency = state.fall
        ? 1 + 4 * clamp(1 - (state.fall.limitY - br.y - br.h / 2) / 170, 0, 1) : 1;
      res.threatW += (0.6 + depth * 4.5 + danger * danger * 5 + isPriority * 3) * fallUrgency;
      if (state.deep) {
        // 极限深算：失控线更近、单球火力有限，底部威胁需三次方放大，绝不允许拖到触线
        res.deepThreatW += (0.8 + depth * 7 + danger * danger * danger * 24 + isPriority * 6) * urgency;
      }
      if (depth > 0.45 || danger > 0.3 || isPriority) res.threatKills++;
    }
    mark(br.x, br.y, viaExplosion ? 'boomKill' : 'kill');
  };

  const explode = (x, y, b, depth) => {
    res.explosions++;
    mark(x, y, 'boom');
    const rad = 92 * (state.relic.supernova ? 1.5 : 1);
    const chain = [];
    for (const br of bricks) {
      if (!br.alive) continue;
      const d = Math.hypot(x - br.x, y - br.y);
      if (br.isBoss) {
        if (d < rad + 40) {
          br.hp -= 4; res.bossDmg += 4;
          if (br.hp <= 0) { bossDown(br, b); return; }
        }
        continue;
      }
      if (br.steel) continue;
      if (d >= rad) continue;
      const isBomb = br.type === 'bomb';
      destroy(br, b, true);
      if (isBomb && depth < 3) chain.push(br);
    }
    for (const cb of chain) {
      if (res.cleared) break;
      explode(cb.x, cb.y, null, depth + 1);
    }
  };

  const hitBrick = (br, b) => {
    if (!br.alive) return;
    if (br.steel) { res.hits++; return; }
    if (br.isBoss) {
      if (b.type === 'bomb' && !b.exploded) {
        b.exploded = true;
        explode(br.x, br.y, b, 1);
        return;
      }
      res.hits++;
      br.hp -= 1; res.bossDmg += 1;
      res.score += addScoreOf(60, b, state);
      mark(br.x, br.y, 'bossHit');
      if (br.hp <= 0) bossDown(br, b);
      return;
    }
    if (b.type === 'bomb' && !b.exploded) {
      b.exploded = true;
      explode(br.x, br.y, b, 1);
      return; // 爆裂弹不改弹道，继续飞行
    }
    res.hits++;
    br.hp -= 1;
    if (br.hp > 0) {
      res.score += addScoreOf(30, b, state);
      return;
    }
    destroy(br, b, false);
    if (br.type === 'bomb' && !res.cleared) explode(br.x, br.y, b, 1);
  };

  let t = 0;
  let stepN = 0;
  while (t < maxTime) {
    t += step;
    ball.age += step;
    flightAge += step;
    // 下压类模式：砖块在这段飞行里也会继续下压，推演必须与真实同步
    const fallSrc = state.fall || state.deep;
    if (fallSrc) {
      for (const br of bricks) {
        if (!br.alive) continue;
        if (state.deep && br.steel) continue; // 深算钢墙固定，不下压
        br.y += fallSrc.speed * step;
      }
    }
    if (bossRef && bossRef.alive) {
      const a = state.bossAi;
      bossRef.x = 240 + Math.sin((a.t0 + t) * a.sp) * a.amp;
      bossRef.y = a.baseY + Math.sin((a.t0 + t) * a.sp * 0.7) * 7;
    }
    const prevY = ball.y;
    ball.x += ball.vx * step;
    ball.y += ball.vy * step;
    resolveWalls(ball);
    if (state.deep && ball.vy < 0 && prevY >= state.deep.wallY && ball.y < state.deep.wallY
      && ball.x >= state.deep.gapMin && ball.x <= state.deep.gapMax) {
      res.gapPasses++;
    }

    const preVx = ball.vx, preVy = ball.vy;
    const pass = ball.type === 'pierce' || ball.type === 'fire';
    for (const br of bricks) {
      if (!br.alive) continue;
      if (Math.abs(ball.x - br.x) > br.w / 2 + ball.r + 2) continue;
      if (Math.abs(ball.y - br.y) > br.h / 2 + ball.r + 2) continue;
      const last = cool.get(br.id);
      if (last !== undefined && ball.age - last < 0.04) continue;
      const normal = collideBrick(ball, br);
      if (normal) {
        cool.set(br.id, ball.age);
        // AEGIS 防线：底部带（尤其最低优先砖）的「多击砖持续打击」也计清底收益，
        // 避免 AI 因一次性击杀奖励而放任 tough/hard 砖一路下压
        if (state.fall && br.alive) {
          const fd = state.fall;
          const dep = clamp((br.y + br.h / 2 - fd.topY) / Math.max(1, fd.limitY - fd.topY), 0, 1);
          if (dep > 0.35 || br.id === priorityId) {
            const near = clamp(1 - (fd.limitY - br.y - br.h / 2) / 170, 0, 1);
            res.urgentHits += (0.4 + dep * 2.4 + near * 4) * (br.id === priorityId ? 1.5 : 1);
          }
        }
        hitBrick(br, ball);
        if (pass) { ball.vx = preVx; ball.vy = preVy; }
        // 与真实战斗一致的漏斗钢墙导流（仅从上方撞击钢墙顶面时生效）
        if (state.deep && br.deepWall && normal.ny === -1) deflectDeepWall(ball, state.deep.gapCenter, state.deep.gapHalf);
        if (isCleared()) break;
      }
    }
    if (res.cleared) break;
    if (fallSrc && bricks.some(b => b.alive && !(state.deep && b.steel) && b.y + b.h / 2 >= fallSrc.limitY)) { res.failed = true; break; }

    if (ball.vy > 0 && ball.y + ball.r >= paddleTop) {
      res.landing = { x: ball.x, y: paddleTop - ball.r - 0.5, vx: ball.vx, vy: ball.vy, t };
      res.end = 'landing';
      break;
    }

    if (state.affixWind) ball.vx += Math.sin((state.windT + t) * 0.9) * 130 * step;
    if (flightAge > PHYSICS.STALL_TIME) ball.vy += PHYSICS.STALL_PUSH * step;
    normalizeSpeed(ball, speed);

    if (record) { stepN++; if (stepN % 3 === 0 && res.path.length < 1500) res.path.push({ x: ball.x, y: ball.y }); }
  }
  if (record) res.path.push({ x: ball.x, y: ball.y });
  res.time = t;
  return res;
}

/* =========================================================================
 * 评估
 * ========================================================================= */

function shotValue(res, strat) {
  let v = res.score * strat.score + res.killW * strat.kill + res.gold * strat.gold
    + res.bossDmg * strat.boss + res.comboMax * strat.combo;
  if (res.threatW) v += res.threatW * (strat.threat || 200); // 下压模式：越靠下（尤其最低块）越优先清
  if (res.deepThreatW) v += res.deepThreatW * (strat.deepThreat || 1200); // 极限深算：底部威胁三次方放大
  if (res.urgentHits) v += res.urgentHits * (strat.urgentHit || 300);      // 防线：持续打击最低优先砖（含多击砖）
  if (res.gapPasses) v += res.gapPasses * (strat.gapPass || 900);          // 穿过唯一突破缝的弹道奖励
  if (res.bossKilled) v += strat.bossKill;
  if (res.cleared) v += strat.clear;
  if (res.failed) v -= 1e6;                                  // 这一杆期间失守：直接淘汰
  return v;
}

function powerupBonus(state, paddleX, strat) {
  if (!state.powerups || !state.powerups.length) return 0;
  const half = state.paddleW / 2;
  let best = 0;
  for (const pu of state.powerups) {
    if (pu.y < state.paddleY - 190 || pu.y > state.paddleY + 10) continue;
    if (Math.abs(pu.x - paddleX) <= half + (pu.r || 15) - 4) best = Math.max(best, strat.powerup);
  }
  return best;
}

function combine(list) {
  const o = { kills: 0, score: 0, gold: 0, bossDmg: 0, bossKilled: false, cleared: false, comboMax: 0, hits: 0, threatW: 0, threatKills: 0, deepThreatW: 0, gapPasses: 0, urgentHits: 0, failed: false };
  for (const r of list) {
    if (!r) continue;
    o.kills += r.kills; o.score += r.score; o.gold += r.gold;
    o.bossDmg += r.bossDmg; o.hits += r.hits;
    o.threatW += r.threatW || 0;
    o.deepThreatW += r.deepThreatW || 0;
    o.gapPasses += r.gapPasses || 0;
    o.urgentHits += r.urgentHits || 0;
    o.threatKills += r.threatKills || 0; o.failed = o.failed || !!r.failed;
    o.bossKilled = o.bossKilled || r.bossKilled;
    o.cleared = o.cleared || r.cleared;
    if (r.comboMax > o.comboMax) o.comboMax = r.comboMax;
  }
  return o;
}

function chainOf(node) {
  const out = [];
  let nd = node;
  while (nd) { out.push(nd.res); nd = nd.next; }
  return out;
}

/* =========================================================================
 * 接球后反弹搜索（可递归前瞻）
 * ========================================================================= */

function offsetsFor(opts, isTop) {
  if (isTop && opts.local) {
    const { center, range, n } = opts.local;
    const out = [];
    for (let i = 0; i < n; i++) out.push(clamp(center - range + (2 * range * i) / (n - 1), -1, 1));
    return out;
  }
  const n = isTop ? (opts.bounceSamples || 33) : (opts.nextSamples || 9);
  const out = [];
  for (let i = 0; i < n; i++) out.push(-1 + (2 * i) / (n - 1));
  return out;
}

/**
 * 已知落点 → 枚举挡板位置（等价于枚举接球偏移/反弹角）→ 推演并打分。
 * 返回最优候选 { paddleX, offset, res, val, total, next }；depth>1 时对前几名做下一杆前瞻。
 */
function searchAfterLanding(state, bricks, landing, opts, depth, record, isTop) {
  const strat = STRATEGIES[opts.strategy] || STRATEGIES.smart;
  const omni = !!opts.omni;
  const half = state.paddleW / 2;
  const padMin = PHYSICS.WALL_LEFT + half, padMax = PHYSICS.WALL_RIGHT - half;
  const maxAngle = state.maxAngle, speed = state.speed;
  const cands = [];
  const seen = new Set();
  const coarseStep = opts.step || ROUGH_STEP;
  // 空杆惩罚 + 反重复：避免高速下反复用同一偏移打出 0 击碎的无效循环
  const candVal = (res, px, act) => {
    let v = shotValue(res, strat) + powerupBonus(state, px, strat);
    if (res.end === 'landing') v -= Math.abs(res.landing.x - 240) * 0.02;
    if (res.end === 'landing' && !res.kills && !res.cleared && !res.bossKilled) v -= 600;
    if (isTop && opts.avoidOffset != null && Math.abs(act - opts.avoidOffset) < 0.14) v -= 1200;
    return v;
  };
  for (const off of offsetsFor(opts, isTop)) {
    const px = clamp(landing.x - off * half, padMin, padMax);
    const key = Math.round(px * 2);
    if (seen.has(key)) continue;
    seen.add(key);
    const act = clamp((landing.x - px) / half, -1, 1);
    const ang = act * maxAngle;
    const start = {
      x: landing.x, y: landing.y,
      vx: Math.sin(ang) * speed, vy: -Math.cos(ang) * speed,
      r: opts.r || R, type: opts.ballType || 'normal', combo: 0,
    };
    const res = simShot(state, start, { bricks, record: false, step: coarseStep });
    cands.push({ paddleX: px, offset: act, res, val: candVal(res, px, act), start, bricksIn: bricks });
  }
  if (!cands.length) return null;
  cands.sort((a, b) => b.val - a.val);
  // OMNI 引擎：对粗筛前 8 名用真实子步 1/240s 精算，消除高速下的碰撞与落点漂移
  let refined = 0;
  if (omni && isTop) {
    const topN = Math.min(8, cands.length);
    for (let k = 0; k < topN; k++) {
      const c = cands[k];
      c.res = simShot(state, c.start, { bricks: c.bricksIn, record: false, step: PHYSICS.SUBSTEP });
      c.val = candVal(c.res, c.paddleX, c.offset);
      refined++;
    }
    cands.sort((a, b) => b.val - a.val);
  }
  const beam = depth > 1 ? (omni ? (depth >= 3 ? 5 : 3) : (depth >= 3 ? 3 : 2)) : 1;
  let best = null;
  for (let k = 0; k < Math.min(beam, cands.length); k++) {
    const c = cands[k];
    let total = c.val, next = null;
    if (depth > 1 && c.res.end === 'landing' && !c.res.cleared && !c.res.bossKilled) {
      next = searchAfterLanding(state, c.res.bricks, c.res.landing, opts, depth - 1, false, false);
      if (next) total += next.total * DISC;
    }
    c.total = total; c.next = next;
    if (!best || total > best.total) best = c;
  }
  // 只为最终选中的方案录一次完整轨迹（避免给全部候选分配路径数组）
  if (best && isTop && record) {
    best.res = simShot(state, best.start, { bricks: best.bricksIn, record: true, step: PHYSICS.SUBSTEP });
  }
  if (best) best.compute = { candidates: cands.length, beam: Math.min(beam, cands.length), depth, refined };
  return best;
}

/* =========================================================================
 * 对外规划接口
 * ========================================================================= */

/**
 * 飞行中弹珠：推演到落点并规划最佳接球位置与反弹后的弹道。
 * @param {object} state readState() 快照
 * @param {object} ball  { x,y,vx,vy,r,type,combo }
 * @param {object} opts  { strategy, depth, record, bounceSamples, local, maxTime }
 */
export function planFlight(state, ball, opts = {}) {
  const strat = STRATEGIES[opts.strategy] || STRATEGIES.smart;
  const depth = clamp(Math.round(opts.depth || 1), 1, 3);
  const flight = simShot(state, ball, { record: opts.record !== false, maxTime: opts.maxTime || 20 });
  const baseVal = shotValue(flight, strat);
  const plan = {
    kind: 'flight', flight, bounce: null, next: null, paddleX: null, offset: 0,
    value: baseVal, depth,
  };
  let best = null;
  if (flight.end === 'landing' && !flight.cleared) {
    best = searchAfterLanding(state, flight.bricks, flight.landing,
      { ...opts, ballType: ball.type || 'normal' }, depth, true, true);
    if (best) {
      plan.paddleX = best.paddleX;
      plan.offset = best.offset;
      plan.bounce = best.res;
      plan.next = best.next;
      plan.value = baseVal + best.total;
    }
  }
  const chain = plan.bounce ? chainOf({ res: plan.bounce, next: plan.next }) : [];
  plan.summary = {
    now: combine([flight, chain[0]]),
    total: combine([flight, ...chain]),
    planned: chain.length,
  };
  const cc = best ? best.compute : null;
  plan.compute = {
    rounds: 1 + (cc ? 1 + depth : 0),
    candidates: cc ? cc.candidates : 1,
    refined: cc ? cc.refined : 0,
    beam: cc ? cc.beam : 0,
    depth,
    iterations: 1 + (cc ? cc.candidates + (cc.refined || 0) + cc.beam * depth : 0),
    offset: plan.offset,
  };
  return plan;
}

/**
 * 多球协同接球规划：挡板一次只能位于一处，需综合所有即将落地的球，
 * 选一个能“接住最多且反弹收益最高”的挡板位，而不是只优化单颗主球。
 *
 * 对候选挡板位 px：
 *   · 逐球判断是否落在其覆盖范围（与 collidePaddle 判定一致）
 *   · 接住的球按 (landing.x - px)/half 反算反弹角并推演击砖收益
 *   · 对最早落地却接不住的球给掉球惩罚（真实战斗中掉球会减少火力）
 * @param {object} state readState() 快照
 * @param {Array} balls 飞行中的球（已带落点信息时可传 infos）
 * @param {Array} infos [{ ball, res }]（res 为 simShot 到落点的结果）
 * @param {object} opts { strategy, depth, samples }
 */
export function planMultiCatch(state, infos, opts = {}) {
  const strat = STRATEGIES[opts.strategy] || STRATEGIES.smart;
  const half = state.paddleW / 2;
  const padMin = PHYSICS.WALL_LEFT + half, padMax = PHYSICS.WALL_RIGHT - half;
  const landers = infos.filter(f => f.res && f.res.end === 'landing' && f.res.landing);
  if (!landers.length) return null;

  const tMin = Math.min(...landers.map(f => f.res.landing.t));
  const r = opts.r || R;
  const maxAngle = state.maxAngle;
  const speed = state.speed;
  const samples = opts.samples || 24;
  const reach = r + half - 2; // 与 collidePaddle 的 |ball.x - paddle.x| <= half+r 一致

  // 预计算道具落点：狂潮道具概率高（最高 34%），保球之余应“顺手接道具”。
  // 落点用与真实下落同一套推演；狂潮无磁力线圈，落点与挡板位无关，可提到候选循环外。
  const puLandings = [];
  if (state.powerups && state.powerups.length) {
    for (const pu of state.powerups) {
      const pr = predictPowerup(state, pu, { maxTime: 6 });
      if (pr.t < 5.5) puLandings.push(pr.x);
    }
  }

  let best = null;
  for (let i = 0; i <= samples; i++) {
    const px = padMin + (padMax - padMin) * (i / samples);
    let value = 0, caught = 0, missedEarly = 0, misses = 0;
    const catches = [];
    for (const f of landers) {
      const L = f.res.landing;
      const canCatch = Math.abs(L.x - px) <= reach;
      if (!canCatch) {
        misses++;
        // 越早落地却接不住，惩罚越重（掉球即损失后续火力）
        if (L.t <= tMin + 0.25) missedEarly += (0.35 - Math.min(0.35, L.t)) + 0.1;
        continue;
      }
      caught++;
      const act = clamp((L.x - px) / half, -1, 1);
      const ang = act * maxAngle;
      const start = {
        x: L.x, y: L.y,
        vx: Math.sin(ang) * speed, vy: -Math.cos(ang) * speed,
        r, type: f.ball.type || 'normal', combo: f.ball.combo || 0,
      };
      const rr = simShot(state, start, {
        bricks: state.bricks.map(b => ({ ...b })), record: false,
        step: opts.omni ? PHYSICS.SUBSTEP : ROUGH_STEP,
      });
      const rv = shotValue(rr, strat);
      value += rv;
      catches.push({ id: f.ball.id, offset: act, res: rr, value: rv });
    }
    // 覆盖奖励：多球时“保住火力”优先于单球反弹收益——漏球会永久损失后续输出。
    // 权重需大于单球反弹价值差（可达数百），否则会被高收益单球位带偏而放弃覆盖。
    // 道具接取为次级奖励：仅在覆盖数相同时作为决胜项，绝不牺牲保球。
    let puGain = 0;
    for (const lx of puLandings) if (Math.abs(lx - px) <= half + (r || 15) - 4) puGain += strat.powerup;
    const total = value + caught * 520 + caught * caught * 260 - missedEarly * 420 + puGain;
    if (!best || total > best.total) best = { paddleX: px, caught, misses, total, value, puGain, catches };
  }
  return best;
}

/**
 * 弹珠吸附在挡板上：搜索最佳发射位，并（可选）向前推演 1~2 杆。
 * @param {object} state readState() 快照
 * @param {Array} stuck  [{ type, r }]（多颗吸附弹珠时按发射时的横向偏移/角度展开）
 * @param {number} launchAngle 游戏当前的发射角
 * @param {object} opts  { strategy, depth, record, launchSamples }
 */
export function planLaunch(state, stuck, launchAngle, opts = {}) {
  const strat = STRATEGIES[opts.strategy] || STRATEGIES.smart;
  const depth = clamp(Math.round(opts.depth || 1), 1, 3);
  const n = stuck.length;
  const half = state.paddleW / 2;
  const padMin = PHYSICS.WALL_LEFT + half, padMax = PHYSICS.WALL_RIGHT - half;
  const samples = opts.launchSamples || 37;
  const record = opts.record !== false;

  const angles = opts.edgeSweep ? [launchAngle - 0.3, launchAngle, launchAngle + 0.3] : [launchAngle];
  const evalPx = (px, angle, doRecord, doDepth, exact = false) => {
    let bricks = state.bricks.map(b => ({ ...b }));
    const flights = [];
    let value = 0, cleared = false;
    const step = (doRecord || exact) ? PHYSICS.SUBSTEP : ROUGH_STEP;
    for (let k = 0; k < n; k++) {
      const b = stuck[k];
      const r = b.r || R;
      const off = k - (n - 1) / 2;
      const bx = px + off * (r * 2 + 6);
      const by = state.paddleY - state.paddleH / 2 - r - 2;
      const a = angle + off * 0.2;
      const start = {
        x: bx, y: by,
        vx: Math.sin(a) * state.speed, vy: -Math.cos(a) * state.speed,
        r, type: b.type || 'normal', combo: 0,
      };
      const res = simShot(state, start, { bricks, record: doRecord, maxTime: 20, step });
      bricks = res.bricks;
      value += shotValue(res, strat);
      flights.push(res);
      if (res.cleared) { cleared = true; break; }
    }
    let bounce = null;
    let total = value;
    if (doDepth > 1 && !cleared && flights.length === 1 && flights[0].end === 'landing') {
      bounce = searchAfterLanding(state, flights[0].bricks, flights[0].landing,
        { ...opts, ballType: stuck[0].type || 'normal' }, doDepth - 1, doRecord, true);
      if (bounce) total += bounce.total * DISC;
    }
    return { paddleX: px, angle, flights, bounce, baseValue: value, value: total, cleared };
  };

  // 第一轮：粗筛全部发射位（当前杆收益）
  const cands = [];
  for (const angle of angles) {
    for (let i = 0; i < samples; i++) {
      const px = padMin + (padMax - padMin) * (i / (samples - 1));
      cands.push(evalPx(px, angle, false, 1));
    }
  }
  cands.sort((a, b) => b.baseValue - a.baseValue);

  // OMNI 引擎：对粗筛前 8 名用真实子步 1/240s 精算，修正高速弹道偏差后重新排序
  let refined = 0;
  if (opts.omni) {
    const topN = Math.min(8, cands.length);
    for (let k = 0; k < topN; k++) {
      const c = cands[k];
      const ev = evalPx(c.paddleX, c.angle, false, 1, true);
      c.flights = ev.flights; c.baseValue = ev.baseValue; c.value = ev.value; c.cleared = ev.cleared;
      refined++;
    }
    cands.sort((a, b) => b.baseValue - a.baseValue);
  }

  // 第二轮：对前几名做前瞻，选出总价值最高者
  let chosen = cands[0];
  const beam = opts.omni ? (depth >= 3 ? 5 : 3) : (depth >= 3 ? 3 : 2);
  if (depth > 1 || opts.omni) {
    let bestTotal = -Infinity;
    for (let k = 0; k < Math.min(beam, cands.length); k++) {
      const c = cands[k];
      const ev = evalPx(c.paddleX, c.angle, false, depth, true);
      c.flights = ev.flights; c.bounce = ev.bounce; c.value = ev.value; c.cleared = ev.cleared;
      if (ev.value > bestTotal) { bestTotal = ev.value; chosen = c; }
    }
  }
  // 第三轮：按需重算一次带轨迹记录的最终方案
  const finalC = record ? evalPx(chosen.paddleX, chosen.angle, true, depth, true) : chosen;

  const chain = chainOf(finalC.bounce);
  const plan = {
    kind: 'launch', paddleX: finalC.paddleX,
    flights: finalC.flights, bounce: chain[0] || null, next: finalC.bounce ? finalC.bounce.next : null,
    value: finalC.value, depth,
  };
  plan.summary = {
    now: combine(finalC.flights),
    total: combine([...finalC.flights, ...chain]),
    planned: chain.length,
  };
  const beamUsed = (depth > 1 || opts.omni) ? Math.min(beam, cands.length) : 1;
  plan.compute = {
    rounds: 3,
    samples,
    evaluated: cands.length,
    refined,
    beam: beamUsed,
    depth,
    iterations: samples + refined + beamUsed + 1,
    topValue: cands[0].baseValue,
    chosenValue: chosen.baseValue,
    paddleX: finalC.paddleX,
  };
  return plan;
}
