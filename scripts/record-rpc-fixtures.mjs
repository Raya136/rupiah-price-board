// Records minimized Solana RPC responses for the two example mints in
// fixtures/tokens.json, so replay mode and the static demo can show real
// on-chain mint data (supply, decimals, mint confirmation) with no network.
//
// Read-only public RPC calls only (getAccountInfo + getTokenSupply).
// No wallet, no signing, no transactions, no API key. Only the minimized
// fields from lib/solana.js are stored — raw RPC payloads are discarded.
//
// Usage: node scripts/record-rpc-fixtures.mjs
// Optional: SOLANA_RPC_URL=https://your-endpoint node scripts/record-rpc-fixtures.mjs

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { fetchMintOnChain, DEFAULT_RPC_URL } = require('../lib/solana.js');

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const tokensPath = join(repoRoot, 'fixtures/tokens.json');
const rpcUrl = process.env.SOLANA_RPC_URL || DEFAULT_RPC_URL;

const recorded = JSON.parse(readFileSync(tokensPath, 'utf8'));
const recordedAt = new Date().toISOString();

for (const token of recorded.tokens) {
  let onchain;
  // Public RPC + slow networks can be flaky; retry the recording a few times.
  for (let attempt = 1; ; attempt += 1) {
    try {
      onchain = await fetchMintOnChain(token.mint, {
        rpcUrl,
        recordedAt,
        mode: 'replay',
        // Recording is a maintainer action; allow a longer timeout than the
        // app's 8s so slow networks do not fail the recording.
        timeoutMs: Number(process.env.SOLANA_RPC_TIMEOUT_MS || 30000),
      });
      break;
    } catch (err) {
      if (attempt >= 4) throw err;
      console.log('retry ' + token.symbol + ' after ' + err.code + ' (attempt ' + attempt + ')');
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
  token.onchain = onchain;
  console.log(
    'recorded ' + token.symbol + ' (' + token.mint + '): supply ' +
      onchain.supply_ui_string + ', decimals ' + onchain.decimals +
      ', slot ' + onchain.slot
  );
  // Stay polite to the shared public endpoint.
  await new Promise((resolve) => setTimeout(resolve, 500));
}

writeFileSync(tokensPath, JSON.stringify(recorded, null, 2) + '\n');
console.log('fixtures/tokens.json updated with minimized onchain data at ' + recordedAt);
