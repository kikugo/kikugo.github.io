// What the page highlights while the guide talks.
//
// Projects light up as the guide says their names: the live transcript is
// matched against each project's name, and the highlight waits until the audio
// for those words is playing. The scroll tool still handles sections. Marks stay
// on for as long as the guide is talking about them, not a fixed few seconds.

// Other ways a project's name can come out of the speech-to-text.
const EXTRA_NAMES = {
  'droit-du-travail-copilot': ['droit du travail'],
  'reel-history': ['real history'],
  'agentops-harness': ['agentops', 'agent ops'],
  'paris-bike-forecasting': ['paris bike', 'bike forecast'],
  'cli-tower-defense': ['tower defense', 'tower defence'],
  videosense: ['video sense'],
  nutrilive: ['nutri live'],
  medquery: ['med query'],
};

// Seconds to light a project before the audio queued ahead of its name runs out.
const EARLY = 0.8;

export const norm = (s) => ` ${String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** Returns a function that, given the transcript so far, lists project ids newly named in it. */
export function projectMatcher(projects) {
  const names = projects.map((p) => [
    p.id,
    [p.title, p.id.replace(/-/g, ' '), ...(EXTRA_NAMES[p.id] || [])].map(norm),
  ]);
  const seen = new Set();
  const match = (text) => {
    const t = norm(text);
    const found = [];
    for (const [id, variants] of names) {
      if (seen.has(id)) continue;
      if (variants.some((v) => t.includes(v))) {
        seen.add(id);
        found.push(id);
      }
    }
    return found;
  };
  match.reset = () => seen.clear();
  return match;
}

// The model now and then speaks a note about its own actions ("intent: scrolled
// to projects section."). It should never be shown as a caption.
// Only a short note that starts a sentence and ends with a full stop is removed,
// so real speech is never swallowed.
const TOOL_TALK = /(^|[.!?]\s+)(?:intent|action|tool(?:[ _]call)?|function(?:[ _]call)?)\s*:[^.!?\n]{0,60}[.!?]\s*/gi;
// It also sometimes opens with a bare "text" label on its own line.
const LABEL_LINE = /^\s*text\s*\n/i;
export const cleanCaption = (text) => text.replace(LABEL_LINE, '').replace(TOOL_TALK, '$1').trimStart();

/** Adds and removes the highlight classes on the page. */
export class Highlighter {
  // onProject(id) runs when a named project actually lights up, and
  // onSection(el) when the scroll tool has marked a section or card.
  constructor({ smooth = true, onProject, onSection } = {}) {
    this.smooth = smooth;
    this.onProject = onProject;
    this.onSection = onSection;
    this.marks = new Map(); // element -> class
    this.spoken = new Set(); // dom ids lit from the transcript this turn
    this.timers = new Set();
    this.lastMark = 0;
    this.clearTimer = 0;
  }

  // A project the guide just named. Lights up when the audio reaches it: `lead`
  // is how much audio is queued ahead of these words. Measured live, that runs
  // about a second past the start of the name, so light up 0.8 s sooner.
  project(id, lead = 0) {
    const delay = Math.max(0, lead - EARLY);
    const domId = `proj-${id}`;
    this.spoken.add(domId);
    const t = setTimeout(() => {
      this.timers.delete(t);
      const el = document.getElementById(domId);
      if (!el) return;
      this._show(el, 'concierge-highlight');
      this.onProject?.(id);
    }, Math.min(delay, 8) * 1000);
    this.timers.add(t);
  }

  // The scroll tool. Sections taller than the screen get their heading marked
  // instead of an outline around the whole block.
  section(domId) {
    // Already lit as it was spoken: don't jump back to the top of the section.
    if (this.spoken.size && (domId === 'projects' || this.spoken.has(domId))) return;
    const el = document.getElementById(domId);
    if (!el) return;
    if (el.matches('section') && el.offsetHeight > window.innerHeight * 0.8) {
      el.scrollIntoView({ behavior: this.smooth ? 'smooth' : 'auto', block: 'start' });
      this._mark(el.querySelector('h2') || el, 'concierge-highlight-heading');
    } else {
      this._show(el, 'concierge-highlight');
    }
    this.onSection?.(el);
  }

  // The guide's turn ended: the next turn can light the same projects again.
  turnOver() {
    this.spoken.clear();
  }

  // The guide went quiet. Marks fade 1.5 s later, but each stays at least 3 s.
  quiet() {
    clearTimeout(this.clearTimer);
    const wait = Math.max(1500, this.lastMark + 3000 - Date.now());
    this.clearTimer = setTimeout(() => this.clear(), wait);
  }

  // Talking or thinking again: keep the marks on.
  hold() {
    clearTimeout(this.clearTimer);
  }

  clear() {
    clearTimeout(this.clearTimer);
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    this.marks.forEach((cls, el) => el.classList.remove(cls));
    this.marks.clear();
    this.spoken.clear();
  }

  _show(el, cls) {
    // A project hidden by the stack filter can't be shown: reset the filter (home.js).
    if (el.closest('.project-card[hidden]')) document.dispatchEvent(new Event('stackfilter:reset'));
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) {
      el.scrollIntoView({ behavior: this.smooth ? 'smooth' : 'auto', block: 'center' });
    }
    this._mark(el, cls);
  }

  _mark(el, cls) {
    clearTimeout(this.clearTimer);
    el.classList.add(cls);
    this.marks.set(el, cls);
    this.lastMark = Date.now();
  }
}
