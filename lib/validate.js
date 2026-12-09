'use strict';

// Input validation. Every user-supplied parameter is validated here BEFORE
// it is ever used to form an API path or a filesystem path.

// Solana mint addresses are base58 (no 0, O, I, l), 32-44 characters.
const MINT_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// CoinGecko coin ids are lowercase slugs.
const COIN_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

function isValidMint(value) {
  return typeof value === 'string' && MINT_PATTERN.test(value);
}

function isValidCoinId(value) {
  return typeof value === 'string' && COIN_ID_PATTERN.test(value);
}

// Parse a user-entered amount. Returns a finite number >= 0 and <= 1e15,
// or null when the input is not a usable amount.
function parseAmount(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 && value <= 1e15 ? value : null;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/[_\s]/g, '');
  if (trimmed === '') return null;
  // Accept plain decimal notation only (no exponent tricks, no hex).
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 && num <= 1e15 ? num : null;
}

module.exports = { isValidMint, isValidCoinId, parseAmount, MINT_PATTERN, COIN_ID_PATTERN };
