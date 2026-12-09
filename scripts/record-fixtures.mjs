// Record minimized CoinGecko fixtures for replay mode.
// Usage: COINGECKO_API_KEY=... node scripts/record-fixtures.mjs
// The key is read from the environment only and is never printed or stored.
// Fixtures contain only the fields the UI uses (see lib/minimize.js).

import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { minimizeBoard, minimizeToken } = require('../lib/minimize.js');
const { isValidMint } = require('../lib/validate.js');

const API_KEY = process.env.COINGECKO_API_KEY || '';
const API_PLAN = process.env.COINGECKO_API_PLAN === 'demo' ? 'demo' : 'pro';
const API_BASE =
  API_PLAN === 'demo'
    ? 'https://api.coingecko.com/api/v3'
    : 'https://pro-api.coingecko.com/api/v3';

if (!API_KEY) {
  console.error('COINGECKO_API_KEY is not set. Aborting; no calls made.');
  process.exit(1);
}

let calls = 0;
async function cgFetch(apiPath) {
  calls += 1;
  const headers = { accept: 'application/json' };
  headers[API_PLAN === 'demo' ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key'] = API_KEY;
  const res = await fetch(API_BASE + apiPath, { headers });
  console.log('GET ' + apiPath.split('?')[0] + ' -> HTTP ' + res.status);
  if (!res.ok) throw new Error('CoinGecko HTTP ' + res.status + ' for ' + apiPath);
  return res.json();
}

const EXAMPLE_MINTS = [
  'So11111111111111111111111111111111111111112', // Wrapped SOL
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC on Solana
];

async function main() {
  const recordedAt = new Date().toISOString();
  const marketsQuery =
    'vs_currency=idr&order=market_cap_desc&per_page=10&page=1&sparkline=true&price_change_percentage=24h';
  const topRaw = await cgFetch('/coins/markets?' + marketsQuery);
  const solanaRaw = await cgFetch(
    '/coins/markets?vs_currency=idr&order=market_cap_desc&per_page=100&page=1&sparkline=true&price_change_percentage=24h&category=solana-ecosystem'
  );
  const solSimpleRaw = await cgFetch('/simple/price?ids=solana&vs_currencies=idr,usd');

  const board = minimizeBoard({
    topRaw,
    solanaRaw,
    solSimpleRaw,
    recordedAt,
    mode: 'replay',
  });
  writeFileSync(
    new URL('../fixtures/board.json', import.meta.url),
    JSON.stringify(board, null, 2) + '\n'
  );
  console.log(
    'board.json: top=' + board.top.length + ' solana_ecosystem=' + board.solana_ecosystem.length
  );

  const tokens = [];
  for (const mint of EXAMPLE_MINTS) {
    if (!isValidMint(mint)) throw new Error('Example mint failed validation: ' + mint);
    const tokenRaw = await cgFetch('/onchain/networks/solana/tokens/' + mint);
    tokens.push(
      minimizeToken({ mint, tokenRaw, solSimpleRaw, recordedAt, mode: 'replay' })
    );
  }
  writeFileSync(
    new URL('../fixtures/tokens.json', import.meta.url),
    JSON.stringify({ mode: 'replay', recorded_at: recordedAt, tokens }, null, 2) + '\n'
  );
  console.log('tokens.json: ' + tokens.length + ' example tokens');
  console.log('Total CoinGecko calls this run: ' + calls);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
