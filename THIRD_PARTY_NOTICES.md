# 第三方与数据来源声明

> 本文件与仓库根目录 `LICENSE`（GPL-3.0-or-later）共同构成墨词的许可与署名声明。
> 内容依据 2026-12-19 的实际数据与依赖整理；若后续增删来源，请同步更新。
> 这些内容是署名与合规披露，不构成法律意见。

墨词 Moci（下称“本项目”）不是 Qwerty Learner 的官方版本，也未获得其作者、新东方、有道、王陆、刘洪波或任何词书出版方的官方关联、赞助或背书。
本项目源代码以 **GPL-3.0-or-later** 发布，完整条款见仓库根目录 `LICENSE`。以下第三方内容的权利归各自权利人所有。

---

## 1. 词库数据

### 1.1 Qwerty Learner

- 项目：Qwerty Learner — https://github.com/RealKai42/qwerty-learner
- 许可：GNU General Public License v3.0（https://www.gnu.org/licenses/gpl-3.0.html）
- 使用版本：固定提交 `06dcad0c3dfc25e709dfe0413483c03d4277f8da`
- 使用文件（`public/dicts/` 下）：
  - `GaoKao_3500.json`、`GaoKaoZhenTiHeXinGaoPin.json`、`gaokao-yuedu-gaopin.json`
  - `CET4_T.json`、`CET6_T.json`、`KaoYan_3_T.json`
  - `IELTS_3_T.json`、`IELTSVocabularyBible.json`、`IELTSKingLu807.json`、`IELTSLiuHongbo538.json`
- 我们的修改：将 `name/trans/usphone/ukphone` 映射为 `w/tr/uk/us`；按小写去重并合并释义；过滤短语与词性缩写；按公开规则标记 `core`（精选）；补充 `freq`（来源见 §1.3）；按 `w.toLowerCase()` 排序；合并各书“全部”词池。
- 我们**未复制** Qwerty Learner 的源代码、组件、样式、Logo、图标或发音资源。

### 1.2 词库底稿：kajweb/dict 与原始词书

- 项目：kajweb/dict — https://github.com/kajweb/dict
- Qwerty Learner 的 README 说明其“字典数据来自于 kajweb/dict，项目爬取了常见的字典”。
- kajweb/dict 的 README 说明其数据 **“Crawl from ‘X 道背单词(app)’”**，即抓取自有道背单词应用；其词书列表包含“新东方四级词汇”“新东方考研词汇”“王陆雅思王听力语料库”等商业出版/课程内容；该仓库**未声明**对词库内容的开放许可，并附有“若侵犯权益请联系下架”的声明。
- 本项目“雅思”的全部词池额外并入了：**《雅思词汇真经》**（`IELTSVocabularyBible.json`）、**刘洪波雅思 538 考点词**（`IELTSLiuHongbo538.json`）、**王陆 807 雅思听力词汇**（`IELTSKingLu807.json`）；“高考”的全部词池额外并入了 **高考历年真题核心高频**（`GaoKaoZhenTiHeXinGaoPin.json`）与 **高考英语阅读高频词汇**（`gaokao-yuedu-gaopin.json`）。
- **权利提示**：相关释义、音标、词表编排的著作权可能属于原出版方/平台。Qwerty Learner 的 GPL-3.0 只能许可其作者有权许可的部分，不能替代原权利人的授权。本项目在保留出处的前提下按现状使用；**如权利人认为不宜使用，请通过项目 Issue 联系我们，核实后我们会移除相关内容并重建数据**。
- 长期公开运营建议：改用考试大纲/官方课标词表 + ECDICT（MIT）或自写释义，并替换词频来源；但这超出本轮范围。

### 1.3 词频：wordfreq

- 项目：wordfreq — https://github.com/rspeer/wordfreq （作者 Robyn Speer）
- 版本：3.1.1，英语 `best` 词表（Zipf 全量排名）
- 许可：**代码 Apache-2.0；数据 CC BY-SA 4.0**（https://creativecommons.org/licenses/by-sa/4.0/）
- 我们的修改：读取英语词的 Zipf 频率，转换为整数排名/序号写入 `freq` 字段（数值越小越高频），用于“频率”排序与精选补齐；未再分发 wordfreq 的原始数据文件。
- 署名与来源（wordfreq 的 LICENSE 要求保留）：wordfreq 的数据来自 Wikipedia、OPUS OpenSubtitles 2018、NewsCrawl、Google Books Ngrams、OSCAR、Twitter、Reddit 及 SUBTLEX 词表等；其中 Google Books Ngrams 的使用条款建议致谢并链接 https://books.google.com/ngrams ；SUBTLEX 数据（Brysbaert 等）要求致谢且明确其可自由获取；OpenSubtitles 数据需署名。完整说明见 wordfreq README 的 “License” 与 “Sources”。
- 引用：Robyn Speer. (2022). *rspeer/wordfreq: v3.0* (v3.0.2). Zenodo. https://doi.org/10.5281/zenodo.7199437
- 注意：wordfreq README 不鼓励把数据转换成 CSV 等“剪掉署名”的形式再分发；本项目把派生排名写入 JSON，应确保本声明与许可链接随数据/产品一起分发。CC BY-SA 4.0 与 GPLv3 为单向兼容（CC 官方：https://creativecommons.org/share-your-work/licensing-considerations/compatible-licenses/）。

---

## 2. 应用壳、Android 与工具链

- **Capacitor 7.6.11** — MIT License — © Ionic / Capacitor contributors — https://capacitorjs.com/ 。Android 工程由 Capacitor 模板生成并改造（Kotlin `MainActivity`、图标、启动屏、清单与 Gradle 配置）。Capacitor 的 Android 依赖（AndroidX、Kotlin stdlib 等）保留各自许可，随 Gradle 依赖分发。
- **Node.js / Express / compression / dotenv / React / React Router / react-markdown / remark-gfm / Vite / TypeScript / Capacitor CLI** 等 npm 依赖保留各自许可，详见 `package-lock.json` 与各包 LICENSE。
- **墨词** 的图标、启动屏、CSS 封面与界面设计由本项目制作；图标中的轨道圆点为原创元素。
- 评估过但**未直接复制代码**的 Kotlin/Compose 同类项目：[english__app](https://github.com/GuGuGuGun/english__app)（Apache-2.0）；仅作为技术选型调研与备选基础记录。

## 3. 字体与图标

- **Inter**（@fontsource-variable/inter）— SIL Open Font License 1.1 — © The Inter Project Authors — https://rsms.me/inter/
- **Instrument Serif**（@fontsource/instrument-serif）— SIL Open Font License 1.1 — © Instrument — https://instrument.com/
- **Lucide**（lucide-react）— ISC License — © Lucide Contributors — https://lucide.dev/
- 其余 npm 依赖（React、ReactDOM、React Router、Express 等）各自保留其 MIT/ISC 等许可，随 `node_modules` 分发。

## 4. 发音

- 本项目**不**调用有道词典发音接口，也**不**转发/缓存第三方发音音频。
- 若应用内使用朗读，则使用浏览器/设备自带的 `speechSynthesis` 在用户设备本地合成；不同设备的音色与可用性由系统决定。（如最终版本未启用朗读，请保留或删除本段。）

## 5. AI 功能

- AI 讲解由用户在**服务端**配置的任意 OpenAI 兼容 Chat Completions 服务提供（默认示例为 DeepSeek；也可配置其他服务）。
- API Key 仅保存在服务端环境变量中，不进入浏览器、不写入本仓库；前端只请求同源 `/api/ai/*`。
- AI 生成内容由第三方模型产生，**仅供参考**，可能存在错误、过时或不准确之处；请以权威词典、教材和考试大纲为准。本项目不对 AI 输出的准确性作任何保证。

## 6. 免责声明与许可摘要

本项目按“现状”提供，不附带任何明示或默示担保（包括但不限于适销性、特定用途适用性与不侵权）。完整条款以 `LICENSE`（GPL-3.0-or-later）为准。
本项目名称、界面与自写代码的版权归其贡献者所有；第三方词库、词频、字体、图标与 AI 服务分别适用其各自许可。
