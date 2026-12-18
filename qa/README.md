# 墨词 Moci · QA harness

独立验收脚本。**不改 `src/`、`server/`、`package.json`、数据文件**；所有输出写到 `qa/artifacts/`。
调研与许可/设计结论见 [`../docs/RESEARCH.md`](../docs/RESEARCH.md)；完整验收结果见 `REPORT.md`（应用可运行后产出）。

> 最终状态（2026-12-19）：flow **261/261 PASS**、ui-audit **18/18 PASS**、api-check **47/47 PASS**、verify-data **PASS**，详见 [`REPORT.md`](./REPORT.md)。本目录脚本已在本机实际执行；浏览器/axe 依赖见 `package.json`（需本机可用的 Chromium，必要时设 `MOCI_CHROMIUM`）。

## 文件

| 文件 | 作用 | 现在能跑？ |
|---|---|---|
| `lib.mjs` | 公共工具：解析已装的 playwright-core / Chromium / axe-core，截图目录、参数解析 | — |
| `env-probe.mjs` | 证明 Chromium 能启动；检查 `backdrop-filter`、`100dvh`、reduced-transparency 支持；画一张玻璃探针图；顺带 ping 应用 URL | ✅ 可跑（不依赖 app） |
| `verify-data.mjs` | 按 `docs/DATA_CONTRACT.md` **独立**校验 5 本词书（不 import 构建脚本）；BOM、重复、排序、core/counts、freq、HTML、音标、文件大小、来源清单与商用词书风险 | ✅ 数据已产出，可跑 |
| `ui-audit.mjs` | 通用 UI 审计：390×844 / 1440×900 / 320×568 截图、横向溢出、触控目标、axe 可访问性、键盘焦点、reduced-motion、reduced-transparency、console/network 错误；自动发现同源链接 | ⏳ 需 app 启动 |
| `flow.mjs` | 端到端关键路径（5 本 × 精选/全部 × 3 排序、学习揭示/三档评分/总结、复习、词表搜索与 AI 入口、AI 无 key/有 key 流式/点词/错误/停止、设置/许可/导出/重置、桌面、PWA）。**自带 mock 上游 + 两个进程内服务**，只需先 `npm run build`；不读真实 key | ✅ 已写好，待 build 后由 lead 跑 |
| `copy-audit.mjs` | 文案密度审计（新偏好：文字尽量少、按钮不带说明）：长说明块、按钮附属小字、长按钮名、重复文案、整屏字符数；自带 no-key 服务 | ✅ 已写好，待 build 后跑（信息性，不阻断） |
| `api-check.mjs` | 服务端 AI 代理边界：无 key / 参数校验 / mock 上游流式 / 非流式回退 / 401/429/500/超时 / 客户端断开 / 限流 / key 不泄露 / 客户端产物扫描 | ✅ 已跑：47/47 PASS |

## 依赖与运行环境（已静态核查）

- Node：任务说明为 24.x。`node -v` 确认。
- Chromium：`/root/.cache/ms-playwright/chromium-1255/chrome-linux-arm64/chrome`（另有 headless shell）。
- Playwright：**无需为 moci 安装**。脚本按序解析：
  1. `qa/node_modules/playwright-core`（如果组里决定隔离安装）
  2. `/root/workspace/werewolf-ai/node_modules/playwright-core`（1.65.1；`browsers.json` 的 chromium revision=1255，正好匹配缓存）
  3. `/root/workspace/软著项目/02_App源码/node_modules/playwright-core`（1.65.1）
- axe-core：`/root/workspace/nextchat/node_modules/axe-core`（4.6.3）。
- 如要隔离安装：`cd /root/workspace/moci/qa && npm install --no-save playwright-core@1.65.1`（不会改动 moci 根 `package.json`；脚本优先用 `qa/node_modules`）。

## 运行

```bash
cd /root/workspace/moci

# 0) 环境（不依赖 app；会生成 qa/artifacts/env-probe.png）
node qa/env-probe.mjs
#    可选：--url http://127.0.0.1:8787

# 1) 数据契约独立校验（重点看 FAILURES / WARNINGS；已跑：PASS, 18 warnings）
node qa/verify-data.mjs
#    可选：--dir public/data

# 2) AI 代理 API 检查（纯本地：自动起 mock 上游 + 进程内 Express；不读 .env/真实 key）
#    需要能 import ../server/app.mjs（server 已就绪）；会故意发 1 个 5 秒超时用例
node qa/api-check.mjs

# 3) 构建（flow / copy-audit 都消费 dist；它们自带进程内服务，不需要提前 npm start）
npm run build

# 4) 端到端关键路径（自带 keyed + no-key 两个进程内服务 + 本地 mock 上游）
node qa/flow.mjs
#    只跑某段：node qa/flow.mjs --only study,ai,wordlist
#    段名：home, matrix, study, ai, nokey, review, wordlist, settings, desktop, pwa
#    产物：qa/artifacts/flow-*.png + flow.json

# 5) 文案密度审计（新偏好：文字少、按钮不带说明；信息性，不阻断）
node qa/copy-audit.mjs
#    也可审计已启动的 app：node qa/copy-audit.mjs --url http://127.0.0.1:8787

# 6) 通用 UI 审计（需 app 已启动；产物：qa/artifacts/*.png + ui-audit.json）
npm start          # 默认 8787；或 npm run dev（Vite 5173，改 MOCI_URL）
MOCI_URL=http://127.0.0.1:8787 node qa/ui-audit.mjs
#    指定路由：node qa/ui-audit.mjs --routes /,/library,/library/gaokao,/study,/review,/profile
#    快速模式：QA_SKIP_320=1 node qa/ui-audit.mjs
```

> flow / copy-audit 都不需要真实 AI key：keyed 服务用假 key + 本地 mock（`AI_BASE_URL` 指向 127.0.0.1），
> no-key 服务显式 `readAIConfig({})`；不执行 `server/index.mjs`，因此不会加载 `.env`。它们只要求
> `dist/index.html` 已由 `npm run build` 生成。若 UI 的 `data-testid` 与 frontend 契约有出入，把
> `flow.json` / 输出发我，我按实际 DOM 调整。

**环境变量**

| 变量 | 默认 | 说明 |
|---|---|---|
| `MOCI_URL` | `http://127.0.0.1:8787` | app 地址（`--url` 亦可）；`npm run dev` 时设为 `http://127.0.0.1:5173` |
| `QA_ROUTES` | 自动发现首页同源链接 | 逗号分隔；路由带 `#` 时保留 `#/...` |
| `QA_MAX_ROUTES` | 8 | 自动发现上限 |
| `QA_SKIP_320` | — | 设为 `1` 跳过 320×568 reflow 视口 |
| `MOCI_CHROMIUM` | 缓存路径 | 指定 Chromium 可执行文件 |

## 期望输出（首次运行的判定基线）

**`node qa/env-probe.mjs`**

```
Node                         v24.x
Platform                     linux/arm64
Chromium executable          /root/.cache/ms-playwright/chromium-1255/...
Playwright                   playwright-core 1.65.1
Browser version              159.0.8154.6
Glass probe screenshot       .../qa/artifacts/env-probe.png
backdrop-filter support      true (webkit: true)
100dvh support               true
prefers-reduced-transparency (prefers-reduced-transparency: reduce)
App URL                      ... -> HTTP 200 · "墨词 Moci"
...
RESULT: PASS (browser usable)
```

- 若 app 没启动：`App URL ... not reachable`，但 `RESULT: PASS`（浏览器本身可用），exit 0。
- 若浏览器直接启动失败：打印错误并 exit 1 → 把输出发我。Android proot 下常见补救：`MOCI_CHROMIUM` 指向 headless shell；仍失败再考虑 `--disable-gpu` 等参数（我可改脚本）。

**`node qa/api-check.mjs`**

- 预期约 40+ 条 `PASS`，最后 `=== API CHECK: PASS — N/N checks passed ===`，并写 `qa/artifacts/api-check.json`。
- 覆盖：无 key 时 503 `ai_not_configured` 且零上游请求；status/health 不含 key/baseUrl；参数校验（bad_word / bad_action / missing_question / question_too_long / bad_request）；坏 JSON 400、超大 body 413、未知 /api 404；SSE 事件顺序 meta→delta→done、增量首包早于结束、上游收到 Bearer 假 key 与 stream:true、请求体不含 key；非流式上游回退；401/429/500 映射为 `ai_auth_failed` / `ai_rate_limited` / `ai_upstream_error` 且不泄露上游原文；空流；5s 超时 `ai_timeout`；客户端 abort 后上游跟随断开；限流第 3 次 429 + Retry-After；安全响应头；服务端日志与客户端 dist 不含 key。
- 该脚本**不读 `.env`、不读 `process.env` 的 AI 配置**：它直接 import `createApp` 并传入显式假配置（`readAIConfig({...})`），因此即便本机以后有真实 `.env` 也不会使用。唯一会碰网络的是进程内 mock（127.0.0.1）。
- 若某条失败，把 `FAILED:` 行与 `qa/artifacts/api-check.json` 发我；超时用例耗时约 5 秒属正常。

**`node qa/verify-data.mjs`**

- 打印每本 `words/core/uk-empty/us-empty/bytes/gzip/sorted/dupes` 表、`unique words across books`、WARNINGS、FAILURES，最后 `RESULT: PASS/FAIL`。
- exit 0 仅在无 FAIL 时；WARN 不阻断（例如音标缺失、1.6MB 软目标、商用词书来源）。
- 当前数据已知需重点确认（见 RESEARCH §1.2 / §2.2）：
  - `IELTS` 的 sources 含《雅思词汇真经》、刘洪波 538、王陆 807（**许可/署名风险**，脚本会 WARN）。
  - `gaokao` 的 sources 用了两个额外文件（`GaoKaoZhenTiHeXinGaoPin.json`、`gaokao-yuedu-gaopin.json`）。
  - 上游脏数据：`absence` 释义尾部有 “A”、`absent` 音标含 `(for v.)`、`resume` 重复、`AD`/`ad` 大小写重复——脚本能发现重复/HTML 等硬问题，语义瑕疵需 `docs/DATA.md` 说明与人工抽查。

**`node qa/ui-audit.mjs`**

- 逐 `viewport × route` 打点；`qa/artifacts/` 下生成：
  - `<viewport>__<route>__full.png`（整页）、`__viewport.png`（首屏）
  - `ui-audit.json`（全部原始 metrics/axe/console/network）
- 控制台打印 `errors / warnings / info` 摘要与 `RESULT: FAIL/PASS`（exit 1 当有 error）。
- 退出判定里的 **error** 包括：导航失败/HTTP≥400、页面未捕获错误、请求失败、横向滚动、<24px 触控目标、axe critical/serious。
  **warning** 包括：console error、HTTP≥400 资源、<44px 目标、缺 label、图片缺 alt、axe moderate/minor、焦点无明显指示。
- axe 结果中 `color-contrast` 可能因玻璃/渐变/背景图返回 incomplete；以截图和人工计算复核，不要只看 axe 结论。

## 当前已知的设计/可访问性观察（供 lead 先修）

> 这些是基于阅读 `src/styles/*.css` 的静态判断，等 app 跑起来后以截图/axe 实测为准。

1. **`--ink-3` 用于 10.5–11px 小字，对比度不足**：`rgba(12,12,12,.46)` 叠在 `--paper #efeeea` 上换算约 **3.1:1**（白底约 3.2:1），低于 WCAG AA 正文 4.5:1。受影响类：`.eyebrow`(10.5px)、`.kicker`(11px)、`.faint`、`.brandmark-en`(8px，品牌副标)。建议把 ink-3 调到 ≥0.60（或这些文字改用 ink-2）——`#6E6E73`≈5.1:1 可作下限参考；深色主题 ink-3 叠 `#080809` 约 4.15:1，也要提高。
2. **小字号**：dock 标签 9.5px（对比度约 5.6:1，够但偏小）；eyebrow/kicker 10.5–11px；建议正文/说明 ≥12–13px，必要时只把装饰性标签做小。
3. **触控目标**：`.icon-btn` 42×42、`.btn-sm` 38 高、`.segmented > button` 38 高、`.chip` 34 高、`.btn-text` 40 高——低于 iOS 建议 44×44（仍 ≥ WCAG 24×24）。会触发 ui-audit 的 warning，建议关键操作（翻卡、AI、关闭、发音）≥44。
4. **玻璃叠玻璃**：`.sheet-backdrop` blur(10) 上再叠 `.sheet-panel` blur(36)，另有 `.glass` 30 / `.glass-strong` 34 / `.icon-btn` 22 / `.btn-secondary` 22 / `.glass-soft` 18。若页面大量用 `.glass` 卡片，中低端机有性能风险；建议内容卡片改实底，只保留 dock/rail/AI 面板/弹层。实测时我会统计 `backdrop-filter` 元素数与截图。
5. **无常驻 `prefers-reduced-transparency` / `prefers-contrast` 回退**（只有 `@supports not`）。`prefers-reduced-motion` 已有全局降级（好）。
6. **`body { overflow-x: hidden }`** 能遮住横向溢出问题；ui-audit 会逐元素扫 `right > innerWidth`，即使 body 截断也能发现。
7. **环境光 orbs**：3 个 40–82vmax 的动画渐变层（34–42s 无限循环）常驻 `will-change: transform`；黑白氛围可保留，但需关注滚动/低端机掉帧；`prefers-reduced-motion` 下已被全局规则停掉（好）。

## 限制与说明

- **Safari/iOS 未覆盖**：仅 Chromium headless。`-webkit-backdrop-filter` 仅静态/Chromium 支持；玻璃观感、字体渲染、安全区、软键盘行为需真机或 Mac Safari 复核。报告会标注“未验证”。
- headless 无 GPU 时 blur 由软件合成，截图不代表真机性能；只用于布局/对比度/内容验收。
- axe-core 4.6.3 较旧，WCAG 2.2 新规则（如 2.5.8 目标尺寸）不完全覆盖；脚本另有自己的目标尺寸扫描。
- 自动路由发现只跟 `<a href>`；SPA 按钮跳转、设置后的子状态需 `flow.mjs` 用显式选择器覆盖。
- 不使用任何真实 API key。AI 有 key 路径优先用本地 mock 上游；若只能直连，使用**格式合法但无效的假 key** 验证 401/错误态，绝不读取或打印真 key。
