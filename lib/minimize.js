'use strict';

// Minimize raw CoinGecko responses down to only the fields the UI uses.
// Used by the live server mode and by scripts/record-fixtures.mjs so the
// recorded fixtures and live responses always have the same shape.

function downsample(points, maxPoints) {
  if (!Array.isArray(points) || points.length <= maxPoints) {
    return Array.isArray(points) ? points.slice() : [];
  }
  const step = points.length / maxPoints;
  const out = [];
  for (let i = 0; i < maxPoints; i += 1) {
    out.push(points[Math.floor(i * step)]);
  }
  out.push(points[points.length - 1]);
  return out;
}

function minimizeMarketCoin(raw) {
  const spark = raw && raw.sparkline_in_7d && Array.isArray(raw.sparkline_in_7d.price)
    ? downsample(raw.sparkline_in_7d.price.filter((n) => Number.isFinite(n)), 42)
    : [];
  return {
    id: String(raw.id || ''),
    symbol: String(raw.symbol || ''),
    name: String(raw.name || ''),
    price_idr: Number.isFinite(raw.current_price) ? raw.current_price : null,
    change_24h_pct: Number.isFinite(raw.price_change_percentage_24h)
      ? raw.price_change_percentage_24h
      : null,
    market_cap_idr: Number.isFinite(raw.market_cap) ? raw.market_cap : null,
    sparkline_7d: spark,
  };
}

// The solana-ecosystem category ranked by market cap is dominated by
// stablecoins and wrapped assets, which teaches a beginner nothing about
// Solana coins. For the board we drop this explicit list of stable/wrapped
// ids (disclosed in the README) and keep the next coins in market-cap order.
const STABLE_OR_WRAPPED_IDS = new Set([
  'tether',
  'usd-coin',
  'usds',
  'dai',
  'ethena-usde',
  'global-dollar',
  'paypal-usd',
  'first-digital-usd',
  'wrapped-bitcoin',
  'coinbase-wrapped-btc',
  'wrapped-solana',
  'ondo-us-dollar-yield',
  'hashnote-usyc',
  'usd1-wlfi',
  'blackrock-usd-institutional-digital-liquidity-fund',
  'open-usd',
  'pax-gold',
  'ethena-staked-usde',
  'usdgo',
  'superstate-short-duration-us-government-securities-fund-ustb',
  'sofiusd',
]);

// Also drop anything priced within 2% of one US dollar in IDR: that is a
// dollar-pegged stablecoin whatever its name is. idrPerUsd comes from the
// same fetch (SOL IDR/USD ratio); when unknown, only the id list applies.
function filterEcosystem(coins, limit, idrPerUsd) {
  return (Array.isArray(coins) ? coins : [])
    .filter((coin) => {
      if (!coin || STABLE_OR_WRAPPED_IDS.has(coin.id)) return false;
      if (idrPerUsd > 0 && Number.isFinite(coin.current_price)) {
        const usdValue = coin.current_price / idrPerUsd;
        if (usdValue > 0.98 && usdValue < 1.02) return false;
      }
      return true;
    })
    .slice(0, limit || 10);
}

function minimizeBoard({ topRaw, solanaRaw, solSimpleRaw, recordedAt, mode }) {
  const sol = (solSimpleRaw && solSimpleRaw.solana) || {};
  const idrPerUsd = sol.idr > 0 && sol.usd > 0 ? sol.idr / sol.usd : null;
  return {
    mode,
    recorded_at: recordedAt,
    source: 'CoinGecko API',
    idr_per_usd: idrPerUsd,
    idr_per_usd_note:
      'Derived from the SOL price ratio (IDR / USD) returned by CoinGecko /simple/price at fetch time.',
    top: (Array.isArray(topRaw) ? topRaw : []).map(minimizeMarketCoin),
    solana_ecosystem: filterEcosystem(solanaRaw, 10, idrPerUsd).map(minimizeMarketCoin),
    solana_ecosystem_note:
      'Stablecoins and wrapped assets are filtered out of this list (see README) so beginners see actual Solana ecosystem coins.',
  };
}

function minimizeToken({ mint, tokenRaw, solSimpleRaw, recordedAt, mode }) {
  const attrs = (tokenRaw && tokenRaw.data && tokenRaw.data.attributes) || {};
  const sol = (solSimpleRaw && solSimpleRaw.solana) || {};
  const idrPerUsd = sol.idr > 0 && sol.usd > 0 ? sol.idr / sol.usd : null;
  const priceUsd = attrs.price_usd !== undefined ? Number(attrs.price_usd) : null;
  const fdvUsd = attrs.fdv_usd !== undefined ? Number(attrs.fdv_usd) : null;
  return {
    mode,
    recorded_at: recordedAt,
    source: 'CoinGecko API (onchain)',
    mint,
    name: typeof attrs.name === 'string' ? attrs.name : null,
    symbol: typeof attrs.symbol === 'string' ? attrs.symbol : null,
    price_usd: Number.isFinite(priceUsd) ? priceUsd : null,
    fdv_usd: Number.isFinite(fdvUsd) ? fdvUsd : null,
    idr_per_usd: idrPerUsd,
    price_idr_derived:
      Number.isFinite(priceUsd) && idrPerUsd ? priceUsd * idrPerUsd : null,
    formula: 'IDR value = USD price x IDR-per-USD rate (SOL IDR/USD ratio at fetch time)',
  };
}

module.exports = {
  downsample,
  minimizeMarketCoin,
  minimizeBoard,
  minimizeToken,
  filterEcosystem,
  STABLE_OR_WRAPPED_IDS,
};
