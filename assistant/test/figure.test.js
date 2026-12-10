import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseProject, poseAt, blendPose, jointsOf, shortestArc, oneShotTime, oneShotPose, LOOPS, ONE_SHOTS, FIGURES,
} from '../figure.js';

const docOf = (name) => JSON.parse(readFileSync(new URL(`../figure/${name}.json`, import.meta.url), 'utf8'));
const projects = Object.fromEntries(FIGURES.map((name) => [name, parseProject(docOf(name))]));

const poseOf = (k) => ({ rootX: k.rootX, rootY: k.rootY, scale: k.scale, angles: k.angles });
// How far apart two poses are, with angles compared the short way round.
const gap = (a, b) => Math.max(
  Math.abs(a.rootX - b.rootX), Math.abs(a.rootY - b.rootY), Math.abs(a.scale - b.scale),
  ...a.angles.map((x, i) => Math.abs(shortestArc(x - b.angles[i]))),
);

// A one-segment project with fps 1, so each duration is in seconds.
function mini({ rootX, angle = rootX.map(() => 0), durations }) {
  return parseProject({
    canvas_width: 100, canvas_height: 100, fps: 1,
    figure_types: [{ segments: [{ segment_id: 1, parent_id: 0, length: 10, thickness: 2, segment_kind: 'line' }] }],
    keyframes: rootX.map((x, i) => ({
      duration_raw: durations[i] ?? 1,
      objects: [{ root_x: x, root_y: 0, scale: 1, angles: [angle[i]] }],
    })),
  });
}

test('all seven files parse into one shared skeleton', () => {
  assert.equal(FIGURES.length, 7);
  assert.deepEqual(new Set(FIGURES), new Set(['idle', 'listening', 'thinking', 'talking', 'pointing', 'skid', 'jump']));
  for (const name of FIGURES) {
    const p = projects[name];
    const doc = docOf(name);
    assert.ok(p.width > 0 && p.height > 0 && p.fps > 0, name);
    assert.equal(p.segments.length, 10, name);
    assert.ok(p.keys.length >= 2, name);
    // Torso and legs hang from the root, the head and arms from the torso's end.
    assert.deepEqual(p.segments.map((s) => s.parent), [-1, 0, 0, 2, 0, 4, -1, 6, -1, 8], name);
    assert.deepEqual(p.segments.map((s) => s.circle), [false, true, false, false, false, false, false, false, false, false], name);
    // The loop runs for every key's frames except the last key's.
    const frames = doc.keyframes.slice(0, -1).reduce((n, k) => n + k.duration_raw, 0);
    assert.ok(Math.abs(p.period - frames / doc.fps) < 1e-12, name);
    assert.ok(p.period > 0, name);
  }
});

test('every loop ends on its first key, so it repeats seamlessly', () => {
  for (const name of FIGURES) {
    const { keys } = projects[name];
    assert.deepEqual(poseOf(keys[keys.length - 1]), poseOf(keys[0]), name);
  }
});

test('poseAt returns each key exactly at its time', () => {
  for (const name of FIGURES) {
    for (const k of projects[name].keys) assert.deepEqual(poseAt(projects[name], k.time), poseOf(k), name);
  }
});

test('poseAt has no jumps, including where the loop wraps', () => {
  for (const name of LOOPS) {
    const p = projects[name];
    assert.ok(gap(poseAt(p, p.period - 1e-6), poseAt(p, 0)) < 1e-4, name);
    assert.ok(gap(poseAt(p, -1e-6), poseAt(p, 1e-6)) < 1e-4, name);
    assert.ok(gap(poseAt(p, p.period * 3 + 0.1), poseAt(p, 0.1)) < 1e-9, name);
    const step = 1 / 1000;
    for (let t = 0; t < p.period * 2; t += step) {
      assert.ok(gap(poseAt(p, t), poseAt(p, t + step)) < 0.01, `${name} at ${t}`);
    }
  }
});

test('easing never overshoots the keys on either side', () => {
  const check = (p) => {
    const { keys } = p;
    for (let j = 0; j < keys.length - 1; j++) {
      const a = keys[j];
      const b = keys[j + 1];
      for (let i = 1; i < 50; i++) {
        const pose = poseAt(p, a.time + ((b.time - a.time) * i) / 50);
        assert.ok(pose.rootX >= Math.min(a.rootX, b.rootX) - 1e-9 && pose.rootX <= Math.max(a.rootX, b.rootX) + 1e-9);
        pose.angles.forEach((x, n) => {
          const toB = shortestArc(b.angles[n] - a.angles[n]);
          const done = shortestArc(x - a.angles[n]);
          assert.ok(done * Math.sign(toB) >= -1e-9 && Math.abs(done) <= Math.abs(toB) + 1e-9);
        });
      }
    }
  };
  // Rising data with uneven gaps and a flat stretch, then the wrap back down.
  check(mini({ rootX: [0, 1, 1.1, 1.1, 8, 9, 0], angle: [0, 0.1, 0.5, 0.5, 2, 2.1, 0], durations: [1, 0.2, 3, 1, 0.5, 2] }));
  for (const name of FIGURES) check(projects[name]);
});

test('angles turn the short way, through pi, not back through 0', () => {
  const p = mini({ rootX: [0, 0, 0], angle: [3.1, -3.1, 3.1], durations: [1, 1] });
  for (let t = 0; t <= 2; t += 0.05) assert.ok(Math.cos(poseAt(p, t).angles[0]) < -0.99, `at ${t}`);
  assert.ok(Math.abs(shortestArc(poseAt(p, 0.5).angles[0] - Math.PI)) < 0.01);
  assert.ok(Math.abs(shortestArc(-6.2) - (2 * Math.PI - 6.2)) < 1e-12);
});

test('jointsOf chains each segment from the end of its parent', () => {
  const p = projects.idle;
  const pose = { ...poseOf(p.keys[0]), scale: 2 };
  const j = jointsOf(p, pose);
  const torso = p.segments[0].length * 2;
  const ax = pose.rootX + torso * Math.cos(pose.angles[0]);
  const ay = pose.rootY + torso * Math.sin(pose.angles[0]);
  assert.deepEqual([j[0].x1, j[0].y1], [pose.rootX, pose.rootY]);
  assert.ok(Math.abs(j[0].x2 - ax) < 1e-9 && Math.abs(j[0].y2 - ay) < 1e-9);
  for (const i of [1, 2, 4]) assert.deepEqual([j[i].x1, j[i].y1], [j[0].x2, j[0].y2]); // head and arms
  for (const i of [6, 8]) assert.deepEqual([j[i].x1, j[i].y1], [pose.rootX, pose.rootY]); // legs
  assert.deepEqual([j[3].x1, j[3].y1], [j[2].x2, j[2].y2]); // forearm on upper arm
  const fore = p.segments[3].length * 2;
  assert.ok(Math.abs(j[3].x2 - (j[3].x1 + fore * Math.cos(pose.angles[3]))) < 1e-9);
});

test('blendPose gives a at 0, b at 1, and mixes the short way between', () => {
  const a = { rootX: 0, rootY: 10, scale: 1, angles: [3.1, 0] };
  const b = { rootX: 10, rootY: 20, scale: 2, angles: [-3.1, 1] };
  assert.deepEqual(blendPose(a, b, 0), a);
  assert.deepEqual(blendPose(a, b, 1), b);
  const mid = blendPose(a, b, 0.5);
  assert.deepEqual([mid.rootX, mid.rootY, mid.scale], [5, 15, 1.5]);
  assert.ok(Math.abs(shortestArc(mid.angles[0] - Math.PI)) < 1e-9);
  assert.ok(Math.abs(mid.angles[1] - 0.5) < 1e-12);
});

test('parseProject rejects documents it cannot play', () => {
  const doc = docOf('idle');
  assert.throws(() => parseProject({ ...doc, figure_types: [] }), /no segments/);
  assert.throws(() => parseProject({ ...doc, figure_types: [{ segments: [] }] }), /no segments/);
  assert.throws(() => parseProject(null), /not an object/);
  assert.throws(() => parseProject({ ...doc, keyframes: [] }), /no keyframes/);
  const short = structuredClone(doc);
  short.keyframes[1].objects[0].angles.pop();
  assert.throws(() => parseProject(short), /needs 10 angles/);
  const orphan = structuredClone(doc);
  orphan.figure_types[0].segments[3].parent_id = 99;
  assert.throws(() => parseProject(orphan), /unknown parent/);
});

// The standing pose every loop starts from.
const standing = poseOf(projects.idle.keys[0]);
// How low the figure's lowest point (its feet) is in a pose.
const lowest = (p, pose) => Math.max(...jointsOf(p, pose).flatMap((j) => [j.y1, j.y2]));

test('jump is a one-shot that starts and ends on the standing pose', () => {
  assert.deepEqual(ONE_SHOTS, ['jump']);
  assert.ok(!LOOPS.includes('jump'));
  const { keys } = projects.jump;
  assert.ok(gap(poseOf(keys[0]), standing) < 1e-9);
  assert.ok(gap(poseOf(keys[keys.length - 1]), standing) < 1e-9);
  assert.ok(gap(oneShotPose(projects.jump, 0, 900), standing) < 1e-9);
  assert.ok(gap(oneShotPose(projects.jump, 900, 900), standing) < 1e-9);
});

test('jump crouches at 20%, takes off at 30% and lands at 80%', () => {
  const p = projects.jump;
  const at = (k) => p.keys.find((key) => Math.abs(key.time / p.period - k) < 1e-9);
  const crouch = at(0.2);
  const takeOff = at(0.3);
  const landing = at(0.8);
  assert.ok(crouch && takeOff && landing);
  // The hips drop in both crouches while the feet stay on the ground.
  const ground = lowest(p, standing);
  for (const key of [crouch, landing]) {
    assert.ok(key.rootY > standing.rootY + 10);
    assert.ok(Math.abs(lowest(p, poseOf(key)) - ground) < 2);
  }
  // In between, the figure is off the ground.
  assert.ok(lowest(p, poseAt(p, p.period * 0.5)) < ground - 20);
});

test('jump moves fast but never skips', () => {
  const p = projects.jump;
  const step = 1 / 1000;
  for (let t = 0; t < p.period; t += step) {
    const a = poseAt(p, t);
    const b = poseAt(p, t + step);
    // Under a pixel and 0.05 rad per millisecond.
    assert.ok(Math.abs(a.rootX - b.rootX) < 1 && Math.abs(a.rootY - b.rootY) < 1, `root at ${t}`);
    assert.ok(a.angles.every((x, i) => Math.abs(shortestArc(x - b.angles[i])) < 0.05), `angles at ${t}`);
  }
});

test('oneShotTime stretches a one-shot over the duration and holds at both ends', () => {
  const p = projects.jump;
  assert.equal(oneShotTime(p, 0, 1000), 0);
  assert.equal(oneShotTime(p, -50, 1000), 0);
  assert.equal(oneShotTime(p, 500, 1000), p.period / 2);
  assert.equal(oneShotTime(p, 1000, 1000), p.period);
  assert.equal(oneShotTime(p, 5000, 1000), p.period);
  assert.equal(oneShotTime(p, NaN, 1000), 0);
  assert.equal(oneShotTime(p, 10, 0), p.period); // nothing to play: already over
  // Stretched to 900 ms, the take-off and landing come 30% and 80% of the way in.
  assert.ok(Math.abs(oneShotTime(p, 270, 900) - p.keys[2].time) < 1e-9);
  assert.ok(Math.abs(oneShotTime(p, 720, 900) - p.keys[4].time) < 1e-9);
  // The same moment of the jump at any duration.
  assert.ok(Math.abs(oneShotTime(p, 350, 700) - oneShotTime(p, 650, 1300)) < 1e-12);
});

test('oneShotPose ends on the last key instead of wrapping to the first', () => {
  const p = mini({ rootX: [0, 5, 10], durations: [1, 1] });
  assert.equal(oneShotPose(p, 1000, 1000).rootX, 10);
  assert.equal(oneShotPose(p, 3000, 1000).rootX, 10);
  assert.equal(oneShotPose(p, 0, 1000).rootX, 0);
  assert.ok(Math.abs(oneShotPose(p, 500, 1000).rootX - 5) < 1e-9);
});

test('skid is a loop the figure can switch to like any state', () => {
  assert.ok(LOOPS.includes('skid'));
  const p = projects.skid;
  assert.ok(p.period > 0);
  // Feet stay on the ground while it glides.
  const ground = lowest(projects.idle, standing);
  for (const k of p.keys) assert.ok(Math.abs(lowest(p, poseOf(k)) - ground) < 10);
});
