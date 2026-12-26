/**
 * physics.js — 打砖块物理：恒定速率、AABB 砖块碰撞、挡板角度控制反弹
 * 固定子步 + 位置修正，避免高速穿透与陷入。球速率恒定（无重力/阻力）。
 */
import { PHYSICS, FEEL } from './config.js';

const clampTo = (v, a, b) => v < a ? a : v > b ? b : v;

/** 圆-矩形(AABB)碰撞：最近点法，完美反弹（速率不变）。返回碰撞法线或 null */
export function collideBrick(ball, rect) {
  const cx = clampTo(ball.x, rect.x - rect.w / 2, rect.x + rect.w / 2);
  const cy = clampTo(ball.y, rect.y - rect.h / 2, rect.y + rect.h / 2);
  const dx = ball.x - cx, dy = ball.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= ball.r * ball.r) return null;

  let nx, ny, dist;
  if (d2 > 1e-8) {
    dist = Math.sqrt(d2); nx = dx / dist; ny = dy / dist;
  } else {
    // 圆心陷入矩形：取最近边法线
    const left = ball.x - (rect.x - rect.w / 2);
    const right = (rect.x + rect.w / 2) - ball.x;
    const top = ball.y - (rect.y - rect.h / 2);
    const bottom = (rect.y + rect.h / 2) - ball.y;
    const m = Math.min(left, right, top, bottom);
    if (m === left) { nx = -1; ny = 0; dist = -left; }
    else if (m === right) { nx = 1; ny = 0; dist = -right; }
    else if (m === top) { nx = 0; ny = -1; dist = -top; }
    else { nx = 0; ny = 1; dist = -bottom; }
  }

  // 位置修正：推出到接触点外
  ball.x += nx * (ball.r - dist + 0.5);
  ball.y += ny * (ball.r - dist + 0.5);

  // 法向反射，保持速率（完美弹性）
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    ball.vx -= 2 * vn * nx;
    ball.vy -= 2 * vn * ny;
  }
  return { nx, ny };
}

/** 墙壁碰撞（左右上），完美反弹 */
export function resolveWalls(ball) {
  let hit = false;
  if (ball.x - ball.r < PHYSICS.WALL_LEFT) {
    ball.x = PHYSICS.WALL_LEFT + ball.r;
    ball.vx = Math.abs(ball.vx); hit = true;
  } else if (ball.x + ball.r > PHYSICS.WALL_RIGHT) {
    ball.x = PHYSICS.WALL_RIGHT - ball.r;
    ball.vx = -Math.abs(ball.vx); hit = true;
  }
  if (ball.y - ball.r < PHYSICS.WALL_TOP) {
    ball.y = PHYSICS.WALL_TOP + ball.r;
    ball.vy = Math.abs(ball.vy); hit = true;
  }
  return hit;
}

/**
 * 挡板碰撞：根据撞击点偏离中心的比例决定反弹角度（经典打砖块操控）。
 * offset ∈ [-1,1]；control 提升角度灵敏度。返回是否碰撞。
 */
export function collidePaddle(ball, paddle, control = 1) {
  const halfW = paddle.w / 2;
  if (ball.y + ball.r < paddle.y - paddle.h / 2) return false;
  if (ball.y - ball.r > paddle.y + paddle.h / 2) return false;
  if (ball.x < paddle.x - halfW - ball.r || ball.x > paddle.x + halfW + ball.r) return false;
  if (ball.vy <= 0) return false; // 只接住下落的球

  ball.y = paddle.y - paddle.h / 2 - ball.r - 0.5;
  let offset = (ball.x - paddle.x) / halfW;
  offset = clampTo(offset, -1, 1);
  const maxAngle = Math.min(1.32, PHYSICS.BOUNCE_ANGLE * control);
  const angle = offset * maxAngle;              // 0 = 垂直向上
  const speed = Math.min(PHYSICS.SPEED_MAX, Math.hypot(ball.vx, ball.vy) + FEEL.PADDLE_HIT_BOOST);
  ball.vx = Math.sin(angle) * speed;
  ball.vy = -Math.cos(angle) * speed;           // 向上
  // 轻微"推球"：跟随挡板移动方向
  ball.vx += paddle.vx * 0.16;
  const s = Math.hypot(ball.vx, ball.vy);
  ball.vx = ball.vx / s * speed; ball.vy = ball.vy / s * speed;
  return true;
}

/**
 * 极限深算「漏斗钢墙」：弹珠从上方落到固定钢墙顶面时，按斜面导流朝唯一缺口偏转，
 * 保证进入上层腔体的弹珠最终能从缺口返回挡板，避免卡在钢墙上方导致 AI 无法接管。
 * 真实战斗与战术核心推演共用，确保 1:1 对齐。
 */
export function deflectDeepWall(ball, gapCenter, gapHalf = 55) {
  const sp = Math.hypot(ball.vx, ball.vy) || 1;
  const dir = gapCenter >= ball.x ? 1 : -1;
  const dist = Math.abs(gapCenter - ball.x);
  if (dist <= gapHalf + 75) {
    // 漏斗入口：贴着钢墙顶面滑向缺口，随后直接下落穿缝返回挡板
    ball.vx = dir * sp * 0.96;
    ball.vy = sp * 0.28;
  } else {
    // 远处钢墙：斜面朝缺口导流，下一次撞击会更接近缺口
    ball.vx = dir * sp * 0.82;
    ball.vy = -sp * 0.57;
  }
  normalizeSpeed(ball, sp);
}

/** 保持球速率恒定在某个值 */
export function normalizeSpeed(ball, speed) {
  const s = Math.hypot(ball.vx, ball.vy);
  if (s < 1e-6) { ball.vx = 0; ball.vy = -speed; return; }
  ball.vx = ball.vx / s * speed;
  ball.vy = ball.vy / s * speed;
}
