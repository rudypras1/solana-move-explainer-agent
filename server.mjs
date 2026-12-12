import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const port = Number(process.env.PORT || 4175);
const plan = (process.env.COINGECKO_PLAN || 'demo').toLowerCase();
const apiKey = process.env.COINGECKO_API_KEY || '';
const isPaid = ['analyst', 'lite', 'pro', 'enterprise', 'paid'].includes(plan);
const upstreamBase = isPaid ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';

const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown; charset=utf-8',
};

// Only the read-only CoinGecko endpoints this agent needs may pass the proxy.
// The API key (if any) lives in the server environment and is never sent
// to the browser; without a key the proxy forwards keyless public requests.
const allowed = [
  /^\/search$/,
  /^\/coins\/markets$/,
  /^\/coins\/[a-z0-9][a-z0-9-]*$/,
  /^\/coins\/[a-z0-9][a-z0-9-]*\/market_chart$/,
  /^\/coins\/solana\/contract\/[1-9A-HJ-NP-Za-km-z]{32,44}$/,
  /^\/onchain\/networks\/solana\/tokens\/[1-9A-HJ-NP-Za-km-z]{32,44}\/pools$/,
];

async function proxy(req, res, url) {
  const path = url.pathname.replace(/^\/api\/coingecko/, '');
  if (req.method !== 'GET' || !allowed.some((re) => re.test(path))) {
    res.writeHead(403, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: 'Endpoint not allowed by the Move Explainer proxy.' }));
  }
  const upstream = new URL(upstreamBase + path);
  url.searchParams.forEach((v, k) => upstream.searchParams.set(k, v));
  const headers = { accept: 'application/json' };
  if (apiKey) headers[isPaid ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = apiKey;
  try {
    const r = await fetch(upstream, { headers });
    const body = await r.text();
    res.writeHead(r.status, {
      'content-type': r.headers.get('content-type') || 'application/json',
      'cache-control': 'no-store',
    });
    res.end(body);
  } catch (err) {
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: `Could not reach CoinGecko: ${err.message}` }));
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({
      ok: true, app: 'solana-move-explainer-agent',
      coingeckoPlan: apiKey ? plan : 'keyless', keyConfigured: Boolean(apiKey),
    }));
  }
  if (url.pathname.startsWith('/api/coingecko/')) return proxy(req, res, url);

  const pathname = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const file = normalize(join(root, pathname));
  if (!file.startsWith(root) || pathname.includes('credentials') || pathname === '/.env') {
    res.writeHead(403); return res.end('Forbidden');
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
});

server.listen(port, () => {
  console.log(`Solana Move Explainer Agent: http://localhost:${port}`);
  console.log(apiKey
    ? `CoinGecko plan: ${plan} (key from environment, never printed or sent to browser)`
    : 'CoinGecko: public keyless mode (stricter rate limits; onchain pools may return 401)');
});
