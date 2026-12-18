#!/usr/bin/env node
// Environment probe for the Moci QA harness.
// 1) proves Chromium launches on this machine, 2) checks CSS feature support,
// 3) renders a small glass sample to a PNG, 4) optionally pings the app URL.
//
// Usage: node qa/env-probe.mjs [--url http://127.0.0.1:4173]
import path from 'node:path';
import {
  ARTIFACTS_DIR,
  DEFAULT_URL,
  chromiumExecutable,
  ensureArtifacts,
  launchBrowser,
  parseArgs,
  playwrightVersion,
  writeJson,
} from './lib.mjs';

const args = parseArgs();
const targetUrl = args.url || DEFAULT_URL;

function line(label, value) {
  console.log(`${String(label).padEnd(28)} ${value}`);
}

async function main() {
  ensureArtifacts();
  const pwVersion = playwrightVersion();
  const result = {
    startedAt: new Date().toISOString(),
    node: process.version,
    platform: `${process.platform}/${process.arch}`,
    playwrightVersion: pwVersion,
    executable: chromiumExecutable(),
    targetUrl,
    browser: null,
    css: null,
    app: null,
    screenshots: [],
    error: null,
  };

  line('Node', process.version);
  line('Platform', `${process.platform}/${process.arch}`);
  line('Chromium executable', chromiumExecutable());
  line('Playwright', `playwright-core ${pwVersion}`);

  let browser;
  try {
    browser = await launchBrowser();
    result.browser = { version: browser.version(), executable: chromiumExecutable() };
    line('Browser version', browser.version());

    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: 'zh-CN',
    });
    const page = await context.newPage();

    // Draw a self-contained glass probe over black/white stripes so blur & compositing are visible.
    await page.setContent(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
      <style>
        html,body{margin:0;height:100%;font-family:system-ui,sans-serif;background:#fff;color:#111}
        .bg{position:fixed;inset:0;display:flex}
        .bg div{flex:1;background:repeating-linear-gradient(45deg,#111 0 18px,#fff 18px 36px)}
        .bg div:last-child{background:#f4f4f5}
        .bar{position:fixed;left:24px;right:24px;bottom:32px;padding:16px 20px;border-radius:28px;
             background:rgba(255,255,255,.78);-webkit-backdrop-filter:blur(20px) saturate(180%);
             backdrop-filter:blur(20px) saturate(180%);border:1px solid rgba(255,255,255,.65);
             box-shadow:0 8px 30px rgba(0,0,0,.10),inset 0 1px 0 rgba(255,255,255,.7);
             font-size:15px;line-height:1.5}
        .bar b{display:block;font-size:36px;font-weight:500;letter-spacing:-.02em}
      </style>
      <div class="bg"><div></div><div></div></div>
      <div class="bar"><b>abandon</b>v. 放弃；抛弃 — glass probe, 390×844</div>`);
    await page.waitForTimeout(250);
    const probeShot = path.join(ARTIFACTS_DIR, 'env-probe.png');
    await page.screenshot({ path: probeShot });
    result.screenshots.push(probeShot);
    line('Glass probe screenshot', probeShot);

    result.css = await page.evaluate(() => ({
      backdropFilter: CSS.supports('backdrop-filter', 'blur(1px)'),
      webkitBackdropFilter: CSS.supports('-webkit-backdrop-filter', 'blur(1px)'),
      reducedTransparencyQuery: matchMedia('(prefers-reduced-transparency: reduce)').media,
      reducedMotionQuery: matchMedia('(prefers-reduced-motion: reduce)').media,
      contrastMoreQuery: matchMedia('(prefers-contrast: more)').media,
      dvh: CSS.supports('height', '100dvh'),
      colorScheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    }));
    line('backdrop-filter support', `${result.css.backdropFilter} (webkit: ${result.css.webkitBackdropFilter})`);
    line('100dvh support', result.css.dvh);
    line('prefers-reduced-transparency', result.css.reducedTransparencyQuery);
    line('prefers-reduced-motion', result.css.reducedMotionQuery);

    // Optional: if the app is already running, record HTTP reachability + title.
    const app = { url: targetUrl, ok: false, status: null, title: null, error: null };
    try {
      const res = await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 10_000 });
      app.status = res ? res.status() : null;
      app.title = await page.title();
      app.ok = Boolean(res && res.status() < 500);
      await page.waitForTimeout(800);
      const appShot = path.join(ARTIFACTS_DIR, 'env-probe-home.png');
      await page.screenshot({ path: appShot });
      result.screenshots.push(appShot);
      line('App URL', `${targetUrl} -> HTTP ${app.status} · "${app.title}"`);
      line('Home screenshot', appShot);
    } catch (err) {
      app.error = err.message.split('\n')[0];
      line('App URL', `${targetUrl} -> not reachable (${app.error})`);
    }
    result.app = app;

    await context.close();
    await browser.close();
    result.ok = true;
  } catch (err) {
    result.error = err.stack || String(err);
    line('ERROR', result.error);
    if (browser) await browser.close().catch(() => {});
  }

  const jsonPath = writeJson('env-probe.json', result);
  line('Report', jsonPath);
  console.log(result.error ? '\nRESULT: FAIL' : '\nRESULT: PASS (browser usable)');
  process.exit(result.error ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
