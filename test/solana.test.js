'use strict';

// Tests for the Solana read-only mint check (lib/solana.js) and its UI.
// All RPC responses here are local mocks shaped like real mainnet replies;
// no network is used.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  fetchMintOnChain,
  minimizeMintOnChain,
  createRateLimiter,
  SolanaRpcError,
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
} = require('../lib/solana');

const WSOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

function accountResult(owner, parsedType, decimals) {
  return {
    context: { apiVersion: '2.0.0', slot: 390000000 },
    value: {
      data: {
        parsed: {
          info: { decimals, freezeAuthority: null, isInitialized: true, mintAuthority: null, supply: '123' },
          type: parsedType,
        },
        program: 'spl-token',
        space: 82,
      },
      executable: false,
      lamports: 1461600,
      owner,
      rentEpoch: 18446744073709551615,
    },
  };
}

function supplyResult(amount, decimals, uiAmountString) {
  return {
    context: { apiVersion: '2.0.0', slot: 390000000 },
    value: { amount, decimals, uiAmount: Number(uiAmountString), uiAmountString },
  };
}

function mockFetch(handlers, calls) {
  return async (url, options) => {
    const body = JSON.parse(options.body);
    if (calls) calls.push({ url, method: body.method, params: body.params });
    const handler = handlers[body.method];
    if (!handler) throw new Error('unexpected method ' + body.method);
    return handler(body);
  };
}

function okJson(result) {
  return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result }) };
}

test('mint validation happens before any RPC request', async () => {
  const calls = [];
  const fetchImpl = mockFetch({}, calls);
  await assert.rejects(
    fetchMintOnChain('not a mint!!', { fetchImpl }),
    (err) => err instanceof SolanaRpcError && err.code === 'invalid_mint'
  );
  await assert.rejects(
    fetchMintOnChain('../../etc/passwd', { fetchImpl }),
    (err) => err.code === 'invalid_mint'
  );
  assert.equal(calls.length, 0, 'no RPC call may be formed for an invalid mint');
});

test('fetchMintOnChain reads supply, decimals, and mint confirmation', async () => {
  const calls = [];
  const fetchImpl = mockFetch(
    {
      getAccountInfo: () => okJson(accountResult(TOKEN_PROGRAM_ID, 'mint', 6)),
      getTokenSupply: () => okJson(supplyResult('8522609643859210', 6, '8522609643.85921')),
    },
    calls
  );
  const oc = await fetchMintOnChain(USDC, {
    fetchImpl,
    recordedAt: '2026-12-09T12:00:00.000Z',
    mode: 'live',
  });
  assert.equal(oc.is_mint, true);
  assert.equal(oc.program, 'spl-token');
  assert.equal(oc.decimals, 6);
  assert.equal(oc.supply_ui_string, '8522609643.85921');
  assert.equal(oc.slot, 390000000);
  assert.equal(oc.endpoint, 'api.mainnet-beta.solana.com');
  assert.deepEqual(calls.map((c) => c.method).sort(), ['getAccountInfo', 'getTokenSupply']);
  assert.deepEqual(calls.find((c) => c.method === 'getAccountInfo').params, [
    USDC,
    { encoding: 'jsonParsed' },
  ]);
});

test('Token-2022 mints are recognized', async () => {
  const fetchImpl = mockFetch({
    getAccountInfo: () => okJson(accountResult(TOKEN_2022_PROGRAM_ID, 'mint', 9)),
    getTokenSupply: () => okJson(supplyResult('1000000000', 9, '1')),
  });
  const oc = await fetchMintOnChain(WSOL, { fetchImpl });
  assert.equal(oc.program, 'spl-token-2022');
});

test('non-mint account and missing account give honest errors', async () => {
  const walletFetch = mockFetch({
    getAccountInfo: () =>
      okJson({
        context: { slot: 1 },
        value: { data: { parsed: { info: {}, type: 'account' } }, owner: TOKEN_PROGRAM_ID },
      }),
    getTokenSupply: () => okJson(supplyResult('0', 0, '0')),
  });
  await assert.rejects(fetchMintOnChain(WSOL, { fetchImpl: walletFetch }), (err) => {
    assert.equal(err.code, 'not_a_mint');
    assert.match(err.message, /not an SPL token mint/);
    return true;
  });

  const missingFetch = mockFetch({
    getAccountInfo: () => okJson({ context: { slot: 1 }, value: null }),
    getTokenSupply: () => ({
      ok: true,
      status: 200,
      json: async () => ({
        jsonrpc: '2.0',
        id: 1,
        error: { code: -32602, message: 'Invalid param: could not find account' },
      }),
    }),
  });
  await assert.rejects(fetchMintOnChain(WSOL, { fetchImpl: missingFetch }), /Solana RPC error/);
});

test('RPC error, HTTP 429, network failure, and timeout are handled', async () => {
  const rpcError = mockFetch({
    getAccountInfo: () => ({
      ok: true,
      status: 200,
      json: async () => ({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'boom' } }),
    }),
    getTokenSupply: () => okJson(supplyResult('1', 0, '1')),
  });
  await assert.rejects(fetchMintOnChain(WSOL, { fetchImpl: rpcError }), /Solana RPC error: boom/);

  const limited = async () => ({ ok: false, status: 429, json: async () => ({}) });
  await assert.rejects(fetchMintOnChain(WSOL, { fetchImpl: limited }), (err) => {
    assert.equal(err.code, 'rate_limited');
    assert.match(err.message, /rate-limiting/);
    return true;
  });

  const down = async () => {
    throw new Error('socket hang up');
  };
  await assert.rejects(fetchMintOnChain(WSOL, { fetchImpl: down }), (err) => err.code === 'network');

  const slow = (url, options) =>
    new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });
  await assert.rejects(
    fetchMintOnChain(WSOL, { fetchImpl: slow, timeoutMs: 20 }),
    (err) => err.code === 'timeout'
  );
});

test('rate limiter caches repeat lookups and spaces upstream calls', async () => {
  let now = 1000;
  const sleeps = [];
  const limiter = createRateLimiter({
    minIntervalMs: 400,
    cacheTtlMs: 30000,
    now: () => now,
    sleep: async (ms) => {
      sleeps.push(ms);
      now += ms;
    },
  });
  let upstream = 0;
  const fn = async () => ++upstream;
  assert.equal(await limiter.run('a', fn), 1);
  assert.equal(await limiter.run('a', fn), 1, 'cached within TTL');
  assert.equal(upstream, 1);
  assert.equal(await limiter.run('b', fn), 2);
  assert.deepEqual(sleeps, [400], 'second distinct lookup waits out the interval');
  now += 31000;
  assert.equal(await limiter.run('a', fn), 3, 'cache expires after TTL');
});

test('minimizeMintOnChain keeps only the displayed fields', () => {
  const oc = minimizeMintOnChain({
    mint: WSOL,
    accountResult: accountResult(TOKEN_PROGRAM_ID, 'mint', 9),
    supplyResult: supplyResult('13877000000000000', 9, '13877000'),
    recordedAt: '2026-12-09T12:00:00.000Z',
    mode: 'replay',
    endpointLabel: 'api.mainnet-beta.solana.com',
  });
  assert.deepEqual(Object.keys(oc).sort(), [
    'decimals',
    'endpoint',
    'is_mint',
    'mint',
    'mode',
    'program',
    'recorded_at',
    'slot',
    'source',
    'supply_raw_amount',
    'supply_ui_string',
  ]);
});

test('replay fixtures carry recorded on-chain data for both examples', () => {
  const tokens = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'tokens.json'), 'utf8')
  );
  assert.equal(tokens.tokens.length, 2);
  for (const token of tokens.tokens) {
    assert.ok(token.onchain, token.symbol + ' must have recorded onchain data');
    assert.equal(token.onchain.is_mint, true);
    assert.equal(token.onchain.mint, token.mint);
    assert.equal(typeof token.onchain.decimals, 'number');
    assert.match(token.onchain.supply_ui_string, /^\d+(\.\d+)?$/);
    assert.equal(token.onchain.mode, 'replay');
  }
  const bySymbol = Object.fromEntries(tokens.tokens.map((t) => [t.symbol, t]));
  assert.equal(bySymbol.SOL.onchain.decimals, 9);
  assert.equal(bySymbol.USDC.onchain.decimals, 6);
});

// DOM-level XSS: hostile strings arriving via RPC fields must render as text.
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

test('hostile RPC strings render as inert text (DOM-level, app + demo)', () => {
  global.document = makeStubDocument();
  const evil = '<img src=x onerror=alert(1)><script>alert(2)</script>';
  const token = {
    name: 'Evil',
    symbol: 'EVIL',
    mint: WSOL,
    price_usd: 1,
    price_idr_derived: 18368,
    idr_per_usd: 18368,
    recorded_at: '2026-12-09T00:00:00.000Z',
    onchain: {
      is_mint: true,
      program: 'spl-token',
      decimals: 9,
      supply_ui_string: evil,
      endpoint: evil,
      slot: 123,
      mode: 'live',
      recorded_at: evil,
    },
  };
  for (const mod of ['../public/app.js', '../docs/demo.js']) {
    delete require.cache[require.resolve(mod)];
    const ui = require(mod);
    const texts = collectText(ui.buildTokenResult(token), []);
    assert.ok(
      texts.some((t) => t.includes(evil)),
      mod + ' must show the hostile string verbatim as text'
    );
    const errTexts = collectText(
      ui.buildTokenResult({ ...token, onchain: undefined, onchain_error: evil }),
      []
    );
    assert.ok(errTexts.some((t) => t.includes(evil)), mod + ' error path as text');
  }
  delete global.document;
});

test('supply formatting groups digits Indonesian-style', () => {
  delete require.cache[require.resolve('../public/app.js')];
  const app = require('../public/app.js');
  assert.equal(app.formatSupply('8522609643.85921'), '8.522.609.643,85921');
  assert.equal(app.formatSupply('13877000'), '13.877.000');
  assert.equal(app.formatSupply(null), '—');
});
