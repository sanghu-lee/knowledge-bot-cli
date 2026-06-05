// Log parsers: turn one raw agent log format into normalized records.
//
// A NormalizedRecord is { source, sessionId, role, text, sourcePath }.
//
// Each parser takes (rawText, sourcePath) and returns NormalizedRecord[].
// Parsing is line-by-line over `.jsonl`:
//   - a line that fails JSON.parse is SKIPPED (never throws)
//   - a record whose `text` is empty / whitespace-only is SKIPPED
// See fixtures/parsers/broken/session.jsonl for the cases handled.
//
// HOW TO ADD A NEW PARSER
//   1. Write a function (rawText, sourcePath) => NormalizedRecord[] that parses
//      each line, skips bad/empty rows, and emits the normalized shape above.
//   2. Register it in PARSERS below, keyed by its --source name.
//   3. Add a fixture dir fixtures/parsers/<name>/session.jsonl + a unit test.
// The rest of the pipeline (search -> LLM -> citations) is format-agnostic.

import nodeFsDefault from 'node:fs';
import nodePathDefault from 'node:path';

function nonEmpty(text) {
  return typeof text === 'string' && text.trim() !== '';
}

// Extract a plain-text string from a `content` field that is either a string
// or an array of { type: 'text', text } blocks (joining text blocks).
function contentToText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n');
  }
  return '';
}

function* eachJsonLine(rawText) {
  const lines = String(rawText).split(/\r?\n/);
  for (const line of lines) {
    if (line.trim() === '') continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue; // skip malformed JSON
    }
    yield obj;
  }
}

// Claude Code .jsonl: { type, sessionId, message: { role, content } }
// where content is a string (user) or an array of {type:'text', text} blocks.
export function parseClaude(rawText, sourcePath = '') {
  const records = [];
  for (const obj of eachJsonLine(rawText)) {
    const msg = obj && obj.message;
    if (!msg) continue;
    const text = contentToText(msg.content);
    if (!nonEmpty(text)) continue;
    records.push({
      source: 'claude',
      sessionId: obj.sessionId ?? '',
      role: msg.role ?? '',
      text,
      sourcePath,
    });
  }
  return records;
}

// Codex CLI .jsonl: { type:'message', session_id, role, content:[{type:'text',text}] }
export function parseCodex(rawText, sourcePath = '') {
  const records = [];
  for (const obj of eachJsonLine(rawText)) {
    if (!obj || obj.type !== 'message') continue;
    const text = contentToText(obj.content);
    if (!nonEmpty(text)) continue;
    records.push({
      source: 'codex',
      sessionId: obj.session_id ?? '',
      role: obj.role ?? '',
      text,
      sourcePath,
    });
  }
  return records;
}

// Parser registry keyed by --source name.
export const PARSERS = {
  claude: parseClaude,
  codex: parseCodex,
};

// Resolve a parser by --source name, with a clear error for unknown names.
export function getParser(name) {
  const parser = PARSERS[name];
  if (!parser) {
    const known = Object.keys(PARSERS).join(', ');
    throw new Error(`Unknown --source "${name}". Known sources: ${known}.`);
  }
  return parser;
}

// Heuristically detect which parser a file came from by sniffing its first
// parseable line: Codex rows are { type:'message', session_id, ... }; Claude
// rows carry a `message` object. Returns a parser name or null.
function detectSource(rawText) {
  for (const line of String(rawText).split(/\r?\n/)) {
    if (line.trim() === '') continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    if (obj && obj.type === 'message' && 'session_id' in obj) return 'codex';
    if (obj && obj.message) return 'claude';
  }
  return null;
}

// Load and normalize all `.jsonl` logs under `dir`. When `source` is given,
// every file is parsed with that parser; otherwise each file is auto-detected.
// `fs`/`path` are injectable for tests. Files are read in sorted name order so
// results are deterministic.
export function loadRecords(dir, { source, fs, path } = {}) {
  const nodeFs = fs || nodeFsDefault;
  const nodePath = path || nodePathDefault;

  const selected = source ? getParser(source) : null; // throws on unknown source
  const files = nodeFs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.jsonl'))
    .map((e) => e.name)
    .sort();

  const records = [];
  for (const name of files) {
    const full = nodePath.join(dir, name);
    const raw = nodeFs.readFileSync(full, 'utf8');
    const parser = selected || PARSERS[detectSource(raw)];
    if (!parser) continue; // unrecognized file, skip
    records.push(...parser(raw, full));
  }
  return records;
}

export default { PARSERS, getParser, parseClaude, parseCodex, loadRecords };
