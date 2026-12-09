// Secret scanner.
// Scans every text file in this repo for:
//   1. the literal CoinGecko API key value, read programmatically from
//      $COINGECKO_API_KEY or from an env file path given as argv[2]
//      (the value itself is NEVER printed), and
//   2. generic secret-looking patterns (CG-..., sk-...).
// Exits non-zero on any hit. If no key source is available it still runs
// the pattern scan and says so.
//
// Usage: node scripts/secret_scan.mjs [path-to-env-file-with-COINGECKO_API_KEY]

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

function loadKeyValue() {
  if (process.env.COINGECKO_API_KEY) return process.env.COINGECKO_API_KEY;
  const envPath = process.argv[2];
  if (envPath && existsSync(envPath)) {
    const match = readFileSync(envPath, 'utf8').match(/^COINGECKO_API_KEY=(.+)$/m);
    if (match) return match[1].trim();
  }
  return null;
}

const keyValue = loadKeyValue();
const PATTERNS = [
  { name: 'CG- key pattern', regex: /CG-[A-Za-z0-9]{16,}/ },
  { name: 'sk- key pattern', regex: /\bsk-[A-Za-z0-9]{16,}/ },
];

const SKIP_DIRS = new Set(['.git', 'node_modules']);
const BINARY_EXT = /\.(png|jpg|jpeg|gif|webp|ico|mp4|webm|woff2?|ttf)$/i;
// This scanner's own source contains the pattern literals; exclude itself
// from the pattern scan (the literal-key scan still applies to it).
const SELF = 'scripts/secret_scan.mjs';

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) yield* walk(full);
    else if (stat.isFile() && !BINARY_EXT.test(entry)) yield full;
  }
}

let scanned = 0;
let failures = 0;
for (const file of walk(repoRoot)) {
  scanned += 1;
  const rel = relative(repoRoot, file);
  const content = readFileSync(file, 'utf8');
  if (keyValue && content.includes(keyValue)) {
    failures += 1;
    console.error('secret_scan: LITERAL API KEY found in ' + rel + ' (value not shown)');
  }
  if (rel !== SELF) {
    for (const pattern of PATTERNS) {
      if (pattern.regex.test(content)) {
        failures += 1;
        console.error('secret_scan: ' + pattern.name + ' matched in ' + rel);
      }
    }
  }
}

if (!keyValue) {
  console.log('secret_scan: note — no key source provided, literal-key scan skipped.');
}
if (failures > 0) {
  console.error('secret_scan: FAILED — ' + failures + ' hit(s), ' + scanned + ' files scanned.');
  process.exit(1);
}
console.log(
  'secret_scan: CLEAN — ' + scanned + ' files scanned, 0 hits' +
    (keyValue ? ' (literal key + patterns).' : ' (patterns only).')
);
