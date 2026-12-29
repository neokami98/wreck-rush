// Wreck Rush — keyboard and multi-touch input.
import { CONFIG } from './config.js';

const LEFT_KEYS = ['ArrowLeft', 'KeyA'];
const RIGHT_KEYS = ['ArrowRight', 'KeyD'];
const BRAKE_KEYS = ['ArrowDown', 'KeyS', 'Space'];
const HANDLED_KEYS = new Set([
  ...LEFT_KEYS,
  ...RIGHT_KEYS,
  ...BRAKE_KEYS,
  'ArrowUp', 'KeyW', 'KeyE', 'KeyQ', 'Tab',
]);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

const TEXT_INPUT_TYPES = new Set([
  'text', 'search', 'email', 'number', 'password', 'tel', 'url',
  'date', 'datetime-local', 'month', 'time', 'week',
]);

// Text fields take keyboard input; sliders (range inputs) are not text fields.
function isTextField(target) {
  if (!target || !target.tagName) return false;
  if (target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') return true;
  if (target.isContentEditable) return true;
  if (target.tagName === 'INPUT') {
    const type = String(target.type || 'text').toLowerCase();
    return TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

export class Input {
  constructor({ steerZone, brakeButton, steerButtons, onFire, onSelect }) {
    this.onFire = onFire;
    this.onSelect = onSelect;
    this.firePointer = null;
    this.steerZone = steerZone;
    this.brakeButton = brakeButton;
    this.steerButtons = steerButtons; // { left, right }

    this.keys = new Set();
    this.steerPointers = new Map(); // pointerId -> -1 (left) | +1 (right)
    this.brakePointers = new Set();

    // Reused snapshot read by the game loop.
    this.state = {
      steer: 0,      // -1 left .. +1 right
      brake: false,  // drift / brake held
    };

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onBlur = this._onBlur.bind(this);
    this._onFocusIn = this._onFocusIn.bind(this);
    this._onSteerDown = this._onSteerDown.bind(this);
    this._onSteerMove = this._onSteerMove.bind(this);
    this._onSteerUp = this._onSteerUp.bind(this);
    this._onBrakeDown = this._onBrakeDown.bind(this);
    this._onBrakeUp = this._onBrakeUp.bind(this);

    this._attach();
    this.update();
  }

  _attach() {
    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    document.addEventListener('focusin', this._onFocusIn);

    const sz = this.steerZone;
    sz.addEventListener('pointerdown', this._onSteerDown);
    sz.addEventListener('pointermove', this._onSteerMove);
    sz.addEventListener('pointerup', this._onSteerUp);
    sz.addEventListener('pointercancel', this._onSteerUp);
    sz.addEventListener('lostpointercapture', this._onSteerUp);

    const bb = this.brakeButton;
    bb.addEventListener('pointerdown', this._onBrakeDown);
    bb.addEventListener('pointerup', this._onBrakeUp);
    bb.addEventListener('pointercancel', this._onBrakeUp);
    bb.addEventListener('lostpointercapture', this._onBrakeUp);

    document.querySelectorAll('#slots button').forEach((button, i) => {
      button.addEventListener('click', () => this.onSelect(i));
    });
    this._bindTrigger(document.getElementById('fire-button'), false);
    this._bindTrigger(document.getElementById('rear-button'), true);

    // Block page scroll, zoom, pull-to-refresh, long-press menus and gestures.
    // (touchstart is left alone so menu buttons still receive their click;
    // touchmove on a settings slider is left to the slider itself.)
    const stop = (e) => {
      if (e.type === 'touchmove' && e.target.closest?.('.overlay, #perf-summary')) return;
      e.preventDefault();
    };
    document.addEventListener('touchmove', stop, { passive: false });
    document.addEventListener('gesturestart', stop, { passive: false });
    document.addEventListener('gesturechange', stop, { passive: false });
    document.addEventListener('gestureend', stop, { passive: false });
    document.addEventListener('dblclick', stop, { passive: false });
    document.addEventListener('contextmenu', stop);
    window.addEventListener('wheel', (e) => {
      if (e.ctrlKey) e.preventDefault();
    }, { passive: false });
  }

  _bindTrigger(button, rear) {
    button.addEventListener('pointerdown', e => {
      if (this.firePointer != null || e.button !== 0) return;
      e.preventDefault();
      try { button.setPointerCapture(e.pointerId); } catch { return; }
      this.firePointer = e.pointerId;
      this.fireY = e.clientY;
    });
    const release = e => {
      if (this.firePointer !== e.pointerId) return;
      const swipe = !this.split && e.clientY - this.fireY >= CONFIG.combat.swipePx;
      if (!swipe && e.type !== 'pointerup') return;
      this.cancelFire();
      this.onFire(rear || swipe);
    };
    const cancel = e => { if (this.firePointer === e.pointerId) this.cancelFire(); };
    button.addEventListener('pointermove', release);
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', cancel);
    button.addEventListener('lostpointercapture', cancel);
  }

  cancelFire() {
    this.firePointer = null;
  }

  _onKeyDown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!HANDLED_KEYS.has(e.code)) return;
    if (isTextField(e.target)) return;
    e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code === 'Tab') this.onSelect(-1);
    if (e.code === 'KeyE' || e.code === 'KeyQ') this.onFire(e.code === 'KeyQ');
    this.update();
  }

  _onKeyUp(e) {
    if (!this.keys.has(e.code)) return;
    this.keys.delete(e.code);
    this.update();
  }

  // A text field taking focus drops any driving keys still held from before.
  _onFocusIn(e) {
    if (!isTextField(e.target) || this.keys.size === 0) return;
    this.keys.clear();
    this.update();
  }

  _onBlur() {
    this.clear();
  }

  // Steering pad: the whole zone steers by thumb position; sliding across
  // the middle switches sides without lifting.
  _steerSide(e) {
    const r = this.steerZone.getBoundingClientRect();
    return e.clientX < r.left + r.width / 2 ? -1 : 1;
  }

  _onSteerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      this.steerZone.setPointerCapture(e.pointerId);
    } catch (err) { /* ignore */ }
    this.steerPointers.set(e.pointerId, this._steerSide(e));
    this.update();
  }

  _onSteerMove(e) {
    if (!this.steerPointers.has(e.pointerId)) return;
    const side = this._steerSide(e);
    if (this.steerPointers.get(e.pointerId) !== side) {
      this.steerPointers.set(e.pointerId, side);
      this.update();
    }
  }

  _onSteerUp(e) {
    if (!this.steerPointers.delete(e.pointerId)) return;
    this.update();
  }

  _onBrakeDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      this.brakeButton.setPointerCapture(e.pointerId);
    } catch (err) { /* ignore */ }
    this.brakePointers.add(e.pointerId);
    this.update();
  }

  _onBrakeUp(e) {
    if (!this.brakePointers.delete(e.pointerId)) return;
    this.update();
  }

  _hasAny(codes) {
    for (let i = 0; i < codes.length; i++) {
      if (this.keys.has(codes[i])) return true;
    }
    return false;
  }

  update() {
    const left = this._hasAny(LEFT_KEYS);
    const right = this._hasAny(RIGHT_KEYS);
    let touchSteer = 0;
    for (const side of this.steerPointers.values()) touchSteer += side;
    touchSteer = clamp(touchSteer, -1, 1);

    const s = this.state;
    s.steer = clamp((right ? 1 : 0) - (left ? 1 : 0) + touchSteer, -1, 1);
    s.brake = this.brakePointers.size > 0 || this._hasAny(BRAKE_KEYS);

    if (this.steerButtons) {
      if (this.steerButtons.left) this.steerButtons.left.classList.toggle('active', left || touchSteer < 0);
      if (this.steerButtons.right) this.steerButtons.right.classList.toggle('active', right || touchSteer > 0);
    }
    if (this.brakeButton) this.brakeButton.classList.toggle('active', s.brake);
  }

  clear() {
    this.firePointer = null;
    this.keys.clear();
    this.steerPointers.clear();
    this.brakePointers.clear();
    this.update();
  }
}

export default Input;
