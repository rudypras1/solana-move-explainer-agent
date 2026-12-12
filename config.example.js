// Optional static-hosting override. Copy to config.js (git-ignored).
// Default behaviour: on localhost the app uses the server.mjs proxy at
// /api/coingecko; anywhere else it calls the CoinGecko public API keyless.
// Do NOT put an API key in this file — browser files are visible to visitors.
// For keyed public deployments, run server.mjs (or a serverless equivalent)
// and keep the key in hosting secrets.
window.MOVE_AGENT_CONFIG = {
  // apiBase: 'https://api.coingecko.com/api/v3',
};
