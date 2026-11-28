#!/usr/bin/env node
/**
 * Theme guard: warns when new hardcoded hex colors appear in Tailwind
 * arbitrary-value classes inside .tsx files. Semantic/status/brand colors
 * are allowed via the allowlist below — extend it deliberately, not casually.
 *
 * Usage: node scripts/check-theme-colors.mjs [--strict]
 *   --strict exits 1 when violations are found (for CI).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOTS = ['app', 'components'];
const EXT = '.tsx';

// Hex values that are intentionally hardcoded (brand assets, chart palettes,
// status colors with no token equivalent yet). Add sparingly.
const ALLOWLIST = new Set([
  'ff7600', 'ffad66', 'c24e00', 'e96d00', 'f28a1b', 'ffad36', 'ffd166',
  'd8b454', 'c49a35', 'dfbd55', 'fbf7eb',
  '087f5b', '066b4d', '08784f', '26804b', '236244', '214a32', '5c7000',
  '06684b', '147554', '1d4a3b', '173d31', '405641', '17231c',
  'a63832', 'b42318', '693100',
  '5f4300', '715900', '7a6214', '7b4a00', '8d6412', '87600a', '98700b',
  '795805', 'b8860b', '81600e', '76570c', '332000', '2d2200', '20170a',
  '9eb22d', 'dce7a7', 'f1f5dc', 'f4f8e7', 'eef4d7',
]);

// Match hex inside Tailwind arbitrary values: bg-[#fff], text-[#fff], etc.
const PATTERN = /(?:bg|text|border|ring|outline|fill|stroke|from|via|to|divide|placeholder|caret|accent|shadow|decoration|hover:[a-z-]+|focus:[a-z-]+|dark:[a-z:-]+)-\[(#[0-9a-fA-F]{3,8})\]/g;

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (path.endsWith(EXT)) yield path;
  }
}

const violations = [];
for (const root of ROOTS) {
  for (const file of walk(root)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      for (const match of line.matchAll(PATTERN)) {
        const hex = match[1].slice(1).toLowerCase();
        if (!ALLOWLIST.has(hex)) {
          violations.push(`${relative(process.cwd(), file)}:${i + 1}  ${match[0]}`);
        }
      }
    });
  }
}

if (violations.length === 0) {
  console.log('theme-colors: OK — no non-allowlisted hardcoded hex classes.');
} else {
  console.log(`theme-colors: ${violations.length} non-allowlisted hardcoded hex class(es):\n`);
  for (const v of violations.slice(0, 60)) console.log('  ' + v);
  if (violations.length > 60) console.log(`  … and ${violations.length - 60} more`);
  console.log('\nMigrate neutrals to var(--text-N)/var(--surface-N)/var(--border-N),');
  console.log('or add the hex to ALLOWLIST in scripts/check-theme-colors.mjs if intentional.');
}

if (process.argv.includes('--strict') && violations.length > 0) process.exit(1);
