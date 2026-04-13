/**
 * Session management for iterative LaTeX accessibility research.
 *
 * A session tracks a single target expression through multiple encoding
 * variants, accumulating speech results and rendering PNGs for visual
 * verification. When complete, it exports a wiki page draft.
 *
 * Sessions live in speech-tool/sessions/<name>/
 *   session.json      – full state
 *   source.png        – screenshot of the original expression (optional)
 *   variant-N.png     – rendered PNG for each variant
 */

import { mkdirSync, copyFileSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'fs';
import { resolve } from 'path';
import { fileURLToPath } from 'url';
import { processExpression, getVersions, type ExprResult } from './engine.js';
import { renderToPng } from './render.js';

const __dir      = fileURLToPath(new URL('.', import.meta.url));
const SESSIONS   = resolve(__dir, '../sessions');

// ─── Types ────────────────────────────────────────────────────────────────────

interface Variant extends ExprResult {
  index:  number;
  render: string;   // filename within session dir, e.g. "variant-1.png"
}

interface SessionData {
  name:     string;
  created:  string;
  versions: string;
  display:  boolean;
  source:   string | null;   // filename of source image, e.g. "source.png"
  best:     number | null;   // 1-based index of winning variant
  variants: Variant[];
}

// ─── Persistence ─────────────────────────────────────────────────────────────

function sessionDir(name: string): string {
  return resolve(SESSIONS, name);
}

function sessionFile(name: string): string {
  return resolve(sessionDir(name), 'session.json');
}

function loadSession(name: string): SessionData {
  const file = sessionFile(name);
  if (!existsSync(file)) {
    throw new Error(`Session "${name}" not found. Create it with: session new ${name}`);
  }
  return JSON.parse(readFileSync(file, 'utf8')) as SessionData;
}

function saveSession(data: SessionData): void {
  writeFileSync(sessionFile(data.name), JSON.stringify(data, null, 2));
}

// ─── Commands ─────────────────────────────────────────────────────────────────

/** Create a new session, optionally copying a source screenshot. */
export function cmdNew(name: string, sourcePath?: string, display = true): void {
  const dir = sessionDir(name);
  if (existsSync(sessionFile(name))) {
    throw new Error(`Session "${name}" already exists. Use "session add" to add variants.`);
  }
  mkdirSync(dir, { recursive: true });

  let source: string | null = null;
  if (sourcePath) {
    const dest = resolve(dir, 'source.png');
    copyFileSync(sourcePath, dest);
    source = 'source.png';
  }

  const data: SessionData = {
    name,
    created: new Date().toISOString(),
    versions: getVersions(),
    display,
    source,
    best: null,
    variants: [],
  };
  saveSession(data);
  console.log(`Session "${name}" created at sessions/${name}/`);
  if (source) console.log(`Source image saved as source.png`);
}

/** Add a LaTeX variant, render it, run speech, append to session. */
export async function cmdAdd(name: string, latex: string): Promise<void> {
  const data  = loadSession(name);
  const index = data.variants.length + 1;
  const dir   = sessionDir(name);

  process.stderr.write(`Processing variant ${index}: ${latex}\n`);

  // Render PNG
  const renderFile = `variant-${index}.png`;
  const renderPath = resolve(dir, renderFile);
  try {
    renderToPng(latex, data.display, renderPath);
  } catch (e: any) {
    process.stderr.write(`  Render warning: ${e.message}\n`);
  }

  // Speech
  const result = await processExpression(latex, data.display);

  data.variants.push({ ...result, index, render: renderFile });
  saveSession(data);

  printComparison(data);
  console.log(`\nRender saved: sessions/${name}/${renderFile}`);
}

/** Remove a variant by 1-based index. */
export function cmdDrop(name: string, index: number): void {
  const data = loadSession(name);
  const i    = data.variants.findIndex(v => v.index === index);
  if (i === -1) throw new Error(`Variant ${index} not found in session "${name}"`);
  data.variants.splice(i, 1);
  // Re-number remaining variants and their render files
  data.variants.forEach((v, pos) => { v.index = pos + 1; });
  if (data.best === index) data.best = null;
  saveSession(data);
  console.log(`Variant ${index} removed.`);
  printComparison(data);
}

/** Mark a variant as the winner. */
export function cmdBest(name: string, index: number): void {
  const data = loadSession(name);
  if (!data.variants.find(v => v.index === index)) {
    throw new Error(`Variant ${index} not found in session "${name}"`);
  }
  data.best = index;
  saveSession(data);
  const winner = data.variants.find(v => v.index === index)!;
  console.log(`\nWinner [${index}]: ${winner.latex}`);
}

/** Print current session state. */
export function cmdShow(name: string): void {
  const data = loadSession(name);
  printComparison(data);
  if (data.best !== null) {
    const w = data.variants.find(v => v.index === data.best)!;
    console.log(`\nBest: [${data.best}]  ${w.latex}`);
  }
}

/** List all sessions. */
export function cmdList(): void {
  if (!existsSync(SESSIONS)) { console.log('No sessions yet.'); return; }
  const names = readdirSync(SESSIONS).filter(n => existsSync(sessionFile(n)));
  if (names.length === 0) { console.log('No sessions yet.'); return; }
  for (const n of names) {
    const d = loadSession(n);
    const best = d.best ? ` ★ variant ${d.best}` : '';
    console.log(`  ${n}  (${d.variants.length} variants${best})`);
  }
}

/** Export a wiki page draft for the session. */
export function cmdSave(name: string, outPath?: string): void {
  const data = loadSession(name);
  const dest = outPath ?? resolve(__dir, '../../wiki', `${titleCase(name)}.md`);

  const lines: string[] = [];
  const title = titleCase(name);

  lines.push(`# ${title}`);
  lines.push('');

  if (data.source) {
    lines.push(`![Source expression](../speech-tool/sessions/${name}/source.png)`);
    lines.push('');
  }

  lines.push(`> Tested with: ${data.versions}`);
  lines.push('');

  if (data.best !== null) {
    const w = data.variants.find(v => v.index === data.best)!;
    lines.push(`## Recommended encoding`);
    lines.push('');
    lines.push(`\`\`\`latex`);
    lines.push(w.latex);
    lines.push(`\`\`\``);
    lines.push('');
    lines.push(`![Rendered](../speech-tool/sessions/${name}/${w.render})`);
    lines.push('');
    lines.push(`| Engine | Speech |`);
    lines.push(`|--------|--------|`);
    lines.push(`| MathJax SRE – ClearSpeak Auto | ${w.sre_clearspeak_auto} |`);
    lines.push(`| MathJax SRE – MathSpeak Verbose | ${w.sre_mathspeak_verbose} |`);
    lines.push(`| MathCAT – ClearSpeak Verbose | ${w.mathcat_clearspeak_verbose} |`);
    lines.push(`| MathCAT – SimpleSpeak Medium | ${w.mathcat_simplespeak_medium} |`);
    lines.push('');
  }

  lines.push(`## All variants compared`);
  lines.push('');

  const engines: Array<{ label: string; key: keyof Variant }> = [
    { label: 'MathJax SRE – ClearSpeak Auto',          key: 'sre_clearspeak_auto'        },
    { label: 'MathJax SRE – MathSpeak Verbose',        key: 'sre_mathspeak_verbose'      },
    { label: 'MathCAT – ClearSpeak Verbose (Blindness)', key: 'mathcat_clearspeak_verbose' },
    { label: 'MathCAT – SimpleSpeak Medium (Blindness)', key: 'mathcat_simplespeak_medium' },
  ];

  // Variants table header
  const headers = ['Engine', ...data.variants.map(v =>
    (v.index === data.best ? '★ ' : '') + `\`${v.latex}\``
  )];
  lines.push(`| ${headers.join(' | ')} |`);
  lines.push(`| ${headers.map(() => '---').join(' | ')} |`);

  for (const engine of engines) {
    const cells = [engine.label, ...data.variants.map(v => String(v[engine.key]))];
    lines.push(`| ${cells.join(' | ')} |`);
  }
  lines.push('');

  // Render thumbnails
  lines.push(`### Renders`);
  lines.push('');
  for (const v of data.variants) {
    const star = v.index === data.best ? ' ★' : '';
    lines.push(`**[${v.index}]${star}** \`${v.latex}\``);
    lines.push('');
    lines.push(`![variant ${v.index}](../speech-tool/sessions/${name}/${v.render})`);
    lines.push('');
  }

  writeFileSync(dest, lines.join('\n'));
  console.log(`Wiki draft saved to: ${dest}`);
}

// ─── Display helpers ──────────────────────────────────────────────────────────

const ENGINES: Array<{ label: string; key: keyof Variant }> = [
  { label: 'MathJax SRE – ClearSpeak Auto',            key: 'sre_clearspeak_auto'        },
  { label: 'MathJax SRE – MathSpeak Verbose',          key: 'sre_mathspeak_verbose'      },
  { label: 'MathCAT – ClearSpeak Verbose (Blindness)', key: 'mathcat_clearspeak_verbose' },
  { label: 'MathCAT – SimpleSpeak Medium (Blindness)', key: 'mathcat_simplespeak_medium' },
];

function printComparison(data: SessionData): void {
  if (data.variants.length === 0) { console.log('No variants yet.'); return; }

  console.log('\nVariants:');
  for (const v of data.variants) {
    const star = v.index === data.best ? ' ★' : '';
    console.log(`  [${v.index}]${star}  ${v.latex}`);
  }
  console.log();

  for (const engine of ENGINES) {
    console.log(`${engine.label}:`);
    for (const v of data.variants) {
      const star = v.index === data.best ? ' ★' : '';
      console.log(`  [${v.index}]${star}  "${v[engine.key]}"`);
    }
    console.log();
  }
}

function titleCase(s: string): string {
  return s.replace(/(^|-|_)(\w)/g, (_, sep, ch) => (sep ? ' ' : '') + ch.toUpperCase());
}
