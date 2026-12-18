#!/usr/bin/env node
// Copy-density audit (added after the user's "文字尽量少、不要不必要的文案、按钮不需要文字说明" preference).
// It does NOT judge functionality; it lists copy that is likely redundant so the team can trim it:
//   - long explanatory blocks (class hints: desc/hint/note/sub/kicker/eyebrow…)
//   - buttons/links that carry a second line of explanatory text
//   - long button labels
//   - repeated visible strings
//   - total visible characters per screen
// Self-contained: serves the built dist/ with an in-process no-key app.
//
// Usage: node qa/copy-audit.mjs [--url http://127.0.0.1:8787]   (--url audits an already-running app)
// Output: qa/artifacts/copy-audit.json + copy-<route>.png screenshots. Exit 0 always (informational).
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { ARTIFACTS_DIR, ROOT, ensureArtifacts, launchBrowser, parseArgs, writeJson } from './lib.mjs';
import { createApp } from '../server/app.mjs';
import { readAIConfig } from '../server/ai.mjs';

const args = parseArgs();
const EXTERNAL = args.url || process.env.MOCI_URL || null;
const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'zh-CN' };

const ROUTES = [
  { name: 'home', path: '/' },
  { name: 'library', path: '/library' },
  { name: 'book-kaoyan', path: '/library/kaoyan' },
  { name: 'wordlist', path: '/library/kaoyan/words?scope=selected&order=frequency' },
  { name: 'study', path: '/study?book=kaoyan&scope=selected&order=frequency&mode=new' },
  { name: 'review', path: '/review' },
  { name: 'profile', path: '/profile' },
];

// Runs inside the page.
function collectCopy() {
  const visible = (el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0 && r.width > 0 && r.height > 0;
  };
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const EXPLAIN_SEL =
    'p, small, figcaption, [class*="desc"], [class*="hint"], [class*="note"], [class*="sub"], [class*="kicker"], [class*="eyebrow"], [class*="caption"], [class*="help"], [class*="tip"]';
  const label = (el) => {
    let s = el.tagName.toLowerCase();
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    if (cls) s += `.${cls}`;
    return s;
  };
  const all = [...document.querySelectorAll(EXPLAIN_SEL)].filter(visible);
  const blocks = all
    .map((el) => ({ el, txt: clean(el.innerText) }))
    .filter(({ el, txt }) => {
      if (txt.length < 12) return false;
      // keep the leaf-most block so parent containers aren't double-counted
      return !all.some((other) => other !== el && el.contains(other) && clean(other.innerText).length >= 12);
    })
    .sort((a, b) => b.txt.length - a.txt.length)
    .slice(0, 30)
    .map(({ el, txt }) => ({ where: label(el), chars: txt.length, text: txt.slice(0, 140) }));

  const buttons = [...document.querySelectorAll('button, a[href], [role="button"]')].filter(visible);
  const withSub = [];
  const longLabels = [];
  for (const el of buttons) {
    const txt = clean(el.innerText);
    if (!txt) continue;
    const subEl = [...el.querySelectorAll('span,p,small,em,strong')].find(
      (child) => visible(child) && /desc|hint|note|sub|soon|badge|meta/i.test(String(child.className || '')),
    );
    const sub = subEl ? clean(subEl.innerText) : '';
    if (sub) withSub.push({ where: label(el), name: txt.slice(0, 70), sub: sub.slice(0, 70) });
    else if (txt.length > 16 || el.innerText.includes('\n')) longLabels.push({ where: label(el), chars: txt.length, name: txt.slice(0, 90) });
  }
  const leafTexts = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.children.length !== 0 || !visible(el)) continue;
    const t = clean(el.textContent);
    if (t.length >= 8) leafTexts.push(t);
  }
  const counts = new Map();
  for (const t of leafTexts) counts.set(t, (counts.get(t) || 0) + 1);
  const duplicates = [...counts.entries()]
    .filter(([, n]) => n > 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([text, count]) => ({ text: text.slice(0, 90), count }));

  const decorations = [...document.querySelectorAll('.kicker, .eyebrow, [class*="kicker"], [class*="eyebrow"]')]
    .filter(visible)
    .map((el) => clean(el.textContent))
    .filter(Boolean);

  const bodyText = clean(document.body.innerText);
  return {
    totalChars: bodyText.length,
    paragraphCount: blocks.length,
    blocks,
    buttons: buttons.length,
    buttonsWithSub: withSub.slice(0, 30),
    longButtonLabels: longLabels.slice(0, 30),
    duplicates,
    decorations,
    h1: [...document.querySelectorAll('h1')].map((h) => clean(h.textContent)).filter(Boolean),
  };
}

async function main() {
  ensureArtifacts();
  let base = EXTERNAL;
  let server = null;
  if (!base) {
    if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
      console.error('dist/index.html not found. Run `npm run build` first (or pass --url).');
      process.exit(2);
    }
    const app = createApp({ aiConfig: readAIConfig({}), distDir: path.join(ROOT, 'dist'), rateLimitPerMin: 500 });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
  }
  base = base.replace(/\/+$/, '');
  console.log(`copy audit — ${base}`);
  const browser = await launchBrowser();
  const context = await browser.newContext(MOBILE);
  const page = await context.newPage();
  const audits = [];
  try {
    for (const route of ROUTES) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await page.goto(base + route.path, { waitUntil: 'domcontentloaded', timeout: 25000 });
        // eslint-disable-next-line no-await-in-loop
        await page.waitForTimeout(1600);
        if (route.name === 'study' && (await page.locator('[data-testid="ai-open"]').count())) {
          // eslint-disable-next-line no-await-in-loop
          await page.locator('[data-testid="ai-open"]').first().click().catch(() => {});
          // eslint-disable-next-line no-await-in-loop
          await page.waitForSelector('[data-testid="ai-sheet"]', { timeout: 6000 }).catch(() => {});
          // eslint-disable-next-line no-await-in-loop
          await page.waitForTimeout(900);
        }
        // eslint-disable-next-line no-await-in-loop
        const metrics = await page.evaluate(collectCopy);
        // eslint-disable-next-line no-await-in-loop
        const shotPath = path.join(ARTIFACTS_DIR, `copy-${route.name}.png`);
        // eslint-disable-next-line no-await-in-loop
        await page.screenshot({ path: shotPath, fullPage: true, animations: 'disabled', caret: 'hide' }).catch(() => {});
        audits.push({ route: route.name, path: route.path, ...metrics, screenshot: shotPath });
        const longBlocks = metrics.blocks.filter((b) => b.chars >= 40);
        const flag =
          metrics.totalChars > 1000 || longBlocks.length > 0 || metrics.buttonsWithSub.length > 0 || metrics.longButtonLabels.length > 3;
        console.log(
          `${flag ? '!' : ' '} ${route.name.padEnd(12)} chars=${String(metrics.totalChars).padStart(4)} blocks>=40=${String(longBlocks.length).padStart(2)} btnSub=${String(metrics.buttonsWithSub.length).padStart(2)} longBtn=${String(metrics.longButtonLabels.length).padStart(2)} dup=${metrics.duplicates.length} decor=${metrics.decorations.length}`,
        );
      } catch (err) {
        console.log(`! ${route.name}: failed (${String(err.message).split('\n')[0]})`);
        audits.push({ route: route.name, path: route.path, error: String(err.message).split('\n')[0] });
      }
    }
  } finally {
    await context.close();
    await browser.close().catch(() => {});
    if (server) {
      try {
        server.closeAllConnections?.();
        server.close();
      } catch {
        /* ignore */
      }
    }
  }
  writeJson('copy-audit.json', {
    at: new Date().toISOString(),
    base,
    preference: '用户偏好：文字尽量少；不要不必要的文案；按钮不需要文字说明。',
    routes: audits,
  });
  // Human-readable summary of the most likely trim targets.
  console.log('\n=== trim candidates (long explanatory blocks ≥ 40 chars) ===');
  for (const a of audits) {
    if (a.error) continue;
    for (const b of a.blocks.filter((x) => x.chars >= 40)) {
      console.log(`  ${a.route} · ${b.where} (${b.chars}) — ${b.text.slice(0, 100)}${b.text.length > 100 ? '…' : ''}`);
    }
  }
  console.log('\n=== buttons/links with secondary explanatory text ===');
  for (const a of audits) {
    if (a.error) continue;
    for (const b of a.buttonsWithSub) console.log(`  ${a.route} · ${b.where} — "${b.name}" + sub "${b.sub}"`);
  }
  console.log('\n=== repeated visible strings ===');
  for (const a of audits) {
    if (a.error) continue;
    for (const d of a.duplicates) console.log(`  ${a.route} · ×${d.count} "${d.text}"`);
  }
  console.log(`\nartifacts: ${path.join(ARTIFACTS_DIR, 'copy-audit.json')}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
