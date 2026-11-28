# AGENTS.md

🐍 贪吃蛇多人在线游戏 —— 纯静态前端（HTML5 Canvas + 原生 JavaScript），接入 Firebase 实时数据库与 EmailJS，支持用户系统、排行榜、成就、皮肤、道具和多人房间对战。无构建步骤、无打包器、无 CI 配置。

## 环境与命令

- 安装依赖：`npm install`（唯一依赖 `playwright`，仅用于浏览器自动化；项目本身不需要构建）
- 本地预览：`npx serve -l 3000` → http://localhost:3000
  - `service-worker.js` 的缓存清单与 `manifest.json` 的 `start_url` / `scope` **均使用相对路径**，基准分别是 SW 脚本自身 URL 与 manifest URL。因此部署在任意子路径（GitHub Pages 的 `/snake-game/`）或根路径下都能正确解析，换托管平台无需改代码
  - 第三方依赖（Firebase SDK / EmailJS）已本地化到 `vendor/`，页面**不再请求任何境外 CDN**；断网时由 Service Worker 从缓存供给
- 语法校验（项目无 lint/typecheck 配置，提交前必跑）：`node --check snake.js`、`node --check firebase.js`、`node --check config.js`、`node --check service-worker.js`；改到 `vendor/` 下的文件时加跑 `node --check vendor/*.js`
- 自动化测试：`npx playwright test` 运行 `tests/e2e.spec.js`（Playwright Test，配置见 `playwright.config.js`）。覆盖**正常态 / SDK 缺失 / RTDB 不可达 / 断网离线**四个场景，测试自带静态服务器（随机端口），不需要 `npx serve`；改动 Firebase / Service Worker / `vendor/` 后必须跑一遍
- 部署：GitHub Pages 走 `gh-pages` 分支（线上 `https://acientemple.github.io/snake-game/`，**国内访问不稳定**）；Vercel 走 `vercel.json`（`buildCommand: null`、`outputDirectory: "."`，整目录原样发布）；另有阿里云 OSS 手动同步

## 目录与关键文件

线上真正生效的文件（改这些才影响玩家）：

- `index.html` — 唯一入口页面（559 行），加载 `vendor/` 下的 Firebase SDK / EmailJS + `firebase.js` + `snake.js?v=1.3.4`
- `snake.js` — 全部游戏逻辑（5784 行），三个类：`AuthSystem`、`SnakeGame`、`MultiplayerManager`；经典脚本作用域，靠 `window.*` 暴露全局对象
- `firebase.js` — `firebaseConfig` + `FirebaseDB`（用户/成绩）+ `RoomManager`（房间与 `gameStates/` 实时对局）；**顶部有 SDK 可用性检测与本地降级逻辑**，动这块前先读下面「降级与离线机制」
- `vendor/` — **本地化的第三方运行时依赖**（Firebase SDK 9.22.0、EmailJS browser 3.12.1）。版本、SHA-256、上游来源与更新流程见 `vendor/README.md`；**只增不改**
- `styles.css` — 全站样式（含 iPad Safari 全屏兼容）
- `service-worker.js` / `manifest.json` — PWA 离线缓存与应用清单
- `config.js` — **当前是孤儿文件**：定义了 `GAME_CONFIG`，但没有任何页面用 `<script src="config.js">` 引用，且它用 `export default`（ESM）而页面没有 `type="module"`，直接引入会报错。改配置前先确认引用方

历史遗留 / 临时页面，**不要**当成线上代码去改：

- `index_backup.html`、`index2.html`、`index-20260310-firebase.html`、`snake-20260310-firebase.js`、`README-20260310.md`
- `test-*.html`、`*-test.html`、`auto-login.html`、`debug-login.html`、`import-firebase.html`、`reset-password.html` — 手工调试用的临时页

辅助目录：

- `tests/` — 端到端回归测试（`tests/e2e.spec.js`），与下面「降级与离线机制」一一对应；改 Firebase / SW / `vendor/` 后必须跑
- `playwright.config.js` — Playwright Test 配置（`testDir: ./tests`、单测超时 180 秒）
- `memory/MEMORY.md` — 项目记忆（当前版本号、部署地址、版本号规则），动版本策略前先读它
- `.serena/` — Serena MCP 项目配置（`project_name: snake-game`，语言服务 typescript）
- `.claude/settings.local.json` — 本地工具权限白名单（该文件目前被 git 跟踪）
- `node_modules/` — 见下方 Security

## 降级与离线机制

改动 Firebase 相关代码前必须理解这一节，否则很容易把「远端不可达」又变成白屏：

- `firebase.js` 顶部先做 SDK 存在性检测。SDK 缺失时装一个空实现桩（stub）、`window.useFirebase` 置 `false`，**页面照常启动** —— 不会因为 `firebase.initializeApp` 抛 `ReferenceError` 而让整个 `firebase.js` 中断、`snake.js` 连锁失败
- 所有远端读写都套了 `FIREBASE_TIMEOUT`（6 秒）超时保护。网络不可达时 Firebase 的 `once('value')` 会无限重试、永不回调（SDK 只负责重连，不会给 `once` 报错），没有超时保护会把「初始化」和「开始游戏」直接卡死
- 读超时**不是**返回空数据，而是返回 **localStorage 本地镜像**（`snake-users` / `snake-records` / `snake-top-records` / `snake-badwords` / `snake-achievements-<用户名>`）。否则上层 `localStorage.setItem(key, JSON.stringify(x || {}))` 会把玩家本地数据覆盖成空
- 远端一旦确认不可达，本会话后续读写直接走本地镜像，不再每次干等超时
- 写超时按「已存本地」处理：此时数据早已写进 localStorage，只是没同步到服务端
- 调用方自带错误回调时走错误分支、不回填本地数据；没有错误回调时才回填本地镜像 —— 这是为了让登录等敏感流程不会用过期数据放行
- Service Worker 的预缓存清单包含 `vendor/*.js` 与 `firebase.js`，**断网也能启动并游玩**

## 代码风格

- 4 空格缩进、单引号、分号结尾；无 ESLint/Prettier 配置，靠人工保持一致
- 注释、日志、UI 文案一律用中文；`console.log` 调试输出是既有习惯，改动附近逻辑时保持同样的日志粒度
- 脚本以经典 `<script>` 加载（非 module），除 `config.js` 外不要引入 `import` / `export`
- 状态集中在类实例上（`this.users`、`this.currentRoomId` 等），DOM 用 `document.getElementById` 直取；新增 UI 时沿用 `index.html` 现有的 id 命名习惯
- 文件为 CRLF 换行，编辑时保持原换行符。唯一例外是 `vendor/*.js`（上游原始副本，保持 LF，详见「安全」一节）

## 版本号约定

当前版本 `1.3.4`。版本号出现在 4 处，改版本必须同步更新，漏改一处会导致线上缓存不失效或版本显示错乱：

1. `snake.js` 顶部注释 `// 版本: 1.3.4 (2026-11-29)` 及其下方更新日志
2. `snake.js` 内的 `console.log('游戏版本: …')`
3. `index.html` 的 `snake.js?v=1.3.4` 缓存破坏参数
4. `memory/MEMORY.md` 的「当前版本」

另有一处独立于版本号的缓存号：`service-worker.js` 的 `CACHE_NAME`（当前 `snake-game-v3`）。**预缓存清单增删文件、`index.html` 变更、或 `firebase.js` 内容变更后必须同步升 `CACHE_NAME`** —— `index.html` 与 `firebase.js` 都会命中 SW 缓存且没有 `?v=` 参数，不升缓存号老用户会一直用旧副本（`activate` 事件只删除与当前 `CACHE_NAME` 不同的缓存）。

注：仓库里已有 `v1.4.0` / `v1.5.0` 标签，但代码内版本号仍是 `1.3.4`，两者已不一致 —— 以代码内四处为准，并在提交时说明。

按 `memory/MEMORY.md` 的规则：**推送后不要主动升版本号**，只有重大功能更新或距上次更新已久时才提醒用户建版本。

## 分支与提交

- `master` 是默认分支（`origin/HEAD -> origin/master`），`gh-pages` 是 GitHub Pages 发布分支
- 两分支已于 2026-11-29 重新同步（内容一致）：`gh-pages` 侧独有的「Firebase 可用性检查与初始化错误处理」已回合到 `master`。改动前仍先 `git fetch && git log --oneline master..gh-pages` 确认是否分叉，合并时保留两侧修复
- 提交信息用中文 + 语义前缀：`修复: …`、`添加 …`、`改进 …: …`（见历史记录）
- 不要直接在 `gh-pages` 上开发

## 安全

- 项目没有 `.env`；`firebase.js` 里的 `projectId` / `databaseURL` 是 Firebase Web SDK 的客户端公开配置，真正的防护在数据库安全规则 —— 但仓库里**没有**规则文件（`firebase.json` / `database.rules.json` 均不存在），规则只在 Firebase 控制台维护，改数据模型时务必同步核对线上规则
- `snake.js` 会从公开地址 `https://acientemple.github.io/snake-game/token-config.json` 拉取共享 GitHub token（`ghp_`）并存进 `localStorage`。这是共享凭据的公开暴露面：不要提交任何真实 token，不要新增同类公开 token 分发端点；该地址当前返回 404
- `.gitattributes` 里 `vendor/*.js -text` 关闭了换行符转换，用于保证 vendor 文件与上游**字节级一致**（SHA-256 记在 `vendor/README.md`）。**不要删这条** —— 仓库 `core.autocrlf=true`，一旦删掉，检出时 LF 会被转成 CRLF，全部校验值失效
- `.gitignore` 已忽略 `node_modules/`；2026-11-29 已用 `git rm -r --cached node_modules` 把早期误提交的 2756 个 `node_modules` 文件移出索引（**本地文件保留**，依赖照常可用）。**不要新增依赖文件进版本库**
- 敏感词过滤列表（`getBadWords()`）属于用户可见内容的输入过滤，改动时不要当普通文案随意增删

## 验证清单

改动后至少确认：

1. `node --check` 四个 JS 文件全部通过
2. `npx playwright test` 全部通过（正常态 / SDK 缺失 / RTDB 不可达 / 断网离线）
3. `npx serve -l 3000` 打开首页，控制台无报错，方向键 / WASD 可移动、空格暂停、F 全屏正常
4. 涉及登录 / 排行榜 / 多人房间的改动需要 Firebase 凭据；多人房间要在两个浏览器会话同时进入同一 roomId 才能验证
5. 涉及 `firebase.js` / `service-worker.js` / `vendor/` 的改动要额外验证断网场景：加载一次后断网刷新，页面仍能初始化、游客模式可进入、方向键可移动（这是 PWA 离线能力的实际检验，已被 `tests/e2e.spec.js` 的 D 场景覆盖）
6. 涉及 `vendor/` 的改动要复核 SHA-256 与 `vendor/README.md` 一致
