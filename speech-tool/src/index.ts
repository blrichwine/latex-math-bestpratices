#!/usr/bin/env node
/**
 * speech-tool — LaTeX accessibility research CLI
 *
 * Single / compare mode (ad-hoc):
 *   speech-tool [--inline] [--json] <latex>
 *   speech-tool [--inline] [--json] <latex> <latex> ...
 *   speech-tool [--inline] [--json] --file <path>
 *
 * Session mode (iterative research):
 *   speech-tool session new <name> [--source <img>] [--inline]
 *   speech-tool session add <name> <latex>
 *   speech-tool session drop <name> <n>
 *   speech-tool session best <name> <n>
 *   speech-tool session show <name>
 *   speech-tool session list
 *   speech-tool session save <name> [--output <path>]
 */

import { readFileSync } from 'fs';
import { processExpression, getVersions, type ExprResult } from './engine.js';
import { cmdNew, cmdAdd, cmdDrop, cmdBest, cmdShow, cmdList, cmdSave } from './session.js';

// ─── Output formatters ────────────────────────────────────────────────────────

const HR = '─'.repeat(70);

function printSingle(r: ExprResult): void {
  console.log(`\nLaTeX:  ${r.latex}`);
  if (r.mathml) console.log(`MathML: ${r.mathml.replace(/\n\s*/g, ' ').trim()}`);
  console.log();
  console.log(HR);
  console.log(`MathJax SRE – ClearSpeak Auto:\n  "${r.sre_clearspeak_auto}"`);
  console.log(`MathJax SRE – MathSpeak Verbose:\n  "${r.sre_mathspeak_verbose}"`);
  console.log(HR);
  console.log(`MathCAT – ClearSpeak Verbose (Blindness):\n  "${r.mathcat_clearspeak_verbose}"`);
  console.log(`MathCAT – SimpleSpeak Medium  (Blindness):\n  "${r.mathcat_simplespeak_medium}"`);
  console.log();
}

function printCompare(results: ExprResult[]): void {
  console.log('\nVariants:');
  results.forEach((r, i) => console.log(`  [${i + 1}]  ${r.latex}`));
  console.log();

  const engines: Array<{ label: string; key: keyof ExprResult }> = [
    { label: 'MathJax SRE – ClearSpeak Auto',            key: 'sre_clearspeak_auto'        },
    { label: 'MathJax SRE – MathSpeak Verbose',          key: 'sre_mathspeak_verbose'      },
    { label: 'MathCAT – ClearSpeak Verbose (Blindness)', key: 'mathcat_clearspeak_verbose' },
    { label: 'MathCAT – SimpleSpeak Medium (Blindness)', key: 'mathcat_simplespeak_medium' },
  ];

  for (const engine of engines) {
    console.log(`${engine.label}:`);
    results.forEach((r, i) => console.log(`  [${i + 1}]  "${r[engine.key]}"`));
    console.log();
  }
}

// ─── Ad-hoc mode ──────────────────────────────────────────────────────────────

function printUsage(): void {
  console.error(`Usage:
  Single / compare:
    speech-tool [--inline] [--json] <latex>
    speech-tool [--inline] [--json] <latex> <latex> ...
    speech-tool [--inline] [--json] --file <path>

  Session (iterative research with image rendering):
    speech-tool session new  <name> [--source <img>] [--inline]
    speech-tool session add  <name> <latex>
    speech-tool session drop <name> <n>
    speech-tool session best <name> <n>
    speech-tool session show <name>
    speech-tool session list
    speech-tool session save <name> [--output <path>]

Environment:
  MATHCAT_CLI        path to mathcat-cli binary
  MATHCAT_RULES_DIR  path to MathCAT Rules/ directory
`);
}

async function runAdHoc(argv: string[]): Promise<void> {
  let display    = true;
  let jsonOutput = false;
  let filePath: string | null = null;
  const positional: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--inline')                    display = false;
    else if (arg === '--json')                 jsonOutput = true;
    else if (arg === '--file' || arg === '-f') filePath = argv[++i];
    else if (arg === '--help' || arg === '-h') { printUsage(); process.exit(0); }
    else positional.push(arg);
  }

  let expressions: string[] = positional;
  if (filePath) {
    const lines = readFileSync(filePath, 'utf8').split('\n');
    const fileExprs = lines.map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('#'));
    expressions = [...fileExprs, ...positional];
  }

  if (expressions.length === 0) { printUsage(); process.exit(1); }

  process.stderr.write(`Versions: ${getVersions()}\n\n`);

  const results: ExprResult[] = [];
  for (const latex of expressions) {
    results.push(await processExpression(latex, display));
  }

  if (jsonOutput) {
    console.log(JSON.stringify(results.length === 1 ? results[0] : results, null, 2));
    return;
  }

  results.length === 1 ? printSingle(results[0]) : printCompare(results);
}

// ─── Session mode ─────────────────────────────────────────────────────────────

async function runSession(argv: string[]): Promise<void> {
  const sub = argv[0];

  if (!sub || sub === '--help' || sub === '-h') {
    printUsage(); process.exit(sub ? 0 : 1);
  }

  process.stderr.write(`Versions: ${getVersions()}\n\n`);

  switch (sub) {
    case 'new': {
      const name = argv[1];
      if (!name) { console.error('Usage: session new <name> [--source <img>] [--inline]'); process.exit(1); }
      let source: string | undefined;
      let display = true;
      for (let i = 2; i < argv.length; i++) {
        if (argv[i] === '--source') source = argv[++i];
        if (argv[i] === '--inline') display = false;
      }
      cmdNew(name, source, display);
      break;
    }
    case 'add': {
      const [, name, ...rest] = argv;
      if (!name || rest.length === 0) { console.error('Usage: session add <name> <latex>'); process.exit(1); }
      await cmdAdd(name, rest.join(' '));
      break;
    }
    case 'drop': {
      const [, name, nStr] = argv;
      if (!name || !nStr) { console.error('Usage: session drop <name> <n>'); process.exit(1); }
      cmdDrop(name, parseInt(nStr, 10));
      break;
    }
    case 'best': {
      const [, name, nStr] = argv;
      if (!name || !nStr) { console.error('Usage: session best <name> <n>'); process.exit(1); }
      cmdBest(name, parseInt(nStr, 10));
      break;
    }
    case 'show': {
      const name = argv[1];
      if (!name) { console.error('Usage: session show <name>'); process.exit(1); }
      cmdShow(name);
      break;
    }
    case 'list':
      cmdList();
      break;
    case 'save': {
      const name = argv[1];
      if (!name) { console.error('Usage: session save <name> [--output <path>]'); process.exit(1); }
      const outIdx = argv.indexOf('--output');
      const out = outIdx !== -1 ? argv[outIdx + 1] : undefined;
      cmdSave(name, out);
      break;
    }
    default:
      console.error(`Unknown session subcommand: ${sub}`);
      printUsage();
      process.exit(1);
  }
}

// ─── Entry point ─────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
if (args[0] === 'session') {
  runSession(args.slice(1)).catch(e => { console.error(e.message ?? e); process.exit(1); });
} else {
  runAdHoc(args).catch(e => { console.error(e.message ?? e); process.exit(1); });
}
