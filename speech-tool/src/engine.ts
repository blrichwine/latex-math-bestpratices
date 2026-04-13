/**
 * Core engine: LaTeX → MathML, SRE speech, MathCAT speech, version info.
 */

import { createRequire } from 'module';
import { spawnSync } from 'child_process';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);

// ─── MathJax setup ───────────────────────────────────────────────────────────

const { liteAdaptor }          = require('../node_modules/mathjax-full/cjs/adaptors/liteAdaptor.js');
const { RegisterHTMLHandler }  = require('../node_modules/mathjax-full/cjs/handlers/html.js');
const { TeX }                  = require('../node_modules/mathjax-full/cjs/input/tex.js');
const { mathjax }              = require('../node_modules/mathjax-full/cjs/mathjax.js');
const { SerializedMmlVisitor } = require('../node_modules/mathjax-full/cjs/core/MmlTree/SerializedMmlVisitor.js');
export const { Sre }           = require('../node_modules/mathjax-full/cjs/a11y/sre.js');

const adaptor   = liteAdaptor();
RegisterHTMLHandler(adaptor);

const tex     = new TeX({ packages: ['base', 'ams', 'boldsymbol', 'physics'] });
const mjDoc   = mathjax.document('', { InputJax: tex });
const visitor = new SerializedMmlVisitor();

export function latexToMathml(latex: string, display: boolean): string {
  const node = mjDoc.convert(latex, { display });
  return visitor.visitTree(node, mjDoc);
}

// ─── SRE speech ──────────────────────────────────────────────────────────────

export async function getSreSpeech(mathml: string, domain: string, style: string): Promise<string> {
  await Sre.setupEngine({ domain, style, locale: 'en', markup: 'none' });
  await Sre.sreReady();
  return Sre.toSpeech(mathml);
}

// ─── MathCAT speech ───────────────────────────────────────────────────────────

const __dir = fileURLToPath(new URL('.', import.meta.url));

export function getMathcatSpeech(mathml: string): { clearspeak_verbose: string; simplespeak_medium: string } {
  const defaultCli = resolve(__dir, '../../mathcat-cli/target/debug/mathcat-cli');
  const cli = process.env.MATHCAT_CLI ?? defaultCli;

  const env: NodeJS.ProcessEnv = { ...process.env };
  if (!env.MATHCAT_RULES_DIR) {
    env.MATHCAT_RULES_DIR = resolve(__dir, '../../mathcat-cli/vendor/MathCAT/Rules');
  }

  const result = spawnSync(cli, [], { input: mathml, encoding: 'utf8', env });
  if (result.error || result.status !== 0) {
    const msg = result.error?.message ?? result.stderr ?? 'unknown error';
    throw new Error(`mathcat-cli failed: ${msg}`);
  }
  return JSON.parse(result.stdout);
}

// ─── Versions ────────────────────────────────────────────────────────────────

export function getVersions(): string {
  const mjVer  = JSON.parse(readFileSync(resolve(__dir, '../node_modules/mathjax-full/package.json'), 'utf8')).version as string;
  const sreVer = JSON.parse(readFileSync(resolve(__dir, '../node_modules/speech-rule-engine/package.json'), 'utf8')).version as string;
  const lock   = readFileSync(resolve(__dir, '../../mathcat-cli/Cargo.lock'), 'utf8');
  const match  = lock.match(/name = "mathcat"\nversion = "([^"]+)"/);
  const mcVer  = match ? match[1] : 'unknown';
  return `MathJax ${mjVer}  ·  SRE ${sreVer}  ·  MathCAT ${mcVer}`;
}

// ─── Per-expression processing ───────────────────────────────────────────────

export interface ExprResult {
  latex: string;
  mathml: string | null;
  sre_clearspeak_auto:        string;
  sre_mathspeak_verbose:      string;
  mathcat_clearspeak_verbose: string;
  mathcat_simplespeak_medium: string;
}

export async function processExpression(latex: string, display: boolean): Promise<ExprResult> {
  const errResult = (mathml: string | null, msg: string): ExprResult => ({
    latex, mathml,
    sre_clearspeak_auto: msg, sre_mathspeak_verbose: msg,
    mathcat_clearspeak_verbose: msg, mathcat_simplespeak_medium: msg,
  });

  let mathml: string;
  try {
    mathml = latexToMathml(latex, display);
  } catch (e: any) {
    return errResult(null, `[LaTeX error: ${e.message}]`);
  }

  const csAuto    = await getSreSpeech(mathml, 'clearspeak', 'default').catch(e => `[SRE error: ${e.message}]`);
  const msVerbose = await getSreSpeech(mathml, 'mathspeak',  'verbose').catch(e => `[SRE error: ${e.message}]`);

  let mcCs = '', mcSs = '';
  try {
    const mc = getMathcatSpeech(mathml);
    mcCs = mc.clearspeak_verbose;
    mcSs = mc.simplespeak_medium;
  } catch (e: any) {
    mcCs = mcSs = `[MathCAT error: ${e.message}]`;
  }

  return {
    latex, mathml,
    sre_clearspeak_auto: csAuto,
    sre_mathspeak_verbose: msVerbose,
    mathcat_clearspeak_verbose: mcCs,
    mathcat_simplespeak_medium: mcSs,
  };
}
