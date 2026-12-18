# 墨词 Moci · 架构与决策

> 面向后续开发：这一版已经把「AI Key 放哪里」和「以后怎么加登录」的地基打好，下面说明为什么这样选、现在做到哪、以后怎么接。

## 1. 一张图

```
手机浏览器 / 可安装 PWA
  ├─ 词库数据 public/data/*.json（静态、可缓存、可离线）
  ├─ 学习进度 localStorage（本机优先；以后可同步）
  └─ 同源 /api/ai/* ──► Node / Express 服务端
                             ├─ 读取服务端 .env 里的 AI_API_KEY（浏览器永远拿不到）
                             ├─ 校验 / 限流 / 超时 / 输入裁剪
                             └─ 转发到任意 OpenAI 兼容 Chat Completions（默认 DeepSeek）
                                       └─ SSE 流式返回 → 浏览器
```

- 前端：React 19 + TypeScript + Vite，纯 CSS 设计系统（无组件库），Lucide 图标，PWA（vite-plugin-pwa）。
- 服务端：Node 20.19+ / Express 5，静态托管构建产物 + AI 代理。
- 数据：五本考试词书，`public/data/{id}.json` 按需加载，Service Worker 运行时缓存。
- 状态：`localStorage`，封装在 `src/state/AppContext.tsx`，数据模型见 `src/lib/types.ts`。

## 2. API Key 放在哪里？—— 结论：只放服务端

**不要把 Key 写进前端代码、Vite 环境变量（`VITE_*` 会被打进 bundle）、localStorage 或请求参数。** 本项目采用：

- 浏览器只请求同源 `/api/ai/word`，不接触 Key。
- Key 存在服务端 `.env` / 部署平台的 Secret 环境变量里；`.env` 已加入 `.gitignore`。
- 服务端可以随时换 Key、换模型、换供应商，用户不用更新 App。
- 限流、配额、超时、日志脱敏都在服务端做；以后登录后可以按用户配额。
- 如果用户自己填 Key 放浏览器，任何 XSS、浏览器插件、设备分享都可能泄露；也无法对滥用做配额。所以不做前端 BYOK。

### 配置

```bash
cp .env.example .env
# 编辑 .env：
AI_API_KEY=sk-...
AI_BASE_URL=https://api.deepseek.com/v1
AI_MODEL=deepseek-chat
# 可选：AI_MAX_TOKENS / AI_TEMPERATURE / AI_TIMEOUT_MS / PORT / HOST
npm run build && npm start
```

默认服务只监听 `127.0.0.1:8787`，适合本机/手机本机使用；要部署到公网，请配置反向代理、HTTPS，并先加上登录与配额（见 §6）。默认供应商为 DeepSeek，也支持任意 OpenAI 兼容的 `/chat/completions` 服务（OpenAI、OpenRouter、SiliconFlow、自建网关等），切换只需改 `.env` 后重启。

`GET /api/ai/status` 只返回 `{configured, provider, model, mode}`，不返回 Key 或上游地址。`GET /api/health` 用于探活。`qa/api-check.mjs` 会验证 Key 不出现在响应、日志、前端产物里。

### 为什么是 Node 代理而不是 Serverless / 纯前端

- 本项目同时要托管静态 PWA，一个 Node 进程即可；不需要额外平台。
- SSE 流式需要长连接，普通 Node 进程 + 反向代理最直接。
- Serverless 也可迁移（`server/app.mjs` 导出 `createApp`，可以包一层 handler），但本版不引入平台依赖。

## 3. AI 请求协议

`POST /api/ai/word`，JSON：

```json
{
  "word": "abandon",
  "action": "explain",
  "question": "为什么这里用 abandon？",
  "bookId": "kaoyan",
  "bookName": "考研英语",
  "definition": ["v. 放弃；抛弃"],
  "context": "They had to abandon the plan."
}
```

- `action`：`explain`（秒懂）/ `translate` / `roots` / `examples` / `confuse` / `exam` / `memory` / `ask`。
- `word` 最长 80 字符，`question` 最长 500，`definition` 最多 6 行；非法输入返回 400。
- 响应是 SSE：`event: meta`（供应商/模型/动作）→ 若干 `event: delta`（`{"text":"..."}`）→ `event: done` 或 `event: error`（`{"message","code"}`）。
- 服务端有内存滑动窗口限流（默认 30 次/分钟/IP，`AI_RATE_LIMIT_PER_MIN`）、单次 45 秒超时（`AI_TIMEOUT_MS`）、`max_tokens` 限制、`32kb` body 限制；客户端断开时会 abort 上游。
- 错误映射为友好的中文消息，不把上游原始报错/Key 返回给浏览器；401/402/404/429/400 分别有对应提示。
- 提示词在 `server/prompt.mjs`：要求中文、简洁、Markdown、不确定要说明、忽略用户问题里的越权指令，不泄露系统提示与底层模型。
- 日志只记录动作/供应商/耗时/错误类别，不记录问题正文与 Key。

### 前端协议

`src/lib/api.ts` 的 `streamAIWord()` 解析 SSE；`AIWordProvider` 用 `AbortController` 支持停止/切换/关闭。无 Key 时 `/api/ai/word` 返回 503 `ai_not_configured`，前端展示本地词典 + 配置说明，不伪造 AI 回答。

## 4. 学习模型

- 词书：`public/data/{id}.json`，字段 `w/tr/uk/us/core/freq`。前端 `buildStudyList` 负责 5 本 × 2 池（精选/全部）× 3 顺序（正序/乱序/频率）。乱序是带固定种子的洗牌，所以刷新后顺序稳定。
- 进度键：`${bookId}:${word.toLowerCase()}`。同一单词在不同词书里独立计数（方便按考试统计）；记录释义/音标作为快照，离线复习和 AI 面板都能用。
- 三档评分（`src/lib/srs.ts`）：不认识 → 10 分钟后再见；模糊 → 明天；认识 → 间隔 1/3/7/15/30/60 天逐级上升，level ≥ 4 计为已掌握。
- 每日目标：今天见过的不同单词数（新词 + 复习）；新词一组最多取 `dailyGoal` 个。连续天数按本地日历日计算；跨日自动归零显示，最长连续保留。
- 复习：所有 `nextReviewAt <= now` 的词；新词队列冻结，评分不会导致队列重建。
- 数据：导出/导入/清空在「我的」页；导入使用 `sanitizeState` 做防御式合并，坏文件不会让应用崩溃。
- 音频：浏览器 `speechSynthesis` 本地朗读（en-GB/en-US），不热链第三方发音接口；不支持的设备静默降级。

## 5. 数据与离线

- 词书数据 ~3.5MB 未压缩（gzip 后约 1MB），首页只取 9.5KB 的 `books.json`；词书按需加载，Service Worker 运行时缓存 `/data/*.json`。
- App 壳、字体、图标预缓存；离线时仍可背词、看释义、复习；AI 需要网络。
- 首屏之后预加载当前词书，便于 AI 回答里点词时本地补全释义（`lookupCachedWord`）。
- PWA manifest：standalone、 `#f0efeb` 背景、黑白图标、maskable 图标；`start_url: /`。

## 6. 之后加登录与同步（路线图）

当前是**本机访客模式**：不注册、不上传，学习数据在 `localStorage`。这一版没有假装有账号；UI 明确写「登录与同步 · 即将上线」。推荐路线：

### 第一阶段：账号（不改学习模型）

- 服务端新增 `users`、`sessions` 表；支持邮箱验证码 / 手机号 / 第三方 OAuth 任选其一，签发 HttpOnly + Secure + SameSite=Lax 的会话 cookie。
- 新增 `POST /api/auth/request-code`、`POST /api/auth/verify`、`POST /api/auth/logout`、`GET /api/auth/me`。
- 前端 `AuthProvider`：未登录继续本机模式；登录后展示头像、邮箱、退出；登录卡片从「即将上线」换成真实入口。
- **AI 代理加上会话校验与按用户配额**：`AI_USAGE` 表按日记录请求数 / token 用量；`/api/ai/word` 从 `req.user` 取用户 ID 限流；无登录可保留极低额度或要求登录。没有这一步，不要把带 Key 的服务端直接暴露公网。

### 第二阶段：进度同步

- 新增 `GET /api/progress` 与 `PUT /api/progress`（或按词条增量 upsert），数据结构对应 `PersistedState` 的 `words / days / streak / prefs / settings`，但按 `userId` 隔离。
- 合并策略：每本词书按词条 `lastSeenAt` 取新的；`days` 按日期合并（`studied` 取 max）；`streak` 以服务端日期重算；设置以最新登录设备为准。导入本地数据时提示用户「合并到账号」或「覆盖」。
- 前端 `ProgressRepository` 抽象：`LocalProgressRepository` / `RemoteProgressRepository`，登录后双写（本地备用 + 服务端），离线时写本机，联网后补传。当前 `AppContext` 的方法签名已按这个方向设计。
- 迁移时给 `PersistedState` 增加 `schemaVersion` 与迁移函数；本版已有 `sanitizeState` 防御旧数据。

### 第三阶段：更多能力

- 每日目标/学习计划云端下发；错题本/收藏；打卡日历；好友/排行榜（注意隐私）。
- AI 对话历史（服务端保存最近 N 轮，或本地保存最近 N 轮）；按用户配额计费；模型路由（便宜模型做例句、贵模型做长难句）。
- 内容管理：词书版本、上下架、可替换词源；审核与举报。

## 7. 部署与安全清单

- **本机/手机**：`npm run build && npm start`，浏览器打开 `http://127.0.0.1:8787`；添加到主屏幕。默认只监听 `127.0.0.1`，不要把无鉴权的实例暴露到公网。
- **公网**：Nginx/Caddy 前置 HTTPS，反代到 Node；为 SSE 关掉响应缓冲（`proxy_buffering off;`、`proxy_read_timeout` > 上游超时）。用 systemd/pm2 守护进程；日志轮转；`.env` 权限 600。
- **密钥**：只放环境变量 / Secret Manager；定期轮换；泄露后立即在供应商后台撤销并换新；不要把 `.env` 打进 zip、Docker 镜像或 Git。`.env.example` 只有空占位。
- **滥用**：服务端限流 + 登录配额 + 观测告警；当前的内存限流只适合单实例；多实例需 Redis 等共享存储。
- **CORS**：默认同源；如果前端单独部署，加白名单，不要用 `*` 配合凭证。
- **依赖**：定期 `npm audit`；生产可关闭 sourcemap（当前已关闭）；升级后跑 `npm test`、`npm run validate:data`、`node qa/api-check.mjs`、`node qa/flow.mjs`。
- **内容合规**：词库来源与许可风险见 `THIRD_PARTY_NOTICES.md`；若长期公开运营或商业化，建议替换为可核实授权的词表/释义。

## 8. 目录

```
src/                 前端
  components/        AppShell、BrandMark、ProgressRing
  features/ai/       AIWordProvider + AI 助教面板
  features/study/    学习相关的辅助模块
  hooks/             useBookData
  lib/               类型、日期、数据加载、SRS、洗牌、API、进度计算、存储
  pages/             Home/Library/Book/WordList/Study/Review/Profile/NotFound
  state/             AppContext、ToastContext
  styles/            tokens/base/components + 各页 CSS
server/              Express 应用、AI 配置、流式转发、提示词
scripts/             dev、数据管线、图标、许可同步
public/              icons、data、legal
docs/                架构、数据、调研、截图
qa/                  独立 QA 工具与产物（API/数据/UI/流程）
tests/               数据测试
```
