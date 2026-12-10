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
  // Stack filter for the projects section. Each card lists its full stack in
  // data-stack: its tags plus what its repo's dependency files show. Python is
  // in every project, so it is not a filter. Skills that appear in a stack
  // become links that jump to the projects, already filtered.
  // ---------------------------------------------------------------------------
  (function stackFilter() {
    const section = document.getElementById('projects');
    const cards = section ? [...section.querySelectorAll('.project-card[data-stack]')] : [];
    if (!cards.length) return;
    const stackOf = (card) => card.dataset.stack.split(',').map((s) => s.trim());
    const count = {};
    cards.forEach((card) => stackOf(card).forEach((s) => { count[s] = (count[s] || 0) + 1; }));
    const skills = Object.keys(count).sort((a, b) => count[b] - count[a] || a.localeCompare(b));
    const singles = skills.filter((s) => count[s] === 1).length;
    const moreTitle = section.querySelector('.more-title');
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const bar = document.createElement('div');
    bar.className = 'stack-filter';
    bar.setAttribute('role', 'group');
    const status = document.createElement('p');
    status.className = 'sr-only';
    status.setAttribute('aria-live', 'polite');
    section.querySelector('h2').after(bar, status);

    let current = null;
    let open = false;

    function chip(key, label, n) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'stack-chip';
      b.dataset.key = key;
      b.textContent = label;
      if (n != null) {
        const c = document.createElement('span');
        c.textContent = n;
        b.append(c);
      }
      return b;
    }

    function draw(focusKey) {
      const fr = lang() === 'fr';
      bar.setAttribute('aria-label', fr ? 'Filtrer les projets par technologie' : 'Filter projects by stack');
      const all = chip('', fr ? 'tout' : 'all', cards.length);
      all.setAttribute('aria-pressed', String(!current));
      all.addEventListener('click', () => set(null, ''));
      bar.replaceChildren(all);
      skills.filter((s) => open || count[s] > 1 || s === current).forEach((s) => {
        const b = chip(s, s, count[s]);
        b.setAttribute('aria-pressed', String(s === current));
        b.addEventListener('click', () => set(s === current ? null : s, s));
        bar.append(b);
      });
      if (singles) {
        const toggle = chip('+', open ? (fr ? 'moins' : 'fewer') : `+ ${singles} ${fr ? 'de plus' : 'more'}`);
        toggle.setAttribute('aria-expanded', String(open));
        toggle.addEventListener('click', () => { open = !open; draw('+'); });
        bar.append(toggle);
      }
      if (focusKey != null) bar.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus();
    }

    function set(skill, focusKey) {
      current = skill;
      let shown = 0;
      cards.forEach((card) => {
        const hit = !skill || stackOf(card).includes(skill);
        card.hidden = !hit;
        if (hit) shown++;
        card.querySelectorAll('.stack-added').forEach((t) => t.remove());
        card.querySelectorAll('.is-hit').forEach((t) => t.classList.remove('is-hit'));
        if (!skill || !hit) return;
        const tags = card.querySelector('.project-tags');
        const visible = [...tags.querySelectorAll('.project-tag')].find((t) => t.textContent === skill);
        if (visible) {
          visible.classList.add('is-hit');
        } else {
          const t = document.createElement('span');
          t.className = 'project-tag stack-added is-hit';
          t.textContent = skill;
          tags.prepend(t);
        }
      });
      if (moreTitle) moreTitle.hidden = !cards.some((c) => !c.hidden && c.closest('.projects.more'));
      const fr = lang() === 'fr';
      status.textContent = !skill ? '' : fr
        ? `${shown} projet${shown > 1 ? 's' : ''} avec ${skill}`
        : `${shown} project${shown === 1 ? '' : 's'} use${shown === 1 ? 's' : ''} ${skill}`;
      draw(focusKey);
    }

    document.querySelectorAll('#skills .skill-tag').forEach((tag) => {
      const skill = tag.textContent.trim();
      if (!count[skill]) return;
      const link = document.createElement('a');
      link.href = '#projects';
      link.className = tag.className;
      link.textContent = skill;
      link.addEventListener('click', (e) => {
        e.preventDefault();
        set(skill);
        section.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
      });
      tag.replaceWith(link);
    });

    draw();
    onLangChange(() => set(current));
    // The AI guide resets the filter when it needs to show a hidden project.
    document.addEventListener('stackfilter:reset', () => { if (current) set(null); });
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
