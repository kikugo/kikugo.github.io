// Pixel portrait. At rest it is the avatar photo, exactly. Every screen pixel of
// the photo is also a particle:
//   - on load they spiral in from all around the hero and form the photo;
//   - near the cursor they lift off as dust, spill past the circle and fly home;
//   - a click or tap blows the photo apart and it re-forms as the next one;
//   - until someone touches it, an invisible finger strokes it now and then
//     (three times at most), to show that it can be touched.
// The <img> stays for anyone who prefers reduced motion or has no JS.
//
// The canvas is three avatars wide so dust can leave the circle. Pixels go
// straight into an ImageData buffer, and only the area that changed is redrawn.
(function () {
  const wrap = document.querySelector('.avatar-wrap');
  const box = document.querySelector('.avatar');
  const img = document.getElementById('avatar');
  if (!wrap || !box || !img) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const PICTURES = 7;
  const STEP = 1000 / 120;  // physics step, the same on 60 Hz and 120 Hz screens
  const FORM_MS = 2300;     // dust to photo, on load
  const REFORM_MS = 1500;   // and after a click
  const BURST_MS = 420;     // photo to dust, after a click
  const HINT_MS = 1300;     // one stroke of the invisible finger
  const HINT_GAPS = [1200, 6000, 9000];

  const canvas = document.createElement('canvas');
  canvas.className = 'avatar-dots';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');

  let W = 0;                // photo side, in device pixels
  let M = 0;                // margin around it
  let S = 0;                // canvas side: W + 2M
  let dpr = 1;
  let out, out32;           // the frame being drawn
  let base32;               // the photo at rest
  let idxOf;                // photo pixel -> particle id, or -1
  let n = 0;
  let home, hx, hy, px, py, vx, vy, mass, active, list;
  let fromR, spin, wait;    // how far out each pixel starts (in its own radii), its turn, its delay
  let count = 0;            // moving particles, in list[0..count)
  let dot = 1;              // size of a pixel in flight
  let dirty = null;         // area drawn last frame
  let phase = 'rest';       // 'form' | 'burst' | 'rest'
  let clock = 0;
  let pointer = null;
  let hint = null;
  let hintsShown = 0;
  let hintTimer = 0;
  let touched = false;
  let running = false;
  let visible = true;
  let last = 0;
  let acc = 0;

  function ease(t) {
    if (t < 0.5) return 4 * t * t * t;
    const u = 2 - 2 * t;
    return 1 - (u * u * u) / 2;
  }

  function load(picture) {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.round(box.clientWidth * dpr);
    M = W;
    S = W + 2 * M;
    if (canvas.width !== S) {
      canvas.width = canvas.height = S;
      canvas.style.width = canvas.style.height = `${S / dpr}px`;
      canvas.style.left = canvas.style.top = `${box.clientLeft - M / dpr}px`;
      out = ctx.createImageData(S, S);
      out32 = new Uint32Array(out.data.buffer);
    }

    const off = document.createElement('canvas');
    off.width = off.height = W;
    const octx = off.getContext('2d', { willReadFrequently: true });
    octx.imageSmoothingQuality = 'high';
    octx.beginPath();
    octx.arc(W / 2, W / 2, W / 2, 0, Math.PI * 2);
    octx.clip();
    octx.drawImage(picture, 0, 0, W, W);
    const d = octx.getImageData(0, 0, W, W).data;
    const photo = new Uint32Array(d.buffer);
    base32 = new Uint32Array(S * S);
    for (let y = 0; y < W; y++) base32.set(photo.subarray(y * W, (y + 1) * W), (y + M) * S + M);

    // Near-black pixels stay put: moving black over black shows nothing.
    const ids = [];
    idxOf = new Int32Array(W * W).fill(-1);
    for (let y = 0; y < W; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        const q = p * 4;
        if (d[q + 3] < 255) continue;
        if (0.2126 * d[q] + 0.7152 * d[q + 1] + 0.0722 * d[q + 2] < 15) continue;
        idxOf[p] = ids.length;
        ids.push((y + M) * S + x + M);
      }
    }
    n = ids.length;
    // Line-art pictures have few pixels, so theirs fly as bigger grains.
    dot = n < 12000 ? 3 : 2;
    home = Int32Array.from(ids);
    hx = new Float32Array(n);
    hy = new Float32Array(n);
    vx = new Float32Array(n);
    vy = new Float32Array(n);
    mass = new Float32Array(n);
    fromR = new Float32Array(n);
    spin = new Float32Array(n);
    wait = new Float32Array(n);
    active = new Uint8Array(n);
    list = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      hx[i] = home[i] % S;
      hy[i] = Math.floor(home[i] / S);
      mass[i] = 0.45 + Math.random() * 1.1;
      const r = Math.hypot(hx[i] - S / 2, hy[i] - S / 2) || 0.001;
      fromR[i] = (W * (0.4 + Math.random() * 0.58)) / r;  // stays inside the canvas
      spin[i] = 0.5 + Math.random() * 1.7;
      wait[i] = Math.random() * 0.4;
    }
    px = hx.slice();
    py = hy.slice();
    count = 0;
    dirty = null;
  }

  function moveAll() {
    for (let i = 0; i < n; i++) { active[i] = 1; list[i] = i; }
    count = n;
  }

  function rest() {
    px.set(hx);
    py.set(hy);
    vx.fill(0);
    vy.fill(0);
    active.fill(0);
    count = 0;
    phase = 'rest';
  }

  // Put every pixel on its spiral: amount(i) is 1 far out and 0 at home.
  function spiral(amount) {
    const c = S / 2;
    for (let i = 0; i < n; i++) {
      const e = amount(i);
      const dx = hx[i] - c;
      const dy = hy[i] - c;
      const grow = 1 + fromR[i] * e;
      const cos = Math.cos(spin[i] * e) * grow;
      const sin = Math.sin(spin[i] * e) * grow;
      px[i] = c + dx * cos - dy * sin;
      py[i] = c + dx * sin + dy * cos;
    }
  }

  function push(at, force) {
    const R = W * 0.25;
    const { x: cx, y: cy } = at;
    // Wake the resting pixels under the cursor.
    const x0 = Math.max(M, Math.floor(cx - R));
    const x1 = Math.min(M + W - 1, Math.ceil(cx + R));
    const y0 = Math.max(M, Math.floor(cy - R));
    const y1 = Math.min(M + W - 1, Math.ceil(cy + R));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = idxOf[(y - M) * W + x - M];
        if (i >= 0 && !active[i] && (x - cx) ** 2 + (y - cy) ** 2 < R * R) {
          active[i] = 1;
          list[count++] = i;
        }
      }
    }
    // Push them away from the cursor and drag them along with its movement.
    for (let j = 0; j < count; j++) {
      const i = list[j];
      const dx = px[i] - cx;
      const dy = py[i] - cy;
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.001;
      if (dist >= R) continue;
      const near = (1 - dist / R) * mass[i];
      vx[i] += near * ((dx / dist) * force * dpr + at.dx * 0.16);
      vy[i] += near * ((dy / dist) * force * dpr + at.dy * 0.16);
    }
    at.dx *= 0.7;
    at.dy *= 0.7;
  }

  function physics() {
    if (hint) {
      hint.t += STEP / HINT_MS;
      if (hint.t >= 1) {
        hint = null;
        queueHint();
      } else {
        const t = ease(hint.t);
        const x = M + W * (-0.1 + 1.2 * t);
        const y = M + W * (0.68 - 0.36 * t + 0.14 * Math.sin(t * Math.PI * 2));
        hint.dx = x - hint.x;
        hint.dy = y - hint.y;
        hint.x = x;
        hint.y = y;
        push(hint, 1.5);
      }
    }
    if (pointer) push(pointer, 1.6);
    let k = 0;
    for (let j = 0; j < count; j++) {
      const i = list[j];
      vx[i] = (vx[i] + (hx[i] - px[i]) * 0.03) * 0.87;
      vy[i] = (vy[i] + (hy[i] - py[i]) * 0.03) * 0.87;
      px[i] += vx[i];
      py[i] += vy[i];
      const home = Math.abs(vx[i]) + Math.abs(vy[i]) < 0.05
        && Math.abs(hx[i] - px[i]) + Math.abs(hy[i] - py[i]) < 0.5;
      if (home) {
        px[i] = hx[i];
        py[i] = hy[i];
        vx[i] = vy[i] = 0;
        active[i] = 0;
      } else {
        list[k++] = i;
      }
    }
    count = k;
  }

  function render() {
    // The area touched this frame, joined with last frame's.
    let x0 = S, y0 = S, x1 = -1, y1 = -1;
    if (phase !== 'rest') {
      x0 = y0 = 0;
      x1 = y1 = S;
    } else {
      for (let j = 0; j < count; j++) {
        const i = list[j];
        x0 = Math.min(x0, px[i], hx[i]);
        x1 = Math.max(x1, px[i], hx[i]);
        y0 = Math.min(y0, py[i], hy[i]);
        y1 = Math.max(y1, py[i], hy[i]);
      }
    }
    // A bright photo has twice the pixels a dust cloud needs: draw every other one.
    const thin = phase !== 'rest' && n > 50000;
    const now = [
      Math.max(0, Math.floor(x0)), Math.max(0, Math.floor(y0)),
      Math.min(S, Math.ceil(x1) + dot + 1), Math.min(S, Math.ceil(y1) + dot + 1),
    ];
    const was = dirty || [0, 0, S, S];
    dirty = now;
    const left = Math.min(now[0], was[0]);
    const top = Math.min(now[1], was[1]);
    const right = Math.max(now[2], was[2]);
    const bottom = Math.max(now[3], was[3]);

    for (let y = top; y < bottom; y++) {
      out32.set(base32.subarray(y * S + left, y * S + right), y * S + left);
    }
    // Holes where moving pixels came from, then the pixels where they are now.
    for (let j = 0; j < count; j++) out32[home[list[j]]] = 0;
    for (let j = 0; j < count; j++) {
      const i = list[j];
      const far = Math.abs(px[i] - hx[i]) + Math.abs(py[i] - hy[i]) > W * 0.06;
      if (far && thin && i % 2) continue;
      const x = Math.round(px[i]);
      const y = Math.round(py[i]);
      const size = far ? dot : 1;
      if (x < 0 || y < 0 || x + size > S || y + size > S) continue;
      const colour = base32[home[i]];
      for (let v = 0; v < size; v++) {
        for (let u = 0; u < size; u++) out32[(y + v) * S + x + u] = colour;
      }
    }
    ctx.putImageData(out, 0, 0, left, top, right - left, bottom - top);
  }

  function frame(now) {
    const dt = Math.min(now - (last || now), 50);
    last = now;
    if (phase === 'form') {
      clock += dt / (touched ? REFORM_MS : FORM_MS);
      if (clock >= 1) {
        rest();
        queueHint();
      } else {
        spiral((i) => 1 - ease(Math.min(1, Math.max(0, (clock - wait[i]) / 0.6))));
      }
    } else if (phase === 'burst') {
      clock += dt / BURST_MS;
      const e = 1 - (1 - Math.min(clock, 1)) ** 3;
      spiral(() => e);
      if (clock >= 1) nextPicture();
    } else {
      acc += dt;
      while (acc >= STEP) { acc -= STEP; physics(); }
    }
    render();
    if ((count > 0 || pointer || hint || phase !== 'rest') && visible) requestAnimationFrame(frame);
    else running = false;
  }

  function kick() {
    if (running || !visible || !n) return;
    running = true;
    last = 0;
    requestAnimationFrame(frame);
  }

  function form() {
    phase = 'form';
    clock = 0;
    moveAll();
    spiral(() => 1);
    kick();
  }

  // The invisible finger, until the visitor tries it themselves.
  function queueHint() {
    clearTimeout(hintTimer);
    if (touched || hintsShown >= HINT_GAPS.length) return;
    hintTimer = setTimeout(() => {
      if (touched || phase !== 'rest') return;
      if (!visible || document.hidden) { queueHint(); return; }
      hintsShown++;
      hint = { t: 0, x: M - W * 0.1, y: M + W * 0.68, dx: 0, dy: 0 };
      kick();
    }, HINT_GAPS[hintsShown]);
  }

  function engage() {
    touched = true;
    hint = null;
    clearTimeout(hintTimer);
  }

  // A click blows the photo apart, and it re-forms as the next picture.
  let upcoming = null;
  function preload() {
    if (upcoming) return;
    const current = Number((img.src.match(/avatar-(\d+)/) || [])[1]) || 1;
    upcoming = new Image();
    upcoming.src = img.src.replace(/avatar-\d+/, `avatar-${(current % PICTURES) + 1}`);
  }

  function nextPicture() {
    if (upcoming && upcoming.complete && upcoming.naturalWidth) {
      img.src = upcoming.src;
      load(upcoming);
      upcoming = null;
    }
    form();
  }

  function burst() {
    if (phase !== 'rest' || !n) return;
    engage();
    preload();
    pointer = null;
    phase = 'burst';
    clock = 0;
    moveAll();
    kick();
  }

  // The cursor counts as soon as it is close, so the rim stirs on approach.
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || !n || phase !== 'rest') return;
    const rect = box.getBoundingClientRect();
    const x = M + (e.clientX - rect.left - box.clientLeft) * dpr;
    const y = M + (e.clientY - rect.top - box.clientTop) * dpr;
    if (Math.hypot(x - S / 2, y - S / 2) > W * 0.75) {
      pointer = null;
      return;
    }
    engage();
    preload();
    pointer = { x, y, dx: pointer ? x - pointer.x : 0, dy: pointer ? y - pointer.y : 0 };
    kick();
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { pointer = null; });

  box.addEventListener('click', burst);
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    burst();
  });

  function name() {
    box.setAttribute('aria-label',
      document.documentElement.lang === 'fr' ? 'Karthik : image suivante' : 'Karthik: next picture');
  }
  new MutationObserver(name).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) kick();
  }).observe(box);

  let lastSize = 0;
  function start() {
    if (!img.naturalWidth || !box.clientWidth || box.clientWidth === lastSize) return;
    const first = !lastSize;
    lastSize = box.clientWidth;
    load(img);
    if (first) {
      wrap.appendChild(canvas);
      box.classList.add('has-dots');
      box.tabIndex = 0;
      box.setAttribute('role', 'button');
      name();
      form();
    } else {
      rest();
      render();
    }
  }
  new ResizeObserver(start).observe(box);
  img.addEventListener('load', start);
  start();
})();
