# 墨词 Moci · 词库数据说明

> 本文件记录 [`DATA_CONTRACT.md`](./DATA_CONTRACT.md)（v1）背后的选词、清洗、频率与许可决策，供前端、QA 与后续维护者核对。
> 生成脚本：[`scripts/data/build_data.py`](../scripts/data/build_data.py)；校验：[`scripts/data/validate_data.mjs`](../scripts/data/validate_data.mjs) 与 [`tests/data.test.mjs`](../tests/data.test.mjs)。
> 词表来源固定：**RealKai42/qwerty-learner @ `06dcad0c3dfc25e709dfe0413483c03d4277f8da`**。

## 1. 结果一览

| 词书 | id | 精选 selected | 全部 all | 精选显示名 | 全部词来源 |
| --- | --- | ---: | ---: | --- | --- |
| 高考 | `gaokao` | 1500 | 4196 | 真题高频精选 | 高考 3500 词 + 历年真题核心高频 + 阅读高频 |
| 四级 | `cet4` | 2607 | 5063 | 四级大纲核心 | CET-4 词库 + 高考全部词 |
| 六级 | `cet6` | 2345 | 6193 | 六级大纲核心 | CET-6 词库 + 四级全部词 |
| 考研 | `kaoyan` | 3725 | 6572 | 考研核心词 | 考研词库 + 六级全部词 |
| 雅思 | `ielts` | 3555 | 6216 | 雅思核心词 | IELTS 词库 + 词汇真经 + 王陆 807 + 刘洪波 538 |

- 5 本合计去重 **8286** 个词。
- 全部词满足 `gaokao ⊆ cet4 ⊆ cet6 ⊆ kaoyan`（逐层并入前置学段基础词）；雅思独立。
- 每本 `selected ⊆ all`，`core=true` 的集合就是该本“精选”，`core=false` 的词只在“全部”里出现。
- 文件：`public/data/books.json`、`public/data/{id}.json`，另有仅用于溯源的 `public/data/frequency.json`（不进入前端）。最近一次生成时间以 `books.json.generatedAt` 为准（`2026-12-18T18:28:21.341Z`，北京时间 2026-12-19 02:28）。
- 大小：每本 461–800 KiB（0.45–0.78 MiB，均 < 1.6 MB）；`books.json` 约 9.5 KB。精确字节数见第 8 节。

## 2. 来源与许可

### 2.1 词库：qwerty-learner（GPL-3.0）

- 仓库：<https://github.com/RealKai42/qwerty-learner>
- 固定 commit：`06dcad0c3dfc25e709dfe0413483c03d4277f8da`
- 词表目录：`public/dicts/*.json`；每本的 `sources[].url` 都固定到该 commit 的原始文件（`https://github.com/RealKai42/qwerty-learner/blob/<commit>/public/dicts/<file>`）。
- 许可：qwerty-learner 仓库为 GPL-3.0。墨词对词表做了筛选、合并、清洗与格式转换（见第 4 节）；派生数据沿用 GPL-3.0-or-later，并保留上游署名。
- 中文名称取自同 commit 的 `src/resources/dictionary.ts`（`IELTSLiuHongbo538.json` 未登记在该文件，名称按文件名与词表内容标注）。

实际使用的 10 个词表：

| 文件 | 中文名 | 原始行数 | 保留词条 | 过滤情况 |
| --- | --- | ---: | ---: | --- |
| `GaoKao_3500.json` | 高考 3500 词 | 3893 | 3683 | 短语 180、非单词 12、重复 18 |
| `GaoKaoZhenTiHeXinGaoPin.json` | 高考历年真题核心高频 | 799 | 689 | 重复 110 |
| `gaokao-yuedu-gaopin.json` | 高考英语阅读高频词汇 | 688 | 677 | 短语 4、重复 7 |
| `CET4_T.json` | CET-4 大学英语四级词库 | 2607 | 2607 | — |
| `CET6_T.json` | CET-6 大学英语六级词库 | 2345 | 2345 | — |
| `KaoYan_3_T.json` | 考研 研究生英语入学考试词库 | 3728 | 3725 | 非单词 2、重复 1 |
| `IELTS_3_T.json` | IELTS 雅思词库 | 3575 | 3555 | 短语 20 |
| `IELTSVocabularyBible.json` | 雅思词汇真经 | 3673 | 3620 | 短语 10、重复 43 |
| `IELTSKingLu807.json` | wanglu807 雅思词汇听力第 2 版 | 1916 | 1735 | 短语 117、重复 64 |
| `IELTSLiuHongbo538.json` | 刘洪波雅思 538 考点词 | 376 | 361 | 短语 14、重复 1 |

“重复”指同一词表内 `w.toLowerCase()` 重复（保留先出现的一条）；“短语/非单词”是含空格、数字、点号词性缩写、变形串等，按第 4 节规则过滤。

### 2.2 词频：wordfreq（代码 Apache-2.0 / 数据 CC-BY-SA-4.0）

- 名称/版本：**wordfreq 3.1.1**，英文 `best`（large）词表，共 **321180** 条。
- 仓库：<https://github.com/rspeer/wordfreq>；引用：Robyn Speer, *wordfreq* v3.0.2, Zenodo, <https://doi.org/10.5281/zenodo.7199437>。
- 许可：代码 Apache-2.0；数据文件 **CC-BY-SA-4.0**（<https://creativecommons.org/licenses/by-sa/4.0/>）。
- 数据来源（wordfreq 官方说明）：Wikipedia、OpenSubtitles 2018、SUBTLEX、NewsCrawl/GlobalVoices、Google Books Ngrams、OSCAR、Twitter、Reddit 等多个语料，按“去极值后平均”的方式合并。
- **我们如何署名/分发**：`freq` 是由 wordfreq 英文词表派生的排名，不是原始词频值。按 CC-BY-SA-4.0 的要求，本仓库署名 wordfreq / Robyn Speer 及其数据来源，并在 `books.json.frequencySource`、`public/data/frequency.json` 与本文件记录来源、版本与许可。CC BY-SA 4.0 与 GPLv3 为[单向兼容](https://creativecommons.org/2015/10/08/cc-by-sa-4-0-now-one-way-compatible-with-gplv3/)，合并后的数据以 GPL-3.0-or-later 分发并保留上述署名。
- 生成值时另有两级候选兜底（最终数据中未用到，见 6.3）：hermitdave/FrequencyWords 的 `en_50k.txt`（代码 MIT / 内容 CC-BY-SA-4.0，<https://github.com/hermitdave/FrequencyWords>）、qwerty-learner 自带的 `coca20000.json`（随仓库 GPL-3.0）。ECDICT 的 BNC/COCA 频率也评估过，但覆盖率优势不抵消“多来源、版本不固定”的许可与复现成本，未采用。
- 完整的每本覆盖统计、兜底词名单见 `public/data/frequency.json`。

### 2.3 人工校对音标

- 来源：Moci 数据管线人工校对（2026-12），**只用于 `uk`/`us` 均为空的词条**；具体值以脚本 `MANUAL_IPA` 为准。
- 数量：五本共有 24 条 + 雅思额外 30 条 = **54 条**。明细见第 7 节。

## 3. 选词策略

### 3.1 “全部”：按考试层级嵌套的并集

| 词书 | 全部词公式 | 结果 |
| --- | --- | ---: |
| 高考 | 高考 3500 词 ∪ 历年真题核心高频 ∪ 阅读高频 | 4196 |
| 四级 | 高考全部 ∪ CET-4 词库 | 5063 |
| 六级 | 四级全部 ∪ CET-6 词库 | 6193 |
| 考研 | 六级全部 ∪ 考研词库 | 6572 |
| 雅思 | IELTS 词库 ∪ 雅思词汇真经 ∪ 王陆 807 ∪ 刘洪波 538 | 6216 |

为什么这样设计：

- 低一级考试的核心词是更高一级考试的基础词（四级阅读里出现高中词、六级里出现四级词是常态），并集让“全部”能直接当“从头打底”的词书用；同时每本仍保留自己的核心表作为“精选”。
- 不把“全部”定义成全宇宙词表，只并入已选定的有限来源，避免把质量差或短语多的词表混入。
- “全部”里出现 `the`、`a` 等基础词是有意为之：它们来自 3500 词/真题词表，符合“全部词”的语义；前端用 `core` 区分精选与全部。

### 3.2 “精选”：各考试的核心/高频子集

| 词书 | 精选规则（与 `books.json.selectedRule` 一致） | 数量 |
| --- | --- | ---: |
| 高考 | 收录历年真题核心高频词与阅读高频词中的全部单词词条；不足 1500 个时，按英文词频从高考 3500 词中由高到低补足 | 1500 |
| 四级 | `CET4_T` 词表中的全部单词词条（过滤短语与词性缩写） | 2607 |
| 六级 | `CET6_T` 词表中的全部单词词条（过滤短语与词性缩写） | 2345 |
| 考研 | `KaoYan_3_T` 词表中的全部单词词条（过滤短语与词性缩写） | 3725 |
| 雅思 | `IELTS_3_T` 词表中的全部单词词条（过滤短语与词性缩写） | 3555 |

- 高考：真题核心（保留 689）+ 阅读高频（保留 677）去重后全部进入精选；如不足 1500 用 3500 词按 `freq` 升序补齐；若真题+阅读去重后超过 1500，则全部保留（实际不足，故最终恰为 1500）。
- 其余四本：精选就是各自的核心词表，不再按频率裁剪；这样“精选”能完整覆盖考试大纲核心，且用户能明确知道自己在背哪张表。
- `core` 是该词是否属于精选的唯一来源；`books.json.counts.selected` 与文件中 `core=true` 的数量严格相等。
- 词频同时用于前端“频率”排序与高考精选补齐；它不改变其它四本精选的成员。

### 3.3 未采用的候选词表及原因

雅思候选很多，以下未并入：

- `IELTS9988wangyong.json`：含电话号码、数字串等非词汇记录，质量不可控。
- `IELTS_XDF_7000.json`：`trans` 为整段字符串，混有“【记忆】【搭配】【同义】”等教学颗粒，直接切词条会丢结构或带入噪声。
- `IELTS_WANG_3/4/5/11.json`：听力语料库，含大量短语（如 `a great variety of`）且音标常为空。
- `DuckCircle_IELTS.json`：词条中含较多短语/派生串，质量混杂。
- `KaoYan_2024`、`2025KaoYanHongBaoShu`、`2024HongBao_T1/T2` 等考研相关表：与 `KaoYan_3_T` 高度重叠，且部分表的 UK/US 标签或释义带教学颗粒；为保证“精选=一张可解释的表”，不混入“全部”。
- `IELTS_3_T ∪ 词汇真经 ∪ 王陆 807 ∪ 刘洪波 538` 是经过体检后质量与覆盖的平衡选择（6375 条原始词条，过滤后并集 6216）。

“全部”中不收录短语与词组，因此词条数比原表的总行数少；这是刻意过滤，不是丢词。

## 4. 词条清洗与合并规则

按固定顺序执行，所有规则都在 `scripts/data/build_data.py`：

1. **词表读取与过滤**（`load_source`）
   - `name` 去首尾空白、去 HTML/控制字符；把 `’` 统一成 `'`。
   - 只保留“单个英文单词”：`^[A-Za-zÀ-ÖØ-öø-ɏ]+(?:['-][…]+)*$`，最长 48 字符；`a.`、`vs.`、`the Pacific Ocean`、`arise arose arisen`、`081260543216` 等会被剔除。
   - `trans` 转成数组；去 HTML、控制字符、首尾空白、重复项；空释义词条丢弃。
   - 同表重复（按小写）保留先出现的词条，但用后面重复项的**空音标字段**补齐。
2. **合书**（`prepare_merged`）
   - 按 `allSources` 顺序合并：先出现的来源定 `w`/`tr`/音标；后面的来源只补空音标，不覆盖已有释义。
   - 来源顺序即“释义优先级”：例如考研为 `KaoYan_3_T` → `CET6_T` → `CET4_T` → `高考 3500` → 真题 → 阅读。
3. **精选成员**（`choose_selected`）：按 3.2；最后与已合并词表取交集，保证 `selected ⊆ all`。
4. **音标清理/补齐**：见第 7 节。
5. **词频**：见第 6 节。
6. **输出**：词条按 `w.toLowerCase()` 升序；`core` 标记；`generatedAt`；写 JSON（UTF-8 无 BOM）。

其他清洗细节：

- **考研表源级清理**（仅 `KaoYan_3_T.json`）：该表释义带抓取残留，例如 `"缺席， 不在场；缺乏， 没有 A"`、`"丛， 群， 串 <；星团 A"`、`"条， 带；乐队 “；波段；一群， 一伙 A"`。脚本删除不成对的 `<`/`“` 和孤立的 ` A`，并收拢“标点前的空格”。该表里没有配对的 `>` 或 `”`，且未出现“维生素 A”这类合法 `A`，所以按源级清理是安全的。
- **中文引号统一与配平**（所有词表）：把 ASCII 双引号与 `“`/`”` 一律按出现顺序交替配成中文引号。例如 `there` 的源释义带 `表”存在"` 的混用引号，最终为 `…表“存在”`；`CET6_T` 的 `“鹰派”人物` 这类已配对文本保持不变。若最后仍未闭合，补一个右引号。
- **不做的清洗**：不合并/改写释义语义，不统一词性标签风格，不人工修订源表释义；只做格式化、去残留与音标/频率补全。
- **大小写**：词条保留源表大小写（如 `English`、`Forbes`、`Queen's`）；唯一性按 `w.toLowerCase()` 判断。

## 5. 每本来源与计数

`all` 是并集，因此来源行数之和大于最终词条数（重叠词只算一次）：

- **高考 4196**：`GaoKao_3500`（保留 3683）+ `GaoKaoZhenTiHeXinGaoPin`（689）+ `gaokao-yuedu-gaopin`（677）去重并集；精选 1500。
- **四级 5063**：高考全部 4196 + `CET4_T`（2607）并集；精选 2607。
- **六级 6193**：四级全部 5063 + `CET6_T`（2345）并集；精选 2345。
- **考研 6572**：六级全部 6193 + `KaoYan_3_T`（保留 3725；原表 3728，过滤 2 个非单词、1 个重复）并集；精选 3725。
- **雅思 6216**：`IELTS_3_T`（3555）+ `IELTSVocabularyBible`（3620）+ `IELTSKingLu807`（1735）+ `IELTSLiuHongbo538`（361）并集；精选 3555。

各来源原始行数/过滤统计见 2.1；原始文件可在固定 commit 的 `public/dicts/` 核对。

## 6. 词频

### 6.1 取值方法

1. 取 wordfreq 3.1.1 的英文 `best`（large）词表，共 321180 条。
2. 按 Zipf 值降序排序；Zipf 相同的按词条字母序；取 1-based 排名作为 `freq`。因此 `freq=1` 是最高频的词（the），**越小越高频**；`freq` 是“全量排名”，不是语料中的原始出现次数。
3. 对每个词先查 `w.toLowerCase()`；查不到时依次尝试 NFC 归一化、去撇号、去连字符、原词形，以及 `zipf_frequency(word, 'en')` 的近似排名（用 zipf 值在已排序词表里二分定位）。
4. 全部词都有 `freq`，且为 ≥1 的整数；没有用 0 或缺省。

示例（2026-12 生成）：`the`=1，`abandon` 与 `photosynthesis` 依次更靠后；每本 `freq` 范围与完整使用来源见 `frequency.json`。

### 6.2 覆盖率

| 词书 | 总词数 | wordfreq 直接命中 | zipf 近似兜底 | 字母序兜底 |
| --- | ---: | ---: | ---: | ---: |
| 高考 | 4196 | 4179 | 15 | 2 |
| 四级 | 5063 | 5046 | 15 | 2 |
| 六级 | 6193 | 6175 | 15 | 3 |
| 考研 | 6572 | 6553 | 15 | 4 |
| 雅思 | 6216 | 6186 | 21 | 9 |
| 合计去重 | 8286 | 8237 | 36 | 13 |

- 直接命中率 **99.4%**（8237/8286）；加上 zipf 近似后 99.84%；剩余 13 个词用字母序兜底，补在全量词表之后。
- 13 个字母序兜底词（wordfreq 与两级候选里都查不到，均为罕见/复合词）：`bereave, boatrace, bookrest, freefone, gasolene, gullibly, handtruck, overexploit, overgraze, predestine, prefabricate, revegetate, ultraclean`。
- 36 个 hyphenated 复合词（如 `bag-packer, father-in-law, self-funded, well-organized, zebra-crossing` 等）由 `zipf_frequency` 近似兜底；完整名单见 `frequency.json.fallbackWords`。
- 兜底后 `freq` 范围：1 – 521193。字母序兜底值 = 321180 + 200000 + 序号，仅用于“仍可排序”，这些词之间的相对顺序没有频率意义。

### 6.3 候选兜底（保留但本轮未触发）

- hermitdave/FrequencyWords `en_50k.txt`：内容 CC-BY-SA-4.0；若 zipf 也查不到，则 `freq = 321180 + en_50k 排名`。
- qwerty-learner `coca20000.json`（随仓库 GPL-3.0）：若前两者都没有，则 `freq = 321180 + 100000 + coca 排名`。
- 本轮 13 个词在 en_50k 与 coca20000 中也没有，所以最终落到字母序。脚本会打印各类使用计数；`frequency.json` 记录下载/本地可用状态。

### 6.4 选型说明与局限

- 选 wordfreq 的原因：英语大词表覆盖率高（约 32 万条）、许可与引用清晰、版本可固定；`freq` 可以做跨词书的统一排序。
- 词频来自多语料混合（字幕/网页占比高），学术/书面语词可能被低估；它只用于排序与高考补词，不用于判定词义或词表好坏。
- 排名是“派生量”：换 wordfreq 版本可能整体平移；本仓库固定 3.1.1，重跑前请保持版本一致。
- 不要用 `freq` 反推某个词的绝对出现次数；它不是语料计数。

## 7. 音标补全与清理

### 7.1 跨来源补音标

- 先在同书来源内按优先级补空字段；仍缺的，从本管线已引用的 10 个词表里建“音标补全表”（顺序：高考 3500 → CET4_T → CET6_T → KaoYan_3_T → IELTS_3_T → 词汇真经 → 刘洪波 → 王陆 → 真题 → 阅读），**只补空字段，不改词条/释义**。
- 补全表只包含这 10 个已引用来源，不引入 qwerty-learner 其它词表，避免“来源不可见”的额外词条。
- 若 `uk` 或 `us` 只有一边为空、另一边非空，则用另一边补齐（`phone_mirrored`）；仍两边为空的才进入人工校对表。
- 本轮从同书/跨书来源补空音标 `phone_filled` 计数：高考 667、四级 73、六级 43、考研 30、雅思 1096；再用人工校对表补 24 / 24 / 24 / 24 / 39。最终 `empty_phone` 全部为 **0**（人工校对前曾为 24 / 24 / 24 / 24 / 39）。

### 7.2 音标注记清理

- 去掉英文注记：`(for v.)`、`(for n. &adj.)`、`(for v.,)`、`(also)`、`(occas.)`、`(canadian)`、`(US)` 等。
  - 若同一条音标里有无注记的主读音和带注记的变体，只保留主读音（例如 `sʌspɛkt; (for v.) səˈspɛkt` → `sʌspɛkt`）。
  - 若所有分段都带注记（如 `(for v.) dɪˈzɝt; (for n.) 'dɛzɚt`），去掉注记后两段都保留。
  - 一条音标本来合法存在的 IPA 可选项 `(r)`、`(l)`、`(ə)` 等保留，不当作注记删除。
  - 旧实现 `strip("[](){}<>")` 会误删 `(for v.)` 末尾的右括号，已改为只剥离成对包裹的括号，并加“未闭合注记”兜底清理（修复 `addict`/`subordinate` 的 `(for v.` 残留）。
- `(US)` 特例：`GaoKao_3500` 把英/美两个读音写进 `usphone`（如 `ədˈvɑːns; (US) ədˈvæns`），`ukphone` 另存英国读音。对 `us` 字段取 `(US)` 之后的读音（`ədˈvæns`），避免把英国读音显示成美国读音；`uk` 字段仍用 `ukphone`。
- 统一：去掉包裹的 `/`、`[]`；`'` → `ˈ`；分号/逗号间距规范化；不往音标里加斜杠。

### 7.3 人工校对音标（54 条）

只补 `uk`/`us` 均为空的词；值来自 Moci 人工校对（2026-12），记录在 `build_data.py` 的 `MANUAL_IPA`。其中 23 个短词的宽式音标天然与拼写相同（`bed`→/bed/、`kelp`→/kelp/ 等），校验器用 `SPELLING_PHONETICS` 白名单放行；其余拼写=音标的值仍视为脏数据。

- 五本共有（24）：`bed, best, desk, end, help, left, let, mend, net, pen, pet, red, rest, self, step, taxpayer, telephone-booth, ten, test, trooping, vest, vitally, west, wet`
- 雅思额外（30）：`bag-packer, bend, breath-taking, chemist's, co-operation, double-grill, Forbes, hard-hoofed, highly-trained, hybridise, kelp, little-known, look-in, Melbourne, mesmerise, newsletters, non-active, non-drinker, Oceanian, powerpoint, pre-booking, Queen's, self-funded, seven-screen, shade-tolerant, short-day, spend, stretching, well-organized, Wollongong`

- 其中 23 个白名单词（音标=拼写）：`bed, best, bend, desk, end, help, kelp, left, let, mend, net, pen, pet, red, rest, self, spend, step, ten, test, vest, west, wet`。
- 人工值与个别词典可能有细微差异；如发现更可靠的来源，改 `MANUAL_IPA` 后重跑即可。**不要**把 `bed` 之类改写成带额外重音的形式来“绕过”拼写校验。

### 7.4 残余音标问题

- 源表 `GaoKao_3500` 存在少数英/美标签不一致（例如个别词的 `ukphone` 实际更接近美音）。本轮按 `(US)` 规则修正了大部分 `usphone`，没有对每个词做逐字音系审计。
- 源表音标符号混用（如 `ʤ`、`ᵊ`、`ɑ` 等历史记法），我们保留原样；不统一转成某一种 IPA 字体。
- 空音标最终为 0；若上游词表变化导致新的空音标，`validate:data` 会 WARN 并列出名单，需人工复核后补 `MANUAL_IPA` 或接受空值。

## 8. 数据契约实现与文件

- `public/data/books.json`：`version`、`generatedAt`、`frequencySource`（name/url/license）、`books[5]`；每本含 `id, name, fullName, englishName, code, tagline, description, counts{selected,all}, selectedLabel, selectedRule, sources[]`。
- `public/data/{id}.json`：`id, name, generatedAt, words[]`；每个词恰含 `w, uk, us, tr, core, freq` 六个字段；`words` 严格按 `w.toLowerCase()` 升序；`core=true` 的数量 = `counts.selected`。
- `public/data/frequency.json`（溯源，前端不加载）：wordfreq 版本/许可/词表规模/方法、qwerty commit、每本 `freq` 来源计数、兜底词名单。
- 所有 JSON 为 UTF-8 **无 BOM**；`books.json` 缩进美化，词书文件用紧凑 JSON（`separators=(',', ':')`）以满足 < 1.6 MB。
- `generatedAt` 三处一致（`books.json`、每本词书、`frequency.json`）；可用 `MOCI_GENERATED_AT` 固定以实现字节级可复现。
- 排序采用 `w.toLowerCase()` 的码点序；前端“乱序”用确定性种子洗牌，不改数据；“频率”按 `freq` 升序。

### 文件大小（本轮）

| 文件 | bytes | 约 |
| --- | ---: | ---: |
| `books.json` | 9553 | 9.5 KB |
| `gaokao.json` | 471913 | 461 KiB |
| `cet4.json` | 600432 | 586 KiB |
| `cet6.json` | 770111 | 752 KiB |
| `kaoyan.json` | 776365 | 758 KiB |
| `ielts.json` | 819292 | 800 KiB |
| `frequency.json`（溯源，可选） | 2915 | 2.9 KB |

## 9. 复现与校验

环境：Python 3.9+（标准库）、wordfreq 3.1.1；Node ≥ 20.19（仅校验/测试用）。

```bash
cd /root/workspace/moci

# 1) 词表：稀疏检出固定 commit
git clone --filter=blob:none --sparse https://github.com/RealKai42/qwerty-learner.git /tmp/qwerty
git -C /tmp/qwerty sparse-checkout set public/dicts
git -C /tmp/qwerty checkout 06dcad0c3dfc25e709dfe0413483c03d4277f8da
git -C /tmp/qwerty rev-parse HEAD   # 必须是 06dcad0c…

# 2) 词频库
python3 -m pip install --user "wordfreq==3.1.1"

# 3) 可选：词频第一兜底（本轮未触发，不装也能生成相同结果）
curl -sSL -o /tmp/en_50k.txt \
  https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt

# 4) 生成 + 校验
python3 scripts/data/build_data.py
npm run validate:data
node --test tests/data.test.mjs
```

- `build_data.py` 默认读取 `--dicts /tmp/qwerty/public/dicts`、输出 `--out public/data`、`--en50k /tmp/en_50k.txt`；可用环境变量 `QWERTY_DICTS` / `FREQUENCY_WORDS_50K` 覆盖。
- 生成是确定性的：同一份词表 + 同一版 wordfreq → 同一份词条/音标/词频/顺序；不固定 `MOCI_GENERATED_AT` 时仅 `generatedAt` 不同。
- `build_data.py` 内置自检（计数、排序、去重、freq、音标格式、core↔selected、嵌套并集、BOM、JSON、大小），失败时 exit 1；空音标等仅 WARN。
- 快照：`validate_data.mjs` 的 `EXPECTED_COUNTS` / `EXPECTED_UNIQUE` 记录当前固定来源下的计数；若有意升级来源/规则，同步更新它们与本文件“一览”。
- `validate_data.mjs` 也可单独运行并打印空音标/无中文释义等警告；`tests/data.test.mjs` 是独立的契约与回归测试（含 `absence`、`absent`、`addict`、`subordinate`、`there`、人工音标抽查）。

## 10. 已知限制

1. **释义未跨来源合并**：同一个词只取优先级最高来源的 `tr`，不同来源的义项/词性不会交叉合并；不同考试对同一词的释义可能略有差异（这是有意保留“考试语境”）。
2. **源表释义风格不统一**：例如 CET4_T 的释义很多以“取消， 撤销； 删去”这类短语给出、词性有时写在括号里；我们没有统一改写，只清理格式与明显残留。
3. **词表不是完美语言学审查**：`trooping` 这类看似屈折形式的词条、`advance` 等少数 UK/US 标签问题继承自上游；我们只修了 QA 定位的批量残留（`<`、`“`、` A`、音标注记、孤引号）。
4. **词频是派生排名**：不是原始频次；混合语料可能使学术词排序偏低；36 个复合词采用 Zipf 近似、13 个罕见词采用字母序兜底。换 wordfreq 版本会改变 `freq` 与高考精选的补词边界（当前固定 3.1.1）。
5. **过滤短语**：`全部` 不等于原表“所有行”，所有短语/词组/词性缩写/数字串/变形串都被剔除；例如 `GaoKao_3500` 的 180 条短语、`IELTSKingLu807` 的 117 条短语不在数据中。
6. **人工音标仅覆盖空音标词**：54 条为人工校对，未对全量 8286 词做人工音系审核；值可能与个别词典有细微差异。
7. **不含例句、音频、词根等扩展内容**；`DATA_CONTRACT v1` 只要求 `w/uk/us/tr/core/freq`。
8. **许可合规**：数据分发时请保留 `docs/DATA.md` 与 `public/data/frequency.json` 中的 wordfreq 署名与许可说明（CC-BY-SA-4.0 → GPLv3 单向兼容）；词库部分遵循 qwerty-learner 的 GPL-3.0。

## 11. 元数据最终确认（与 `books.json` 一致）

| id | name | fullName | code | tagline | selectedLabel |
| --- | --- | --- | --- | --- | --- |
| `gaokao` | 高考 | 高考英语 | `GAOKAO` | 把散落在真题里的词，一个个捡回来。 | 真题高频精选 |
| `cet4` | 四级 | 大学英语四级 | `CET4` | 四级不难，难的是每次都从 abandon 开始。 | 四级大纲核心 |
| `cet6` | 六级 | 大学英语六级 | `CET6` | 过了四级，再把句子读得更深一点。 | 六级大纲核心 |
| `kaoyan` | 考研 | 考研英语 | `KAOYAN` | 把长难句里的词，一个个认出来。 | 考研核心词 |
| `ielts` | 雅思 | 雅思英语 | `IELTS` | 从听力场景到学术阅读，把词用进答案里。 | 雅思核心词 |

`englishName`：Gaokao English / College English Test Band 4 / College English Test Band 6 / Postgraduate Entrance Exam / International English Language Testing System。

`selectedRule`（用户可见原文）：

- gaokao：`收录高考历年真题核心高频词与阅读高频词汇中的全部单词词条；不足 1500 个时，按英文词频从高考 3500 词中由高到低补足。`
- cet4：`精选 = CET4_T 词表中的全部单词词条（过滤短语与词性缩写）；全部词 = 精选 ∪ 高考全部词（3500 词 + 真题核心 + 阅读高频）。`
- cet6：`精选 = CET6_T 词表中的全部单词词条（过滤短语与词性缩写）；全部词 = 精选 ∪ 四级全部词（含高考基础）。`
- kaoyan：`精选 = KaoYan_3_T 词表中的全部单词词条（过滤短语与词性缩写）；全部词 = 精选 ∪ 六级全部词（含四级与高考基础）。`
- ielts：`精选 = IELTS_3_T 词表中的全部单词词条（过滤短语与词性缩写）；全部词 = 精选 ∪《雅思词汇真经》∪ 刘洪波 538 考点词 ∪ 王陆 807 听力词汇。`

## 12. 校验记录（本轮）

生成（`python3 scripts/data/build_data.py`）关键输出：

```
== frequency ==
wordfreq 3.1.1: 321180 ranked entries; en_50k fallback=yes (50000 words); coca20000 fallback=17633 words
freq usage: {'wordfreq': 8237, 'wordfreq-zipf': 36, 'alphabetical': 13}

== gaokao ==  all=4196 selected=1500 ... manual_ipa=24 empty_phone=0 tr_no_cjk=0
== cet4 ==    all=5063 selected=2607 ... manual_ipa=24 empty_phone=0 tr_no_cjk=0
== cet6 ==    all=6193 selected=2345 ... manual_ipa=24 empty_phone=0 tr_no_cjk=0
== kaoyan ==  all=6572 selected=3725 ... manual_ipa=24 empty_phone=0 tr_no_cjk=0
== ielts ==   all=6216 selected=3555 ... manual_ipa=39 empty_phone=0 tr_no_cjk=0

== validation ==
  PASS: counts, selected⊆all, sorting, uniqueness, freq>=1, phone format, BOM, JSON, nested all-lists, file size
  unique words across 5 books: 8286
```

`npm run validate:data`：

```
墨词 Moci · 数据校验

词书统计：
  gaokao  selected=1500 all=4196  freq=1..521187  size=471913 bytes
  cet4    selected=2607 all=5063  freq=1..521187  size=600432 bytes
  cet6    selected=2345 all=6193  freq=1..521190  size=770111 bytes
  kaoyan  selected=3725 all=6572  freq=1..521190  size=776365 bytes
  ielts   selected=3555 all=6216  freq=1..521193  size=819292 bytes
  books.json=9553 bytes  frequency.json=2915 bytes  合计去重=8286

✓ 全部校验通过：契约字段、排序/去重、core↔selected、freq、音标格式、来源 commit、BOM、大小、嵌套并集、频率溯源。
```

`node --test tests/data.test.mjs`：

```
✔ books.json：版本、顺序、5 本元数据齐全
✔ books.json：来源固定到 qwerty commit，来源文件与选词策略一致
✔ 每本：words 严格按 w.toLowerCase() A→Z 升序，无重复、无短语/脏词条
✔ 每本：core 标记集合 === selected，全部词嵌套且精选 ⊆ 全部
✔ 每本：释义 / 音标 / freq 完整，无 HTML、无控制符、无 BOM
✔ 频率：覆盖全部词条，且常见词排名 < 生僻词
✔ 规模：selected 快照、all 快照、合计去重词条数、文件 < 1.6MB
✔ frequency.json：wordfreq 溯源、commit、每本覆盖计数与词表一致
✔ 清洗：音标无英文注记、释义无抓取残留、人工校对音标已生效
✔ validate_data 独立校验通过（无错误）
ℹ tests 10
ℹ pass 10
ℹ fail 0
```
