#!/usr/bin/env node
// Knowledge Bot CLI entrypoint.
//
//   node cli.js --logs ./fixtures --ask "내가 X를 어떻게 구현했지?"
//
// Flags:
//   --logs <dir>      directory of .jsonl logs (default ./fixtures)
//   --ask "<q>"       the question to answer (required unless --debug-parse)
//   --source <name>   force a single parser (claude|codex); else auto-detect
//   --top <n>         number of supporting snippets to retrieve (default 5)
//   --debug-parse     print normalized records as JSON and exit (no search/LLM)
//
// LLM is chosen by env only: GEMINI_API_KEY set => Gemini, else deterministic mock.

import { loadRecords } from './src/parsers.js';
import { ask } from './src/pipeline.js';

function parseArgs(argv) {
  const args = { logs: './fixtures', ask: null, source: null, top: 5, debugParse: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '--logs': args.logs = argv[++i]; break;
      case '--ask': args.ask = argv[++i]; break;
      case '--source': args.source = argv[++i]; break;
      case '--top': args.top = Number(argv[++i]); break;
      case '--debug-parse': args.debugParse = true; break;
      case '--help':
      case '-h': args.help = true; break;
      default:
        throw new Error(`Unknown argument: ${a}`);
    }
  }
  return args;
}

const USAGE = `Usage:
  node cli.js --logs <dir> --ask "<question>" [--source claude|codex] [--top <n>]
  node cli.js --logs <dir> --debug-parse`;

export async function main(argv = process.argv.slice(2), env = process.env) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(USAGE);
    return 0;
  }

  // loadRecords throws a clear error on an unknown --source.
  const records = loadRecords(args.logs, { source: args.source });

  if (args.debugParse) {
    console.log(JSON.stringify(records, null, 2));
    return 0;
  }

  if (!args.ask || args.ask.trim() === '') {
    console.error('Error: --ask "<question>" is required.\n');
    console.error(USAGE);
    return 2;
  }

  const { text } = await ask(args.ask, records, { env, topN: args.top });
  console.log(text);
  return 0;
}

// Run only when invoked directly (not when imported by a test).
import { fileURLToPath } from 'node:url';
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main()
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error(`Error: ${err.message}`);
      process.exit(1);
    });
}
