#!/usr/bin/env node
// Slack Socket Mode bot. Listens for app_mention, answers with the SAME pipeline
// the CLI uses, and replies in-thread. Run with both tokens in the environment:
//
//   SLACK_BOT_TOKEN=xoxb-...  SLACK_APP_TOKEN=xapp-...  node bot.js
//
// The answer logic lives in src/slack-handler.js and is unit-tested with a fake
// client, so this file only does I/O wiring. @slack/bolt is imported lazily so
// the rest of the project (and its tests) never require the Slack SDK.

import { loadRecords } from './src/parsers.js';
import { handleMention } from './src/slack-handler.js';

async function main() {
  const botToken = process.env.SLACK_BOT_TOKEN;
  const appToken = process.env.SLACK_APP_TOKEN;
  if (!botToken || !appToken) {
    console.error('Error: set SLACK_BOT_TOKEN and SLACK_APP_TOKEN (see .env.example).');
    process.exit(2);
  }

  const logsDir = process.env.KB_LOGS_DIR || './fixtures';
  const records = loadRecords(logsDir);

  const { App } = await import('@slack/bolt');
  const app = new App({ token: botToken, appToken, socketMode: true });

  // Cache our own user id so the handler can ignore the bot's own messages.
  const auth = await app.client.auth.test({ token: botToken });
  const botUserId = auth.user_id;

  app.event('app_mention', async ({ event, say }) => {
    await handleMention({ event, say, botUserId, records });
  });

  await app.start();
  console.log('⚡️ Knowledge Bot is running (Socket Mode).');
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
