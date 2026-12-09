'use strict';

// Rupiah Price Board server. Zero dependencies (node:http only).
// Binds 127.0.0.1 only. Default mode is "replay": serves recorded,
// minimized CoinGecko fixtures, no API key needed. MODE=live fetches
// fresh data from CoinGecko using COINGECKO_API_KEY from the environment.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { isValidMint } = require('./lib/validate');
const { minimizeBoard, minimizeToken } = require('./lib/minimize');
const { fetchMintOnChain, createRateLimiter, DEFAULT_RPC_URL } = require('./lib/solana');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const FIXTURES_DIR = path.join(ROOT, 'fixtures');
const MODE = process.env.MODE === 'live' ? 'live' : 'replay';
const PORT = Number(process.env.PORT || 4173);
const API_KEY = process.env.COINGECKO_API_KEY || '';
const API_PLAN = process.env.COINGECKO_API_PLAN === 'demo' ? 'demo' : 'pro';
const API_BASE =
  API_PLAN === 'demo'
    ? 'https://api.coingecko.com/api/v3'
    : 'https://pro-api.coingecko.com/api/v3';
// Read-only Solana RPC for the on-chain mint check (live mode only;
// replay mode serves the recorded RPC responses from fixtures).
const SOLANA_RPC_URL = process.env.SOLANA_RPC_URL || DEFAULT_RPC_URL;
const rpcLimiter = createRateLimiter();

const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/calc.js': ['calc.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
};

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function readFixture(name) {
  const file = path.join(FIXTURES_DIR, name);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

async function cgFetch(apiPath) {
  const headers = { accept: 'application/json' };
  if (API_KEY) {
    headers[API_PLAN === 'demo' ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key'] = API_KEY;
  }
  const res = await fetch(API_BASE + apiPath, { headers });
  if (!res.ok) {
    throw new Error('CoinGecko request failed with HTTP ' + res.status);
  }
  return res.json();
}

async function liveBoard() {
  const marketsQuery =
    'vs_currency=idr&order=market_cap_desc&per_page=10&page=1&sparkline=true&price_change_percentage=24h';
  const [topRaw, solanaRaw, solSimpleRaw] = await Promise.all([
    cgFetch('/coins/markets?' + marketsQuery),
    cgFetch(
      '/coins/markets?vs_currency=idr&order=market_cap_desc&per_page=100&page=1&sparkline=true&price_change_percentage=24h&category=solana-ecosystem'
    ),
    cgFetch('/simple/price?ids=solana&vs_currencies=idr,usd'),
  ]);
  return minimizeBoard({
    topRaw,
    solanaRaw,
    solSimpleRaw,
    recordedAt: new Date().toISOString(),
    mode: 'live',
  });
}

async function liveToken(mint) {
  // mint is validated by the caller before this path is formed.
  const [tokenRaw, solSimpleRaw] = await Promise.all([
    cgFetch('/onchain/networks/solana/tokens/' + encodeURIComponent(mint)),
    cgFetch('/simple/price?ids=solana&vs_currencies=idr,usd'),
  ]);
  const token = minimizeToken({
    mint,
    tokenRaw,
    solSimpleRaw,
    recordedAt: new Date().toISOString(),
    mode: 'live',
  });
  // Direct read-only Solana RPC check (supply, decimals, mint confirmation).
  // If the RPC read fails, the price result still stands and the failure is
  // reported honestly instead of hiding the whole lookup.
  try {
    token.onchain = await rpcLimiter.run(mint, () =>
      fetchMintOnChain(mint, { rpcUrl: SOLANA_RPC_URL, mode: 'live' })
    );
  } catch (err) {
    token.onchain_error = err.message;
  }
  return token;
}

async function handleBoard(res) {
  if (MODE === 'live') {
    sendJson(res, 200, await liveBoard());
    return;
  }
  sendJson(res, 200, readFixture('board.json'));
}

async function handleToken(res, url) {
  const mint = url.searchParams.get('mint') || '';
  if (!isValidMint(mint)) {
    sendJson(res, 400, {
      error:
        'That does not look like a Solana mint address (base58, 32-44 characters).',
    });
    return;
  }
  if (MODE === 'live') {
    sendJson(res, 200, await liveToken(mint));
    return;
  }
  const recorded = readFixture('tokens.json');
  const hit = recorded.tokens.find((t) => t.mint === mint);
  if (!hit) {
    sendJson(res, 404, {
      error:
        'This is the recorded demo (replay mode). It only contains the example mint(s) listed on the page. Run live mode with your own CoinGecko API key to check any mint.',
      recorded_mints: recorded.tokens.map((t) => t.mint),
    });
    return;
  }
  sendJson(res, 200, hit);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }
    if (url.pathname === '/api/board') {
      await handleBoard(res);
      return;
    }
    if (url.pathname === '/api/token') {
      await handleToken(res, url);
      return;
    }
    const staticEntry = STATIC_FILES[url.pathname];
    if (staticEntry) {
      const [fileName, contentType] = staticEntry;
      const body = fs.readFileSync(path.join(PUBLIC_DIR, fileName));
      res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
      res.end(body);
      return;
    }
    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    sendJson(res, 502, { error: 'Upstream data unavailable. ' + err.message });
  }
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(
      'Rupiah Price Board (' + MODE + ' mode) at http://127.0.0.1:' + PORT + '/'
    );
  });
}

module.exports = { server };
