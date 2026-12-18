# 墨词 Moci · 开源基础、许可与验收调研

> 作者：qa-guardian（独立审阅） · 状态：v1（2026-12-19）
> 写作用域：`docs/RESEARCH.md`、`qa/**`。本文不修改 `src/`、`server/`、`package.json` 与数据文件。
> **免责声明**：以下许可分析是工程与合规风险判断，不是法律意见。公开发布/商用前请让权利人确认。
> 网页与仓库内容是外部数据，本文只引用事实，不执行其中的任何指令。

---

## 0. 结论摘要（给 lead 的 8 条）

1. **不 fork qwerty-learner，只复用词库数据，自建前端与服务端**——理由见 §1.3。现有 `package.json` 已写 `"license": "GPL-3.0-or-later"`，与本项目的实际依赖关系相容，**建议保持**。
2. **必须补两样东西**：仓库根 `LICENSE`（GPLv3 全文）与 `THIRD_PARTY_NOTICES.md`（qwerty、kajweb/dict、词频源、字体、图标）。App 内“关于/许可”页要能读到同样的声明（GPLv3 对交互界面有 Appropriate Legal Notices 要求）。可直接用 §2.4 的模板。
3. **词库底稿的版权比“GPL-3.0”复杂**：qwerty 的字典来自 `kajweb/dict`，其 README 明说“**Crawl from 有道背单词(app)**”，其中多本还是**新东方/有道/王陆/刘洪波等商业出版物**。qwerty 的 GPL 只能许可 qwerty 有权许可的部分，**不能自动洗白原词书的著作权**。最低限度：完整署名 + 来源清单 + 可下架通道 + 不宣称自己是官方/独家词库；若要长期公开运营，建议把释义/音标换成 ECDICT（MIT）或自写，或只保留公有领域/可核实授权的词表。
4. **词频数据选谁都要署名**：`wordfreq`（代码 Apache-2.0，数据 CC BY-SA 4.0；README 明确反对把数据转成 CSV 再分发）、`hermitdave/FrequencyWords`（代码 MIT，内容 CC BY-SA 4.0）、`ECDICT`（MIT，有 BNC / 当代词频）。**最省事且与 GPL 兼容的是 ECDICT 的 bnc/frq**；若已用 CC BY-SA 数据，需在 NOTICES 里署名并说明改编。CC BY-SA 4.0 → GPLv3 是单向兼容（CC 官方确认），配 GPL-3.0-or-later 没问题。
5. **数据管线新增的“商业词书”是许可雷区**：`scripts/data/probe_dicts.py` 的候选里包含 `IELTS_XDF_7000`（新东方）、`IELTSLiuHongbo538`（刘洪波）、`IELTSKingLu807`（王陆 807）、`IELTS9988wangyong`、`2024HongBao_T1/T2`、`2025KaoYanHongBaoShu`（红宝书）等。**建议 lead 明确限制只使用 contract 里的 5 个基础文件**（`GaoKao_3500`、`CET4_T`、`CET6_T`、`KaoYan_3_T`、`IELTS_3_T`），源清单如实写文件名；若确实要扩，至少把所有文件名与书名逐条列进 NOTICES 并承认风险。
6. 设计上最容易“翻车”的三点：**把玻璃糊在整个内容层**、**低对比度灰色小字**、**用半透明文字叠加玻璃**。建议“内容层纯白/纯黑纸面，只有导航、底部胶囊、AI 面板、弹层用玻璃”；次要文字最深只能到 `#5A5A5E` 左右，`#8E8E93` 在白底上只有约 3.3:1，不能用于正文。详见 §3。
7. **QA 环境可用（静态核查）**：Chromium 1255 已缓存，`/root/workspace/werewolf-ai/node_modules/playwright-core@1.65.1` 的 `browsers.json` 正好对应 revision 1255；`axe-core@4.6.3` 也现成。**无需为 moci 安装新包**，`qa/` 脚本会自动回退到这些已有包。真实启动与截图需由 lead 执行（见 §4 的限制说明）。
8. **我这边 bash 被拒，无法亲自运行**；已把探测/数据校验/可访问性脚本写成可执行形式，并在 `qa/README.md` 给出命令与期望输出。README 里也列出“拿到 app 后我再补的交互流脚本”（关键路径、AI 双状态、流式）。

---

## 1. 开源基础对比：为什么“复用词库、自建应用”

### 1.1 qwerty-learner 事实核查

| 项 | 事实 | 依据 |
|---|---|---|
| 仓库 | `RealKai42/qwerty-learner`，React 18 + Vite 4 + TS + Tailwind | 本地 `/tmp/qwerty/package.json` |
| 许可 | **GPL-3.0**（`LICENSE` 为 GPLv3 全文；`package.json` 未写 license 字段，但仓库有 LICENSE） | `/tmp/qwerty/LICENSE` |
| 固定版本 | `06dcad0c3dfc25e709dfe0413483c03d4277f8da` = 克隆时 `origin/master` | `/tmp/qwerty/.git/packed-refs`；`docs/DATA_CONTRACT.md` |
| 定位 | 为键盘工作者做“拼写肌肉记忆”训练；输入错误要整词重打 | README §设计思想 |
| 词库规模 | `public/dicts` 下 393 个 JSON（含 GRE/TOEFL/程序员 API 等） | 本地 glob |
| 数据底稿 | README：“字典数据来自于 **kajweb/dict**，项目爬取了常见的字典”；语音来自有道开放 API | README `### 数据来源` |
| 代码/UI | 打字训练 + 速度/正确率统计 + 默写模式；不是卡片记忆/AI 解释 | README 功能列表 |
| 我要的 5 本 | 文件名与实测条数见 §1.2；字段 `name/trans/usphone/ukphone` | 本地读取 |

结论：qwerty 的价值主要在于**长期积累、有人维护的多考试词库集合**，而不是它的交互模型或代码架构。

### 1.2 我们实际复用的 5 个原始词库（独立核对）

数据来自 `/tmp/qwerty/public/dicts/`，条数用 `"name":` 计数独立核对：

| 我们的书 | qwerty 原文件 | 实测条数 | 备注（上游质量） |
|---|---|---|---|
| 高考 | `GaoKao_3500.json` | **3893** | 文件名 3500 但实际 3893；含 `AD`/`ad` 大小写重复、`ambassador ambassadress`、`arise arose arisen`、`the Antarctic` 等脏数据 |
| 四级 | `CET4_T.json` | **2607** | 与 kajweb `CET4_3`（新东方四级词汇，2607）一致 |
| 六级 | `CET6_T.json` | **2345** | 与 kajweb `CET6_3`（新东方六级词汇，2345）一致 |
| 考研 | `KaoYan_3_T.json` | **3728** | 与 kajweb `KaoYan_3`（新东方考研词汇，3728）一致；**`resume` 重复出现两次** |
| 雅思 | `IELTS_3_T.json` | **3575** | 与 kajweb `IELTS_3`（新东方雅思词汇，3575）一致 |

> 原始 5 本合计 16148 条（含跨书重复与本内重复），去重合并后目标“约 1 万上下”，与 DATA_CONTRACT 吻合。
> 以上说明：**“全部”不能直接拿文件长度当计数**；必须按 `w.toLowerCase()` 去重并在生成时保留/合并重复词的释义（否则会丢义项）。我已把“重复、大小写重复、短语、变形形式、空音标”列为数据验收点（§5.3）。

### 1.3 其他项目对比

| 项目 | 许可 | 词库/来源 | 形态 | 对我们的意义 |
|---|---|---|---|---|
| **qwerty-learner** | GPL-3.0 | 393 本，`kajweb/dict` 爬取；覆盖 5 类考试 | Web，打字训练 | **复用数据**，不 fork 代码 |
| **Lexa · 拾词**（`peterzhang0216/lexa`） | **代码 MIT**；词书保留各自授权 | VOA（美国政府作品，公有领域）、AWL（需署名）、ECDICT（MIT）；仅 3303 词 | iOS SwiftUI，Leitner 盒子 + 本地持久化，无 AI | **许可干净的样板**：证明“官方/权威词表 + ECDICT”可做；但**没有高考/CET/考研/雅思覆盖**，所以不能直接替代我们 |
| **Memorize-words**（`Joppi-spn/Memorize-words`） | 仓库**未找到 LICENSE 文件**（raw 404） | 仅 CET-4 100 词 + CET-6 60 词 | React 19 + SM-2 + localStorage | 架构参考可以，**不要复制代码**（无许可） |
| **Anki**（`ankitects/anki`） | **AGPL-3.0-or-later**（部分 BSD） | 用户自建卡组 | 桌面/移动，强 SRS | 语料/算法思想可借鉴；代码是 AGPL，不适合本项目的 PWA 形态与许可；词库也不覆盖考试词书 |
| **ECDICT**（`skywind3000/ECDICT`） | **MIT**（Copyright 2025 Linwei） | 76 万词条，含高考/四级/六级/考研/雅思标签与 BNC/当代词频 | CSV/SQLite 词典 | **最干净的替代数据源**；适合“释义/音标/词频”重做，但覆盖“大纲词表”边界需自己按 tag 筛 |

### 1.4 决定：不 fork，自建前端与服务端

**不 fork 的具体理由**

1. **许可传染范围**：fork 后我们的整个衍生作品要按 GPLv3 分发；虽然我们本来就打算 GPL-3.0-or-later，但这会把“未来想换许可/闭源部分服务端”的空间关掉。只取数据（并保留 GPL 归属声明）能把代码许可决策留给 lead。
2. **交互模型不同**：qwerty 是“键盘拼写训练”，我们是“卡片记忆 + 随时点开 AI 解释 + 精选/全部 × 正序/乱序/频率”。强行改造等于在旧交互上另写一套，收益低。
3. **技术栈与体积**：qwerty 是 React 18 / Vite 4 / Tailwind 3，且依赖很重（echarts、xlsx、dexie、howler、mixpanel…）。我们只需 React 19 + Vite 7 + 轻量依赖；fork 会继承一大堆可移除的依赖和体积。
4. **服务端 AI 代理**：qwerty 是纯前端（Vercel/静态），没有“API key 只留服务端、流式转发、限流/错误归一化”的架构；这部分无论 fork 与否都要新写，而它恰恰是本项目的高风险面。
5. **视觉目标**：用户要的是 iOS 悬浮玻璃 + 黑白极简，不是 qwerty 的键盘/统计风格；fork 反而要推翻其布局与样式。
6. **升级耦合**：fork 后与上游数据更新合并成本高；我们固定 commit，只在需要时重新跑数据管线更可控。

**不 fork 的代价与对策**

- 缺少上游的 bug 修复：我们用固定 commit + 自建数据校验，词库更新由人工/脚本重新 pin。
- 词库质量上游不保证：需要我们的 `verify-data` 门禁 + 抽查（§5.3）。
- 需要自己实现 PWA、离线、AI、设置等：这正是本项目范围，已由 lead 安排。

### 1.5 实际借鉴的点（写在明处）

- **词库集合**：5 个基础文件的选择与字段语义（`name/trans/usphone/ukphone`）。
- **来源可追溯**：固定 commit、在 `books.json.sources` 记录原文件名与 URL；这是从 qwerty 的“数据来源”致谢学来的做法。
- **词表广度**：用高频/核心子集作为“精选”的思路（我们重写为 `core` + 频率排序，不复制其代码）。
- **不借鉴**：没有复制 qwerty 的源码、组件、样式、Logo、图标、发音 API（有道）或第三方统计 SDK。我们的 UI/交互为自己实现，不照抄任何商业背单词 App 的版式、插画、文案。

---

## 2. 许可、版权与署名

### 2.1 GPL-3.0 对本项目意味着什么

- **复用词库数据**：qwerty 仓库整体以 GPL-3.0 发布。即使我们只取 `public/dicts/*.json`，最稳妥的假设是**这些 JSON 也受 GPLv3 约束**。分发（PWA 随包发布、仓库公开）时应：
  - 保留版权与许可声明；提供 GPLv3 全文；说明我们修改了什么（字段映射、去重、core 标记、补充 freq/排序）。
  - 若分发构建产物，应能提供对应源码（我们的仓库本身即可，公开 URL 最稳）。
  - 不得附加额外限制；若“关于”页可交互，需给出 Appropriate Legal Notices（版权、无担保、许可查看方式）。
- **不 fork、不复制代码**：则不需要为 qwerty 的代码承担“衍生作品”义务；但上述**数据署名/许可**义务仍在。
- **项目自身许可**：`package.json` 已是 `GPL-3.0-or-later`，与上述最兼容，也符合 GPL 第 14 条“or later”的自洽。**建议不要改成 MIT**，除非你愿意把 qwerty 数据彻底替换掉（见 §2.2 的“洁净路径”）。
- **根 `LICENSE` 缺失**：目前仓库只有 `docs/DATA_CONTRACT.md` 与 `package.json`，没有 `LICENSE` 文件。仅写 package.json 字段不够，至少要有 `LICENSE` 全文 + 读者能看到的声明位置（README / 关于页）。

### 2.2 词库数据的版权风险（必须如实告知）

事实链：

1. qwerty README 说字典来自 **kajweb/dict**，“项目爬取了常见的字典”。
2. kajweb/dict README 第一行：**“Crawl from ‘X 道背单词(app)’”**；其词书列表包含“新东方四级词汇”“新东方考研词汇”“王陆雅思王听力语料库”等商业出版/课程内容；README 末尾有“若本应用侵犯了您的权益……立即下架”的声明。仓库内**没有找到**对词库内容的开源许可。
3. qwerty 的 GPLv3 只能许可其作者有权许可的部分（代码与其汇编/加工）；**底层释义、音标、词表编排的著作权仍可能属于原出版方/平台**。GPL 不会让侵权内容变合法。
4. 同类项目 Lexa 做得更谨慎：只使用 VOA（公有领域）、AWL（需署名）、ECDICT（MIT），并在设置里给出来源声明——这也是其词库只有 3303 词、覆盖不了我国考试大纲的原因。

风险分级（我的判断）：

- **内部演示 / 课程作业 / 非公开原型**：风险低-中。保留完整出处与可下架通道即可，但仍不应声称“正版词库”。
- **公开上线、带付费/广告/商业合作**：风险中-高，尤其是如果来源里出现新东方/王陆/刘洪波/红宝书等品牌名。建议走“洁净路径”。

**洁净路径（若要长期公开）**：

1. 词表（哪些词属于高考/四级/六级/考研/雅思）：优先使用考试大纲/官方课标或公有领域词表；词表本身是否受版权保护因法域而异（美国对事实性词表保护弱，欧盟有数据库权）。
2. 释义/音标：改用 **ECDICT（MIT）** 或自写；若用 Wiktionary，注意 CC BY-SA 署名。
3. 词频：ECDICT 的 BNC/frq（MIT）或 FrequencyWords / wordfreq（CC BY-SA，需署名+share-alike）。
4. 这样整个数据包可干净地置于 GPL-3.0-or-later 下。代价是数据管线要重写，工期更长。

**用户要求是“基于 GitHub 开源词库/项目改造”，所以当前用 qwerty 词库是合理的产品选择；把风险写清、署名做全、留调整余地即可。**

### 2.3 词频/字体/图标的许可

| 资源 | 许可 | 义务 |
|---|---|---|
| `wordfreq`（rspeer/wordfreq） | 代码 Apache-2.0；数据 CC BY-SA 4.0（README 明确“don’t convert to CSV”） | 署名 Robyn Speer / wordfreq；改编数据以 CC BY-SA 4.0 共享；我们整体 GPLv3 与该数据兼容（CC 官方：BY-SA 4.0 单向兼容 GPLv3）。**若把它做成 `frequency.json` 再分发，需谨慎**，至少保留署名与许可链接 |
| `hermitdave/FrequencyWords` | 代码 MIT；内容 CC BY-SA 4.0（来源 OpenSubtitles） | 署名 + CC BY-SA 4.0；OpenSubtitles 归属 |
| `ECDICT` | MIT | 保留 MIT 版权声明（Copyright (c) 2025 Linwei） |
| `@fontsource/inter`、`@fontsource/instrument-serif` | 字体为 SIL Open Font License 1.1（npm 包里含 OFL）；包本身 MIT | 在 NOTICES 写字体名 + OFL 1.1 + 版权方；不要把字体当独立商品出售 |
| `lucide-react` | ISC | 保留 ISC 声明（node_modules 内已有 LICENSE，但产物 NOTICES 里列一下更清楚） |
| React/ReactDOM 等 | MIT | 常规 SPA 分发无需逐条列，但 NOTICES 里列主要直接依赖即可 |

> 若数据管线最终只用了 qwerty（GPL-3.0）而未用 wordfreq/FrequencyWords，对应条目删掉即可。请在 NOTICES 写“**实际使用**”的源，不要写未用的。

### 2.4 推荐写法（可直接抄）

**根 `LICENSE`**：放 GPLv3 全文（可从 `/tmp/qwerty/LICENSE` 或 https://www.gnu.org/licenses/gpl-3.0.txt 取），不要只放链接。

**`THIRD_PARTY_NOTICES.md`**（建议放仓库根目录；同时复制到“关于/许可”页可读的文本）：

```markdown
# 第三方与数据来源声明

墨词 Moci 不是 Qwerty Learner 的官方版本，也未获得其作者或任何词书出版方的背书。
本项目源代码以 GPL-3.0-or-later 发布，见 LICENSE。以下第三方内容的权利归各自权利人所有。

## 词库数据

- **Qwerty Learner** — https://github.com/RealKai42/qwerty-learner
  - 许可：GNU GPL v3.0（https://www.gnu.org/licenses/gpl-3.0.html）
  - 固定提交：06dcad0c3dfc25e709dfe0413483c03d4277f8da
  - 使用文件：public/dicts/GaoKao_3500.json、CET4_T.json、CET6_T.json、KaoYan_3_T.json、IELTS_3_T.json
  - 我们的修改：字段映射（name/trans/usphone/ukphone → w/tr/uk/us）、按小写去重与合并释义、按公开规则标记 core、补充 freq 与排序；未复制其源代码或界面资源。
- **kajweb/dict** — https://github.com/kajweb/dict
  - Qwerty Learner 的词库底稿；其 README 注明“Crawl from ‘X 道背单词(app)’”。
  - 该仓库未声明对词库内容的开放许可；部分词书名称指向新东方、有道等第三方出版物。
    相关释义/音标/词表编排的著作权可能属于原权利人。我们仅在保留出处的前提下使用，
    若权利人认为不宜使用，请通过项目 Issue 联系我们，核实后将移除相关内容。
- **词频**：（按实际填写，例如）
  - ECDICT — https://github.com/skywind3000/ECDICT — MIT — 使用其 BNC / 当代语料库词频（如实际使用）。
  - 或 hermitdave/FrequencyWords — 代码 MIT，内容 CC BY-SA 4.0；以及 rspeer/wordfreq — 代码 Apache-2.0，数据 CC BY-SA 4.0。
- **发音**：本项目不使用有道发音接口；朗读由浏览器 SpeechSynthesis 在用户设备上合成（如实际如此）。
  （若后续接入其它 TTS，请补上其条款。）

## 字体与图标

- Inter — SIL Open Font License 1.1 — © The Inter Project Authors（经 @fontsource/inter 分发）
- Instrument Serif — SIL Open Font License 1.1 — © Instrument（经 @fontsource/instrument-serif 分发）
- Lucide icons — ISC License — © Lucide Contributors（经 lucide-react 分发）

## 免责声明

AI 生成的翻译、解释与例句仅供参考，可能存在错误或遗漏；请以权威词典、教材与考试大纲为准。
词频与“精选”标注是我们基于公开数据的加工结果，不代表任何考试机构或出版方的官方标准。
本项目按“现状”提供，不附带任何明示或默示担保；完整条款见 LICENSE。
```

**README 末尾“许可与数据来源”小节**（简短版）：

```markdown
## 许可与数据来源

- 代码：GPL-3.0-or-later（见 LICENSE）。
- 词库：复用自 Qwerty Learner（GPL-3.0，commit 06dcad0…）的 5 个词库，底稿为 kajweb/dict；
  我们做了字段映射、去重、精选标记与词频补充。完整署名、修改说明与风险提示见
  THIRD_PARTY_NOTICES.md。
- 本项目与 Qwerty Learner、新东方、有道等均无官方关联；如权利人认为内容不宜使用，
  请通过 Issue 联系，我们会核实并移除。
- AI 输出仅供参考，不构成考试依据。
```

**App 内“关于 / 许可”页面**（建议，GPL 交互界面义务）：

- 显示：Moci 名称、代码许可 GPL-3.0-or-later、版权行（`Copyright (C) 2026 Moci contributors`）、无担保声明、查看 LICENSE 与 THIRD_PARTY_NOTICES 的入口、源码仓库 URL（若公开）。
- 若源码暂不公开，PWA 的“可获取对应源码”义务会成问题；**上线时请公开仓库或提供源码下载链接**。目前仓库尚未给出远程 URL，这是一个待办项（见 §6）。
- 数据来源与“可下架”联系方式（GitHub Issues 即可）应让用户两跳内可达。

### 2.5 许可相关待办（建议 lead 在收尾前完成）

- [ ] 根 `LICENSE` 全文（GPLv3）落盘；`package.json` 保持 `GPL-3.0-or-later`。
- [ ] `THIRD_PARTY_NOTICES.md` 落盘，内容与实际使用的数据/字体/图标一致。
- [ ] README 加“许可与数据来源”小节。
- [ ] App 内“关于/许可”页，含无担保声明与数据来源。
- [ ] 数据管线的 `books.json.sources` 与实际使用文件一致；`docs/DATA.md` 写清修改点。
- [ ] 如果 `docs/data` 使用了商业词书名（XDF/刘洪波/王陆/红宝书等），要么换成基础 5 本，要么在 NOTICES 逐条列出并接受风险。
- [ ] 确认没有热链有道发音 API、没有使用 qwerty 的 logo/字体/图片资源。
- [ ] 公开仓库/源码链接；确认没有真实 API key 进仓库或前端产物（QA 阶段会查）。

---

## 3. iOS 风悬浮玻璃 / 黑白极简：可落地的审阅要点

> 参考：Apple HIG Materials（2025-09-09 更新，Liquid Glass）与 WWDC25 “Meet Liquid Glass”；WCAG 2.2。我们只取通用的层次/可读性原则，**不照抄**任何商业背单词 App 或 Apple 的具体组件外观。

### 3.1 层次原则（评审时先看这个）

- **玻璃只属于“悬浮控制层”**：顶部栏、底部导航胶囊、AI 助手抽屉/面板、弹层、Toast。**内容层（词卡、释义、列表、统计）用实底**（纯白/极浅灰），不要整页 backdropped glass。Apple 自己也明确：“Don’t use Liquid Glass in the content layer”。
- **一屏最多 2–3 块玻璃**，且不嵌套（玻璃上再放玻璃会糊、掉性能、对比度不可控）。
- **黑白灰靠“明度 + 字重 + 留白 + 层次”建立**，不靠彩色：主文字近黑、次要文字中灰、分隔线极浅、强调用反白胶囊按钮。需要状态色时（错误/成功）至多一种低饱和点缀，别引入彩虹。
- **背景宁简勿花**：若坚持玻璃效果，内容层背景必须是低对比的纸面色/极浅纹理；**避免彩色图片/渐变从玻璃后穿过**，否则正文对比度无法保证。可以仅让滚动中的黑白文字从底部栏后 “peek”，并加渐隐遮罩。
- 玻璃层要有**细边缘高光**（1px 内阴影/上边亮线）和**柔和投影**来建立“浮起”的物理感，而不是只写 `backdrop-filter`。

### 3.2 建议的实现参数（可作 review 基准，不是硬性唯一值）

```css
/* 浅色玻璃（仅为示例） */
.glass-chrome {
  background: rgba(255, 255, 255, 0.78);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  backdrop-filter: blur(20px) saturate(180%);
  border: 1px solid rgba(255, 255, 255, 0.65);
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.10), inset 0 1px 0 rgba(255, 255, 255, 0.7);
  border-radius: 28px;
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .glass-chrome { background: rgba(255, 255, 255, 0.96); }
}
@media (prefers-reduced-transparency: reduce) {
  .glass-chrome { background: #fff; -webkit-backdrop-filter: none; backdrop-filter: none; }
}
@media (prefers-contrast: more) {
  .glass-chrome { background: #fff; border-color: #000; }
}
```

- 模糊半径：20–24px 足够；`saturate(160–180%)` 只给玻璃一点点“通透感”，黑白主题里不要 `brightness()` 大起大落。
- **必须写 `-webkit-backdrop-filter`**（iOS Safari）。
- 无 `backdrop-filter` 支持或 `prefers-reduced-transparency: reduce` 时回退到近不透明；`prefers-contrast: more` 时提高边框与文字对比。
- **动画性能**：不要动画 `backdrop-filter`/`filter`/`box-shadow`；用 `transform`/`opacity`。不要把 `backdrop-filter` 放在长列表每一行或会随滚动重排的元素上。固定定位的玻璃层可用 `will-change: transform`，但别滥加。
- 元素数量：整屏同时有 `backdrop-filter` 的元素建议 ≤4 个；可用 DevTools Layers / Performance 检查。App 是 PWA，中低端 Android 上大半径 blur 是主要卡顿源。
- 不要用大图做背景来“衬托”玻璃（加载慢、对比度不可控、耗电）；黑白风本来也不需要。
- 底部悬浮栏必须叠加 `env(safe-area-inset-bottom)`，内容底部留出等量 padding，避免最后一张卡被遮住。用 `100dvh`（不是 `100vh`）；键盘弹出时用 `visualViewport` 调整聊天输入区位置。
- 玻璃边界与内容边缘对齐到 8pt 栅格，圆角建议 20–28px；按钮胶囊圆角 = 高度一半。

### 3.3 对比度与文字（最容易出真 bug）

- WCAG 2.2 AA：正文 ≥ **4.5:1**；大号文字（≥24px 或 ≥18.66px 粗体）≥ **3:1**；UI 控件/图标边界 ≥ **3:1**（1.4.11）。
- 实测常见陷阱：
  - iOS 系统灰 `#8E8E93` 在白底约 **3.3:1**，**只能用于大字号或非关键信息**；13–15px 的次要释义/音标若用它就不合格。建议次要文字 `#5A5A5E`（白底约 7:1）或 `#6E6E73`（约 5.1:1）。
  - **不要用 `opacity` 调文字灰度**（如 `color:#000; opacity:.5`），会同时稀释抗锯齿后的对比度；用实色。
  - 玻璃上的文字必须是**实色深墨**（浅色玻璃）或**实色白**（深色玻璃），不能是半透明；最坏情况是玻璃后正好滚动到深色/彩色内容时，对比度会崩。
  - 禁用态也要可读（不必达到 4.5:1，但不能“看不清”）；错误信息用文字 + 图标/边框，不只靠颜色。
- 字体：英文标题可用 Instrument Serif（只用于单词/大标题，避免正文衬线）；UI 用 Inter；**中文用系统字体**（PingFang SC / Noto Sans SC / 系统 sans），不要为了中文再打包一套几 MB 的 webfont。字号：正文 15–16px、行高 1.6–1.75；音标 13–14px 但要保证对比度；释义行距大于 1.5。
- 字重层级：单词 400–500、大标题 500、正文 400、按钮 500–600、辅助说明 400；不要靠“极浅的灰”来分层次。
- 文本放大/系统字号：不要写死 `overflow: hidden` 截断释义；支持 200% 缩放不丢内容（WCAG 1.4.4/1.4.10）。`viewport` 不加 `maximum-scale=1`、`user-scalable=no`。

### 3.4 可访问性与交互

- **触控目标**：≥44×44 CSS px（Apple HIG 建议），最低不得小于 WCAG 2.5.8 的 24×24；相邻按钮间距 ≥8px。翻卡、认识/不认识、朗读、AI 按钮、关闭、发送都要量。
- **语义**：翻卡用真实 `<button>`（或 `role="button"` + 键盘处理）；词条标题用 heading 且有层级；导航用 `<nav>`；当前项 `aria-current="page"`。
- **翻面卡片**：不要只靠 `:hover`；点击/回车/空格均可翻转；状态用 `aria-pressed` 或文字变化；不要用 CSS 3D 动画把屏幕阅读器内容藏起来（隐藏的面应 `aria-hidden` 或仅视觉翻转）。
- **AI 面板**：
  - 模态用 `role="dialog" aria-modal="true" aria-labelledby`；打开时焦点进入、背景 `inert`/滚动锁、Esc 关闭、关闭后焦点回到触发按钮。
  - 流式输出用 `aria-live="polite"`；**不要每个 token 都触发一次播报**（用节流/只在段落完成时更新 aria-live 区域）；提供“停止生成”按钮；结束时把最终文本完整放入 DOM。
  - 错误用 `role="alert"` 或可聚焦的错误区；不要只在屏幕上闪一个 Toast。
- **键盘**：Tab 顺序合理，`:focus-visible` 有 2px 实色 outline + 2px offset（玻璃上也要可见）；Esc 关闭弹层；快捷键（空格/数字）不要劫持输入框里的按键。
- **动效**：翻转/面板/胶囊用 200–360ms 缓动；`prefers-reduced-motion: reduce` 时移除位移动画与自动过渡；不要有自动播放的装饰动画。
- **屏幕阅读器**：图标按钮有 `aria-label`（如“朗读 abandon”“打开 AI 助手”）；纯装饰图标 `aria-hidden="true"`；音标/中文释义读法尽量自然（“英 /…/ 美 /…/”或用可读标签）。
- **表单**：API key 输入 `type="password"`，`autocomplete="off"`，有 label 与说明“仅发送到本机服务端保存/使用，不写入浏览器存储”；显示/隐藏切换按钮有 `aria-pressed`。不要把 key 存 `localStorage` 后在页面上回显。
- **图片**：`alt` 有意义；纯装饰 `alt=""`。
- **语言**：`<html lang="zh-CN">`。

### 3.5 性能（PWA 实际体感）

- 首屏：无阻塞第三方脚本/CDN；字体子集/`font-display: swap`；`view-source` 检查无 `sourceMappingURL` 泄露或巨大 bundle。
- 卡片列表/词库：5000+ 词不要一次渲染；虚拟列表或分页；按需加载单本 JSON（DATA_CONTRACT 的设计已如此）。
- 玻璃 + 滚动：底部栏/顶部栏固定层各自一个 `backdrop-filter`；滚动容器的 `-webkit-overflow-scrolling: touch`（现代 iOS 默认）；避免在滚动事件里同步读写布局。
- PWA：manifest（name、short_name、icons 192/512、`display: standalone`、`theme_color`、`background_color`、`start_url`）；Service Worker 至少缓存 app shell；注意**数据更新与 SW 缓存版本**（旧词库卡住、离线白屏是高发 bug）。没有 HTTPS 时 SW 不工作（本机 127.0.0.1 可用）。
- Lighthouse（移动）目标：性能 ≥85、可访问性 ≥95、最佳实践 ≥90；不达标要能解释（如本机 proxy 环境导致）。

### 3.6 视觉验收的“不要”

- 不要把每个卡片都做成毛玻璃（层级消失、性能差）；不要把整页背景做成动态模糊；不要为了“iOS 感”复制 Apple 的“液态玻璃”折射/高光效果或任何商业 App 的插画、图标、文案。
- 不要用彩色渐变、emoji 堆叠、玻璃质感阴影过重来冒充“高级感”；黑白极简的质感来自留白、栅格、字体与边缘细节。
- 不要满屏“极细极浅”的字来显得高级。

### 3.6 文案密度（用户新增偏好：文字尽量少；不要不必要的文案；按钮不需要文字说明）

- 默认态一屏只保留“必须让人做决定/知道状态”的字：标题、词、释义、主操作。**功能说明、设计宣言、英文 kicker/eyebrow、版本旁的口号、按钮下的副文案**都属于可删项，除非它消除的是真实歧义（例如“精选”的规则、无 key 时如何启用 AI、错误原因）。
- 一个按钮只承载一个动作：按钮里的标题即可；不要“标题 + 一句解释 + 右箭头”的三层堆叠。需要解释的规则放到可展开的“说明/关于”里，而不是常驻按钮下方。
- 同一事实只说一次：例如“当前词书/范围/顺序”在首页、设置、词书页都重复完整句子时，保留一处最接近操作的位置即可。不要 footer 再重复 slogan。
- 装饰性英文（`PROFILE` / `DAILY RHYTHM` / `LEGAL & SOURCES`）在极小字号 + 低对比度下既占位又添噪音；黑白极简可以不靠它们。
- **验收方式**：`qa/copy-audit.mjs` 输出每屏总字符数、≥12 字的说明块、带副文案的按钮、长按钮名、重复字符串；`qa/REPORT.md` 按 route 列出“建议删减”清单，由 lead 决定保留哪些。此项是偏好/设计质量，不阻断功能。
- 例外（必须保留）：许可/来源/无担保、AI 仅供参考、API key 只在服务端、错误与恢复指引、空态下一步。这些是合规或可用性信息，不属于冗余文案。

---

## 4. 本机 Playwright / Chromium 环境核查

> 我方 bash 被拒，以下为**静态核查**；真实启动需 lead 运行 `node qa/env-probe.mjs` 确认（命令与期望输出见 §4.3）。

### 4.1 已确认可用的事实

| 项 | 结果 | 依据 |
|---|---|---|
| Node | 任务说明为 Node 24；**尚未由我实测** | 用户任务描述；lead 可跑 `node -v` |
| Chromium 缓存 | 存在：`/root/.cache/ms-playwright/chromium-1255/chrome-linux-arm64/chrome`（完整版）与 `chromium_headless_shell-1255/chrome-headless-shell-linux-arm64/chrome-headless-shell` | 本地 glob；文件存在 |
| 版本匹配 | `chromium` revision **1255** ↔ Chrome **159.0.8154.6**；已有 `playwright-core@1.65.1` 的 `browsers.json` 正好是 1255 | `/root/workspace/werewolf-ai/node_modules/playwright-core/browsers.json` |
| 可复用 playwright | `/root/workspace/werewolf-ai/node_modules/playwright-core`（1.65.1）；另有 `/root/workspace/软著项目/02_App源码/node_modules/playwright-core`（1.65.1） | 读取 package.json |
| axe-core | `/root/workspace/nextchat/node_modules/axe-core`（4.6.3，MPL-2.0） | 读取 package.json |
| moci 依赖 | 目前 `package.json` **没有** playwright；`node_modules` 已装 express/react 等 | 读取 |
| qwerty 自身 | devDependencies 也用 `@playwright/test ^1.65.1` | qwerty package.json |

**结论**：不必给 moci 安装新依赖。`qa/` 脚本按以下顺序解析：`qa/node_modules/playwright-core` → 共享的 `werewolf-ai` → `软著项目`；浏览器用缓存绝对路径。若 lead 更希望隔离，可在 `qa/` 下 `npm i playwright-core@1.65.1`（不写进 moci `package.json`）。axe-core 4.6.3 版本较老（2023），能查大部分结构性问题；对比度在玻璃/渐变上可能返回 `incomplete`，需人工截屏复核（我会在 REPORT 中说明）。

### 4.2 已知限制

- **qa-guardian 无 shell**：三次 bash 均被拒（workspace-write 无沙箱后端；danger-full-access 被审批层拒绝）。因此“环境已装”仅为文件级确认，**没有实测启动过 Chromium**。这不是“环境不可用”的证据；请 lead 跑一次 probe。
- Android proot 下 Chromium 可能需要 `--no-sandbox`、`--disable-dev-shm-usage`；脚本已带。GPU/backdrop-filter 在无 GPU 环境可能走软件合成，截图能看布局与对比度，但**动画流畅度、真实 iOS Safari 的玻璃观感必须以真机/桌面 Safari 复核**（QA 报告里会注明“headless 截图 ≠ 真机”）。
- 无法在本机验证 iOS Safari 的 `-webkit-backdrop-filter` 表现；只能验 Chromium + 静态检查前缀。

### 4.3 运行顺序与期望输出

```bash
cd /root/workspace/moci
node -v                               # 期望 v24.x
node qa/env-probe.mjs                 # 期望：打印 chromium version / backdrop-filter 支持 / 生成 qa/artifacts/env-probe.png；若目标 URL 已启动则打印 HTTP 状态与标题
node qa/verify-data.mjs               # 数据契约独立校验（app 数据产出后）；期望 exit 0 + 每本汇总
node qa/ui-audit.mjs                  # 需先启动应用（见下）；截图 + axe + 溢出/目标尺寸
```

启动应用（二选一，取决于 lead 的 `scripts/dev.mjs` / 服务端口）：

```bash
# A. 生产构建后由 server 提供（推荐，最接近部署）
npm run build && npm start
# B. 开发服务器（若 server 端口与 vite 代理配置不同，请按实际改 MOCI_URL）
npm run dev
```

`qa/*.mjs` 支持 `MOCI_URL`（默认 `http://127.0.0.1:4173`）与 `MOCI_CHROMIUM`；具体见 `qa/README.md`。**先跑 env-probe**：即使 app 没起，也应成功打印 Chromium 信息并截图 `env-probe.png`。

### 4.4 其他验收工具（按需）

- 构建/类型/单测：`npm run build`、`npm test`、`npm run validate:data`、`npm run test:api`（由 lead/数据成员执行，我审阅结果）。
- API 测试：`qa/api-check.mjs`（待服务端就绪后我补全；先确认路由与 mock 方式）。
- 截图：每个视口 + 每个关键状态存 `qa/artifacts/`；PNG 命名 `<viewport>-<route>-<state>.png`；报告引用相对路径。
- 真机/桌面 Safari：如条件允许，lead 在 PC 上开一次 390×844 的 Safari 响应式模式复核玻璃与字体；没有就如实标注“未验证 Safari”。

---

## 5. 后续 QA 方案（应用可运行后执行）

### 5.1 环境与视口

- **手机主视口**：390×844，DPR 3，触摸；代表 iPhone 14/15 尺寸。
- **桌面主视口**：1440×900，DPR 1，鼠标 + 键盘焦点。
- **回归视口**：360×800（常见 Android）、320×568（WCAG 1.4.10 reflow 下限，不得横向滚动）、844×390 横屏（可选）。
- 浏览器：Chromium headless（本机）。**Safari/WebKit 无法覆盖**——报告中明确说明；若 lead 能装 WebKit 或有一台 Mac，再补。
- 每个视口都输出：首屏截图、关键状态截图、`qa/artifacts/*.json` 原始检测数据。

### 5.2 关键路径（拿到 UI 后补 `qa/flow.mjs` 使用真实选择器）

1. **首屏/词书选择**：5 本顺序（高考、四级、六级、考研、雅思）；每本显示 named counts（精选/全部）；可进入词书。
2. **词书详情 / 学习设置**：
   - 精选 ↔ 全部 切换后词数、实际首词/末词变化正确（例：全部 > 精选）。
   - 正序：首词应为 A 开头（按 `w.toLowerCase()` 升序），末词 Z 附近；抽样验证相邻顺序。
   - 乱序：刷新/重进后**同一种子结果稳定**（或明确“每次不同”），且集合与所选模式一致；不丢词不重复。
   - 频率：首词应是高频词（freq 最小），相邻 freq 单调不降；切换后显示顺序变化。
   - 三种排序 × 两种词池共 6 种组合都点一遍，核对 `localStorage`/URL 状态与 UI 一致。
3. **学习卡**：
   - 显示单词/音标/释义（未翻面时释义是否隐藏？按设计）；翻面交互（点击、键盘）。
   - “认识/不认识/下一词”按钮真实推进并记录进度；刷新后进度保留（或按设计重置）。
   - 朗读按钮（如用 SpeechSynthesis）：点按不报错、有可访问名称；不支持时给出提示而不是静默。
   - 到达末尾：完成态/重学/返回的出口；不能卡死。
4. **AI 助手**（重点）：
   - **无 key**：可打开面板，说明清楚如何配置；不能出现“假死按钮”；不泄露任何错误堆栈；基础释义仍可用。无 key 时是否仍发送请求？（不应发送或应返回明确 503/402 类 JSON 并友好显示。）
   - **有 key**：使用**假 key/mock 上游**跑通（见 §5.4）；流式逐字出现、可停止、完成后完整可读；重新打开对同一词可再次请求；无重复请求风暴。
   - 翻译/解释覆盖任意词（抽 3 个：简单词、长词、带撇号/连字符词），输出格式正确（Markdown 不破版、无原始 HTML 注入）。
   - **异常**：401（坏 key）、429（限流）、500、超时、断网、上游非流式中断、空响应、超长响应（面板可滚动不撑破布局）。错误文案要能指导用户下一步，不是“出错了”。
   - 关闭/返回时中止请求（AbortController）；不留下悬挂 loading。
   - 连续点按/并发请求行为合理（禁用按钮或排队；不能乱序覆盖）。
5. **设置**：输入 key（password 类型、有 label、不写入 localStorage/不显示在 DOM 文本/网络响应 body）；保存后仅服务端持有；清除后回到“无 key”态；刷新后状态正确。设置页可见“关于/许可/数据来源”。
6. **PWA**：manifest 可访问且字段齐全；Service Worker 注册成功；离线重载（可选：`context.setOffline(true)`）不白屏（至少 app shell 可看，或给出离线提示）；数据更新后不穿越缓存脏数据。
7. **错误/空态**：直接访问不存在路由（404 不白屏）；数据文件缺失/加载失败时显示可恢复错误；慢网（3G/丢包）loading 不卡；无 JS 不要求可用，但 `<noscript>` 提示更佳。
8. **可访问性/键盘**：Tab 走查所有交互；focus 可见；弹层焦点管理；仅键盘完成一次学习 + 打开/关闭 AI；屏幕阅读器名称抽查（用可访问性树/axe 辅助）。

### 5.3 数据校验点（独立于数据组自测）

`qa/verify-data.mjs` 按 `docs/DATA_CONTRACT.md` 独立实现，不 import 数据管线代码。检查：

- **清单**：`books.json` 存在、5 本顺序固定、字段齐全（id/name/fullName/englishName/code/tagline/description/counts/selectedLabel/selectedRule/sources）；`counts.selected ≤ counts.all`；`selected ≥ 800`；`all > 1000`；`sources` 非空且含 qwerty 文件名/URL；`selectedRule` 非空且不是“高频”两字糊弄（至少 12 字并包含规则要素）；`frequencySource` 若声明则检查 URL/license 非空。
- **每本**：
  - `words` 长度 === `counts.all`；`core=true` 数量 === `counts.selected`；`core` 必为布尔。
  - `w`：非空、无首尾空白、无换行/控制字符、`w.toLowerCase()` 唯一；**重复（含大小写重复）直接报错**。
  - `tr`：数组 ≥1、每项非空字符串、无 HTML 标签/脚本/`javascript:`；重复释义可接受但报告。`uk`/`us`：字符串；空值计数（契约允许缺省，但数据质量目标为非空；报告缺失率，>10% 标 warning；若 `tr` 空则 FAIL）。
  - `freq`：整数 ≥1，全部存在。
  - 排序：按 `w.toLowerCase()` 严格 A→Z（默认字符串比较）；乱序/频率是前端行为，文件必须保持正序。
  - 文件大小：<1.6MB（warning if over；同时给出 gzip 后大小）；无 BOM。
  - 总去重数（跨书）约 1 万上下；报告各书交集/并集（信息项，不强行判错）。
- **跨书一致性**：`books.json.counts` 与文件实际匹配；`selected` 子集关系；每本至少 1 条 `core`；所有 `core` 词在“全部”里存在。
- **语义抽查（人工）**：从精选/全部各抽 5 词，核对释义是否串行/错位（上游 `trans` 是多行义项，必须逐条对应）；抽查 A/Z 边界、`AD`/`ad`、`resume` 重复、“arise arose arisen” 等脏数据是否被正确清洗；这需要 `docs/DATA.md` 说明策略。
- **来源一致性**：`books.json.sources[].file` 必须对应实际参与生成的 qwerty 文件；若用了候选里未在 contract 的文件，报告出来（合规风险，见 §2.2）。

### 5.4 AI 测试策略（绝不使用真实 API key）

- **无 key**：应用不应发起上游请求；服务端应返回结构化错误（JSON，带用户可读 `message`，不含堆栈/env）。若配置了本地 mock（如 `AI_BASE_URL`/`OPENAI_BASE_URL` 可指向 mock），用 mock 返回 503/401 验证 UI。
- **有 key**：优先使用**本地 mock 上游**。如果服务端只支持 `AI_API_KEY` 真实上游，则使用一个**格式合法但无效的假 key**验证 401 路径，不进行真实计费请求；**不要**读取或写入任何真实 key。若 lead 提供了测试 key，只允许在一次性环境变量中注入，不写进仓库、不打印、不截图。
- **流式**：mock 上游按 SSE 分块；断言：
  - `Content-Type: text/event-stream`（或实际协议），`Cache-Control: no-cache`，无缓冲整包返回（curl -N 观察首字节时间与分块）。
  - 客户端 UI 在 0.5–2s 内出现部分文本（不是等全部完成才显示）；有停止按钮且停止后不再追加；断流时保留已生成内容并提示“生成中断”。
  - 错误发生在流中途（已发部分 chunk 后断开）时，UI 不无限 loading。
- **安全**：网络面板检查 key 不进入前端 bundle/请求 URL/响应体/console；服务端日志不打印 key；`/api` 不返回 `Authorization` 头；CORS 不开放 `*` 给任意源（同源部署可不开 CORS）；请求体大小限制；输入为词库词条（不是任意 prompt 注入面），但仍检查前端把 AI 输出当 Markdown 渲染时是否转义 HTML/`javascript:` 链接（react-markdown 默认不渲染 raw HTML，需验证配置）。
- **限流/成本**：同一词重复请求是否缓存/去重；有无每分钟限流；max_tokens/超时设置；流式断开是否取消上游。

### 5.5 异常、稳定性与可访问性清单

- 控制台：0 个未捕获错误/警告（允许的第三方 warning 要记录）；网络：无 4xx/5xx（预期错误用例除外）；无失败资源（字体、图标、数据）。
- 刷新/深链/后退：直接打开学习页/设置页/关于页不崩；刷新后状态合理；浏览器后退不丢弹层状态或卡死。
- 移动键盘：AI 输入框在键盘弹出时可见；iOS 安全区；底部栏不遮内容；双击缩放不干扰（不全局禁 `user-select` 除非必要）。
- 长内容：AI 长回答、超长词条、长错误信息不撑破卡片/不横向滚动。
- **文案密度**（用户偏好）：`qa/copy-audit.mjs` 逐屏统计长说明块、按钮副文案、长按钮名、重复文案；报告给出精简清单。验收时确认没有常驻的“设计宣言/口号/按钮说明”，必需的许可、错误、AI 声明除外。
- 可访问性自动检查（axe-core）：critical/serious 必须列明并复核；color-contrast 为 incomplete 时人工以截图 + 计算复核。
- 目标尺寸扫描：可见交互元素 <24px 记 bug；24–44 记 warning。
- 减动效：`prefers-reduced-motion: reduce` 下无位移动画；减透明：`prefers-reduced-transparency: reduce` 下玻璃变实底（若未实现，审阅意见）。
- 200% 缩放 / 320px：不横向滚动、不截断关键内容（WCAG 1.4.4/1.4.10）。

### 5.6 证据与报告格式（`qa/REPORT.md`，QA 阶段产出）

每条 finding 结构：

```
### [S1] 标题
- 视口/环境：390×844 Chromium 159 headless，URL /...
- 步骤：1… 2… 3…
- 期望：…
- 实际：…（引用截图 qa/artifacts/xxx.png）
- 影响：…
- 证据：console/network 摘要、DOM 片段或 axe 结果
- 建议：…
```

严重级别：**S1** 阻断（关键路径不可用/数据错误/安全泄露）；**S2** 严重（明显视觉或文案错误、主要功能受影响、可访问性硬伤）；**S3** 一般（次要布局/文案/体验）；**S4** 建议。报告必须同时包含“已验证通过”的清单与“未验证/受限”的清单（Safari、真机性能等），避免只报喜或只报忧。

### 5.7 验收门（Definition of Done）

- `npm run build` 成功；`npm test`、`npm run validate:data`、`npm run test:api` 通过（若这些脚本存在）。
- 5 本书 × 精选/全部 × 正序/乱序/频率 = 30 种组合状态可从 UI 到达且行为一致；词数、排序、集合与数据一致。
- AI：无 key 状态清楚且不崩；有 key（mock）流式可用；至少 4 类异常有友好提示；key 不出现在客户端。
- 390×844 与 1440×900 无横向滚动；320px 无横向滚动；底部安全区/悬浮栏不遮内容。
- axe critical/serious = 0（或有明确豁免理由）；目标尺寸、焦点可见、reduced-motion/reduced-transparency 达标或已记录。
- 许可/署名：LICENSE、THIRD_PARTY_NOTICES、关于页、数据来源、源码链接齐备。
- 截图证据覆盖首屏、词书列表/详情、学习卡（正/反面）、AI（无 key/有 key 流式/错误）、设置、关于、移动+桌面。

---

## 6. 风险与待确认（截至写作时）

| # | 事项 | 级别 | 负责/建议 |
|---|---|---|---|
| 1 | 词库底稿为爬取的商业词书，无明确内容许可 | **高（公开运营时）** | lead 决定路线；NOTICES 如实披露；长期换 ECDICT/自写释义 |
| 2 | 数据组候选含更多商业词书（XDF/刘洪波/王陆/红宝书等） | 中-高 | 建议只用 contract 的 5 个基础文件；如扩表，source 逐条披露 |
| 3 | 上游脏数据（`resume` 重复、`AD/ad`、变形/短语、空音标） | 中 | 数据组清洗策略 + 我的独立校验 + 人工抽查 |
| 4 | 根 LICENSE / NOTICES / 关于页 / 源码 URL 尚未落盘 | 中 | lead 在收尾前补齐；我可提供文本 |
| 5 | 我无 shell，无法亲自启动浏览器/跑脚本 | 流程风险 | lead 代跑 `qa/env-probe.mjs` 等并回传输出/截图 |
| 6 | 仅 Chromium headless，无法验 Safari/iOS 玻璃与性能 | 验收盲区 | 报告明确标注；如可能由 lead 在 PC Safari 复核一次 |
| 7 | 词频源尚未确定（受数据组进度影响） | 中 | 优先 ECDICT（MIT）；若 wordfreq/FrequencyWords，补 CC BY-SA 署名 |
| 8 | 暂未看到 `src/`、`server/`、应用路由/选择器 | 待定 | 应用可跑后我补 `qa/flow.mjs`、`qa/api-check.mjs` 并执行完整验收 |

---

## 7. 参考资料

- Qwerty Learner 仓库与 README：https://github.com/RealKai42/qwerty-learner（词库来源、功能、许可徽章）
- Qwerty Learner LICENSE（GPL-3.0）：https://github.com/RealKai42/qwerty-learner/blob/master/LICENSE
- kajweb/dict（“Crawl from ‘X 道背单词(app)’”、词书列表、下架声明）：https://github.com/kajweb/dict
- Lexa · 拾词（MIT 代码；VOA/AWL/ECDICT 词源）：https://github.com/peterzhang0216/lexa
- Memorize-words（未找到 LICENSE）：https://github.com/Joppi-spn/Memorize-words
- Anki LICENSE（AGPL-3.0-or-later）：https://github.com/ankitects/anki/blob/main/LICENSE
- ECDICT（MIT；BNC/当代词频；考试标签）：https://github.com/skywind3000/ECDICT
- wordfreq（代码 Apache-2.0 / 数据 CC BY-SA 4.0；README 明确不鼓励转 CSV）：https://github.com/rspeer/wordfreq
- FrequencyWords（代码 MIT / 内容 CC BY-SA 4.0）：https://github.com/hermitdave/FrequencyWords
- Creative Commons 兼容许可（BY-SA 4.0 → GPLv3 单向兼容）：https://creativecommons.org/share-your-work/licensing-considerations/compatible-licenses/
- Apple HIG Materials（Liquid Glass 仅用于控制/导航层、不要用在内容层、减少透明度设置等）：https://developer.apple.com/design/human-interface-guidelines/materials
- WCAG 2.2：https://www.w3.org/TR/WCAG22/
- `prefers-reduced-transparency`（MDN）：https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-transparency
