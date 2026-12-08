// Home page extras: the GitHub contribution calendar and the
// compose-style contact box. The avatar is in portrait.js.
(function () {
  const lang = () => (document.documentElement.lang === 'fr' ? 'fr' : 'en');

  // Re-run a render function whenever the EN/FR switch changes <html lang>.
  function onLangChange(fn) {
    new MutationObserver(fn).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  }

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
