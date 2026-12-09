'use strict';

// Rupiah Price Board — static demo (docs/, served by GitHub Pages).
// All data comes from window.DEMO_DATA (recorded, minimized CoinGecko
// responses embedded by scripts/build-demo.mjs). This page makes ZERO
// network requests: no API key, no live prices. Every string from data is
// inserted with textContent only — no HTML-string insertion anywhere.

const CalcRef =
  typeof window !== 'undefined' && window.Calc
    ? window.Calc
    : typeof require !== 'undefined'
      ? require('./calc.js')
      : null;

// Solana mint addresses are base58 (no 0, O, I, l), 32-44 characters.
// Same rule as lib/validate.js in the server app.
const MINT_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function buildSparkline(points) {
  const width = 208;
  const height = 40;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'sparkline');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  svg.setAttribute('aria-hidden', 'true');
  if (!points || points.length < 2) return svg;
  const min = Math.min.apply(null, points);
  const max = Math.max.apply(null, points);
  const range = max - min || 1;
  const coords = points.map((value, i) => {
    const x = (i / (points.length - 1)) * (width - 4) + 2;
    const y = height - 3 - ((value - min) / range) * (height - 6);
    return x.toFixed(1) + ',' + y.toFixed(1);
  });
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  line.setAttribute('points', coords.join(' '));
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', '#9a7414');
  line.setAttribute('stroke-width', '2');
  svg.appendChild(line);
  return svg;
}

function buildCoinCard(coin) {
  const card = el('article', 'coin-card');
  const head = el('div', 'coin-head');
  head.appendChild(el('span', 'coin-name', coin.name));
  head.appendChild(el('span', 'coin-symbol', coin.symbol));
  card.appendChild(head);
  card.appendChild(el('div', 'coin-price', CalcRef.formatIdr(coin.price_idr)));
  const change = el('div', 'coin-change');
  change.appendChild(document.createTextNode('Since yesterday: '));
  const pct = coin.change_24h_pct;
  const pctSpan = el(
    'span',
    pct === null || pct === undefined ? '' : pct >= 0 ? 'up' : 'down',
    CalcRef.formatChangePct(pct)
  );
  change.appendChild(pctSpan);
  card.appendChild(change);
  if (coin.sparkline_7d && coin.sparkline_7d.length > 1) {
    card.appendChild(buildSparkline(coin.sparkline_7d));
    card.appendChild(el('div', 'coin-change', 'Last 7 days (shape only)'));
  }
  return card;
}

function formatSupply(supplyUiString) {
  if (typeof supplyUiString !== 'string') return '—';
  const parts = supplyUiString.split('.');
  const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return parts.length > 1 ? intPart + ',' + parts[1] : intPart;
}

// On-chain mint facts read directly from Solana (public RPC, read-only).
// Every value is inserted with textContent, so even a hostile RPC response
// renders as inert text.
function buildOnChainSection(token) {
  const box = el('div', 'onchain-box');
  box.appendChild(el('div', 'onchain-title', 'On-chain check — read directly from Solana'));
  if (token.onchain) {
    const oc = token.onchain;
    box.appendChild(
      el(
        'p',
        'onchain-line',
        '✓ This account is a real SPL token mint on Solana mainnet' +
          (oc.program === 'spl-token-2022' ? ' (Token-2022 program).' : '.')
      )
    );
    box.appendChild(
      el(
        'p',
        'onchain-line',
        'Total supply: ' + formatSupply(oc.supply_ui_string) + ' tokens · Decimals: ' + oc.decimals
      )
    );
    box.appendChild(
      el(
        'p',
        'onchain-note',
        'Supply and decimals are the mint’s own on-chain numbers (they say how many tokens exist, not what they are worth). ' +
          'Read via ' + (oc.endpoint || 'public Solana RPC') + ' (getAccountInfo + getTokenSupply, read-only — no wallet connected)' +
          (oc.slot ? ' at slot ' + oc.slot : '') +
          ', ' + (oc.mode === 'live' ? 'fetched ' : 'recorded ') + oc.recorded_at + '.'
      )
    );
  } else if (token.onchain_error) {
    box.appendChild(
      el('p', 'onchain-line', 'The on-chain check could not be completed: ' + token.onchain_error)
    );
  } else {
    return null;
  }
  return box;
}

function buildTokenResult(token) {
  const wrap = el('div', 'token-result');
  const title = (token.name || 'Unknown token') +
    (token.symbol ? ' (' + token.symbol + ')' : '');
  wrap.appendChild(el('div', 'token-name', title));
  wrap.appendChild(
    el('div', 'token-price-idr', CalcRef.formatIdr(token.price_idr_derived) + ' per token')
  );
  wrap.appendChild(
    el(
      'div',
      'token-detail',
      'USD price from CoinGecko onchain data: $' +
        (token.price_usd === null ? '—' : token.price_usd.toLocaleString('en-US', { maximumFractionDigits: 6 }))
    )
  );
  wrap.appendChild(el('div', 'token-detail', 'Mint address: ' + token.mint));
  const formula = el('p', 'formula');
  formula.textContent =
    'How the Rupiah number is worked out: CoinGecko reports this token in USD only, so ' +
    'IDR value = USD price x ' +
    CalcRef.formatIdr(token.idr_per_usd) +
    ' per USD. That rate is the SOL price ratio (IDR / USD) from CoinGecko at fetch time (' +
    token.recorded_at +
    '). It is a translation of the USD price, not a separate Rupiah market price.';
  wrap.appendChild(formula);
  const onchain = buildOnChainSection(token);
  if (onchain) wrap.appendChild(onchain);
  return wrap;
}

function parseUserAmount(text) {
  if (typeof text !== 'string') return null;
  const cleaned = text.trim().replace(/[_\s]/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 && num <= 1e15 ? num : null;
}

// Honest local lookup: only the recorded example tokens exist in this demo.
// Returns { token } on a hit, or { error } with a truthful message.
function lookupDemoToken(data, mint) {
  if (!mint) return { error: 'Paste a Solana mint address first.' };
  if (!MINT_PATTERN.test(mint)) {
    return {
      error:
        'That does not look like a Solana mint address (base58, 32-44 characters). ' +
        'Check for typos and try again.',
    };
  }
  const token = (data.tokens || []).find((t) => t.mint === mint);
  if (!token) {
    return {
      error:
        'This address is not in the demo data. The static demo only contains ' +
        (data.tokens || []).length +
        ' recorded example tokens (snapshot ' +
        data.recorded_at +
        ') and makes no live lookups, so it cannot check this token. ' +
        'Run the app locally in live mode to check any mint.',
    };
  }
  return { token };
}

function init() {
  const data = window.DEMO_DATA;
  const boardTop = document.getElementById('board-top');
  const boardSolana = document.getElementById('board-solana');
  const modeLine = document.getElementById('mode-line');
  const boardTime = document.getElementById('board-time');
  const calcCoin = document.getElementById('calc-coin');
  const calcIdr = document.getElementById('calc-idr');
  const calcCoinAmount = document.getElementById('calc-coin-amount');
  const calcCoinLabel = document.getElementById('calc-coin-label');
  const calcSummary = document.getElementById('calc-summary');
  const calcEquivalents = document.getElementById('calc-equivalents');
  const mintInput = document.getElementById('mint-input');
  const mintButton = document.getElementById('mint-button');
  const mintResult = document.getElementById('mint-result');

  if (!data) {
    modeLine.textContent = 'Recorded demo data failed to load.';
    return;
  }

  const snapshotDate = data.recorded_at.slice(0, 10);
  modeLine.textContent =
    'Static demo with recorded CoinGecko data — snapshot ' +
    snapshotDate +
    ' (' +
    data.recorded_at +
    '). No API key, no live prices; this page makes no network requests.';
  boardTime.textContent = ' Snapshot recorded at ' + data.recorded_at + '.';

  let coins = [];

  function selectedCoin() {
    return coins.find((c) => c.id === calcCoin.value) || coins[0];
  }

  function renderEquivalents(idrAmount) {
    while (calcEquivalents.firstChild) {
      calcEquivalents.removeChild(calcEquivalents.firstChild);
    }
    CalcRef.equivalentsFor(idrAmount).forEach((item) => {
      const li = document.createElement('li');
      const countText =
        item.count >= 100
          ? Math.round(item.count).toLocaleString('en-US')
          : item.count.toFixed(1).replace(/\.0$/, '');
      li.textContent =
        'about ' +
        countText +
        ' ' +
        item.label +
        ' (illustration at ' +
        CalcRef.formatIdr(item.idrEach) +
        ' each)';
      calcEquivalents.appendChild(li);
    });
  }

  function updateFromIdr() {
    const coin = selectedCoin();
    if (!coin) return;
    const idr = parseUserAmount(calcIdr.value);
    if (idr === null) {
      calcSummary.textContent = 'Type an amount in Rupiah, for example 100000.';
      renderEquivalents(0);
      return;
    }
    const amount = CalcRef.idrToCoin(idr, coin.price_idr);
    calcCoinAmount.value = amount === null ? '' : String(Number(amount.toPrecision(10)));
    calcSummary.textContent =
      CalcRef.formatIdr(idr) +
      ' is about ' +
      CalcRef.formatCoinAmount(amount) +
      ' ' +
      coin.symbol.toUpperCase() +
      ' at ' +
      CalcRef.formatIdr(coin.price_idr) +
      ' per coin. That is roughly:';
    renderEquivalents(idr);
  }

  function updateFromCoin() {
    const coin = selectedCoin();
    if (!coin) return;
    const amount = parseUserAmount(calcCoinAmount.value);
    if (amount === null) {
      calcSummary.textContent = 'Type a coin amount, for example 0.5.';
      renderEquivalents(0);
      return;
    }
    const idr = CalcRef.coinToIdr(amount, coin.price_idr);
    calcIdr.value = idr === null ? '' : String(Math.round(idr));
    calcSummary.textContent =
      CalcRef.formatCoinAmount(amount) +
      ' ' +
      coin.symbol.toUpperCase() +
      ' is about ' +
      CalcRef.formatIdr(idr) +
      ' at ' +
      CalcRef.formatIdr(coin.price_idr) +
      ' per coin. That is roughly:';
    renderEquivalents(idr || 0);
  }

  function onCoinChange() {
    const coin = selectedCoin();
    if (coin) {
      calcCoinLabel.textContent = 'Amount of ' + coin.name + ' (' + coin.symbol.toUpperCase() + ')';
    }
    updateFromIdr();
  }

  function checkMint() {
    const mint = mintInput.value.trim();
    while (mintResult.firstChild) mintResult.removeChild(mintResult.firstChild);
    const result = lookupDemoToken(data, mint);
    if (result.error) {
      mintResult.appendChild(el('p', 'error', result.error));
      return;
    }
    mintResult.appendChild(buildTokenResult(result.token));
  }

  mintButton.addEventListener('click', checkMint);
  mintInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') checkMint();
  });
  document.getElementById('mint-example-sol').addEventListener('click', () => {
    mintInput.value = 'So11111111111111111111111111111111111111112';
    checkMint();
  });
  document.getElementById('mint-example-usdc').addEventListener('click', () => {
    mintInput.value = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    checkMint();
  });
  calcCoin.addEventListener('change', onCoinChange);
  calcIdr.addEventListener('input', updateFromIdr);
  calcCoinAmount.addEventListener('input', updateFromCoin);

  data.top.forEach((coin) => boardTop.appendChild(buildCoinCard(coin)));
  data.solana_ecosystem.forEach((coin) =>
    boardSolana.appendChild(buildCoinCard(coin))
  );
  const seen = new Set();
  coins = data.top.concat(data.solana_ecosystem).filter((coin) => {
    if (seen.has(coin.id) || !(coin.price_idr > 0)) return false;
    seen.add(coin.id);
    return true;
  });
  coins.forEach((coin) => {
    const option = document.createElement('option');
    option.value = coin.id;
    option.textContent = coin.name + ' (' + coin.symbol.toUpperCase() + ')';
    calcCoin.appendChild(option);
  });
  const sol = coins.find((c) => c.id === 'solana');
  if (sol) calcCoin.value = sol.id;
  onCoinChange();

  const params = new URLSearchParams(window.location.search);
  const mintParam = params.get('mint');
  if (mintParam) {
    mintInput.value = mintParam;
    checkMint();
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { buildCoinCard, buildTokenResult, buildOnChainSection, buildSparkline, parseUserAmount, lookupDemoToken, formatSupply };
}
