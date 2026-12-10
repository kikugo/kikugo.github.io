import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectMatcher, cleanCaption } from '../highlight.js';
import { PROFILE } from '../knowledge.js';

test('names each project once, in the order it is said', () => {
  const named = projectMatcher(PROFILE.projects);
  assert.deepEqual(named("oh yeah, karthik's built some RAG stuff. he has this one called unified"), []);
  assert.deepEqual(named("oh yeah, karthik's built some RAG stuff. he has this one called unified RAG, which"), ['unified-rag']);
  assert.deepEqual(named('... unified RAG, which does multimodal retrieval. and droit du travail copilot'), ['droit-du-travail-copilot']);
  assert.deepEqual(named('unified RAG again'), []);
});

test('reset lets the next turn light the same project again', () => {
  const named = projectMatcher(PROFILE.projects);
  named('unified rag');
  named.reset();
  assert.deepEqual(named('unified rag'), ['unified-rag']);
});

test('matches the ways speech-to-text spells names', () => {
  const named = projectMatcher(PROFILE.projects);
  assert.deepEqual(
    named('video sense, the agent ops harness, his paris bike forecasts and real history').sort(),
    ['agentops-harness', 'paris-bike-forecasting', 'reel-history', 'videosense'],
  );
});

test('every project in the profile can be named', () => {
  for (const p of PROFILE.projects) {
    assert.deepEqual(projectMatcher(PROFILE.projects)(`about ${p.title} now`), [p.id], p.title);
  }
});

test('does not light projects from plain words', () => {
  const named = projectMatcher(PROFILE.projects);
  assert.deepEqual(named('he built a rag system with a menu and some video search'), []);
});

test('strips spoken tool notes from captions', () => {
  assert.equal(
    cleanCaption("intent:scrolled to projects section. oh yeah, karthik's done a bunch of cool RAG work."),
    "oh yeah, karthik's done a bunch of cool RAG work.",
  );
  assert.equal(cleanCaption('Action: scrolled to education. he studied at epita.'), 'he studied at epita.');
  assert.equal(
    cleanCaption('he studied at epita. intent: show education. he loves it.'),
    'he studied at epita. he loves it.',
  );
  const long = 'action: the long way round, he built the whole recruitment backend himself.';
  assert.equal(cleanCaption(long), long);
  assert.equal(cleanCaption('his intent was clear: ship it.'), 'his intent was clear: ship it.');
});

test('drops a bare "text" label line at the start of a caption', () => {
  assert.equal(cleanCaption('text\na few, actually. droit du travail copilot'), 'a few, actually. droit du travail copilot');
  assert.equal(cleanCaption('Text\n  he studied at epita.'), 'he studied at epita.');
  assert.equal(cleanCaption('text him at his email'), 'text him at his email');
  assert.equal(cleanCaption('he wrote the text\nfor it'), 'he wrote the text\nfor it');
});
