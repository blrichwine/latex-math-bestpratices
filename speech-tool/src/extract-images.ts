#!/usr/bin/env node
/**
 * extract-images — extract embedded image objects from PDF pages
 *
 * Usage:
 *   extract-images <pdf> <pages> [--out <dir>]
 *
 * Page range syntax:
 *   5          single page
 *   3-7        inclusive range
 *   3,5,8-10   comma-separated pages and ranges
 *
 * Output filenames:
 *   page-003-img-001.png, page-003-img-002.png, page-004-img-001.png, …
 *
 * Requires: pdfimages (poppler-utils)
 *   sudo apt install poppler-utils   # Debian/Ubuntu
 *   brew install poppler             # macOS
 */

import { spawnSync }                    from 'child_process';
import { mkdirSync, readdirSync,
         renameSync, existsSync }       from 'fs';
import { resolve, basename, extname,
         join }                         from 'path';

// ─── Page range parsing ───────────────────────────────────────────────────────

/** Parse a page spec like "3", "3-7", or "3,5,8-10" into sorted unique page numbers. */
function parsePages(spec: string): number[] {
  const pages = new Set<number>();
  for (const part of spec.split(',')) {
    const trimmed = part.trim();
    const range   = trimmed.match(/^(\d+)-(\d+)$/);
    if (range) {
      const lo = parseInt(range[1], 10);
      const hi = parseInt(range[2], 10);
      if (lo > hi) throw new Error(`Invalid range "${trimmed}": start > end`);
      for (let p = lo; p <= hi; p++) pages.add(p);
    } else if (/^\d+$/.test(trimmed)) {
      pages.add(parseInt(trimmed, 10));
    } else {
      throw new Error(`Cannot parse page spec "${trimmed}"`);
    }
  }
  if (pages.size === 0) throw new Error('No pages specified');
  return [...pages].sort((a, b) => a - b);
}

/** Split a sorted list of pages into contiguous runs, e.g. [3,4,5,8,9] → [[3,5],[8,9]]. */
function contiguousRuns(pages: number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let start = pages[0], end = pages[0];
  for (let i = 1; i < pages.length; i++) {
    if (pages[i] === end + 1) {
      end = pages[i];
    } else {
      runs.push([start, end]);
      start = end = pages[i];
    }
  }
  runs.push([start, end]);
  return runs;
}

// ─── pdfimages wrapper ────────────────────────────────────────────────────────

function checkPdfimages(): void {
  const result = spawnSync('pdfimages', ['-v'], { encoding: 'utf8' });
  if (result.error) {
    console.error('Error: pdfimages not found.');
    console.error('  Ubuntu/Debian: sudo apt install poppler-utils');
    console.error('  macOS:         brew install poppler');
    process.exit(1);
  }
}

/**
 * Run pdfimages for one contiguous page range, writing PNGs to a temp prefix.
 * Returns the temp prefix used so we can find and rename the files.
 */
function runPdfimages(pdf: string, firstPage: number, lastPage: number, tmpPrefix: string): void {
  const args = [
    '-png',       // output as PNG
    '-p',         // include page number in filename
    '-f', String(firstPage),
    '-l', String(lastPage),
    pdf,
    tmpPrefix,
  ];
  const result = spawnSync('pdfimages', args, { encoding: 'utf8' });
  if (result.error) throw new Error(`pdfimages failed: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`pdfimages exited ${result.status}: ${result.stderr}`);
  }
}

// ─── File renaming ────────────────────────────────────────────────────────────

/**
 * pdfimages -p produces files like "prefix-PPP-NNN.png".
 * Rename them to "page-PPP-img-NNN.png" with 1-based image numbering per page,
 * deposited directly into outDir.
 */
function renameOutputs(tmpDir: string, tmpBase: string, outDir: string, allowedPages: Set<number>): string[] {
  // Pattern: <tmpBase>-<page>-<seq>.<ext>
  // e.g. "tmp-003-000.png"
  const prefix   = tmpBase + '-';
  const entries  = readdirSync(tmpDir).filter(f => f.startsWith(basename(prefix)));

  // Group by page number
  const byPage = new Map<number, string[]>();
  for (const entry of entries) {
    const rest  = entry.slice(basename(prefix).length);          // "003-000.png"
    const parts = rest.match(/^(\d+)-(\d+)(\.\w+)$/);
    if (!parts) continue;
    const page = parseInt(parts[1], 10);
    if (!allowedPages.has(page)) continue;                        // skip unrequested pages
    if (!byPage.has(page)) byPage.set(page, []);
    byPage.get(page)!.push(entry);
  }

  const saved: string[] = [];
  for (const [page, files] of [...byPage.entries()].sort((a, b) => a[0] - b[0])) {
    const pageStr = String(page).padStart(3, '0');
    files.sort();   // ensure stable ordering
    files.forEach((file, idx) => {
      const imgNum  = String(idx + 1).padStart(3, '0');   // 1-based
      const ext     = extname(file);
      const newName = `page-${pageStr}-img-${imgNum}${ext}`;
      const src     = join(tmpDir, file);
      const dst     = join(outDir, newName);
      renameSync(src, dst);
      saved.push(newName);
    });
  }
  return saved;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

function usage(): void {
  console.error(`Usage: extract-images <pdf> <pages> [--out <dir>]

  <pdf>     path to PDF file
  <pages>   page spec: "5", "3-7", or "3,5,8-10"
  --out     output directory (default: <pdf-basename>-images/)

Requires pdfimages (poppler-utils).
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  let pdfPath: string | undefined;
  let pageSpec: string | undefined;
  let outDir: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' || args[i] === '-o') { outDir = args[++i]; }
    else if (args[i] === '--help' || args[i] === '-h') { usage(); process.exit(0); }
    else if (!pdfPath)   pdfPath   = args[i];
    else if (!pageSpec)  pageSpec  = args[i];
  }

  if (!pdfPath || !pageSpec) { usage(); process.exit(1); }

  checkPdfimages();

  const pdfAbs = resolve(pdfPath);
  if (!existsSync(pdfAbs)) {
    console.error(`Error: file not found: ${pdfAbs}`);
    process.exit(1);
  }

  let pages: number[];
  try {
    pages = parsePages(pageSpec);
  } catch (e: any) {
    console.error(`Error: ${e.message}`); process.exit(1);
  }

  const pdfBase  = basename(pdfAbs, extname(pdfAbs));
  const finalOut = resolve(outDir ?? `${pdfBase}-images`);
  mkdirSync(finalOut, { recursive: true });

  const allowedPages = new Set(pages);
  const runs         = contiguousRuns(pages);

  console.log(`PDF:    ${pdfAbs}`);
  console.log(`Pages:  ${pageSpec} (${pages.length} page${pages.length > 1 ? 's' : ''})`);
  console.log(`Output: ${finalOut}`);
  console.log();

  const allSaved: string[] = [];

  for (const [first, last] of runs) {
    // Use a temp prefix inside the output dir so pdfimages writes there directly
    const tmpBase   = join(finalOut, `_tmp-${first}-${last}`);
    try {
      runPdfimages(pdfAbs, first, last, tmpBase);
      const saved = renameOutputs(finalOut, tmpBase, finalOut, allowedPages);
      allSaved.push(...saved);
    } finally {
      // Remove any leftover tmp files (pages in range but not in allowedPages)
      const { unlinkSync } = await import('fs');
      readdirSync(finalOut)
        .filter(f => f.startsWith(`_tmp-${first}-${last}-`))
        .forEach(f => { try { unlinkSync(join(finalOut, f)); } catch {} });
    }
  }

  if (allSaved.length === 0) {
    console.log('No images found on the specified pages.');
    console.log('Note: this tool extracts embedded bitmap images.');
    console.log('If the PDF uses vector math (e.g. LaTeX-generated), pages may contain no image objects.');
  } else {
    allSaved.forEach(f => console.log(`  ${f}`));
    console.log(`\n${allSaved.length} image${allSaved.length > 1 ? 's' : ''} extracted.`);
  }
}

main().catch(e => { console.error(e.message ?? e); process.exit(1); });
