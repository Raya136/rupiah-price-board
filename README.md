# Rupiah Price Board

Crypto prices in **Indonesian Rupiah** for people who are just getting curious.
No account, no wallet, no jargon — just: *what does this coin cost in Rp?*

Built for the **Long Tail hackathon (Consumer Apps track)**, Superteam × CoinGecko.
Differences from the reference build: the Builder Kit's Consumer Apps recipe
is a wallet interface (paste or connect a wallet; holdings, PnL, and safety
badges in USD), while this app takes no wallet at all — it is a beginner
price board in Indonesian Rupiah with a rupiah calculator and a Solana mint
check.
Prices are [Powered by CoinGecko API](https://www.coingecko.com/en/api).
**Not financial advice** — this app only translates public price data into Rupiah
and everyday comparisons. It never recommends buying or selling anything.

![Price board](docs/screenshots/01-price-board.png)

## What it does

1. **Prices in Rupiah** — the biggest coins and Solana ecosystem coins, priced
   directly in IDR by CoinGecko, with the 24-hour move worded neutrally
   ("since yesterday: +0.53%") and a 7-day shape sparkline. Stablecoins and
   wrapped assets are filtered out of the Solana list (explicit id list plus a
   dollar-peg check in `lib/minimize.js`) so beginners see actual ecosystem coins.
2. **"How much is that, really?" calculator** — type Rupiah, see the coin amount
   (and back), plus everyday equivalents: cups of coffee, rice bowls
   (nasi bungkus), litres of motorcycle fuel. The equivalent prices are round
   **illustration constants** (Rp20.000 / Rp15.000 / Rp10.000), labeled as
   illustrations everywhere they appear — they are not live shop prices.
3. **Check a Solana token** — paste a Solana mint address and see the token's
   name, symbol, and price in Rupiah, plus an **on-chain check read directly
   from Solana**: whether the account really is an SPL token mint, its total
   supply, and its decimals. This only reads public data; it never connects
   a wallet. CoinGecko's onchain endpoint reports USD only, so the IDR
   value is derived and the formula is shown on screen:
   `IDR value = USD price × IDR-per-USD rate` (SOL IDR/USD ratio at fetch time).

![Full page with calculator and token check](docs/screenshots/02-full-page.png)
![Mobile view](docs/screenshots/03-mobile.png)

## Run it (demo, no API key needed)

Requires Node.js 18 or newer (tested with Node.js v24.x). There are
**zero dependencies** — nothing to install.

```bash
npm test
npm start
```

Then open http://127.0.0.1:4173/ in your browser.

`npm start` runs in **replay mode**: it serves recorded, minimized CoinGecko
responses from `fixtures/` (recorded 2026-12-09), so the demo works offline
with no key. The token check in replay mode contains two recorded examples
(Wrapped SOL and USDC) including their recorded on-chain mint data (supply,
decimals, mint confirmation, read from Solana RPC at recording time); other
mints return an honest message explaining that live mode is needed.

## Static demo (no server, no API key)

`docs/` is a fully static version of the same three features, built for
GitHub Pages: it embeds the recorded fixture data (`docs/data.js`, generated
by `node scripts/build-demo.mjs`) and makes **zero network requests** — no
API key, no live prices, snapshot date labeled on the page. The token check
in the static demo only knows the two recorded examples and says so honestly
for any other mint. Open `docs/index.html` through any static file server,
for example:

```bash
python3 -m http.server 8000 --directory docs
```

## Run it live (your own CoinGecko key)

Copy `.env.example` to `.env` for reference, then pass the key through the
environment (the server reads environment variables only, never a file):

```bash
COINGECKO_API_KEY=your-key-here npm run start:live
```

- `COINGECKO_API_PLAN=pro` (default) uses `pro-api.coingecko.com`;
  set `COINGECKO_API_PLAN=demo` for a free Demo key on `api.coingecko.com`.
- `SOLANA_RPC_URL` sets the Solana RPC endpoint for the read-only on-chain
  mint check (default `https://api.mainnet-beta.solana.com`, the public
  endpoint — no key needed, but shared and rate-limited; set your own
  endpoint if you hit its limits).
- `PORT` changes the port (default 4173). The server binds `127.0.0.1` only.

To re-record the replay fixtures with fresh data:

```bash
COINGECKO_API_KEY=your-key-here node scripts/record-fixtures.mjs
node scripts/record-rpc-fixtures.mjs   # refreshes on-chain mint data only
```

Maintainer checks (privacy scan needs the operator terms file outside the repo,
passed explicitly via `PRIVACY_TERMS_FILE`; it fails closed without it):

```bash
PRIVACY_TERMS_FILE=/path/to/privacy_terms.txt node scripts/privacy_scan.mjs
node scripts/secret_scan.mjs
```

## How CoinGecko data is used

| Endpoint | Used for |
|---|---|
| `GET /coins/markets?vs_currency=idr&sparkline=true` | Price board: IDR price, 24h change, 7-day sparkline |
| `GET /coins/markets?vs_currency=idr&category=solana-ecosystem` | Solana ecosystem list (stable/wrapped filtered, see above) |
| `GET /simple/price?ids=solana&vs_currencies=idr,usd` | IDR-per-USD rate for the derived token conversion |
| `GET /onchain/networks/solana/tokens/{mint}` | Token check: name, symbol, USD price for a Solana mint |

IDR is a first-class `vs_currency` on CoinGecko, so board prices are real IDR
market prices, not conversions. Only the onchain token price needs the derived
conversion, and the UI shows that formula and fetch time next to the result.
Every data section carries a linked "Powered by CoinGecko API" attribution.

## How Solana is used

- The ecosystem board is CoinGecko's `solana-ecosystem` category.
- The token check resolves any Solana mint address through CoinGecko's onchain
  Solana endpoint for name/symbol/price.
- The token check also reads the mint **directly from Solana** via public
  JSON-RPC (read-only): `getAccountInfo` (jsonParsed) confirms the account
  is an SPL token mint (Token or Token-2022 program) and reports its
  decimals; `getTokenSupply` reports total supply. The UI shows the endpoint
  host, slot, and read/record time next to the result. Mint addresses are
  validated (base58, 32–44 chars) before any request; calls have an 8-second
  timeout, repeat lookups are cached for 30 seconds, and upstream calls are
  spaced to stay polite to the shared public endpoint. If the RPC read
  fails (rate limit, timeout, non-mint account), the page says so honestly
  and still shows the CoinGecko price. **No wallet connection, no signing,
  no transactions** — these are public reads anyone can make.
- In replay mode and the static demo, the on-chain section shows the
  recorded RPC responses for the two example mints (minimized to supply,
  decimals, program, slot, and read time; raw payloads are not stored).

## Safety choices

- All API strings are rendered with `textContent` only; there is no
  `innerHTML` anywhere in the frontend (asserted by tests, including a
  DOM-level test with a malicious token name and hostile RPC fields).
- Mint addresses are validated (base58, 32–44 chars) before any API path is
  formed; amounts are parsed strictly; static file serving is an allowlist.
- No external fonts, CDNs, or trackers; system fonts only. Server binds
  `127.0.0.1` only.
- No investment advice, no buy/sell signals, no profit claims, no rankings
  of "movers" — 24h change is shown as a neutral fact.

## Limitations (honest)

- Replay fixtures are a snapshot from 2026-12-09; prices will be stale.
  Live mode was only tested with 5 calls — rate-limit behavior under heavy
  use is untested, and there is no cache, so every live page load costs
  several API calls.
- The mint check's IDR value is a derived translation of the USD price using
  the SOL IDR/USD ratio at fetch time, not a Rupiah market price for that token.
- Everyday equivalents use fixed illustration prices; real coffee/rice/fuel
  prices vary by city and shop.
- The Solana ecosystem filter (explicit id list + dollar-peg check) is a
  beginner-UX choice; some legitimate ecosystem assets (liquid-staking and
  yield tokens) may still appear, and new stablecoins not yet on the list
  rely on the peg check to be excluded.
- The `solana-ecosystem` category id is assumed stable based on testing
  during the hackathon.
- The on-chain mint check uses the public Solana RPC endpoint by default,
  which is shared and rate-limited; under load it may refuse requests (the
  page reports this honestly). Supply/decimals describe how many tokens
  exist, not what they are worth, and a real mint account does not mean a
  token is safe or legitimate — anyone can create a mint.
- English UI only; an Indonesian-language version is future work.

## Built with AI tools

This project was built with AI tools; reviewed and owned by the entry owner.
All price figures shown by the app trace to CoinGecko API responses (recorded
fixtures in replay mode, live calls in live mode); on-chain mint figures
trace to Solana RPC reads (recorded responses in replay mode).

## License

MIT — see `LICENSE`. Price data: [Powered by CoinGecko API](https://www.coingecko.com/en/api).
On-chain mint data: public Solana RPC (read-only).
