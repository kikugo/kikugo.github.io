// Only the small trigger wiring loads with the page. The UI, the session and the
// Gemini SDK behind it are fetched on first open.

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

  async function load() {
    if (!mods) {
      const [{ ConciergeUI }, { LiveSession }, { PROFILE }, { MAX_SESSION_MS }, hl] = await Promise.all([
        import('./ui.js'), import('./session.js'), import('./knowledge.js'), import('./config.js'),
        import('./highlight.js'),
      ]);
      mods = { LiveSession, PROFILE, MAX_SESSION_MS, hl };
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
    ui.open();
    // Wide screens dock the guide in the right margin (assistant.css).
    document.body.classList.add('concierge-docked');
    ui.setState('connecting');
    const marks = new m.hl.Highlighter({
      smooth: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    });
    const named = m.hl.projectMatcher(m.PROFILE.projects);
    highlighter = marks;
    session = new m.LiveSession({
      onState: (s) => {
        ui.setState(s);
        if (s === 'listening' || s === 'idle') marks.quiet();
        else marks.hold();
      },
      onCaption: (who, text) => ui.setCaption(who, who === 'ai' ? m.hl.cleanCaption(text) : text),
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
      onError: (msg) => ui.setCaption('ai', 'sorry, something went wrong: ' + msg),
    });
    try {
      await session.connect();
      sessionTimer = setTimeout(() => end(), m.MAX_SESSION_MS);
    } catch (err) {
      session?.close();
      session = null;
      ui.setCaption('ai', 'could not connect right now. try again later.');
    }
  }

  async function startMic() {
    try {
      await session.startMic();
      ui.setMicMode(true);
    } catch {
      ui.setCaption('ai', "mic is blocked — you can still type your question below.");
      ui.setMicMode(false);
    }
  }

  function end() {
    clearTimeout(sessionTimer);
    session?.close();
    session = null;
    highlighter?.clear();
    highlighter = null;
    document.body.classList.remove('concierge-docked');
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
        ui.setCaption('user', text);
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
