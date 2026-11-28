#!/usr/bin/env node
/**
 * Removes redundant `dark:` variants of token-based utilities.
 *
 * `text-[var(--text-1)]` already adapts per theme, so a sibling
 * `dark:text-[var(--text-1)]` in the same class list is dead weight.
 * Only strips `dark:X` when the exact same `X` (incl. hover:/focus: prefix)
 * already exists in the SAME quoted class string. Never touches classes
 * containing ${...} template expressions or non-var utilities.
 *
 * Usage: node scripts/dedupe-dark-vars.mjs [--dry]
 */
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOTS = ['app', 'components'];
const DRY = process.argv.includes('--dry');
const UTILITY = '(?:text|bg|border|divide|placeholder|ring|outline|from|via|to|accent|caret|decoration|shadow|stroke|fill)(?:-[a-z-]+)?-\\[var\\(--[a-zA-Z0-9-]+\\)\\]';
const DARK_TOKEN = new RegExp(`^dark:((?:hover:|focus:|focus-visible:|focus-within:|active:|disabled:)?${UTILITY})$`);

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (p.endsWith('.tsx')) yield p;
  }
}

let filesChanged = 0, tokensRemoved = 0;
for (const root of ROOTS) {
  for (const file of walk(root)) {
    const src = readFileSync(file, 'utf8');
    let changed = false;
    // Match quoted class strings: "..." or `...` or '...'
    const out = src.replace(/(["'`])([^"'`]*\b(?:text|bg|border|divide|placeholder)-\[var\([^)]*\)\][^"'`]*)\1/g,
      (whole, quote, body) => {
        if (body.includes('${')) return whole;
        const tokens = body.split(/\s+/).filter(Boolean);
        const plain = new Set(tokens.filter((t) => !t.startsWith('dark:')));
        const kept = tokens.filter((t) => {
          const m = t.match(DARK_TOKEN);
          if (m && plain.has(m[1])) { changed = true; tokensRemoved++; return false; }
          return true;
        });
        if (kept.length === tokens.length) return whole;
        changed = true;
        return quote + kept.join(' ') + quote;
      });
    if (changed && out !== src) {
      filesChanged++;
      if (!DRY) writeFileSync(file, out);
      console.log(`${DRY ? '[dry] ' : ''}${relative(process.cwd(), file)}`);
    }
  }
}
console.log(`\n${DRY ? 'Would change' : 'Changed'} ${filesChanged} file(s), removed ${tokensRemoved} redundant dark: token(s).`);
