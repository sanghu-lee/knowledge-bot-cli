import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseClaude, parseCodex, getParser, PARSERS } from '../src/parsers.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fx = (...p) => join(__dirname, '..', 'fixtures', 'parsers', ...p);
const read = (...p) => readFileSync(fx(...p), 'utf8');

test('parseClaude normalizes string and text-block content', () => {
  const records = parseClaude(read('claude', 'session.jsonl'), 'claude/session.jsonl');
  assert.equal(records.length, 3);
  for (const r of records) {
    assert.equal(r.source, 'claude');
    assert.equal(r.sessionId, 'claude-parse-001');
    assert.equal(r.sourcePath, 'claude/session.jsonl');
    assert.ok(r.text.trim().length > 0);
  }
  assert.equal(records[0].role, 'user');
  assert.equal(records[0].text, 'How did I implement the caching layer?');
  assert.equal(records[1].role, 'assistant');
  assert.ok(records[1].text.includes('LRU cache'));
});

test('parseCodex normalizes message rows', () => {
  const records = parseCodex(read('codex', 'session.jsonl'), 'codex/session.jsonl');
  assert.equal(records.length, 3);
  for (const r of records) {
    assert.equal(r.source, 'codex');
    assert.equal(r.sessionId, 'codex-parse-200');
  }
  assert.ok(records[1].text.includes('exponential backoff'));
});

test('broken file: malformed JSON and empty-text rows are skipped', () => {
  // 6 lines: 2 valid, 2 empty-text (""/whitespace), 2 malformed JSON => 2 records.
  const records = parseClaude(read('broken', 'session.jsonl'), 'broken/session.jsonl');
  assert.equal(records.length, 2);
  assert.ok(records[0].text.includes('inverted index'));
  assert.ok(records[1].text.includes('keyset pagination'));
});

test('getParser resolves known sources and errors clearly on unknown', () => {
  assert.equal(getParser('claude'), PARSERS.claude);
  assert.equal(getParser('codex'), PARSERS.codex);
  assert.throws(() => getParser('bogus'), /Unknown --source "bogus".*claude, codex/s);
});
