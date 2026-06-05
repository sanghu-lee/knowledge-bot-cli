import { test } from 'node:test';
import assert from 'node:assert/strict';

import { search } from '../src/search.js';

// Helper: build a NormalizedRecord with sane defaults.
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

test('returns relevant snippets in descending score order', () => {
  const records = [
    rec('we set up logging', { sessionId: 'low' }),
    rec('JWT refresh tokens, JWT signing and JWT verify', { sessionId: 'high' }),
    rec('rate limiting and JWT auth middleware', { sessionId: 'mid' }),
  ];

  const results = search(records, 'JWT auth');

  // The record matching both query terms ranks above one matching one term,
  // which ranks above the record matching none (which is excluded entirely).
  assert.equal(results.length, 2);
  assert.equal(results[0].record.sessionId, 'mid'); // matches "jwt" + "auth"
  assert.equal(results[1].record.sessionId, 'high'); // matches "jwt" only
  assert.ok(results[0].score > results[1].score);
  assert.deepEqual([...results[0].matchedTerms].sort(), ['auth', 'jwt']);
  assert.deepEqual(results[1].matchedTerms, ['jwt']);
});

test('respects the topN limit', () => {
  const records = Array.from({ length: 6 }, (_, i) =>
    rec(`docker build step ${i}`, { sessionId: `s${i}`, sourcePath: `p${i}.jsonl` })
  );
  const results = search(records, 'docker', 3);
  assert.equal(results.length, 3);
});

test('tie-break order is reproducible: sourcePath, then sessionId, then index', () => {
  // All four records score identically (each contains "docker" exactly once).
  // Expected order: sourcePath asc, then sessionId asc, then original index asc.
  const records = [
    rec('docker', { sourcePath: 'b.jsonl', sessionId: 'z' }), // idx 0
    rec('docker', { sourcePath: 'a.jsonl', sessionId: 'y' }), // idx 1
    rec('docker', { sourcePath: 'a.jsonl', sessionId: 'x' }), // idx 2
    rec('docker', { sourcePath: 'a.jsonl', sessionId: 'x' }), // idx 3 (same path+session as idx 2)
  ];

  const results = search(records, 'docker', 10);

  // All scores equal.
  const scores = results.map((r) => r.score);
  assert.ok(scores.every((s) => s === scores[0]));

  // a.jsonl/x (idx 2) < a.jsonl/x (idx 3, later index) < a.jsonl/y (idx 1) < b.jsonl/z (idx 0)
  assert.deepEqual(
    results.map((r) => [r.record.sourcePath, r.record.sessionId]),
    [
      ['a.jsonl', 'x'],
      ['a.jsonl', 'x'],
      ['a.jsonl', 'y'],
      ['b.jsonl', 'z'],
    ]
  );
  // The two identical path+session records keep input order (idx 2 before idx 3).
  assert.equal(results[0].record.text, 'docker');
  assert.equal(results.length, 4);

  // Running twice yields the identical ordering (determinism).
  const again = search(records, 'docker', 10);
  assert.deepEqual(
    again.map((r) => [r.record.sourcePath, r.record.sessionId]),
    results.map((r) => [r.record.sourcePath, r.record.sessionId])
  );
});

test('empty / whitespace-only question returns []', () => {
  const records = [rec('docker compose up')];
  assert.deepEqual(search(records, ''), []);
  assert.deepEqual(search(records, '   '), []);
  assert.deepEqual(search(records, '\t\n '), []);
});

test('zero matches returns []', () => {
  const records = [rec('docker compose up'), rec('kubernetes pods')];
  assert.deepEqual(search(records, 'graphql'), []);
});

test('records with no text are excluded from the index', () => {
  const records = [
    rec('', { sessionId: 'empty' }),
    rec('   ', { sessionId: 'whitespace' }),
    rec(null, { sessionId: 'null-text' }),
    rec('docker build', { sessionId: 'real' }),
  ];
  const results = search(records, 'docker');
  assert.equal(results.length, 1);
  assert.equal(results[0].record.sessionId, 'real');
});

test('tokenization is case-insensitive and handles CJK queries', () => {
  const records = [
    rec('구현했지 JWT 인증', { sessionId: 'ko' }),
    rec('nothing relevant here', { sessionId: 'none' }),
  ];
  const results = search(records, '인증을 어떻게 구현');
  assert.equal(results.length, 1);
  assert.equal(results[0].record.sessionId, 'ko');
  assert.ok(results[0].matchedTerms.includes('인증'));
  assert.ok(results[0].matchedTerms.includes('구현'));
});

test('non-array records or non-string question returns []', () => {
  assert.deepEqual(search(null, 'docker'), []);
  assert.deepEqual(search([rec('docker')], null), []);
  assert.deepEqual(search(undefined, 'docker'), []);
});
