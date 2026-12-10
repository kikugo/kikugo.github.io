// On wide screens the guide's stick figure leaves its panel and roams the page:
// it jumps through the empty margins, left or right, to stand beside whatever
// the guide is talking about and face it, with a speech bubble over its head.
//
// The top half is plain geometry (where to stand, how to get there) and runs in
// node for the tests. The bottom half moves the figure on the page. Everything
// is in viewport pixels.

/**
 * The figure's box, and where its feet and head sit in it. figure/*.json draw
 * on a 300x320 canvas, shown here at 0.4375 scale. `bubble` is the speech
 * bubble's tallest height, kept free above the figure.
 */
export const FIG = { width: 132, height: 140, feet: 136, headX: 66, headTop: 26, bubble: 140 };

const GAP = 24; // between the main column and the figure
const CONTROLS = 110; // kept clear at the bottom for the control pill and the dock
const BUBBLE_CHARS = 220;
// jump.json leaves the ground 9/30 of the way in and lands at 24/30.
const TAKE_OFF = 0.3;
const LAND = 0.8;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = (k) => k * k * (3 - 2 * k);

/**
 * Which margin to stand in, 'left' or 'right': the one nearest the anchor.
 * A card in the grid's left column gets the left margin. Headings are
 * left-aligned, so sections do too. The hero has the avatar on the right.
 */
export function sideFor(anchor, kind, main) {
  if (kind === 'section') return 'left';
  if (kind === 'project') {
    return (anchor.left + anchor.right) / 2 < (main.left + main.right) / 2 ? 'left' : 'right';
  }
  return 'right';
}

/**
 * Where the figure stands beside an anchor's rect: { x, y, side }, with x and y
 * its box's top-left. kind: 'project' (a card), 'section' (a heading's rect) or
 * 'hero'. viewport: { width, height, top }, where top (optional) is a strip at
 * the top right to keep the bubble out of, such as the language switch.
 */
export function standPoint(anchor, kind, main, viewport, fig = FIG, side = sideFor(anchor, kind, main)) {
  // In the margin, fully on screen.
  const x = side === 'left'
    ? Math.max(8, main.left - GAP - fig.width)
    : Math.max(0, Math.min(main.right + GAP, viewport.width - fig.width));
  let feet;
  if (kind === 'project') feet = anchor.top + Math.min(anchor.height * 0.45, 160); // the card's upper half
  else if (kind === 'section') feet = anchor.bottom; // just below the heading's baseline
  else feet = anchor.top + anchor.height / 2; // beside the middle
  // Room for the bubble above, and clear of the controls below.
  const top = (side === 'right' ? viewport.top || 0 : 0) + fig.bubble + 16;
  const bottom = viewport.height - CONTROLS - fig.height;
  const y = Math.max(0, Math.min(Math.max(feet - fig.feet, top), bottom));
  return { x, y, side };
}

/**
 * How to get from one stand point to the next: { kind, duration, height, flip }.
 * Points may carry a side; changing sides is a jump across the main column.
 */
export function travelPlan(from, to, { reducedMotion = false } = {}) {
  if (reducedMotion) return { kind: 'fade', duration: 240, height: 0, flip: false };
  const d = Math.hypot(to.x - from.x, to.y - from.y);
  const across = Boolean(from.side && to.side && from.side !== to.side);
  if (d < 90 && !across) return { kind: 'slide', duration: 380, height: 0, flip: false };
  return {
    kind: 'jump',
    duration: clamp(650 + d * 0.6, 700, 1400),
    // High enough to clear the column when crossing it, but not so high it
    // leaves the top of the window (y counts down from there).
    height: Math.max(across ? 140 : 80, Math.min(80 + d * 0.3, 260, Math.min(from.y, to.y) - 8)),
    // A front flip on long jumps.
    flip: d > 320,
  };
}

/**
 * Where the figure is `t` (0..1) of the way through a plan:
 * { x, y, rotate, opacity, side }, where side is the margin it faces into.
 * A jump only moves while jump.json is off the ground, and turns to face its
 * new side at take-off. 'drop' is the entrance: a fall that speeds up, with the
 * same take-off and landing as a jump.
 */
export function arcAt(plan, from, to, t) {
  const k = clamp(Number.isFinite(t) ? t : 1, 0, 1);
  const at = (p, side, rotate = 0, opacity = 1) => ({ x: p.x, y: p.y, rotate, opacity, side });
  const mix = (e) => ({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e });
  // Fade out where it was, then in where it's going.
  if (plan.kind === 'fade') return k < 0.5 ? at(from, from.side, 0, 1 - 2 * k) : at(to, to.side, 0, 2 * k - 1);
  if (plan.kind === 'slide') return at(mix(ease(k)), k < 0.5 ? from.side : to.side);
  if (k <= TAKE_OFF) return at(from, from.side);
  if (k >= LAND) return at(to, to.side);
  const a = (k - TAKE_OFF) / (LAND - TAKE_OFF);
  if (plan.kind === 'drop') {
    return at({ x: from.x + (to.x - from.x) * ease(a), y: from.y + (to.y - from.y) * a * a }, to.side);
  }
  const p = mix(ease(a));
  return at(
    { x: p.x, y: p.y - (plan.height || 0) * 4 * a * (1 - a) },
    to.side,
    plan.flip ? 360 * ease(a) : 0,
  );
}

/** The latest part of a long caption: about the last `max` characters, from a word start. */
export function bubbleText(text, max = BUBBLE_CHARS) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  let tail = t.slice(-max);
  // Cut mid-word: start at the next word instead.
  if (t[t.length - max - 1] !== ' ') {
    const space = tail.indexOf(' ');
    if (space >= 0 && space < tail.length - 1) tail = tail.slice(space + 1);
  }
  return `…${tail}`;
}

// ---- On the page ----

const IDLE = new Set(['idle', 'closed']); // the guide's states that leave it free to fidget
const SPRING = 170; // stiffness of the follow spring; damped so it never overshoots
const SETTLE_MS = 140; // scrolling counts as done after this long without a scroll event
const SETTLE_MAX_MS = 900; // and never waits longer than this
const HEADINGS = /^H[1-6]$/;

/**
 * Moves the figure (a FigureView) around the margins with a speech bubble.
 * The figure's box is `view.container` when a view is given, so a view can be
 * kept from one session to the next; otherwise draw into `figureEl`.
 */
export class Roamer {
  constructor({
    view = null, reducedMotion = false, mainEl = document.querySelector('main'),
    clearOf = document.querySelector('.lang-switch'), // the bubble stays below it while it's on screen
  } = {}) {
    this.view = view;
    this.reducedMotion = reducedMotion;
    this.mainEl = mainEl;
    this.clearOf = clearOf;

    // One fixed layer over the page that never takes a click.
    this.el = document.createElement('div');
    this.el.className = 'concierge-roamer';
    this.el.style.visibility = 'hidden'; // until enter() places the figure
    this.figureEl = view?.container ?? document.createElement('div');
    this.figureEl.classList.add('concierge-roamer-figure');
    this.bubble = document.createElement('div');
    this.bubble.className = 'concierge-bubble';
    this.bubble.setAttribute('aria-hidden', 'true'); // the panel's caption is the accessible copy
    this.bubbleTextEl = document.createElement('div');
    this.bubbleTextEl.className = 'concierge-bubble-text';
    this.bubble.appendChild(this.bubbleTextEl);
    this.el.append(this.bubble, this.figureEl);
    document.body.appendChild(this.el);

    this.anchor = null; // element the figure stands beside
    this.kind = 'hero';
    this.pos = null; // top-left of the figure's box once it has entered
    this.side = 'right'; // the margin it stands in, and faces out of
    this.vy = 0; // follow speed, px/s
    this.travel = null; // the move under way
    this.pending = null; // a new anchor, waiting for the page to stop scrolling
    this.lastScroll = -Infinity;
    this.guide = 'idle';
    this.fidgetAt = Infinity;
    this.skidding = false;
    this.skidUntil = 0;
    this.resume = 'idle'; // the loop to go back to after skidding
    this.bubbleSize = { w: 0, h: 0 };
    this.drawn = { transform: '', bubble: '', tail: '', opacity: '' };
    this.raf = 0;
    this.last = 0;
    this.leaving = null;
    this.destroyed = false;

    this._place({ x: 0, y: -1000 }, 0, 1); // out of sight until it enters
    this._tick = this._tick.bind(this);
    this._onScroll = () => { this.lastScroll = performance.now(); };
    this._onVisibility = () => this._run();
    addEventListener('scroll', this._onScroll, { passive: true });
    document.addEventListener('visibilitychange', this._onVisibility);
    this._run();
  }

  /** Drops the figure in from above the viewport to stand beside `el` (the hero). */
  enter(el = document.getElementById('hero')) {
    if (this.destroyed || this.leaving) return Promise.resolve();
    this._setAnchor(el, 'hero');
    const to = this._target() ?? { x: this._viewport().width - FIG.width - GAP, y: FIG.bubble + 16 };
    this.el.style.visibility = '';
    if (this.reducedMotion) {
      return this._go({ kind: 'fade', duration: 240 }, to, to, { live: true, opacity: (k) => k });
    }
    const from = { x: to.x, y: -FIG.height - 40 };
    return this._go({ kind: 'drop', duration: 1000 }, from, to, { live: true });
  }

  /** Goes to stand beside `el` once the page stops scrolling. kind: 'project' | 'section'. */
  anchorTo(el, kind = 'section') {
    if (!el || this.destroyed || this.leaving) return;
    this.pending = { el, kind, since: performance.now() };
  }

  /** Shows `text` in the bubble; who is 'ai' or 'user'. Empty text hides it. */
  say(text, who = 'ai') {
    if (this.destroyed) return;
    const shown = bubbleText(text);
    if (!shown) {
      this.bubble.classList.remove('is-on');
      return;
    }
    this.bubble.classList.toggle('is-user', who === 'user');
    this.bubbleTextEl.textContent = who === 'user' ? `you: ${shown}` : shown;
    this.bubble.classList.add('is-on');
    this.bubbleSize = { w: this.bubble.offsetWidth, h: this.bubble.offsetHeight };
  }

  /**
   * The session's state ('speaking', 'idle', ...): the figure fidgets only while
   * idle. `loop` is the figure loop for it; mid-skid it plays once the skid ends.
   */
  setGuideState(state, loop) {
    this.guide = state;
    this._fidgetLater();
    if (!loop) return;
    if (this.skidding) this.resume = loop;
    else this.view?.setState(loop);
  }

  /** A short hop up and fade out, then everything is removed. */
  leave() {
    if (this.leaving) return this.leaving;
    if (this.destroyed || (!this.pos && !this.travel)) {
      this.destroy();
      return Promise.resolve();
    }
    this.pending = null;
    this.say('');
    this._endTravel();
    const from = { ...this.drawnPos, side: this.side };
    const done = this.reducedMotion
      ? this._go({ kind: 'fade', duration: 240 }, from, from, { opacity: (k) => 1 - k })
      : this._go({ kind: 'jump', duration: 650, height: 30, flip: false }, from, { ...from, y: from.y - 50 }, {
        // Gone by the top of the hop.
        opacity: (k) => 1 - clamp((k - TAKE_OFF) / 0.35, 0, 1),
      });
    this.leaving = done.then(() => this.destroy());
    return this.leaving;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    removeEventListener('scroll', this._onScroll);
    document.removeEventListener('visibilitychange', this._onVisibility);
    this._endTravel();
    this._skid(false);
    this.pending = null;
    this.el.remove();
    // The view's box may move into the next session's roamer: leave it clean.
    this.figureEl.style.transform = '';
  }

  _setAnchor(el, kind) {
    // A section's stand point is beside its heading.
    this.anchor = kind === 'section' && el && !HEADINGS.test(el.tagName) ? el.querySelector('h2, h1') ?? el : el;
    this.kind = kind;
  }

  _viewport() {
    const top = this.clearOf?.isConnected ? Math.max(0, this.clearOf.getBoundingClientRect().bottom) : 0;
    const vp = { width: document.documentElement.clientWidth, height: window.innerHeight, top };
    this.vw = vp.width; // for _place, which only writes
    return vp;
  }

  // Where to stand beside the current anchor right now, or null if it can't be seen.
  _target() {
    const el = this.anchor;
    if (!el?.isConnected) return null;
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return null; // hidden
    const vp = this._viewport();
    const main = this.mainEl?.getBoundingClientRect() ??
      { left: FIG.width + GAP * 2, right: vp.width - FIG.width - GAP * 2 };
    this.mainLeft = main.left;
    this.mainRight = main.right;
    return standPoint(r, this.kind, main, vp, FIG, sideFor(r, this.kind, main));
  }

  // Starts a move. Resolves when it lands. Options: live (follow the anchor
  // while moving), opacity (k -> opacity, for entering and leaving), then (on landing).
  _go(plan, from, to, { live = false, opacity = null, then = null } = {}) {
    this._endTravel();
    return new Promise((resolve) => {
      this.travel = { plan, from, to, live, opacity, then, start: performance.now(), resolve };
      // Crossing the main column, the bubble goes and comes back on the other side.
      this.bubble.classList.toggle('is-flying', from.side !== to.side);
      // The figure's own motion keeps time with the move.
      if (plan.kind === 'jump' || plan.kind === 'drop') this.view?.playOnce('jump', plan.duration);
      else if (plan.kind === 'slide') this._skid(true);
    });
  }

  // Finishes the move under way where it is, without its landing action.
  _endTravel() {
    const tr = this.travel;
    if (!tr) return;
    this.travel = null;
    this.side = this.drawnSide ?? this.side;
    this.bubble.classList.remove('is-flying');
    if (tr.plan.kind === 'slide') this._skid(false);
    tr.resolve();
  }

  _land() {
    const tr = this.travel;
    this.travel = null;
    if (tr.plan.kind === 'slide') this._skid(false);
    this.pos = { x: tr.to.x, y: tr.to.y };
    this.side = tr.to.side ?? this.side;
    this.bubble.classList.remove('is-flying');
    this.vy = 0;
    this._fidgetLater();
    tr.then?.();
    tr.resolve();
  }

  // Sets off for the anchor that was waiting.
  _depart() {
    const { el, kind } = this.pending;
    this.pending = null;
    this._setAnchor(el, kind);
    const to = this._target();
    if (!to) return;
    const point = () => { if (kind === 'project' && !this.pending) this.view?.point(); };
    const from = { ...this.pos, side: this.side };
    if (to.side === from.side && Math.hypot(to.x - from.x, to.y - from.y) < 4) {
      point();
      return;
    }
    const plan = travelPlan(from, to, { reducedMotion: this.reducedMotion });
    this._go(plan, from, to, { live: true, then: point });
  }

  // Hops in place now and then while the guide waits.
  _hop() {
    const at = { ...this.pos, side: this.side };
    this._go({ kind: 'jump', duration: 650, height: 24, flip: false }, at, at, { live: true });
  }

  _fidgetLater() {
    this.fidgetAt = performance.now() + 10000 + Math.random() * 5000;
  }

  // Glides on the skid loop. The guide may change the figure's state meanwhile:
  // that state is kept to go back to.
  _skid(on) {
    const v = this.view;
    if (on === this.skidding) return;
    this.skidding = on;
    if (!v) return;
    if (on) {
      if (v.state !== 'skid') this.resume = v.state;
      v.setState('skid');
    } else {
      v.setState(this.resume);
    }
  }

  _run() {
    const go = !this.destroyed && !document.hidden;
    if (go && !this.raf) {
      this.last = 0;
      this.raf = requestAnimationFrame(this._tick);
    } else if (!go && this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  _tick(now) {
    this.raf = requestAnimationFrame(this._tick);
    const dt = this.last ? Math.min(1 / 30, Math.max(0, (now - this.last) / 1000)) : 0;
    this.last = now;
    if (this.skidding && this.view && this.view.state !== 'skid') {
      this.resume = this.view.state;
      this.view.setState('skid');
    }

    const tr = this.travel;
    if (tr) {
      if (tr.live) tr.to = this._target() ?? tr.to;
      const k = (now - tr.start) / tr.plan.duration;
      const p = arcAt(tr.plan, tr.from, tr.to, k);
      // Land first, so the bubble is placed in the new margin on the same frame.
      if (k >= 1) this._land();
      this._place(p, p.rotate, tr.opacity ? tr.opacity(clamp(k, 0, 1)) : p.opacity, p.side ?? this.side);
      return;
    }
    if (!this.pos || this.leaving) return;

    if (this.pending) {
      // Stand still (not following the old anchor) until the scrolling stops.
      const quiet = now - Math.max(this.lastScroll, this.pending.since);
      if (quiet >= SETTLE_MS || now - this.pending.since >= SETTLE_MAX_MS) this._depart();
      else this._place(this.pos, 0, 1);
      return;
    }

    // Follow the anchor as the page scrolls.
    const vp = this._viewport();
    const to = this._target();
    if (to && to.side !== this.side) {
      // The layout changed under it (a resize): jump across to the other side.
      const from = { ...this.pos, side: this.side };
      this._go(travelPlan(from, to, { reducedMotion: this.reducedMotion }), from, to, { live: true });
      return;
    }
    if (to) {
      this.pos.x = to.x;
      if (this.reducedMotion) {
        this.pos.y = to.y;
        this.vy = 0;
      } else {
        this.vy += (SPRING * (to.y - this.pos.y) - 2 * Math.sqrt(SPRING) * this.vy) * dt;
        this.pos.y = clamp(this.pos.y + this.vy * dt, 0, vp.height - FIG.height);
        if (Math.abs(to.y - this.pos.y) < 0.5 && Math.abs(this.vy) < 5) {
          this.pos.y = to.y;
          this.vy = 0;
        }
      }
    }
    // Faster than about 6 px a frame (at 60 fps), it glides on the skid loop.
    const perFrame = Math.abs(this.vy) / 60;
    if (perFrame > 6) {
      this._skid(true);
      this.skidUntil = now + 200;
    } else if (this.skidding && perFrame < 3 && now > this.skidUntil) {
      this._skid(false);
    }
    this._place(this.pos, 0, 1);

    if (!this.reducedMotion && IDLE.has(this.guide) && now >= this.fidgetAt) {
      if (this.vy === 0) this._hop();
      else this.fidgetAt = now + 1000;
    }
  }

  // Moves the figure's box and the bubble over its head. Writes only what changed.
  // `face` is the margin it faces out of: in the left one it's mirrored, so it
  // looks (and points) right, at the page.
  _place(p, rotate, opacity, face = this.side) {
    this.drawnPos = { x: p.x, y: p.y };
    this.drawnSide = face;
    const px = (v) => `${Math.round(v * 10) / 10}px`;
    const transform = `translate3d(${px(p.x)}, ${px(p.y)}, 0)` +
      (rotate ? ` rotate(${Math.round(rotate * 10) / 10}deg)` : '') + (face === 'left' ? ' scaleX(-1)' : '');
    if (transform !== this.drawn.transform) this.figureEl.style.transform = this.drawn.transform = transform;
    const o = String(Math.round(clamp(opacity, 0, 1) * 100) / 100);
    if (o !== this.drawn.opacity) this.el.style.opacity = this.drawn.opacity = o;

    // Above the head, inside the figure's margin: it never covers the main column.
    const { w, h } = this.bubbleSize;
    const vw = this.vw ?? this._viewport().width;
    const centred = p.x + FIG.headX - w / 2;
    const left = this.side === 'left'
      ? Math.min(Math.max(8, centred), (this.mainLeft ?? vw) - 8 - w)
      : Math.max((this.mainRight ?? 0) + 8, Math.min(centred, vw - w - 8));
    const top = Math.max(8, p.y + FIG.headTop - 12 - h);
    const bubble = `translate3d(${px(left)}, ${px(top)}, 0)`;
    if (bubble !== this.drawn.bubble) this.bubble.style.transform = this.drawn.bubble = bubble;
    const tail = px(clamp(p.x + FIG.headX - left, 14, Math.max(14, w - 14)));
    if (tail !== this.drawn.tail) this.bubble.style.setProperty('--tail', this.drawn.tail = tail);
  }
}
