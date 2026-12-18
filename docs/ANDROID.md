# 墨词 Moci · Android 构建与运行

> 当前发布：从 [GitHub Releases](https://github.com/xupy6/moci/releases/latest) 下载 `Moci-v0.1.0-debug.apk`（约 6 MB，debug 签名，minSdk 23 / target 35，应用名「墨词」，包名 `app.moci`）；本地构建产物路径为 `release/Moci-v0.1.0-debug.apk`。

## 它是什么

- **跨平台方案**：界面与 PWA 完全共用（React + TypeScript + Vite 构建），通过 **Capacitor 7** 打包成 Android App；Android 宿主入口是 Kotlin（`android/app/src/main/java/app/moci/MainActivity.kt`）。
- 不是纯 Kotlin/Compose 原生 UI：按「Kotlin 或跨平台」采用了跨平台路线。词库/学习/AI 逻辑仍由同一套 Web 代码提供，Android 侧负责 WebView 容器、图标、启动屏与原生生命周期。
- 词库、学习进度和离线学习都在 APK 内；**AI 需要服务端**（Key 永远不下发到 APK）。

## 安装与使用

1. 从 [Releases](https://github.com/xupy6/moci/releases/latest) 或本地 `release/Moci-v0.1.0-debug.apk` 获取 APK，传到 Android 手机。
2. 允许浏览器/文件管理器「安装未知应用」，点击 APK 安装。包名为 `app.moci`，可与旧版并存时注意卸载旧包。
3. 首次打开会显示启动屏和首页；五本词书与学习功能离线可用。
4. 要用 AI：
   - 在同一台手机上启动本项目后端：`cd moci && npm start`（默认 `http://127.0.0.1:8787`）。
   - 在 `moci/.env` 填 `AI_API_KEY`（以及可选的 `AI_BASE_URL`、`AI_MODEL`）后重启后端；APK 的 AI 面板会自动从「离线词典」变为「AI 在线」。
   - APK 通过 `http://127.0.0.1:8787` 请求 AI；服务端 CORS 只放行 Capacitor 本地来源（`http://localhost`、`https://localhost`、`capacitor://localhost`）和 `http://127.0.0.1:8787`。
5. 想部署到另一台机器/公网：用 `MOCI_NATIVE_API_BASE=https://api.example.com npm run android:apk` 重新打包。公网服务必须 HTTPS，并先做登录/配额（见 `docs/ARCHITECTURE.md` §6）；不要直接把本机无鉴权服务暴露公网。

> `debug` 签名仅适合自用/内测；上架或长期分发前请用自己的 release keystore 签名并改用 HTTPS 后端。

## 重新构建

环境：Node ≥ 24、JDK 21、Android SDK（platform 35、build-tools 35、platform-tools）。本项目在 ARM64 Linux 上使用 `/opt/android-arm64/aapt2` 覆盖 AAPT2。

```bash
cd moci
npm install
# 确保 Android SDK 路径：
#   android/local.properties 或 ANDROID_HOME；默认 android/local.properties 写 sdk.dir=/opt/android-sdk
npm run android:apk
```

脚本 `scripts/build-apk.mjs` 会依次：

1. `npm run build:android-web`：用 `VITE_API_BASE_URL=http://127.0.0.1:8787` 构建到 `dist-native/`（可用 `MOCI_NATIVE_API_BASE` 覆盖）；
2. `npx cap sync android`：把资源、插件、`capacitor.config.json` 复制进 `android/`；
3. `./gradlew assembleDebug`；若系统存在 `/opt/android-arm64/aapt2`，自动加 `-Pandroid.aapt2FromMavenOverride=...`；
4. 把 `app-debug.apk` 复制为 `release/Moci-v0.1.0-debug.apk`。

如果本机没有 `android/local.properties`，创建它：

```properties
sdk.dir=/opt/android-sdk
```

JDK 21 可通过 `apt-get install -y openjdk-21-jdk-headless` 安装；若默认 `JAVA_HOME` 不是 21，构建脚本会尝试 `/usr/lib/jvm/java-21-openjdk-arm64`。

### 手动等价命令

```bash
npm run build:android-web
npx cap sync android
cd android
JAVA_HOME=/usr/lib/jvm/java-21-openjdk-arm64 ./gradlew assembleDebug \
  -Pandroid.aapt2FromMavenOverride=/opt/android-arm64/aapt2
# 产物：android/app/build/outputs/apk/debug/app-debug.apk
```

## 已做的 Android 改造

- 应用名/包名/版本：`墨词` / `app.moci` / `0.1.0`。
- 图标：从 `public/icons/icon-source-1024.png` 生成 legacy/round/adaptive foreground（`scripts/make_android_icons.py`），背景色 `#0B0B0C`，轨道与圆点带暖色（`#FFE7CD` / `#D98F61`）；启动屏改为暖纸色底 + 墨词图标。
- 明文访问：`AndroidManifest.xml` 设 `android:usesCleartextTraffic="true"`，仅用于本地 `127.0.0.1` AI 代理；`capacitor.config.ts` 使用 `androidScheme: 'http'` 与 `cleartext: true`，避免 WebView 混合内容拦截。
- CORS：`server/app.mjs` 默认只放行 Capacitor 本地来源；`qa/api-check.mjs` 验证未出现通配 CORS。
- Kotlin 入口：`MainActivity.kt` 继承 `BridgeActivity`；移除了同名的 Java 入口，增加 `kotlin-android` 插件与 stdlib。
- 构建脚本：`scripts/build-apk.mjs`，已在本次交付中执行。

## 验证边界（请知悉）

- 本环境无法连接手机/模拟器（DSH 手机操控不可用），因此 **APK 的安装与真机 WebView 交互未在设备上实测**；已验证：Gradle 构建成功、`aapt2 dump badging` 的包名/版本/应用名/SDK 正确、APK 内含最新 `dist-native` 资源与图标、Web 端 261 项端到端验收全部通过。
- APK 内 WebView 与 PWA 的差异主要在：安全区域（WebView 是否让出状态栏）、软键盘弹出、系统返回键、文件下载（导出数据）等。页面已使用 `env(safe-area-inset-*)` 和 100dvh；如真机发现细节问题，按设备反馈再修。
- 已验证模拟：用第 8 节的方法或本地 `http://localhost` 调用 `http://127.0.0.1:8787` 时 CORS 预检返回 204 且带允许头。
- 已知限制：Capacitor 壳的 AI 依赖同机后端；换设备/公网需重新打包并部署后端。离线 AI 不工作（但离线词典可用）。

## 与 Web/PWA 的关系

| | PWA（`npm start`，:8787） | Android APK |
| --- | --- | --- |
| 界面/功能 | 同一套代码 | 同一套代码（构建到 `dist-native`） |
| AI | 同源 `/api` | `http://127.0.0.1:8787`（CORS） |
| 安装 | 浏览器「安装应用」 | 直接安装 APK |
| 更新 | 刷新/重新部署即生效 | 重新 `npm run android:apk` 并安装 |
| 离线 | SW 缓存 | 内置静态资源 + SW |

## 许可与来源

- 词库：Qwerty Learner（GPL-3.0，commit `06dcad0c3dfc25e709dfe0413483c03d4277f8da`）；词频：wordfreq 3.1.1（Apache-2.0 / CC-BY-SA-4.0）；详见 `THIRD_PARTY_NOTICES.md`、`docs/DATA.md`。
- Android 打包：Capacitor 7.6.11（MIT）及其模板；Android 工程为 Capacitor 生成的模板改造。
- 评估过的 Kotlin/Compose 同类项目：[english__app](https://github.com/GuGuGuGun/english__app)（Apache-2.0，已在本机构建验证），未直接复制其代码；仅作为纯原生备选基础记录。
- 本项目整体以 GPL-3.0-or-later 发布；Capacitor 模板/依赖保留各自许可。
