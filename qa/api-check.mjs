#!/usr/bin/env node
// Independent API/security checks for the Moci AI proxy.
//
// SAFETY: this script NEVER reads .env, a real key, or process.env for AI credentials.
// It creates two in-process Express apps via the project's createApp():
//   - no-key app  : readAIConfig({})                    -> configured:false
//   - keyed app   : readAIConfig({ AI_API_KEY: FAKE })  -> points at a LOCAL mock upstream
// The fake key is visible by design; it is not a credential. No external network calls are made.
//
// Usage: node qa/api-check.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { ROOT, ensureArtifacts, writeJson } from './lib.mjs';
// Imported directly so no .env / real key is loaded (server/index.mjs would load dotenv).
import { createApp } from '../server/app.mjs';
import { readAIConfig } from '../server/ai.mjs';

const FAKE_KEY = 'sk-moci-qa-fake-NOT-A-REAL-KEY-0000';
const MOCK_CHUNKS = [
  '**放弃；抛弃**。',
  ' 语气比 give up 更书面。\n\n',
  '### 高频搭配\n',
  '- abandon a plan：放弃计划\n',
  '例句：They had to **abandon** the plan. 他们不得不放弃这个计划。',
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
function check(name, cond, detail = '') {
  results.push({ name, ok: Boolean(cond), detail: cond ? '' : String(detail) });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  — ${detail}`}`);
}

// ---------------------------------------------------------------------------
// Mock OpenAI-compatible upstream (SSE)
// ---------------------------------------------------------------------------
const mock = { mode: 'stream', requests: [], upstreamAborts: 0 };
const MOCK_TIMERS = new Set();
function sleepTracked(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      MOCK_TIMERS.delete(t);
      resolve();
    }, ms);
    MOCK_TIMERS.add(t);
  });
}
function mockServerHandler(req, res) {
  let raw = '';
  req.on('data', (c) => {
    raw += c;
  });
  req.on('end', () => {
    let body = null;
    try {
      body = JSON.parse(raw);
    } catch {
      /* ignore */
    }
    mock.requests.push({
      url: req.url,
      method: req.method,
      authorization: req.headers.authorization || null,
      accept: req.headers.accept || null,
      body,
    });
    res.on('close', () => {
      if (!res.writableEnded) mock.upstreamAborts += 1;
    });
    const json = (status, payload) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    };
    if (req.headers.authorization !== `Bearer ${FAKE_KEY}`) {
      json(401, { error: { message: 'bad key from mock' } });
      return;
    }
    if (mock.mode === 'error401') return json(401, { error: { message: 'mock says invalid api key' } });
    if (mock.mode === 'error429') return json(429, { error: { message: 'mock rate limit hit' } });
    if (mock.mode === 'error500') return json(500, { error: { message: 'mock boom' } });
    if (mock.mode === 'json') {
      json(200, { choices: [{ message: { content: '这是非流式回退内容。' } }] });
      return;
    }
    if (mock.mode === 'empty') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end('data: [DONE]\n\n');
      return;
    }
    if (mock.mode === 'hang') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '部分输出' } }] })}\n\n`);
      sleepTracked(8000).then(() => {
        try {
          res.end();
        } catch {
          /* ignore */
        }
      });
      return;
    }
    // default: slow SSE stream
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    (async () => {
      for (const piece of MOCK_CHUNKS) {
        if (res.writableEnded || res.destroyed) break;
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
        await sleepTracked(90);
      }
      if (!res.writableEnded && !res.destroyed) {
        res.write('data: [DONE]\n\n');
        res.end();
      }
    })();
  });
}

function parseSse(text) {
  return text
    .split(/\r?\n\r?\n/)
    .filter((block) => block.trim())
    .map((block) => {
      let event = 'message';
      const data = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).trim());
      }
      const joined = data.join('\n');
      let json = null;
      try {
        json = JSON.parse(joined);
      } catch {
        /* not JSON */
      }
      return { event, data: joined, json };
    });
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
let base = '';
async function call(method, p, { body, rawBody, headers = {} } = {}) {
  const res = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, headers: Object.fromEntries(res.headers), text, json };
}

async function postSse(payload) {
  const started = Date.now();
  const res = await fetch(base + '/api/ai/word', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify(payload),
  });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let firstDeltaMs = null;
  while (true) {
    // eslint-disable-next-line no-await-in-loop
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (firstDeltaMs === null && text.includes('event: delta')) firstDeltaMs = Date.now() - started;
  }
  text += decoder.decode();
  return {
    status: res.status,
    headers: Object.fromEntries(res.headers),
    text,
    events: parseSse(text),
    ms: Date.now() - started,
    firstDeltaMs,
  };
}

async function main() {
  ensureArtifacts();
  const consoleCapture = [];
  const origLog = console.log.bind(console);
  const origError = console.error.bind(console);
  const origWarn = console.warn.bind(console);
  // Capture only while invoking the apps; our own test output should not be scanned.
  let capturing = false;
  // Only capture the app's own log lines (they are prefixed "[moci"), not this script's test output.
  const capture = (level, args) => {
    const line = args.map(String).join(' ');
    if (capturing && line.includes('[moci')) consoleCapture.push(`${level}: ${line}`);
  };
  console.log = (...a) => {
    capture('log', a);
    origLog(...a);
  };
  console.error = (...a) => {
    capture('error', a);
    origError(...a);
  };
  console.warn = (...a) => {
    capture('warn', a);
    origWarn(...a);
  };

  let mockServer;
  let mockPort;
  let servers = [];
  let ok = false;
  const cleanup = async () => {
    for (const t of MOCK_TIMERS) clearTimeout(t);
    MOCK_TIMERS.clear();
    for (const s of servers) {
      try {
        s.closeAllConnections?.();
        s.close();
      } catch {
        /* ignore */
      }
    }
    servers = [];
    try {
      mockServer?.closeAllConnections?.();
      mockServer?.close();
    } catch {
      /* ignore */
    }
  };

  try {
    mockServer = http.createServer(mockServerHandler);
    mockServer.listen(0, '127.0.0.1');
    await once(mockServer, 'listening');
    mockPort = mockServer.address().port;
    console.log(`mock upstream: http://127.0.0.1:${mockPort}/v1`);

    const distDir = path.join(ROOT, 'dist');
    const noKeyApp = createApp({ aiConfig: readAIConfig({}), rateLimitPerMin: 100, distDir });
    const keyedApp = createApp({
      aiConfig: readAIConfig({
        AI_API_KEY: FAKE_KEY,
        AI_BASE_URL: `http://127.0.0.1:${mockPort}/v1`,
        AI_MODEL: 'mock-model',
        AI_PROVIDER: 'MockProvider',
        AI_MAX_TOKENS: '200',
        AI_TIMEOUT_MS: '5000',
      }),
      rateLimitPerMin: 100,
      distDir,
    });
    const rateLimitedApp = createApp({
      aiConfig: readAIConfig({
        AI_API_KEY: FAKE_KEY,
        AI_BASE_URL: `http://127.0.0.1:${mockPort}/v1`,
        AI_MODEL: 'mock-model',
        AI_PROVIDER: 'MockProvider',
        AI_TIMEOUT_MS: '5000',
      }),
      rateLimitPerMin: 2,
      distDir,
    });

    const start = async (app) => {
      const s = app.listen(0, '127.0.0.1');
      await once(s, 'listening');
      servers.push(s);
      return s;
    };
    const noKeyServer = await start(noKeyApp);
    const keyedServer = await start(keyedApp);
    const rateServer = await start(rateLimitedApp);

    capturing = true;

    // ============ A. no-key app ============
    base = `http://127.0.0.1:${noKeyServer.address().port}`;
    let r = await call('GET', '/api/health');
    check('no-key: /api/health 200 + aiConfigured=false', r.status === 200 && r.json?.ok === true && r.json?.aiConfigured === false, `status=${r.status} body=${r.text.slice(0, 120)}`);
    check('no-key: /api/health exposes no key/baseUrl', !/apiKey|api_key|baseUrl|Bearer/i.test(r.text), r.text.slice(0, 160));

    r = await call('GET', '/api/ai/status');
    check('no-key: /api/ai/status configured=false', r.status === 200 && r.json?.configured === false && r.json?.mode === 'server-proxy', `status=${r.status} body=${r.text.slice(0, 120)}`);
    check('no-key: status has no key/baseUrl fields', !/apiKey|api_key|baseUrl|FAKE|sk-/i.test(r.text), r.text.slice(0, 160));

    r = await call('POST', '/api/ai/word', { body: { word: 'abandon', action: 'explain' } });
    check('no-key: word request -> 503 ai_not_configured (JSON)', r.status === 503 && r.json?.code === 'ai_not_configured' && typeof r.json?.error === 'string', `status=${r.status} body=${r.text.slice(0, 160)}`);
    check('no-key: no upstream call was made', mock.requests.length === 0, `mock requests=${mock.requests.length}`);
    check('no-key: 503 message tells user how to enable AI', /AI_API_KEY|配置/.test(r.json?.error || ''), r.json?.error);

    // ============ B. keyed app ============
    base = `http://127.0.0.1:${keyedServer.address().port}`;
    r = await call('GET', '/api/health');
    check('keyed: /api/health 200 + aiConfigured=true', r.status === 200 && r.json?.aiConfigured === true, `status=${r.status}`);

    r = await call('GET', '/api/ai/status');
    check('keyed: status configured=true with provider/model', r.status === 200 && r.json?.configured === true && r.json?.provider === 'MockProvider' && r.json?.model === 'mock-model', `body=${r.text.slice(0, 160)}`);
    check('keyed: status leaks no key or upstream URL', !r.text.includes(FAKE_KEY) && !/apiKey|api_key|baseUrl|127\.0\.0\.1/i.test(r.text), r.text.slice(0, 200));

    const validationCases = [
      ['empty word', { word: '', action: 'explain' }, 400, 'bad_word'],
      ['html-ish word', { word: '<script>alert(1)</script>', action: 'explain' }, 400, 'bad_word'],
      ['81-char word', { word: 'a'.repeat(81), action: 'explain' }, 400, 'bad_word'],
      ['unknown action', { word: 'abandon', action: 'bogus' }, 400, 'bad_action'],
      ['ask without question', { word: 'abandon', action: 'ask' }, 400, 'missing_question'],
      ['question 501 chars', { word: 'abandon', action: 'ask', question: 'x'.repeat(501) }, 400, 'question_too_long'],
      ['non-object body', ['abandon'], 400, 'bad_request'],
    ];
    for (const [label, body, wantStatus, wantCode] of validationCases) {
      // eslint-disable-next-line no-await-in-loop
      r = await call('POST', '/api/ai/word', { body });
      check(`validation: ${label} -> ${wantStatus} ${wantCode}`, r.status === wantStatus && r.json?.code === wantCode, `status=${r.status} body=${r.text.slice(0, 160)}`);
    }
    check('validation failures never reach upstream', mock.requests.length === 0, `mock requests=${mock.requests.length}`);

    r = await call('POST', '/api/ai/word', { rawBody: '{not json', headers: { 'content-type': 'application/json' } });
    check('malformed JSON -> 400 bad_json', r.status === 400 && r.json?.code === 'bad_json', `status=${r.status} body=${r.text.slice(0, 120)}`);

    r = await call('POST', '/api/ai/word', { body: { word: 'abandon', action: 'ask', question: 'x'.repeat(40000) } });
    check('oversized body -> 413 payload_too_large', r.status === 413 && r.json?.code === 'payload_too_large', `status=${r.status} body=${r.text.slice(0, 120)}`);

    r = await call('GET', '/api/nope');
    check('unknown /api route -> 404 JSON not_found', r.status === 404 && r.json?.code === 'not_found', `status=${r.status} body=${r.text.slice(0, 120)}`);

    r = await call('GET', '/api/health');
    check(
      'security headers on /api: nosniff + SAMEORIGIN + referrer + no x-powered-by',
      r.headers['x-content-type-options'] === 'nosniff' &&
        r.headers['x-frame-options'] === 'SAMEORIGIN' &&
        Boolean(r.headers['referrer-policy']) &&
        !('x-powered-by' in r.headers),
      JSON.stringify({ nosniff: r.headers['x-content-type-options'], frame: r.headers['x-frame-options'], powered: r.headers['x-powered-by'] }),
    );
    check('no wildcard CORS header on API', !r.headers['access-control-allow-origin'], String(r.headers['access-control-allow-origin']));

    // --- happy path SSE ---
    mock.mode = 'stream';
    const beforeReq = mock.requests.length;
    const stream = await postSse({ word: 'abandon', action: 'explain', bookId: 'kaoyan', definition: ['v. 放弃；抛弃'] });
    const kinds = stream.events.map((e) => e.event);
    const deltaText = stream.events.filter((e) => e.event === 'delta').map((e) => e.json?.text || '').join('');
    check('stream: HTTP 200 + text/event-stream', stream.status === 200 && /text\/event-stream/.test(stream.headers['content-type'] || ''), `status=${stream.status} ct=${stream.headers['content-type']}`);
    check('stream: meta -> delta(s) -> done event order', kinds[0] === 'meta' && kinds.includes('delta') && kinds[kinds.length - 1] === 'done', kinds.join(','));
    check('stream: deltas concatenate to the mock answer', deltaText === MOCK_CHUNKS.join(''), JSON.stringify(deltaText.slice(0, 120)));
    check('stream: first delta arrives before the stream ends (really incremental)', stream.firstDeltaMs !== null && stream.firstDeltaMs < stream.ms - 150, `firstDelta=${stream.firstDeltaMs}ms total=${stream.ms}ms`);
    const up = mock.requests[beforeReq];
    check('stream: upstream called with Bearer fake key + stream:true', up && up.authorization === `Bearer ${FAKE_KEY}` && up.body?.stream === true && up.body?.model === 'mock-model', JSON.stringify({ url: up?.url, auth: up?.authorization, stream: up?.body?.stream }));
    const sys = up?.body?.messages?.[0];
    const usr = up?.body?.messages?.[1];
    check('stream: upstream messages = system + user with word/definition', sys?.role === 'system' && usr?.role === 'user' && /abandon/.test(usr?.content || '') && /放弃/.test(usr?.content || ''), JSON.stringify(up?.body?.messages)?.slice(0, 240));
    check('stream: request body does not contain the API key', !JSON.stringify(up?.body).includes(FAKE_KEY), 'key found in upstream request body!');

    // --- JSON fallback (non-streaming gateway) ---
    mock.mode = 'json';
    const jsonFallback = await postSse({ word: 'abandon', action: 'translate' });
    check('non-SSE upstream JSON is converted to delta + done', jsonFallback.events.some((e) => e.event === 'delta' && e.json?.text === '这是非流式回退内容。') && jsonFallback.events.some((e) => e.event === 'done'), jsonFallback.events.map((e) => e.event).join(','));

    // --- upstream error mapping ---
    for (const [mode, wantCode, label] of [
      ['error401', 'ai_auth_failed', 'upstream 401'],
      ['error429', 'ai_rate_limited', 'upstream 429'],
      ['error500', 'ai_upstream_error', 'upstream 500'],
    ]) {
      mock.mode = mode;
      // eslint-disable-next-line no-await-in-loop
      const errStream = await postSse({ word: 'abandon', action: 'explain' });
      const errEvent = errStream.events.find((e) => e.event === 'error');
      check(`${label} -> SSE error event ${wantCode}`, errStream.status === 200 && errEvent?.json?.code === wantCode && typeof errEvent?.json?.message === 'string', `status=${errStream.status} events=${errStream.events.map((e) => e.event).join(',')} data=${errEvent?.data}`);
      check(`${label} -> friendly message, no upstream/payload/key leak`, Boolean(errEvent?.json?.message) && !/bad key from mock|invalid api key|mock boom|mock rate limit|sk-|Bearer/i.test(errEvent?.json?.message || ''), errEvent?.json?.message);
    }

    // --- empty upstream ---
    mock.mode = 'empty';
    const empty = await postSse({ word: 'abandon', action: 'explain' });
    check('empty upstream stream -> meta + done (no deltas) without server crash', empty.events[0]?.event === 'meta' && empty.events.some((e) => e.event === 'done') && !empty.events.some((e) => e.event === 'error'), empty.events.map((e) => e.event).join(','));

    // --- upstream timeout (5s, deliberately slow test) ---
    mock.mode = 'hang';
    const hug = await postSse({ word: 'abandon', action: 'explain' });
    const hugErr = hug.events.find((e) => e.event === 'error');
    check('upstream hang -> timeout error event ai_timeout within ~5-9s', hugErr?.json?.code === 'ai_timeout' && hug.ms < 9500, `code=${hugErr?.json?.code} ms=${hug.ms}`);

    // --- client abort propagates to upstream ---
    mock.mode = 'stream';
    const abortsBefore = mock.upstreamAborts;
    const ac = new AbortController();
    const abortRes = await fetch(base + '/api/ai/word', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify({ word: 'abandon', action: 'explain' }),
      signal: ac.signal,
    });
    const abortReader = abortRes.body.getReader();
    await abortReader.read();
    ac.abort();
    await abortReader.cancel().catch(() => {});
    await sleep(600);
    check('client abort closes upstream stream (no orphan generation)', mock.upstreamAborts > abortsBefore, `upstreamAborts ${abortsBefore} -> ${mock.upstreamAborts}`);

    // --- rate limit app (2/min) ---
    base = `http://127.0.0.1:${rateServer.address().port}`;
    mock.mode = 'stream';
    const rl1 = await call('POST', '/api/ai/word', { body: { word: 'abandon', action: 'explain' } });
    // consume the SSE body fully so the connection frees up
    await rl1.text;
    const rl2 = await call('POST', '/api/ai/word', { body: { word: 'abandon', action: 'explain' } });
    await rl2.text;
    const rl3 = await call('POST', '/api/ai/word', { body: { word: 'abandon', action: 'explain' } });
    check('rate limit: 3rd request in a minute -> 429 rate_limited', rl1.status === 200 && rl2.status === 200 && rl3.status === 429 && rl3.json?.code === 'rate_limited', `statuses=${rl1.status},${rl2.status},${rl3.status}`);
    check('rate limit: 429 includes Retry-After and friendly message', Number(rl3.headers['retry-after']) >= 1 && /秒后再继续|稍等/.test(rl3.json?.error || ''), `retry-after=${rl3.headers['retry-after']} msg=${rl3.json?.error}`);
    check('rate limit: 429 response has no key/upstream details', !rl3.text.includes(FAKE_KEY) && !/127\.0\.0\.1|MockProvider/i.test(rl3.text), rl3.text.slice(0, 160));

    capturing = false;

    // ============ C. leak scans ============
    const capturedText = consoleCapture.join('\n');
    check('server logs captured during tests do not contain the API key', !capturedText.includes(FAKE_KEY), `captured logs: ${capturedText.slice(0, 200)}`);
    check('server logs do not contain the upstream URL', !capturedText.includes(`127.0.0.1:${mockPort}`), capturedText.slice(0, 200));

    // Client bundle scan (only if a production build exists).
    const assetsDir = path.join(distDir, 'assets');
    if (fs.existsSync(assetsDir)) {
      const files = fs.readdirSync(assetsDir).filter((f) => /\.(js|css|map)$/.test(f));
      let leaked = [];
      for (const f of files) {
        const text = fs.readFileSync(path.join(assetsDir, f), 'utf8');
        if (text.includes(FAKE_KEY)) leaked.push(`${f}: fake key`);
        if (/sk-[A-Za-z0-9_-]{20,}/.test(text)) leaked.push(`${f}: sk-... pattern`);
      }
      // Note: the literal string "AI_API_KEY" may legitimately appear in UI help copy, so it is not flagged.
      check('client dist assets contain no API key patterns', leaked.length === 0, leaked.join('; '));
      const publicDir = path.join(ROOT, 'public');
      if (fs.existsSync(publicDir)) {
        const pubFiles = [];
        const walk = (dir) => {
          for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, ent.name);
            if (ent.isDirectory()) walk(p);
            else if (/\.(json|js|html|txt|webmanifest)$/.test(ent.name)) pubFiles.push(p);
          }
        };
        walk(publicDir);
        const pubLeaks = [];
        for (const p of pubFiles) {
          const text = fs.readFileSync(p, 'utf8');
          if (text.includes(FAKE_KEY) || /sk-[A-Za-z0-9_-]{20,}/.test(text)) pubLeaks.push(path.relative(ROOT, p));
        }
        check('public/ files contain no key patterns', pubLeaks.length === 0, pubLeaks.join(', '));
      }
    } else {
      console.log('INFO  dist/assets not found — client bundle leak scan skipped (run after `npm run build`)');
    }

    ok = results.every((x) => x.ok);
  } finally {
    await cleanup();
    console.log = origLog;
    console.error = origError;
    console.warn = origWarn;
  }

  const failed = results.filter((x) => !x.ok);
  console.log(`\n=== API CHECK: ${ok ? 'PASS' : 'FAIL'} — ${results.length - failed.length}/${results.length} checks passed ===`);
  for (const f of failed) console.log(`  FAILED: ${f.name} — ${f.detail}`);
  writeJson('api-check.json', {
    at: new Date().toISOString(),
    result: ok ? 'PASS' : 'FAIL',
    fakeKeyUsed: FAKE_KEY,
    checks: results,
    failed,
    note: 'In-process mock upstream only; no real key or external AI call was used.',
  });
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  process.exit(2);
});
