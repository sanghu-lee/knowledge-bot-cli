// Pure Slack mention handler, extracted from the Slack SDK so it is unit-tested
// with a fake `say` and needs no tokens / no @slack SDK at test time. bot.js
// wires this into a real Socket Mode app.

import { ask } from './pipeline.js';

// Strip a leading <@BOTID> mention and surrounding whitespace from the text.
export function extractQuestion(text, botUserId) {
  let q = String(text ?? '');
  if (botUserId) {
    q = q.replace(new RegExp(`<@${botUserId}>`, 'g'), ' ');
  }
  return q.replace(/\s+/g, ' ').trim();
}

/**
 * Handle an app_mention event: ignore the bot's own messages, extract the
 * question, run the same answer pipeline, and reply in the same thread.
 *
 * @param {object} args
 * @param {object} args.event       Slack event ({ user, text, ts, thread_ts })
 * @param {Function} args.say       async ({text, thread_ts}) => void
 * @param {string} args.botUserId   the bot's own user id (to ignore self)
 * @param {Array} args.records      normalized records to answer from
 * @param {object} [args.deps]      pipeline deps (e.g. { llm } / { env })
 * @returns {Promise<boolean>} true if a reply was posted, false if ignored
 */
export async function handleMention({ event, say, botUserId, records, deps = {} }) {
  if (!event || (botUserId && event.user === botUserId)) return false;

  const question = extractQuestion(event.text, botUserId);
  if (question === '') return false;

  const { text } = await ask(question, records, deps);
  // Reply in-thread: use the existing thread, else start one off this message.
  await say({ text, thread_ts: event.thread_ts || event.ts });
  return true;
}

export default handleMention;
