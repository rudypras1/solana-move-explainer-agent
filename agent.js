'use strict';
/*
 * Solana Move Explainer Agent — pure reasoning core.
 * Shared by the browser UI (window.MoveAgent) and Node tests (module.exports).
 *
 * Grounding rule: every number in a memo is either copied from a CoinGecko
 * response field or derived by a documented formula from those fields.
 * Missing inputs stay missing — they are listed, never invented.
 */

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const numOrNull = (v) => (isNum(v) ? v : null);
const ratio = (a, b) => (isNum(a) && isNum(b) && b !== 0 ? a / b : null);

function fmtUSD(v) {
  if (!isNum(v)) return 'n/a';
  const abs = Math.abs(v);
  if (abs >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
  if (abs >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
  if (abs >= 1e3) return '$' + (v / 1e3).toFixed(2) + 'K';
  if (abs >= 1) return '$' + v.toFixed(2);
  if (abs === 0) return '$0';
  return '$' + v.toPrecision(3);
}
function fmtPct(v, digits = 2) {
  if (!isNum(v)) return 'n/a';
  return (v > 0 ? '+' : '') + v.toFixed(digits) + '%';
}
function fmtRatio(v, digits = 3) {
  if (!isNum(v)) return 'n/a';
  return v.toFixed(digits) + 'x';
}
function fmtInt(v) {
  if (!isNum(v)) return 'n/a';
  return Math.round(v).toLocaleString('en-US');
}

function median(values) {
  const xs = values.filter(isNum).slice().sort((a, b) => a - b);
  if (!xs.length) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
}

/* Derived metrics from a 7-day CoinGecko market_chart payload. */
function chartMetrics(chart) {
  const out = { points: 0, volatilityDailyPct: null, maxDrawdown7dPct: null, volumeVsBaseline: null, range7dPct: null };
  if (!chart || !Array.isArray(chart.prices) || chart.prices.length < 3) return out;
  const prices = chart.prices.map((p) => p[1]).filter(isNum);
  out.points = prices.length;
  if (prices.length >= 3) {
    // Resample to roughly daily closes (chart points are hourly for 7d).
    const step = Math.max(1, Math.floor(prices.length / 7));
    const closes = [];
    for (let i = 0; i < prices.length; i += step) closes.push(prices[i]);
    if (closes[closes.length - 1] !== prices[prices.length - 1]) closes.push(prices[prices.length - 1]);
    const returns = [];
    for (let i = 1; i < closes.length; i++) {
      if (closes[i - 1] > 0) returns.push(((closes[i] - closes[i - 1]) / closes[i - 1]) * 100);
    }
    if (returns.length >= 2) {
      const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
      const variance = returns.reduce((a, b) => a + (b - mean) ** 2, 0) / returns.length;
      out.volatilityDailyPct = Math.sqrt(variance);
    }
    let peak = prices[0];
    let maxDd = 0;
    for (const p of prices) {
      if (p > peak) peak = p;
      if (peak > 0) maxDd = Math.min(maxDd, ((p - peak) / peak) * 100);
    }
    out.maxDrawdown7dPct = maxDd;
    const lo = Math.min(...prices);
    const hi = Math.max(...prices);
    out.range7dPct = lo > 0 ? ((hi - lo) / lo) * 100 : null;
  }
  if (Array.isArray(chart.total_volumes) && chart.total_volumes.length >= 8) {
    const vols = chart.total_volumes.map((p) => p[1]).filter(isNum);
    if (vols.length >= 8) {
      const latest = vols[vols.length - 1];
      const baseline = median(vols.slice(0, -1));
      out.volumeVsBaseline = ratio(latest, baseline);
    }
  }
  return out;
}

/* Aggregate CoinGecko onchain pool rows for one Solana token. */
function poolMetrics(pools) {
  const out = {
    poolCount: 0, reserveTotalUsd: null, topPoolSharePct: null, topPoolName: null,
    topDex: null, buys24h: null, sells24h: null, buySellImbalancePct: null,
    poolVolume24hUsd: null,
  };
  const rows = pools && Array.isArray(pools.data) ? pools.data : [];
  if (!rows.length) return out;
  out.poolCount = rows.length;
  let reserve = 0; let reserveSeen = false;
  let volume = 0; let volumeSeen = false;
  let buys = 0; let sells = 0; let txSeen = false;
  let top = null;
  for (const row of rows) {
    const a = row.attributes || {};
    const r = numOrNull(a.reserve_in_usd != null ? Number(a.reserve_in_usd) : null);
    if (isNum(r)) { reserve += r; reserveSeen = true; if (!top || r > top.reserve) top = { reserve: r, name: a.name || null, dex: row.relationships?.dex?.data?.id || null }; }
    const v = a.volume_usd ? numOrNull(Number(a.volume_usd.h24)) : null;
    if (isNum(v)) { volume += v; volumeSeen = true; }
    const tx = a.transactions && a.transactions.h24;
    if (tx && isNum(tx.buys) && isNum(tx.sells)) { buys += tx.buys; sells += tx.sells; txSeen = true; }
  }
  if (reserveSeen) out.reserveTotalUsd = reserve;
  if (volumeSeen) out.poolVolume24hUsd = volume;
  if (top && reserveSeen && reserve > 0) {
    out.topPoolSharePct = (top.reserve / reserve) * 100;
    out.topPoolName = top.name;
    out.topDex = top.dex;
  }
  if (txSeen) {
    out.buys24h = buys;
    out.sells24h = sells;
    out.buySellImbalancePct = buys + sells > 0 ? ((buys - sells) / (buys + sells)) * 100 : null;
  }
  return out;
}

function directionOf(pct) {
  if (!isNum(pct)) return 'unknown';
  if (pct > 0.5) return 'up';
  if (pct < -0.5) return 'down';
  return 'flat';
}
function magnitudeLabel(pct) {
  if (!isNum(pct)) return 'unknown size';
  const a = Math.abs(pct);
  if (a < 1) return 'barely moved';
  if (a < 5) return 'moved modestly';
  if (a < 20) return 'moved sharply';
  if (a < 50) return 'moved violently';
  return 'moved extremely';
}

/**
 * Build a why-it-moved memo.
 * input: { market, detail, pools, chart, fetchedAt, sample }
 *   market — one row of GET /coins/markets (or null)
 *   detail — GET /coins/{id} payload (or null)
 *   pools  — GET /onchain/networks/solana/tokens/{mint}/pools payload (or null)
 *   chart  — GET /coins/{id}/market_chart?days=7 payload (or null)
 */
function buildMemo(input) {
  const { market = null, detail = null, pools = null, chart = null } = input || {};
  const fetchedAt = (input && input.fetchedAt) || new Date().toISOString();
  const sample = Boolean(input && input.sample);
  const src = sample ? 'sample fixture (offline demo, not live)' : null;

  const m = market || {};
  const md = (detail && detail.market_data) || {};
  const price = numOrNull(m.current_price) ?? numOrNull(md.current_price && md.current_price.usd);
  const marketCap = numOrNull(m.market_cap) ?? numOrNull(md.market_cap && md.market_cap.usd);
  const fdv = numOrNull(m.fully_diluted_valuation) ?? numOrNull(md.fully_diluted_valuation && md.fully_diluted_valuation.usd);
  const volume24h = numOrNull(m.total_volume) ?? numOrNull(md.total_volume && md.total_volume.usd);
  const ch1h = numOrNull(m.price_change_percentage_1h_in_currency);
  const ch24h = numOrNull(m.price_change_percentage_24h_in_currency) ?? numOrNull(m.price_change_percentage_24h);
  const ch7d = numOrNull(m.price_change_percentage_7d_in_currency);
  const ch30d = numOrNull(m.price_change_percentage_30d_in_currency);
  const athChange = numOrNull(m.ath_change_percentage) ?? numOrNull(md.ath_change_percentage && md.ath_change_percentage.usd);
  const rank = numOrNull(m.market_cap_rank) ?? numOrNull(detail && detail.market_cap_rank);
  const mint = (detail && detail.platforms && detail.platforms.solana) || null;
  const categories = detail && Array.isArray(detail.categories) ? detail.categories.filter(Boolean) : [];

  const cm = chartMetrics(chart);
  const pm = poolMetrics(pools);

  const metrics = {
    price, marketCap, fdv, volume24h, ch1h, ch24h, ch7d, ch30d, athChange, rank,
    volumeToMcap: ratio(volume24h, marketCap),
    fdvToMcap: ratio(fdv, marketCap),
    reserveTotalUsd: pm.reserveTotalUsd,
    reserveToMcap: ratio(pm.reserveTotalUsd, marketCap),
    reserveToVolume: ratio(pm.reserveTotalUsd, volume24h),
    topPoolSharePct: pm.topPoolSharePct,
    poolCount: pm.poolCount || null,
    buys24h: pm.buys24h, sells24h: pm.sells24h,
    buySellImbalancePct: pm.buySellImbalancePct,
    poolVolume24hUsd: pm.poolVolume24hUsd,
    poolShareOfVolume: ratio(pm.poolVolume24hUsd, volume24h),
    volatilityDailyPct: cm.volatilityDailyPct,
    maxDrawdown7dPct: cm.maxDrawdown7dPct,
    volumeVsBaseline: cm.volumeVsBaseline,
    range7dPct: cm.range7dPct,
  };

  const missing = [];
  if (!market) missing.push('CoinGecko /coins/markets row (price, market cap, window changes)');
  if (ch1h == null) missing.push('1h price change');
  if (ch7d == null) missing.push('7d price change');
  if (ch30d == null) missing.push('30d price change');
  if (!detail) missing.push('CoinGecko /coins/{id} detail (categories, Solana mint, links)');
  if (detail && !mint) missing.push('Solana mint address in detail.platforms.solana — pool lookup skipped');
  if (!pools) missing.push('CoinGecko onchain Solana pools (reserve liquidity, DEX, buy/sell counts) — endpoint needs an API key on most plans');
  else if (!pm.poolCount) missing.push('Onchain pools returned empty for this mint');
  if (pools && pm.poolCount && pm.buys24h == null) missing.push('Pool buy/sell transaction counts (24h)');
  if (!chart) missing.push('CoinGecko /coins/{id}/market_chart 7d series (volatility, volume baseline)');
  if (fdv == null) missing.push('Fully diluted valuation');
  if (athChange == null) missing.push('Distance from all-time high');

  const evidence = [];
  const addEv = (metric, value, display, source) => {
    if (value != null) evidence.push({ metric, value, display, source: src || source });
  };
  addEv('Price (USD)', price, fmtUSD(price), 'CoinGecko GET /coins/markets · current_price');
  addEv('Price change 1h', ch1h, fmtPct(ch1h), 'CoinGecko GET /coins/markets · price_change_percentage_1h_in_currency');
  addEv('Price change 24h', ch24h, fmtPct(ch24h), 'CoinGecko GET /coins/markets · price_change_percentage_24h_in_currency');
  addEv('Price change 7d', ch7d, fmtPct(ch7d), 'CoinGecko GET /coins/markets · price_change_percentage_7d_in_currency');
  addEv('Price change 30d', ch30d, fmtPct(ch30d), 'CoinGecko GET /coins/markets · price_change_percentage_30d_in_currency');
  addEv('Market cap', marketCap, fmtUSD(marketCap), 'CoinGecko GET /coins/markets · market_cap');
  addEv('Market cap rank', rank, '#' + fmtInt(rank), 'CoinGecko GET /coins/markets · market_cap_rank');
  addEv('24h volume (all venues)', volume24h, fmtUSD(volume24h), 'CoinGecko GET /coins/markets · total_volume');
  addEv('Volume / market cap (derived)', metrics.volumeToMcap, fmtRatio(metrics.volumeToMcap), 'Derived: total_volume ÷ market_cap');
  addEv('FDV / market cap (derived)', metrics.fdvToMcap, fmtRatio(metrics.fdvToMcap), 'Derived: fully_diluted_valuation ÷ market_cap');
  addEv('Distance from ATH', athChange, fmtPct(athChange), 'CoinGecko GET /coins/markets · ath_change_percentage');
  addEv('Solana pool reserve (sum)', pm.reserveTotalUsd, fmtUSD(pm.reserveTotalUsd), 'CoinGecko GET /onchain/networks/solana/tokens/{mint}/pools · Σ reserve_in_usd');
  addEv('Reserve / market cap (derived)', metrics.reserveToMcap, fmtRatio(metrics.reserveToMcap), 'Derived: Σ pool reserve ÷ market_cap');
  addEv('Top pool share of reserve', pm.topPoolSharePct, fmtPct(pm.topPoolSharePct, 1).replace('+', ''), 'CoinGecko onchain pools · top reserve ÷ Σ reserve');
  addEv('Pool buys / sells 24h', pm.buys24h != null ? pm.buys24h - pm.sells24h : null,
    pm.buys24h != null ? `${fmtInt(pm.buys24h)} buys / ${fmtInt(pm.sells24h)} sells` : 'n/a',
    'CoinGecko onchain pools · Σ transactions.h24');
  addEv('Buy/sell imbalance 24h (derived)', pm.buySellImbalancePct, fmtPct(pm.buySellImbalancePct, 1),
    'Derived: (buys − sells) ÷ (buys + sells)');
  addEv('Latest volume vs 7d median (derived)', cm.volumeVsBaseline, fmtRatio(cm.volumeVsBaseline, 2),
    'CoinGecko GET /coins/{id}/market_chart · total_volumes, latest ÷ median(prior)');
  addEv('Daily volatility, 7d (derived)', cm.volatilityDailyPct, isNum(cm.volatilityDailyPct) ? cm.volatilityDailyPct.toFixed(2) + '% σ' : 'n/a',
    'CoinGecko market_chart prices · stdev of ~daily returns');
  addEv('Max drawdown inside 7d (derived)', cm.maxDrawdown7dPct, fmtPct(cm.maxDrawdown7dPct),
    'CoinGecko market_chart prices · worst peak-to-trough');

  // ---- Attribution hypotheses (deterministic, threshold-documented) ----
  const hypotheses = [];
  const dir24 = directionOf(ch24h);

  if (isNum(metrics.volumeToMcap) && metrics.volumeToMcap >= 0.15) {
    hypotheses.push({
      id: 'volume-led', title: 'Volume-led move: heavy turnover relative to size',
      support: [`24h volume is ${fmtRatio(metrics.volumeToMcap)} of market cap (${fmtUSD(volume24h)} vs ${fmtUSD(marketCap)}) — above the 0.15x heavy-turnover threshold.`],
      counter: isNum(cm.volumeVsBaseline) && cm.volumeVsBaseline < 1
        ? [`But latest chart volume is only ${fmtRatio(cm.volumeVsBaseline, 2)} of its 7d median, so the burst may already be fading.`] : [],
      confidence: metrics.volumeToMcap >= 0.5 ? 'high' : 'medium',
    });
  } else if (isNum(metrics.volumeToMcap) && metrics.volumeToMcap < 0.03 && dir24 !== 'flat' && dir24 !== 'unknown') {
    hypotheses.push({
      id: 'low-conviction', title: 'Low-conviction drift: price moved on thin turnover',
      support: [`24h volume is only ${fmtRatio(metrics.volumeToMcap)} of market cap — below the 0.03x thin-turnover threshold, so few dollars moved the price ${fmtPct(ch24h)}.`],
      counter: [],
      confidence: 'medium',
    });
  }

  if (isNum(cm.volumeVsBaseline) && cm.volumeVsBaseline >= 2) {
    hypotheses.push({
      id: 'volume-surge', title: 'Volume surge vs its own 7-day baseline',
      support: [`Latest market_chart volume point is ${fmtRatio(cm.volumeVsBaseline, 2)} the median of the prior 7d points (≥2x = surge).`],
      counter: [],
      confidence: cm.volumeVsBaseline >= 4 ? 'high' : 'medium',
    });
  }

  if (isNum(metrics.reserveToMcap) && metrics.reserveToMcap < 0.02) {
    hypotheses.push({
      id: 'thin-liquidity', title: 'Thin-liquidity amplification on Solana pools',
      support: [`Summed Solana pool reserve ${fmtUSD(pm.reserveTotalUsd)} is only ${fmtRatio(metrics.reserveToMcap)} of market cap (<0.02x), so modest orders can swing price.`],
      counter: isNum(metrics.poolShareOfVolume) && metrics.poolShareOfVolume < 0.2
        ? [`Onchain pool volume is only ${fmtPct(metrics.poolShareOfVolume * 100, 0).replace('+', '')} of reported 24h volume, so most trading may be offchain.`] : [],
      confidence: 'medium',
    });
  }

  if (isNum(pm.topPoolSharePct) && pm.topPoolSharePct >= 70 && pm.poolCount > 1) {
    hypotheses.push({
      id: 'pool-concentration', title: 'Single-pool concentration risk',
      support: [`Top pool${pm.topPoolName ? ` (${pm.topPoolName})` : ''} holds ${pm.topPoolSharePct.toFixed(1)}% of summed reserve across ${pm.poolCount} pools (≥70%).`],
      counter: [],
      confidence: 'medium',
    });
  }

  if (isNum(pm.buySellImbalancePct) && Math.abs(pm.buySellImbalancePct) >= 15) {
    const buying = pm.buySellImbalancePct > 0;
    hypotheses.push({
      id: buying ? 'buy-pressure' : 'sell-pressure',
      title: buying ? 'Net buy pressure in Solana pools (24h)' : 'Net sell pressure in Solana pools (24h)',
      support: [`${fmtInt(pm.buys24h)} buys vs ${fmtInt(pm.sells24h)} sells → imbalance ${fmtPct(pm.buySellImbalancePct, 1)} (|x| ≥15% threshold).`],
      counter: dir24 !== 'unknown' && ((buying && dir24 === 'down') || (!buying && dir24 === 'up'))
        ? [`Price went ${dir24} over 24h despite this flow — flow and price disagree; treat with caution.`] : [],
      confidence: Math.abs(pm.buySellImbalancePct) >= 35 ? 'high' : 'medium',
    });
  }

  const windows = [['1h', ch1h], ['24h', ch24h], ['7d', ch7d], ['30d', ch30d]].filter(([, v]) => isNum(v));
  if (windows.length >= 3) {
    const signs = windows.map(([, v]) => Math.sign(v));
    const aligned = signs.every((s) => s === signs[0] && s !== 0);
    if (aligned) {
      hypotheses.push({
        id: 'multi-window-momentum', title: `Multi-window momentum: all windows point ${signs[0] > 0 ? 'up' : 'down'}`,
        support: [windows.map(([w, v]) => `${w} ${fmtPct(v)}`).join(' · ')],
        counter: [],
        confidence: 'medium',
      });
    } else if (isNum(ch1h) && isNum(ch24h) && Math.sign(ch1h) !== Math.sign(ch24h) && Math.abs(ch1h) >= 2) {
      hypotheses.push({
        id: 'intraday-reversal', title: 'Intraday reversal: last hour fights the 24h trend',
        support: [`1h ${fmtPct(ch1h)} vs 24h ${fmtPct(ch24h)} — short-term flow has flipped sign.`],
        counter: [],
        confidence: 'low',
      });
    }
  }

  if (isNum(metrics.fdvToMcap) && metrics.fdvToMcap >= 3) {
    hypotheses.push({
      id: 'dilution-overhang', title: 'Dilution overhang: FDV far above market cap',
      support: [`FDV/market cap is ${fmtRatio(metrics.fdvToMcap, 2)} (≥3x) — most supply is not yet in the circulating float, a structural headwind for rallies.`],
      counter: [],
      confidence: 'low',
    });
  }

  if (isNum(athChange) && athChange <= -80 && dir24 === 'up') {
    hypotheses.push({
      id: 'deep-below-ath-bounce', title: 'Bounce from deep below ATH, not a breakout',
      support: [`Price is still ${fmtPct(athChange)} from its all-time high, so a ${fmtPct(ch24h)} day is a recovery bounce, not new-high momentum.`],
      counter: [],
      confidence: 'low',
    });
  }

  if (!hypotheses.length) {
    hypotheses.push({
      id: 'no-signal', title: 'No dominant driver crossed its threshold',
      support: ['None of the volume, liquidity, flow, or momentum rules fired on the available data. The honest read is "unexplained / noise" until more data arrives.'],
      counter: [],
      confidence: 'low',
    });
  }

  // ---- Confidence from data completeness (never from vibes) ----
  const checks = [
    ['markets row', Boolean(market), 30],
    ['1h/7d/30d windows', [ch1h, ch7d, ch30d].filter(isNum).length >= 2, 15],
    ['detail + mint', Boolean(detail && mint), 15],
    ['onchain pools', Boolean(pm.poolCount), 20],
    ['buy/sell counts', pm.buys24h != null, 10],
    ['7d chart', cm.points >= 3, 10],
  ];
  const score = checks.reduce((acc, [, ok, w]) => acc + (ok ? w : 0), 0);
  const confidence = {
    score,
    label: score >= 80 ? 'high' : score >= 55 ? 'medium' : 'low',
    reasons: checks.map(([name, ok, w]) => `${ok ? '✓' : '✗'} ${name} (${w} pts)`),
  };

  const name = (market && market.name) || (detail && detail.name) || 'Unknown token';
  const symbol = ((market && market.symbol) || (detail && detail.symbol) || '').toUpperCase();
  const headline = isNum(ch24h)
    ? `${name}${symbol ? ` (${symbol})` : ''} ${magnitudeLabel(ch24h)}: ${fmtPct(ch24h)} in 24h` +
      (isNum(ch1h) ? `, ${fmtPct(ch1h)} in the last hour` : '') +
      (isNum(ch7d) ? `, ${fmtPct(ch7d)} over 7d` : '') + '.'
    : `${name}${symbol ? ` (${symbol})` : ''}: 24h change unavailable — memo built from partial data.`;

  const watchRulesSuggested = suggestWatchRules(metrics);

  return {
    token: { id: (market && market.id) || (detail && detail.id) || null, name, symbol, mint, categories, rank },
    fetchedAt, sample, headline, direction24h: dir24,
    metrics, evidence, hypotheses, missing, confidence, watchRulesSuggested,
    links: buildLinks({ id: (market && market.id) || (detail && detail.id), mint, detail }),
    disclaimer: 'Research memo from public market data. Not financial advice, not a contract audit, not a buy/sell signal.',
  };
}

function buildLinks({ id, mint, detail }) {
  const links = [];
  if (id) links.push({ label: 'CoinGecko coin page', url: `https://www.coingecko.com/en/coins/${id}` });
  if (mint) {
    links.push({ label: 'Solscan token', url: `https://solscan.io/token/${mint}` });
    links.push({ label: 'CoinGecko onchain pools (API)', url: `https://api.coingecko.com/api/v3/onchain/networks/solana/tokens/${mint}/pools` });
  }
  const homepage = detail && detail.links && Array.isArray(detail.links.homepage)
    ? detail.links.homepage.find(Boolean) : null;
  if (homepage) links.push({ label: 'Project homepage (from CoinGecko detail)', url: homepage });
  return links;
}

/* Suggested local watch rules, thresholds anchored to the current snapshot. */
function suggestWatchRules(metrics) {
  const rules = [];
  const base = Math.max(3, Math.min(15, Math.abs(metrics.ch24h || 5)));
  rules.push({ metric: 'ch1h', op: 'abs>=' , threshold: Number((base / 2).toFixed(1)), label: `1h move ≥ ${(base / 2).toFixed(1)}% either way` });
  rules.push({ metric: 'ch24h', op: 'abs>=', threshold: Number(base.toFixed(1)), label: `24h move ≥ ${base.toFixed(1)}% either way` });
  if (isNum(metrics.volumeToMcap)) {
    const t = Number((metrics.volumeToMcap * 2).toFixed(3));
    rules.push({ metric: 'volumeToMcap', op: '>=', threshold: t, label: `Volume/market cap ≥ ${t}x (2x current)` });
  }
  if (isNum(metrics.reserveTotalUsd)) {
    const t = Math.round(metrics.reserveTotalUsd * 0.8);
    rules.push({ metric: 'reserveTotalUsd', op: '<=', threshold: t, label: `Pool reserve ≤ ${fmtUSD(t)} (−20% from now)` });
  }
  if (isNum(metrics.buySellImbalancePct)) {
    rules.push({ metric: 'buySellImbalancePct', op: 'abs>=', threshold: 30, label: 'Buy/sell imbalance ≥ 30% either way' });
  }
  return rules;
}

/** Evaluate watch rules against a metrics snapshot. Returns fired alerts. */
function evaluateWatchRules(rules, metrics, tokenLabel) {
  const alerts = [];
  for (const rule of rules || []) {
    if (!rule || rule.enabled === false) continue;
    const v = metrics ? metrics[rule.metric] : null;
    if (!isNum(v) || !isNum(rule.threshold)) continue; // missing data never fires
    let fired = false;
    if (rule.op === '>=') fired = v >= rule.threshold;
    else if (rule.op === '<=') fired = v <= rule.threshold;
    else if (rule.op === 'abs>=') fired = Math.abs(v) >= rule.threshold;
    else if (rule.op === 'abs<=') fired = Math.abs(v) <= rule.threshold;
    if (fired) {
      alerts.push({
        ruleId: rule.id || null, token: tokenLabel || rule.token || null,
        metric: rule.metric, value: v, threshold: rule.threshold, op: rule.op,
        label: rule.label || `${rule.metric} ${rule.op} ${rule.threshold}`,
        firedAt: new Date().toISOString(),
      });
    }
  }
  return alerts;
}

/* ---- Decision log ---- */
function makeLogEntry(memo, decision, note) {
  return {
    at: new Date().toISOString(),
    tokenId: memo.token.id, token: `${memo.token.name} (${memo.token.symbol})`,
    mint: memo.token.mint, headline: memo.headline,
    confidence: `${memo.confidence.label} (${memo.confidence.score}/100)`,
    topHypothesis: memo.hypotheses[0] ? memo.hypotheses[0].title : null,
    decision: decision || 'watch', note: note || '',
    sample: Boolean(memo.sample),
  };
}
function logToMarkdown(entries) {
  const lines = ['# Solana Move Explainer — decision log', ''];
  for (const e of entries || []) {
    lines.push(`## ${e.at} — ${e.token}${e.sample ? ' [SAMPLE DATA]' : ''}`);
    lines.push(`- Headline: ${e.headline}`);
    lines.push(`- Confidence: ${e.confidence}`);
    lines.push(`- Top hypothesis: ${e.topHypothesis || 'n/a'}`);
    lines.push(`- Decision: **${e.decision}**${e.note ? ` — ${e.note}` : ''}`);
    if (e.mint) lines.push(`- Solana mint: \`${e.mint}\``);
    lines.push('');
  }
  lines.push('_Generated by Solana Move Explainer Agent. Research only, not financial advice._');
  return lines.join('\n');
}
function memoToMarkdown(memo) {
  const lines = [
    `# Why did it move? — ${memo.token.name} (${memo.token.symbol})${memo.sample ? ' [SAMPLE DATA]' : ''}`,
    '', memo.headline, '',
    `Confidence: **${memo.confidence.label} (${memo.confidence.score}/100)** · Fetched: ${memo.fetchedAt}`,
    '', '## Hypotheses (ranked by rule order)',
  ];
  for (const h of memo.hypotheses) {
    lines.push(`### ${h.title} — confidence ${h.confidence}`);
    h.support.forEach((s) => lines.push(`- For: ${s}`));
    h.counter.forEach((s) => lines.push(`- Against: ${s}`));
  }
  lines.push('', '## Evidence (every number traceable)', '', '| Metric | Value | Source |', '|---|---|---|');
  for (const e of memo.evidence) lines.push(`| ${e.metric} | ${e.display} | ${e.source} |`);
  if (memo.missing.length) {
    lines.push('', '## Missing data (not invented)');
    memo.missing.forEach((x) => lines.push(`- ${x}`));
  }
  if (memo.links.length) {
    lines.push('', '## Links');
    memo.links.forEach((l) => lines.push(`- [${l.label}](${l.url})`));
  }
  lines.push('', `_${memo.disclaimer}_`);
  return lines.join('\n');
}

const api = {
  fmtUSD, fmtPct, fmtRatio, fmtInt, chartMetrics, poolMetrics,
  buildMemo, suggestWatchRules, evaluateWatchRules,
  makeLogEntry, logToMarkdown, memoToMarkdown,
};
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.MoveAgent = api;
