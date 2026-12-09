'use strict';

// Static demo (docs/) integrity tests: the GitHub Pages demo must render
// all three features from recorded fixtures with zero external requests,
// no API key, and no HTML-string insertion.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const repoRoot = path.join(__dirname, '..');
const docsDir = path.join(repoRoot, 'docs');

function readDocs(name) {
  return fs.readFileSync(path.join(docsDir, name), 'utf8');
}

function loadDemoData() {
  const sandbox = { window: {} };
  vm.runInNewContext(readDocs('data.js'), sandbox);
  return sandbox.window.DEMO_DATA;
}

test('demo data.js embeds the recorded board and token examples', () => {
  const data = loadDemoData();
  assert.ok(data, 'DEMO_DATA must be defined');
  assert.match(data.recorded_at, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(data.top.length, 10);
  assert.equal(data.solana_ecosystem.length, 10);
  assert.equal(data.tokens.length, 2);
  for (const coin of data.top.concat(data.solana_ecosystem)) {
    assert.ok(coin.id && coin.symbol && coin.name, 'coin identity fields');
    assert.ok(coin.price_idr > 0, 'positive IDR price for ' + coin.id);
    assert.ok(Array.isArray(coin.sparkline_7d), 'sparkline for ' + coin.id);
    assert.equal(coin.market_cap_idr, undefined, 'minimized: no market cap');
  }
  const mints = data.tokens.map((t) => t.mint).sort().join(',');
  assert.equal(
    mints,
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v,So11111111111111111111111111111111111111112'
  );
  for (const token of data.tokens) {
    assert.ok(token.price_idr_derived > 0);
    assert.ok(token.formula.includes('IDR value = USD price'));
  }
});

test('demo data matches the fixtures it was built from', () => {
  const data = loadDemoData();
  const board = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'fixtures/board.json'), 'utf8')
  );
  assert.equal(data.recorded_at, board.recorded_at);
  assert.equal(data.top[0].id, board.top[0].id);
  assert.equal(data.top[0].price_idr, board.top[0].price_idr);
  assert.equal(data.solana_ecosystem[0].price_idr, board.solana_ecosystem[0].price_idr);
});

test('demo page makes no external requests and uses relative paths only', () => {
  const html = readDocs('index.html');
  const demoJs = readDocs('demo.js');
  const dataJs = readDocs('data.js');
  // The only absolute URL allowed anywhere is the CoinGecko attribution link
  // (an <a href>, never fetched by the page).
  for (const [name, source] of [['index.html', html], ['demo.js', demoJs], ['data.js', dataJs]]) {
    const urls = source.match(/https?:\/\/[^\s"'<)]+/g) || [];
    for (const url of urls) {
      assert.ok(
        url === 'https://www.coingecko.com/en/api' ||
          url === 'http://www.w3.org/2000/svg',
        name + ' must not reference external URL: ' + url
      );
    }
  }
  assert.ok(!/\bfetch\s*\(/.test(demoJs), 'demo.js must not call fetch');
  assert.ok(!/XMLHttpRequest|WebSocket|EventSource/.test(demoJs));
  assert.ok(!/(src|href)="\//.test(html), 'asset paths must be relative for Pages');
  assert.ok(!/(src|href)="https?:/.test(html.replace(/href="https:\/\/www\.coingecko\.com\/en\/api"/g, '')));
});

test('demo sources contain no innerHTML-style insertion', () => {
  for (const name of ['index.html', 'demo.js', 'calc.js']) {
    const source = readDocs(name);
    assert.ok(!/innerHTML|outerHTML|document\.write|insertAdjacentHTML/.test(source), name);
  }
});

test('demo stylesheet and calculator stay identical to the server app', () => {
  for (const name of ['styles.css', 'calc.js']) {
    assert.equal(
      readDocs(name),
      fs.readFileSync(path.join(repoRoot, 'public', name), 'utf8'),
      name + ' drifted — rerun node scripts/build-demo.mjs'
    );
  }
});

test('demo page labels the snapshot, attribution, and disclaimer', () => {
  const html = readDocs('index.html');
  assert.ok(html.includes('Powered by CoinGecko API'));
  assert.ok(html.includes('Not financial advice'));
  assert.ok(html.includes('illustrations only'));
  assert.ok(html.includes('recorded examples'));
  assert.ok(readDocs('demo.js').includes('snapshot'));
});

test('demo mint lookup is honest: hit, unknown, and invalid', () => {
  const data = loadDemoData();
  const { lookupDemoToken } = require(path.join(docsDir, 'demo.js'));
  const hit = lookupDemoToken(data, 'So11111111111111111111111111111111111111112');
  assert.equal(hit.token.name, 'Wrapped SOL');
  const unknown = lookupDemoToken(data, 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN');
  assert.ok(unknown.error.includes('not in the demo data'));
  assert.equal(unknown.token, undefined);
  const invalid = lookupDemoToken(data, 'not a mint!!');
  assert.ok(invalid.error.includes('does not look like a Solana mint address'));
  const empty = lookupDemoToken(data, '');
  assert.ok(empty.error.includes('Paste a Solana mint address'));
});
