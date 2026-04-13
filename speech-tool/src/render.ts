/**
 * Render LaTeX to SVG (via MathJax) then PNG (via resvg-js).
 *
 * MathJax can produce multiple SVG elements for a single expression when
 * line-breaking is enabled or the container is narrow — one SVG per line.
 * This module collects all SVG pieces, measures their heights, and stacks
 * them vertically inside a single white-background wrapper SVG.
 */

import { createRequire } from 'module';
import { writeFileSync } from 'fs';

const require = createRequire(import.meta.url);

const { liteAdaptor }         = require('../node_modules/mathjax-full/cjs/adaptors/liteAdaptor.js');
const { RegisterHTMLHandler } = require('../node_modules/mathjax-full/cjs/handlers/html.js');
const { TeX }                 = require('../node_modules/mathjax-full/cjs/input/tex.js');
const { SVG }                 = require('../node_modules/mathjax-full/cjs/output/svg.js');
const { mathjax }             = require('../node_modules/mathjax-full/cjs/mathjax.js');
const { Resvg }               = require('@resvg/resvg-js');

// Separate MathJax document wired to SVG output
const svgAdaptor = liteAdaptor();
RegisterHTMLHandler(svgAdaptor);
const svgTex = new TeX({ packages: ['base', 'ams', 'boldsymbol', 'physics'] });
const svgOut = new SVG({ fontCache: 'none' });
const svgDoc = mathjax.document('', { InputJax: svgTex, OutputJax: svgOut });

const PX_PER_EX = 8;
const PAD       = 16;
const PIECE_GAP = 6;   // horizontal gap between SVG pieces (mirrors MathJax inline spacing)

interface SvgPiece {
  raw: string;
  wPx: number;
  hPx: number;
}

/** Extract all <svg>…</svg> elements from an innerHTML string, preserving order. */
function extractSvgPieces(html: string): SvgPiece[] {
  // Match each complete <svg …>…</svg> block individually (non-greedy)
  const pieces: SvgPiece[] = [];
  const re = /<svg[\s\S]*?<\/svg>/g;
  let m: RegExpExecArray | null;

  while ((m = re.exec(html)) !== null) {
    const raw = m[0];
    const wMatch = raw.match(/width="([\d.]+)(ex|px|em)"/);
    const hMatch = raw.match(/height="([\d.]+)(ex|px|em)"/);

    const toPixels = (val: string, unit: string): number => {
      const n = parseFloat(val);
      if (unit === 'px') return Math.ceil(n);
      if (unit === 'em') return Math.ceil(n * 16);
      return Math.ceil(n * PX_PER_EX);   // ex
    };

    const wPx = wMatch ? toPixels(wMatch[1], wMatch[2]) : 200;
    const hPx = hMatch ? toPixels(hMatch[1], hMatch[2]) : 80;
    pieces.push({ raw, wPx, hPx });
  }

  if (pieces.length === 0) throw new Error('MathJax produced no SVG output');
  return pieces;
}

/**
 * Render LaTeX to a single composite SVG string.
 * If MathJax produces multiple SVG pieces (line-broken expression), they are
 * stacked vertically with a small gap, all on a white background.
 */
export function latexToSvg(latex: string, display: boolean): string {
  const node   = svgDoc.convert(latex, { display });
  const inner  = svgAdaptor.innerHTML(node);
  const pieces = extractSvgPieces(inner);

  // Pieces flow left-to-right (mirroring MathJax inline CSS layout)
  const totalW = pieces.reduce((sum, p) => sum + p.wPx, 0)
               + (pieces.length - 1) * PIECE_GAP
               + PAD;
  const totalH = Math.max(...pieces.map(p => p.hPx)) + PAD;

  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}">`,
    `  <rect width="${totalW}" height="${totalH}" fill="white"/>`,
  ];

  let xOffset = PAD / 2;
  for (const piece of pieces) {
    // Vertically centre each piece within the tallest piece
    const yOffset = PAD / 2 + Math.round((totalH - PAD - piece.hPx) / 2);
    lines.push(`  <g transform="translate(${xOffset},${yOffset})">`);
    lines.push(`    ${piece.raw}`);
    lines.push(`  </g>`);
    xOffset += piece.wPx + PIECE_GAP;
  }

  lines.push(`</svg>`);
  return lines.join('\n');
}

/** Convert an SVG string to a PNG Buffer. */
export function svgToPng(svg: string): Buffer {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'zoom', value: 2 },   // 2× for retina clarity
    font: { loadSystemFonts: false },
  });
  return Buffer.from(resvg.render().asPng());
}

/** Render LaTeX directly to a PNG file. Returns the SVG string (for debugging). */
export function renderToPng(latex: string, display: boolean, outPath: string): string {
  const svg = latexToSvg(latex, display);
  const png = svgToPng(svg);
  writeFileSync(outPath, png);
  return svg;
}
