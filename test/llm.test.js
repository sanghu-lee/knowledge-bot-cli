import { test } from 'node:test';
import assert from 'node:assert/strict';

import { makeLlmClient, makeMockClient, makeGeminiClient } from '../src/llm.js';

test('factory picks mock when GEMINI_API_KEY is absent/empty', () => {
  assert.equal(makeLlmClient({}).kind, 'mock');
  assert.equal(makeLlmClient({ GEMINI_API_KEY: '' }).kind, 'mock');
  assert.equal(makeLlmClient({ GEMINI_API_KEY: '   ' }).kind, 'mock');
});

test('factory picks gemini when GEMINI_API_KEY is present', () => {
  const client = makeLlmClient({ GEMINI_API_KEY: 'abc' }, { callModel: async () => 'x' });
  assert.equal(client.kind, 'gemini');
  assert.equal(client.model, 'gemini-2.5-flash');
});

test('mock is deterministic for identical input', async () => {
  const a = makeMockClient();
  const b = makeMockClient();
  const p = 'question + snippets';
  assert.equal(await a.generate(p), await a.generate(p));
  assert.equal(await a.generate(p), await b.generate(p));
  assert.notEqual(await a.generate(p), await a.generate('different'));
});

test('gemini retries on 429, honoring Retry-After, then succeeds', async () => {
  const slept = [];
  let calls = 0;
  const callModel = async () => {
    calls += 1;
    if (calls < 3) {
      const err = new Error('rate limited');
      err.status = 429;
      err.headers = { 'retry-after': '2' };
      throw err;
    }
    return 'ok';
  };
  const client = makeGeminiClient('key', { callModel, sleep: async (ms) => slept.push(ms) });
  const out = await client.generate('hi');
  assert.equal(out, 'ok');
  assert.equal(calls, 3);
  // Honored Retry-After of 2s => 2000ms on each of the two retries.
  assert.deepEqual(slept, [2000, 2000]);
});

test('gemini rethrows non-429 errors without retry', async () => {
  let calls = 0;
  const callModel = async () => {
    calls += 1;
    const err = new Error('boom');
    err.status = 500;
    throw err;
  };
  const client = makeGeminiClient('key', { callModel, sleep: async () => {} });
  await assert.rejects(() => client.generate('hi'), /boom/);
  assert.equal(calls, 1);
});

test('gemini gives up after maxRetries on persistent 429', async () => {
  let calls = 0;
  const callModel = async () => {
    calls += 1;
    const err = new Error('429');
    err.status = 429;
    throw err;
  };
  const client = makeGeminiClient('key', { callModel, sleep: async () => {}, maxRetries: 2 });
  await assert.rejects(() => client.generate('hi'), /429/);
  assert.equal(calls, 3); // initial + 2 retries
});
