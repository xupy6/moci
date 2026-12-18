#!/usr/bin/env node
// Independent recomputation of the 5 books × 2 scopes × 3 orders matrix from public/data,
// mirroring the documented rules (deterministic shuffle seed, freq asc, A→Z).
// Used by flow.mjs to know what the UI should display before touching the browser.
//
// Usage: node qa/expectations.mjs [--dir public/data]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs } from './lib.mjs';

export const BOOK_IDS = ['gaokao', 'cet4', 'cet6', 'kaoyan', 'ielts'];
export const SCOPES = ['selected', 'all'];
export const ORDERS = ['forward', 'shuffle', 'frequency'];
export const ORDER_LABEL = { forward: '正序', shuffle: '乱序', frequency: '频率' };
export const SCOPE_LABEL = { selected: '精选', all: '全部' };

// Same deterministic shuffle as src/lib/shuffle.ts (cyrb53 hash + mulberry32).
export function hashString(input) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled(items, seed) {
  const numericSeed = typeof seed === 'string' ? hashString(seed) : seed;
  const random = mulberry32(numericSeed);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function filterByScope(words, scope) {
  return scope === 'selected' ? words.filter((w) => w.core) : words;
}

export function sortByOrder(words, order, seed) {
  if (order === 'shuffle') return shuffled(words, seed);
  if (order === 'frequency') {
    return [...words].sort((a, b) => {
      const diff = (a.freq || Number.MAX_SAFE_INTEGER) - (b.freq || Number.MAX_SAFE_INTEGER);
      return diff !== 0 ? diff : a.w.localeCompare(b.w, 'en', { sensitivity: 'base' });
    });
  }
  return [...words].sort((a, b) => a.w.localeCompare(b.w, 'en', { sensitivity: 'base' }));
}

export function buildStudyList(bookId, words, scope, order) {
  return sortByOrder(filterByScope(words, scope), order, `${bookId}:${scope}:${order}:moci-v1`);
}

export function loadData(dir = path.join(ROOT, 'public', 'data')) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'books.json'), 'utf8'));
  const books = {};
  for (const meta of manifest.books) {
    books[meta.id] = JSON.parse(fs.readFileSync(path.join(dir, `${meta.id}.json`), 'utf8'));
  }
  return { manifest, books };
}

/**
 * Build all 30 combinations and return expectations the UI can be checked against.
 * Deterministic; writes nothing.
 */
export function buildMatrix(dir) {
  const { manifest, books } = loadData(dir);
  const matrix = [];
  const metaById = Object.fromEntries(manifest.books.map((b) => [b.id, b]));
  for (const bookId of BOOK_IDS) {
    const meta = metaById[bookId];
    const data = books[bookId];
    if (!meta || !data) {
      matrix.push({ bookId, error: 'missing book data' });
      continue;
    }
    for (const scope of SCOPES) {
      for (const order of ORDERS) {
        const list = buildStudyList(bookId, data.words, scope, order);
        matrix.push({
          bookId,
          scope,
          order,
          size: list.length,
          expectedSize: scope === 'selected' ? meta.counts.selected : meta.counts.all,
          first5: list.slice(0, 5).map((w) => w.w),
          last3: list.slice(-3).map((w) => w.w),
          minFreq: Math.min(...list.map((w) => w.freq || Number.MAX_SAFE_INTEGER)),
        });
      }
    }
  }
  return { manifest, books, matrix };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const args = parseArgs();
  const dir = path.resolve(ROOT, args.dir || path.join('public', 'data'));
  const { matrix } = buildMatrix(dir);
  let bad = 0;
  for (const row of matrix) {
    if (row.error) {
      bad += 1;
      console.log(`${row.bookId}: ERROR ${row.error}`);
      continue;
    }
    const ok = row.size === row.expectedSize;
    if (!ok) bad += 1;
    console.log(
      `${row.bookId.padEnd(6)} ${row.scope.padEnd(8)} ${row.order.padEnd(9)} n=${String(row.size).padStart(5)} ` +
        `expected=${String(row.expectedSize).padStart(5)} ${ok ? 'OK' : 'MISMATCH'}  ` +
        `first5=[${row.first5.join(', ')}]  minFreq=${row.minFreq}`,
    );
  }
  console.log(`\n${matrix.length} combos, ${bad} problems`);
  process.exit(bad ? 1 : 0);
}
