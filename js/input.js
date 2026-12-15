/** input.js — 统一输入：鼠标 / 键盘 / 触屏（打砖块） */
import { VIEW } from './config.js';

export class InputManager {
  constructor(canvas) {
    this.canvas = canvas;
    this.onPaddle = null;     // (x) 指针模式挡板目标位置
    this.onAction = null;     // 'launch' | 'laser' | 'left' | 'right' | 'restart'
    this.onPause = null;
    this.onFirstGesture = null;
    this.active = false;
    this.pointerId = null;
    this.mode = 'pointer';    // pointer | keyboard
    this.keyLeft = false; this.keyRight = false;
    this._gestureDone = false;
    this._bind();
  }

  _gesture() { if (!this._gestureDone) { this._gestureDone = true; this.onFirstGesture?.(); } }

  _toLocal(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * VIEW.W, y: (e.clientY - r.top) / r.height * VIEW.H };
  }

  _bind() {
    const c = this.canvas;
    const down = e => {
      this._gesture();
      if (!this.active) return;
      e.preventDefault();
      if (this.pointerId != null) return;
      this.pointerId = e.pointerId ?? 'mouse';
      this.mode = 'pointer';
      this.onPaddle?.(this._toLocal(e).x);
      this.onAction?.('launch');           // 点击即发射 / 发射激光
      try { c.setPointerCapture?.(e.pointerId); } catch (_) {}
    };
    const move = e => {
      if (!this.active) return;
      if (e.pointerId === this.pointerId || this.pointerId == null) {
        this.mode = 'pointer';
        this.onPaddle?.(this._toLocal(e).x);
      }
    };
    const up = e => { if (e.pointerId === this.pointerId) { this.pointerId = null; } };

    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('contextmenu', e => e.preventDefault());

    window.addEventListener('keydown', e => {
      this._gesture();
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') { this.keyLeft = true; this.mode = 'keyboard'; this.onAction?.('left'); e.preventDefault(); }
      else if (k === 'arrowright' || k === 'd') { this.keyRight = true; this.mode = 'keyboard'; this.onAction?.('right'); e.preventDefault(); }
      else if (k === ' ' || k === 'spacebar') {
        e.preventDefault();
        if (!e.repeat && this.active) this.onAction?.('launch');
      }
      else if (k === 'p' || k === 'escape') { this.onPause?.(); e.preventDefault(); }
      else if (k === 'r') { this.onAction?.('restart'); }
    });
    window.addEventListener('keyup', e => {
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') this.keyLeft = false;
      else if (k === 'arrowright' || k === 'd') this.keyRight = false;
    });
  }

  setActive(v) { this.active = v; if (!v) { this.pointerId = null; this.keyLeft = this.keyRight = false; } }
  get keyDir() { return (this.keyRight ? 1 : 0) - (this.keyLeft ? 1 : 0); }
}
