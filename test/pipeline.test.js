import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ask, LABEL } from '../src/pipeline.js';

function rec(text, overrides = {}) {
  return {
    source: 'claude',
    sessionId: 's1',
    role: 'assistant',
    text,
    sourcePath: 'a.jsonl',
    ...overrides,
  };
}

const fakeLlm = { kind: 'fake', async generate() { return 'fake answer body'; } };

test('answer carries the label, body, and citations', async () => {
  const records = [
    rec('JWT auth in src/auth/jwt.js', { source: 'claude', sessionId: 'c1' }),
    rec('rate limiting via redis', { source: 'codex', sessionId: 'x9' }),
  ];
  const out = await ask('how did I do JWT auth?', records, { llm: fakeLlm });
  assert.ok(out.text.startsWith(LABEL));
  assert.ok(out.text.includes('fake answer body'));
  assert.ok(out.text.includes('Sources:'));
  assert.ok(out.text.includes('claude (sessionId: c1)'));
  assert.deepEqual(out.citations, [{ source: 'claude', sessionId: 'c1' }]);
});

test('zero match keeps the label and reports 근거 없음', async () => {
  const records = [rec('completely unrelated content about pottery')];
  const out = await ask('graphql federation', records, { llm: fakeLlm });
  assert.ok(out.text.startsWith(LABEL));
  assert.ok(out.text.includes('근거 없음'));
  assert.equal(out.citations.length, 0);
  assert.ok(!out.text.includes('Sources:'));
});

test('citations are deduped by source+sessionId in search order', async () => {
  const records = [
    rec('docker build stage one', { source: 'codex', sessionId: 'a' }),
    rec('docker build stage two', { source: 'codex', sessionId: 'a' }),
    rec('docker compose', { source: 'claude', sessionId: 'b' }),
  ];
  const out = await ask('docker', records, { llm: fakeLlm, topN: 10 });
  const keys = out.citations.map((c) => `${c.source}/${c.sessionId}`);
  assert.deepEqual(keys, ['codex/a', 'claude/b']);
});

test('mock path is deterministic end to end (no credentials)', async () => {
  const records = [rec('JWT auth and refresh tokens', { sessionId: 'c1' })];
  const a = await ask('JWT auth', records, { env: {} });
  const b = await ask('JWT auth', records, { env: {} });
  assert.equal(a.text, b.text);
  assert.ok(a.text.startsWith(LABEL));
});
