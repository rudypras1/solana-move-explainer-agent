// Local smoke test: boots server.mjs on a scratch port, checks static files,
// /health, proxy allowlist (403 for disallowed endpoints), and path safety.
// No external network needed.
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const port = 43175;
const base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('..', import.meta.url).pathname,
  env: { ...process.env, PORT: String(port), COINGECKO_API_KEY: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

async function waitHealth() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) return r.json();
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

try {
  const health = await waitHealth();
  assert.equal(health.ok, true);
  assert.equal(health.app, 'solana-move-explainer-agent');
  assert.equal(health.keyConfigured, false);
  assert.equal(health.coingeckoPlan, 'keyless');

  for (const path of ['/', '/index.html', '/app.js', '/agent.js', '/styles.css', '/assets/logo.svg', '/README.md']) {
    const r = await fetch(base + path);
    assert.equal(r.status, 200, `${path} -> ${r.status}`);
    const body = await r.text();
    assert.ok(body.length > 50, `${path} suspiciously small`);
    if (path === '/') assert.match(body, /Solana Move Explainer/);
    if (path === '/agent.js') assert.match(body, /buildMemo/);
  }

  // Proxy allowlist: disallowed endpoint and non-GET must be refused locally.
  const blocked = await fetch(`${base}/api/coingecko/exchange_rates`);
  assert.equal(blocked.status, 403);
  const blockedPost = await fetch(`${base}/api/coingecko/search?query=sol`, { method: 'POST' });
  assert.equal(blockedPost.status, 403);

  // Path traversal / secret files stay closed.
  for (const path of ['/.env', '/../credentials.json', '/%2e%2e/credentials.json']) {
    const r = await fetch(base + path);
    assert.ok([403, 404].includes(r.status), `${path} -> ${r.status}`);
  }

  console.log('smoke ok: health, static files, proxy allowlist, path safety');
} finally {
  child.kill('SIGTERM');
}
