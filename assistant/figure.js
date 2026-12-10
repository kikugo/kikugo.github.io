// The guide's stick figure. Its poses live in figure/*.json as StykAnimate
// projects, so they can be reworked in the editor; this file plays them back.
//
// The top half is plain maths (read a project, ease between keys, place the
// limbs) and runs in node for the tests. The bottom half draws it in an SVG.

const TAU = Math.PI * 2;

/** The same angle change taken the short way round, in (-pi, pi]. */
export function shortestArc(d) {
  const r = ((((d + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  return r === -Math.PI ? Math.PI : r;
}

/**
 * Reads a StykAnimate project document into what the player needs.
 * Throws an Error that says what is wrong when the document doesn't fit.
 */
export function parseProject(doc) {
  const fail = (msg) => { throw new Error(`figure: ${msg}`); };
  if (!doc || typeof doc !== 'object') fail('project is not an object');
  const { canvas_width: width, canvas_height: height, fps } = doc;
  if (!(width > 0) || !(height > 0)) fail('project has no canvas size');
  if (!(fps > 0)) fail('project has no fps');

  const raw = doc.figure_types?.[0]?.segments;
  if (!Array.isArray(raw) || !raw.length) fail('project has no segments');
  // parent_id names another segment's segment_id; 0 means the root (the hip).
  const byId = new Map();
  raw.forEach((s, i) => {
    if (!s || typeof s !== 'object') fail(`segment ${i} is not an object`);
    if (byId.has(s.segment_id)) fail(`segment_id ${s.segment_id} is used twice`);
    byId.set(s.segment_id, i);
  });
  const segments = raw.map((s, i) => {
    if (!Number.isFinite(s.length) || s.length < 0) fail(`segment ${i} has no length`);
    const parent = s.parent_id === 0 ? -1 : byId.get(s.parent_id);
    if (parent === undefined || parent === i) fail(`segment ${i} has an unknown parent ${s.parent_id}`);
    return {
      index: i,
      parent,
      length: s.length,
      thickness: s.thickness > 0 ? s.thickness : 1,
      circle: (s.segment_kind ?? s.segment_type) === 'circle',
    };
  });
  // Every chain of parents has to end at the root.
  for (const s of segments) {
    for (let p = s.parent, steps = 0; p !== -1; p = segments[p].parent) {
      if (++steps > segments.length) fail('segments form a loop');
    }
  }

  const frames = doc.keyframes;
  if (!Array.isArray(frames) || !frames.length) fail('project has no keyframes');
  let frame = 0;
  const keys = frames.map((k, i) => {
    const o = k?.objects?.[0];
    if (!o) fail(`keyframe ${i} has no figure`);
    if (!Number.isFinite(o.root_x) || !Number.isFinite(o.root_y)) fail(`keyframe ${i} has no root position`);
    const scale = o.scale ?? 1;
    if (!Number.isFinite(scale)) fail(`keyframe ${i} has a bad scale`);
    const { angles } = o;
    if (!Array.isArray(angles) || angles.length !== segments.length || !angles.every(Number.isFinite)) {
      fail(`keyframe ${i} needs ${segments.length} angles`);
    }
    if (!Number.isFinite(k.duration_raw) || k.duration_raw < 0) fail(`keyframe ${i} has a bad duration_raw`);
    // A key's duration_raw counts the frames until the next key.
    const key = { time: frame / fps, rootX: o.root_x, rootY: o.root_y, scale, angles: angles.slice() };
    frame += k.duration_raw;
    return key;
  });
  // The last key repeats the first, so the loop ends where the last key sits.
  const period = keys[keys.length - 1].time;
  return { width, height, fps, segments, keys, period };
}

const copyPose = (k) => ({ rootX: k.rootX, rootY: k.rootY, scale: k.scale, angles: k.angles.slice() });

// One number per channel: root x, root y, scale, then the segment angles.
const channel = (key, c) => (c === 0 ? key.rootX : c === 1 ? key.rootY : c === 2 ? key.scale : key.angles[c - 3]);

// Slopes at each key for a monotone cubic (Fritsch–Carlson). The keys are a
// loop, so the slope where the last segment ends is the slope at key 0.
function slopes(deltas, spans) {
  const n = deltas.length;
  const sec = deltas.map((d, j) => (spans[j] > 0 ? d / spans[j] : 0));
  // Average of the slopes on either side; flat where the motion turns round.
  const m = sec.map((b, i) => {
    const a = sec[(i + n - 1) % n];
    return a * b > 0 ? (a + b) / 2 : 0;
  });
  // Pull in any slope steep enough to overshoot a key.
  for (let j = 0; j < n; j++) {
    const s = sec[j];
    const next = (j + 1) % n;
    if (s === 0) { m[j] = 0; m[next] = 0; continue; }
    const a = m[j] / s;
    const b = m[next] / s;
    const r = a * a + b * b;
    if (r > 9) {
      const t = 3 / Math.sqrt(r);
      m[j] = t * a * s;
      m[next] = t * b * s;
    }
  }
  return m;
}

// The eased curves depend only on the keys, so work them out once per project.
const curveCache = new WeakMap();
function curvesOf(project) {
  let curves = curveCache.get(project);
  if (curves) return curves;
  const { keys } = project;
  const spans = keys.slice(1).map((k, j) => k.time - keys[j].time);
  const deltas = [];
  const tangents = [];
  for (let c = 0; c < 3 + keys[0].angles.length; c++) {
    // Angles turn the short way round from one key to the next.
    const d = spans.map((_, j) => {
      const step = channel(keys[j + 1], c) - channel(keys[j], c);
      return c >= 3 ? shortestArc(step) : step;
    });
    deltas.push(d);
    tangents.push(slopes(d, spans));
  }
  curves = { spans, deltas, tangents };
  curveCache.set(project, curves);
  return curves;
}

/** The pose `t` seconds into the loop, eased like StykAnimate's 'auto' keys. */
export function poseAt(project, t) {
  const { keys, period } = project;
  if (keys.length < 2 || !(period > 0)) return copyPose(keys[0]);
  let time = Number.isFinite(t) ? t % period : 0;
  if (time < 0) time += period;
  // The segment that holds this time starts at the last key at or before it.
  let j = 0;
  while (j < keys.length - 2 && keys[j + 1].time <= time) j++;
  const { spans, deltas, tangents } = curvesOf(project);
  const h = spans[j];
  const s = h > 0 ? (time - keys[j].time) / h : 0;
  if (s === 0) return copyPose(keys[j]);
  // Cubic Hermite, written as an offset from the segment's first key.
  const s2 = s * s;
  const s3 = s2 * s;
  const h01 = 3 * s2 - 2 * s3;
  const h10 = s3 - 2 * s2 + s;
  const h11 = s3 - s2;
  const n = spans.length;
  const at = (c) =>
    channel(keys[j], c) + h01 * deltas[c][j] + h * (h10 * tangents[c][j] + h11 * tangents[c][(j + 1) % n]);
  return { rootX: at(0), rootY: at(1), scale: at(2), angles: keys[j].angles.map((_, i) => at(3 + i)) };
}

/** Mixes two poses: k = 0 gives a, k = 1 gives b. Angles go the short way round. */
export function blendPose(a, b, k) {
  if (!(k > 0)) return copyPose(a);
  if (k >= 1) return copyPose(b);
  const mix = (x, y) => x + (y - x) * k;
  return {
    rootX: mix(a.rootX, b.rootX),
    rootY: mix(a.rootY, b.rootY),
    scale: mix(a.scale, b.scale),
    angles: a.angles.map((x, i) => x + shortestArc(b.angles[i] - x) * k),
  };
}

/**
 * Seconds into a one-shot (a project played once, like jump.json) when it is
 * stretched to last `durationMs` and `elapsedMs` have passed. Holds at both ends.
 */
export function oneShotTime(project, elapsedMs, durationMs) {
  if (!(durationMs > 0)) return project.period;
  const k = Number.isFinite(elapsedMs) ? Math.min(1, Math.max(0, elapsedMs / durationMs)) : 0;
  return k * project.period;
}

/** The one-shot's pose at that point. It ends on its last key rather than wrapping. */
export function oneShotPose(project, elapsedMs, durationMs) {
  const t = oneShotTime(project, elapsedMs, durationMs);
  const { keys } = project;
  return t >= project.period ? copyPose(keys[keys.length - 1]) : poseAt(project, t);
}

/** Where each segment starts and ends for a pose: [{ x1, y1, x2, y2 }]. */
export function jointsOf(project, pose) {
  const out = new Array(project.segments.length);
  const place = (i) => {
    if (out[i]) return out[i];
    const seg = project.segments[i];
    // A segment starts at the end of its parent, or at the root.
    const x1 = seg.parent < 0 ? pose.rootX : place(seg.parent).x2;
    const y1 = seg.parent < 0 ? pose.rootY : place(seg.parent).y2;
    const len = seg.length * pose.scale;
    const a = pose.angles[i];
    out[i] = { x1, y1, x2: x1 + len * Math.cos(a), y2: y1 + len * Math.sin(a) };
    return out[i];
  };
  project.segments.forEach((_, i) => place(i));
  return out;
}

// ---- Drawing ----

const SVG_NS = 'http://www.w3.org/2000/svg';
export const LOOPS = ['idle', 'listening', 'thinking', 'talking', 'pointing', 'skid'];
// Played once and then back to the loop, instead of repeating.
export const ONE_SHOTS = ['jump'];
export const FIGURES = [...LOOPS, ...ONE_SHOTS];
const STATES = new Set(['idle', 'listening', 'thinking', 'talking', 'skid']);
const BLEND_MS = 250; // switching loops eases over this long instead of snapping
const ATTACK = 0.03; // seconds for the mouth to open with the voice
const RELEASE = 0.12; // and to close again

const round = (v) => Math.round(v * 100) / 100;
const setAttrs = (el, attrs) => {
  for (const k in attrs) el.setAttribute(k, typeof attrs[k] === 'number' ? round(attrs[k]) : attrs[k]);
};

/** Draws the figure into `container` and moves it to match the guide. */
export class FigureView {
  constructor(container, { reducedMotion = false } = {}) {
    this.container = container;
    this.reducedMotion = reducedMotion;
    this.loops = null; // name -> parsed project, once loaded
    this.state = 'idle';
    this.pointing = false;
    this.pointTimer = 0;
    this.pendingPoint = 0; // a point asked for during a one-shot, played after it
    this.once = null; // the one-shot playing: { name, start, duration, timer, resolve }
    this.playing = null; // what is on screen: a loop's name, or the one-shot
    this.loopStart = 0;
    this.from = null; // pose being eased away from after a loop change
    this.blendStart = 0;
    this.blendMs = BLEND_MS;
    this.drawn = null; // last pose drawn
    this.target = 0; // loudness from setLevel
    this.level = 0; // smoothed loudness the mouth follows
    this.last = 0;
    this.raf = 0;
    this.visible = true;
    this.destroyed = false;
    this.svg = null;
    this._tick = this._tick.bind(this);
    this._onVisibility = () => this._run();
  }

  /** Fetches and reads the loops and one-shots from `${baseUrl}{name}.json`, then starts drawing. */
  async load(baseUrl) {
    const projects = await Promise.all(FIGURES.map(async (name) => {
      const res = await fetch(`${baseUrl}${name}.json`);
      if (!res.ok) throw new Error(`figure: ${name}.json failed to load (${res.status})`);
      return parseProject(await res.json());
    }));
    // Loops blend into each other, so they must share one skeleton.
    const [first] = projects;
    for (const p of projects) {
      const same = p.segments.length === first.segments.length &&
        p.segments.every((s, i) => s.parent === first.segments[i].parent && s.circle === first.segments[i].circle);
      if (!same) throw new Error('figure: the loops do not share one skeleton');
    }
    if (this.destroyed || this.loops) return;
    this.loops = Object.fromEntries(FIGURES.map((name, i) => [name, projects[i]]));
    this._build(this.loops.idle);

    if (this.reducedMotion) {
      // One still pose, mouth closed.
      this._draw(this.loops.idle, copyPose(this.loops.idle.keys[0]), 0);
      return;
    }
    document.addEventListener('visibilitychange', this._onVisibility);
    // Rest while the panel is closed or scrolled out of view.
    if (typeof IntersectionObserver !== 'undefined') {
      this.io = new IntersectionObserver((entries) => {
        this.visible = entries[entries.length - 1].isIntersecting;
        this._run();
      });
      this.io.observe(this.svg);
    }
    this._run();
  }

  /** 'idle' | 'listening' | 'thinking' | 'talking' | 'skid'. During a one-shot it is kept for after. */
  setState(name) {
    if (STATES.has(name)) this.state = name;
  }

  /**
   * Plays a one-shot such as 'jump' once, stretched to `durationMs`, easing in
   * from the pose on screen and back out to the current state's loop. Resolves
   * when it ends. A newer one-shot cuts off one still playing.
   */
  playOnce(name, durationMs) {
    if (this.reducedMotion || this.destroyed || !FIGURES.includes(name) || !(durationMs > 0)) {
      return Promise.resolve();
    }
    this._endOnce();
    return new Promise((resolve) => {
      const once = { name, start: performance.now(), duration: durationMs, resolve };
      // A timer ends it, so it also ends while drawing is paused.
      once.timer = setTimeout(() => this._endOnce(once), durationMs);
      this.once = once;
    });
  }

  /** Points for `ms`, then goes back to the current state. Waits for a one-shot to end. */
  point(ms = 1600) {
    if (this.reducedMotion) return;
    if (this.once) {
      this.pendingPoint = ms;
      return;
    }
    this.pointing = true;
    clearTimeout(this.pointTimer);
    this.pointTimer = setTimeout(() => { this.pointing = false; }, ms);
  }

  /** How loud the guide's voice is right now, 0..1. Opens the mouth while talking. */
  setLevel(x) {
    this.target = Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
  }

  destroy() {
    this.destroyed = true;
    this.pendingPoint = 0;
    this._endOnce(); // nobody is left waiting on it
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    clearTimeout(this.pointTimer);
    document.removeEventListener('visibilitychange', this._onVisibility);
    this.io?.disconnect();
    this.svg?.remove();
    this.svg = null;
  }

  _build(project) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    setAttrs(svg, { viewBox: `0 0 ${project.width} ${project.height}`, 'aria-hidden': 'true', focusable: 'false' });
    const add = (tag, attrs) => {
      const el = document.createElementNS(SVG_NS, tag);
      setAttrs(el, attrs);
      return svg.appendChild(el);
    };
    const stroke = { stroke: 'currentColor', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
    this.parts = project.segments.map((s) =>
      add(s.circle ? 'circle' : 'line', { ...stroke, fill: 'none', 'stroke-width': s.thickness * 0.9 }));
    // The face goes on the first circle: the head.
    this.head = project.segments.findIndex((s) => s.circle);
    if (this.head >= 0) {
      const t = project.segments[this.head].thickness;
      this.eyes = [0, 1].map(() => add('circle', { fill: 'currentColor', r: t * 0.5 }));
      this.mouth = add('path', { ...stroke, fill: 'currentColor', 'stroke-width': t * 0.5 });
    }
    this.svg = svg;
    this.container.appendChild(svg);
  }

  _endOnce(once = this.once) {
    if (!once || once !== this.once) return;
    clearTimeout(once.timer);
    this.once = null;
    once.resolve();
    if (this.pendingPoint) {
      const ms = this.pendingPoint;
      this.pendingPoint = 0;
      this.point(ms);
    }
  }

  _run() {
    const go = this.loops && !this.reducedMotion && !this.destroyed && this.visible && !document.hidden;
    if (go && !this.raf) {
      this.last = 0;
      this.raf = requestAnimationFrame(this._tick);
    } else if (!go && this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  _tick(now) {
    const dt = this.last ? Math.min(0.1, Math.max(0, (now - this.last) / 1000)) : 0;
    this.last = now;
    // The mouth snaps open with the voice and eases shut; closed unless talking.
    const target = this.state === 'talking' ? this.target : 0;
    this.level += (target - this.level) * (1 - Math.exp(-dt / (target > this.level ? ATTACK : RELEASE)));

    const { once } = this;
    const playing = once ?? (this.pointing ? 'pointing' : this.state);
    if (playing !== this.playing) {
      // Ease from whatever is on screen into the new loop's first frames. A
      // one-shot eases in faster, so its first move still lands on time.
      this.from = this.drawn;
      this.blendStart = now;
      this.blendMs = once ? Math.min(BLEND_MS, once.duration * 0.2) : BLEND_MS;
      this.playing = playing;
      this.loopStart = now;
    }
    const project = this.loops[once ? once.name : playing];
    // A one-shot keeps its own clock, so whoever started it can move in step.
    let pose = once
      ? oneShotPose(project, now - once.start, once.duration)
      : poseAt(project, (now - this.loopStart) / 1000);
    if (this.from) {
      const k = (now - this.blendStart) / this.blendMs;
      if (k >= 1) this.from = null;
      else pose = blendPose(this.from, pose, k * k * (3 - 2 * k));
    }
    this.drawn = pose;
    this._draw(project, pose, this.level);
    this.raf = requestAnimationFrame(this._tick);
  }

  _draw(project, pose, level) {
    const joints = jointsOf(project, pose);
    project.segments.forEach((seg, i) => {
      const j = joints[i];
      // A circle segment is a ring as wide as the segment is long, centred on it.
      if (seg.circle) setAttrs(this.parts[i], { cx: (j.x1 + j.x2) / 2, cy: (j.y1 + j.y2) / 2, r: (seg.length * pose.scale) / 2 });
      else setAttrs(this.parts[i], j);
    });
    if (this.head < 0) return;

    // The face looks straight out: u runs up the head (neck to crown), v across it.
    const h = joints[this.head];
    const r = (project.segments[this.head].length * pose.scale) / 2;
    const a = pose.angles[this.head];
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const cx = (h.x1 + h.x2) / 2;
    const cy = (h.y1 + h.y2) / 2;
    const at = (up, across) => [cx + (ux * up - uy * across) * r, cy + (uy * up + ux * across) * r];
    const pt = (up, across) => at(up, across).map(round).join(' ');
    const [lx, ly] = at(0.2, -0.36);
    const [rx, ry] = at(0.2, 0.36);
    setAttrs(this.eyes[0], { cx: lx, cy: ly });
    setAttrs(this.eyes[1], { cx: rx, cy: ry });
    // Mouth: a short line below centre. Opening it bows the lower lip down a
    // lot and the upper lip up a little (a curve bows half as far as its control).
    const m = -0.42;
    const open = level * 0.32;
    this.mouth.setAttribute('d',
      `M${pt(m, -0.3)}Q${pt(m + open * 0.6, 0)} ${pt(m, 0.3)}Q${pt(m - open * 2, 0)} ${pt(m, -0.3)}Z`);
  }
}
