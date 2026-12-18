/**
 * 墨词 Moci · 词库数据契约测试
 *
 *   npm test                 # node --test tests/*.test.mjs
 *   node --test tests/data.test.mjs
 *
 * 数据由 scripts/data/build_data.py 从 qwerty-learner 固定 commit 生成。
 * counts 快照在 scripts/data/validate_data.mjs，来源升级后同步更新。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BOOK_IDS,
  EXPECTED_CODES,
  EXPECTED_COUNTS,
  EXPECTED_UNIQUE,
  MAX_BYTES,
  QWERTY_COMMIT,
  SPELLING_PHONETICS,
  validateData,
} from '../scripts/data/validate_data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const WORD_RE =
  /^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]+(?:['\-][A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]+)*$/;
const BAD_CHARS_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const TAG_RE = /<[^>]{0,300}>/;
const CJK_RE = /[\u4e00-\u9fff]/;
const WORD_KEYS = ['w', 'uk', 'us', 'tr', 'core', 'freq'];

const SOURCE_FILES = {
  gaokao: ['GaoKao_3500.json', 'GaoKaoZhenTiHeXinGaoPin.json', 'gaokao-yuedu-gaopin.json'],
  cet4: ['CET4_T.json', 'GaoKao_3500.json', 'GaoKaoZhenTiHeXinGaoPin.json', 'gaokao-yuedu-gaopin.json'],
  cet6: [
    'CET6_T.json',
    'CET4_T.json',
    'GaoKao_3500.json',
    'GaoKaoZhenTiHeXinGaoPin.json',
    'gaokao-yuedu-gaopin.json',
  ],
  kaoyan: [
    'KaoYan_3_T.json',
    'CET6_T.json',
    'CET4_T.json',
    'GaoKao_3500.json',
    'GaoKaoZhenTiHeXinGaoPin.json',
    'gaokao-yuedu-gaopin.json',
  ],
  ielts: ['IELTS_3_T.json', 'IELTSVocabularyBible.json', 'IELTSKingLu807.json', 'IELTSLiuHongbo538.json'],
};

const RULES = {
  gaokao: { label: /精选/, rule: /1500/ },
  cet4: { label: /核心/, rule: /CET4_T/ },
  cet6: { label: /核心/, rule: /CET6_T/ },
  kaoyan: { label: /核心/, rule: /KaoYan_3_T/ },
  ielts: { label: /核心/, rule: /IELTS_3_T/ },
};

function readDataFile(name) {
  const buf = readFileSync(path.join(DATA_DIR, name));
  assert.ok(
    !buf.subarray(0, 3).equals(BOM),
    `${name} 不应带 UTF-8 BOM`,
  );
  const text = buf.toString('utf8');
  assert.ok(!text.includes('\uFFFD'), `${name} 应为合法 UTF-8，不含替换字符`);
  let json;
  try {
    json = JSON.parse(text);
  } catch (err) {
    assert.fail(`${name} 不是合法 JSON：${err.message}`);
  }
  return { json, size: buf.length };
}

const books = readDataFile('books.json');
const docs = Object.fromEntries(BOOK_IDS.map((id) => [id, readDataFile(`${id}.json`)]));
const frequency = readDataFile('frequency.json');

function bookMeta(id) {
  return books.json.books.find((b) => b.id === id);
}

test('books.json：版本、顺序、5 本元数据齐全', () => {
  assert.equal(books.json.version, 1);
  assert.ok(!Number.isNaN(Date.parse(books.json.generatedAt)), 'generatedAt 应为 ISO 时间');
  assert.ok(books.json.frequencySource?.name?.toLowerCase().includes('wordfreq'));
  assert.equal(books.json.frequencySource?.url, 'https://github.com/rspeer/wordfreq');
  assert.ok(books.json.frequencySource?.license?.length > 0);
  assert.deepEqual(
    books.json.books.map((b) => b.id),
    BOOK_IDS,
  );

  for (const id of BOOK_IDS) {
    const meta = bookMeta(id);
    assert.ok(meta, `缺少 ${id}`);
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
      assert.ok(
        typeof meta[key] === 'string' && meta[key].trim().length > 0,
        `${id}.${key} 不能为空`,
      );
    }
    assert.match(meta.tagline, /。$/, `${id}.tagline 应为中文一句话（以句号结尾）`);
    assert.equal(meta.code, EXPECTED_CODES[id], `${id}.code`);
    assert.equal(meta.counts.selected, EXPECTED_COUNTS[id].selected, `${id} selected 快照`);
    assert.equal(meta.counts.all, EXPECTED_COUNTS[id].all, `${id} all 快照`);
    assert.ok(meta.counts.selected <= meta.counts.all);
    assert.ok(meta.counts.selected >= 800, `${id} selected 至少 800`);
    assert.ok(meta.counts.all > 1000, `${id} all 应 > 1000`);
  }
});

test('books.json：来源固定到 qwerty commit，来源文件与选词策略一致', () => {
  for (const id of BOOK_IDS) {
    const meta = bookMeta(id);
    assert.ok(Array.isArray(meta.sources) && meta.sources.length >= 1, `${id} 需要 sources`);
    const files = meta.sources.map((s) => s.file).sort();
    assert.deepEqual(files, [...SOURCE_FILES[id]].sort(), `${id} 的来源文件不符`);
    for (const src of meta.sources) {
      assert.ok(src.file && src.name && src.url, `${id} source 字段不完整`);
      assert.ok(
        src.url.startsWith(`https://github.com/RealKai42/qwerty-learner/blob/${QWERTY_COMMIT}/public/dicts/`),
        `${id} 来源未固定到 commit：${src.url}`,
      );
      assert.ok(src.url.endsWith(`/${src.file}`), `${id} 来源 URL 与文件名不一致`);
    }
    assert.match(meta.selectedLabel, RULES[id].label, `${id}.selectedLabel 语义漂移`);
    assert.match(meta.selectedRule, RULES[id].rule, `${id}.selectedRule 未说明来源`);
    assert.match(meta.selectedRule, /全部/, `${id}.selectedRule 应解释「全部」`);
  }
});

test('每本：words 严格按 w.toLowerCase() A→Z 升序，无重复、无短语/脏词条', () => {
  for (const id of BOOK_IDS) {
    const words = docs[id].json.words;
    assert.ok(Array.isArray(words), `${id}.words 应为数组`);
    let prev = '';
    const seen = new Set();
    for (const word of words) {
      assert.deepEqual(Object.keys(word).sort(), [...WORD_KEYS].sort(), `${id}: ${word.w} 字段应恰为 DATA_CONTRACT 的 6 个`);
      assert.equal(word.w, word.w.trim(), `${id}: ${word.w} 有首尾空白`);
      assert.match(word.w, WORD_RE, `${id}: ${word.w} 不是单个英文单词`);
      assert.ok(word.w.length <= 48, `${id}: ${word.w} 过长`);
      assert.ok(!BAD_CHARS_RE.test(word.w) && !TAG_RE.test(word.w), `${id}: ${word.w} 含控制符/HTML`);
      const key = word.w.toLowerCase();
      assert.ok(key > prev, `${id}: 未严格升序或重复：${word.w}`);
      assert.ok(!seen.has(key), `${id}: 重复词条 ${word.w}`);
      seen.add(key);
      prev = key;
    }
  }
});

test('每本：core 标记集合 === selected，全部词嵌套且精选 ⊆ 全部', () => {
  for (const id of BOOK_IDS) {
    const { words } = docs[id].json;
    const meta = bookMeta(id);
    const coreWords = words.filter((w) => w.core === true);
    for (const w of words) assert.equal(typeof w.core, 'boolean', `${id}: ${w.w}.core 应为布尔值`);
    assert.equal(words.length, meta.counts.all, `${id}: words.length 与 counts.all`);
    assert.equal(coreWords.length, meta.counts.selected, `${id}: core 数量与 counts.selected`);
    assert.equal(bookMeta(id).counts.selected, coreWords.length, `${id}: core 数量与元数据`);
    const allSet = new Set(words.map((w) => w.w.toLowerCase()));
    for (const w of coreWords) {
      assert.ok(allSet.has(w.w.toLowerCase()), `${id}: core 词 ${w.w} 不在全部词表`);
    }
    // 精选 = core 子集；非 core 只在「全部」里出现
    const nonCore = words.filter((w) => !w.core);
    assert.equal(coreWords.length + nonCore.length, words.length);
  }

  const wraps = [
    ['gaokao', 'cet4'],
    ['cet4', 'cet6'],
    ['cet6', 'kaoyan'],
  ];
  for (const [small, big] of wraps) {
    const bigSet = new Set(docs[big].json.words.map((w) => w.w.toLowerCase()));
    const missing = docs[small].json.words
      .map((w) => w.w.toLowerCase())
      .filter((w) => !bigSet.has(w));
    assert.deepEqual(missing, [], `${small} 的全部词应 ⊆ ${big} 的全部词`);
  }
});

test('每本：释义 / 音标 / freq 完整，无 HTML、无控制符、无 BOM', () => {
  for (const id of BOOK_IDS) {
    for (const w of docs[id].json.words) {
      assert.ok(Array.isArray(w.tr) && w.tr.length >= 1, `${id}: ${w.w} 缺少释义`);
      for (const t of w.tr) {
        assert.ok(typeof t === 'string' && t.trim().length > 0, `${id}: ${w.w} 空释义`);
        assert.equal(t, t.trim(), `${id}: ${w.w} 释义有首尾空白`);
        assert.ok(!BAD_CHARS_RE.test(t) && !TAG_RE.test(t), `${id}: ${w.w} 释义含控制符/HTML`);
      }
      assert.ok(CJK_RE.test(w.tr.join('')), `${id}: ${w.w} 释义应含中文`);
      assert.equal(typeof w.uk, 'string');
      assert.equal(typeof w.us, 'string');
      for (const val of [w.uk, w.us]) {
        if (!val) continue;
        assert.equal(val, val.trim(), `${id}: ${w.w} 音标有首尾空白`);
        assert.ok(!/[/[\]]/.test(val), `${id}: ${w.w} 音标不应带斜杠/方括号：${val}`);
        assert.ok(!BAD_CHARS_RE.test(val) && !TAG_RE.test(val), `${id}: ${w.w} 音标含控制符/HTML`);
        if (val.toLowerCase() === w.w.toLowerCase()) {
          assert.ok(
            SPELLING_PHONETICS.has(w.w.toLowerCase()),
            `${id}: ${w.w} 音标是拼写（仅人工校对名单允许）`,
          );
        }
      }
      assert.ok(Number.isInteger(w.freq) && w.freq >= 1, `${id}: ${w.w} freq 应为 ≥1 整数`);
      assert.ok(w.freq <= 1_000_000, `${id}: ${w.w} freq 异常大：${w.freq}`);
    }
  }
});

test('频率：覆盖全部词条，且常见词排名 < 生僻词', () => {
  const all = new Map();
  for (const id of BOOK_IDS) {
    for (const w of docs[id].json.words) {
      const key = w.w.toLowerCase();
      if (!all.has(key)) all.set(key, w.freq);
    }
  }
  const pairs = [
    ['the', 'abandon'],
    ['abandon', 'photosynthesis'],
    ['though', 'ubiquitous'],
  ];
  let checked = 0;
  for (const [a, b] of pairs) {
    if (all.has(a) && all.has(b)) {
      assert.ok(all.get(a) < all.get(b), `freq 顺序异常：${a}(${all.get(a)}) 应比 ${b}(${all.get(b)}) 更常见`);
      checked += 1;
    }
  }
  assert.ok(checked >= 1, '至少应能校验一组常见词频顺序（数据中缺少校验词）');
  // 每本 freq 范围合理
  for (const id of BOOK_IDS) {
    const freqs = docs[id].json.words.map((w) => w.freq);
    assert.ok(Math.min(...freqs) >= 1);
  }
});

test('规模：selected 快照、all 快照、合计去重词条数、文件 < 1.6MB', () => {
  let unique = new Set();
  for (const id of BOOK_IDS) {
    const words = docs[id].json.words;
    assert.equal(bookMeta(id).counts.all, EXPECTED_COUNTS[id].all);
    assert.equal(words.length, EXPECTED_COUNTS[id].all);
    assert.equal(words.filter((w) => w.core).length, EXPECTED_COUNTS[id].selected);
    for (const w of words) unique.add(w.w.toLowerCase());
    assert.ok(docs[id].size < MAX_BYTES, `${id}.json 应 < 1.6MB（实际 ${docs[id].size}）`);
  }
  assert.equal(unique.size, EXPECTED_UNIQUE, '合计去重词条快照');
  assert.ok(unique.size >= 6000 && unique.size <= 14000, '合计去重词条约 1 万上下');
  assert.ok(books.size < 200_000, `books.json 应很小（实际 ${books.size}）`);
});

test('frequency.json：wordfreq 溯源、commit、每本覆盖计数与词表一致', () => {
  const f = frequency.json;
  assert.match(f.source?.name || '', /wordfreq/i);
  assert.equal(f.source?.url, 'https://github.com/rspeer/wordfreq');
  assert.match(f.source?.license || '', /CC-BY-SA-4\.0/);
  assert.match(f.source?.license || '', /Apache-2\.0/);
  assert.ok(f.source?.version, '记录 wordfreq 版本');
  assert.equal(f.baseSource?.commit, QWERTY_COMMIT);
  assert.match(f.baseSource?.url || '', /github\.com\/RealKai42\/qwerty-learner/);
  assert.equal(f.baseSource?.license, 'GPL-3.0');
  assert.ok(f.source?.rankedEntries > 100_000);
  for (const id of BOOK_IDS) {
    const entry = f.books?.[id];
    assert.ok(entry, `frequency.json 缺少 ${id}`);
    assert.equal(entry.words, EXPECTED_COUNTS[id].all);
    assert.equal(entry.selected, EXPECTED_COUNTS[id].selected);
    const sum = Object.values(entry.freqSources || {}).reduce((a, b) => a + b, 0);
    assert.equal(sum, entry.words, `${id}: freqSources 之和应等于 words`);
  }
  // 兜底词名单：wordfreq 覆盖不到的少数词仍应有 freq
  const fallback = f.fallbackWords || {};
  assert.ok(f.source.fallback['frequencywords-en50k'] === true);
  for (const src of ['alphabetical', 'wordfreq-zipf']) {
    if (fallback[src]?.length) {
      for (const w of fallback[src]) {
        assert.ok(
          BOOK_IDS.some((id) => docs[id].json.words.some((x) => x.w.toLowerCase() === w)),
          `兜底词 ${w} 应出现在词书中`,
        );
      }
    }
  }
});

test('清洗：音标无英文注记、释义无抓取残留、人工校对音标已生效', () => {
  const NOTE_RE = /\((?:for|also|occas|canadian|US|UK|AmE|BrE)\b/;
  const STRAY_A_RE = /(?:^|\s)A(?=\s*(?:[；;，,。、]|$))/;
  for (const id of BOOK_IDS) {
    for (const w of docs[id].json.words) {
      for (const val of [w.uk, w.us]) {
        assert.ok(!NOTE_RE.test(val), `${id}: ${w.w} 音标仍有英文注记：${val}`);
      }
      for (const t of w.tr) {
        assert.ok(!STRAY_A_RE.test(t), `${id}: ${w.w} 释义残留孤立 A：${t}`);
        assert.equal((t.match(/</g) || []).length, (t.match(/>/g) || []).length, `${id}: ${w.w} 尖括号不成对`);
        assert.equal((t.match(/“/g) || []).length, (t.match(/”/g) || []).length, `${id}: ${w.w} 引号不成对`);
      }
    }
  }
  const byBook = Object.fromEntries(
    BOOK_IDS.map((id) => [id, Object.fromEntries(docs[id].json.words.map((w) => [w.w.toLowerCase(), w]))]),
  );
  // QA 定位过的两处：absence 结尾 "A"、absent 音标 "(for v.)..."（考研表）
  assert.equal(byBook.kaoyan.absence.tr.join(''), '缺席， 不在场；缺乏， 没有');
  assert.ok(!byBook.kaoyan.absent.us.includes('(for'));
  assert.ok(!byBook.kaoyan.absent.uk.includes('(for'));
  // addict / subordinate：尾注 "(for v.)" 清掉且括号完整
  for (const id of ['cet6', 'kaoyan', 'ielts']) {
    for (const word of ['addict', 'subordinate']) {
      const entry = byBook[id][word];
      assert.ok(entry, `${id} 缺少 ${word}`);
      for (const val of [entry.uk, entry.us]) {
        assert.ok(!/\(/.test(val), `${id}: ${word} 音标仍含括号：${val}`);
      }
    }
  }
  // "there" 的孤立右引号被修正为成对引号
  assert.ok(
    byBook.gaokao.there.tr.some((t) => t.includes('表“存在”')),
    `there 释义引号未修正：${byBook.gaokao.there.tr.join(' | ')}`,
  );
  // 人工校对音标（只补 uk/us 均为空的词）
  assert.deepEqual([byBook.gaokao.bed.uk, byBook.gaokao.bed.us], ['bed', 'bed']);
  assert.equal(byBook.kaoyan.trooping.uk, 'ˈtruːpɪŋ');
  assert.deepEqual(
    [byBook.gaokao['telephone-booth'].uk, byBook.gaokao['telephone-booth'].us],
    ['ˈtelɪfəʊn buːθ', 'ˈtelɪfoʊn buːθ'],
  );
  assert.equal(byBook.ielts.wollongong.uk, 'ˈwʊləŋɡɒŋ');
  assert.equal(byBook.ielts.wollongong.us, 'ˈwʊləŋɡɔːŋ');
  // 人工校对表覆盖后不应再有 uk/us 均为空的词
  const empty = [];
  for (const id of BOOK_IDS) {
    for (const w of docs[id].json.words) {
      if (!w.uk && !w.us) empty.push(`${id}:${w.w}`);
    }
  }
  assert.deepEqual(empty, [], `仍有空音标：${empty.join(', ')}`);
});

test('validate_data 独立校验通过（无错误）', () => {
  const result = validateData();
  assert.deepEqual(result.errors, [], `validate_data 错误：\n${result.errors.join('\n')}`);
  assert.equal(result.summary.totalUnique, EXPECTED_UNIQUE);
  for (const id of BOOK_IDS) {
    const b = result.summary.books.find((x) => x.id === id);
    assert.ok(b, `summary 缺少 ${id}`);
    assert.equal(b.selected, EXPECTED_COUNTS[id].selected);
    assert.equal(b.all, EXPECTED_COUNTS[id].all);
  }
  // 剩余警告只应来自契约允许的空音标 / 无中文释义等非阻塞项
  for (const w of result.warnings) {
    assert.match(
      w,
      /空|不含中文|frequency\.json|tagline|description/,
      `出现预期之外的警告：${w}`,
    );
  }
});
