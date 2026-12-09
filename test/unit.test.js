'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { isValidMint, isValidCoinId, parseAmount } = require('../lib/validate');
const Calc = require('../public/calc.js');
const { filterEcosystem, minimizeToken } = require('../lib/minimize');

test('mint validation accepts real Solana mint addresses', () => {
  assert.equal(isValidMint('So11111111111111111111111111111111111111112'), true);
  assert.equal(isValidMint('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'), true);
});

test('mint validation rejects bad input before any API path is formed', () => {
  const bad = [
    '',
    'short',
    'So111111111111111111111111111111111111111120', // 45 chars, too long
    '0OIl1111111111111111111111111111111111111', // non-base58 chars
    '../../etc/passwd',
    'So11111111111111111111111111111111111111112/../x',
    'So1111111111111111111111111111111111111111 ', // trailing space
    '<script>alert(1)</script>',
    null,
    undefined,
    42,
    {},
  ];
  for (const value of bad) {
    assert.equal(isValidMint(value), false, JSON.stringify(value));
  }
});

test('coin id validation', () => {
  assert.equal(isValidCoinId('solana'), true);
  assert.equal(isValidCoinId('jupiter-exchange-solana'), true);
  assert.equal(isValidCoinId('Solana'), false);
  assert.equal(isValidCoinId('../secret'), false);
  assert.equal(isValidCoinId(''), false);
});

test('amount parsing', () => {
  assert.equal(parseAmount('100000'), 100000);
  assert.equal(parseAmount(' 0.5 '), 0.5);
  assert.equal(parseAmount('1_000'), 1000);
  assert.equal(parseAmount('-5'), null);
  assert.equal(parseAmount('1e9'), null);
  assert.equal(parseAmount('abc'), null);
  assert.equal(parseAmount(''), null);
  assert.equal(parseAmount('9999999999999999'), null); // > 1e15
});

test('calculator math: IDR <-> coin round trip', () => {
  const price = 1117289; // recorded SOL price IDR
  const coin = Calc.idrToCoin(100000, price);
  assert.ok(Math.abs(coin - 100000 / price) < 1e-12);
  assert.ok(Math.abs(Calc.coinToIdr(coin, price) - 100000) < 1e-6);
  assert.equal(Calc.idrToCoin(100000, 0), null);
  assert.equal(Calc.coinToIdr(-1, price), null);
});

test('everyday equivalents use labeled illustration constants', () => {
  const items = Calc.equivalentsFor(100000);
  const coffee = items.find((i) => i.id === 'coffee');
  assert.equal(coffee.idrEach, 20000);
  assert.equal(coffee.count, 5);
  const rice = items.find((i) => i.id === 'rice-bowl');
  assert.ok(Math.abs(rice.count - 100000 / 15000) < 1e-12);
});

test('IDR derivation from USD uses the displayed formula', () => {
  const rate = Calc.idrPerUsdFromSol(1117289, 60.86);
  assert.ok(Math.abs(rate - 1117289 / 60.86) < 1e-9);
  const idr = Calc.deriveIdrFromUsd(60.4237539999, rate);
  assert.ok(Math.abs(idr - 60.4237539999 * rate) < 1e-6);
  assert.equal(Calc.deriveIdrFromUsd(10, 0), null);
});

test('minimizeToken derives IDR and keeps formula text', () => {
  const token = minimizeToken({
    mint: 'So11111111111111111111111111111111111111112',
    tokenRaw: {
      data: {
        attributes: { name: 'Wrapped SOL', symbol: 'SOL', price_usd: '60.5', fdv_usd: '1000' },
      },
    },
    solSimpleRaw: { solana: { idr: 1117289, usd: 60.86 } },
    recordedAt: '2026-12-09T00:00:00.000Z',
    mode: 'replay',
  });
  assert.equal(token.price_usd, 60.5);
  assert.ok(Math.abs(token.price_idr_derived - 60.5 * (1117289 / 60.86)) < 1e-6);
  assert.match(token.formula, /IDR value = USD price/);
});

test('ecosystem filter drops stable/wrapped and dollar-pegged coins', () => {
  const idrPerUsd = 18368;
  const raw = [
    { id: 'tether', current_price: 18365 },
    { id: 'solana', current_price: 1117289 },
    { id: 'some-new-stable', current_price: 18370 }, // ~$1.0001 -> pegged
    { id: 'jupiter-exchange-solana', current_price: 3639 },
    { id: 'wrapped-bitcoin', current_price: 893473692 },
  ];
  const kept = filterEcosystem(raw, 10, idrPerUsd).map((c) => c.id);
  assert.deepEqual(kept, ['solana', 'jupiter-exchange-solana']);
});

test('IDR formatting uses Indonesian grouping', () => {
  assert.equal(Calc.formatIdr(1117289), 'Rp1.117.289');
  assert.equal(Calc.formatIdr(100000), 'Rp100.000');
  assert.equal(Calc.formatIdr(null), '—');
});

// --- XSS safety -----------------------------------------------------------
// 1) Source assertion: no HTML-string insertion API anywhere in frontend.
// 2) DOM-level: render a malicious token name through the real builders
//    with a stub document whose innerHTML setter throws.

test('frontend source contains no innerHTML-style insertion', () => {
  const publicDir = path.join(__dirname, '..', 'public');
  for (const file of ['app.js', 'calc.js', 'index.html']) {
    const source = fs.readFileSync(path.join(publicDir, file), 'utf8');
    assert.ok(!source.includes('innerHTML'), file + ' must not use innerHTML');
    assert.ok(!source.includes('outerHTML'), file + ' must not use outerHTML');
    assert.ok(!source.includes('document.write'), file + ' must not use document.write');
    assert.ok(!source.includes('insertAdjacentHTML'), file + ' must not use insertAdjacentHTML');
  }
});

function makeStubDocument() {
  function makeNode(tag) {
    const node = {
      tagName: String(tag).toUpperCase(),
      className: '',
      children: [],
      attributes: {},
      _text: '',
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
    };
    Object.defineProperty(node, 'textContent', {
      get() {
        return this._text;
      },
      set(value) {
        this._text = String(value);
      },
    });
    Object.defineProperty(node, 'innerHTML', {
      get() {
        throw new Error('innerHTML must never be used');
      },
      set() {
        throw new Error('innerHTML must never be used');
      },
    });
    return node;
  }
  return {
    createElement: (tag) => makeNode(tag),
    createElementNS: (ns, tag) => makeNode(tag),
    createTextNode: (text) => {
      const node = makeNode('#text');
      node.textContent = text;
      return node;
    },
  };
}

function collectText(node, out) {
  if (node._text) out.push(node._text);
  (node.children || []).forEach((child) => collectText(child, out));
  return out;
}

test('malicious token name renders as inert text (DOM-level)', () => {
  global.document = makeStubDocument();
  delete require.cache[require.resolve('../public/app.js')];
  const app = require('../public/app.js');
  const evilName = '<script>alert(1)</script><img src=x onerror=alert(2)>';
  const card = app.buildCoinCard({
    id: 'evil',
    symbol: '<svg onload=alert(3)>',
    name: evilName,
    price_idr: 12345,
    change_24h_pct: 1.5,
    sparkline_7d: [1, 2, 3],
  });
  const texts = collectText(card, []);
  assert.ok(texts.includes(evilName), 'name must appear verbatim as text');
  const result = app.buildTokenResult({
    name: evilName,
    symbol: 'EVIL',
    mint: 'So11111111111111111111111111111111111111112',
    price_usd: 1,
    price_idr_derived: 18368,
    idr_per_usd: 18368,
    recorded_at: '2026-12-09T00:00:00.000Z',
  });
  const resultTexts = collectText(result, []);
  assert.ok(resultTexts.some((t) => t.includes(evilName)));
  delete global.document;
});
