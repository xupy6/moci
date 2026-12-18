// Shared helpers for the Moci QA harness.
// Read-only with respect to app sources: everything this harness writes goes to qa/artifacts/.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const QA_DIR = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(QA_DIR, '..');
export const ARTIFACTS_DIR = path.join(QA_DIR, 'artifacts');

/**
 * playwright-core is intentionally NOT a dependency of the app. Reuse what is already
 * installed on this machine (all 1.65.1, matching cached Chromium revision 1255), or a
 * local qa/node_modules install if the caller prefers isolation.
 */
const PACKAGE_ANCHORS = [
  path.join(QA_DIR, 'package.json'),
  '/root/workspace/werewolf-ai/package.json',
  '/root/workspace/软著项目/02_App源码/package.json',
  path.join(ROOT, 'package.json'),
];

export function loadPlaywright() {
  const tried = [];
  for (const anchor of PACKAGE_ANCHORS) {
    if (!fs.existsSync(anchor)) continue;
    try {
      const req = createRequire(anchor);
      const mod = req('playwright-core');
      if (mod && mod.chromium) return mod;
    } catch (err) {
      tried.push(`${anchor}: ${err.code || err.message}`);
    }
  }
  throw new Error(
    'playwright-core not found. Install it with:\n' +
      '  cd ' + QA_DIR + ' && npm install playwright-core@1.65.1\n' +
      'or point NODE_PATH at an existing install. Tried:\n  ' + tried.join('\n  '),
  );
}

export function playwrightVersion() {
  for (const anchor of PACKAGE_ANCHORS) {
    if (!fs.existsSync(anchor)) continue;
    try {
      const req = createRequire(anchor);
      return req('playwright-core/package.json').version;
    } catch {
      // try next anchor
    }
  }
  return 'unknown';
}

export function chromiumExecutable() {
  const candidates = [
    process.env.MOCI_CHROMIUM,
    '/root/.cache/ms-playwright/chromium-1255/chrome-linux-arm64/chrome',
    '/root/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux-arm64/chrome-headless-shell',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error(
    'No Chromium executable found. Set MOCI_CHROMIUM=<path>. Tried:\n  ' + candidates.join('\n  '),
  );
}

export async function launchBrowser() {
  const { chromium } = loadPlaywright();
  const executablePath = chromiumExecutable();
  return chromium.launch({
    executablePath,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--force-color-profile=srgb',
      '--font-render-hinting=none',
      '--disable-background-networking',
    ],
  });
}

export function axeSourcePath() {
  const candidates = [
    path.join(QA_DIR, 'node_modules/axe-core/axe.min.js'),
    '/root/workspace/nextchat/node_modules/axe-core/axe.min.js',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function ensureArtifacts() {
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
  return ARTIFACTS_DIR;
}

export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > -1) {
        out[a.slice(2, eq)] = a.slice(eq + 1);
      } else if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
        out[a.slice(2)] = argv[i + 1];
        i += 1;
      } else {
        out[a.slice(2)] = true;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

export function sanitizeName(s) {
  return String(s)
    .replace(/^https?:\/\//, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80) || 'root';
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function gzipSize(buf) {
  return zlib.gzipSync(buf, { level: 6 }).length;
}

export function writeJson(name, data) {
  ensureArtifacts();
  const file = path.join(ARTIFACTS_DIR, name);
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  return file;
}

// `npm start` serves the built app on the server's default port 8787; `npm run dev` uses Vite on 5173.
// Override with MOCI_URL (or --url) when the app runs on another port/proxy.
export const DEFAULT_URL = process.env.MOCI_URL || 'http://127.0.0.1:8787';
