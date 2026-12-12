// Live smoke: calls the real CoinGecko API through the local proxy.
// Keyless mode is expected to pass search/markets/detail/chart; the onchain
// pools endpoint commonly returns 401 without a key — that is reported, not
// treated as a failure. Run: npm run smoke:live
// In proxied environments: NODE_USE_ENV_PROXY=1 npm run smoke:live
import { spawn } from 'node:child_process';

const port = 43176;
const base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('..', import.meta.url).pathname,
  env: { ...process.env, PORT: String(port) },
  stdio: ['ignore', 'pipe', 'pipe'],
});

async function waitHealth() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return r.json(); } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

try {
  const health = await waitHealth();
  console.log(`health: plan=${health.coingeckoPlan} keyConfigured=${health.keyConfigured}`);
  const checks = [
    ['search', '/api/coingecko/search?query=jupiter'],
    ['markets', '/api/coingecko/coins/markets?vs_currency=usd&ids=jupiter-exchange-solana&price_change_percentage=1h,24h,7d,30d'],
    ['detail', '/api/coingecko/coins/jupiter-exchange-solana?localization=false&tickers=false&community_data=false&developer_data=false'],
    ['market_chart', '/api/coingecko/coins/jupiter-exchange-solana/market_chart?vs_currency=usd&days=7'],
    // JUP mint (public, well-known) — pools may 401 in keyless mode.
    ['onchain pools', '/api/coingecko/onchain/networks/solana/tokens/JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN/pools'],
  ];
  let hardFailures = 0;
  for (const [name, path] of checks) {
    const r = await fetch(base + path);
    const text = await r.text();
    console.log(`${name}: HTTP ${r.status} (${text.length} bytes)`);
    if (name !== 'onchain pools' && r.status !== 200) hardFailures++;
    if (name === 'onchain pools' && r.status === 401) {
      console.log('  note: 401 in keyless mode is expected; UI lists pools as missing data.');
    }
  }
  if (hardFailures) { console.error(`live smoke FAILED: ${hardFailures} core endpoint(s) not 200`); process.exitCode = 1; }
  else console.log('live smoke ok (core endpoints 200)');
} finally {
  child.kill('SIGTERM');
}
