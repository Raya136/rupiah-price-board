'use strict';

// Server tests in replay mode: no API key, recorded fixtures only.

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.MODE = 'replay';
const { server } = require('../server.js');

let base;

test.before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('GET / serves the page', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Rupiah Price Board/);
  assert.match(html, /Not financial advice/);
  assert.match(html, /Powered by CoinGecko API/);
});

test('GET /api/board returns recorded board with IDR prices', async () => {
  const res = await fetch(base + '/api/board');
  assert.equal(res.status, 200);
  const board = await res.json();
  assert.equal(board.mode, 'replay');
  assert.ok(board.top.length >= 5);
  assert.ok(board.solana_ecosystem.length >= 5);
  assert.ok(board.top.every((c) => c.price_idr > 0));
  assert.ok(board.idr_per_usd > 10000 && board.idr_per_usd < 30000);
});

test('GET /api/token returns recorded example mint', async () => {
  const mint = 'So11111111111111111111111111111111111111112';
  const res = await fetch(base + '/api/token?mint=' + mint);
  assert.equal(res.status, 200);
  const token = await res.json();
  assert.equal(token.mint, mint);
  assert.ok(token.price_usd > 0);
  assert.ok(token.price_idr_derived > 0);
  assert.match(token.formula, /IDR value = USD price/);
});

test('GET /api/token rejects invalid mint with 400', async () => {
  for (const bad of ['', 'abc', '../../etc/passwd', '<script>alert(1)</script>']) {
    const res = await fetch(base + '/api/token?mint=' + encodeURIComponent(bad));
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
});

test('GET /api/token unknown valid mint in replay mode is an honest 404', async () => {
  const mint = '11111111111111111111111111111111'; // valid base58 shape, not recorded
  const res = await fetch(base + '/api/token?mint=' + mint);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.match(body.error, /replay mode/);
});

test('path traversal and unknown routes are 404', async () => {
  for (const p of ['/../server.js', '/%2e%2e/server.js', '/fixtures/board.json', '/nope']) {
    const res = await fetch(base + p);
    assert.equal(res.status, 404, p);
  }
});

test('non-GET methods are rejected', async () => {
  const res = await fetch(base + '/api/board', { method: 'POST' });
  assert.equal(res.status, 405);
});
