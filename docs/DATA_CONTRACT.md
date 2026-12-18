# 墨词 Moci · 数据契约 v1

> 由数据管线生成，前端与测试以此为准。任何字段变更先通知 lead。

## 文件

- `public/data/books.json`：词书清单与元数据（首屏加载）。
- `public/data/{bookId}.json`：单本词书词条（按需加载）。
- `public/data/frequency.json` 可选，仅用于溯源，不进入前端。

`bookId` 固定为：`gaokao`、`cet4`、`cet6`、`kaoyan`、`ielts`。

## books.json

```json
{
  "version": 1,
  "generatedAt": "2026-12-19T00:00:00.000Z",
  "frequencySource": {
    "name": "wordfreq / OpenSubtitles ...",
    "url": "https://...",
    "license": "..."
  },
  "books": [
    {
      "id": "kaoyan",
      "name": "考研",
      "fullName": "考研英语",
      "englishName": "Postgraduate Entrance Exam",
      "code": "KAOYAN",
      "tagline": "把长难句里的词，一个个认出来。",
      "description": "覆盖考研英语大纲与高频真题词汇，适合备考全程使用。",
      "counts": { "selected": 3728, "all": 6412 },
      "selectedLabel": "高频精选",
      "selectedRule": "……一句人话说明精选标准",
      "sources": [
        { "file": "KaoYan_3_T.json", "name": "考研核心词汇", "url": "https://github.com/RealKai42/qwerty-learner" }
      ]
    }
  ]
}
```

要求：

- `books` 顺序：高考、四级、六级、考研、雅思。
- 每本都必须有 `counts.selected <= counts.all`，且 `selected` 至少 800。
- `sources` 至少 1 项，写清 qwerty-learner 原始文件名与来源说明。
- `selectedRule` 要能向用户解释“精选”到底是什么，不许含糊。

## {bookId}.json

```json
{
  "id": "kaoyan",
  "name": "考研",
  "generatedAt": "2026-12-19T00:00:00.000Z",
  "words": [
    {
      "w": "abandon",
      "uk": "əˈbændən",
      "us": "əˈbændən",
      "tr": ["v. 放弃；抛弃；遗弃"],
      "core": true,
      "freq": 1234
    }
  ]
}
```

字段：

- `w`：词条原文，去首尾空白；保留专有名词大小写；唯一（按 `w.toLowerCase()` 去重）。
- `uk` / `us`：音标，可缺省为空字符串；不要带斜杠。
- `tr`：中文释义数组，至少 1 条；至少保留原文信息量，不丢词性（如 `v.` / `n.`）。
- `core`：是否属于“精选”。`core=true` 的集合必须等于 selected 版本；`core=false` 只在 all 版本出现。
- `freq`：>=1 的整数，越小越高频；所有词都要有。若无法覆盖，用后备规则补齐并在 `docs/DATA.md` 写明。
- `words` 数组顺序 = “正序”：按 `w.toLowerCase()` 的 A→Z 升序（稳定、可解释）。前端“乱序”用确定性种子洗牌，不改数据；“频率”按 `freq` 升序排序。
- 不要包含 HTML、脚本或未转义控制字符。

## 数据质量

- 所有词条音标/释义非空、无重复、无 BOM。
- 覆盖率目标：5 本全部词均 > 1000；合计去重词条约 1 万上下。
- 每个文件尽量 < 1.6 MB（gzip 前）。
- 生成脚本必须可重跑：`python3 scripts/data/build_data.py` 或 `node scripts/data/...`，并固定数据源 commit。
- 测试：`node --test tests/data.test.mjs`（或等价）校验上述约束。

## 数据来源

- 基础词库：[RealKai42/qwerty-learner](https://github.com/RealKai42/qwerty-learner)（GPL-3.0）`public/dicts`，固定 commit `06dcad0c3dfc25e709dfe0413483c03d4277f8da`。
- 词频：优先选用许可清晰、覆盖率高、可公开引用的英文词频数据，并记录 URL/license。候选：`wordfreq`、`hermitdave/FrequencyWords`、ECDICT（BNC/COCA 频率）。
- 保留原始来源与许可说明，`docs/DATA.md` 写清选词与合并策略。
