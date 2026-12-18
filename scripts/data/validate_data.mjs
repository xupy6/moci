#!/usr/bin/env node
/**
 * 墨词 Moci · 词库数据校验
 *
 * 校验 public/data 是否满足 docs/DATA_CONTRACT.md，并检查本轮固定快照
 * （来源 commit 固定，所以 counts 应当稳定）。
 *
 *   npm run validate:data
 *   node scripts/data/validate_data.mjs
 *
 * 也可在测试里 import { validateData } from './validate_data.mjs'。
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BOOK_IDS = ['gaokao', 'cet4', 'cet6', 'kaoyan', 'ielts'];
export const QWERTY_COMMIT = '06dcad0c3dfc25e709dfe0413483c03d4277f8da';
export const MAX_BYTES = 1_600_000;

/** 固定来源 + 固定选词规则下的 counts 快照；来源升级后同步更新这里与 docs/DATA.md。 */
export const EXPECTED_COUNTS = {
  gaokao: { selected: 1500, all: 4196 },
  cet4: { selected: 2607, all: 5063 },
  cet6: { selected: 2345, all: 6193 },
  kaoyan: { selected: 3725, all: 6572 },
  ielts: { selected: 3555, all: 6216 },
};

export const EXPECTED_UNIQUE = 8286;

/**
 * 人工校对表（scripts/data/build_data.py MANUAL_IPA）里，音标与拼写天然相同的短词。
 * 例如 bed→/bed/、kelp→/kelp/：这些是合法宽式音标，不是「把拼写当音标」的脏数据。
 * 只有名单内的词允许 phone === spelling；其余词出现该情况仍按脏数据报错。
 */
export const SPELLING_PHONETICS = new Set([
  'bed',
  'best',
  'bend',
  'desk',
  'end',
  'help',
  'kelp',
  'left',
  'let',
  'mend',
  'net',
  'pen',
  'pet',
  'red',
  'rest',
  'self',
  'spend',
  'step',
  'ten',
  'test',
  'vest',
  'west',
  'wet',
]);

export const EXPECTED_CODES = {
  gaokao: 'GAOKAO',
  cet4: 'CET4',
  cet6: 'CET6',
  kaoyan: 'KAOYAN',
  ielts: 'IELTS',
};

const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/data');

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const WORD_RE =
  /^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]+(?:['\-][A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]+)*$/;
const BAD_CHARS_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const TAG_RE = /<[^>]{0,300}>/;
const CJK_RE = /[\u4e00-\u9fff]/;
const SOURCE_URL_RE = new RegExp(
  `^https://github\\.com/RealKai42/qwerty-learner/blob/${QWERTY_COMMIT}/public/dicts/[^/]+\\.json$`,
);

const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;

function readJsonFile(dataDir, name, errors) {
  const abs = path.join(dataDir, name);
  if (!existsSync(abs)) {
    errors.push(`缺少文件：public/data/${name}`);
    return null;
  }
  const buf = readFileSync(abs);
  if (buf.subarray(0, 3).equals(BOM)) errors.push(`${name}: 含 UTF-8 BOM`);
  const text = buf.toString('utf8');
  if (text.includes('\uFFFD')) errors.push(`${name}: 不是合法 UTF-8 或含替换字符`);
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (err) {
    errors.push(`${name}: JSON 解析失败：${err.message}`);
  }
  return { json, size: buf.length };
}

export function validateData({ dataDir = DATA_DIR } = {}) {
  const errors = [];
  const warnings = [];
  const summary = { books: [], totalUnique: 0, sizes: {}, warnings: 0 };
  const docs = {};

  const booksFile = readJsonFile(dataDir, 'books.json', errors);
  if (!booksFile?.json) {
    return { errors, warnings, summary, books: null, docs, frequency: null };
  }
  const books = booksFile.json;
  summary.sizes['books.json'] = booksFile.size;

  // ---- books.json 顶层 ----
  if (books.version !== 1) errors.push(`books.json: version 应为 1，实际 ${books.version}`);
  if (typeof books.generatedAt !== 'string' || Number.isNaN(Date.parse(books.generatedAt))) {
    errors.push('books.json: generatedAt 应为可解析的 ISO 时间字符串');
  }
  const fsrc = books.frequencySource;
  if (!fsrc || typeof fsrc !== 'object') {
    errors.push('books.json: 缺少 frequencySource 对象');
  } else {
    if (!isNonEmptyString(fsrc.name) || !/wordfreq/i.test(fsrc.name)) {
      errors.push('books.json: frequencySource.name 应写明 wordfreq');
    }
    if (!isNonEmptyString(fsrc.url) || !/^https?:\/\//.test(fsrc.url)) {
      errors.push('books.json: frequencySource.url 应为可访问 URL');
    }
    if (!isNonEmptyString(fsrc.license)) {
      errors.push('books.json: frequencySource.license 不能为空（需写明 wordfreq 的许可）');
    }
  }

  if (!Array.isArray(books.books) || books.books.length !== BOOK_IDS.length) {
    errors.push(`books.json: books 应为 ${BOOK_IDS.length} 项数组`);
    return { errors, warnings, summary, books, docs, frequency: null };
  }
  const order = books.books.map((b) => b?.id);
  if (order.join(',') !== BOOK_IDS.join(',')) {
    errors.push(`books.json: books 顺序应为 ${BOOK_IDS.join(', ')}，实际 ${order.join(', ')}`);
  }

  // ---- 每本书的元数据 ----
  for (const id of BOOK_IDS) {
    const meta = books.books.find((b) => b?.id === id);
    if (!meta) {
      errors.push(`books.json: 缺少 ${id}`);
      continue;
    }
    for (const key of [
      'name',
      'fullName',
      'englishName',
      'code',
      'tagline',
      'description',
      'selectedLabel',
      'selectedRule',
    ]) {
      if (!isNonEmptyString(meta[key])) errors.push(`books.json ${id}: ${key} 不能为空`);
    }
    if (meta.code !== EXPECTED_CODES[id]) {
      errors.push(`books.json ${id}: code 应为 ${EXPECTED_CODES[id]}，实际 ${meta.code}`);
    }
    if (meta.tagline && meta.tagline.length > 48) {
      warnings.push(`books.json ${id}: tagline 超过 48 字，首屏可能换行`);
    }
    if (meta.description && meta.description.length > 200) {
      warnings.push(`books.json ${id}: description 超过 200 字`);
    }
    if (meta.selectedRule && meta.selectedRule.length < 12) {
      errors.push(`books.json ${id}: selectedRule 太短，用户无法理解精选规则`);
    }
    const counts = meta.counts;
    if (!counts || !Number.isInteger(counts.selected) || !Number.isInteger(counts.all)) {
      errors.push(`books.json ${id}: counts.selected / counts.all 应为整数`);
    } else {
      if (counts.selected > counts.all) errors.push(`books.json ${id}: selected > all`);
      if (counts.selected < 800) errors.push(`books.json ${id}: selected < 800`);
      if (counts.all <= 1000) errors.push(`books.json ${id}: all 应 > 1000`);
      const exp = EXPECTED_COUNTS[id];
      if (exp && (exp.selected !== counts.selected || exp.all !== counts.all)) {
        errors.push(
          `books.json ${id}: counts 偏离快照 expected=${JSON.stringify(exp)} actual=${JSON.stringify(counts)}`,
        );
      }
    }
    if (!Array.isArray(meta.sources) || meta.sources.length < 1) {
      errors.push(`books.json ${id}: sources 至少 1 项`);
    } else {
      const seenFiles = new Set();
      for (const src of meta.sources) {
        if (!src || typeof src !== 'object') {
          errors.push(`books.json ${id}: sources 项应为对象`);
          continue;
        }
        if (!isNonEmptyString(src.file)) errors.push(`books.json ${id}: sources.file 为空`);
        if (!isNonEmptyString(src.name)) errors.push(`books.json ${id}: sources.name 为空`);
        if (!isNonEmptyString(src.url) || !SOURCE_URL_RE.test(src.url)) {
          errors.push(
            `books.json ${id}: sources.url 必须固定到 commit ${QWERTY_COMMIT} 的 qwerty-learner 原始文件：${src.url}`,
          );
        } else if (!src.url.endsWith(`/${src.file}`)) {
          errors.push(`books.json ${id}: sources.url 与 file 不一致（${src.file}）`);
        }
        if (src.file) {
          if (seenFiles.has(src.file)) errors.push(`books.json ${id}: sources 重复文件 ${src.file}`);
          seenFiles.add(src.file);
        }
      }
    }
    summary.books.push({ id, ...(counts || {}) });
  }

  // ---- 每本词书内容 ----
  let totalFreq = 0;
  let totalWords = 0;
  for (const id of BOOK_IDS) {
    const meta = books.books.find((b) => b?.id === id);
    const file = readJsonFile(dataDir, `${id}.json`, errors);
    if (!file?.json || !meta) continue;
    docs[id] = file.json;
    summary.sizes[`${id}.json`] = file.size;
    const doc = file.json;

    if (file.size >= MAX_BYTES) {
      errors.push(`${id}.json: ${file.size} bytes ≥ 1.6MB（${MAX_BYTES}）`);
    }
    if (doc.id !== id) errors.push(`${id}.json: id 不一致（${doc.id}）`);
    if (doc.name !== meta.name) errors.push(`${id}.json: name 与 books.json 不一致`);
    if (doc.generatedAt !== books.generatedAt) {
      errors.push(`${id}.json: generatedAt 与 books.json 不一致`);
    }
    if (!Array.isArray(doc.words)) {
      errors.push(`${id}.json: words 应为数组`);
      continue;
    }
    if (doc.words.length !== meta.counts.all) {
      errors.push(`${id}.json: words.length=${doc.words.length} 与 counts.all=${meta.counts.all} 不一致`);
    }

    let prevKey = '';
    let coreCount = 0;
    let emptyPhone = 0;
    let noCjk = 0;
    let minFreq = Infinity;
    let maxFreq = 0;
    const keySet = new Set();
    const emptyPhoneWords = [];
    const noCjkWords = [];

    for (let i = 0; i < doc.words.length; i += 1) {
      const w = doc.words[i];
      const where = `${id}.json words[${i}](${w?.w})`;
      if (!w || typeof w !== 'object' || Array.isArray(w)) {
        errors.push(`${where}: 词条应为对象`);
        continue;
      }
      if (!isNonEmptyString(w.w)) {
        errors.push(`${where}: w 为空`);
        continue;
      }
      const key = w.w.toLowerCase();
      if (w.w !== w.w.trim()) errors.push(`${where}: w 有首尾空白`);
      if (!WORD_RE.test(w.w) || w.w.length > 48) {
        errors.push(`${where}: w 不是单个英文单词（或含异常字符）`);
      }
      if (BAD_CHARS_RE.test(w.w) || TAG_RE.test(w.w)) {
        errors.push(`${where}: w 含控制字符或 HTML`);
      }
      if (key <= prevKey) {
        errors.push(`${where}: 未按 w.toLowerCase() 严格升序（或重复）`);
      }
      prevKey = key;
      if (keySet.has(key)) errors.push(`${where}: 重复词条`);
      keySet.add(key);

      if (typeof w.uk !== 'string' || typeof w.us !== 'string') {
        errors.push(`${where}: uk/us 应为字符串`);
      } else {
        for (const [field, val] of [
          ['uk', w.uk],
          ['us', w.us],
        ]) {
          if (!val) continue;
          if (val !== val.trim()) errors.push(`${where}: ${field} 有首尾空白`);
          if (/[/[\]]/.test(val)) errors.push(`${where}: ${field} 不应带斜杠或方括号：${val}`);
          if (BAD_CHARS_RE.test(val) || TAG_RE.test(val)) {
            errors.push(`${where}: ${field} 含控制字符或 HTML`);
          }
          if (val.toLowerCase() === key && !SPELLING_PHONETICS.has(key)) {
            errors.push(`${where}: ${field} 看起来是拼写而不是音标`);
          }
          if (/\((?:for|also|occas|canadian|US|UK|AmE|BrE)\b/.test(val)) {
            errors.push(`${where}: ${field} 仍含英文注记：${val}`);
          }
        }
        if (!w.uk && !w.us) {
          emptyPhone += 1;
          emptyPhoneWords.push(w.w);
        }
      }

      if (!Array.isArray(w.tr) || w.tr.length < 1) {
        errors.push(`${where}: tr 应为至少 1 条的数组`);
      } else {
        for (const t of w.tr) {
          if (!isNonEmptyString(t)) {
            errors.push(`${where}: tr 含空释义`);
            continue;
          }
          if (t !== t.trim()) errors.push(`${where}: tr 有首尾空白`);
          if (BAD_CHARS_RE.test(t) || TAG_RE.test(t)) {
            errors.push(`${where}: tr 含控制字符或 HTML`);
          }
          if (/(?:^|\s)A(?=\s*(?:[；;，,。、]|$))/.test(t)) {
            errors.push(`${where}: tr 残留孤立 "A"：${t}`);
          }
          if ((t.match(/</g) || []).length !== (t.match(/>/g) || []).length) {
            errors.push(`${where}: tr 的尖括号不成对：${t}`);
          }
          if ((t.match(/“/g) || []).length !== (t.match(/”/g) || []).length) {
            errors.push(`${where}: tr 的引号不成对：${t}`);
          }
        }
        if (!CJK_RE.test(w.tr.join(''))) {
          noCjk += 1;
          noCjkWords.push(w.w);
        }
      }

      if (typeof w.core !== 'boolean') {
        errors.push(`${where}: core 应为布尔值`);
      } else if (w.core) {
        coreCount += 1;
      }
      if (!Number.isInteger(w.freq) || w.freq < 1) {
        errors.push(`${where}: freq 应为 ≥1 的整数`);
      } else {
        minFreq = Math.min(minFreq, w.freq);
        maxFreq = Math.max(maxFreq, w.freq);
        totalFreq += 1;
      }
    }

    if (coreCount !== meta.counts.selected) {
      errors.push(`${id}.json: core=true ${coreCount} 个，与 counts.selected=${meta.counts.selected} 不一致`);
    }
    if (emptyPhone > 0) {
      warnings.push(
        `${id}.json: ${emptyPhone} 个词条 uk/us 均为空（契约允许，UI 需隐藏音标区）：` +
          emptyPhoneWords.slice(0, 40).join(', ') +
          (emptyPhoneWords.length > 40 ? ' …' : ''),
      );
    }
    if (noCjk > 0) {
      warnings.push(
        `${id}.json: ${noCjk} 个词条释义不含中文字符：` +
          noCjkWords.slice(0, 20).join(', ') +
          (noCjkWords.length > 20 ? ' …' : ''),
      );
    }
    if (meta.counts.selected > 0 && coreCount === 0) {
      errors.push(`${id}.json: 没有任何 core=true 的词`);
    }
    if (Number.isFinite(minFreq)) {
      summary.books.find((b) => b.id === id).freqRange = [minFreq, maxFreq];
    }
    totalWords += doc.words.length;
  }

  // ---- 跨书约束 ----
  for (const [small, big] of [
    ['gaokao', 'cet4'],
    ['cet4', 'cet6'],
    ['cet6', 'kaoyan'],
  ]) {
    if (!docs[small]?.words || !docs[big]?.words) continue;
    const bigSet = new Set(docs[big].words.map((w) => w.w.toLowerCase()));
    const missing = docs[small].words
      .map((w) => w.w.toLowerCase())
      .filter((k) => !bigSet.has(k));
    if (missing.length > 0) {
      errors.push(`全部词嵌套失败：${small} 有 ${missing.length} 个词不在 ${big} 中（如 ${missing.slice(0, 5).join(', ')}）`);
    }
  }

  const unique = new Set();
  for (const doc of Object.values(docs)) {
    for (const w of doc.words) unique.add(w.w.toLowerCase());
  }
  summary.totalUnique = unique.size;
  if (EXPECTED_UNIQUE && unique.size !== EXPECTED_UNIQUE) {
    errors.push(`5 本合计去重词条数偏离快照：expected=${EXPECTED_UNIQUE} actual=${unique.size}`);
  }
  if (unique.size < 6000 || unique.size > 14000) {
    errors.push(`5 本合计去重词条数 ${unique.size} 不在「约 1 万上下」的合理范围`);
  }
  if (totalFreq !== totalWords) errors.push(`freq 缺失：${totalWords - totalFreq} 个词没有有效 freq`);

  const gk = docs.gaokao;
  if (gk?.words) {
    const gkCore = gk.words.filter((w) => w.core).length;
    if (gkCore < 1500) {
      errors.push(`gaokao: 精选 ${gkCore} < 1500（规则承诺「不足 1500 用词频补足」）`);
    }
  }

  // ---- 频率溯源文件（可选）----
  let frequency = null;
  if (existsSync(path.join(dataDir, 'frequency.json'))) {
    const ff = readJsonFile(dataDir, 'frequency.json', errors);
    frequency = ff?.json || null;
    summary.sizes['frequency.json'] = ff?.size;
    if (frequency) {
      if (!fsrc || !/wordfreq/i.test(frequency?.source?.name || '')) {
        errors.push('frequency.json: source.name 应写明 wordfreq');
      }
      if (!isNonEmptyString(frequency?.source?.license)) {
        errors.push('frequency.json: source.license 为空');
      }
      if (frequency?.baseSource?.commit !== QWERTY_COMMIT) {
        errors.push('frequency.json: baseSource.commit 与固定 commit 不一致');
      }
      if (!/qwerty-learner/.test(frequency?.baseSource?.url || '')) {
        errors.push('frequency.json: baseSource.url 应指向 qwerty-learner');
      }
      for (const id of BOOK_IDS) {
        const entry = frequency?.books?.[id];
        const meta = books.books.find((b) => b?.id === id);
        if (!entry) {
          errors.push(`frequency.json: 缺少 ${id} 的记录`);
          continue;
        }
        if (entry.words !== meta.counts.all || entry.selected !== meta.counts.selected) {
          errors.push(`frequency.json ${id}: words/selected 与 books.json 不一致`);
        }
        const sum = Object.values(entry.freqSources || {}).reduce((a, b) => a + b, 0);
        if (sum !== entry.words) {
          errors.push(`frequency.json ${id}: freqSources 之和 ${sum} ≠ words ${entry.words}`);
        }
      }
    }
  } else {
    warnings.push('frequency.json 不存在（契约中为可选溯源文件）');
  }

  summary.warnings = warnings.length;
  return { errors, warnings, summary, books, docs, frequency };
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const { errors, warnings, summary, books } = validateData();
  console.log('墨词 Moci · 数据校验');
  if (books) {
    console.log('\n词书统计：');
    for (const b of summary.books) {
      const size = summary.sizes[`${b.id}.json`];
      console.log(
        `  ${b.id.padEnd(7)} selected=${String(b.selected).padStart(4)} all=${String(b.all).padStart(4)}  ` +
          `freq=${b.freqRange ? `${b.freqRange[0]}..${b.freqRange[1]}` : '-'}  size=${size} bytes`,
      );
    }
    console.log(
      `  books.json=${summary.sizes['books.json']} bytes  ` +
        `frequency.json=${summary.sizes['frequency.json'] ?? '-'} bytes  ` +
        `合计去重=${summary.totalUnique}`,
    );
  }
  if (warnings.length) {
    console.log('\n警告（不阻塞）：');
    for (const w of warnings) console.log(`  - ${w}`);
  }
  if (errors.length) {
    console.error(`\n校验失败（${errors.length} 项）：`);
    for (const e of errors) console.error(`  ✗ ${e}`);
    process.exit(1);
  }
  console.log('\n✓ 全部校验通过：契约字段、排序/去重、core↔selected、freq、音标格式、来源 commit、BOM、大小、嵌套并集、频率溯源。');
}
