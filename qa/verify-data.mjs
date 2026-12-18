#!/usr/bin/env node
// Independent data-contract validator for 墨词 Moci.
// Re-implements docs/DATA_CONTRACT.md checks WITHOUT importing the data pipeline,
// so the builder's own tests cannot hide a mismatch.
//
// Usage: node qa/verify-data.mjs [--dir public/data] [--quiet]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT, ensureArtifacts, formatBytes, parseArgs, writeJson } from './lib.mjs';

const args = parseArgs();
const dataDir = path.resolve(ROOT, args.dir || path.join('public', 'data'));
const BOOK_ORDER = ['gaokao', 'cet4', 'cet6', 'kaoyan', 'ielts'];
const BASE_SOURCES = {
  gaokao: 'GaoKao_3500.json',
  cet4: 'CET4_T.json',
  cet6: 'CET6_T.json',
  kaoyan: 'KaoYan_3_T.json',
  ielts: 'IELTS_3_T.json',
};
const KNOWN_BASE_FILES = new Set(Object.values(BASE_SOURCES));
const RISKY_SOURCE_RE = /(xdf|liuhongbo|kinglu|wangyong|hongbao|9988|dancidemimi|wang_)/i;
const MIN_FILE_SOFT_LIMIT = 1.6 * 1024 * 1024;

const failures = [];
const warnings = [];
const info = [];
const summaries = [];
let fatal = false;

const fail = (msg) => failures.push(msg);
const warn = (msg) => warnings.push(msg);

function readJson(file, label) {
  let raw;
  try {
    raw = fs.readFileSync(file);
  } catch (err) {
    fail(`${label}: cannot read ${file} (${err.code || err.message})`);
    fatal = true;
    return null;
  }
  const hasBom = raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf;
  if (hasBom) fail(`${label}: file starts with a UTF-8 BOM (contract: no BOM)`);
  let data;
  try {
    data = JSON.parse(raw.toString('utf8'));
  } catch (err) {
    fail(`${label}: invalid JSON (${err.message})`);
    fatal = true;
    return null;
  }
  return { data, raw, hasBom };
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function hasHtmlOrScript(s) {
  return /<\/?[a-z][^>]*>/i.test(s) || /<script/i.test(s) || /javascript:/i.test(s);
}

function hasControlChars(s) {
  // eslint-disable-next-line no-control-regex
  return /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(s);
}

function checkBooksManifest() {
  const manifestPath = path.join(dataDir, 'books.json');
  const loaded = readJson(manifestPath, 'books.json');
  if (!loaded) return null;
  const { data, raw } = loaded;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    fail('books.json: top level must be an object');
    return null;
  }
  if (!Number.isInteger(data.version)) fail('books.json: version must be an integer');
  if (typeof data.generatedAt !== 'string' || Number.isNaN(Date.parse(data.generatedAt))) {
    fail('books.json: generatedAt must be a parseable date string');
  }
  if (data.frequencySource !== undefined) {
    const f = data.frequencySource;
    if (!f || typeof f !== 'object') fail('books.json: frequencySource must be an object when present');
    else {
      for (const k of ['name', 'url', 'license']) {
        if (!isNonEmptyString(f[k])) warn(`books.json: frequencySource.${k} is empty — frequency provenance is incomplete`);
      }
      if (isNonEmptyString(f.license)) info.push(`frequencySource.license = ${f.license}`);
    }
  } else {
    warn('books.json: no frequencySource — cannot tell which frequency dataset was used (license/provenance gap)');
  }
  if (!Array.isArray(data.books)) {
    fail('books.json: books must be an array');
    return null;
  }
  const ids = data.books.map((b) => b && b.id);
  if (ids.length !== BOOK_ORDER.length || !BOOK_ORDER.every((id, i) => ids[i] === id)) {
    fail(`books.json: books order must be exactly [${BOOK_ORDER.join(', ')}], got [${ids.join(', ')}]`);
  }
  const manifest = { raw, bytes: raw.length, books: new Map() };
  for (const book of data.books) {
    if (!book || typeof book !== 'object') {
      fail('books.json: book entry is not an object');
      continue;
    }
    const id = book.id;
    const label = `books.json[${id ?? '?'}]`;
    for (const k of ['name', 'fullName', 'englishName', 'code', 'tagline', 'description', 'selectedLabel', 'selectedRule']) {
      if (!isNonEmptyString(book[k])) fail(`${label}: missing/empty ${k}`);
    }
    if (isNonEmptyString(book.selectedRule) && book.selectedRule.trim().length < 12) {
      warn(`${label}: selectedRule is very short ("${book.selectedRule}") — "精选" must be explainable to users`);
    }
    if (isNonEmptyString(book.description) && book.description.trim().length < 10) {
      warn(`${label}: description is very short`);
    }
    const c = book.counts;
    if (!c || !Number.isInteger(c.selected) || !Number.isInteger(c.all)) {
      fail(`${label}: counts.selected / counts.all must be integers`);
    } else {
      if (c.selected > c.all) fail(`${label}: counts.selected (${c.selected}) > counts.all (${c.all})`);
      if (c.selected < 800) fail(`${label}: counts.selected (${c.selected}) < 800`);
      if (c.all <= 1000) fail(`${label}: counts.all (${c.all}) <= 1000 (coverage target >1000)`);
      if (c.selected === c.all) warn(`${label}: selected === all — "精选" has no effect for this book`);
      if (c.all - c.selected < 50) warn(`${label}: only ${c.all - c.selected} non-selected words — "全部" adds little`);
    }
    if (!Array.isArray(book.sources) || book.sources.length === 0) {
      fail(`${label}: sources must be a non-empty array`);
    } else {
      book.sources.forEach((s, i) => {
        if (!s || typeof s !== 'object') {
          fail(`${label}: sources[${i}] is not an object`);
          return;
        }
        if (!isNonEmptyString(s.file)) fail(`${label}: sources[${i}].file missing`);
        if (!isNonEmptyString(s.url)) fail(`${label}: sources[${i}].url missing`);
        if (!isNonEmptyString(s.name)) warn(`${label}: sources[${i}].name missing`);
        if (isNonEmptyString(s.file)) {
          if (!KNOWN_BASE_FILES.has(s.file)) {
            warn(`${label}: source file "${s.file}" is not one of the five base dictionaries — extra license/provenance review needed`);
          }
          if (RISKY_SOURCE_RE.test(s.file)) {
            warn(`${label}: source "${s.file}" looks like a named commercial wordbook — disclose it in THIRD_PARTY_NOTICES (copyright risk)`);
          }
        }
      });
      if (id && BASE_SOURCES[id] && !book.sources.some((s) => s && s.file === BASE_SOURCES[id])) {
        warn(`${label}: expected base source ${BASE_SOURCES[id]} is not listed in sources`);
      }
    }
    manifest.books.set(id, book);
  }
  return manifest;
}

function checkBook(manifest, id) {
  const entry = manifest.books.get(id);
  if (!entry) return null;
  const label = `${id}.json`;
  const file = path.join(dataDir, `${id}.json`);
  const loaded = readJson(file, label);
  if (!loaded) return null;
  const { data, raw } = loaded;
  const stats = {
    id,
    bytes: raw.length,
    gzipBytes: zlib.gzipSync(raw, { level: 6 }).length,
    words: 0,
    core: 0,
    dupes: 0,
    emptyTr: 0,
    emptyUk: 0,
    emptyUs: 0,
    noPhone: 0,
    phrase: 0,
    sorted: null,
    sampleInversions: [],
    suspiciousGloss: [],
    phoneNotes: [],
    posHeuristic: [],
  };
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    fail(`${label}: top level must be an object`);
    return stats;
  }
  if (data.id !== id) fail(`${label}: id "${data.id}" !== file id "${id}"`);
  if (!isNonEmptyString(data.name)) fail(`${label}: name missing`);
  if (!Array.isArray(data.words)) {
    fail(`${label}: words must be an array`);
    return stats;
  }
  const words = data.words;
  stats.words = words.length;
  const seen = new Map();
  let prevKey = null;
  let prevWord = null;
  let sortBroken = false;
  let firstBadSort = 0;

  words.forEach((w, idx) => {
    const at = `${label} words[${idx}]${w && typeof w.w === 'string' ? ` ("${w.w}")` : ''}`;
    if (!w || typeof w !== 'object') {
      fail(`${at}: entry is not an object`);
      return;
    }
    // w
    if (!isNonEmptyString(w.w)) fail(`${at}: w missing/empty`);
    else {
      if (w.w !== w.w.trim()) fail(`${at}: w has leading/trailing whitespace`);
      if (/[\r\n\t]/.test(w.w)) fail(`${at}: w contains whitespace/control chars`);
      if (hasControlChars(w.w)) fail(`${at}: w contains control chars`);
      if (hasHtmlOrScript(w.w)) fail(`${at}: w contains HTML/script`);
      const key = w.w.toLowerCase();
      if (seen.has(key)) {
        stats.dupes += 1;
        fail(`${at}: duplicate (lowercased "${key}") already at words[${seen.get(key)}]`);
      } else {
        seen.set(key, idx);
      }
      if (/\s/.test(w.w)) stats.phrase += 1;
      if (prevKey !== null && key < prevKey) {
        if (!sortBroken) {
          sortBroken = true;
          firstBadSort = idx;
        }
        if (stats.sampleInversions.length < 5) stats.sampleInversions.push(`words[${idx}] "${w.w}" < previous "${prevWord}"`);
      }
      prevKey = key;
      prevWord = w.w;
    }
    // tr
    if (!Array.isArray(w.tr) || w.tr.length === 0) {
      stats.emptyTr += 1;
      fail(`${at}: tr must be a non-empty array`);
    } else {
      if (w.tr.some((t) => typeof t !== 'string' || !t.trim())) fail(`${at}: tr contains empty/non-string item`);
      for (const t of w.tr) {
        if (typeof t !== 'string') continue;
        if (hasHtmlOrScript(t)) fail(`${at}: tr contains HTML/script (${t.slice(0, 60)}…)`);
        if (hasControlChars(t)) fail(`${at}: tr contains control chars`);
        // Data-quality heuristics (not contract failures): upstream artifacts seen in qwerty data.
        if (/\s[A-Za-z]$/.test(t)) {
          if (stats.suspiciousGloss.length < 20) stats.suspiciousGloss.push(`${w.w}: …${t.slice(-28)}`);
        }
        if (/^v\.\s/.test(t) && /(tion|sion|ment|ness|ity|ance|ence|ism|ist|ology|itude)$/i.test(w.w)) {
          if (stats.posHeuristic.length < 20) stats.posHeuristic.push(`${w.w}: ${t.slice(0, 40)}`);
        }
      }
    }
    // phonetics
    if (typeof w.uk !== 'string') fail(`${at}: uk must be a string`);
    else {
      if (!w.uk.trim()) stats.emptyUk += 1;
      if (w.uk.startsWith('/') || w.uk.endsWith('/')) fail(`${at}: uk must not be wrapped in slashes`);
      if (/\(\s*for\s/.test(w.uk) && stats.phoneNotes.length < 20) stats.phoneNotes.push(`${w.w} uk: ${w.uk}`);
    }
    if (typeof w.us !== 'string') fail(`${at}: us must be a string`);
    else {
      if (!w.us.trim()) stats.emptyUs += 1;
      if (w.us.startsWith('/') || w.us.endsWith('/')) fail(`${at}: us must not be wrapped in slashes`);
      if (/\(\s*for\s/.test(w.us) && stats.phoneNotes.length < 20) stats.phoneNotes.push(`${w.w} us: ${w.us}`);
    }
    if ((typeof w.uk !== 'string' || !w.uk.trim()) && (typeof w.us !== 'string' || !w.us.trim())) stats.noPhone += 1;
    // freq
    if (!Number.isInteger(w.freq) || w.freq < 1) fail(`${at}: freq must be an integer >= 1 (got ${JSON.stringify(w.freq)})`);
    // core
    if (typeof w.core !== 'boolean') fail(`${at}: core must be boolean`);
    else if (w.core) stats.core += 1;
  });

  stats.sorted = !sortBroken;
  if (sortBroken) {
    fail(`${label}: words are not sorted A→Z by w.toLowerCase() (first inversion at words[${firstBadSort}]: ${stats.sampleInversions[0]})`);
  }
  if (entry.counts) {
    if (stats.words !== entry.counts.all) fail(`${label}: words.length ${stats.words} !== books.json counts.all ${entry.counts.all}`);
    if (stats.core !== entry.counts.selected) fail(`${label}: core=true count ${stats.core} !== books.json counts.selected ${entry.counts.selected}`);
  }
  if (stats.emptyTr > 0) warnings.push(`${label}: ${stats.emptyTr} entries with empty tr (counted as failures above)`);
  if (stats.emptyUk > 0 || stats.emptyUs > 0) {
    warn(`${label}: missing phonetics — uk ${stats.emptyUk}/${stats.words}, us ${stats.emptyUs}/${stats.words}, both ${stats.noPhone}; contract allows empty strings but data-quality target says non-empty`);
  }
  if (raw.length > MIN_FILE_SOFT_LIMIT) {
    warn(`${label}: ${formatBytes(raw.length)} exceeds the 1.6 MB soft target (gzip ${formatBytes(stats.gzipBytes)})`);
  }
  return stats;
}

function main() {
  ensureArtifacts();
  info.push(`data dir: ${dataDir}`);
  if (!fs.existsSync(dataDir)) {
    console.error(`data dir not found: ${dataDir}`);
    process.exit(2);
  }
  const manifest = checkBooksManifest();
  let total = 0;
  const allWordSets = new Map();
  if (manifest) {
    for (const id of BOOK_ORDER) {
      const stats = checkBook(manifest, id);
      if (!stats) continue;
      summaries.push(stats);
      total += stats.words;
      // cross-book dedupe
      try {
        const data = JSON.parse(fs.readFileSync(path.join(dataDir, `${id}.json`), 'utf8'));
        for (const w of data.words || []) {
          if (w && typeof w.w === 'string') {
            const k = w.w.toLowerCase();
            if (!allWordSets.has(k)) allWordSets.set(k, new Set());
            allWordSets.get(k).add(id);
          }
        }
      } catch {
        // already reported above
      }
    }
  }
  const uniqueAcross = allWordSets.size;

  // report
  console.log('\n=== Moci data contract audit ===');
  console.log(`dir: ${dataDir}`);
  if (manifest) console.log(`books.json: ${formatBytes(manifest.bytes)} · ${manifest.books.size} books`);
  if (summaries.length) {
    console.log('\nid       words   core   uk-empty  us-empty  bytes      gzip      sorted  dupes');
    for (const s of summaries) {
      console.log(
        `${s.id.padEnd(8)} ${String(s.words).padStart(5)}  ${String(s.core).padStart(5)}  ${String(s.emptyUk).padStart(8)}  ${String(s.emptyUs).padStart(8)}  ${formatBytes(s.bytes).padStart(9)}  ${formatBytes(s.gzipBytes).padStart(9)}  ${String(s.sorted).padStart(6)}  ${String(s.dupes).padStart(5)}`,
      );
    }
    console.log(`\nsum of per-book word entries: ${total}`);
    console.log(`unique words across books:    ${uniqueAcross}`);
    const overlap = summaries.map((s) => `${s.id}:${s.words}`).join(', ');
    info.push(`per-book words: ${overlap}`);
  }
  for (const line of info) console.log(`· ${line}`);
  if (warnings.length) {
    console.log(`\nWARNINGS (${warnings.length}):`);
    for (const w of warnings) console.log(`  ! ${w}`);
  }
  if (failures.length) {
    console.log(`\nFAILURES (${failures.length}):`);
    for (const f of failures.slice(0, 80)) console.log(`  ✗ ${f}`);
    if (failures.length > 80) console.log(`  … and ${failures.length - 80} more`);
  }
  console.log(`\nRESULT: ${failures.length ? 'FAIL' : 'PASS'} · errors=${failures.length} warnings=${warnings.length}`);
  writeJson('data-audit.json', {
    at: new Date().toISOString(),
    dataDir,
    result: failures.length ? 'FAIL' : 'PASS',
    totals: { entries: total, uniqueAcrossBooks: uniqueAcross },
    summaries,
    failures,
    warnings,
    info,
  });
  process.exit(failures.length ? 1 : 0);
}

main();
