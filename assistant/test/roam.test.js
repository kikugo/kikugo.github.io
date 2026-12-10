import { test } from 'node:test';
import assert from 'node:assert/strict';
import { standPoint, sideFor, travelPlan, arcAt, bubbleText, FIG } from '../roam.js';

// A 1200px wide window: the 672px main column leaves a 264px margin each side.
const viewport = { width: 1200, height: 800 };
const main = { left: 264, right: 936 };
const rect = (top, height) => ({ top, height, bottom: top + height, left: 600, right: 900, width: 300 });
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

test('stands in the right margin, 24px from the main column', () => {
  const p = standPoint(rect(300, 400), 'project', main, viewport);
  assert.equal(p.x, 960);
  assert.equal(p.side, 'right');
  // The bubble (up to 240px) fits between the column and the window edge.
  assert.ok(viewport.width - (main.right + 8) >= 240 + 8);
});

test('sideFor picks the margin nearest the anchor', () => {
  const card = (left, right) => ({ top: 0, bottom: 100, left, right });
  // The projects grid at 1200px: two columns inside the main column.
  assert.equal(sideFor(card(288, 594), 'project', main), 'left');
  assert.equal(sideFor(card(606, 912), 'project', main), 'right');
  // A full-width card sits on the centre line: the right, as before.
  assert.equal(sideFor(card(288, 912), 'project', main), 'right');
  // Headings are left-aligned; the hero's avatar is on the right.
  assert.equal(sideFor(card(288, 912), 'section', main), 'left');
  assert.equal(sideFor(card(288, 594), 'hero', main), 'right');
});

test('stands in the left margin, 24px from the main column, on screen', () => {
  const r = rect(300, 400);
  const left = standPoint(r, 'project', main, viewport, FIG, 'left');
  const right = standPoint(r, 'project', main, viewport, FIG, 'right');
  assert.deepEqual(left, { x: main.left - 24 - FIG.width, y: right.y, side: 'left' });
  // Its bubble (up to 240px) fits between the window edge and the column.
  assert.ok(main.left - 8 - 8 >= 240);
  // A narrow margin: never off the left edge.
  assert.equal(standPoint(r, 'project', { left: 100, right: 772 }, viewport, FIG, 'left').x, 8);
  // Section headings get the left margin by default.
  assert.equal(standPoint(rect(300, 32), 'section', main, viewport).side, 'left');
  // The same vertical rules on both sides.
  for (const kind of ['project', 'section', 'hero']) {
    for (const top of [-500, 0, 300, 2000]) {
      assert.equal(
        standPoint(rect(top, 200), kind, main, viewport, FIG, 'left').y,
        standPoint(rect(top, 200), kind, main, viewport, FIG, 'right').y,
        `${kind} at ${top}`,
      );
    }
  }
});

test('stays fully on screen when the margin is narrow', () => {
  const p = standPoint(rect(300, 400), 'project', { right: 1000 }, { width: 1080, height: 800 }, FIG, 'right');
  assert.equal(p.x, 1080 - FIG.width);
  assert.equal(standPoint(rect(300, 400), 'hero', { right: 50 }, { width: 100, height: 800 }).x, 0);
});

test('feet land in the upper half of a project card', () => {
  for (const h of [185, 260, 409, 430, 900]) {
    const r = rect(300, h);
    const feet = standPoint(r, 'project', main, viewport).y + FIG.feet;
    assert.ok(feet > r.top && feet <= r.top + h / 2, `card ${h}px tall`);
  }
});

test('feet land just below a section heading', () => {
  const heading = rect(300, 32);
  assert.equal(standPoint(heading, 'section', main, viewport).y + FIG.feet, heading.bottom);
});

test('stands beside the hero', () => {
  const hero = rect(400, 210);
  const p = standPoint(hero, 'hero', main, viewport);
  assert.equal(p.y + FIG.feet, 505);
  assert.ok(p.y < hero.bottom && p.y + FIG.height > hero.top);
});

test('keeps room for the bubble above and the controls below', () => {
  // An anchor near the top: pushed down so the bubble fits.
  assert.equal(standPoint(rect(0, 32), 'section', main, viewport).y, FIG.bubble + 16);
  assert.equal(standPoint(rect(-2000, 400), 'project', main, viewport).y, FIG.bubble + 16);
  // Far below the window: pulled up above the controls.
  const low = standPoint(rect(3000, 400), 'project', main, viewport);
  assert.equal(low.y + FIG.height, viewport.height - 110);
  // A strip kept clear at the top right (the language switch) pushes it further
  // down on that side only.
  assert.equal(standPoint(rect(0, 32), 'project', main, { ...viewport, top: 56 }).y, 56 + FIG.bubble + 16);
  assert.equal(standPoint(rect(0, 32), 'section', main, { ...viewport, top: 56 }).y, FIG.bubble + 16);
  // A very short window: never above the top edge.
  assert.ok(standPoint(rect(300, 400), 'project', main, { width: 1200, height: 200 }).y >= 0);
});

test('travelPlan fades for reduced motion', () => {
  assert.deepEqual(
    travelPlan({ x: 0, y: 0 }, { x: 0, y: 600 }, { reducedMotion: true }),
    { kind: 'fade', duration: 240, height: 0, flip: false },
  );
});

test('travelPlan slides short trips and jumps longer ones', () => {
  const at = (y) => ({ x: 960, y });
  assert.deepEqual(travelPlan(at(300), at(389)), { kind: 'slide', duration: 380, height: 0, flip: false });
  assert.equal(travelPlan(at(300), at(211)).kind, 'slide');
  const j = travelPlan(at(300), at(500));
  assert.deepEqual(j, { kind: 'jump', duration: 650, height: 140, flip: false });
  // Up or down is the same jump.
  assert.deepEqual(travelPlan(at(500), at(300)), j);
  // Just past a slide: the shortest jump, clamped up to 600 ms.
  assert.equal(travelPlan(at(300), at(390)).duration, 600);
  assert.equal(travelPlan(at(0), at(90)).kind, 'jump');
  // Long jumps are higher, slower and flip; the time is capped at 1200 ms.
  assert.deepEqual(travelPlan(at(1400), at(300)), { kind: 'jump', duration: 1100, height: 260, flip: true });
  assert.equal(travelPlan(at(0), at(2000)).duration, 1200);
  assert.equal(travelPlan(at(0), at(320)).flip, false);
  assert.equal(travelPlan(at(0), at(321)).flip, true);
});

test('travelPlan goes by the real distance, not just the height', () => {
  // 100px on the diagonal jumps; 71px slides.
  assert.equal(travelPlan({ x: 960, y: 300 }, { x: 1020, y: 380 }).kind, 'jump');
  assert.equal(travelPlan({ x: 960, y: 300 }, { x: 1010, y: 350 }).kind, 'slide');
  const d = Math.hypot(240, 320);
  const p = travelPlan({ x: 960, y: 400 }, { x: 1200, y: 720 });
  assert.ok(near(p.duration, 550 + d * 0.5) && near(p.height, 80 + d * 0.3));
  assert.equal(p.flip, true); // 400px away
});

test('changing sides is always a jump high enough to clear the column', () => {
  const right = (y) => ({ x: 960, y, side: 'right' });
  const left = (y) => ({ x: 108, y, side: 'left' });
  // Across the column at 1200px: 852px, a high flipping jump.
  const across = travelPlan(right(300), left(300));
  assert.equal(across.kind, 'jump');
  assert.ok(near(across.duration, 550 + 852 * 0.5));
  assert.equal(across.height, 260);
  assert.equal(across.flip, true);
  // Back again is the same jump.
  assert.deepEqual(travelPlan(left(300), right(300)), across);
  // On the diagonal, by the real distance; capped at 1200 ms.
  assert.ok(near(travelPlan(right(100), left(500)).duration, 550 + Math.hypot(852, 400) * 0.5));
  assert.equal(travelPlan(right(0), left(2000)).duration, 1200);
  // Even a short trip across a (very narrow) column jumps, at least 140px high.
  assert.deepEqual(
    travelPlan({ x: 500, y: 300, side: 'right' }, { x: 520, y: 300, side: 'left' }),
    { kind: 'jump', duration: 600, height: 140, flip: false },
  );
  // Reduced motion still fades.
  assert.equal(travelPlan(right(300), left(300), { reducedMotion: true }).kind, 'fade');
});

test('a jump never arcs off the top of the window', () => {
  // From the highest stand point, straight across and up the page.
  const top = FIG.bubble + 16;
  for (const [from, to] of [
    [{ x: 960, y: top, side: 'right' }, { x: 108, y: top, side: 'left' }],
    [{ x: 108, y: 600, side: 'left' }, { x: 960, y: top, side: 'right' }],
    [{ x: 960, y: 600, side: 'right' }, { x: 960, y: top, side: 'right' }],
  ]) {
    const plan = travelPlan(from, to);
    assert.ok(plan.height >= (from.side !== to.side ? 140 : 80));
    for (let t = 0; t <= 1; t += 0.01) assert.ok(arcAt(plan, from, to, t).y >= 8 - 1e-9, `at ${t}`);
  }
});

test('a jump across faces its new side from take-off, and clears the column', () => {
  const from = { x: 960, y: 300, side: 'right' };
  const to = { x: 108, y: 300, side: 'left' };
  const plan = travelPlan(from, to);
  for (const t of [0, 0.2, 0.3]) assert.equal(arcAt(plan, from, to, t).side, 'right', `at ${t}`);
  for (const t of [0.31, 0.55, 0.8, 1]) assert.equal(arcAt(plan, from, to, t).side, 'left', `at ${t}`);
  // Over the middle of the column, high above where it set off.
  const mid = arcAt(plan, from, to, 0.55);
  assert.ok(near(mid.x, (960 + 108) / 2));
  assert.ok(mid.y <= 300 - 140);
  // A fade swaps sides while it can't be seen.
  const fade = travelPlan(from, to, { reducedMotion: true });
  assert.equal(arcAt(fade, from, to, 0.49).side, 'right');
  assert.equal(arcAt(fade, from, to, 0.51).side, 'left');
  assert.equal(arcAt(fade, from, to, 0.5).opacity, 0);
});

test('a jump only moves between take-off (30%) and landing (80%)', () => {
  const from = { x: 960, y: 500, side: 'right' };
  const to = { x: 960, y: 150, side: 'right' };
  const plan = travelPlan(from, to);
  for (const t of [0, 0.1, 0.2, 0.3]) assert.deepEqual(arcAt(plan, from, to, t), { ...from, rotate: 0, opacity: 1 });
  for (const t of [0.8, 0.9, 1]) assert.deepEqual(arcAt(plan, from, to, t), { ...to, rotate: 0, opacity: 1 });
  // Halfway through the air: halfway there, raised by the arc's full height.
  const mid = arcAt(plan, from, to, 0.55);
  assert.ok(near(mid.y, (from.y + to.y) / 2 - plan.height));
  // Smooth through take-off and landing.
  for (const t of [0.3, 0.8]) {
    const a = arcAt(plan, from, to, t - 1e-6);
    const b = arcAt(plan, from, to, t + 1e-6);
    assert.ok(Math.abs(a.y - b.y) < 0.01 && Math.abs(a.x - b.x) < 0.01, `at ${t}`);
  }
  // It rises above both ends on the way.
  assert.ok(Math.min(...[0.4, 0.5, 0.6, 0.7].map((t) => arcAt(plan, from, to, t).y)) < to.y);
});

test('a long jump turns one full front flip in the air', () => {
  const from = { x: 960, y: 600 };
  const to = { x: 960, y: 150 };
  const plan = travelPlan(from, to);
  assert.ok(plan.flip);
  assert.equal(arcAt(plan, from, to, 0.3).rotate, 0);
  assert.ok(near(arcAt(plan, from, to, 0.55).rotate, 180));
  assert.equal(arcAt(plan, from, to, 0.8).rotate, 0);
  let last = 0;
  for (let t = 0.3; t < 0.8; t += 0.01) {
    const r = arcAt(plan, from, to, t).rotate;
    assert.ok(r >= last - 1e-9 && r <= 360, `at ${t}`);
    last = r;
  }
  assert.ok(last > 359);
  // A short jump doesn't flip.
  const small = travelPlan(from, { x: 960, y: 400 });
  assert.equal(arcAt(small, from, { x: 960, y: 400 }, 0.55).rotate, 0);
});

test('a slide eases straight there', () => {
  const from = { x: 960, y: 300, side: 'right' };
  const to = { x: 960, y: 360, side: 'right' };
  const plan = travelPlan(from, to);
  assert.equal(plan.kind, 'slide');
  assert.deepEqual(arcAt(plan, from, to, 0), { ...from, rotate: 0, opacity: 1 });
  assert.deepEqual(arcAt(plan, from, to, 1), { ...to, rotate: 0, opacity: 1 });
  assert.equal(arcAt(plan, from, to, 0.5).y, 330);
  let last = from.y;
  for (let t = 0; t <= 1; t += 0.05) {
    const p = arcAt(plan, from, to, t);
    assert.ok(p.y >= last && p.rotate === 0);
    last = p.y;
  }
});

test('a fade goes out where it was and comes in where it goes', () => {
  const from = { x: 960, y: 300, side: 'right' };
  const to = { x: 960, y: 600, side: 'right' };
  const plan = travelPlan(from, to, { reducedMotion: true });
  assert.deepEqual(arcAt(plan, from, to, 0), { ...from, rotate: 0, opacity: 1 });
  assert.equal(arcAt(plan, from, to, 0.25).y, 300);
  assert.equal(arcAt(plan, from, to, 0.5).opacity, 0);
  assert.equal(arcAt(plan, from, to, 0.75).y, 600);
  assert.deepEqual(arcAt(plan, from, to, 1), { ...to, rotate: 0, opacity: 1 });
});

test('the entrance falls in, speeding up, and lands with the jump', () => {
  const from = { x: 960, y: -180 };
  const to = { x: 960, y: 200 };
  const plan = { kind: 'drop', duration: 1000 };
  assert.equal(arcAt(plan, from, to, 0.2).y, -180);
  assert.equal(arcAt(plan, from, to, 0.8).y, 200);
  const y = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8].map((t) => arcAt(plan, from, to, t).y);
  const steps = y.slice(1).map((v, i) => v - y[i]);
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i] > steps[i - 1]);
});

test('arcAt holds at both ends for out-of-range times', () => {
  const from = { x: 0, y: 0 };
  const to = { x: 0, y: 500 };
  const plan = travelPlan(from, to);
  assert.equal(arcAt(plan, from, to, -1).y, 0);
  assert.equal(arcAt(plan, from, to, 2).y, 500);
  assert.equal(arcAt(plan, from, to, NaN).y, 500);
});

test('bubbleText keeps short text and the latest part of long text', () => {
  assert.equal(bubbleText('  he studied\nat epita. '), 'he studied at epita.');
  assert.equal(bubbleText(''), '');
  assert.equal(bubbleText(null), '');
  const words = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
  const out = bubbleText(words);
  assert.ok(out.startsWith('…'));
  assert.ok(out.length <= 221);
  assert.ok(words.endsWith(out.slice(1)));
  // It starts at a whole word.
  const start = words.length - (out.length - 1);
  assert.equal(words[start - 1], ' ');
  assert.ok(out.length > 200);
});

test('bubbleText keeps a word that starts exactly at the cut', () => {
  const text = `${'x'.repeat(30)} ${'y'.repeat(219)}`;
  assert.equal(bubbleText(text), `…${'y'.repeat(219)}`);
  const exact = `${'a'.repeat(20)} ${'b'.repeat(220)}`;
  assert.equal(bubbleText(exact), `…${'b'.repeat(220)}`);
  // One huge word: just its end.
  assert.equal(bubbleText('z'.repeat(500)), `…${'z'.repeat(220)}`);
});
