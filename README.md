# Solana Move Explainer Agent

![Solana Move Explainer Agent](assets/demo-screenshot.png)

An **AI-style research / monitoring agent** that answers one question for any
Solana token: **“Why did it move?”** — with every number traceable to a named
CoinGecko field, ranked driver hypotheses, an honest missing-data list, local
watch rules with alerts, and an exportable decision log.

Built for the **Superteam × CoinGecko Long Tail hackathon — AI Agents track**
(worldwide; submission deadline 16 Dec, 06:59 WIB; prizes 3,000 / 2,000 /
1,250 USDC). It is a distinct build from the sibling entries *Solana Risk
Radar* (a static risk score) and *Solana Liquidity Atlas* (a liquidity map):
this one is an **agent workflow** — Observe → Attribute → Verify → Watch.

**English is the default UI language**, with an EN / ID toggle for Indonesian
users. The generated memo is in English so it can be shared with global teams.

> Research memo from public market data. **Not financial advice**, not a
> contract security audit, not a buy/sell signal. No wallet is connected and
> nothing trades.

## The agent loop

1. **Observe** — resolve the input (name, symbol, CoinGecko id, or a raw
   Solana mint address) and fetch four CoinGecko views of the token:
   markets, coin detail, 7-day market chart, and Solana onchain pools.
2. **Attribute** — deterministic, threshold-documented rules in `agent.js`
   rank driver hypotheses: volume-led move, volume surge vs its own 7-day
   baseline, low-conviction drift, thin-liquidity amplification, single-pool
   concentration, net buy/sell pressure, multi-window momentum, intraday
   reversal, dilution overhang, bounce-from-deep-below-ATH. Each hypothesis
   lists evidence *for* and *against* — counter-evidence is never hidden.
3. **Verify** — an evidence table shows every metric, its value, and the
   exact CoinGecko endpoint + field (or the derivation formula) it came
   from. **Confidence (0–100) is scored only from data completeness**, and
   anything missing (e.g. pools without an API key) is listed explicitly.
   Missing inputs are never invented, estimated, or back-filled.
4. **Watch** — the agent suggests watch rules anchored to the current
   snapshot (1h/24h move, volume/market-cap doubling, pool-reserve −20%,
   buy/sell imbalance). Rules and the decision log live in `localStorage`
   only; alerts evaluate on each new memo, and the log exports as Markdown
   or JSON for sharing with a team.

An **offline sample** mode (`?demo=1` or the button) runs the full pipeline
on a clearly labelled fixture — useful for judges, demos, and rate-limit
moments. Sample numbers are flagged in the UI, the memo, and every export.

## Run it

Requires Node.js 18+ (zero npm dependencies).

```bash
npm start
# open http://localhost:4175
```

Default mode is CoinGecko public **keyless** access: search, markets,
detail, and market chart work under strict rate limits, but the onchain
pools endpoint typically returns HTTP 401 without a key. The app detects
that and reports pool data as missing instead of failing.

For pool liquidity / buy-sell flow and higher limits, pass a key through the
environment — the local server injects it and never sends it to the browser
(see `.env.example`; never commit a real key):

```bash
# Demo (free) plan
COINGECKO_PLAN=demo COINGECKO_API_KEY=<your key> npm start

# Analyst / Lite / Pro / Enterprise (paid) plans
COINGECKO_PLAN=analyst COINGECKO_API_KEY=<your key> npm start
```

- Demo: base `https://api.coingecko.com/api/v3`, header `x-cg-demo-api-key`.
- Paid: base `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`.
- Pure static hosting (GitHub Pages / Vercel static / Netlify) also works:
  outside localhost the app calls the CoinGecko public API keyless.
  `config.example.js` can override `apiBase`; never put a key in a browser
  file — for a keyed public deployment run `server.mjs` (or an equivalent
  serverless function) with the key in hosting secrets.

## How CoinGecko is used (core data source)

| Agent need | CoinGecko endpoint |
|---|---|
| Resolve name/symbol → coin | `GET /search?query=…` |
| Price, market cap, FDV, volume, 1h/24h/7d/30d changes, ATH distance, rank | `GET /coins/markets?vs_currency=usd&ids=…&price_change_percentage=1h,24h,7d,30d` |
| Categories, Solana mint, homepage | `GET /coins/{id}` |
| Resolve a raw Solana mint → coin | `GET /coins/solana/contract/{contract_address}` |
| 7d price/volume series → volatility, drawdown, volume baseline | `GET /coins/{id}/market_chart?vs_currency=usd&days=7` |
| Solana pool reserve, DEX, pool volume, 24h buys/sells | `GET /onchain/networks/solana/tokens/{token_address}/pools` |

The local proxy (`server.mjs`) forwards **only** those six read-only endpoint
patterns (GET only) and blocks path traversal and secret files. Derived
metrics (volume/market cap, reserve/market cap, top-pool share, buy/sell
imbalance, volume vs 7-day median, daily volatility σ, max drawdown) are
computed in `agent.js` from those fields, with the formula named in the
evidence table.

## How Solana is used

Solana is the onchain half of the explanation: the mint comes from CoinGecko
detail (`platforms.solana`), pool reserve / concentration / buy-sell flow
come from CoinGecko's onchain Solana pools endpoint, and evidence links
point to the token on Solscan and to the raw pools API response. The agent
is read-only — no RPC writes, no wallet, no signing.

## Tests

```bash
npm test            # agent-logic unit tests + local server smoke (no network)
npm run smoke:live  # real CoinGecko via the proxy (pools may 401 keyless)
```

In proxied environments: `NODE_USE_ENV_PROXY=1 npm run smoke:live`.

## Structure

```
index.html          agent console UI (EN default, EN/ID toggle)
styles.css          dark console theme, responsive 3-column → stacked
app.js              Observe orchestration, rendering, watch rules, log, sample
agent.js            pure reasoning core (browser + Node): memo, hypotheses,
                    confidence, watch evaluation, Markdown/JSON export
server.mjs          static server + allowlisted CoinGecko proxy (env key)
config.example.js   optional static-hosting apiBase override
.env.example        COINGECKO_PLAN / COINGECKO_API_KEY / PORT template
test/agent.test.mjs unit tests for attribution, honesty, watch, export
test/smoke.mjs      local HTTP smoke (health, static, allowlist, traversal)
test/live-smoke.mjs live CoinGecko check through the proxy
assets/logo.svg     logo
assets/demo-screenshot.png  offline-sample screenshot
```

## Honesty rules (by design)

- Every number is copied from a CoinGecko field or derived by a formula
  printed next to it.
- Missing data lowers confidence and is listed; it is never guessed.
- Hypotheses show counter-evidence when flow and price disagree.
- Sample data is labelled in the UI and in every export.
- Watch alerts never fire on missing data.
