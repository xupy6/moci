# 墨词 Moci

> 把单词，慢慢记成自己的。

[![CI](https://github.com/xupy6/moci/actions/workflows/ci.yml/badge.svg)](https://github.com/xupy6/moci/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/xupy6/moci?include_prereleases&label=release)](https://github.com/xupy6/moci/releases)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-black)](LICENSE)

暖纸为底、墨色为字，少量陶土色点睛；带一点 iOS 悬浮玻璃感的背单词 App（Android APK / 可安装 PWA）。覆盖 **高考 / 四级 / 六级 / 考研 / 雅思**；每本词书都有 **精选 / 全部** × **正序 / 乱序 / 频率**；每个单词都能打开 **AI 助教**，回答里的任意英文词还能继续点。

<p align="center">
  <img src="docs/screenshots/home-mobile.png" width="23%" alt="首页" />
  <img src="docs/screenshots/library-mobile.png" width="23%" alt="词库" />
  <img src="docs/screenshots/study-revealed-mobile.png" width="23%" alt="学习卡" />
  <img src="docs/screenshots/ai-mobile.png" width="23%" alt="AI 助教" />
</p>

> 截图使用真实构建 + 种子进度；AI 面板截图由本地测试桩生成，用于验证流式 / 点词交互，真实内容取决于服务端配置的模型。

## 现在能做什么

- 五本考试词书：高考 4,196（精选 1,500）、四级 5,063（精选 2,607）、六级 6,193（精选 2,345）、考研 6,572（精选 3,725）、雅思 6,216（精选 3,555）。
- 两种词池 × 三种顺序；乱序有固定种子，刷新后顺序不丢。
- 完整学习闭环：选词书 → 设置范围/顺序 → 卡片学习（不认识/模糊/认识）→ 间隔复习 → 每日目标 + 连续天数 + 周活动。
- 每个词、包括词表里的每一行都有 AI 入口；AI 回答中的英文单词可点击，继续追问并可返回上一词。
- 离线可用：词书本地缓存，学习进度在 `localStorage`；账号登录与云同步留好了接口和路线图。
- PWA：可“安装到主屏幕”，独立窗口运行；深浅色主题、减弱透明、减少动态效果、高对比度都做了回落。
- 暖纸 + 墨色 + 陶土色 accent；五本词书各有自己的暖色封面（朱砂 / 赭石 / 可可 / 墨 / 橄榄）；Inter + Instrument Serif + 中文系统字体；字体自托管，不热链。
- 深浅色主题；减弱透明、减少动态效果、高对比度均有回落；`ui-audit` 18 场景 0 错误 0 警告。

## 快速开始

要求：Node.js ≥ 20.19（推荐 22/24），npm。

```bash
cd moci
npm install

# 开发：Vite 5173 + API 8787（/api 自动代理）
npm run dev

# 生产：构建并由 Node 托管（推荐给手机浏览器/PWA）
npm run build
npm start          # http://127.0.0.1:8787
```

手机浏览器打开 `http://127.0.0.1:8787` → 菜单「安装应用 / 添加到主屏幕」。默认只监听本机 `127.0.0.1`；要局域网访问可设 `HOST=0.0.0.0`，但请先看下文安全提示。

### 启用 AI（服务端 Key）

```bash
cp .env.example .env
# 编辑 .env：
# AI_API_KEY=sk-...
# AI_BASE_URL=https://api.deepseek.com/v1
# AI_MODEL=deepseek-chat
npm run build && npm start
```

- 默认接 DeepSeek；任意 OpenAI 兼容 `/chat/completions` 服务都可以，改 `.env` 即可。
- **Key 只在服务端**：浏览器只请求同源 `/api/ai/word`，不接触 Key；`VITE_*` 里不放任何秘密。
- 没配置 Key 时自动进入「离线词典模式」：查词、背词、复习照常，AI 面板诚实显示状态，不伪造回答。
- 详细原因、SSE 协议、限流/超时/错误映射：见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
- 以后加登录：见同一文档 §6；当前进度是本机访客模式，登录/同步卡片明确标注「即将上线」。

> 安全提醒：本版没有账号和 AI 配额，**不要直接把带 Key 的服务暴露到公网**。公网部署前请先接登录 + 按用户配额 + 反向代理 HTTPS，并把 `HOST` 保持在受控网络。

### Android App（已构建）

- APK：从 [GitHub Releases](https://github.com/xupy6/moci/releases/latest) 下载（v0.1.0，debug 签名，minSdk 23 / target 35；约 6 MB，可离线背词）。
- 本地构建后也可在 `release/Moci-v0.1.0-debug.apk` 找到。
- 安装：把 APK 传到 Android 手机 → 允许「安装未知应用」→ 安装。应用名「墨词」。
- 手机上的 AI：需要**同一台手机**上跑着本项目的服务端（`npm start`，监听 `127.0.0.1:8787`）。APK 内置词库与学习进度不依赖服务端；AI 请求走 `http://127.0.0.1:8787`，服务端已只放行 Capacitor 本地来源的 CORS。
- 如果后端部署在别处，用 `MOCI_NATIVE_API_BASE=https://你的域名 npm run android:apk` 重新打包；公网必须 HTTPS。
- 重新构建：`npm run android:apk`（需要 JDK 21、Android SDK 35、Node 24+；ARM64 会自动使用 `/opt/android-arm64/aapt2`）。细节见 [docs/ANDROID.md](docs/ANDROID.md)。

## 主要页面

| 路由 | 内容 |
| --- | --- |
| `/` | 今日计划、继续学习、连续天数、周活动、当前词书 |
| `/library` | 五本词书 |
| `/library/:id` | 词量（精选/全部）与顺序（正序/乱序/频率）设置 |
| `/library/:id/words` | 全部词表、搜索、每行 AI 入口 |
| `/study` | 学习卡（新词 / 复习）与本次总结 |
| `/review` | 到期复习 |
| `/profile` | 每日目标、自动发音、外观、AI 状态、数据导入导出、安装、许可 |

## 技术栈

- 前端：React 19、TypeScript、Vite 7、React Router 7、react-markdown、lucide-react、vite-plugin-pwa。
- Android：Capacitor 7（跨平台 Android 壳，Kotlin `MainActivity`）+ 打包同一套 Web 资源；Android 工程由 Capacitor 生成并改造。
- 服务端：Node、Express 5、compression、dotenv；流式转发使用 fetch + ReadableStream。
- 数据脚本：Python 3 + wordfreq；数据校验用 Node。
- 测试/验收：`node --test`、独立 QA 工具（Playwright 截图、axe、SSE/限流/安全、数据独立校验）。当前结果：`flow 261/261 PASS`、`ui-audit 18/18 PASS`（axe/WCAG、触控、三视口溢出、reduced-motion/transparency 均通过）、`api-check 47/47 PASS`、`data tests 10/10 PASS`、`validate:data PASS`。

```bash
# QA harness 的浏览器/axe 依赖独立安装（见 qa/README.md；CI 只跑下列前四条）
# cd qa && npm install && npx playwright install chromium
npm test              # 词库数据测试
npm run validate:data # 数据契约校验
npm run test:api      # AI 代理安全与流式测试（无需真实 Key/外网）
node qa/flow.mjs      # 端到端流程 + 截图（只需先 npm run build；自带进程内服务与 mock）
node qa/copy-audit.mjs # 文案密度审计
node qa/demo-shots.mjs # 用演示种子/本地测试桩生成 docs/screenshots
```


## 技术选型与开源基础

- **词库底座**：[Qwerty Learner](https://github.com/RealKai42/qwerty-learner)（GPL-3.0，固定 commit），在此基础上做了 5 本考试词书、精选/全部、频率、人工音标校对与清洗；数据策略见 [docs/DATA.md](docs/DATA.md)。
- **App 底座**：跨平台方案 [Capacitor 7](https://capacitorjs.com/) + 自研 React/TypeScript 界面；APK 与 PWA 共用同一份界面代码。Android 宿主入口是 Kotlin（`android/app/src/main/java/app/moci/MainActivity.kt`）。
- **坦率说明**：这一版不是纯 Kotlin/Compose 原生 UI 重写——按「Kotlin 或跨平台」选择了跨平台路线，Kotlin 承担 Android 宿主，界面层仍是 Web 技术。我们也拉取并验证了 GitHub 上的 Kotlin/Compose 背单词项目 [english__app](https://github.com/GuGuGuGun/english__app) 可在本机构建，但把 5 词书/AI/视觉完整迁过去是另一轮工作；如必须纯原生，可基于本项目已有的数据与 API 继续迁。
- **AI 服务**：Node/Express 代理，Key 只放服务端 `.env`；流式 SSE、限流、超时、输入校验与错误脱敏见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。


## 配色

不是只有黑白：底色是暖纸，字是暖墨，少量陶土色用来标记 AI、进度与当前选择；琥珀 / 锈红 / 橄榄绿只做「模糊 / 不认识 / 认识」的语义反馈。

| 角色 | 浅色 | 深色 | 关键对比度（WCAG） |
| --- | --- | --- | --- |
| 纸 | `#f3ede3` | `#0f0c09` | 墨字 16.7:1 |
| 主强调（陶土） | `#b4532a` | `#d98f61` | 按钮白字 4.73:1（浅）/ 7.13:1（深） |
| 强调文字 | `#96401f` | `#efb68f` | 5.91:1（浅）/ 10.92:1（深） |
| 琥珀（模糊） | `#87561d` | `#e7bb84` | 5.34:1 / 10.99:1 |
| 锈红（不认识） | `#9c3a26` | `#ef9b84` | 5.92:1 / 9.0:1 |
| 词书封面文字 | `#fbf4e9` | 同左 | 朱砂 6.01 / 赭石 5.56 / 可可 7.28 / 橄榄 6.79 |

- 颜色集中在 `src/styles/tokens.css`，暖色点缀在 `src/styles/warm.css`（最后加载，覆盖页面级样式）。
- 词书封面的五种暖色写在 `warm.css` 的 `[data-book-cover]` 上；深色模式保留暖黑纸感，而不是冷灰。
- 对比度按 WCAG 2.1 AA 计算；axe 对玻璃背景的 color-contrast 只能给出 incomplete，因此同时以静态计算 + 截图 + `ui-audit` 为准。

## 词库与许可

- 词库复用自 [Qwerty Learner](https://github.com/RealKai42/qwerty-learner)（GPL-3.0，固定提交 `06dcad0c3dfc25e709dfe0413483c03d4277f8da`），底稿为 [kajweb/dict](https://github.com/kajweb/dict)；我们做了字段映射、去重、筛选、精选标记、词频补充、人工音标校对和清洗。
- 词频来自 [wordfreq](https://github.com/rspeer/wordfreq) 3.1.1（代码 Apache-2.0 / 数据 CC BY-SA 4.0），英语 Zipf 频率被转成整数排名用于「频率」排序。
- 本项目以 **GPL-3.0-or-later** 发布，见 [LICENSE](LICENSE)。完整署名、修改说明、版权风险与可下架通道见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 本项目与 Qwerty Learner、新东方、有道、王陆、刘洪波等均无官方关联；如权利人认为内容不宜使用，请联系移除。
- 词库中包含具名商业词书来源（雅思词库合并了《雅思词汇真经》、刘洪波 538、王陆 807；高考词库合并了真题/阅读高频）。**个人学习使用之外，长期公开运营或商用前建议替换为授权清晰的词表/释义。**
- AI 回答仅供参考，以权威词典和考试大纲为准。

更细的数据策略、来源、计数、频率覆盖与复现方式见 [docs/DATA.md](docs/DATA.md)；开源项目对比与设计调研见 [docs/RESEARCH.md](docs/RESEARCH.md)。

## 目录

```
src/      前端（pages / features / state / lib / styles）
server/   Express API 与 AI 代理
public/   图标、词库 JSON、许可文本
scripts/  dev、数据管线、图标、许可同步、Android 构建
tests/    数据测试
qa/       独立 QA（API/数据/UI/流程/截图/演示桩）
docs/     架构、数据、调研、截图、Android 构建
android/  Capacitor Android 工程（Kotlin 入口）
release/  构建好的 APK（debug）
```

## 路线图

- [ ] 登录与云同步（见 docs/ARCHITECTURE.md §6）
- [ ] AI 配额与按用户用量
- [ ] 词书内容管理、替换授权更清晰的词源
- [ ] 错题本 / 收藏 / 打卡日历
- [ ] 更多考试词书（托福、GRE、专四专八…）
- [x] Android APK（Capacitor 跨平台壳 + Kotlin 入口）
- [ ] 可选：纯 Kotlin/Compose 原生 UI 迁移
- [ ] 上线时部署 AI 后端并接登录/配额

## 许可与致谢

本项目代码以 GPL-3.0-or-later 发布。感谢 Qwerty Learner 社区整理并维护词库，感谢 wordfreq、Inter、Instrument Serif、Lucide 与所有开源依赖的作者。

> 当前版本：**v0.1.0**。界面语言：简体中文。仓库：[xupy6/moci](https://github.com/xupy6/moci) · [Releases](https://github.com/xupy6/moci/releases) · [Issues](https://github.com/xupy6/moci/issues)。
