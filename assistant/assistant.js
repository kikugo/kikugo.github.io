// Only the small trigger wiring loads with the page. The UI, the session and the
// Gemini SDK behind it are fetched on first open.

// Which stick-figure loop (figure.js) plays in each session state.
const FIGURE_LOOPS = {
  connecting: 'thinking', listening: 'listening', thinking: 'thinking',
  speaking: 'talking', idle: 'idle', closed: 'idle',
};

function supported() {
  return (
    typeof WebSocket !== 'undefined' &&
    (window.AudioContext || window.webkitAudioContext) &&
    typeof navigator !== 'undefined'
  );
}

function init() {
  const askBar = document.querySelector('[data-ask]');
  if (!supported()) {
    askBar?.setAttribute('hidden', ''); // leave the static site untouched
    return;
  }

  let session = null;
  let sessionTimer = null;
  let ui = null;
  let mods = null;
  let returnFocus = null;
  let highlighter = null;
  let view = null; // the stick figure, made once and kept across sessions
  let viewMode = null; // the mode the figure was made for: 'panel' or 'roam'
  let roamer = null; // moves the figure around the page in roam mode
  let leavingRoamer = null; // the last session's roamer, still hopping out
  let levelFrame = 0;

  async function load() {
    if (!mods) {
      const [{ ConciergeUI }, { LiveSession }, { PROFILE }, { MAX_SESSION_MS }, hl, { FigureView }, { Roamer }] = await Promise.all([
        import('./ui.js'), import('./session.js'), import('./knowledge.js'), import('./config.js'),
        import('./highlight.js'), import('./figure.js'), import('./roam.js'),
      ]);
      mods = { LiveSession, PROFILE, MAX_SESSION_MS, hl, FigureView, Roamer };
      ui = new ConciergeUI({
        onMic: () => startMic(),
        onText: (t) => session?.sendText(t),
        onEnd: () => end(),
      });
    }
    return mods;
  }

  async function start(e) {
    if (session) return;
    returnFocus = e?.currentTarget ?? document.activeElement;
    let m;
    try {
      m = await load();
    } catch {
      return; // network hiccup loading the widget; the static page still works
    }
    if (session) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Very wide screens: the figure roams the page and the panel shrinks to a
    // control pill. Otherwise the panel, docked in the right margin from 1080px
    // (assistant.css). The mode holds for the whole session.
    const roam = window.matchMedia('(min-width: 1200px)').matches;
    ui.open();
    if (roam) {
      document.body.classList.add('concierge-roam');
      startRoam(m, reduced);
    } else {
      showFigure(m, reduced);
      document.body.classList.add('concierge-docked');
    }
    setState('connecting');
    const marks = new m.hl.Highlighter({
      smooth: !reduced,
      // The figure points as a named project lights up. Roaming, it first
      // jumps over to the card and points once it lands.
      onProject: (id) => {
        if (roamer) roamer.anchorTo(document.getElementById(`proj-${id}`), 'project');
        else view?.point();
      },
      // The scroll tool's target: a section, or a project card.
      onSection: (el) => roamer?.anchorTo(el, el.matches('.project-card') ? 'project' : 'section'),
    });
    const named = m.hl.projectMatcher(m.PROFILE.projects);
    highlighter = marks;
    session = new m.LiveSession({
      onState: (s) => {
        setState(s);
        if (s === 'listening' || s === 'idle') marks.quiet();
        else marks.hold();
      },
      onCaption: (who, text) => caption(who, who === 'ai' ? m.hl.cleanCaption(text) : text),
      // Light up each project as the guide says its name.
      onSpeech: (text, lead) => named(text).forEach((id) => marks.project(id, lead)),
      onTurnComplete: () => {
        named.reset();
        marks.turnOver();
      },
      onToolAction: (a) => {
        if (a.action === 'scroll') marks.section(a.domId);
        if (a.action === 'downloadCV') window.open(m.PROFILE.cvUrl, '_blank');
      },
      onError: (msg) => caption('ai', 'sorry, something went wrong: ' + msg),
    });
    if (!reduced) feedLevel();
    try {
      await session.connect();
      sessionTimer = setTimeout(() => end(), m.MAX_SESSION_MS);
    } catch (err) {
      session?.close();
      session = null;
      stopLevel();
      // Not left thinking after a failed connection.
      if (roamer) roamer.setGuideState('idle', 'idle');
      else view?.setState('idle');
      // 429: the token worker's daily limit (per visitor and in total) is used up.
      const limited = /\b429\b/.test(String(err?.message));
      caption('ai', limited
        ? "i've had all my conversations for today. try again tomorrow, or write to karthik with the form at the bottom of the page."
        : 'could not connect right now. try again later.');
    }
  }

  function setState(s) {
    ui.setState(s);
    const loop = FIGURE_LOOPS[s] ?? 'idle';
    // Roaming, the roamer runs the figure (it may be mid-skid).
    if (roamer) roamer.setGuideState(s, loop);
    else view?.setState(loop);
  }

  // The panel's caption stays the accessible live region. Roaming, the same
  // words show in the figure's speech bubble.
  function caption(who, text) {
    ui.setCaption(who, text);
    roamer?.say(text, who);
  }

  // The stick figure above the status line. If its files fail to load, the
  // panel works the same without it and the next open tries again.
  async function showFigure(m, reducedMotion) {
    if (view && viewMode === 'panel') return;
    view?.destroy(); // made for roaming: start again in the panel
    const v = new m.FigureView(ui.figureEl, { reducedMotion });
    view = v;
    viewMode = 'panel';
    await loadFigure(v);
  }

  async function loadFigure(v) {
    try {
      await v.load(new URL('./figure/', import.meta.url).href);
    } catch {
      v.destroy();
      if (view === v) view = null;
    }
  }

  // Roam mode: the figure gets its own box, which each session's roamer takes
  // over, and drops in beside the hero once its poses have loaded.
  async function startRoam(m, reducedMotion) {
    leavingRoamer?.destroy();
    leavingRoamer = null;
    let loading = null;
    if (!view || viewMode !== 'roam') {
      view?.destroy();
      view = new m.FigureView(document.createElement('div'), { reducedMotion });
      viewMode = 'roam';
      loading = loadFigure(view);
    }
    const r = new m.Roamer({ view, reducedMotion });
    roamer = r;
    // Don't wait long: without its poses the figure is just missing.
    await Promise.race([loading, new Promise((done) => setTimeout(done, 1500))]);
    if (roamer === r) r.enter(document.getElementById('hero'));
  }

  // Each frame, hand the figure how loud the guide's voice is so its mouth moves.
  function feedLevel() {
    cancelAnimationFrame(levelFrame);
    levelFrame = requestAnimationFrame(feedLevel);
    view?.setLevel(session ? session.player.level() : 0);
  }

  function stopLevel() {
    cancelAnimationFrame(levelFrame);
    levelFrame = 0;
    view?.setLevel(0);
  }

  async function startMic() {
    try {
      await session.startMic();
      ui.setMicMode(true);
    } catch {
      caption('ai', "mic is blocked — you can still type your question below.");
      ui.setMicMode(false);
    }
  }

  function end() {
    clearTimeout(sessionTimer);
    stopLevel();
    session?.close();
    session = null;
    highlighter?.clear();
    highlighter = null;
    if (roamer) {
      // A short hop up and out; the next session cuts it short if it starts first.
      const r = roamer;
      roamer = null;
      leavingRoamer = r;
      r.leave().then(() => { if (leavingRoamer === r) leavingRoamer = null; });
    }
    document.body.classList.remove('concierge-docked', 'concierge-roam');
    if (!ui) return;
    ui.setMicMode(false);
    ui.close();
    if (returnFocus && typeof returnFocus.focus === 'function') returnFocus.focus();
    returnFocus = null;
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui?.isOpen()) end();
  });

  // Prompt bar in the hero. A typed question is sent once the guide connects;
  // the mic starts a voice conversation.
  if (askBar) {
    const input = askBar.querySelector('input');
    const mic = askBar.querySelector('[data-ask-mic]');
    askBar.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = input.value.trim().slice(0, 600);
      input.value = '';
      await start({ currentTarget: input });
      if (session && text) {
        caption('user', text);
        session.sendText(text);
      } else if (text && ui) {
        ui.input.value = text; // could not connect: keep the question so it can be retried
      }
    });
    mic.addEventListener('click', async (e) => {
      await start(e);
      if (session) startMic();
    });
    const label = () => {
      const text = document.documentElement.lang === 'fr' ? 'Parler à mon IA' : 'Talk to my AI';
      mic.setAttribute('aria-label', text);
      mic.title = text;
    };
    new MutationObserver(label).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    label();
  }

  // Triggers: wire every element marked data-concierge; if none, inject a floating one.
  const triggers = document.querySelectorAll('[data-concierge]');
  if (triggers.length || askBar) {
    triggers.forEach((t) => t.addEventListener('click', start));
  } else {
    const btn = document.createElement('button');
    btn.className = 'concierge-trigger';
    btn.style.cssText = 'position:fixed;bottom:1.25rem;right:1.25rem;z-index:55;';
    btn.textContent = '🤖 talk to my portfolio';
    btn.onclick = start;
    document.body.appendChild(btn);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
