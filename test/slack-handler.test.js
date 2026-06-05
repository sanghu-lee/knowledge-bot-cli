import { test } from 'node:test';
import assert from 'node:assert/strict';

import { handleMention, extractQuestion } from '../src/slack-handler.js';

const records = [
  {
    source: 'claude',
    sessionId: 'c1',
    role: 'assistant',
    text: 'JWT auth lives in src/auth/jwt.js',
    sourcePath: 'a.jsonl',
  },
];
const fakeLlm = { kind: 'fake', async generate() { return 'answer body'; } };

function fakeSay() {
  const calls = [];
  const say = async (arg) => { calls.push(arg); };
  return { say, calls };
}

test('extractQuestion strips the bot mention and collapses whitespace', () => {
  assert.equal(extractQuestion('<@U123>   how did I   do JWT auth?', 'U123'), 'how did I do JWT auth?');
  assert.equal(extractQuestion('no mention here', 'U123'), 'no mention here');
});

test('handleMention replies in-thread using the same pipeline', async () => {
  const { say, calls } = fakeSay();
  const posted = await handleMention({
    event: { user: 'U999', text: '<@U123> JWT auth?', ts: '111.1' },
    say,
    botUserId: 'U123',
    records,
    deps: { llm: fakeLlm },
  });
  assert.equal(posted, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].thread_ts, '111.1'); // starts thread off the message ts
  assert.ok(calls[0].text.startsWith('🤖 자동·미검증'));
  assert.ok(calls[0].text.includes('answer body'));
  assert.ok(calls[0].text.includes('claude (sessionId: c1)'));
});

test('handleMention reuses an existing thread_ts', async () => {
  const { say, calls } = fakeSay();
  await handleMention({
    event: { user: 'U999', text: '<@U123> docker?', ts: '222.2', thread_ts: '200.0' },
    say,
    botUserId: 'U123',
    records,
    deps: { llm: fakeLlm },
  });
  assert.equal(calls[0].thread_ts, '200.0');
});

test('handleMention ignores the bot’s own messages', async () => {
  const { say, calls } = fakeSay();
  const posted = await handleMention({
    event: { user: 'U123', text: '<@U123> hi', ts: '1.0' },
    say,
    botUserId: 'U123',
    records,
    deps: { llm: fakeLlm },
  });
  assert.equal(posted, false);
  assert.equal(calls.length, 0);
});

test('handleMention ignores an empty question after stripping the mention', async () => {
  const { say, calls } = fakeSay();
  const posted = await handleMention({
    event: { user: 'U999', text: '<@U123>   ', ts: '1.0' },
    say,
    botUserId: 'U123',
    records,
    deps: { llm: fakeLlm },
  });
  assert.equal(posted, false);
  assert.equal(calls.length, 0);
});
