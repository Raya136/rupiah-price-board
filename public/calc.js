'use strict';

// Pure calculator + formatting helpers. Loaded by the browser as a plain
// script (window.Calc) and by Node tests via module.exports. No DOM here.

// Everyday equivalents are ILLUSTRATION constants, not live prices. The UI
// must always label them as illustrations.
const EQUIVALENTS = [
  { id: 'coffee', label: 'cups of coffee', idrEach: 20000 },
  { id: 'rice-bowl', label: 'rice bowls (nasi bungkus)', idrEach: 15000 },
  { id: 'fuel', label: 'litres of motorcycle fuel', idrEach: 10000 },
];

function idrToCoin(idrAmount, priceIdr) {
  if (!(priceIdr > 0) || !(idrAmount >= 0)) return null;
  return idrAmount / priceIdr;
}

function coinToIdr(coinAmount, priceIdr) {
  if (!(priceIdr > 0) || !(coinAmount >= 0)) return null;
  return coinAmount * priceIdr;
}

// Onchain token prices from CoinGecko are USD-only. The IDR value shown in
// the mint check is derived: price_usd * idrPerUsd, where idrPerUsd comes
// from the same-moment SOL price ratio (idr / usd). The UI displays this
// formula next to the result.
function deriveIdrFromUsd(priceUsd, idrPerUsd) {
  if (!(priceUsd >= 0) || !(idrPerUsd > 0)) return null;
  return priceUsd * idrPerUsd;
}

function idrPerUsdFromSol(solPriceIdr, solPriceUsd) {
  if (!(solPriceIdr > 0) || !(solPriceUsd > 0)) return null;
  return solPriceIdr / solPriceUsd;
}

function equivalentsFor(idrAmount) {
  if (!(idrAmount >= 0)) return [];
  return EQUIVALENTS.map((item) => ({
    id: item.id,
    label: item.label,
    idrEach: item.idrEach,
    count: idrAmount / item.idrEach,
  }));
}

// "Rp1.117.918" style formatting (Indonesian grouping), no decimals for
// large values, up to 2 decimals for small ones.
function formatIdr(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const decimals = abs >= 1000 ? 0 : abs >= 1 ? 2 : 4;
  const text = value.toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return 'Rp' + text;
}

function formatCoinAmount(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  if (value >= 1000) return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (value >= 1) return value.toLocaleString('en-US', { maximumFractionDigits: 4 });
  if (value >= 0.0001) return value.toLocaleString('en-US', { maximumFractionDigits: 6 });
  return value.toPrecision(3);
}

function formatChangePct(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return sign + value.toFixed(2) + '%';
}

const Calc = {
  EQUIVALENTS,
  idrToCoin,
  coinToIdr,
  deriveIdrFromUsd,
  idrPerUsdFromSol,
  equivalentsFor,
  formatIdr,
  formatCoinAmount,
  formatChangePct,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Calc;
}
if (typeof window !== 'undefined') {
  window.Calc = Calc;
}
