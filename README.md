# Gemi words

一款 **Local-First（本地离线优先）**、极简三档交互的开源背单词应用。底层采用开源 **FSRS** 间隔重复算法（`ts-fsrs`），支持基础词库与考纲词库、多词书同时学习、双语英/美发音、自定义词单导入与 JSON 全量备份迁移。

---

## 核心特性

- **极简三档刷词**：回忆态聚焦词形与音标，底部仅保留 **忘记 / 模糊 / 认识** 三个拇指热区（外加右上角一键「斩」）；揭晓态支持「记错了」当场改判与「撤销上一词」。
- **FSRS 科学记忆调度 + 防刷分保护**：同一单词当日忘记或模糊会在本轮 4～8 词后重现巩固，但仅在首次作答时写入 FSRS 长期调度，避免同日重刷导致间隔虚高。
- **内置 6 本离线考纲词书**：四级、六级、考研、雅思、托福、GRE（数据源自开源 `kajweb/dict`），下载一次后 100% 离线可用。
- **自定义词单自动补全**：粘贴或上传 TXT/CSV（兼容纯单词列表或墨墨导出文本），自动匹配本地 1.1 万+离线词典补全音标、释义与双语例句。
- **多端兼容、零服务器成本**：支持浏览器 PWA 安装（Android / iPhone / 桌面端）以及 Capacitor 打包为原生 Android APK；数据全部存在本地 IndexedDB，支持 JSON 导出与智能合并恢复。

---

## 本地开发与运行

```bash
# 1. 安装依赖
npm install

# 2. 运行单元测试
npm test

# 3. 启动本地开发服务器
npm run dev

# 4. 构建生产包（含 PWA Service Worker）
npm run build
```

如需重新生成或更新 `public/dicts/` 下的离线词库：

```bash
python scripts/build_dicts.py
```

---

## 安装到手机

### 方式一：浏览器 PWA 直接安装（免签名，Android / iPhone 通用）

1. 将 `npm run build` 生成的 `dist/` 部署到任意静态托管（如 Cloudflare Pages、Vercel、GitHub Pages）。
2. 在手机 Chrome / Safari 打开网址，选择「添加到主屏幕」，即可像原生 App 一样全屏离线背词。

### 方式二：一键云端打包 Android APK（无需本机装 Android Studio）

项目已内置 [android-apk.yml](.github/workflows/android-apk.yml) GitHub Actions 工作流：

1. 将本仓库推送到 GitHub（`main` 或 `master` 分支）。
2. 打开 GitHub 仓库的 **Actions** 页面（也可手动点击 **Run workflow**）。
3. 构建完成后，在 Artifact 中下载 `memoflow-debug-apk` 解压得到 `app-debug.apk`，直接发给朋友安装即可。

### 方式三：本机编译 Android APK（需安装 Android Studio / SDK）

```bash
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
# 输出路径: android/app/build/outputs/apk/debug/app-debug.apk
```
