// Privacy scanner (fail-closed).
// Scans every text file in this repo against the operator's private terms
// file, which lives OUTSIDE the repo. Terms are never printed; only the
// file path and hit count are reported. Exits non-zero when: the terms
// file is missing/unreadable, or any term is found anywhere in the repo.
//
// Usage: node scripts/privacy_scan.mjs
// Terms file path: $PRIVACY_TERMS_FILE or ~/workspace/privacy_terms.txt

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const termsPath =
  process.env.PRIVACY_TERMS_FILE || join(homedir(), 'workspace', 'privacy_terms.txt');

if (!existsSync(termsPath)) {
  console.error('privacy_scan: FAIL-CLOSED — terms file not found, refusing to pass.');
  process.exit(2);
}

let terms;
try {
  terms = readFileSync(termsPath, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
} catch {
  console.error('privacy_scan: FAIL-CLOSED — terms file unreadable, refusing to pass.');
  process.exit(2);
}

if (terms.length === 0) {
  console.error('privacy_scan: FAIL-CLOSED — terms file is empty, refusing to pass.');
  process.exit(2);
}

const SKIP_DIRS = new Set(['.git', 'node_modules']);
const BINARY_EXT = /\.(png|jpg|jpeg|gif|webp|ico|mp4|webm|woff2?|ttf)$/i;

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
let hitFiles = 0;
for (const file of walk(repoRoot)) {
  scanned += 1;
  const content = readFileSync(file, 'utf8').toLowerCase();
  const hits = terms.filter((term) => content.includes(term.toLowerCase())).length;
  if (hits > 0) {
    hitFiles += 1;
    console.error(
      'privacy_scan: HIT in ' + relative(repoRoot, file) + ' (' + hits + ' term(s), terms not shown)'
    );
  }
}

if (hitFiles > 0) {
  console.error('privacy_scan: FAILED — ' + hitFiles + ' file(s) with hits, ' + scanned + ' scanned.');
  process.exit(1);
}
console.log('privacy_scan: CLEAN — ' + scanned + ' files scanned, 0 hits.');
