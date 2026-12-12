'use strict';
/* Solana Move Explainer Agent — browser orchestration.
 * Observe: CoinGecko search / markets / detail / market_chart / onchain pools.
 * Attribute + Verify: pure logic in agent.js (window.MoveAgent).
 * Watch: localStorage rules + alerts + decision log export. No wallet, no keys. */
(function () {
  const A = window.MoveAgent;
  const $ = (id) => document.getElementById(id);
  const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
  const apiBase = (window.MOVE_AGENT_CONFIG && window.MOVE_AGENT_CONFIG.apiBase)
    || (isLocal ? '/api/coingecko' : 'https://api.coingecko.com/api/v3');

  const I18N = {
    en: {
      tagline: 'Why did it move? Every number traceable to CoinGecko.',
      stepObserve: 'fetch markets, detail, pools, chart', stepAttribute: 'rank driver hypotheses',
      stepVerify: 'evidence + missing data', stepWatch: 'local rules, alerts, decision log',
      inputTitle: 'Ask the agent', inputLabel: 'Token name, symbol, CoinGecko id, or Solana mint address',
      explain: 'Explain the move', sample: 'Offline sample',
      fineprint: 'Read-only research. No wallet, no trading, no keys in the browser. Not financial advice.',
      watchTitle: 'Watch rules (this browser only)', addSuggested: 'Add suggested rules', clearRules: 'Clear rules',
      memoTitle: 'Move memo', headlineEmpty: 'Pick a token and the agent will observe, attribute, verify, and set up watching.',
      hypotheses: 'Driver hypotheses', noMemo: 'No memo yet.', copyMemo: 'Copy memo (Markdown)', downloadMemo: 'Download memo .md',
      evidenceTitle: 'Verify: evidence & confidence', confidenceEmpty: 'Confidence is scored from data completeness, never from vibes.',
      thMetric: 'Metric', thValue: 'Value', thSource: 'Source', missingTitle: 'Missing data (honest list)',
      linksTitle: 'Evidence links', logTitle: 'Decision log', addLog: 'Log decision', exportMd: 'Export .md', exportJson: 'Export .json',
      footer: 'Built for the Superteam × CoinGecko Long Tail hackathon (AI Agents track). Data: CoinGecko API — markets, coin detail, market chart, and Solana onchain pools.',
    },
    id: {
      tagline: 'Kenapa harganya bergerak? Setiap angka bisa dilacak ke CoinGecko.',
      stepObserve: 'ambil markets, detail, pools, chart', stepAttribute: 'urutkan hipotesis pendorong',
      stepVerify: 'bukti + data yang hilang', stepWatch: 'aturan lokal, alert, log keputusan',
      inputTitle: 'Tanya agennya', inputLabel: 'Nama token, simbol, id CoinGecko, atau alamat mint Solana',
      explain: 'Jelaskan pergerakannya', sample: 'Contoh offline',
      fineprint: 'Riset read-only. Tanpa wallet, tanpa trading, tanpa key di browser. Bukan saran keuangan.',
      watchTitle: 'Aturan pantau (browser ini saja)', addSuggested: 'Tambah aturan saran', clearRules: 'Hapus aturan',
      memoTitle: 'Memo pergerakan', headlineEmpty: 'Pilih token, lalu agen akan mengamati, mengatribusi, memverifikasi, dan menyiapkan pemantauan.',
      hypotheses: 'Hipotesis pendorong', noMemo: 'Belum ada memo.', copyMemo: 'Salin memo (Markdown)', downloadMemo: 'Unduh memo .md',
      evidenceTitle: 'Verifikasi: bukti & keyakinan', confidenceEmpty: 'Keyakinan dinilai dari kelengkapan data, bukan dari perasaan.',
      thMetric: 'Metrik', thValue: 'Nilai', thSource: 'Sumber', missingTitle: 'Data hilang (daftar jujur)',
      linksTitle: 'Tautan bukti', logTitle: 'Log keputusan', addLog: 'Catat keputusan', exportMd: 'Ekspor .md', exportJson: 'Ekspor .json',
      footer: 'Dibuat untuk hackathon Superteam × CoinGecko Long Tail (track AI Agents). Data: CoinGecko API — markets, detail koin, market chart, dan pool onchain Solana.',
    },
  };
  let lang = localStorage.getItem('moveAgent.lang') || 'en';
  function applyLang() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (I18N[lang][key]) el.textContent = I18N[lang][key];
    });
    $('langToggle').textContent = lang === 'en' ? 'EN / ID' : 'ID / EN';
  }
  $('langToggle').addEventListener('click', () => {
    lang = lang === 'en' ? 'id' : 'en';
    localStorage.setItem('moveAgent.lang', lang);
    applyLang();
  });

  let currentMemo = null;
  let rules = JSON.parse(localStorage.getItem('moveAgent.rules') || '[]');
  let log = JSON.parse(localStorage.getItem('moveAgent.log') || '[]');

  function setStatus(msg) { $('status').textContent = msg || ''; }
  function setStep(name) {
    ['observe', 'attribute', 'verify', 'watch'].forEach((s) => {
      const el = $('step-' + s);
      el.classList.toggle('active', s === name);
      if (name === 'watch' || (name && ['observe', 'attribute', 'verify', 'watch'].indexOf(s) < ['observe', 'attribute', 'verify', 'watch'].indexOf(name))) {
        el.classList.add('done');
      }
    });
  }

  async function cg(path) {
    const res = await fetch(apiBase + path, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`CoinGecko ${path.split('?')[0]} → HTTP ${res.status}`);
    return res.json();
  }
  async function cgSoft(path) {
    try { return await cg(path); } catch (e) { return { __error: e.message }; }
  }
  const unwrap = (v) => (v && v.__error ? null : v);

  const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

  async function resolveId(query) {
    const q = query.trim();
    if (!q) throw new Error('Type a token first.');
    if (MINT_RE.test(q)) {
      setStatus('Mint address detected → GET /coins/solana/contract/{mint} …');
      const detail = await cg(`/coins/solana/contract/${q}`);
      if (!detail || !detail.id) throw new Error('CoinGecko has no coin for that Solana mint.');
      return detail.id;
    }
    // Try as a CoinGecko id first (presets), then fall back to search.
    const direct = await cgSoft(`/coins/markets?vs_currency=usd&ids=${encodeURIComponent(q.toLowerCase())}`);
    if (Array.isArray(direct) && direct.length) return direct[0].id;
    setStatus(`Searching CoinGecko for “${q}” …`);
    const found = await cg(`/search?query=${encodeURIComponent(q)}`);
    const coins = (found && found.coins) || [];
    if (!coins.length) throw new Error(`No CoinGecko coin matches “${q}”.`);
    renderSearchResults(coins.slice(0, 6));
    return coins[0].id;
  }

  function renderSearchResults(coins) {
    const box = $('searchResults');
    box.innerHTML = '';
    coins.forEach((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `${escapeHtml(c.name)} <small>${escapeHtml((c.symbol || '').toUpperCase())} · ${escapeHtml(c.id)}${c.market_cap_rank ? ' · #' + c.market_cap_rank : ''}</small>`;
      b.addEventListener('click', () => explain(c.id));
      box.appendChild(b);
    });
  }

  async function explain(queryOrId) {
    const q = (queryOrId || $('query').value || '').trim();
    if (!q) { setStatus('Type a token name, symbol, id, or Solana mint first.'); return; }
    $('explainBtn').disabled = true;
    setStep('observe');
    try {
      const id = await resolveId(q);
      setStatus(`Observing ${id}: markets + detail + 7d chart …`);
      const [marketsR, detailR, chartR] = await Promise.all([
        cgSoft(`/coins/markets?vs_currency=usd&ids=${encodeURIComponent(id)}&price_change_percentage=1h,24h,7d,30d`),
        cgSoft(`/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false`),
        cgSoft(`/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=7`),
      ]);
      const market = Array.isArray(marketsR) ? marketsR[0] : null;
      const detail = unwrap(detailR);
      const chart = unwrap(chartR);
      if (!market && !detail) throw new Error('CoinGecko returned neither markets nor detail (rate limit?). Try again shortly, or use the offline sample.');

      let pools = null;
      const mint = detail && detail.platforms && detail.platforms.solana;
      if (mint) {
        setStatus('Observing Solana onchain pools …');
        pools = unwrap(await cgSoft(`/onchain/networks/solana/tokens/${mint}/pools`));
        if (!pools) setStatus('Onchain pools unavailable (keyless plans often get HTTP 401) — memo will say so honestly.');
      }
      setStep('attribute');
      const memo = A.buildMemo({ market, detail, pools, chart, fetchedAt: new Date().toISOString() });
      setStep('verify');
      renderMemo(memo, chart);
      setStep('watch');
      runWatch(memo);
      setStatus(`Memo ready · confidence ${memo.confidence.label} (${memo.confidence.score}/100) · ${memo.missing.length} missing-data item(s) listed.`);
    } catch (err) {
      setStatus('⚠ ' + err.message);
    } finally {
      $('explainBtn').disabled = false;
    }
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const cls = (v) => (v == null ? '' : v >= 0 ? 'up' : 'down');

  function renderMemo(memo, chart) {
    currentMemo = memo;
    $('sampleFlag').hidden = !memo.sample;
    $('headline').textContent = memo.headline;
    const m = memo.metrics;
    const kpis = [
      ['Price', A.fmtUSD(m.price), ''],
      ['1h', A.fmtPct(m.ch1h), cls(m.ch1h)],
      ['24h', A.fmtPct(m.ch24h), cls(m.ch24h)],
      ['7d', A.fmtPct(m.ch7d), cls(m.ch7d)],
      ['Market cap', A.fmtUSD(m.marketCap), ''],
      ['Vol / mcap', A.fmtRatio(m.volumeToMcap), ''],
      ['Pool reserve', A.fmtUSD(m.reserveTotalUsd), ''],
      ['Buy/sell Δ', A.fmtPct(m.buySellImbalancePct, 1), cls(m.buySellImbalancePct)],
    ];
    $('kpis').innerHTML = kpis.map(([label, value, c]) =>
      `<div class="kpi"><b class="${c}">${escapeHtml(value)}</b><span>${escapeHtml(label)}</span></div>`).join('');

    $('hypotheses').innerHTML = memo.hypotheses.map((h) => `
      <article class="hyp">
        <span class="conf">${escapeHtml(h.confidence)}</span>
        <h4>${escapeHtml(h.title)}</h4>
        <ul>${h.support.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>
        ${h.counter.length ? `<ul class="against">${h.counter.map((s) => `<li>Against: ${escapeHtml(s)}</li>`).join('')}</ul>` : ''}
      </article>`).join('');

    $('confidence').innerHTML = `
      <p><b>${escapeHtml(memo.confidence.label)}</b> · ${memo.confidence.score}/100
      <span class="muted">(data completeness)</span></p>
      <div class="meter"><div class="fill" style="width:${memo.confidence.score}%"></div></div>
      <ul>${memo.confidence.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>`;

    document.querySelector('#evidenceTable tbody').innerHTML = memo.evidence.map((e) =>
      `<tr><td>${escapeHtml(e.metric)}</td><td>${escapeHtml(e.display)}</td><td>${escapeHtml(e.source)}</td></tr>`).join('')
      || '<tr><td colspan="3" class="muted">No evidence rows — all sources missing.</td></tr>';

    $('missingList').innerHTML = memo.missing.length
      ? memo.missing.map((x) => `<li>${escapeHtml(x)}</li>`).join('')
      : '<li class="muted">Nothing missing — full data set.</li>';

    $('linkList').innerHTML = memo.links.length
      ? memo.links.map((l) => `<li><a href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label)}</a></li>`).join('')
      : '<li class="muted">—</li>';

    $('copyMemoBtn').disabled = false;
    $('downloadMemoBtn').disabled = false;
    $('addLogBtn').disabled = false;
    $('addSuggestedBtn').disabled = !memo.watchRulesSuggested.length;
    drawSpark(chart);
  }

  function drawSpark(chart) {
    const canvas = $('spark');
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const prices = chart && Array.isArray(chart.prices) ? chart.prices.map((p) => p[1]) : [];
    ctx.fillStyle = '#93a7b1';
    ctx.font = '13px ui-monospace, monospace';
    if (prices.length < 2) { ctx.fillText('7d chart unavailable (see missing data)', 16, 72); return; }
    const lo = Math.min(...prices); const hi = Math.max(...prices);
    const pad = 14;
    const x = (i) => pad + (i / (prices.length - 1)) * (canvas.width - pad * 2);
    const y = (v) => canvas.height - pad - ((v - lo) / (hi - lo || 1)) * (canvas.height - pad * 2);
    ctx.beginPath();
    prices.forEach((v, i) => (i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))));
    ctx.strokeStyle = prices[prices.length - 1] >= prices[0] ? '#4ade80' : '#fb7185';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillText(`7d low ${A.fmtUSD(lo)} · high ${A.fmtUSD(hi)} · ${prices.length} points (CoinGecko market_chart)`, pad, 18);
  }

  /* ---- Watch rules + alerts (local only) ---- */
  function saveRules() { localStorage.setItem('moveAgent.rules', JSON.stringify(rules)); }
  function renderRules() {
    $('ruleList').innerHTML = rules.length
      ? rules.map((r, i) => `<li>${escapeHtml(r.tokenLabel || '')} — ${escapeHtml(r.label)}<button type="button" data-del="${i}">✕</button></li>`).join('')
      : '<li class="muted">No rules yet. Run a memo, then add the suggested rules.</li>';
    $('ruleList').querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
      rules.splice(Number(b.getAttribute('data-del')), 1);
      saveRules(); renderRules();
    }));
  }
  function runWatch(memo) {
    const mine = rules.filter((r) => !r.tokenId || r.tokenId === memo.token.id);
    const alerts = A.evaluateWatchRules(mine, memo.metrics, `${memo.token.name} (${memo.token.symbol})`);
    $('alerts').innerHTML = alerts.length
      ? alerts.map((a) => `<div class="alert">🔔 ${escapeHtml(a.token || '')}: ${escapeHtml(a.label)} — now ${escapeHtml(String(Math.round(a.value * 1000) / 1000))}</div>`).join('')
      : '';
    if (alerts.length) setStatus(`${alerts.length} watch rule(s) fired for ${memo.token.symbol}.`);
  }
  $('addSuggestedBtn').addEventListener('click', () => {
    if (!currentMemo) return;
    currentMemo.watchRulesSuggested.forEach((r) => {
      rules.push({ ...r, id: 'r' + Date.now() + Math.random().toString(36).slice(2, 7), tokenId: currentMemo.token.id, tokenLabel: currentMemo.token.symbol, enabled: true });
    });
    saveRules(); renderRules(); runWatch(currentMemo);
    setStatus('Suggested watch rules saved in this browser. They evaluate on every new memo for this token.');
  });
  $('clearRulesBtn').addEventListener('click', () => { rules = []; saveRules(); renderRules(); $('alerts').innerHTML = ''; });

  /* ---- Decision log ---- */
  function saveLog() { localStorage.setItem('moveAgent.log', JSON.stringify(log)); }
  function renderLog() {
    $('logList').innerHTML = log.length
      ? log.slice().reverse().map((e) => `<li><b>${escapeHtml(e.token)}</b> — ${escapeHtml(e.decision)}${e.note ? ' · ' + escapeHtml(e.note) : ''}<br><small class="muted">${escapeHtml(e.at)} · confidence ${escapeHtml(e.confidence)}${e.sample ? ' · SAMPLE' : ''}</small></li>`).join('')
      : '<li class="muted">No decisions logged yet.</li>';
  }
  $('addLogBtn').addEventListener('click', () => {
    if (!currentMemo) return;
    log.push(A.makeLogEntry(currentMemo, $('decisionSel').value, $('decisionNote').value.trim()));
    $('decisionNote').value = '';
    saveLog(); renderLog();
    setStatus('Decision logged locally. Export it as Markdown or JSON any time.');
  });
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  $('exportMdBtn').addEventListener('click', () => download('move-agent-decision-log.md', A.logToMarkdown(log), 'text/markdown'));
  $('exportJsonBtn').addEventListener('click', () => download('move-agent-decision-log.json', JSON.stringify(log, null, 2), 'application/json'));
  $('downloadMemoBtn').addEventListener('click', () => {
    if (currentMemo) download(`move-memo-${currentMemo.token.id || 'token'}.md`, A.memoToMarkdown(currentMemo), 'text/markdown');
  });
  $('copyMemoBtn').addEventListener('click', async () => {
    if (!currentMemo) return;
    try { await navigator.clipboard.writeText(A.memoToMarkdown(currentMemo)); setStatus('Memo copied as Markdown.'); }
    catch { setStatus('Clipboard blocked by the browser — use Download instead.'); }
  });

  /* ---- Offline sample (clearly labelled fixture, never presented as live) ---- */
  function sampleData() {
    const now = Date.now();
    const prices = []; const volumes = [];
    let p = 0.82;
    for (let i = 0; i < 168; i++) {
      p *= 1 + Math.sin(i / 9) * 0.006 + (i > 140 ? 0.004 : 0.0004);
      prices.push([now - (168 - i) * 3600e3, Number(p.toFixed(4))]);
      volumes.push([now - (168 - i) * 3600e3, Math.round(9e6 * (1 + Math.sin(i / 7) * 0.3) * (i > 160 ? 3.1 : 1))]);
    }
    return {
      sample: true,
      fetchedAt: new Date().toISOString(),
      market: {
        id: 'sample-token', symbol: 'smpl', name: 'Sample Token', current_price: 1.24,
        market_cap: 186000000, market_cap_rank: 142, fully_diluted_valuation: 620000000,
        total_volume: 54000000, price_change_percentage_1h_in_currency: 3.8,
        price_change_percentage_24h_in_currency: 18.6, price_change_percentage_7d_in_currency: 31.2,
        price_change_percentage_30d_in_currency: 64.0, ath_change_percentage: -71.5,
      },
      detail: {
        id: 'sample-token', symbol: 'smpl', name: 'Sample Token', market_cap_rank: 142,
        categories: ['Solana Ecosystem', 'Decentralized Finance (DeFi)'],
        platforms: { solana: 'SMPL111111111111111111111111111111111111111' },
        links: { homepage: ['https://example.com'] },
      },
      pools: {
        data: [
          { attributes: { name: 'SMPL / SOL', reserve_in_usd: '2400000', volume_usd: { h24: '18000000' }, transactions: { h24: { buys: 8200, sells: 4100 } } }, relationships: { dex: { data: { id: 'raydium' } } } },
          { attributes: { name: 'SMPL / USDC', reserve_in_usd: '600000', volume_usd: { h24: '4000000' }, transactions: { h24: { buys: 1500, sells: 900 } } }, relationships: { dex: { data: { id: 'orca' } } } },
        ],
      },
      chart: { prices, total_volumes: volumes },
    };
  }
  function loadSample() {
    setStep('observe');
    const data = sampleData();
    const memo = A.buildMemo(data);
    setStep('watch');
    renderMemo(memo, data.chart);
    runWatch(memo);
    setStatus('Offline SAMPLE snapshot loaded (fixture numbers, not live market data). Search a real token for live CoinGecko data.');
  }
  $('sampleBtn').addEventListener('click', loadSample);

  /* ---- Wire up ---- */
  $('explainBtn').addEventListener('click', () => explain());
  $('query').addEventListener('keydown', (e) => { if (e.key === 'Enter') explain(); });
  document.querySelectorAll('[data-preset]').forEach((b) =>
    b.addEventListener('click', () => { $('query').value = b.getAttribute('data-preset'); explain(b.getAttribute('data-preset')); }));

  let searchTimer = null;
  $('query').addEventListener('input', () => {
    clearTimeout(searchTimer);
    const q = $('query').value.trim();
    if (q.length < 2 || MINT_RE.test(q)) { $('searchResults').innerHTML = ''; return; }
    searchTimer = setTimeout(async () => {
      const found = unwrap(await cgSoft(`/search?query=${encodeURIComponent(q)}`));
      if (found && found.coins) renderSearchResults(found.coins.slice(0, 6));
    }, 450);
  });

  async function health() {
    if (!isLocal) { $('modeBadge').textContent = 'CoinGecko keyless (static)'; return; }
    try {
      const h = await (await fetch('/health')).json();
      $('modeBadge').textContent = h.keyConfigured ? `CoinGecko ${h.coingeckoPlan} via local proxy` : 'CoinGecko keyless via local proxy';
    } catch { $('modeBadge').textContent = 'CoinGecko keyless'; }
  }

  applyLang();
  renderRules();
  renderLog();
  health();
  if (new URLSearchParams(location.search).get('demo') === '1') loadSample();
})();
