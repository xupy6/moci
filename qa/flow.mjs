#!/usr/bin/env node
// End-to-end key-path checks for 墨词 Moci, driven by the selectors frozen by frontend-core /
// frontend-ai (data-testid contracts) and the data expectations recomputed from public/data.
//
// Self-contained: starts two in-process copies of the Express app against the built `dist/`
//   - "keyed" server   : AI configured with a LOCAL mock upstream (fake key, no external calls)
//   - "no-key" server  : AI unconfigured (offline dictionary mode)
// so no real API key, .env, or external AI network is used.
//
// Requires `npm run build` to have produced dist/index.html.
// Usage: node qa/flow.mjs [--only home,matrix,study,ai,nokey,review,wordlist,settings,desktop,pwa]
// Outputs screenshots + qa/artifacts/flow.json. Exit 1 on hard failures.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import {
  ARTIFACTS_DIR,
  ROOT,
  ensureArtifacts,
  launchBrowser,
  parseArgs,
  writeJson,
} from './lib.mjs';
import { BOOK_IDS, ORDER_LABEL, buildMatrix, buildStudyList } from './expectations.mjs';
import { createApp } from '../server/app.mjs';
import { readAIConfig } from '../server/ai.mjs';

const args = parseArgs();
const ONLY = args.only ? new Set(String(args.only).split(',').map((s) => s.trim()).filter(Boolean)) : null;
// NOTE: Playwright context options use a nested `viewport`; flat width/height are ignored
// (which silently produces 1280x720 contexts). Keep these nested.
const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'zh-CN' };
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, locale: 'zh-CN' };

const FAKE_KEY = 'sk-moci-qa-flow-fake-NOT-A-REAL-KEY-0000';
const MOCK_CHUNKS = [
  '**放弃；抛弃**。',
  ' 比 give up 更书面。\n\n',
  '### 高频搭配\n',
  '- abandon a plan：放弃计划\n\n',
  '例句：They had to **abandon** the plan. 他们不得不放弃这个计划。',
];
// Longer stream for the stop-button test so the user can click stop mid-answer.
const SLOW_CHUNKS = [...MOCK_CHUNKS, ' 多读例句。', ' 多听原声。', ' 别怕忘。'];

const results = [];
let hardFails = 0;
const softFails = [];
function check(id, ok, detail = '') {
  results.push({ id, ok: Boolean(ok), detail: ok ? '' : String(detail) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}${ok ? '' : `  — ${detail}`}`);
  if (!ok) hardFails += 1;
  return Boolean(ok);
}
function soft(id, ok, detail = '') {
  results.push({ id, ok: Boolean(ok), soft: true, detail: ok ? '' : String(detail) });
  if (!ok) {
    softFails.push({ id, detail });
    console.log(`WARN  ${id}${detail ? `  — ${detail}` : ''}`);
  }
  return Boolean(ok);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sq = (s) => String(s || '').replace(/\s+/g, '');
function containsNum(text, n) {
  const clean = String(text).replace(/[,\s]/g, '');
  return new RegExp(`(^|\\D)${n}(\\D|$)`).test(clean);
}
function firstInt(text) {
  const m = String(text).replace(/,/g, '').match(/\d+/);
  return m ? Number(m[0]) : null;
}
/** "3 / 20" -> 20 (the denominator, i.e. group size). */
function counterMax(text) {
  const m = String(text).match(/\/\s*(\d+)/);
  return m ? Number(m[1]) : null;
}
async function closeSheet(page) {
  await page
    .waitForSelector('[data-testid="ai-sheet"]', { state: 'hidden', timeout: 4000 })
    .catch(() => {});
  return !(await page.locator('[data-testid="ai-sheet"]').isVisible().catch(() => false));
}

// ---------------------------------------------------------------------------
// Mock upstream + app servers
// ---------------------------------------------------------------------------
const mock = { mode: 'stream', requests: [], abortCount: 0 };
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
function mockHandler(req, res) {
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
    mock.requests.push({ path: req.url, auth: req.headers.authorization || null, body });
    res.on('close', () => {
      if (!res.writableEnded) mock.abortCount += 1;
    });
    const json = (status, payload) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    };
    if (req.headers.authorization !== `Bearer ${FAKE_KEY}`) {
      json(401, { error: { message: 'bad key' } });
      return;
    }
    if (mock.mode === 'error401') return json(401, { error: { message: 'mock invalid key' } });
    if (mock.mode === 'error429') return json(429, { error: { message: 'mock rate limit' } });
    if (mock.mode === 'error500') return json(500, { error: { message: 'mock boom' } });
    if (mock.mode === 'empty') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end('data: [DONE]\n\n');
      return;
    }
    const chunks = mock.mode === 'slow' ? SLOW_CHUNKS : MOCK_CHUNKS;
    const delay = mock.mode === 'slow' ? 700 : 90;
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    (async () => {
      for (const piece of chunks) {
        if (res.writableEnded || res.destroyed) break;
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
        await sleepTracked(delay);
      }
      if (!res.writableEnded && !res.destroyed) {
        res.write('data: [DONE]\n\n');
        res.end();
      }
    })();
  });
}

let baseKey = '';
let baseNoKey = '';
let serverHandles = [];
let mockServer = null;
let browser = null;

async function startServers() {
  if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
    console.error('dist/index.html not found. Run `npm run build` before flow.mjs.');
    process.exit(2);
  }
  const distDir = path.join(ROOT, 'dist');
  mockServer = http.createServer(mockHandler);
  mockServer.listen(0, '127.0.0.1');
  await once(mockServer, 'listening');
  const mockPort = mockServer.address().port;
  const mkApp = (aiConfig, extra = {}) =>
    createApp({ aiConfig, distDir, rateLimitPerMin: 500, ...extra });
  let aiConfig = readAIConfig({
    AI_API_KEY: FAKE_KEY,
    AI_BASE_URL: `http://127.0.0.1:${mockPort}/v1`,
    AI_MODEL: 'mock-model',
    AI_PROVIDER: 'MockProvider',
    AI_TIMEOUT_MS: '15000',
  });
  const keyed = await listen(mkApp(aiConfig));
  const noKey = await listen(mkApp(readAIConfig({})));
  baseKey = `http://127.0.0.1:${keyed.address().port}`;
  baseNoKey = `http://127.0.0.1:${noKey.address().port}`;
  console.log(`keyed app: ${baseKey}  ·  no-key app: ${baseNoKey}  ·  mock upstream: :${mockPort}`);
}
async function listen(app) {
  const s = app.listen(0, '127.0.0.1');
  await once(s, 'listening');
  serverHandles.push(s);
  return s;
}
async function stopServers() {
  for (const t of MOCK_TIMERS) clearTimeout(t);
  MOCK_TIMERS.clear();
  for (const s of serverHandles) {
    try {
      s.closeAllConnections?.();
      s.close();
    } catch {
      /* ignore */
    }
  }
  serverHandles = [];
  try {
    mockServer?.closeAllConnections?.();
    mockServer?.close();
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// Page helpers
// ---------------------------------------------------------------------------
function newBag() {
  return { consoleErrors: [], pageErrors: [], failed: [], bad: [], ai: [] };
}
function watch(page, bag) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') bag.consoleErrors.push(msg.text().slice(0, 300));
  });
  page.on('pageerror', (err) => bag.pageErrors.push(String(err.message || err).slice(0, 300)));
  page.on('requestfailed', (req) => {
    const failure = req.failure()?.errorText || '';
    if (/favicon\.ico/.test(req.url()) || /ERR_ABORTED/.test(failure)) return;
    bag.failed.push(`${failure} ${req.url()}`.slice(0, 240));
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && !/favicon\.ico/.test(res.url())) bag.bad.push({ status: res.status(), url: res.url() });
  });
  page.on('request', (req) => {
    if (req.method() !== 'POST' || !/\/api\/ai\/word$/.test(req.url())) return;
    let body = null;
    try {
      body = req.postDataJSON();
    } catch {
      /* ignore */
    }
    bag.ai.push({ body, at: Date.now() });
  });
}
async function go(page, route, readySel, timeout = 20000) {
  const res = await page.goto(`${baseKey}${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (readySel) await page.waitForSelector(readySel, { timeout });
  else await page.waitForTimeout(500);
  return res;
}
async function text(page, sel) {
  const loc = page.locator(sel).first();
  if ((await loc.count()) === 0) return '';
  return ((await loc.textContent()) || '').trim();
}
async function shot(page, name, fullPage = true) {
  ensureArtifacts();
  await page.waitForTimeout(260);
  const file = path.join(ARTIFACTS_DIR, `flow-${name}.png`);
  await page.screenshot({ path: file, fullPage, animations: 'disabled', caret: 'hide' });
  return file;
}
async function waitUntil(fn, timeout = 8000, interval = 120) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    // eslint-disable-next-line no-await-in-loop
    if (await fn()) return true;
    // eslint-disable-next-line no-await-in-loop
    await sleep(interval);
  }
  return false;
}
function summarizeBag(bag, label) {
  check(`${label}: no uncaught page errors`, bag.pageErrors.length === 0, bag.pageErrors.slice(0, 2).join(' | '));
  soft(`${label}: console clean`, bag.consoleErrors.length === 0, bag.consoleErrors.slice(0, 3).join(' | '));
  soft(`${label}: no failed requests`, bag.failed.length === 0, bag.failed.slice(0, 3).join(' | '));
  soft(`${label}: no HTTP >= 400 resources`, bag.bad.length === 0, bag.bad.slice(0, 3).map((b) => `${b.status} ${b.url}`).join(' | '));
}

async function seededContext(seed, viewport = MOBILE) {
  const ctx = await browser.newContext(viewport);
  await ctx.addInitScript((raw) => {
    try {
      if (location.protocol.startsWith('http') && !localStorage.getItem('moci:state:v1')) {
        localStorage.setItem('moci:state:v1', raw);
      }
    } catch {
      /* ignore */
    }
  }, JSON.stringify(seed));
  return ctx;
}

// ---------------------------------------------------------------------------
// Data / matrix section (independent expectations + built files via HTTP)
// ---------------------------------------------------------------------------
let dataset = null;
let matrixByKey = null;
let metaById = null;
const bookWords = {};

function loadDataset() {
  dataset = buildMatrix(path.join(ROOT, 'public', 'data'));
  metaById = Object.fromEntries(dataset.manifest.books.map((b) => [b.id, b]));
  matrixByKey = new Map(dataset.matrix.filter((r) => !r.error).map((r) => [`${r.bookId}:${r.scope}:${r.order}`, r]));
  for (const id of BOOK_IDS) bookWords[id] = dataset.books[id].words;
}

async function testDataMatrix() {
  check('data: 30 combos computed', dataset.matrix.length === 30, String(dataset.matrix.length));
  const badSizes = dataset.matrix.filter((r) => r.error || r.size !== r.expectedSize);
  check('data: every combo size equals expected scope count', badSizes.length === 0, badSizes.map((r) => `${r.bookId}/${r.scope}: ${r.size} vs ${r.expectedSize}`).join('; '));
  for (const id of BOOK_IDS) {
    const meta = metaById[id];
    for (const scope of ['selected', 'all']) {
      const list = buildStudyList(id, bookWords[id], scope, 'forward');
      const sorted = list.every((w, i) => i === 0 || list[i - 1].w.localeCompare(w.w, 'en', { sensitivity: 'base' }) <= 0);
      check(`data: ${id}/${scope} forward list is A→Z`, sorted);
      const freqList = buildStudyList(id, bookWords[id], scope, 'frequency');
      const mono = freqList.every((w, i) => i === 0 || freqList[i - 1].freq <= w.freq);
      check(`data: ${id}/${scope} frequency list is non-decreasing`, mono);
      const s1 = buildStudyList(id, bookWords[id], scope, 'shuffle');
      const s2 = buildStudyList(id, bookWords[id], scope, 'shuffle');
      check(`data: ${id}/${scope} shuffle is deterministic permutation`, s1.length === list.length && s1.every((w, i) => w.w === s2[i].w) && new Set(s1.map((w) => w.w.toLowerCase())).size === s1.length);
    }
  }
  // built data must match the source data used for expectations
  const res = await fetch(`${baseKey}/data/books.json`);
  const remote = res.ok ? await res.json() : null;
  check('served /data/books.json matches local manifest', Boolean(remote) && remote.generatedAt === dataset.manifest.generatedAt && remote.books?.length === 5, `status=${res.status}`);
  console.log(`  matrix: ${dataset.matrix.map((r) => `${r.bookId}/${r.scope}/${r.order}:${r.first5[0]}`).slice(0, 6).join('  ')} …`);
}

// ---------------------------------------------------------------------------
// Home / library / book detail
// ---------------------------------------------------------------------------
async function testHomeLibraryBook() {
  console.log('\n— home / library / book —');
  const ctx = await browser.newContext(MOBILE);
  const page = await ctx.newPage();
  const bag = newBag();
  watch(page, bag);
  await go(page, '/', '[data-testid="home-study-cta"]');
  const ctaHref = await page.locator('[data-testid="home-study-cta"]').getAttribute('href');
  check('home: study CTA exists and carries book/scope/order', /\/study\?/.test(ctaHref || ''), ctaHref);
  const ctaUrl = new URL(ctaHref || '/study', baseKey);
  check('home: default CTA = kaoyan / selected / frequency', ctaUrl.searchParams.get('book') === 'kaoyan' && ctaUrl.searchParams.get('scope') === 'selected' && ctaUrl.searchParams.get('order') === 'frequency', ctaHref);
  check('home: current book card mentions 考研', /考研/.test(await text(page, '[data-testid="home-book-card"]')), await text(page, '[data-testid="home-book-card"]'));
  check('home: due link points to /review', /\/review/.test((await page.locator('[data-testid="home-due-link"]').getAttribute('href')) || ''), 'missing home-due-link');
  check('home: h1 exists', (await page.locator('h1').count()) > 0);
  await shot(page, 'mobile-home');
  // change book entry
  const change = page.locator('[data-testid="home-change-book"]');
  if (await change.count()) {
    const tag = await change.evaluate((el) => el.tagName);
    if (tag === 'A') check('home: change-book links to /library', /\/library/.test(await change.getAttribute('href')), await change.getAttribute('href'));
    else {
      await change.click();
      const opened = await page
        .waitForSelector('[data-testid="book-card-kaoyan"]', { timeout: 6000 })
        .then(() => true)
        .catch(() => false);
      check('home: change-book opens book library', opened);
    }
  } else {
    check('home: change-book control exists', false, 'missing home-change-book');
  }

  await go(page, '/library', '[data-testid="book-card-kaoyan"]');
  const cardOrder = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid^="book-card-"]')]
      .filter((el) => el.getAttribute('data-testid') !== 'book-current')
      .map((el) => el.getAttribute('data-testid')),
  );
  check('library: 5 book cards in fixed order', JSON.stringify(cardOrder) === JSON.stringify(BOOK_IDS.map((id) => `book-card-${id}`)), cardOrder.join(','));
  check('library: current book marker shown once', (await page.locator('[data-testid="book-current"]').count()) === 1);
  await shot(page, 'mobile-library');

  for (const id of BOOK_IDS) {
    const meta = metaById[id];
    await go(page, `/library/${id}`, '[data-testid="book-start"]');
    const selText = await text(page, '[data-testid="scope-selected"]');
    const allText = await text(page, '[data-testid="scope-all"]');
    check(`${id}: scope buttons show exact counts`, containsNum(selText, meta.counts.selected) && containsNum(allText, meta.counts.all), `${selText} | ${allText}`);
    check(`${id}: defaults selected + frequency`, (await page.locator('[data-testid="scope-selected"]').getAttribute('aria-pressed')) === 'true' && (await page.locator('[data-testid="order-frequency"]').getAttribute('aria-pressed')) === 'true', 'default prefs mismatch');
    check(`${id}: start CTA is a button (minimal-copy redesign)`, (await page.locator('[data-testid="book-start"]').evaluate((el) => el.tagName)) === 'BUTTON');

    await page.locator('[data-testid="scope-all"]').click();
    await page.waitForTimeout(120);
    const scopeCount = await text(page, '[data-testid="book-scope-count"]');
    check(`${id}: 全部 updates count + aria-pressed`, containsNum(scopeCount, meta.counts.all) && (await page.locator('[data-testid="scope-all"]').getAttribute('aria-pressed')) === 'true' && (await page.locator('[data-testid="scope-selected"]').getAttribute('aria-pressed')) === 'false', `${scopeCount} / ${await page.locator('[data-testid="scope-all"]').getAttribute('aria-pressed')}`);

    for (const order of ['forward', 'shuffle', 'frequency']) {
      // eslint-disable-next-line no-await-in-loop
      const btn = page.locator(`[data-testid="order-${order}"]`);
      // eslint-disable-next-line no-await-in-loop
      await btn.click();
      // eslint-disable-next-line no-await-in-loop
      await page.waitForTimeout(100);
      // eslint-disable-next-line no-await-in-loop
      const pressed = await btn.getAttribute('aria-pressed');
      const others = ['forward', 'shuffle', 'frequency'].filter((o) => o !== order);
      let othersPressed = 0;
      for (const o of others) {
        // eslint-disable-next-line no-await-in-loop
        if ((await page.locator(`[data-testid="order-${o}"]`).getAttribute('aria-pressed')) === 'true') othersPressed += 1;
      }
      check(`${id}: order ${order} is the single pressed option`, pressed === 'true' && othersPressed === 0, `${pressed} others=${othersPressed}`);
      const aria = await btn.getAttribute('aria-label');
      if (order === 'forward') soft(`${id}: order buttons carry a descriptive aria-label`, Boolean(aria) && aria.length >= 3, String(aria));
    }

    if (id === 'cet4') {
      // persistence + screenshot with 全部 / 正序
      await page.locator('[data-testid="order-forward"]').click();
      await page.waitForTimeout(450); // > AppContext's 160ms localStorage debounce
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="book-start"]', { timeout: 15000 });
      const keptScope = await page.locator('[data-testid="scope-all"]').getAttribute('aria-pressed');
      const keptOrder = await page.locator('[data-testid="order-forward"]').getAttribute('aria-pressed');
      check('cet4: scope/order prefs survive reload', keptScope === 'true' && keptOrder === 'true', `${keptScope}/${keptOrder}`);
      await shot(page, 'mobile-book-cet4');
    }

    const wantOrder = id === 'cet4' ? 'forward' : 'frequency';
    await page.locator('[data-testid="book-start"]').click();
    await page.waitForURL((u) => u.pathname === '/study', { timeout: 9000 });
    const cur = new URL(page.url());
    check(`${id}: 开始 navigates to /study with book/scope/order`, cur.searchParams.get('book') === id && cur.searchParams.get('scope') === 'all' && cur.searchParams.get('order') === wantOrder, page.url());
  }

  await go(page, '/library/no-such-book', '[data-testid="missing-book"]');
  check('library: unknown book shows missing-book state', (await page.locator('[data-testid="missing-book"]').count()) === 1);
  await shot(page, 'mobile-missing-book');
  summarizeBag(bag, 'home/library/book');
  await ctx.close();
}

// ---------------------------------------------------------------------------
// 30-combo UI spot check via the study queue
// ---------------------------------------------------------------------------
async function testMatrixUI() {
  console.log('\n— 30 combos via /study —');
  const ctx = await browser.newContext(MOBILE);
  const page = await ctx.newPage();
  const bag = newBag();
  watch(page, bag);
  const problems = [];
  let checked = 0;
  for (const row of dataset.matrix) {
    if (row.error) continue;
    const route = `/study?book=${row.bookId}&scope=${row.scope}&order=${row.order}&mode=new`;
    try {
      // eslint-disable-next-line no-await-in-loop
      await go(page, route, '[data-testid="study-page"]');
      // eslint-disable-next-line no-await-in-loop
      await page.waitForSelector('[data-testid="study-word"]', { timeout: 15000 });
    } catch (err) {
      problems.push(`${row.bookId}/${row.scope}/${row.order}: load failed (${String(err.message).split('\n')[0]})`);
      continue;
    }
    // eslint-disable-next-line no-await-in-loop
    const actual = (await text(page, '[data-testid="study-word"]')).trim();
    // eslint-disable-next-line no-await-in-loop
    const counter = await text(page, '[data-testid="study-counter"]');
    // eslint-disable-next-line no-await-in-loop
    const mode = await page.locator('[data-testid="study-page"]').getAttribute('data-mode');
    // eslint-disable-next-line no-await-in-loop
    const progressMax = await page.locator('[data-testid="study-progress"]').getAttribute('aria-valuemax');
    const maxN = counterMax(counter);
    checked += 1;
    if (actual.toLowerCase() !== row.first5[0].toLowerCase()) {
      problems.push(`${row.bookId}/${row.scope}/${row.order}: first="${actual}" expected="${row.first5[0]}" (counter ${counter})`);
    }
    if (mode !== 'new') problems.push(`${row.bookId}/${row.scope}/${row.order}: data-mode=${mode}`);
    if (!counter || !maxN || maxN > row.size) problems.push(`${row.bookId}/${row.scope}/${row.order}: implausible counter "${counter}" (list ${row.size})`);
    if (progressMax && maxN && Number(progressMax) !== maxN) {
      // aria-valuemax might be a percentage in some implementations; record once, don't fail the matrix.
      soft(`matrix: progress aria-valuemax equals counter max (${row.bookId}/${row.scope}/${row.order})`, Number(progressMax) === maxN, `${progressMax} vs ${maxN}`);
    }
    if (checked % 6 === 0) console.log(`  … ${checked}/30 checked`);
  }
  check('study UI: all 30 combinations open with expected first word', problems.length === 0, problems.slice(0, 8).join(' | '));
  console.log(`  checked ${checked} combos`);

  // shuffle determinism + reload stability through the UI
  await go(page, '/study?book=kaoyan&scope=selected&order=shuffle&mode=new', '[data-testid="study-page"]');
  await page.waitForSelector('[data-testid="study-word"]');
  const firstShuffle = await text(page, '[data-testid="study-word"]');
  const expectedShuffle = matrixByKey.get('kaoyan:selected:shuffle')?.first5[0];
  check('study UI: shuffle first word matches deterministic seed', firstShuffle.toLowerCase() === (expectedShuffle || '').toLowerCase(), `${firstShuffle} vs ${expectedShuffle}`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="study-word"]', { timeout: 15000 });
  check('study UI: shuffle is stable after reload', (await text(page, '[data-testid="study-word"]')) === firstShuffle, await text(page, '[data-testid="study-word"]'));

  await go(page, '/study?book=gaokao&scope=selected&order=frequency&mode=new', '[data-testid="study-page"]');
  await page.waitForSelector('[data-testid="study-word"]');
  await shot(page, 'mobile-study-frequency');
  summarizeBag(bag, 'matrix');
  await ctx.close();
}

// ---------------------------------------------------------------------------
// Study: reveal → 3 ratings → summary; keyboard
// ---------------------------------------------------------------------------
async function ensureRevealed(page) {
  if ((await page.locator('[data-testid="study-card-revealed"]').count()) > 0) return true;
  const reveal = page.locator('[data-testid="reveal"]');
  if ((await reveal.count()) > 0) await reveal.first().click();
  else await page.keyboard.press('Space');
  try {
    await page.waitForSelector('[data-testid="study-card-revealed"]', { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

function seedState({ bookId = 'kaoyan', dailyGoal = 10, autoSpeak = false, words = {}, theme = 'light' } = {}) {
  return {
    version: 1,
    settings: { theme, dailyGoal, autoSpeak, selectedBookId: bookId },
    prefs: { [bookId]: { scope: 'selected', order: 'frequency' } },
    words,
    days: {},
    streak: { current: 0, longest: 0, lastActiveDay: null },
  };
}

function wordProgressFromData(bookId, word, overrides = {}) {
  const entry = bookWords[bookId].find((w) => w.w.toLowerCase() === word.toLowerCase());
  const now = Date.now();
  return {
    w: entry?.w || word,
    bookId,
    tr: entry?.tr || [],
    uk: entry?.uk || '',
    us: entry?.us || '',
    level: 1,
    seen: 2,
    good: 1,
    hard: 0,
    again: 0,
    createdAt: now - 3 * 86400000,
    lastSeenAt: now - 86400000,
    lastSeenDay: '2026-12-18',
    nextReviewAt: now - 60000,
    ...overrides,
  };
}

async function testStudy() {
  console.log('\n— study flow —');
  const ctx = await seededContext(seedState({ dailyGoal: 10 }), MOBILE);
  const page = await ctx.newPage();
  const bag = newBag();
  watch(page, bag);
  const url = '/study?book=kaoyan&scope=selected&order=frequency&mode=new';
  await go(page, url, '[data-testid="study-page"]');
  await page.waitForSelector('[data-testid="study-word"]', { timeout: 15000 });
  const firstWord = await text(page, '[data-testid="study-word"]');
  const expectedFirst = matrixByKey.get('kaoyan:selected:frequency').first5[0];
  check('study: first word follows frequency order', firstWord.toLowerCase() === expectedFirst.toLowerCase(), `${firstWord} vs ${expectedFirst}`);
  check('study: mode=new', (await page.locator('[data-testid="study-page"]').getAttribute('data-mode')) === 'new');
  const counter0 = await text(page, '[data-testid="study-counter"]');
  const max0 = counterMax(counter0);
  check('study: dailyGoal=10 caps the group at <= 10', Boolean(max0) && max0 > 0 && max0 <= 10, `counter="${counter0}"`);
  check('study: definition hidden before reveal', (await page.locator('[data-testid="study-card-revealed"]').count()) === 0);
  check('study: ai entry exists', (await page.locator('[data-testid="ai-open"]').count()) > 0);
  await shot(page, 'mobile-study-front');

  await page.locator('[data-testid="reveal"]').click();
  await page.waitForSelector('[data-testid="study-card-revealed"]', { timeout: 3000 });
  const revealedText = sq(await page.locator('[data-testid="study-card-revealed"]').innerText());
  const entry = bookWords.kaoyan.find((w) => w.w.toLowerCase() === firstWord.toLowerCase());
  const defVisible = entry ? entry.tr.some((t) => revealedText.includes(sq(t))) : false;
  soft('study: revealed card shows the dictionary definition(s)', defVisible, `${firstWord}: ${entry?.tr?.join(' / ')}`);
  for (const r of ['again', 'hard', 'good']) {
    check(`study: rating-${r} visible after reveal`, (await page.locator(`[data-testid="rating-${r}"]`).count()) === 1);
  }
  const goodLabel = await page.locator('[data-testid="rating-good"]').getAttribute('aria-label');
  check('study: rating buttons have descriptive aria-labels', Boolean(goodLabel) && goodLabel.length >= 2, goodLabel);
  await shot(page, 'mobile-study-revealed');

  // Rate through the group; mix all three ratings.
  const plan = ['again', 'hard', 'good', 'good', 'good', 'again', 'good', 'hard', 'good', 'good'];
  const seen = [];
  const rated = { known: 0, hard: 0, again: 0 };
  let reachedSummary = false;
  for (let i = 0; i < 60; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    if ((await page.locator('[data-testid="study-summary"]').count()) > 0) {
      reachedSummary = true;
      break;
    }
    // eslint-disable-next-line no-await-in-loop
    if ((await page.locator('[data-testid="study-page"]').count()) === 0) break;
    // eslint-disable-next-line no-await-in-loop
    const w = await text(page, '[data-testid="study-word"]');
    if (!w) break;
    seen.push(w);
    // eslint-disable-next-line no-await-in-loop
    const revealed = await ensureRevealed(page);
    if (!revealed) break;
    const rating = plan[Math.min(i, plan.length - 1)];
    // eslint-disable-next-line no-await-in-loop
    await page.locator(`[data-testid="rating-${rating}"]`).click();
    rated[rating === 'good' ? 'known' : rating] += 1;
    // wait for either the summary or the next word (avoid re-clicking the old word)
    // eslint-disable-next-line no-await-in-loop
    await waitUntil(async () => {
      if ((await page.locator('[data-testid="study-summary"]').count()) > 0) return true;
      const el = page.locator('[data-testid="study-word"]');
      if ((await el.count()) === 0) return true;
      return (await text(page, '[data-testid="study-word"]')) !== w;
    }, 5000, 120);
  }
  if (!reachedSummary) {
    // maybe the summary is in the URL / after a transition; give it one more moment
    reachedSummary = await waitUntil(async () => (await page.locator('[data-testid="study-summary"]').count()) > 0, 2000);
  }
  check('study: reaches summary after finishing the group', reachedSummary, `rated ${seen.length} words, still at ${page.url()}`);
  check('study: first three queue words follow the expected order', seen.slice(0, 3).every((w, i) => w.toLowerCase() === matrixByKey.get('kaoyan:selected:frequency').first5[i].toLowerCase()), seen.slice(0, 3).join(','));

  if (reachedSummary) {
    const title = await text(page, '[data-testid="study-summary"]');
    check('study: summary title/copy shown', /记完|这一组/.test(title), title.slice(0, 80));
    const attrs = await page.locator('[data-testid="study-summary"]').evaluate((el) => ({
      known: el.getAttribute('data-known'),
      hard: el.getAttribute('data-hard'),
      again: el.getAttribute('data-again'),
      seconds: el.getAttribute('data-seconds'),
    }));
    check('study: summary known/hard/again counts match ratings', Number(attrs.known) === rated.known && Number(attrs.hard) === rated.hard && Number(attrs.again) === rated.again, `attrs=${JSON.stringify(attrs)} rated=${JSON.stringify(rated)}`);
    check('study: summary has a numeric seconds field', attrs.seconds !== null && Number.isFinite(Number(attrs.seconds)), String(attrs.seconds));
    check('study: summary has 再学一组 + 回到首页', (await page.locator('[data-testid="summary-again"]').count()) === 1 && (await page.locator('[data-testid="summary-home"]').count()) === 1);
    check('study: no 去复习 button when nothing is due', (await page.locator('[data-testid="summary-review"]').count()) === 0);
    await shot(page, 'mobile-study-summary');
    await page.locator('[data-testid="summary-home"]').click();
    await page.waitForSelector('[data-testid="home-study-cta"]', { timeout: 10000 });
    check('study: summary-home returns to home', new URL(page.url()).pathname === '/', page.url());
  }

  // Persisted progress shape
  await page.waitForTimeout(450);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('moci:state:v1') || '{}'));
  const keys = Object.keys(saved.words || {});
  check('study: progress persisted in localStorage', keys.length >= 1, `keys=${keys.length}`);
  const firstKey = `kaoyan:${firstWord.toLowerCase()}`;
  check('study: first word persisted with again counter', Boolean(saved.words?.[firstKey]) && saved.words[firstKey].seen >= 1 && saved.words[firstKey].again >= 1, JSON.stringify(saved.words?.[firstKey] || null).slice(0, 200));
  check('study: daily stats recorded', Boolean(saved.days && Object.values(saved.days).some((d) => d.studied > 0)), JSON.stringify(saved.days || {}).slice(0, 160));
  summarizeBag(bag, 'study');
  await ctx.close();

  // Keyboard-only study session (clean context)
  console.log('  keyboard study…');
  const kctx = await browser.newContext(MOBILE);
  const kpage = await kctx.newPage();
  const kbag = newBag();
  watch(kpage, kbag);
  await go(kpage, url, '[data-testid="study-page"]');
  await kpage.waitForSelector('[data-testid="study-word"]', { timeout: 15000 });
  await kpage.evaluate(() => {
    if (document.activeElement && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await kpage.keyboard.press('Space');
  const kRevealed = await kpage
    .waitForSelector('[data-testid="study-card-revealed"]', { timeout: 2500 })
    .then(() => true)
    .catch(() => false);
  check('study keyboard: Space reveals when focus is not in a control', kRevealed);
  if (kRevealed) {
    const before = await text(kpage, '[data-testid="study-word"]');
    await kpage.keyboard.press('3');
    await waitUntil(async () => {
      if ((await kpage.locator('[data-testid="study-summary"]').count()) > 0) return true;
      return (await text(kpage, '[data-testid="study-word"]')) !== before;
    }, 4000, 120);
    const after = await text(kpage, '[data-testid="study-word"]');
    const kstate = await kpage.evaluate(() => JSON.parse(localStorage.getItem('moci:state:v1') || '{}'));
    const anyGood = Object.values(kstate.words || {}).some((w) => w.good === 1 && w.w.toLowerCase() === before.toLowerCase());
    check('study keyboard: "3" rates good and advances', anyGood && after !== before, `${before} -> ${after}`);
  }
  summarizeBag(kbag, 'study-keyboard');
  await kctx.close();
}

// ---------------------------------------------------------------------------
// AI (keyed server)
// ---------------------------------------------------------------------------
async function waitAIIdle(page, timeout = 15000) {
  try {
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="ai-stream"]');
        return Boolean(el) && el.getAttribute('data-streaming') !== 'true';
      },
      null,
      { timeout },
    );
    return true;
  } catch {
    return false;
  }
}
/** Waits for the complete mock answer (its last sentence is a stable marker). */
async function waitAIComplete(page, timeout = 15000) {
  try {
    await page.waitForFunction(
      () => {
        const els = [...document.querySelectorAll('[data-testid="ai-stream"]')];
        const el = els[els.length - 1];
        return Boolean(el) && el.getAttribute('data-streaming') !== 'true' && /不得不放弃/.test(el.textContent || '');
      },
      null,
      { timeout },
    );
    return true;
  } catch {
    return false;
  }
}
async function openSheet(page) {
  const btn = page.locator('[data-testid="ai-open"]').first();
  await btn.click();
  await page.waitForSelector('[data-testid="ai-sheet"]', { timeout: 8000 });
  return btn;
}

async function testAI() {
  console.log('\n— AI with local mock upstream —');
  const ctx = await browser.newContext(MOBILE);
  const page = await ctx.newPage();
  const bag = newBag();
  watch(page, bag);
  const url = '/study?book=kaoyan&scope=selected&order=frequency&mode=new';
  await go(page, url, '[data-testid="study-page"]');
  await page.waitForSelector('[data-testid="study-word"]', { timeout: 15000 });
  const studyWordBefore = await text(page, '[data-testid="study-word"]');
  const studyCounterBefore = await text(page, '[data-testid="study-counter"]');

  // 1) open sheet, auto explain, slow stream, check the stop control BEFORE doing other work
  mock.mode = 'slow';
  const aiBefore = bag.ai.length;
  await openSheet(page);
  const statusOk = await page
    .waitForSelector('[data-testid="ai-status"][data-status="connected"]', { timeout: 8000 })
    .then(() => true)
    .catch(() => false);
  check('ai: sheet opens with connected status', statusOk);
  await waitUntil(async () => bag.ai.length > aiBefore, 3500);
  if (bag.ai.length === aiBefore) {
    soft('ai: opening the sheet auto-requests explain', false, 'no auto request seen; clicking explain chip');
    const exp = page.locator('[data-testid="ai-action-explain"]');
    if ((await exp.count()) > 0) {
      await exp.first().click();
      await waitUntil(async () => bag.ai.length > aiBefore, 4000);
    }
  }
  check('ai: opening the sheet does not double-request (StrictMode)', bag.ai.length - aiBefore <= 1, `${bag.ai.length - aiBefore} POST /api/ai/word`);
  await sleep(200);
  const initialWord = await text(page, '[data-testid="ai-word"]');
  check('ai: sheet opens on the current study word', initialWord === studyWordBefore, `${initialWord} vs ${studyWordBefore}`);
  const stopAppeared = await page
    .locator('[data-testid="ai-stop"]')
    .waitFor({ state: 'visible', timeout: 3000 })
    .then(() => true)
    .catch(() => false);
  check('ai: stop button appears while streaming', stopAppeared);
  const streaming = await page
    .waitForSelector('[data-testid="ai-stream"][data-streaming="true"]', { timeout: 3000 })
    .then(() => true)
    .catch(() => false);
  check('ai: streaming state visible', streaming);
  const t1 = await text(page, '[data-testid="ai-stream"]');
  await page.waitForTimeout(800);
  const t2 = await text(page, '[data-testid="ai-stream"]');
  check('ai: streamed text grows while streaming', t2.length > t1.length, `${t1.length} -> ${t2.length}`);
  // keyboard isolation while dialog is open (blur first so Space can't activate a focused control)
  await page.evaluate(() => {
    if (document.activeElement && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await page.keyboard.press('3');
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  check('ai: study hotkeys (3 / Space) are inert under the open dialog', (await text(page, '[data-testid="study-word"]')) === studyWordBefore && (await text(page, '[data-testid="study-counter"]')) === studyCounterBefore, `word="${await text(page, '[data-testid="study-word"]')}" counter="${await text(page, '[data-testid="study-counter"]')}"`);
  await shot(page, 'mobile-ai-streaming');
  // stop immediately while the slow answer is still streaming
  if (stopAppeared) {
    await page.locator('[data-testid="ai-stop"]').click();
    await page.waitForTimeout(600);
    const stopped = await page.locator('[data-testid="ai-stream"]').getAttribute('data-streaming');
    const afterStop = await text(page, '[data-testid="ai-stream"]');
    await page.waitForTimeout(700);
    const later = await text(page, '[data-testid="ai-stream"]');
    check('ai: stop sets streaming=false and freezes text', stopped !== 'true' && later.length === afterStop.length, `streaming=${stopped} len ${afterStop.length}/${later.length}`);
    soft('ai: stopped answer shows 已停止', /已停止/.test(await text(page, '[data-testid="ai-sheet"]')), 'no 已停止 text');
  }

  // 2) complete answer, click a word in it, go back
  mock.mode = 'stream';
  const reqBeforeExplain = bag.ai.length;
  await page.locator('[data-testid="ai-action-explain"]').click();
  await waitUntil(async () => bag.ai.length > reqBeforeExplain, 4000);
  check('ai: stream finishes with the complete mock answer', await waitAIComplete(page, 15000));
  await page.waitForTimeout(200);
  const finalText = await text(page, '[data-testid="ai-stream"]');
  check('ai: rendered answer contains markdown content from mock', /放弃/.test(finalText) && /abandon/.test(finalText), finalText.slice(0, 80));
  check('ai: markdown rendered (no raw ** markers)', !/\*\*放弃/.test(finalText), finalText.slice(0, 80));
  await shot(page, 'mobile-ai-answer');
  const clickable = page.locator('[data-testid="ai-stream"] button.ai-word[data-word="plan"]');
  if ((await clickable.count()) > 0) {
    const reqBeforeClick = bag.ai.length;
    await clickable.first().click();
    await waitUntil(async () => (await text(page, '[data-testid="ai-word"]')) === 'plan', 5000);
    check('ai: clicking a word in the answer switches the header to it', (await text(page, '[data-testid="ai-word"]')) === 'plan', await text(page, '[data-testid="ai-word"]'));
    await waitUntil(async () => bag.ai.length > reqBeforeClick, 5000);
    check('ai: clicked word triggers one explain request', bag.ai.length - reqBeforeClick === 1, `${bag.ai.length - reqBeforeClick}`);
    await sleep(250);
    await waitAIComplete(page, 15000);
    const localDef = await text(page, '[data-testid="ai-local-def"]');
    soft('ai: clicked known word shows its local dictionary definition', localDef.length > 0, 'ai-local-def empty for plan');
    const reqBeforeBack = bag.ai.length;
    if ((await page.locator('[data-testid="ai-back"]').count()) > 0) {
      await page.locator('[data-testid="ai-back"]').click();
      await waitUntil(async () => (await text(page, '[data-testid="ai-word"]')) === initialWord, 4000);
      await page.waitForTimeout(600);
      check('ai: back returns to the previous word without a new request', (await text(page, '[data-testid="ai-word"]')) === initialWord && bag.ai.length === reqBeforeBack, `word="${await text(page, '[data-testid="ai-word"]')}" expected="${initialWord}" reqs+${bag.ai.length - reqBeforeBack}`);
    } else {
      check('ai: ai-back appears when the word stack has depth', false, 'ai-back missing');
    }
  } else {
    check('ai: English words in the answer are clickable buttons', false, 'button.ai-word[data-word="plan"] not found');
  }

  // 3) action chip
  mock.mode = 'stream';
  const reqBeforeTranslate = bag.ai.length;
  await page.locator('[data-testid="ai-action-translate"]').click();
  await waitUntil(async () => bag.ai.length > reqBeforeTranslate, 5000);
  const lastTranslate = bag.ai[bag.ai.length - 1]?.body;
  check('ai: translate chip sends action=translate', lastTranslate?.action === 'translate', JSON.stringify(lastTranslate)?.slice(0, 120));
  check('ai: browser word request carries word/action/bookId', lastTranslate?.word === initialWord && lastTranslate?.bookId === 'kaoyan', JSON.stringify(lastTranslate)?.slice(0, 120));
  await sleep(250);
  await waitAIComplete(page, 15000);

  // 4) free question
  const reqBeforeAsk = bag.ai.length;
  await page.locator('[data-testid="ai-ask-input"]').fill('这个词在写作里怎么用？');
  await page.locator('[data-testid="ai-ask-input"]').press('Enter');
  await waitUntil(async () => bag.ai.length > reqBeforeAsk, 5000);
  const lastAsk = bag.ai[bag.ai.length - 1]?.body;
  check('ai: free question sends action=ask + question', lastAsk?.action === 'ask' && lastAsk?.question === '这个词在写作里怎么用？', JSON.stringify(lastAsk)?.slice(0, 160));
  await sleep(250);
  await waitAIComplete(page, 15000);
  check('ai: question shown as a user message', /写作里怎么用/.test(await text(page, '[data-testid="ai-messages"]')));
  // empty question must not send
  const beforeEmpty = bag.ai.length;
  await page.locator('[data-testid="ai-ask-input"]').fill('   ');
  await page.locator('[data-testid="ai-ask-input"]').press('Enter');
  await page.waitForTimeout(500);
  check('ai: blank question is not sent', bag.ai.length === beforeEmpty, `${bag.ai.length - beforeEmpty} extra request(s)`);
  await page.locator('[data-testid="ai-ask-input"]').fill('');

  // 5) upstream error → retry
  mock.mode = 'error401';
  await page.locator('[data-testid="ai-action-roots"]').click();
  const errShown = await page
    .waitForSelector('[data-testid="ai-error"]', { timeout: 8000 })
    .then(() => true)
    .catch(() => false);
  const errText = errShown ? await text(page, '[data-testid="ai-error"]') : '';
  check('ai: upstream 401 surfaces a friendly error', errShown && /鉴权|AI_API_KEY/.test(errText), errText);
  check('ai: error text does not leak the fake key or raw upstream body', !/sk-|mock invalid key/.test(errText), errText);
  await shot(page, 'mobile-ai-error');
  mock.mode = 'stream';
  const reqBeforeRetry = bag.ai.length;
  if ((await page.locator('[data-testid="ai-retry"]').count()) > 0) {
    await page.locator('[data-testid="ai-retry"]').click();
    check('ai: retry sends a new request', await waitUntil(async () => bag.ai.length > reqBeforeRetry, 5000), 'no new request');
    await sleep(250);
    check('ai: retry completes', await waitAIComplete(page, 15000));
    await page.waitForTimeout(300);
    soft('ai: error disappears after successful retry', (await page.locator('[data-testid="ai-error"]').count()) === 0, 'ai-error still visible');
  } else {
    check('ai: retry button exists after an error', false, 'ai-retry missing');
  }

  // 6) close (Esc) + focus restore
  await page.keyboard.press('Escape');
  const closed = await closeSheet(page);
  check('ai: Escape closes the sheet', closed);
  check('ai: study page still intact after closing', (await text(page, '[data-testid="study-word"]')) === studyWordBefore);
  const focusAfterClose = await page.evaluate(() => {
    const el = document.activeElement;
    return el ? el.getAttribute('data-testid') || el.tagName : null;
  });
  soft('ai: focus returns to the opener after close', focusAfterClose === 'ai-open', String(focusAfterClose));
  await shot(page, 'mobile-study-after-ai');
  summarizeBag(bag, 'ai');
  await ctx.close();
}

// ---------------------------------------------------------------------------
// AI no-key (offline dictionary) state + profile badge
// ---------------------------------------------------------------------------
async function testNoKey() {
  console.log('\n— AI no-key state —');
  const ctx = await browser.newContext(MOBILE);
  const page = await ctx.newPage();
  const bag = newBag();
  watch(page, bag);
  // route to the no-key server by temporarily overriding go()
  const noKeyGo = async (route, sel) => {
    const r = await page.goto(baseNoKey + route, { waitUntil: 'domcontentloaded', timeout: 30000 });
    if (sel) await page.waitForSelector(sel, { timeout: 20000 });
    return r;
  };
  await noKeyGo('/study?book=kaoyan&scope=selected&order=frequency&mode=new', '[data-testid="study-page"]');
  await page.waitForSelector('[data-testid="study-word"]', { timeout: 15000 });
  const wordBefore = await text(page, '[data-testid="study-word"]');
  await openSheet(page);
  const offlineStatus = await page
    .waitForSelector('[data-testid="ai-status"][data-status="offline"]', { timeout: 8000 })
    .then(() => true)
    .catch(() => false);
  check('no-key: sheet reports offline dictionary status', offlineStatus);
  check('no-key: ai-offline explanation rendered', (await page.locator('[data-testid="ai-offline"]').count()) === 1);
  const offlineText = await text(page, '[data-testid="ai-sheet"]');
  check('no-key: sheet makes AI availability clear without a dead request', /离线|未配置/.test(offlineText) && /AI/.test(offlineText), offlineText.slice(0, 100));
  check('no-key: no action chips / input rendered (no dead controls)', (await page.locator('[data-testid^="ai-action-"]').count()) === 0 && (await page.locator('[data-testid="ai-ask-input"]').count()) === 0);
  check('no-key: no /api/ai/word request is sent', bag.ai.length === 0, `${bag.ai.length} POSTs`);
  check('no-key: local definition still shown', (await text(page, '[data-testid="ai-local-def"]')).length > 0);
  await shot(page, 'mobile-ai-offline');
  // keyboard isolation + Escape
  await page.keyboard.press('3');
  await page.keyboard.press('Space');
  await page.waitForTimeout(250);
  check('no-key: study hotkeys inert under the dialog', (await text(page, '[data-testid="study-word"]')) === wordBefore);
  await page.keyboard.press('Escape');
  const noKeyClosed = await closeSheet(page);
  check('no-key: Escape closes the sheet', noKeyClosed);

  // profile badge on the no-key server
  await noKeyGo('/profile', '.profile-page');
  await page.waitForTimeout(700);
  const badge = await text(page, '.profile-ai-badge');
  check('no-key: profile AI badge reads 离线词典模式', /离线词典/.test(badge), badge);
  summarizeBag(bag, 'no-key');
  await ctx.close();
}

// ---------------------------------------------------------------------------
// Review page (seeded due words)
// ---------------------------------------------------------------------------
async function testReview() {
  console.log('\n— review —');
  const dueWords = ['abandon', 'ability'];
  const seed = seedState({
    dailyGoal: 20,
    words: Object.fromEntries(dueWords.map((w) => [`kaoyan:${w}`, wordProgressFromData('kaoyan', w)])),
  });
  const ctx = await seededContext(seed, MOBILE);
  const page = await ctx.newPage();
  const bag = newBag();
  watch(page, bag);
  await go(page, '/review', '[data-testid="review-page"]');
  await page.waitForTimeout(500);
  const dueCountText = await text(page, '[data-testid="review-due-count"]');
  check('review: due count shows 2', firstInt(dueCountText) === 2, dueCountText);
  for (const w of dueWords) {
    check(`review: preview row for ${w}`, (await page.locator(`[data-testid="review-word-${w}"]`).count()) === 1);
  }
  await shot(page, 'mobile-review');
  // review row AI entry
  mock.mode = 'stream';
  await page.locator('[data-testid="review-ai-abandon"]').click();
  await page.waitForSelector('[data-testid="ai-sheet"]', { timeout: 8000 });
  await waitUntil(async () => (await text(page, '[data-testid="ai-word"]')) === 'abandon', 4000);
  check('review: per-word AI entry opens sheet for that word', (await text(page, '[data-testid="ai-word"]')) === 'abandon', await text(page, '[data-testid="ai-word"]'));
  await page.waitForTimeout(600);
  await page.locator('[data-testid="ai-close"]').click();
  await closeSheet(page);
  // start review session
  await page.locator('[data-testid="review-start"]').click();
  await page.waitForSelector('[data-testid="study-page"]', { timeout: 12000 });
  check('review: start opens /study', /\/study/.test(page.url()), page.url());
  check('review: study page is in review mode', (await page.locator('[data-testid="study-page"]').getAttribute('data-mode')) === 'review', await page.locator('[data-testid="study-page"]').getAttribute('data-mode'));
  await page.waitForSelector('[data-testid="study-word"]', { timeout: 12000 });
  const reviewWord = await text(page, '[data-testid="study-word"]');
  check('review: review queue serves one of the due words', dueWords.map((w) => w.toLowerCase()).includes(reviewWord.toLowerCase()), reviewWord);
  await ensureRevealed(page);
  await page.locator('[data-testid="rating-good"]').click();
  await page.waitForTimeout(500);
  const afterState = await page.evaluate(() => JSON.parse(localStorage.getItem('moci:state:v1') || '{}'));
  const ratedKey = `kaoyan:${reviewWord.toLowerCase()}`;
  check('review: rating a due word updates its progress', Boolean(afterState.words?.[ratedKey]) && afterState.words[ratedKey].seen >= 3, JSON.stringify(afterState.words?.[ratedKey] || null).slice(0, 160));
  await shot(page, 'mobile-review-study');
  summarizeBag(bag, 'review');
  await ctx.close();

  // empty review state
  const ectx = await browser.newContext(MOBILE);
  const epage = await ectx.newPage();
  const ebag = newBag();
  watch(epage, ebag);
  await go(epage, '/review', '[data-testid="review-page"]');
  await epage.waitForTimeout(600);
  check('review: empty state shown when nothing is due', (await epage.locator('[data-testid="review-empty"]').count()) === 1);
  check('review: next-review hint present in empty state', (await epage.locator('[data-testid="review-next"]').count()) === 1 || (await epage.locator('[data-testid="review-study-new"]').count()) === 1);
  await shot(epage, 'mobile-review-empty');
  summarizeBag(ebag, 'review-empty');
  await ectx.close();
}

// ---------------------------------------------------------------------------
// Word list: scope/order matrix, search, load-more, AI entry
// ---------------------------------------------------------------------------
function searchMatches(words, q) {
  const needle = q.trim().toLowerCase();
  if (!needle) return words;
  return words.filter((w) => w.w.toLowerCase().includes(needle) || w.tr.some((t) => t.toLowerCase().includes(needle)));
}

async function readWordRows(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('li[data-testid="word-row"]')].map((el) => ({
      word: el.getAttribute('data-word'),
      testid: el.getAttribute('data-testid'),
    })),
  );
}

async function testWordList() {
  console.log('\n— word list —');
  const ctx = await browser.newContext(MOBILE);
  const page = await ctx.newPage();
  const bag = newBag();
  watch(page, bag);
  // 6 combos for cet4: first 60 rows must equal expected order
  const combos = [];
  for (const scope of ['selected', 'all']) for (const order of ['forward', 'shuffle', 'frequency']) combos.push([scope, order]);
  for (const [scope, order] of combos) {
    // eslint-disable-next-line no-await-in-loop
    await go(page, `/library/cet4/words?scope=${scope}&order=${order}`, '[data-testid="word-row"]');
    // eslint-disable-next-line no-await-in-loop
    await page.waitForTimeout(450);
    // eslint-disable-next-line no-await-in-loop
    const rows = await readWordRows(page);
    const expected = buildStudyList('cet4', bookWords.cet4, scope, order).slice(0, Math.min(60, rows.length)).map((w) => w.w);
    const actual = rows.slice(0, expected.length).map((r) => r.word);
    check(`wordlist cet4/${scope}/${order}: first ${expected.length} rows match expected order`, expected.length > 0 && JSON.stringify(actual) === JSON.stringify(expected), `first actual=${actual.slice(0, 5).join(',')} expected=${expected.slice(0, 5).join(',')}`);
    // eslint-disable-next-line no-await-in-loop
    const wlCount = await text(page, '[data-testid="wl-count"]');
    const list = buildStudyList('cet4', bookWords.cet4, scope, order);
    check(`wordlist cet4/${scope}/${order}: wl-count shows scope size`, containsNum(wlCount, list.length), wlCount);
    if (scope === 'selected' && order === 'frequency') {
      // eslint-disable-next-line no-await-in-loop
      await shot(page, 'mobile-wordlist');
    }
  }
  // load more
  await go(page, '/library/cet4/words?scope=selected&order=frequency', '[data-testid="word-row"]');
  await page.waitForTimeout(400);
  const beforeRows = (await readWordRows(page)).length;
  if ((await page.locator('[data-testid="wl-more"]').count()) > 0) {
    await page.locator('[data-testid="wl-more"]').click();
    await waitUntil(async () => (await readWordRows(page)).length > beforeRows, 5000);
    check('wordlist: wl-more loads additional rows', (await readWordRows(page)).length > beforeRows, `${beforeRows} -> ${(await readWordRows(page)).length}`);
  } else {
    soft('wordlist: wl-more button exists', false, 'not found (auto-load only?)');
  }
  // search input a11y
  check('wordlist: search input has an accessible label', Boolean(await page.locator('[data-testid="wl-search"]').getAttribute('aria-label')));

  const selectedList = buildStudyList('cet4', bookWords.cet4, 'selected', 'frequency');
  for (const q of ['abandon', '放弃']) {
    await page.locator('[data-testid="wl-search"]').fill(q);
    await page.waitForTimeout(500);
    const expected = searchMatches(selectedList, q);
    const rows = await readWordRows(page);
    const countText = await text(page, '[data-testid="wl-count"]');
    check(`search "${q}": wl-count matches independent count (${expected.length})`, firstInt(countText) === expected.length, countText);
    const actual = rows.map((r) => r.word);
    const expFirst = expected.slice(0, actual.length).map((w) => w.w);
    check(`search "${q}": rendered rows are the expected prefix`, actual.length > 0 && JSON.stringify(actual) === JSON.stringify(expFirst), `actual=${actual.slice(0, 5).join(',')} expected=${expFirst.slice(0, 5).join(',')}`);
  }
  // AI entry from a search result
  await page.locator('[data-testid="wl-search"]').fill('abandon');
  await page.waitForTimeout(450);
  await page.locator('li[data-testid="word-row"][data-word="abandon"] [data-testid="ai-word-btn"]').click();
  await page.waitForSelector('[data-testid="ai-sheet"]', { timeout: 8000 });
  await waitUntil(async () => (await text(page, '[data-testid="ai-word"]')) === 'abandon', 4000);
  check('wordlist: row AI button opens sheet for abandon', (await text(page, '[data-testid="ai-word"]')) === 'abandon', await text(page, '[data-testid="ai-word"]'));
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await closeSheet(page);
  // word-open (row body) also opens AI
  await page.locator('li[data-testid="word-row"][data-word="abandon"] [data-testid="word-open"]').click();
  await page.waitForSelector('[data-testid="ai-sheet"]', { timeout: 8000 });
  check('wordlist: row body opens the AI sheet too', await page.locator('[data-testid="ai-sheet"]').isVisible());
  await page.keyboard.press('Escape');
  await closeSheet(page);
  // clear
  if ((await page.locator('[data-testid="wl-clear"]').count()) > 0) {
    await page.locator('[data-testid="wl-clear"]').click();
    await page.waitForTimeout(350);
    check('wordlist: clear resets search and rows', (await page.locator('[data-testid="wl-search"]').inputValue()) === '' && (await readWordRows(page)).length > 1);
  } else {
    soft('wordlist: wl-clear exists', false);
  }
  // a term that matches nothing in 精选 but exists in 全部
  let emptyQuery = null;
  for (const w of bookWords.cet4) {
    if (w.core) continue;
    const q = w.w.toLowerCase();
    if (!/[a-z]/.test(q) || q.length < 4) continue;
    if (searchMatches(selectedList, q).length === 0) {
      emptyQuery = w.w;
      break;
    }
  }
  if (emptyQuery) {
    await page.locator('[data-testid="wl-search"]').fill(emptyQuery);
    await page.waitForTimeout(500);
    const emptyShown = (await page.locator('[data-testid="wl-empty"]').count()) === 1;
    const allLink = page.locator('[data-testid="wl-search-all"]');
    check(`search "${emptyQuery}": selected-scope empty state + 在全部词中搜索`, emptyShown && (await allLink.count()) === 1, `empty=${emptyShown} searchAll=${await allLink.count()}`);
    if (emptyShown && (await allLink.count()) === 1) {
      await allLink.click();
      await waitUntil(async () => (await page.locator(`li[data-testid="word-row"][data-word="${emptyQuery}"]`).count()) > 0, 5000);
      check(`search "${emptyQuery}": switching to 全部 finds the word`, (await page.locator(`li[data-testid="word-row"][data-word="${emptyQuery}"]`).count()) > 0, page.url());
      check('wordlist: URL scope updated to all', new URL(page.url()).searchParams.get('scope') === 'all', page.url());
    }
  } else {
    soft('wordlist: found a selected-empty/all-present search term', false, 'none found; skipped');
  }
  summarizeBag(bag, 'wordlist');
  await ctx.close();
}

// ---------------------------------------------------------------------------
// Settings / legal / export / reset / theme / goal
// ---------------------------------------------------------------------------
async function testSettings() {
  console.log('\n— settings —');
  const seed = seedState({
    dailyGoal: 20,
    words: { 'kaoyan:abandon': wordProgressFromData('kaoyan', 'abandon') },
  });
  const ctx = await seededContext(seed, MOBILE);
  const page = await ctx.newPage();
  const bag = newBag();
  watch(page, bag);
  await go(page, '/profile', '.profile-page');
  await page.waitForTimeout(900);
  check('settings: AI badge shows online status', /AI 在线|AI 已连接/.test(await text(page, '.profile-ai-badge')), await text(page, '.profile-ai-badge'));
  check('settings: AI row shows provider/model', /MockProvider/.test(await text(page, '.profile-ai-line')), await text(page, '.profile-ai-line'));
  check('settings: overview reflects 1 studied word', /1\s*已学/.test(sq(await text(page, '.profile-stats'))), await text(page, '.profile-stats'));
  await shot(page, 'mobile-profile');

  // theme
  const darkBtn = page.locator('[role="group"][aria-label="外观主题"] button').filter({ hasText: '夜间' });
  await darkBtn.click();
  await page.waitForTimeout(350);
  check('settings: 夜间 switches html[data-theme=dark]', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
  await shot(page, 'mobile-profile-dark');
  await page.locator('[role="group"][aria-label="外观主题"] button').filter({ hasText: '日间' }).click();
  await page.waitForTimeout(300);
  check('settings: 日间 switches back to light', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light');

  // goal
  const goalBtn = page.locator('[role="group"][aria-label="每日目标"] button').filter({ hasText: /^10$/ });
  await goalBtn.click();
  await page.waitForTimeout(450);
  check('settings: daily goal 10 pressed', (await goalBtn.getAttribute('aria-pressed')) === 'true');
  let saved = await page.evaluate(() => JSON.parse(localStorage.getItem('moci:state:v1') || '{}'));
  check('settings: dailyGoal=10 persisted', saved.settings?.dailyGoal === 10, JSON.stringify(saved.settings || {}).slice(0, 120));
  // goal applies to a new study group
  await go(page, '/study?book=kaoyan&scope=selected&order=frequency&mode=new', '[data-testid="study-page"]');
  await page.waitForSelector('[data-testid="study-word"]', { timeout: 15000 });
  const counter = await text(page, '[data-testid="study-counter"]');
  const goalMax = counterMax(counter);
  check('settings: 每日目标 10 caps the study group', Boolean(goalMax) && goalMax > 0 && goalMax <= 10, counter);
  await go(page, '/profile', '.profile-page');
  await page.waitForTimeout(700);

  // autoSpeak
  const sw = page.locator('[role="switch"][aria-label="自动发音"]');
  const before = await sw.getAttribute('aria-checked');
  await sw.click();
  await page.waitForTimeout(400);
  const after = await sw.getAttribute('aria-checked');
  saved = await page.evaluate(() => JSON.parse(localStorage.getItem('moci:state:v1') || '{}'));
  check('settings: 自动发音 toggles + persists', before !== after && saved.settings?.autoSpeak === (after === 'true'), `${before} -> ${after}`);

  // export
  const downloadPromise = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
  await page.getByRole('button', { name: /导出数据/ }).click();
  const download = await downloadPromise;
  if (download) {
    const file = await download.path();
    const raw = fs.readFileSync(file, 'utf8');
    let parsed = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      /* ignore */
    }
    check('settings: export downloads a valid JSON backup with settings + words', Boolean(parsed?.settings) && Boolean(parsed?.words?.['kaoyan:abandon']) && /^moci-backup-/.test(download.suggestedFilename()), download.suggestedFilename());
  } else {
    check('settings: 导出数据 triggers a download', false, 'no download event');
  }

  // legal dialog
  await page.getByRole('button', { name: /关于与许可/ }).click();
  await page.waitForSelector('[role="dialog"]', { timeout: 5000 });
  await waitUntil(async () => /Qwerty Learner/.test(await text(page, '[role="dialog"]')), 6000);
  const legalText = await text(page, '[role="dialog"]');
  check('settings: 关于与许可 dialog loads notices with Qwerty + wordfreq + GPLv3', /Qwerty Learner/.test(legalText) && /wordfreq/.test(legalText) && /GPL-3\.0/.test(legalText), legalText.slice(0, 120));
  await shot(page, 'mobile-legal');
  // modal focus containment probe
  const trap = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    return { contains: Boolean(dialog && dialog.contains(document.activeElement)) };
  });
  let escapes = 0;
  for (let i = 0; i < 14; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await page.keyboard.press('Tab');
    // eslint-disable-next-line no-await-in-loop
    const inside = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      return Boolean(dialog && dialog.contains(document.activeElement));
    });
    if (!inside) escapes += 1;
  }
  soft('settings: focus stays inside the 关于与许可 modal while tabbing', escapes === 0, `${escapes}/14 Tab presses escaped the dialog (focus trap missing?)`);
  void trap;
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  check('settings: Escape closes the legal dialog', (await page.locator('[role="dialog"]').count()) === 0);
  const focusBack = await page.evaluate(() => (document.activeElement?.textContent || '').includes('关于与许可'));
  soft('settings: focus returns to 关于与许可 after close', focusBack, 'focus not restored');

  // reset dialog cancel + confirm
  await page.getByRole('button', { name: '清空数据', exact: true }).click();
  await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 });
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await page.waitForTimeout(300);
  saved = await page.evaluate(() => JSON.parse(localStorage.getItem('moci:state:v1') || '{}'));
  check('settings: 清空 cancel keeps progress', Boolean(saved.words?.['kaoyan:abandon']));
  await page.getByRole('button', { name: '清空数据', exact: true }).click();
  await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 });
  await page.getByRole('button', { name: '清空', exact: true }).click();
  await page.waitForTimeout(600);
  saved = await page.evaluate(() => JSON.parse(localStorage.getItem('moci:state:v1') || '{}'));
  check('settings: 清空 confirm clears words but keeps settings', Object.keys(saved.words || {}).length === 0 && saved.settings?.dailyGoal === 10, `words=${Object.keys(saved.words || {}).length}`);
  await page.waitForTimeout(500);
  await shot(page, 'mobile-profile-after-reset');
  summarizeBag(bag, 'settings');
  await ctx.close();

  // legal assets served
  const notice = await fetch(`${baseKey}/legal/THIRD_PARTY_NOTICES.md`);
  const noticeText = await notice.text();
  check('legal: /legal/THIRD_PARTY_NOTICES.md serves 200 with source attributions', notice.ok && /Qwerty Learner/.test(noticeText) && /wordfreq/.test(noticeText), `status=${notice.status}`);
  const license = await fetch(`${baseKey}/legal/LICENSE.txt`);
  const licenseText = await license.text();
  check('legal: /legal/LICENSE.txt serves GPL-3.0 text', license.ok && /GNU GENERAL PUBLIC LICENSE/.test(licenseText) && /Version 3/.test(licenseText), `status=${license.status}`);
}

// ---------------------------------------------------------------------------
// Desktop smoke + screenshots
// ---------------------------------------------------------------------------
async function testDesktop() {
  console.log('\n— desktop 1440×900 —');
  const ctx = await browser.newContext(DESKTOP);
  const page = await ctx.newPage();
  const bag = newBag();
  watch(page, bag);
  await go(page, '/', '[data-testid="home-study-cta"]');
  check('desktop: rail visible / dock hidden', (await page.locator('.rail').isVisible()) && !(await page.locator('.dock').isVisible()));
  await shot(page, 'desktop-home');
  await go(page, '/library', '[data-testid="book-card-kaoyan"]');
  await shot(page, 'desktop-library');
  await go(page, '/library/cet4', '[data-testid="book-start"]');
  await shot(page, 'desktop-book-cet4');
  await go(page, '/library/cet4/words?scope=selected&order=frequency', '[data-testid="word-row"]');
  await page.waitForTimeout(500);
  await shot(page, 'desktop-wordlist');
  await go(page, '/study?book=kaoyan&scope=selected&order=frequency&mode=new', '[data-testid="study-page"]');
  await page.waitForSelector('[data-testid="study-word"]', { timeout: 15000 });
  await ensureRevealed(page);
  await shot(page, 'desktop-study-revealed');
  mock.mode = 'stream';
  await openSheet(page);
  await page.waitForSelector('[data-testid="ai-status"][data-status="connected"]', { timeout: 8000 }).catch(() => {});
  await sleep(700);
  await waitAIComplete(page, 15000).catch(() => {});
  await page.waitForTimeout(300);
  await shot(page, 'desktop-ai-sheet');
  await page.keyboard.press('Escape');
  await go(page, '/profile', '.profile-page');
  await page.waitForTimeout(800);
  await shot(page, 'desktop-profile');
  summarizeBag(bag, 'desktop');
  await ctx.close();
}

// ---------------------------------------------------------------------------
// PWA: manifest, service worker, offline shell (soft checks — informational)
// ---------------------------------------------------------------------------
async function testPWA() {
  console.log('\n— PWA —');
  const ctx = await browser.newContext(MOBILE);
  const page = await ctx.newPage();
  const bag = newBag();
  watch(page, bag);
  await go(page, '/', '[data-testid="home-study-cta"]');
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
  check('pwa: manifest link present', Boolean(manifestHref), String(manifestHref));
  if (manifestHref) {
    const res = await fetch(new URL(manifestHref, baseKey));
    const json = res.ok ? await res.json().catch(() => null) : null;
    check('pwa: manifest 200 with name/icons/standalone', Boolean(json) && Boolean(json.name) && json.display === 'standalone' && Array.isArray(json.icons) && json.icons.length >= 2, `status=${res.status}`);
    check('pwa: manifest declares 192 + 512 icons', Boolean(json?.icons?.some((i) => /192/.test(i.sizes))) && Boolean(json?.icons?.some((i) => /512/.test(i.sizes))));
    const iconRes = await fetch(`${baseKey}/icons/icon-192.png`);
    check('pwa: icon files are served', iconRes.ok, `status=${iconRes.status}`);
  }
  const swReady = await page.evaluate(
    () =>
      Promise.race([
        navigator.serviceWorker.ready.then((reg) => ({ ok: Boolean(reg.active), scope: reg.scope })),
        new Promise((resolve) => setTimeout(() => resolve({ ok: false, timeout: true }), 9000)),
      ]),
  );
  check('pwa: service worker becomes active', swReady.ok, JSON.stringify(swReady));
  if (swReady.ok) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="home-study-cta"]', { timeout: 12000 });
    const controlled = await page.evaluate(() => Boolean(navigator.serviceWorker.controller));
    check('pwa: page is controlled by the service worker after reload', controlled);
    await go(page, '/library', '[data-testid="book-card-kaoyan"]');
    await page.waitForTimeout(1200);
    await ctx.setOffline(true);
    let offlineOk = false;
    try {
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.waitForSelector('[data-testid="book-card-kaoyan"]', { timeout: 8000 });
      offlineOk = true;
    } catch {
      offlineOk = false;
    }
    soft('pwa: /library still renders from cache when offline', offlineOk, 'offline reload failed or data missing');
    if (offlineOk) {
      await shot(page, 'mobile-offline-library');
      // Legal/notice files are plain .md/.txt; check whether the PWA precache covers them.
      try {
        await page.goto(`${baseKey}/profile`, { waitUntil: 'domcontentloaded', timeout: 12000 });
        await page.waitForSelector('.profile-page', { timeout: 8000 });
        const aboutBtn = page.getByRole('button', { name: /关于与许可/ });
        if ((await aboutBtn.count()) > 0) {
          await aboutBtn.first().click();
          await page.waitForSelector('[role="dialog"]', { timeout: 5000 }).catch(() => {});
          const legalOffline = await waitUntil(async () => /Qwerty Learner/.test(await text(page, '[role="dialog"]')), 5000);
          soft('pwa: 关于与许可 notices load while offline', legalOffline, 'legal .md/.txt not in the service-worker precache');
          await page.keyboard.press('Escape').catch(() => {});
        } else {
          soft('pwa: profile renders while offline', false, 'profile page did not render offline');
        }
      } catch (err) {
        soft('pwa: profile renders while offline', false, String(err.message).split('\n')[0]);
      }
    }
    await ctx.setOffline(false);
  } else {
    soft('pwa: offline library render', false, 'skipped — no active service worker');
  }
  // legal docs may not be in precache; check offline availability (informational)
  await ctx.setOffline(false);
  summarizeBag(bag, 'pwa');
  await ctx.close();
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
const SECTIONS = [
  ['home', testHomeLibraryBook],
  ['matrix', testMatrixUI],
  ['study', testStudy],
  ['ai', testAI],
  ['nokey', testNoKey],
  ['review', testReview],
  ['wordlist', testWordList],
  ['settings', testSettings],
  ['desktop', testDesktop],
  ['pwa', testPWA],
];

async function main() {
  ensureArtifacts();
  loadDataset();
  await startServers();
  browser = await launchBrowser();
  try {
    await testDataMatrix();
    for (const [name, fn] of SECTIONS) {
      if (ONLY && !ONLY.has(name)) continue;
      try {
        await fn();
      } catch (err) {
        check(`section ${name}: completed without throwing`, false, `${String(err.message || err).split('\n')[0]}`);
        console.error(err);
      }
    }
  } finally {
    await browser.close().catch(() => {});
    await stopServers();
  }
  const failed = results.filter((r) => !r.ok && !r.soft);
  const softFailed = results.filter((r) => !r.ok && r.soft);
  console.log('\n=== FLOW SUMMARY ===');
  console.log(`checks: ${results.length}  hard failures: ${failed.length}  soft warnings: ${softFailed.length}`);
  for (const f of failed) console.log(`  FAIL: ${f.id} — ${f.detail}`);
  for (const f of softFailed) console.log(`  WARN: ${f.id} — ${f.detail}`);
  writeJson('flow.json', {
    at: new Date().toISOString(),
    result: failed.length ? 'FAIL' : 'PASS',
    checks: results,
    failed,
    softFailed,
    screenshots: fs.readdirSync(ARTIFACTS_DIR).filter((f) => f.startsWith('flow-') && f.endsWith('.png')).sort(),
    note: 'Self-hosted in-process apps against dist/; keyed AI uses a local mock upstream and a fake key. No real key or external AI call.',
  });
  console.log(`artifacts: ${ARTIFACTS_DIR}`);
  console.log(`\nRESULT: ${failed.length ? 'FAIL' : 'PASS'}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
