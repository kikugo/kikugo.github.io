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
  // Dot portrait. The avatar image is redrawn as a cloud of dots that scatter
  // away from the cursor (or a tap) and drift back. The <img> stays in the page
  // for its alt text, and for anyone who prefers reduced motion.
  // ---------------------------------------------------------------------------
  (function portrait() {
    const box = document.querySelector('.avatar');
    const img = document.getElementById('avatar');
    if (!box || !img || reduceMotion) return;

    const canvas = document.createElement('canvas');
    canvas.className = 'avatar-dots';
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d');

    let dots = [];
    let size = 0;
    let dpr = 1;
    let stepD = 2;
    let dotD = 1.5;
    let pointer = null;
    let running = false;
    let visible = true;

    function build() {
      size = box.clientWidth;
      if (!size || !img.naturalWidth) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = canvas.height = Math.round(size * dpr);

      // Dots sit on whole device pixels, one every 2 pixels and 1.5 wide, the
      // same pattern for every dot. Off-pixel dots blur into a moiré grid, so
      // the matrix stays exact. On a retina screen that is about 14,000 dots.
      stepD = 2;
      dotD = 1.5;
      const step = stepD / dpr; // the same spacing in CSS px
      const n = Math.floor(size / step);
      const sample = document.createElement('canvas');
      sample.width = sample.height = n;
      const sctx = sample.getContext('2d', { willReadFrequently: true });
      sctx.drawImage(img, 0, 0, n, n);
      const px = sctx.getImageData(0, 0, n, n).data;

      const r = size / 2;
      const fresh = dots.length === 0;
      dots = [];
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const i = (y * n + x) * 4;
          const R = px[i], G = px[i + 1], B = px[i + 2];
          const lum = (0.2126 * R + 0.7152 * G + 0.0722 * B) / 255;
          if (lum < 0.1) continue;
          const hx = x * step;
          const hy = y * step;
          if ((hx + step / 2 - r) ** 2 + (hy + step / 2 - r) ** 2 > r * r) continue;
          // Every dot is the same size, so the colour carries the brightness;
          // a small lift keeps dark tones from vanishing.
          const lift = (c) => Math.min(255, Math.round(c * 0.95 + 14));
          const a = Math.random() * Math.PI * 2;
          const spread = fresh ? size * (0.35 + Math.random() * 0.4) : 0;
          dots.push({
            hx, hy,
            x: hx + Math.cos(a) * spread,
            y: hy + Math.sin(a) * spread,
            vx: 0, vy: 0,
            c: `rgb(${lift(R)},${lift(G)},${lift(B)})`,
          });
        }
      }
      if (!canvas.isConnected) {
        box.appendChild(canvas);
        box.classList.add('has-dots');
      }
      kick();
    }

    function frame() {
      const radius = size * 0.24;
      let moving = false;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const d of dots) {
        if (pointer) {
          const dx = d.x - pointer.x;
          const dy = d.y - pointer.y;
          const dist = Math.hypot(dx, dy) || 0.001;
          if (dist < radius) {
            const f = (1 - dist / radius) * pointer.force;
            d.vx += (dx / dist) * f;
            d.vy += (dy / dist) * f;
          }
        }
        d.vx = (d.vx + (d.hx - d.x) * 0.05) * 0.84;
        d.vy = (d.vy + (d.hy - d.y) * 0.05) * 0.84;
        d.x += d.vx;
        d.y += d.vy;
        if (Math.abs(d.vx) + Math.abs(d.vy) > 0.02 || Math.abs(d.hx - d.x) + Math.abs(d.hy - d.y) > 0.1) moving = true;
        ctx.fillStyle = d.c;
        ctx.fillRect(Math.round(d.x * dpr), Math.round(d.y * dpr), dotD, dotD);
      }
      // A tap is a single push, so it fades out after one frame.
      if (pointer && pointer.once) pointer = null;
      if ((moving || pointer) && visible) requestAnimationFrame(frame);
      else running = false;
    }

    function kick() {
      if (running || !visible) return;
      running = true;
      requestAnimationFrame(frame);
    }

    function at(e) {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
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
