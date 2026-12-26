/** main.js — 启动引导与主循环 */
import { VIEW } from './config.js';
import { SaveManager } from './storage.js';
import { AudioManager } from './audio.js';
import { InputManager } from './input.js';
import { Game } from './game.js';
import { UI } from './ui.js';
import { RogueManager } from './rogue.js';
import { AssistManager } from './assist.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// 高清屏适配：以逻辑分辨率渲染，CSS 缩放显示
function setupHiDPI() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = VIEW.W * dpr;
  canvas.height = VIEW.H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
setupHiDPI();

const save = new SaveManager();
const audio = new AudioManager(save);
const input = new InputManager(canvas);
const rogue = new RogueManager({ save, audio });

let ui;
const game = new Game({
  save, audio, input, rogue,
  on: {
    screen: (name, data) => ui?.show(name, data),
    toast: (text, color, ms) => ui?.toast(text, color, ms),
    achievement: a => ui?.achievement(a),
    hud: d => ui?.updateHud(d),
    rogueClear: d => rogue.onBattleClear(d),
    rogueDefeat: () => rogue.defeat(),
    trialLock: on => assist?.lockTrial(on),
    deepLock: on => assist?.lockDeep(on),
    customApply: cfg => assist?.customApply(cfg),
    customLock: (on, cfg) => assist?.lockCustom(on, cfg),
  },
});
rogue.game = game;
ui = new UI({ save, audio, game, input, rogue });
input.onFirstGesture = () => { audio.init(); audio.resume(); };

// 隐藏战术核心：无界面入口，口令唤起（见 config.js ASSIST）
const assist = new AssistManager({ game, save, audio, rogue, ui, input });
game.assist = assist;
ui.assist = assist;
ui._renderDisplayPanel();

// 暴露调试句柄（控制台可用：__MS.game / __MS.rogue / __MS.assist / __MS.save）
window.__MS = { game, save, ui, input, audio, rogue, assist };

ui.show('menu');

// 主循环（固定上限 dt，避免切后台后大跳）
let last = performance.now();
function loop(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;         // 防穿透：限制单帧步长
  game.update(dt);
  assist.tick(dt);
  ctx.save();
  ctx.setTransform(canvas.width / VIEW.W, 0, 0, canvas.height / VIEW.H, 0, 0);
  game.render(ctx);
  ctx.restore();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// 页面隐藏时自动暂停
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.state === 'playing') game.togglePause();
});

window.addEventListener('resize', setupHiDPI);
