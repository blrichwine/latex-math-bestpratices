# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Purpose

A toolkit for researching and documenting LaTeX math accessibility best practices. The CLI tool takes a LaTeX expression and returns spoken English from four screen-reader engine/style combinations, enabling systematic comparison of LaTeX encodings.

## Project Structure

```
mathcat-cli/          # Rust binary: MathML → MathCAT speech (2 styles)
speech-tool/          # Node.js/TS CLI: LaTeX → MathML + all 4 speech outputs
wiki/                 # Obsidian vault of best-practice pages
```

## Commands

### speech-tool (primary tool)

```bash
cd speech-tool

# ── Ad-hoc mode ──────────────────────────────────────────────
# Single expression
node --loader ts-node/esm src/index.ts '\frac{x+1}{x-1}'

# Compare multiple variants (grouped by engine)
node --loader ts-node/esm src/index.ts '\frac{1}{2}' '{1 \over 2}' '1/2'

# Read variants from a file (one expression per line; # = comment)
node --loader ts-node/esm src/index.ts --file variants.txt

# Inline math / JSON output
node --loader ts-node/esm src/index.ts --inline 'x^2'
node --loader ts-node/esm src/index.ts --json '\frac{1}{2}' '{1 \over 2}'

# ── Session mode (iterative research with PNG rendering) ──────
# Create a session (optionally attach a source screenshot)
node --loader ts-node/esm src/index.ts session new fractions --source /tmp/screenshot.png

# Add a variant — renders PNG, runs all 4 engines, prints running comparison
node --loader ts-node/esm src/index.ts session add fractions '\frac{1}{2}'
node --loader ts-node/esm src/index.ts session add fractions '{1 \over 2}'

# Review session / drop a variant / mark winner
node --loader ts-node/esm src/index.ts session show fractions
node --loader ts-node/esm src/index.ts session drop fractions 2
node --loader ts-node/esm src/index.ts session best fractions 1

# Export wiki draft to wiki/<Name>.md
node --loader ts-node/esm src/index.ts session save fractions

# List all sessions
node --loader ts-node/esm src/index.ts session list
```

### extract-images (PDF image extraction)

Extracts embedded bitmap images from PDF pages — use this to pull math expression images out of a textbook PDF before starting a research session.

```bash
cd speech-tool

# Extract all images from pages 3–7 (output dir: <pdf-basename>-images/)
node --loader ts-node/esm src/extract-images.ts textbook.pdf 3-7

# Single page
node --loader ts-node/esm src/extract-images.ts textbook.pdf 5

# Non-contiguous pages/ranges, custom output directory
node --loader ts-node/esm src/extract-images.ts textbook.pdf 3,5,8-10 --out my-images/
```

Output filenames: `page-003-img-001.png`, `page-003-img-002.png`, …

Requires `pdfimages` from poppler-utils (`sudo apt install poppler-utils`).

> Note: this extracts **embedded bitmap image objects**. PDFs generated from LaTeX (e.g. OpenStax) use vector math — those pages will show "no images found". For vector PDFs, rasterise the page first with `pdftoppm -png -r 150 input.pdf out/page -f 3 -l 7`.

The extracted images can then be passed to `session new --source` as the ground-truth reference for a research session.

### mathcat-cli (Rust binary)

```bash
cd mathcat-cli

# Build
source $HOME/.cargo/env
cargo build

# Test directly (accepts MathML on stdin, outputs JSON)
echo '<math xmlns="http://www.w3.org/1998/Math/MathML"><mfrac><mn>1</mn><mn>2</mn></mfrac></math>' \
  | MATHCAT_RULES_DIR=vendor/MathCAT/Rules ./target/debug/mathcat-cli
```

## Setup

On a fresh clone:

```bash
# 1. Fetch MathCAT Rules (needed by mathcat-cli at runtime)
cd mathcat-cli
git clone --depth=1 --filter=blob:none --sparse https://github.com/daisy/MathCAT.git vendor/MathCAT
cd vendor/MathCAT && git sparse-checkout set Rules

# 2. Build the Rust binary
source $HOME/.cargo/env && cargo build

# 3. Install Node.js dependencies
cd ../../speech-tool && npm install
```

## Architecture

### LaTeX → MathML

`mathjax-full` (v4 beta) handles conversion in `speech-tool/src/index.ts`:
- `liteAdaptor` + `RegisterHTMLHandler` sets up a DOM-less environment
- `TeX` input jax with `base`, `ams`, `boldsymbol`, `physics` packages
- `SerializedMmlVisitor` serializes the MathML tree to a string
- The MathML produced matches what MathJax generates on the web

### SRE Speech (MathJax's bundled engine)

`mathjax-full/cjs/a11y/sre.js` re-exports the Speech Rule Engine. Two calls:
- `setupEngine({ domain: 'clearspeak', style: 'default' })` → ClearSpeak Auto
- `setupEngine({ domain: 'mathspeak', style: 'verbose' })` → MathSpeak Verbose

SRE is a singleton — always `await sreReady()` after `setupEngine` before calling `toSpeech`.

Note: `mathjax-full@4.0.0-beta.7` requires `speech-rule-engine@4.1.0-beta.11` (not the stable 4.1.x — the stable release lacks the `cjs/` directory structure that mathjax-full imports from).

### MathCAT Speech (Rust)

`mathcat-cli` is a Rust binary wrapping the `mathcat` crate. It:
- Reads MathML from stdin
- Runs it twice: `SpeechStyle=ClearSpeak/Verbosity=Verbose` and `SpeechStyle=SimpleSpeak/Verbosity=Medium`, both with `Impairment=Blindness`
- Outputs `{ "clearspeak_verbose": "...", "simplespeak_medium": "..." }` as JSON

`speech-tool` spawns it as a subprocess. The binary path defaults to `../mathcat-cli/target/debug/mathcat-cli` (override with `MATHCAT_CLI` env var). The Rules directory defaults to `../mathcat-cli/vendor/MathCAT/Rules` (override with `MATHCAT_RULES_DIR`).

## Wiki

`wiki/` is an Obsidian vault. Each `.md` file covers one topic category. Pages use Obsidian-style wiki links: `[[Page Name]]`. The vault opens directly in Obsidian.

Page structure (follow the pattern in [[Physical Units Encoding]]):
1. Brief explanation of why the encoding matters for accessibility
2. Encoding rules (bulleted)
3. ✓/✗ examples grouped by subcategory
