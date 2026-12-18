# 墨词 Moci · 独立 QA 验收报告

> 审阅者：qa-guardian（独立审阅） · 日期：2026-12-19（北京时间）
> 范围：Web/PWA（`src/`、`server/`、`public/data/`、许可文档）与 Android 构建产物的**证据审阅**；
> 不包含：真实手机、Safari/WebKit、真实 AI Key、真实屏幕阅读器、压力/渗透测试。
> 证据均在共享目录 `qa/artifacts/`（JSON + PNG），可由本报告中的路径直接复查。

---

## 0. 结论

**Web/PWA 验收通过，可以冻结交付。** 关键路径、AI 代理的安全/流式/异常、数据契约、许可署名、PWA 离线、390×844 与 1440×900 两套视口、键盘路径都有自动化证据。

| 项目 | 结果 | 来源 |
|---|---|---|
| 构建（`npm run build`） | 成功（`dist/` 已产出并被最终验收使用） | lead 执行；flow 基于 `dist/` 跑通 |
| 数据测试 / 契约校验 | `npm test` **10/10**；`npm run validate:data` **PASS** | lead 执行 |
| 独立数据审计（不 import 数据管线） | **PASS**，0 error / 13 warning（全部为来源披露）/ 0 空音标 / 0 重复 / 0 未排序；28,240 条、跨书去重 8,286 | `qa/artifacts/data-audit.json` |
| AI 代理 API/安全检查 | **47/47 PASS** | `qa/artifacts/api-check.json`、`/tmp/moci-api-check.log` |
| 端到端关键路径（flow） | **261/261 PASS**，0 hard failure、0 soft failure | `qa/artifacts/flow.json`，29 张截图 |
| 文案密度审计（用户新偏好） | 无 ≥40 字说明块；仅选项副标签/`即将上线`徽标被标记，均为信息性；无实质违规 | `qa/artifacts/copy-audit.json` |
| 通用 UI/可访问性审计（ui-audit） | **PASS**：18 场景，errors=0 / warnings=0 / info=0；axe **0 violations**；无横向溢出；无页面/控制台/网络错误；reduced-motion 运行中动画 0；reduced-transparency 残留 blur **0**；触控目标扫描 0 告警（≥44，含 skip-link/Profile 控件）。首跑曾因扫描器把 `input.sr-only` 误计为 1×1 目标而 FAIL，已修扫描器并复测。`color-contrast` 仍为 axe incomplete（玻璃背景），见 §2.6 | `qa/artifacts/ui-audit.json`（19:29Z 终版）+ 36 张 `<vp>__<route>__*.png` |
| 许可/署名 | GPL-3.0-or-later、LICENSE、THIRD_PARTY_NOTICES、关于与许可页、离线许可文档均存在且被验证 | §5；`flow.json` legal/PWA 项 |
| Android APK | 已构建 `release/Moci-v0.1.0-debug.apk`；**未在真机安装/交互** | lead 证据 + `docs/ANDROID.md` |

**不能说“全绿”的地方**（详细见 §6、§7）：

- Safari/iOS、真机 WebView、真实 AI 服务、真实屏幕阅读器均**未验证**；本机只有 headless Chromium 159。本报告不把 Chromium 结果外推到 Safari。
- 词库含具名商业词书来源（雅思词汇真经、刘洪波 538、王陆 807，以及高考真题/阅读高频文件）；**个人学习之外商用/公开运营前应替换或取得授权**。
- APK 是 debug 签名、明文 HTTP、AI 依赖同机 `127.0.0.1:8787` 后端；**未真机安装**，不应直接对外分发/暴露公网。
- 仍有少量 S4 级内容/体验项：`abortion` 的词性标错（上游继承、DATA.md 已声明不改写）、AI chips 在 390 宽需要横滑、词表释义单行截断、登录与同步（未上线）卡片视觉权重偏高、`color-contrast` 无法用 axe 机器判定（只做了静态计算 + 截图复核）。这些不阻断 Web 冻结。

---

## 1. 环境与交付物

| 项 | 值 |
|---|---|
| 平台 | linux/arm64 |
| Node | v24.22.1 |
| Chromium | 159.0.8154.6（缓存 `~/.cache/ms-playwright/chromium-1255`） |
| Playwright | 1.65.1（复用 `werewolf-ai` 已有包，未写进 moci 依赖） |
| axe-core | 4.6.3（较旧；WCAG 2.2 新规则如 2.5.8 由脚本自扫目标尺寸补足） |
| 浏览器覆盖 | **仅 Chromium headless**；无 WebKit/Safari/Firefox |
| 应用地址 | `npm start` 8787（ui-audit 用 8787）；flow/copy-audit 自带进程内服务，不需要预启动 |
| 真实 AI Key | **全程未使用**；AI 测试为本地 127.0.0.1 mock + 假 key `sk-moci-qa-flow-fake-…`；API 检查用 `sk-moci-qa-fake-…` |
| 交付物 | `dist/`、`release/Moci-v0.1.0-debug.apk`、`docs/{ARCHITECTURE,DATA,ANDROID,RESEARCH}.md`、`README.md`、`LICENSE`、`THIRD_PARTY_NOTICES.md`、`public/legal/*`、`docs/screenshots/*` |

**流程说明（重要）**：本机 qa-guardian 的 bash 被审批层拒绝（workspace 无沙箱后端），**所有脚本由 lead 代跑**；我负责写脚本、独立读产物 JSON/截图、审源代码与 CSS，并据实记录。因此本报告不声称“我亲自执行了命令”，只声称“产物如 §2 所列，且我已直接读取核对”。

---

## 2. 验证结果明细

### 2.1 环境探测（`env-probe.mjs`）

- PASS；Chromium 启动、`backdrop-filter` 支持、`100dvh` 支持、`prefers-reduced-transparency` 媒体查询可识别；玻璃探针图 `qa/artifacts/env-probe.png`。
- 首次探测时 app 未启动（`http://127.0.0.1:4173` 拒绝连接）——符合预期，仅证明浏览器可用。
- Chromium 的 `CSS.supports('-webkit-backdrop-filter')` 为 false 是**正常现象**（Chromium 不实现 `-webkit-` 前缀），不能据此判断 Safari；CSS 中已同时写 `-webkit-backdrop-filter`，真 Safari 验证仍是未覆盖项。

### 2.2 数据（独立校验 + 项目测试）

项目自测：`node --test` **10/10**、`validate:data` **PASS**（lead 执行）。
我的独立校验（不 import 管线代码，直接读 `public/data`）**PASS**：

- 5 本顺序固定（gaokao、cet4、cet6、kaoyan、ielts），`counts` 与文件实际一致；`selected ≤ all`、`selected ≥ 800`、`all > 1000`。
- 每本 `w` 无重复（含大小写）/无首尾空白/无 HTML/控制字符；`tr` 非空；`freq` 为 ≥1 整数；`core` 计数与 `counts.selected` 一致；`words` 严格 A→Z；无 BOM；文件均 <1.6MB（实际最大 819,292 B ≈ 800 KiB；gzip 139–266 KB）。
- 最终版：**空音标 0**（上一版曾 24/39 条空音标，已由人工校对/补全解决）；**无抓取残留**（`(for v.)` 注记、尾随单字母 "A" 等启发式命中为 0）；`phrase=0`。
- 13 条 warning 全部来自「来源披露」：5 本都并入了 5 个基础文件之外的来源（高考真题/阅读高频；雅思词汇真经/王陆 807/刘洪波 538），其中王陆/刘洪波被标记为具名商业词书 —— 与 `THIRD_PARTY_NOTICES.md` 的披露一致，**不是数据错误，是版权风险提示**。
- 信息性提示（非失败）：词性启发式命中 `abortion: v. 人工流产，堕胎`（应为 n.），其余 `advance/assist/consist/resist` 为合法动词（启发式误报）。`DATA.md` 已声明「不统一词性标签/不改写语义」，故这是**已知内容限制**，见 §5。

### 2.3 AI 代理 API 安全（`api-check.mjs`，47/47）

纯本地 mock + 进程内 Express；不读 `.env`/真实 key。要点（全部通过）：

- 无 key：`/api/ai/word` → 503 `ai_not_configured`，**零上游请求**；状态/健康接口不含 key/baseUrl。
- 参数校验：bad_word / bad_action / missing_question / question_too_long / bad_request；坏 JSON 400、超大 body 413、未知 /api 404。
- 流式：`meta → delta… → done`；**首个 delta 早于结束**（非整包缓冲）；上游收到 `Bearer 假key` + `stream:true`；请求体不含 key。
- 非流式上游回退、空流；401/429/500 映射为 `ai_auth_failed`/`ai_rate_limited`/`ai_upstream_error`，文案友好且不泄露上游原文/假 key。
- 上游挂起 5s → `ai_timeout`；客户端 abort → 上游连接关闭；限流第 3 次 429 + Retry-After；速率桶不误伤。
- 安全头：nosniff / SAMEORIGIN / Referrer-Policy / 无 `X-Powered-By` / 无通配 CORS（Capacitor 来源白名单由 `app.mjs` 单独放行，见 `docs/ANDROID.md`）。
- 服务端日志不含 key/上游 URL；`dist/assets`、`public/` 扫描无 key 模式。
- **未验证**：真实 DeepSeek/OpenAI 的 SSE 分块差异、真实限流/配额/长响应、代理/网关截断；真实 Key 的 401/429 行为。

### 2.4 端到端流程（`flow.mjs`，261/261 PASS，0 hard / 0 soft）

flow 自带 keyed（假 key + mock 上游）与 no-key 两个进程内服务，服务 `dist/`；不使用真实服务或真实 key。产物 `qa/artifacts/flow.json` 与 29 张 `flow-*.png`。覆盖并通过：

- **数据 × UI 矩阵**：30 个组合（5 书 × 精选/全部 × 正序/乱序/频率）的集合大小、排序、确定性乱序均独立计算；`/study` 逐一打开 30 个 URL，首词与独立期望一致；乱序刷新后首词不变。
- **词书**：5 本 scope 计数按钮、aria-pressed、`book-scope-count`、选中项唯一；cet4 的 scope/order 刷新后保留；5 次「开始」分别跳到携带 book/scope/order 的 `/study`；未知书显示 `missing-book`。
- **词表**：cet4 六个组合前 60 行与独立期望逐项相等；搜索 "abandon"/"放弃" 的计数与顺序、空态、`在全部词中搜索` 跳转且 URL 变 all；加载更多；每行 AI 按钮与整行点击都能打开 AI 面板。
- **学习**：dailyGoal=10 队列上限；频率首词、隐藏释义→揭示、三档评分、队列顺序、总结 `data-known/hard/again/seconds` 与操作计数一致、持久化、回首页；键盘 Space 揭示 + `3` 评分；AI 打开时 `3`/Space 不作用于学习。
- **AI（mock）**：打开即 explain 且**仅 1 次 POST**（StrictMode 防双发）；慢流式文本增长；`ai-stop` 立即出现、停止后 `data-streaming=false`/文本冻结/「已停止」；点 `plan` 入栈并仅 1 次 explain；`ai-back` 回初始词且**不新增 POST**、对话保留；translate / ask 的 word/action/bookId/question 以浏览器 `POST /api/ai/word` postData 断言；空白问题不发；401 → 友好错误 → 重试成功；Esc 关闭、焦点回 `ai-open`；无 key 时零 word POST、无 chips/输入框、`离线词典`/`服务端未配置 AI`、本地释义仍在。
- **复习**：种子 2 个到期词 → due count=2 → 预览行 → 每词 AI 入口 → 开始复习（`data-mode=review`）→ 评分后 `seen` 递增；无到期词空态。
- **设置**：AI 在线状态 + provider/model；夜间/日间切换 `data-theme`；每日目标 10 持久化并限制学习组 ≤10；自动发音开关持久化；导出 JSON 合法且含进度；取消清空保留进度、确认清空只清 words 保留设置；关于与许可加载 Qwerty/wordfreq/GPLv3；弹层焦点陷阱/焦点还原；`/legal/LICENSE.txt` 与 `THIRD_PARTY_NOTICES.md` 200。
- **桌面**：rail 显示、dock 隐藏；桌面截图。
- **PWA**：manifest 200 + 192/512 图标 + standalone；SW active；刷新后受控；**离线 `/library` 可渲染**；**离线打开“关于与许可”能读到声明**（lead 已把 md/txt 加入 precache）；离线截图。
- **全程**：无未捕获 page error；各段 console/网络均干净（soft 检查也全部通过）。

产物截图（节选）：`flow-mobile-home/library/book-cet4/wordlist/study-front/study-revealed/study-summary/ai-streaming/ai-answer/ai-error/ai-offline/review/review-empty/profile/profile-dark/legal/...`、`flow-desktop-*`。

### 2.5 文案密度（`copy-audit.mjs`，对应用户“文字尽量少、不要不必要文案、按钮不需要文字说明”）

每屏可见字符数：home 220 / library 475 / book-kaoyan 224 / wordlist 2,981（含 60 行词条本身）/ study 133 / review 55 / profile 243。
**没有任何 ≥40 字的说明块**；`blocks` 里仅：`p.lib-source` 30 字（“词库整理自开源项目 qwerty-learner，仅供学习。”）、`p.ai-phonetics` 22 字、`p.profile-footer` 26 字。
被标记的“按钮副文案”均为信息性、非解释性段落：书页 `精选/全部` 的计数（如“精选 3,725 词”）、顺序的 `A→Z/随机/高频` 提示、Profile 登录按钮上的“即将上线”徽标。
唯一“重复字符串”是词表每行 sr-only 的「，打开 AI 助手」×60 —— 这是为屏幕阅读器补的 label-in-name，**不可见且不应删**。

结论：**文案密度达标**。残余可选精简（非 bug，见 §5）：首页副标题“今天也慢慢来。”与 H1 重复；登录与同步（未上线）卡片视觉权重偏高；顺序按钮的 A→Z/随机/高频 可考虑去掉。

### 2.6 通用 UI / 可访问性（`ui-audit.mjs`，终版 PASS）

运行：`npm start`（8787）；6 条路由（`/`、`/library`、`/review`、`/profile`、`/study?book=kaoyan&scope=selected&order=frequency`、`/library/kaoyan`）× 3 视口（390×844、1440×900、320×568），共 18 场景；每场景有整页+首屏截图、axe、溢出、触控目标、键盘焦点、reduced-motion、reduced-transparency CDP 模拟。

**终版（2026-12-18T19:29Z / 北京 12-19 03:29）**：`results=18, errors=0, warnings=0, info=0`，`verdict=PASS`；`issues=[]`。

- 页面/资源：全部 HTTP 200；无 page error、console error、失败请求、≥400 资源。
- **横向溢出**：三视口全部未报 `horizontalOverflow`；320×568 真实截图布局成立（见 `qa/artifacts/mobile-320x568__*.png`）。
- **axe**：18 个场景 **violations = 0**（wcag2a/aa、wcag21a/aa、best-practice）。`color-contrast` 为 **incomplete（0 nodes）**，因玻璃/半透明背景无法机器判定；对比度以静态计算 + 截图人工复核为准（见 §3）。
- **reduced-motion**：所有场景运行中动画数 = 0。
- **reduced-transparency**（CDP 模拟）：18 个场景 `blurElementsRemaining = 0`（`/profile` 的 5 张 `.profile-card` 已纳入回落并重新构建）。
- **焦点**：桌面键盘走查无“可见焦点但无 indicator”的告警；Profile 的关于/清空弹层在 flow 中焦点陷阱通过。
- **触控目标**：`targetsUnder24` 与 `targetsUnder44` 在 18 个场景均为空——Profile 的每日目标/主题、自动发音开关、AI 刷新、计划行、skip-link 均已提到 ≥44；隐藏文件输入已改为 `hidden`，不再作为 1×1 目标被计入（脚本也排除了 sr-only 以防回归）。
- **首跑 FAIL 的复盘**：首跑 3 个 error 是 `/profile` 的 `input.sr-only`（1×1 隐藏文件输入）被扫描器误计；不是产品 bug。我已修 `ui-audit.mjs` 排除 sr-only/1×1，lead 同时把该输入改为 `hidden` 并修正了 44px 命中区；终版已无此问题。
- **skip-link 观察结案**：flow 整页截图里出现的「跳到主要内容」白条，经 lead 在 390 触摸上下文用 `document.activeElement` 复测：点夜间后是 BUTTON、打开清空弹层时是对话框 panel、取消后回到触发按钮；`skipVisible=false`。即**先前键盘 Tab 操作停留 + fullPage 截图滚动造成的假象，不是焦点 bug**；lead 另将 skip-link 改为 `:focus-visible` 显示，避免触摸/鼠标场景出现。该观察不计为缺陷。

### 2.7 Android APK（证据审阅）

- 产物存在：`release/Moci-v0.1.0-debug.apk`（约 6 MB；包名 `app.moci`；debug 签名；minSdk 23 / target 35）。
- lead 报告：Gradle 构建成功；`aapt2 dump badging` 包名/版本/应用名/SDK 正确；APK 含最新 `dist-native` 资源与图标；用 `dist-native` + `localhost:8080` 模拟 Capacitor 源调 `127.0.0.1:8787` CORS 成功、首页正常。
- 结构：Capacitor 7 壳 + Kotlin `MainActivity`，Web 代码与 PWA 共用；`androidScheme: http`、`usesCleartextTraffic=true`、CORS 白名单只放行 Capacitor 本地来源与 `127.0.0.1:8787`。
- **技术选型与边界（应写清）**：Android 交付采用 **Capacitor 7 跨平台壳 + Kotlin `MainActivity`**，不是纯 Kotlin/Compose 原生 UI；词库/学习/AI 逻辑与 PWA 共用同一套 Web 代码。`docs/ANDROID.md` 记录了这一选择：在“Kotlin 或跨平台”中选跨平台，以复用 Web 端已验收的 261 项流程、避免两套业务逻辑；同时评估过纯 Kotlin 同类项目（`english__app`，Apache-2.0）但未复制代码。代价是 WebView 层差异（安全区、软键盘、返回键、下载、性能）需要真机适配与验证，且无法提供原生级流畅度/系统集成；这是已知边界，不是缺陷。
- **QA 未验证**：APK 安装、启动、WebView 内交互、安全区、软键盘、返回键、下载导出、离线首启、通知/图标实际观感。`docs/ANDROID.md` 的边界声明与本报告一致；我未独立复核 Gradle/`aapt2` 输出与 `dist-native` 内容，只确认 `release/Moci-v0.1.0-debug.apk` 存在并审阅了文档。
- 发布边界：debug 签名仅自用/内测；明文 HTTP 仅适合同机后端；AI 依赖同机 `npm start`；换设备/公网必须重新打包、HTTPS、登录/配额/鉴权（否则任何人可消耗 Key）。

---

## 3. 设计审阅（黑白玻璃极简）

**实际观感**（我查看了 flow 与 ui-audit 的移动/桌面截图）：层次清楚、留白充足、黑白灰纯度高；首页纸面 + 暗色词书封面、学习卡整页黑白大字 + 衬线词头、亚克力 dock/rail、AI 底部抽屉均成立；没有照抄任何商业产品的外观。整体达到了“iOS 悬浮玻璃 + 黑白极简”的目标。

亮点：
- 玻璃只集中在 **dock/rail、AI sheet、弹层、部分卡片**；内容区以纸面和实底为主，不像“所有卡片都糊玻璃”。
- 词头用 Instrument Serif，UI 用 Inter，中文走系统字体；层级主要靠字号/字重/留白而不是彩色。
- `:focus-visible` 2px 实色 outline + offset；AI sheet 有 Tab 焦点陷阱、Esc、返回焦点；Profile 弹层有焦点陷阱/还原；study 空格/1-2-3 与 AI 打开时的键盘隔离都通过。
- `prefers-reduced-motion` 全局降级；`prefers-reduced-transparency`/`prefers-contrast` 有完整回落（含 Profile 卡片），ui-audit 终版 18 场景残留 blur = 0。
- 深色主题（`flow-mobile-profile-dark.png`）纸黑/墨白反转成立，AI/学习卡同步适配。

审阅意见（按重要性）：
1. **F-06（已修并验证）**：Profile 5 张 `.profile-card` 曾在 reduced-transparency 下仍 `blur(24px)`；lead 已把 `.profile-card` 加入 base.css 回落并重新构建，ui-audit 终版 `/profile` 残留 blur = 0。**仍建议**：Profile 是全站玻璃卡片最密集的页面（5 张 + 1 icon-btn），headless 无 GPU 无法测帧率；真机低端 Android 上建议实测滚动流畅度，必要时减少卡片 blur 或改实底。
2. **对比度**：原 `--ink-3` 0.46 在纸底约 3.1:1（低于 AA）；lead 已改为 .58/.62。我复核：`rgba(12,12,12,.58)` 叠纸底 `#efeeea` ≈ **4.59:1**（刚好过 AA 正文线）、白底 ≈ 4.8:1；深色 `.62` 叠 `#080809` ≈ 7.1:1。**PASS，但 light 纸底余量很小**；`--ink-3` 只用于 10.5–11px 小字时建议再提到 0.62+，或小字改用 `--ink-2`。纸面若未来换成 `--paper-2`（#e7e5df），0.58 会降到约 4.2:1 —— 目前 `--paper-2` 未用于文字底，保持即可。
3. **F-08（已修并验证）**：Profile 的目标/主题分段按钮、自动发音开关、AI 刷新、计划行、skip-link 原低于 Apple 44 建议（但均 ≥24，WCAG 通过）；lead 已把命中区提到 ≥44，ui-audit 终版 `targetsUnder44=[]`。
4. **F-09（S4，文案/视觉权重）**：Profile 的「登录与同步（即将上线）」是一整张黑色大卡，占据首屏很大面积；功能不可用，却比“学习节奏/AI/数据”更抢眼。按用户“少文案、少不必要元素”的偏好，建议降级为一行入口或折叠；H1（“夜深了，今天慢慢记 20 个词。”）下的“今天也慢慢来。”是重复，可删。
5. **F-10（S4，AI 面板）**：390 宽下 7 个动作 chips 一屏放不下（截图里“记忆”在右侧外，无滚动提示）。建议：chips 换行/横向滚动加渐隐提示，或减少到 6 个高频动作。离线态下巨大空白 + 一整块“服务端未配置 AI”略显空；但它是诚实的（不伪造 AI），不列为缺陷；仅在 App 内没有“如何启用”的一行指引（README 有），留给产品决定。
6. **F-11（S4，词表）**：移动端每行释义单行截断，无 hover 可看全文；完整释义要打开 AI 面板（`ai-local-def` 有完整文本）。建议两行 clamp 或 `details` 展开；当前不算错误，但影响扫词效率。
7. **整页截图里 dock 覆盖内容**：这是 `fullPage` 截图对 fixed 元素的固有表现（`flow-*` 与 `copy-*` 均是整页图）；实际滚动时 `.app-main` 底部留了 126px，ui-audit 的首屏/320 截图与 `mobile-offline-library` 未见内容被永久遮挡。**不是布局 bug**，但 README 选图时建议用 viewport 截图（lead 的 `docs/screenshots/*` 已是视口图）。
8. **skip-link 观察（已结案，非 bug）**：flow 的 `flow-mobile-profile-dark.png`、`flow-mobile-profile-after-reset.png`、`flow-mobile-legal.png` 里曾能看见「跳到主要内容」白色胶囊悬在页面中。lead 在 390 触摸上下文复测：点夜间后 `activeElement=BUTTON`、打开清空弹层时是对话框 panel、取消后回到触发按钮，`skipVisible=false`；即**先前键盘 Tab 操作停留 + fullPage 截图滚动造成的假象**，不是焦点落点 bug。lead 另将 skip-link 改为 `:focus-visible` 显示，避免鼠标/触摸场景出现。ui-audit 终版亦无相关告警。

---

## 4. 缺陷 / 风险清单

> 状态说明：**已修并验证** = 在最终 flow/ui-audit 中通过；**开放** = 仍存在；**风险** = 需决策/部署前处理；**工具** = QA 脚本自身问题，非产品。

| ID | 级别 | 状态 | 说明与证据 |
|---|---|---|---|
| F-01 | S2 | **已修并验证** | AI `ai-back` 会重新 explain/清空旧对话（Sheet 在 entry.id 变化时重置 autoSentRef，返回旧词再次触发 auto-launch）。frontend-ai 按 entry.id 缓存对话并记录已请求 id；flow 断言「back 后 600ms 无新 POST、header 回初始词」通过。 |
| F-02 | S3 | **已修并验证** | `--ink-3` 用 10.5–11px 小字时对比度约 3.1:1（AA 正文需 4.5:1）；lead 改为 .58/.62，复核 light 纸底 ≈4.59:1、白底 ≈4.8:1、dark ≈7.1:1。 |
| F-03 | S3 | **已修并验证** | Profile 关于/清空弹层最初无焦点陷阱、Tab 可逃逸；lead 加入陷阱，flow 的 14 次 Tab 探测通过。 |
| F-04 | S3 | **已修并验证** | PWA 离线时 `/legal/THIRD_PARTY_NOTICES.md`、`LICENSE.txt` 原不在 workbox precache；lead 将 md/txt 加入 globPatterns；flow 离线“关于与许可”通过。 |
| F-05 | S4 | **已修并验证** | BookPage 的顺序按钮最初缺 `aria-label`；已补；flow 软检查通过（axe 亦无违规）。 |
| F-06 | S3（可访问性偏好/性能） | **已修并验证** | `prefers-reduced-transparency: reduce` 下 `/profile` 5 张 `.profile-card` 曾仍有 `blur(24px)`（不在 base.css 回落列表）；lead 已加入并重建，ui-audit 终版 18 场景 `blurElementsRemaining=0`。**残余建议**：Profile 玻璃最密集，真机低端 Android 帧率未测。 |
| F-07 | S3（内容正确性） | **开放（已知）** | `abortion` 释义词性为 `v.`（应为 `n.`），高考/四级“全部”可见；`DATA.md` 明确“不统一改写词性标签”。独立数据审计的 posHeuristic 只有这一条是真错（其余为合法动词）。不是阻断项，但在背单词产品里是误导。 |
| F-08 | S4 | **已修并验证** | 触控目标（iOS 44 建议）：Profile 目标/主题 42、开关 30、AI 刷新 40、计划行 34、skip-link 41 原低于 44（但均 ≥24，WCAG 通过）；lead 已把命中区提到 ≥44，ui-audit 终版 `targetsUnder44=[]`。 |
| F-09 | S4（设计/文案） | **开放** | Profile 大块“登录与同步·即将上线”黑色卡片视觉权重高且功能不可用；首页 H1 下“今天也慢慢来。”重复；顺序按钮副标签（A→Z/随机/高频）可删。copy-audit 与截图证据。 |
| F-10 | S4（可用性） | **开放** | 390 宽 AI chips 第 7 个“记忆”在屏外且无滚动提示；无 key 时 App 内没有“如何启用”的一行指引（README 有）。 |
| F-11 | S4（可用性） | **开放** | 词表行释义移动端单行截断，完整释义需打开 AI/本地释义面板。 |
| F-12 | S4（观察） | **已结案（非缺陷）** | flow 整页截图出现 skip-link；lead 复测 `activeElement` 为 BUTTON/对话框 panel，`skipVisible=false`，是键盘 Tab 残留 + fullPage 截图滚动假象；已改为 `:focus-visible` 显示，降低误触场景出现概率。 |
| F-13 | 风险（合规） | **开放** | 词库底稿为抓取的有道词书/新东方等商业内容；雅思还并入《雅思词汇真经》、刘洪波 538、王陆 807。GPL 不能替代原权利人授权。NOTICES/README 已逐条披露并留可下架通道；**商用/公开运营前应替换授权更清晰的词源**。 |
| F-14 | 风险（数据许可） | **开放** | 词频 rank 为 wordfreq（数据 CC BY-SA 4.0）派生；已署名/保留，但 wordfreq README 不鼓励“删署名式”再分发 CSV/JSON；当前 JSON 随产品分发应确保 NOTICES 始终可达（离线也已缓存）。GPLv3 与 CC BY-SA 4.0 单向兼容。 |
| F-15 | 风险（Android） | **开放** | debug 签名、`usesCleartextTraffic=true`、AI 依赖同机 8787、CORS 白名单；未真机安装；公网分发前必须 release 签名 + HTTPS + 登录/配额；apk 内 AI 离线不可用（离线词典可用）。 |
| F-16 | 风险（部署） | **开放** | 服务端无账号/按用户配额，HOST 默认 127.0.0.1；README 已警告不要直接暴露带 Key 的服务；公网前需反向代理/HTTPS/鉴权/限流（当前仅 IP 级 30/min 内存桶）。 |
| F-17 | 工具 | **已修并验证** | ui-audit 曾把 `input.sr-only`（1×1 隐藏文件输入）误计为 <24px 目标导致首跑 FAIL；已排除 sr-only/1×1 并终版 PASS。flow 曾有 4 个脚本问题（newContext 扁平 width/height 被忽略导致 1280×720/3840 截图；停流断言太慢；back 断言写死 abandon；从上游 body 读浏览器字段），均已修并由终版 261/261 验证。copy-audit 同样修了移动端 context。这些均为 QA 工具问题，不影响产品。 |
| F-18 | — | **关闭** | 终版证据缺口已关闭：flow 261/261、ui-audit 18 场景 0/0/0 PASS、verify-data PASS、api-check 47/47、data tests 10/10、validate PASS、copy-audit 无长文案块。剩余“未验证”见 §6（Safari/真机/真实 AI/真实屏幕阅读器/APK 真机）。 |

**已验证通过、不是缺陷的点**（避免误报）：
- flow 多轮 PASS 的 30 组合数据/UI、搜索、学习总结、AI 流式/停止/重试/无 key、复习、设置、PWA 离线；
- axe 0 violations、无横向溢出、无 page/console/网络错误、reduced-motion 0；
- 数据 0 重复/0 空音标/0 未排序；`data tests 10/10`；
- API 47/47。

---

## 5. 许可与署名（审阅结论）

已核查（文件 + flow 验证）：

- `LICENSE` = GPLv3 全文；`package.json` = `GPL-3.0-or-later`；README 有“词库与许可”小节；`THIRD_PARTY_NOTICES.md`（根 + `public/legal/`）逐条列了 Qwerty 的 10 个实际文件、kajweb 爬取来源、IELTS 三本具名商业词书、wordfreq 3.1.1 的 CC BY-SA 署名/修改说明、字体（Inter/Instrument Serif OFL 1.1）、Lucide ISC、AI 免责、发音说明。
- App 内“设置 → 关于 → 关于与许可”可读全量声明（离线也可读），提供 GPL 全文链接；README 明确“商用前替换具名商业词库”，并声明与 Qwerty/新东方/有道/王陆/刘洪波无关联。
- flow 已验证 `/legal/THIRD_PARTY_NOTICES.md`、`/legal/LICENSE.txt` 200；离线页可加载。
- 词频 `books.json.frequencySource` 记录 wordfreq 版本与“Apache-2.0 代码 / CC-BY-SA-4.0 数据”。

**仍存在（不可由工程消除）**：词库内容的原始著作权/数据库权（尤其具名商业词书），以及 wordfreq 数据的 CC BY-SA share-alike 义务。建议：

1. 对外商用/公开运营前：用考试大纲/官方词表 + ECDICT（MIT）或自写释义重建词库；或取得出版方授权。至少只保留 5 个基础文件并重新评估。
2. 保持 NOTICES 在产品内与仓库内可见（当前已做），保留 Issue 下架通道；若仓库公开，补远程 URL；若不分发源码，PWA 的 GPL 源码可获取性需另行满足。
3. `wordfreq` 派生物：确保分发时始终带 NOTICES 与许可链接；若被问及，说明 freq 为派生整数排名，未再分发原始 wordfreq 数据文件。
4. 这是工程合规判断，**不是法律意见**；商用前让权利人/法务确认。

---

## 6. 未验证 / 已知限制（必须随交付告知）

1. **Safari/WebKit/iOS**：完全未跑。`-webkit-backdrop-filter`、玻璃观感、安全区、`100dvh`、软键盘、SpeechSynthesis、PWA 安装/图标在 iOS 上的行为均未验证；Chromium 的 `-webkit-backdrop-filter` 支持为 false 不能外推到 Safari。
2. **真机性能**：headless 软件合成；没有 GPU/帧率/耗电/低端 Android 实测。Profile 多玻璃卡片（现已有 reduced-transparency/contrast 回落，但常态下仍是全站 blur 密度最高页面）与首页 ambient orbs 的实机流畅度未知。
3. **真实 AI**：仅 mock 上游。未验证真实 DeepSeek/OpenAI 的分块形态、鉴权/限流/余额/长回答/乱码/中文 Markdown 边界、代理超时、真实网络断流；`AI_API_KEY` 的真实错误码映射仅按 OpenAI 兼容假设测试。未做并发/滥用/成本测试。
4. **真实 Key 安全**：未接触真实 Key；`.env` 未审阅；仅在代码/日志/产物层面检查未泄露；真实部署的 env、反向代理、TLS、访问控制不在本报告范围。
5. **屏幕阅读器**：仅结构/axe/键盘/焦点测试；未用 VoiceOver/TalkBack/NVDA 实际走查；`color-contrast` axe 为 incomplete，对比度以静态计算 + 截图人工复核。
6. **axe-core 4.6.3 较旧**：WCAG 2.2 新规则覆盖不全（由脚本的目标尺寸扫描补足）；不能把 0 violations 当成“无任何可访问性问题”。
7. **浏览器/设备覆盖**：仅 Chromium 159 headless；无 Firefox、无 Safari、无真实 Android WebView/桌面浏览器手工走查。
8. **Android APK**：未安装、未真机运行；CORS 仅本地模拟；debug 签名/明文 HTTP 不适合公开分发；`docs/ANDROID.md` 列出的 WebView 差异（安全区、软键盘、返回键、下载）未验证。
9. **PWA**：manifest/SW/离线在 headless Chromium 中过；未验证真实“安装到主屏幕”弹窗、升级后旧 SW 更新、Safari 的 PWA 行为；`StaleWhileRevalidate` 可能让数据滞后一版。
10. **数据语义**：自动化校验 + 抽样 + 启发式；未做人工全量语言学审核；上游词性/义项偶有错配（如 F-07）、释义风格不统一（`DATA.md` 已声明）。词频排序不等于考试频次/难度，界面若暗示“高频”应理解为通用语料频率。
11. **axe 的对比度**：终版 ui-audit 的 `color-contrast` 仍为 incomplete（0 nodes），半透明玻璃上机器无法判定；`--ink-3` 等关键色值做过静态对比度计算（§3），但未逐元素实测玻璃叠加后的对比度，也未在真机阳光下验证。`ui-audit` 首跑误报已修并终版 PASS（见 §2.6/F-17），不再是缺口。
12. **性能测量**：只有首屏 request 数与加载耗时（见 ui-audit `navTiming`），没有 Lighthouse 分数、FPS、包体分析、慢网 3G 测试。
13. **自动化本身的边界**：flow 只验证 mock 内容；Mock 回答固定提到“abandon/plan”，截图中的 “being → 放弃；抛弃” 是测试夹具，不是真实 AI 幻觉示例；真实 AI 回答质量未评估。

---

## 7. 收尾状态 / 建议下一步

**Web 已冻结；无挂起项。** 收尾前提出的 3 项（ui-audit 重跑、F-06 reduced-transparency、F-12 skip-link 焦点）均由 lead 修复并复测关闭：

1. `ui-audit` 终版：18 场景 errors=0 / warnings=0 / info=0，PASS。
2. F-06：`.profile-card` 已加入 reduced-transparency 回落并重建，终版 `/profile` 残留 blur 0。
3. F-12：`activeElement` 复测为 BUTTON/对话框 panel，`skipVisible=false`，确认为截图假象；skip-link 改为 `:focus-visible`。

**发布前（按优先级）**

1. 版权/授权：商用/公开前替换具名商业词库或取得授权；保留 NOTICES/可下架通道（F-13）。
2. Android：release keystore、HTTPS 后端、登录/配额/鉴权、真机安装与 WebView 走查（F-15/F-16）。
3. 真实 AI Key 的端到端冒烟（非本机 Key，严禁进仓库）：401/429/余额不足/长回答/断网；确认 Key 不出现在浏览器与日志（当前 mock 层已过）。
4. Safari/iOS 真机或 macOS Safari 走查：玻璃、字体、安全区、键盘、PWA 安装。
5. 低端机帧率实测（Profile 玻璃卡片密度、首页 ambient orbs）；F-09/F-10/F-11 的视觉与文案精简（登录卡权重、首页重复副标题、AI chips 溢出、词表截断）。
6. 把 `validate:data`、`npm test`、`api-check`、`flow` 接入 CI；数据源升级时固定 commit 并重跑。
7. 数据小修：`abortion` 等词性错配可加人工覆盖表（或明确接受 `DATA.md` 的“不统一改写”限制）。

---

## 8. 复现命令与产物索引

```bash
cd /root/workspace/moci
node -v && npm run build
# 数据
npm run validate:data && npm test
node qa/verify-data.mjs            # 独立校验；读 qa/artifacts/data-audit.json
# API
node qa/api-check.mjs              # 47 checks；读 qa/artifacts/api-check.json
# 端到端（自带服务，不需先 npm start）
node qa/flow.mjs                   # 261 checks；读 qa/artifacts/flow.json + flow-*.png
# 文案密度（自带 no-key 服务）
node qa/copy-audit.mjs             # 读 qa/artifacts/copy-audit.json + copy-*.png
# 通用 UI/axe/三视口（需 app 在 8787）
npm start &                        # 或 MOCI_URL=http://127.0.0.1:5173
node qa/ui-audit.mjs               # 读 qa/artifacts/ui-audit.json + <vp>__<route>__*.png
```

产物索引：

- `qa/artifacts/env-probe.{json,png}`
- `qa/artifacts/data-audit.json`（终版 2026-12-18T19:20Z / 北京 12-19 03:20）
- `qa/artifacts/api-check.json`
- `qa/artifacts/flow.json`（终版 2026-12-18T19:27Z / 北京 12-19 03:27）+ 29 张 `flow-*.png`
- `qa/artifacts/copy-audit.json` + 7 张 `copy-*.png`（19:14Z 产出；终版未改文案，lead 复核结论一致）
- `qa/artifacts/ui-audit.json`（终版 2026-12-18T19:29Z / 北京 12-19 03:29；PASS）+ 18 场景 × 2 张 `*__{full,viewport}.png`
- `docs/screenshots/*`（lead 的演示种子截图，10 张）
- `release/Moci-v0.1.0-debug.apk`

**证据说明**：本报告所有“通过”均只指对应命令 + 对应产物；未运行或未被独立验证的内容已在 §6 逐条列出。QA 脚本的演进取舍（4 个 flow bug、1 个 ui-audit 误报、1 个 copy context bug）记录在 F-17，便于后续维护者信任/复用这些工具。

---

## 9. 附：本次 QA 的独立发现（按时间线）

1. 调研阶段：qwerty-learner GPL-3.0、字典来自 kajweb/dict（爬自有道背单词）与具名商业词书；wordfreq CC BY-SA；Lexa（MIT/ECDICT）为更干净但覆盖不足的替代；建议不 fork、保留 GPL、完整署名、长期替换词源 → 已被 lead 采纳（LICENSE/NOTICES/README/关于页/离线声明）。
2. 设计阶段：指出 `--ink-3` 对比度、小字号、触控目标、玻璃叠玻璃、reduced-transparency 缺口 → 已大幅修复（.58/.62、44 目标推进、回落媒体查询、Profile 焦点陷阱）。
3. 数据阶段：指出上游脏值（`absence` 尾随 A、`absent` 的 `(for v.)`、`resume` 重复、`AD/ad`、短语/变形）与 IELTS 具名书来源 → 数据组补清理+人工音标；独立校验 PASS；F-07 仍开放。
4. 实现风险：`ai-back` 重发/旧对话丢失（静态发现 + flow 断言）→ 已修；`ai-open` 单次请求、停止、401 重试、无 key 零请求等 261 项通过。
5. 工具教训：`newContext` 必须传嵌套 `viewport`（否则 1280×720 静默生效）；全页截图对 fixed 元素/滚动敏感；隐藏 `input.sr-only` 不应计入触控目标；SSE/stop 断言要先锁定停止按钮再做其他检查；测试夹具与真实 AI 输出要区分。
6. 终版回归：`flow 261/261`（0 hard / 0 soft）、`ui-audit 18 场景 0/0/0 PASS`、`verify-data PASS（0 errors / 13 来源披露 warning）`、`api-check 47/47`、`data tests 10/10`、`validate PASS`；F-06（Profile reduced-transparency）与 F-12（skip-link 焦点假象）均已结案；触控目标全部 ≥44；隐藏文件输入改 `hidden`；skip-link 改 `:focus-visible`。
7. 收尾限制：Safari/真机/真实 Key/真实屏幕阅读器/APK 真机未验证；Android 采用 **Capacitor 7 壳 + Kotlin MainActivity 的跨平台方案**（非纯 Compose 原生 UI），未做真机安装/WebView 走查；见 §6 与 `docs/ANDROID.md`。


---

## 10. 交付后增补：暖色主题（lead 执行并复验）

用户追加要求「不一定只能黑白两色，可以有点别的暖色」。lead 在 Web 冻结后做了纯样式层升级，未改数据、AI 协议或页面结构：

- 将冷纸/纯黑白改为**暖纸 + 暖墨 + 陶土色 accent**（`src/styles/tokens.css`），新增 `src/styles/warm.css` 覆盖层（AI、进度、选中项、语义色）；五本词书封面使用朱砂/赭石/可可/墨/橄榄五种暖色；图标/启动屏圆点改为陶土色；PWA/Android theme-color 同步。
- 对比度按 WCAG AA 重新计算：纸/墨 16.66:1；主按钮 accent 上文字 4.73:1（浅）/ 7.13:1（深）；强调文字 5.91:1 / 10.92:1；语义 amber/rust 均 ≥5.3:1；封面文字 5.56–7.28:1。
- 暖色首轮 `ui-audit` 发现 `/profile .profile-footer` 对比度 4.33（9px 小字 + accent 0.82 透明），去掉透明后复测通过。
- 同时修复 AI 关闭后焦点可能落到 `BODY` 的时序问题：`AIWordProvider` 改为在 layout effect 中恢复 opener 焦点；最终 flow 261/261 无警告。

**暖色版复验（lead 执行，2026-12-19 约 03:46 北京时间）**：

| 项目 | 结果 | 证据 |
| --- | --- | --- |
| flow | **261/261 PASS**（0 hard / 0 soft）；含 AI 关闭后焦点回 opener | `/tmp/moci-flow-final.log`、`qa/artifacts/flow.json` |
| ui-audit | **18/18 PASS**，errors=0 / warnings=0 / info=0；axe 0 violations；reduced-transparency 0；触控 0 告警；无横向溢出 | `/tmp/moci-ui-audit-warm2.log`、`qa/artifacts/ui-audit.json` |
| 数据 / API | 未改动；沿用 data tests 10/10、validate PASS、verify-data PASS、api-check 47/47 | — |
| 截图 | `docs/screenshots/` 10 张已用暖色版重新生成（AI 图为本地测试桩） | `docs/screenshots/*` |
| APK | 已重打：`release/Moci-v0.1.0-debug.apk`，SHA-256 `5f0f21ff2ebc98dfed91bd96856366fa0d81685f04070ef52fc9397fdd3c1204` | `release/` |

**未变更的边界**：本增补只由 lead 验证，未重新经过 qa-guardian 独立逐项审阅；Android 真机、Safari、真实 AI Key、真实屏幕阅读器仍未验证；商业词书版权、debug 签名、同机后端、公网鉴权等风险仍按 §6/§7 执行。
