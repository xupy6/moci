#!/usr/bin/env node
// Generic UI audit for 墨词 Moci: screenshots + overflow + touch targets + axe + reduced-motion/
// reduced-transparency + basic focus visibility. Works on any route; no app-specific selectors needed.
// Detailed key-path / AI flows live in flow.mjs (added once the app UI exists).
//
// Usage:
//   node qa/ui-audit.mjs [--url http://127.0.0.1:4173] [--routes /,/library,/settings]
//   QA_ROUTES=/,/study QA_URL=... node qa/ui-audit.mjs
// Env: MOCI_URL, QA_ROUTES, QA_MAX_ROUTES (default 8), QA_SKIP_320=1
import fs from 'node:fs';
import path from 'node:path';
import {
  ARTIFACTS_DIR,
  DEFAULT_URL,
  axeSourcePath,
  ensureArtifacts,
  launchBrowser,
  parseArgs,
  sanitizeName,
  writeJson,
} from './lib.mjs';

const args = parseArgs();
const base = (args.url || process.env.MOCI_URL || DEFAULT_URL).replace(/\/+$/, '');
const MAX_ROUTES = Number(process.env.QA_MAX_ROUTES || 8);

const VIEWPORTS = [
  { name: 'mobile-390x844', width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  { name: 'desktop-1440x900', width: 1440, height: 900, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
  ...(process.env.QA_SKIP_320 === '1'
    ? []
    : [{ name: 'mobile-320x568', width: 320, height: 568, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reflow: true }]),
];

function routeName(route) {
  return sanitizeName(route === '/' ? 'home' : route.replace(/^\//, '')) || 'home';
}

function normalizeRoute(u) {
  try {
    const url = new URL(u, base + '/');
    if (url.origin !== new URL(base).origin) return null;
    let p = url.pathname + url.search;
    // keep hash-based routers (#/...) but drop plain in-page anchors
    if (/^#\//.test(url.hash)) p += url.hash;
    return p;
  } catch {
    return null;
  }
}

async function discoverRoutes(browser) {
  if (args.routes || process.env.QA_ROUTES) {
    const raw = String(args.routes || process.env.QA_ROUTES);
    return [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))];
  }
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const routes = ['/'];
  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 20_000 });
    await page.waitForTimeout(1500);
    const hrefs = await page.evaluate(() =>
      [...document.querySelectorAll('a[href]')].map((a) => a.href).filter(Boolean),
    );
    for (const href of hrefs) {
      if (/\.(json|png|jpe?g|svg|ico|webp|js|css|woff2?|txt|xml|pdf)(\?|$)/i.test(href)) continue;
      if (/\/api\//.test(href)) continue;
      const r = normalizeRoute(href);
      if (r && !routes.includes(r)) routes.push(r);
      if (routes.length >= MAX_ROUTES) break;
    }
  } catch (err) {
    console.log(`! route discovery failed (${String(err.message).split('\n')[0]}) — auditing "/" only`);
  }
  await ctx.close();
  return routes.slice(0, MAX_ROUTES);
}

// Runs inside the page.
function collectMetrics() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const de = document.documentElement;
  const visible = (el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) !== 0 && r.width > 0 && r.height > 0;
  };
  const id = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    if (cls) s += `.${cls}`;
    const txt = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 32);
    if (txt) s += ` "${txt}${txt.length >= 32 ? '…' : ''}"`;
    return s;
  };

  const all = [...document.querySelectorAll('body *')];
  const overflow = [];
  const glass = [];
  for (const el of all) {
    if (!visible(el)) continue;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1 || r.left < -1) {
      // Ignore elements deliberately parked off-canvas by a parent with overflow hidden? Keep reporting:
      // horizontal overflow is a user-visible risk at mobile widths.
      if (overflow.length < 30) {
        overflow.push({
          el: id(el),
          left: Math.round(r.left),
          right: Math.round(r.right),
          width: Math.round(r.width),
          position: cs.position,
          overflowX: cs.overflowX,
        });
      }
    }
    const bf = cs.backdropFilter || cs.webkitBackdropFilter || 'none';
    if (bf && bf !== 'none' && /blur|saturate|brightness|contrast/.test(bf)) {
      if (glass.length < 20) glass.push({ el: id(el), backdropFilter: bf, rect: { w: Math.round(r.width), h: Math.round(r.height) } });
    }
  }

  const interactiveSel =
    'a[href], button, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="switch"], input:not([type="hidden"]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';
  // Visually-hidden helpers (e.g. the sr-only file input triggered by a visible "导入数据" button)
  // are not user-facing targets; counting their 1x1 clipped box is a harness false positive.
  const interactive = [...document.querySelectorAll(interactiveSel)].filter(visible).filter((el) => {
    if (el.classList.contains('sr-only') || el.closest('.sr-only')) return false;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if ((cs.position === 'absolute' || cs.position === 'fixed') && r.width <= 1 && r.height <= 1) return false;
    if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clipPath === 'inset(50%)') return false;
    return true;
  });
  const tiny = [];
  const small = [];
  for (const el of interactive) {
    let target = el;
    if (el.matches('input[type="checkbox"],input[type="radio"]') && el.closest('label')) target = el.closest('label');
    const r = target.getBoundingClientRect();
    const cs = getComputedStyle(target);
    if (el.tagName === 'A' && cs.display === 'inline') continue; // inline links are exempt (WCAG 2.5.8)
    const w = Math.round(r.width);
    const h = Math.round(r.height);
    const rec = { el: id(target), w, h };
    if (w < 24 || h < 24) tiny.push(rec);
    else if (w < 44 || h < 44) small.push(rec);
  }

  const imgsNoAlt = [...document.images]
    .filter((img) => visible(img) && !img.hasAttribute('alt'))
    .map((img) => img.currentSrc || img.src)
    .slice(0, 10);

  const headings = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')]
    .filter(visible)
    .map((h) => ({ level: Number(h.tagName[1]), text: (h.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80) }));

  const fields = [...document.querySelectorAll('input:not([type="hidden"]),select,textarea')].filter(visible);
  const fieldsInfo = fields.map((el) => ({
    el: id(el),
    type: el.getAttribute('type') || el.tagName.toLowerCase(),
    labeled: Boolean(
      (el.labels && el.labels.length) ||
        el.getAttribute('aria-label') ||
        el.getAttribute('aria-labelledby') ||
        el.getAttribute('title'),
    ),
    placeholder: el.getAttribute('placeholder') || null,
  }));

  const viewportMeta = document.querySelector('meta[name="viewport"]')?.getAttribute('content') || null;
  const manifest = document.querySelector('link[rel="manifest"]')?.href || null;
  const nav = performance.getEntriesByType('navigation')[0];

  return {
    url: location.href,
    title: document.title,
    lang: document.documentElement.lang || null,
    viewportMeta,
    manifest,
    inner: { w: vw, h: vh },
    scroll: {
      w: Math.max(de.scrollWidth, document.body ? document.body.scrollWidth : 0),
      h: Math.max(de.scrollHeight, document.body ? document.body.scrollHeight : 0),
    },
    horizontalOverflow: Math.max(de.scrollWidth, document.body ? document.body.scrollWidth : 0) > vw + 2,
    overflow,
    bodyTextLength: (document.body?.innerText || '').length,
    headings,
    imagesMissingAlt: imgsNoAlt,
    interactiveCount: interactive.length,
    targetsUnder24: tiny,
    targetsUnder44: small,
    fieldsMissingLabel: fieldsInfo.filter((f) => !f.labeled),
    fields: fieldsInfo,
    glass,
    buttons: [...document.querySelectorAll('button,[role="button"]')].filter(visible).map((b) => id(b)).slice(0, 40),
    links: [...document.querySelectorAll('a[href]')].filter(visible).map((a) => ({ text: (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40), href: a.getAttribute('href') })).slice(0, 40),
    navTiming: nav ? { dcl: Math.round(nav.domContentLoadedEventEnd), load: Math.round(nav.loadEventEnd), resources: performance.getEntriesByType('resource').length } : null,
    fontsStatus: document.fonts ? document.fonts.status : null,
  };
}

async function runAxe(page) {
  const axePath = axeSourcePath();
  if (!axePath) return { skipped: 'axe-core not found on this machine' };
  try {
    await page.addScriptTag({ path: axePath });
    return await page.evaluate(async () => {
      const r = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
      });
      const slim = (list) =>
        list.map((v) => ({
          id: v.id,
          impact: v.impact,
          help: v.help,
          helpUrl: v.helpUrl,
          nodes: v.nodes.length,
          samples: v.nodes.slice(0, 3).map((n) => ({ target: n.target, summary: n.failureSummary })),
        }));
      return { violations: slim(r.violations), incomplete: slim(r.incomplete) };
    });
  } catch (err) {
    return { error: String(err.message || err).split('\n')[0] };
  }
}

async function focusWalk(page, steps = 8) {
  const out = [];
  for (let i = 0; i < steps; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await page.keyboard.press('Tab');
    // eslint-disable-next-line no-await-in-loop
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const label = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      return {
        tag: el.tagName.toLowerCase(),
        label,
        focusVisible: el.matches(':focus-visible'),
        outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`,
        boxShadow: cs.boxShadow,
        rect: { w: Math.round(r.width), h: Math.round(r.height) },
      };
    });
    if (!info) break;
    const outlineVisible = !/^none/.test(info.outline) && !/ 0px/.test(info.outline);
    const ringVisible = outlineVisible || (info.boxShadow && info.boxShadow !== 'none');
    out.push({ ...info, indicatorDetected: Boolean(ringVisible) });
  }
  return out;
}

async function auditRoute(browser, vp, route, axePathExists) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.deviceScaleFactor,
    isMobile: vp.isMobile,
    hasTouch: vp.hasTouch,
    locale: 'zh-CN',
  });
  await context.addInitScript(() => {
    window.__mociQaErrors = [];
    window.addEventListener('error', (e) => window.__mociQaErrors.push(String(e.message || e.error || 'error')));
    window.addEventListener('unhandledrejection', (e) => window.__mociQaErrors.push(`unhandledrejection: ${e.reason && (e.reason.message || e.reason)}`));
  });
  const page = await context.newPage();
  const rec = {
    viewport: vp.name,
    route,
    url: base + route,
    status: null,
    loaded: false,
    screenshots: [],
    metrics: null,
    axe: null,
    focus: null,
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    badResponses: [],
    reducedMotionRunning: null,
    reducedTransparency: null,
    pageReportedErrors: [],
    routeError: null,
  };

  page.on('console', (msg) => {
    if (msg.type() === 'error') rec.consoleErrors.push({ text: msg.text().slice(0, 500), location: msg.location() });
  });
  page.on('pageerror', (err) => rec.pageErrors.push(String(err.message || err).slice(0, 500)));
  page.on('requestfailed', (req) => {
    const u = req.url();
    if (/favicon\.ico/.test(u)) return;
    rec.failedRequests.push({ url: u, failure: req.failure()?.errorText || 'unknown' });
  });
  page.on('response', (res) => {
    const u = res.url();
    if (res.status() >= 400 && !/favicon\.ico/.test(u)) rec.badResponses.push({ url: u, status: res.status() });
  });

  const routeSlug = routeName(route);
  try {
    const res = await page.goto(base + route, { waitUntil: 'domcontentloaded', timeout: 25_000 });
    rec.status = res ? res.status() : null;
    rec.loaded = true;
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(700);
    rec.metrics = await page.evaluate(collectMetrics);
    rec.pageReportedErrors = await page.evaluate(() => window.__mociQaErrors || []);

    // Screenshots
    const full = path.join(ARTIFACTS_DIR, `${vp.name}__${routeSlug}__full.png`);
    const viewportShot = path.join(ARTIFACTS_DIR, `${vp.name}__${routeSlug}__viewport.png`);
    await page.screenshot({ path: full, fullPage: true, animations: 'disabled', caret: 'hide' });
    await page.screenshot({ path: viewportShot, fullPage: false, animations: 'disabled', caret: 'hide' });
    rec.screenshots = [full, viewportShot];

    // Accessibility tree scan
    if (axePathExists) rec.axe = await runAxe(page);

    // Keyboard focus visibility on desktop only (mobile is touch-first)
    if (vp.name.startsWith('desktop')) {
      await page.evaluate(() => window.scrollTo(0, 0));
      rec.focus = await focusWalk(page);
    }

    // Reduced motion
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(350);
    rec.reducedMotionRunning = await page.evaluate(
      () => document.getAnimations().filter((a) => a.playState === 'running').length,
    );
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    // Reduced transparency via CDP (Chromium-only, best effort)
    try {
      const client = await context.newCDPSession(page);
      await client.send('Emulation.setEmulatedMedia', {
        media: '',
        features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
      });
      await page.waitForTimeout(200);
      rec.reducedTransparency = await page.evaluate(() => {
        const glass = [...document.querySelectorAll('body *')].filter((el) => {
          const cs = getComputedStyle(el);
          const bf = cs.backdropFilter || cs.webkitBackdropFilter || 'none';
          return bf !== 'none' && /blur/.test(bf);
        });
        return { blurElementsRemaining: glass.length, sample: glass.slice(0, 5).map((el) => el.tagName.toLowerCase()) };
      });
      await client.send('Emulation.setEmulatedMedia', { media: '', features: [] });
    } catch (err) {
      rec.reducedTransparency = { error: String(err.message || err).slice(0, 160) };
    }
  } catch (err) {
    rec.routeError = String(err.message || err).split('\n')[0];
    try {
      const errShot = path.join(ARTIFACTS_DIR, `${vp.name}__${routeSlug}__error.png`);
      await page.screenshot({ path: errShot });
      rec.screenshots.push(errShot);
    } catch {
      /* ignore */
    }
  } finally {
    await context.close();
  }
  return rec;
}

function summarize(results) {
  const issues = [];
  for (const r of results) {
    const tag = `${r.viewport} ${r.route}`;
    if (r.routeError) issues.push({ level: 'error', where: tag, what: `navigation failed: ${r.routeError}` });
    if (r.status && r.status >= 400) issues.push({ level: 'error', where: tag, what: `HTTP ${r.status}` });
    if (r.pageErrors.length) issues.push({ level: 'error', where: tag, what: `page errors: ${r.pageErrors.slice(0, 2).join(' | ')}` });
    if (r.consoleErrors.length) issues.push({ level: 'warn', where: tag, what: `console errors: ${r.consoleErrors.slice(0, 2).map((e) => e.text).join(' | ')}` });
    if (r.failedRequests.length) issues.push({ level: 'error', where: tag, what: `failed requests: ${r.failedRequests.slice(0, 2).map((e) => e.url).join(' | ')}` });
    if (r.badResponses.length) issues.push({ level: 'warn', where: tag, what: `HTTP >=400 resources: ${r.badResponses.slice(0, 2).map((e) => `${e.status} ${e.url}`).join(' | ')}` });
    if (r.metrics) {
      if (r.metrics.horizontalOverflow) issues.push({ level: 'error', where: tag, what: `horizontal overflow (scrollWidth ${r.metrics.scroll.w} > ${r.metrics.inner.w})` });
      if (r.metrics.targetsUnder24.length) issues.push({ level: 'error', where: tag, what: `${r.metrics.targetsUnder24.length} interactive targets < 24px` });
      if (r.metrics.targetsUnder44.length) issues.push({ level: 'warn', where: tag, what: `${r.metrics.targetsUnder44.length} interactive targets < 44px` });
      if (r.metrics.fieldsMissingLabel.length) issues.push({ level: 'warn', where: tag, what: `${r.metrics.fieldsMissingLabel.length} form fields without a label/aria-label` });
      if (r.metrics.imagesMissingAlt.length) issues.push({ level: 'warn', where: tag, what: `${r.metrics.imagesMissingAlt.length} images missing alt` });
    }
    if (r.axe && r.axe.violations) {
      const serious = r.axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      if (serious.length) issues.push({ level: 'error', where: tag, what: `axe serious: ${serious.map((v) => `${v.id}×${v.nodes}`).join(', ')}` });
      const moderate = r.axe.violations.filter((v) => v.impact !== 'critical' && v.impact !== 'serious');
      if (moderate.length) issues.push({ level: 'warn', where: tag, what: `axe other: ${moderate.map((v) => `${v.id}×${v.nodes}`).join(', ')}` });
    }
    if (r.axe && r.axe.error) issues.push({ level: 'warn', where: tag, what: `axe failed: ${r.axe.error}` });
    if (r.focus) {
      const noRing = r.focus.filter((f) => f.focusVisible && !f.indicatorDetected);
      if (noRing.length) issues.push({ level: 'warn', where: tag, what: `focus visible but no outline/box-shadow detected on: ${noRing.slice(0, 3).map((f) => `${f.tag} ${f.label}`).join('; ')}` });
    }
    if (r.reducedMotionRunning > 0) issues.push({ level: 'info', where: tag, what: `${r.reducedMotionRunning} animations still running under prefers-reduced-motion` });
    if (r.reducedTransparency && r.reducedTransparency.blurElementsRemaining > 0) issues.push({ level: 'info', where: tag, what: `${r.reducedTransparency.blurElementsRemaining} backdrop-blur elements remain under prefers-reduced-transparency` });
  }
  return issues;
}

async function main() {
  ensureArtifacts();
  const axePath = axeSourcePath();
  console.log(`Moci UI audit — ${base}`);
  console.log(`axe-core: ${axePath || 'NOT FOUND (a11y scan skipped)'}`);
  const browser = await launchBrowser();
  let results = [];
  try {
    const routes = await discoverRoutes(browser);
    console.log(`routes: ${routes.join(', ')}`);
    for (const vp of VIEWPORTS) {
      for (const route of routes) {
        process.stdout.write(`· ${vp.name} ${route} … `);
        // eslint-disable-next-line no-await-in-loop
        const rec = await auditRoute(browser, vp, route, Boolean(axePath));
        results.push(rec);
        const problems =
          (rec.routeError ? 1 : 0) +
          (rec.status && rec.status >= 400 ? 1 : 0) +
          rec.pageErrors.length +
          (rec.metrics?.horizontalOverflow ? 1 : 0);
        console.log(problems ? `issues (${problems})` : 'ok');
      }
    }
  } finally {
    await browser.close();
  }
  const issues = summarize(results);
  const errors = issues.filter((i) => i.level === 'error');
  const warnings = issues.filter((i) => i.level === 'warn');
  const infos = issues.filter((i) => i.level === 'info');
  console.log('\n=== SUMMARY ===');
  for (const i of errors) console.log(`✗ ${i.where}: ${i.what}`);
  for (const i of infos) console.log(`· ${i.where}: ${i.what}`);
  for (const i of warnings) console.log(`! ${i.where}: ${i.what}`);
  console.log(`\nresults=${results.length} errors=${errors.length} warnings=${warnings.length} info=${infos.length}`);
  const out = {
    at: new Date().toISOString(),
    base,
    viewports: VIEWPORTS.map((v) => v.name),
    routes: [...new Set(results.map((r) => r.route))],
    results,
    issues,
    verdict: errors.length ? 'FAIL' : 'PASS',
  };
  const file = writeJson('ui-audit.json', out);
  console.log(`screenshots + JSON: ${ARTIFACTS_DIR}`);
  console.log(`report: ${file}`);
  console.log(`\nRESULT: ${out.verdict}`);
  process.exit(errors.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
