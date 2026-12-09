'use strict';

// Solana read-only mint check via public JSON-RPC.
// This module only READS public chain data (getAccountInfo + getTokenSupply).
// No wallet, no signing, no transactions, no keys. The mint address is
// validated BEFORE any request is formed, every call has a timeout, and
// RPC/network/rate-limit failures become honest error messages.

const { isValidMint } = require('./validate');

const DEFAULT_RPC_URL = 'https://api.mainnet-beta.solana.com';
const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const DEFAULT_TIMEOUT_MS = 8000;

class SolanaRpcError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'SolanaRpcError';
    this.code = code || 'rpc_error';
  }
}

// Simple rate limiting: identical mint lookups are served from a short-lived
// cache, and upstream calls are spaced by a minimum interval. The public
// RPC endpoint is shared and rate-limited, so we stay well under its limits.
function createRateLimiter(options) {
  const opts = options || {};
  const minIntervalMs = opts.minIntervalMs === undefined ? 400 : opts.minIntervalMs;
  const cacheTtlMs = opts.cacheTtlMs === undefined ? 30000 : opts.cacheTtlMs;
  const now = opts.now || (() => Date.now());
  const sleep = opts.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const cache = new Map();
  let lastCallAt = 0;
  let queue = Promise.resolve();

  return {
    async run(key, fn) {
      const hit = cache.get(key);
      if (hit && now() - hit.at < cacheTtlMs) return hit.value;
      const task = queue.then(async () => {
        const wait = lastCallAt + minIntervalMs - now();
        if (wait > 0) await sleep(wait);
        lastCallAt = now();
        const value = await fn();
        cache.set(key, { at: now(), value });
        return value;
      });
      // Keep the queue alive even when one lookup fails.
      queue = task.catch(() => {});
      return task;
    },
  };
}

async function rpcCall(rpcUrl, method, params, options) {
  const opts = options || {};
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : opts.timeoutMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new SolanaRpcError(
        'The Solana RPC endpoint did not answer in time. Try again in a moment.',
        'timeout'
      );
    }
    throw new SolanaRpcError(
      'Could not reach the Solana RPC endpoint (network error).',
      'network'
    );
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 429) {
    throw new SolanaRpcError(
      'The public Solana RPC endpoint is rate-limiting requests right now. Wait a moment and try again, or set SOLANA_RPC_URL to your own endpoint.',
      'rate_limited'
    );
  }
  if (!res.ok) {
    throw new SolanaRpcError(
      'Solana RPC request failed with HTTP ' + res.status + '.',
      'http_' + res.status
    );
  }
  let body;
  try {
    body = await res.json();
  } catch (err) {
    throw new SolanaRpcError('Solana RPC returned an unreadable response.', 'bad_json');
  }
  if (body && body.error) {
    const rpcMessage =
      body.error && typeof body.error.message === 'string' ? body.error.message : 'unknown error';
    throw new SolanaRpcError('Solana RPC error: ' + rpcMessage, 'rpc_error');
  }
  if (!body || !('result' in body)) {
    throw new SolanaRpcError('Solana RPC returned an unexpected response.', 'bad_response');
  }
  return body.result;
}

// Reduce raw RPC results to the few fields the UI shows. Throws
// SolanaRpcError with a beginner-readable message when the account does not
// exist or is not an SPL token mint.
function minimizeMintOnChain(input) {
  const mint = input.mint;
  const accountResult = input.accountResult || {};
  const supplyResult = input.supplyResult || {};
  const account = accountResult.value;
  if (!account) {
    throw new SolanaRpcError(
      'No account exists at this address on Solana mainnet, so it is not a token mint.',
      'not_found'
    );
  }
  const parsed = account.data && account.data.parsed;
  const owner = account.owner;
  const isTokenProgram = owner === TOKEN_PROGRAM_ID || owner === TOKEN_2022_PROGRAM_ID;
  if (!isTokenProgram || !parsed || parsed.type !== 'mint') {
    throw new SolanaRpcError(
      'This account exists on Solana but it is not an SPL token mint (it may be a wallet or another kind of account).',
      'not_a_mint'
    );
  }
  const info = parsed.info || {};
  const supplyValue = supplyResult.value || {};
  const decimals =
    typeof info.decimals === 'number' ? info.decimals : supplyValue.decimals;
  if (typeof decimals !== 'number' || !Number.isInteger(decimals) || decimals < 0 || decimals > 30) {
    throw new SolanaRpcError('Solana RPC returned mint data without valid decimals.', 'bad_response');
  }
  const supplyUiString =
    typeof supplyValue.uiAmountString === 'string' ? supplyValue.uiAmountString : null;
  const supplyRawAmount = typeof supplyValue.amount === 'string' ? supplyValue.amount : null;
  if (supplyUiString === null && supplyRawAmount === null) {
    throw new SolanaRpcError('Solana RPC returned no token supply for this mint.', 'bad_response');
  }
  return {
    source: 'Solana RPC (read-only)',
    endpoint: input.endpointLabel || 'public Solana RPC',
    mint,
    is_mint: true,
    program: owner === TOKEN_2022_PROGRAM_ID ? 'spl-token-2022' : 'spl-token',
    decimals,
    supply_ui_string: supplyUiString,
    supply_raw_amount: supplyRawAmount,
    slot:
      accountResult.context && typeof accountResult.context.slot === 'number'
        ? accountResult.context.slot
        : null,
    recorded_at: input.recordedAt,
    mode: input.mode,
  };
}

function endpointLabel(rpcUrl) {
  try {
    return new URL(rpcUrl).host;
  } catch (err) {
    return 'configured Solana RPC endpoint';
  }
}

// Fetch + minimize on-chain mint data. Mint validation happens first,
// before any network request is formed.
async function fetchMintOnChain(mint, options) {
  const opts = options || {};
  if (!isValidMint(mint)) {
    throw new SolanaRpcError(
      'That does not look like a Solana mint address (base58, 32-44 characters).',
      'invalid_mint'
    );
  }
  const rpcUrl = opts.rpcUrl || DEFAULT_RPC_URL;
  const callOptions = { fetchImpl: opts.fetchImpl, timeoutMs: opts.timeoutMs };
  const [accountResult, supplyResult] = await Promise.all([
    rpcCall(rpcUrl, 'getAccountInfo', [mint, { encoding: 'jsonParsed' }], callOptions),
    rpcCall(rpcUrl, 'getTokenSupply', [mint], callOptions),
  ]);
  return minimizeMintOnChain({
    mint,
    accountResult,
    supplyResult,
    recordedAt: opts.recordedAt || new Date().toISOString(),
    mode: opts.mode || 'live',
    endpointLabel: endpointLabel(rpcUrl),
  });
}

module.exports = {
  DEFAULT_RPC_URL,
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  SolanaRpcError,
  createRateLimiter,
  rpcCall,
  minimizeMintOnChain,
  fetchMintOnChain,
  endpointLabel,
};
