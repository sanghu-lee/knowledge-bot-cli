# Knowledge Bot CLI

Ask questions about your past coding-agent sessions and get an answer **with
citations**, drawn from your local Claude Code / Codex CLI `.jsonl` logs.

It reads the logs, normalizes them, finds supporting snippets with plain keyword
search, and asks an LLM to answer. Every answer is prefixed with a
`🤖 자동·미검증` (auto / unverified) label and ends with the sources it used.

- **Single-user, local, no server.** Plain Node.js, ESM, no build step.
- **Runs with zero credentials** via a deterministic mock LLM.
- **One env var** flips it to real Gemini (`gemini-2.5-flash`) — no code change.

## Requirements

- Node.js 18+
- `npm install` (only one runtime dependency, `@google/genai`, and it is loaded
  *only* when you actually use the real Gemini path)

## Run the mock demo (no credentials needed)

```bash
npm install
node cli.js --logs ./fixtures --ask "내가 X를 어떻게 구현했지?"
```

With no `GEMINI_API_KEY` set, this uses the deterministic mock LLM, so the same
question always produces the same answer. Output looks like:

```
🤖 자동·미검증
<answer body>

Sources:
- claude (sessionId: claude-sess-001)
- codex (sessionId: codex-sess-100)
```

### Useful flags

- `--logs <dir>` — directory to read `.jsonl` logs from (default `./fixtures`).
- `--ask "<question>"` — the question to answer.
- `--source <name>` — limit to one parser, e.g. `--source claude` or
  `--source codex`. An unknown name errors clearly instead of guessing.
- `--top <n>` — how many supporting snippets to retrieve (default a small N).

## Run the tests

```bash
npm test
```

`npm test` runs the built-in `node --test` suite. It passes 100% with **no**
`GEMINI_API_KEY` and **no** `SLACK_*` tokens set, and covers the parsers, the
keyword search ordering, the answer pipeline, and the Slack handler (via a fake
Slack client).

## Mock ↔ real Gemini switch (env-only)

The LLM client is chosen in exactly one place by looking at the environment:

| `GEMINI_API_KEY` | LLM used                                   |
| ---------------- | ------------------------------------------ |
| empty / unset    | deterministic **mock** (offline, testable) |
| set              | real **Gemini** `gemini-2.5-flash`         |

To use real Gemini:

```bash
cp .env.example .env
# put your key in .env:  GEMINI_API_KEY=your-key-here
GEMINI_API_KEY=your-key-here node cli.js --logs ./fixtures --ask "..."
```

No source code changes are required — the same answer pipeline runs either way.
`.env` is gitignored; `.env.example` only ever holds **empty** key names.

## Enable the Slack bot

`bot.js` is a Socket Mode bot. It listens for `app_mention` events, pulls the
question out of the mention, runs the **same** answer pipeline, and replies in
the same thread (`thread_ts`). It ignores its own messages so it can't loop.

```bash
cp .env.example .env
# fill in both tokens in .env:
#   SLACK_BOT_TOKEN=xoxb-...
#   SLACK_APP_TOKEN=xapp-...
node bot.js
```

The handler logic is extracted from the Slack SDK, so it is unit-tested with a
fake client and needs no real tokens to verify. The Slack SDK itself is only
required to actually connect to Slack.

## How to add a new parser

Parsers turn one raw log format into normalized records of the shape:

```js
{ source, sessionId, role, text, sourcePath }
```

To add support for a new agent log format:

1. Add a parser module under `src/parsers/` that exports a function taking the
   raw file text (and `sourcePath`) and returning an array of normalized
   records. Parse line by line; **skip** any line that fails `JSON.parse` and
   any record whose `text` is empty/whitespace-only (see
   `fixtures/parsers/broken/session.jsonl` for the cases to handle).
2. Register it in the parser registry (keyed by `--source` name) so the CLI can
   select it and so an unknown `--source` value can error clearly.
3. Add a fixture directory under `fixtures/parsers/<name>/session.jsonl` and a
   unit test asserting the normalization and the skipping of bad lines.

The rest of the pipeline (search → LLM → citations) is format-agnostic and works
unchanged once your records are normalized.
