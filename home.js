// Home page extras: the dot portrait, the GitHub contribution calendar and the
// compose-style contact box. Plain script, loaded with defer.
(function () {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lang = () => (document.documentElement.lang === 'fr' ? 'fr' : 'en');

  // Re-run a render function whenever the EN/FR switch changes <html lang>.
  function onLangChange(fn) {
    new MutationObserver(fn).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  }

  // ---------------------------------------------------------------------------
  // Pixel portrait. At rest the canvas shows the avatar exactly as the photo.
  // Every screen pixel of it is also a particle: near the cursor (or a tap) the
  // pixels lift off as dots and scatter, then fly home and the photo is whole
  // again. On load they fly in from a cloud. The <img> stays in the page for
  // its alt text, and for anyone who prefers reduced motion.
  //
  // Pixels are written straight into an ImageData buffer, which keeps tens of
  // thousands of particles at full frame rate. Only moving pixels are touched.
  // ---------------------------------------------------------------------------
  (function portrait() {
    const box = document.querySelector('.avatar');
    const img = document.getElementById('avatar');
    if (!box || !img || reduceMotion) return;

    const canvas = document.createElement('canvas');
    canvas.className = 'avatar-dots';
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d');

    let W = 0;            // canvas side in device pixels
    let dpr = 1;
    let src = null;       // the photo, as pixels
    let out = null;       // the frame being drawn
    let idxOf = null;     // device pixel -> particle id, or -1
    let home, px, py, vx, vy, active, list;
    let count = 0;        // particles in motion, listed in list[0..count)
    let pointer = null;
    let running = false;
    let visible = true;
    let built = false;

    function activate(i) {
      if (active[i]) return;
      active[i] = 1;
      list[count++] = i;
    }

    function build() {
      const size = box.clientWidth;
      if (!size || !img.naturalWidth) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.round(size * dpr);
      canvas.width = canvas.height = W;

      const off = document.createElement('canvas');
      off.width = off.height = W;
      const octx = off.getContext('2d', { willReadFrequently: true });
      octx.imageSmoothingQuality = 'high';
      octx.drawImage(img, 0, 0, W, W);
      src = octx.getImageData(0, 0, W, W);
      out = ctx.createImageData(W, W);

      // Near-black pixels stay put: moving black over black shows nothing.
      const d = src.data;
      const r = W / 2;
      const ids = [];
      idxOf = new Int32Array(W * W).fill(-1);
      for (let y = 0; y < W; y++) {
        for (let x = 0; x < W; x++) {
          if ((x + 0.5 - r) ** 2 + (y + 0.5 - r) ** 2 > r * r) continue;
          const p = y * W + x;
          const lum = (0.2126 * d[p * 4] + 0.7152 * d[p * 4 + 1] + 0.0722 * d[p * 4 + 2]) / 255;
          if (lum < 0.06) continue;
          idxOf[p] = ids.length;
          ids.push(p);
        }
      }
      const n = ids.length;
      home = Int32Array.from(ids);
      px = new Float32Array(n);
      py = new Float32Array(n);
      vx = new Float32Array(n);
      vy = new Float32Array(n);
      active = new Uint8Array(n);
      list = new Int32Array(n);
      count = 0;
      for (let i = 0; i < n; i++) {
        px[i] = home[i] % W;
        py[i] = (home[i] / W) | 0;
      }

      // First build only: every pixel starts somewhere in a loose cloud.
      if (!built) {
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2;
          const spread = W * (0.3 + Math.random() * 0.45);
          px[i] += Math.cos(a) * spread;
          py[i] += Math.sin(a) * spread;
          activate(i);
        }
      }
      built = true;
      if (!canvas.isConnected) {
        box.appendChild(canvas);
        box.classList.add('has-dots');
      }
      render();
      kick();
    }

    function push() {
      const R = W * 0.22;
      const { x: cx, y: cy, force } = pointer;
      // Wake every resting pixel whose home is under the cursor.
      const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(W - 1, Math.ceil(cx + R));
      const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(W - 1, Math.ceil(cy + R));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = idxOf[y * W + x];
          if (i >= 0 && !active[i] && (x - cx) ** 2 + (y - cy) ** 2 < R * R) activate(i);
        }
      }
      // Push every moving pixel by where it is now.
      for (let j = 0; j < count; j++) {
        const i = list[j];
        const dx = px[i] - cx;
        const dy = py[i] - cy;
        const dist = Math.hypot(dx, dy) || 0.001;
        if (dist < R) {
          const f = (1 - dist / R) * force * dpr;
          vx[i] += (dx / dist) * f;
          vy[i] += (dy / dist) * f;
        }
      }
    }

    function step() {
      let k = 0;
      for (let j = 0; j < count; j++) {
        const i = list[j];
        const hx = home[i] % W;
        const hy = (home[i] / W) | 0;
        vx[i] = (vx[i] + (hx - px[i]) * 0.05) * 0.84;
        vy[i] = (vy[i] + (hy - py[i]) * 0.05) * 0.84;
        px[i] += vx[i];
        py[i] += vy[i];
        if (Math.abs(vx[i]) + Math.abs(vy[i]) < 0.05 && Math.abs(hx - px[i]) + Math.abs(hy - py[i]) < 0.5) {
          px[i] = hx; py[i] = hy; vx[i] = 0; vy[i] = 0; active[i] = 0;  // home: back in the photo
        } else {
          list[k++] = i;
        }
      }
      count = k;
    }

    function render() {
      const o = out.data;
      const s = src.data;
      o.set(s);
      // Holes where moving pixels came from, then the pixels where they are now.
      for (let j = 0; j < count; j++) o[home[list[j]] * 4 + 3] = 0;
      for (let j = 0; j < count; j++) {
        const i = list[j];
        const x = Math.round(px[i]);
        const y = Math.round(py[i]);
        if (x < 0 || y < 0 || x >= W || y >= W) continue;
        const q = (y * W + x) * 4;
        const h = home[i] * 4;
        o[q] = s[h]; o[q + 1] = s[h + 1]; o[q + 2] = s[h + 2]; o[q + 3] = 255;
      }
      ctx.putImageData(out, 0, 0);
    }

    function frame() {
      if (pointer) push();
      step();
      render();
      // A tap is a single push, so it ends after one frame.
      if (pointer && pointer.once) pointer = null;
      if ((count > 0 || pointer) && visible) requestAnimationFrame(frame);
      else running = false;
    }

    function kick() {
      if (running || !visible || !src) return;
      running = true;
      requestAnimationFrame(frame);
    }

    function at(e) {
      const rect = canvas.getBoundingClientRect();
      const k = W / rect.width;
      return { x: (e.clientX - rect.left) * k, y: (e.clientY - rect.top) * k };
    }

    box.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      pointer = { ...at(e), force: 1.6 };
      kick();
    });
    box.addEventListener('pointerleave', () => { pointer = null; kick(); });
    box.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      pointer = { ...at(e), force: 14, once: true };
      kick();
    });

    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) kick();
    }).observe(box);

    let lastSize = 0;
    new ResizeObserver(() => {
      if (box.clientWidth !== lastSize && img.naturalWidth) {
        lastSize = box.clientWidth;
        build();
      }
    }).observe(box);

    if (img.complete && img.naturalWidth) build();
    else img.addEventListener('load', build, { once: true });
  })();

  // ---------------------------------------------------------------------------
  // Contribution calendar, drawn from data/contributions.json (refreshed nightly
  // by .github/workflows/contributions.yml). Phones get the last 26 weeks.
  // ---------------------------------------------------------------------------
  (function calendar() {
    const host = document.getElementById('gh-calendar');
    const caption = document.getElementById('gh-total');
    if (!host) return;
    const narrow = window.matchMedia('(max-width: 640px)');
    let data = null;

    const CELL = 10;
    const GAP = 3;
    const TOP = 15;
    const SVG = 'http://www.w3.org/2000/svg';

    function el(name, attrs) {
      const node = document.createElementNS(SVG, name);
      for (const k in attrs) node.setAttribute(k, attrs[k]);
      return node;
    }

    function render() {
      if (!data) return;
      const l = lang();
      const locale = l === 'fr' ? 'fr-FR' : 'en-GB';
      const monthFmt = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
      const dayFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
      const start = Date.parse(data.from + 'T00:00:00Z');
      const DAY = 86400000;

      const totalWeeks = Math.ceil(data.counts.length / 7);
      const weeks = narrow.matches ? Math.min(26, totalWeeks) : totalWeeks;
      const firstWeek = totalWeeks - weeks;

      const width = weeks * (CELL + GAP) - GAP;
      const height = TOP + 7 * (CELL + GAP) - GAP;
      // The caption under the grid names the link, so the grid itself is decorative.
      const svg = el('svg', { viewBox: `0 0 ${width} ${height}`, width: '100%', 'aria-hidden': 'true' });

      let lastMonth = -1;
      for (let w = 0; w < weeks; w++) {
        const week = firstWeek + w;
        const weekStart = new Date(start + week * 7 * DAY);
        const month = weekStart.getUTCMonth();
        // Label a month at its first full week, and skip a label squeezed in at the far left.
        if (month !== lastMonth && weekStart.getUTCDate() <= 7 && !(w === 0 && weekStart.getUTCDate() > 1)) {
          const label = el('text', { x: w * (CELL + GAP), y: 9, class: 'gh-month' });
          label.textContent = monthFmt.format(weekStart).replace('.', '');
          svg.appendChild(label);
        }
        lastMonth = month;
        for (let d = 0; d < 7; d++) {
          const i = week * 7 + d;
          if (i >= data.counts.length) break;
          const rect = el('rect', {
            x: w * (CELL + GAP),
            y: TOP + d * (CELL + GAP),
            width: CELL, height: CELL, rx: 2,
            class: 'gh-l' + data.levels[i],
          });
          const count = data.counts[i];
          const date = dayFmt.format(new Date(start + i * DAY));
          const title = el('title', {});
          title.textContent = l === 'fr'
            ? `${count} contribution${count > 1 ? 's' : ''} le ${date}`
            : `${count} contribution${count === 1 ? '' : 's'} on ${date}`;
          rect.appendChild(title);
          svg.appendChild(rect);
        }
      }
      host.replaceChildren(svg);
      if (caption) {
        caption.textContent = l === 'fr'
          ? `${data.total.toLocaleString('fr-FR')} contributions sur les 12 derniers mois`
          : `${data.total.toLocaleString('en-US')} contributions in the last year`;
      }
    }

    fetch('data/contributions.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      // The section starts hidden, so it never shows empty without JS or data.
      .then((json) => { data = json; render(); host.closest('section')?.removeAttribute('hidden'); })
      .catch(() => {});

    narrow.addEventListener('change', render);
    onLangChange(render);
  })();

  // ---------------------------------------------------------------------------
  // Compose-style contact box. Nothing is sent from the page: "send" opens the
  // visitor's own mail app with the fields filled in.
  // ---------------------------------------------------------------------------
  (function compose() {
    const form = document.getElementById('compose');
    if (!form) return;
    const to = form.dataset.to;
    const copy = form.querySelector('.compose-copy');

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const from = form.elements.from.value.trim();
      const subject = form.elements.subject.value.trim() || (lang() === 'fr' ? 'Bonjour Karthik' : 'Hello Karthik');
      let body = form.elements.body.value.trim();
      if (from) body += (body ? '\n\n' : '') + '— ' + from;
      const query = 'subject=' + encodeURIComponent(subject) + (body ? '&body=' + encodeURIComponent(body) : '');
      window.location.href = `mailto:${to}?${query}`;
    });

    // Webmail users often have no mail app set up, so the address can be copied.
    const label = () => { if (copy) copy.textContent = lang() === 'fr' ? 'copier' : 'copy'; };
    onLangChange(label);
    label();
    if (copy && navigator.clipboard) {
      copy.hidden = false;
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(to);
          copy.textContent = lang() === 'fr' ? 'copié' : 'copied';
          setTimeout(label, 1600);
        } catch (err) { /* clipboard blocked: the address is still a mailto link */ }
      });
    }
  })();
})();
