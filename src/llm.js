// LLM client + factory.
//
// makeLlmClient(env) returns an object with `generate(prompt) => Promise<string>`.
// The choice is made in ONE place by the environment:
//   - GEMINI_API_KEY present  -> real Gemini client (gemini-2.5-flash).
//     `@google/genai` is imported LAZILY here, so the mock path never loads it
//     and tests run with no dependency installed.
//   - otherwise               -> deterministic mock (offline, fully testable).
//
// No secrets are hardcoded. The key is only read from the passed-in env.

const GEMINI_MODEL = 'gemini-2.5-flash';

// Deterministic mock: identical input always yields identical output, with no
// network and no randomness. It echoes a stable, structured summary of the
// prompt so the demo and tests are reproducible.
export function makeMockClient() {
  return {
    kind: 'mock',
    async generate(prompt) {
      const text = String(prompt ?? '');
      // A stable digest keeps output deterministic without leaking the full
      // prompt; combined with a fixed preamble it is reproducible per input.
      let hash = 0;
      for (let i = 0; i < text.length; i++) {
        hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
      }
      return `[mock-llm] 근거 스니펫을 바탕으로 답합니다 (prompt-digest ${hash.toString(16)}).`;
    },
  };
}

// Sleep helper that can be overridden in tests to avoid real delays.
function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Real Gemini client. `@google/genai` is imported lazily on first generate().
// On HTTP 429 it retries with exponential backoff, honoring a Retry-After
// header (seconds) when present. `deps.sleep` is injectable for tests.
export function makeGeminiClient(apiKey, deps = {}) {
  const sleep = deps.sleep || defaultSleep;
  const maxRetries = deps.maxRetries ?? 3;
  // `callModel` is injectable so retry logic is unit-testable with no network
  // and no @google/genai installed. Production path imports the SDK lazily.
  const callModel =
    deps.callModel ||
    (async (prompt) => {
      const { GoogleGenAI } = await import('@google/genai');
      const ai = new GoogleGenAI({ apiKey });
      const res = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
      });
      return res.text;
    });

  return {
    kind: 'gemini',
    model: GEMINI_MODEL,
    async generate(prompt) {
      let attempt = 0;
      for (;;) {
        try {
          return await callModel(prompt);
        } catch (err) {
          const status = err && (err.status ?? err.code);
          if (status !== 429 || attempt >= maxRetries) throw err;
          const retryAfter = Number(
            (err.headers && (err.headers['retry-after'] ?? err.headers['Retry-After'])) ??
              err.retryAfter
          );
          const backoffMs = Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter * 1000
            : 2 ** attempt * 1000;
          attempt += 1;
          await sleep(backoffMs);
        }
      }
    },
  };
}

// The single decision point: env-only switch, no code change to flip.
export function makeLlmClient(env = process.env, deps = {}) {
  const apiKey = env && env.GEMINI_API_KEY;
  if (apiKey && String(apiKey).trim() !== '') {
    return makeGeminiClient(apiKey, deps);
  }
  return makeMockClient();
}

export default makeLlmClient;
