import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const A = require('../agent.js');

const market = {
  id: 'sample-token', symbol: 'smpl', name: 'Sample Token', current_price: 1.24,
  market_cap: 186_000_000, market_cap_rank: 142, fully_diluted_valuation: 620_000_000,
  total_volume: 54_000_000, price_change_percentage_1h_in_currency: 3.8,
  price_change_percentage_24h_in_currency: 18.6, price_change_percentage_7d_in_currency: 31.2,
  price_change_percentage_30d_in_currency: 64.0, ath_change_percentage: -71.5,
};
const detail = {
  id: 'sample-token', symbol: 'smpl', name: 'Sample Token', market_cap_rank: 142,
  categories: ['Solana Ecosystem'],
  platforms: { solana: 'SMPL111111111111111111111111111111111111111' },
  links: { homepage: ['https://example.com'] },
};
const pools = {
  data: [
    { attributes: { name: 'SMPL / SOL', reserve_in_usd: '2400000', volume_usd: { h24: '18000000' }, transactions: { h24: { buys: 8200, sells: 4100 } } }, relationships: { dex: { data: { id: 'raydium' } } } },
    { attributes: { name: 'SMPL / USDC', reserve_in_usd: '600000', volume_usd: { h24: '4000000' }, transactions: { h24: { buys: 1500, sells: 900 } } }, relationships: { dex: { data: { id: 'orca' } } } },
  ],
};
function chartFixture() {
  const prices = []; const volumes = [];
  let p = 0.82;
  for (let i = 0; i < 168; i++) {
    p *= 1.002;
    prices.push([i * 3600e3, p]);
    volumes.push([i * 3600e3, i === 167 ? 30_000_000 : 10_000_000]);
  }
  return { prices, total_volumes: volumes };
}

test('full-data memo: headline, hypotheses, evidence, confidence', () => {
  const memo = A.buildMemo({ market, detail, pools, chart: chartFixture() });
  assert.match(memo.headline, /Sample Token \(SMPL\) moved sharply: \+18\.60% in 24h/);
  assert.equal(memo.direction24h, 'up');
  const ids = memo.hypotheses.map((h) => h.id);
  assert.ok(ids.includes('volume-led'), ids.join(','));
  assert.ok(ids.includes('volume-surge'));
  assert.ok(ids.includes('thin-liquidity')); // 3M reserve / 186M mcap = 0.016 < 0.02
  assert.ok(ids.includes('pool-concentration')); // 2.4/3.0 = 80%
  assert.ok(ids.includes('buy-pressure')); // (9700-5000)/14700 = +32%
  assert.ok(ids.includes('multi-window-momentum'));
  assert.equal(memo.confidence.score, 100);
  assert.equal(memo.confidence.label, 'high');
  assert.equal(memo.missing.length, 0);
  // Every evidence row is traceable to a named source.
  assert.ok(memo.evidence.length >= 12);
  assert.ok(memo.evidence.every((e) => e.source.includes('CoinGecko') || e.source.startsWith('Derived')));
  assert.ok(memo.links.some((l) => l.url.includes('solscan.io/token/')));
  assert.ok(memo.watchRulesSuggested.length >= 4);
});

test('derived metrics are exact, not vibes', () => {
  const memo = A.buildMemo({ market, detail, pools, chart: chartFixture() });
  assert.ok(Math.abs(memo.metrics.volumeToMcap - 54 / 186) < 1e-9);
  assert.equal(memo.metrics.reserveTotalUsd, 3_000_000);
  assert.ok(Math.abs(memo.metrics.topPoolSharePct - 80) < 1e-9);
  assert.ok(Math.abs(memo.metrics.buySellImbalancePct - ((9700 - 5000) / 14700) * 100) < 1e-9);
  assert.ok(Math.abs(memo.metrics.volumeVsBaseline - 3) < 1e-9);
});

test('missing pools/chart are reported honestly and cut confidence', () => {
  const memo = A.buildMemo({ market, detail, pools: null, chart: null });
  assert.ok(memo.missing.some((x) => x.includes('onchain Solana pools')));
  assert.ok(memo.missing.some((x) => x.includes('market_chart')));
  assert.ok(memo.confidence.score <= 60, String(memo.confidence.score));
  assert.equal(memo.metrics.reserveTotalUsd, null);
  assert.ok(!memo.hypotheses.some((h) => h.id === 'buy-pressure'));
  assert.ok(!memo.evidence.some((e) => e.metric.includes('reserve')));
});

test('empty input never invents numbers', () => {
  const memo = A.buildMemo({});
  assert.match(memo.headline, /unavailable/);
  assert.equal(memo.evidence.length, 0);
  assert.equal(memo.confidence.score, 0);
  assert.equal(memo.hypotheses[0].id, 'no-signal');
  assert.ok(memo.missing.length >= 4);
});

test('sell pressure + intraday reversal + low conviction fire correctly', () => {
  const down = {
    ...market, total_volume: 2_000_000,
    price_change_percentage_1h_in_currency: 2.5,
    price_change_percentage_24h_in_currency: -9.0,
    price_change_percentage_7d_in_currency: -20.0,
    price_change_percentage_30d_in_currency: -40.0,
  };
  const sellPools = {
    data: [{ attributes: { name: 'SMPL / SOL', reserve_in_usd: '50000000', volume_usd: { h24: '1000000' }, transactions: { h24: { buys: 1000, sells: 4000 } } }, relationships: { dex: { data: { id: 'raydium' } } } }],
  };
  const memo = A.buildMemo({ market: down, detail, pools: sellPools, chart: null });
  const ids = memo.hypotheses.map((h) => h.id);
  assert.ok(ids.includes('sell-pressure'), ids.join(','));
  assert.ok(ids.includes('low-conviction')); // 2M/186M = 0.011 < 0.03
  assert.ok(ids.includes('intraday-reversal'));
});

test('watch rules evaluate, and missing data never fires', () => {
  const rules = [
    { id: 'a', metric: 'ch1h', op: 'abs>=', threshold: 3, label: '1h big' },
    { id: 'b', metric: 'reserveTotalUsd', op: '<=', threshold: 100, label: 'reserve low' },
    { id: 'c', metric: 'ch24h', op: '>=', threshold: 50, label: 'moon' },
    { id: 'd', metric: 'ch1h', op: 'abs>=', threshold: 1, label: 'disabled', enabled: false },
  ];
  const alerts = A.evaluateWatchRules(rules, { ch1h: -4.2, ch24h: 18.6, reserveTotalUsd: null }, 'SMPL');
  assert.deepEqual(alerts.map((x) => x.ruleId), ['a']);
  assert.equal(alerts[0].value, -4.2);
});

test('decision log + memo markdown export carry the receipts', () => {
  const memo = A.buildMemo({ market, detail, pools, chart: chartFixture(), sample: true });
  const entry = A.makeLogEntry(memo, 'watch', 'check again after US open');
  assert.equal(entry.decision, 'watch');
  assert.equal(entry.sample, true);
  const md = A.logToMarkdown([entry]);
  assert.match(md, /SAMPLE DATA/);
  assert.match(md, /check again after US open/);
  const memoMd = A.memoToMarkdown(memo);
  assert.match(memoMd, /## Evidence \(every number traceable\)/);
  assert.match(memoMd, /sample fixture \(offline demo, not live\)/);
  assert.match(memoMd, /Not financial advice/);
});

test('formatters handle nulls and tiny prices', () => {
  assert.equal(A.fmtUSD(null), 'n/a');
  assert.equal(A.fmtPct(undefined), 'n/a');
  assert.equal(A.fmtUSD(0.0000123), '$0.0000123');
  assert.equal(A.fmtUSD(2_500_000_000), '$2.50B');
  assert.equal(A.fmtPct(-3.456), '-3.46%');
});
