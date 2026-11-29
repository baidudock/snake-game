# AGENTS.md

🐍 贪吃蛇多人在线游戏 —— 纯静态前端（HTML5 Canvas + 原生 JavaScript），接入 Firebase 实时数据库与 EmailJS，支持用户系统、排行榜、成就、皮肤、道具和多人房间对战。无打包器、无编译步骤（部署产物由 `scripts/build-deploy.js` 原样复制现成文件生成）。

## 环境与命令

- 安装依赖：`npm install`（唯一依赖 `playwright`，仅用于浏览器自动化；项目本身不需要构建）
- 本地预览：`npx serve -l 3000` → http://localhost:3000
  - `service-worker.js` 的缓存清单与 `manifest.json` 的 `start_url` / `scope` **均使用相对路径**，基准分别是 SW 脚本自身 URL 与 manifest URL。因此部署在任意子路径（GitHub Pages 的 `/snake-game/`）或根路径下都能正确解析，换托管平台无需改代码
  - 第三方依赖（Firebase SDK / EmailJS）已本地化到 `vendor/`，页面**不再请求任何境外 CDN**；断网时由 Service Worker 从缓存供给
- 语法校验（项目无 lint/typecheck 配置，提交前必跑）：`node --check snake.js`、`node --check firebase.js`、`node --check config.js`、`node --check service-worker.js`；改到 `vendor/` 下的文件时加跑 `node --check vendor/*.js`
- 自动化测试：`npx playwright test` 运行 `tests/e2e.spec.js`（Playwright Test，配置见 `playwright.config.js`）。覆盖**正常态 / SDK 缺失 / RTDB 不可达 / 断网离线**四个场景，测试自带静态服务器（随机端口），不需要 `npx serve`；改动 Firebase / Service Worker / `vendor/` 后必须跑一遍
- 部署产物构建：`npm run build:deploy` → `dist/`（10 个线上生效文件 + 部署版 `edgeone.json`），详见「部署与托管」一节
- 部署：GitHub Pages 走 `gh-pages` 分支（线上 `https://acientemple.github.io/snake-game/`，**国内访问不稳定**）；Vercel 走 `vercel.json`（`buildCommand: null`、`outputDirectory: "."`，整目录原样发布）；腾讯云 EdgeOne Makers 走 `edgeone.json` + `dist/`（详见「部署与托管」）；另有阿里云 OSS 手动同步

## 目录与关键文件

线上真正生效的文件（改这些才影响玩家）：

- `index.html` — 唯一入口页面（559 行），加载 `vendor/` 下的 Firebase SDK / EmailJS + `firebase.js` + `snake.js?v=1.3.4`
- `README.html` — 「📖 使用说明」按钮打开的独立说明页（962 行，纯静态、无任何外链）。**必须进 `dist/`**：EdgeOne 的 `rewrites` 把 `/*` 回退到 `/index.html`，缺这个文件时点「使用说明」会被重写成首页而不是说明页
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
- `edgeone.json` — EdgeOne Makers 平台配置（**平台从仓库构建**时用）
- `scripts/build-deploy.js` — 生成 `dist/` 部署产物（`npm run build:deploy`）
- `.github/workflows/deploy-edgeone.yml` — EdgeOne 自动部署工作流（密钥走仓库 Secret）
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

## 部署与托管

线上有三条线路，互为备份，不要因为新增一条就删掉旧的：

| 线路 | 发布内容 | 状态 |
| --- | --- | --- |
| GitHub Pages | `gh-pages` 分支整目录 | `https://acientemple.github.io/snake-game/`；**国内免 VPN 首选入口**（直连实测未被 SNI 过滤，首页与全部子资源 200、约 0.9s），但海外托管，速度一般 |
| 腾讯云 EdgeOne Makers | `dist/`（10 个站点文件） | `https://snake-game.de5.net`（自有域名 + 免费 HTTPS，已强制 HTTPS）；**加速线路**，约 91% 国内节点可用，其余因 DNSHE 后缀被 SNI 过滤（见下） |
| Vercel | `vercel.json`，整目录原样发布 | 免费额度内可用；`vercel.app` 后缀在国内被 SNI 过滤，不作为国内入口 |

### EdgeOne 线上现状

| 项 | 值 |
| --- | --- |
| 账号 | 库*西（APPID `1544637348`） |
| 工作空间 | `makers-workspace`（`zone-3xztkp76ivtu`，免费版） |
| 项目 | `snake-game`（`makers-2hjhxr3iull2`），加速区域 **overseas**（全球可用区，不含中国大陆，免备案） |
| **正式域名** | **`https://snake-game.de5.net`** —— 已绑定、状态「已生效」、已配免费证书、已强制 HTTPS（HTTP → 302） |
| 域名 CNAME | `snake-game.de5.net.pages.dnsoe4.com` |
| HTTPS 证书 | EdgeOne 免费证书（自动申请 / 自动续签），TrustAsia DV TLS RSA CA 2025，RSA 2048，到期前 15 天自动更新 |
| 默认域名 | `https://snake-game-14u3o2wg.edgeone.dev` —— 大陆访问 **401**（`X-EOP-MSG: eo_time missing`），**仅供内部调试** |
| 预览地址 | `https://snake-game-<部署ID>.edgeone.dev?eo_token=…&eo_time=…`，**3 小时有效**，控制台「构建部署 → 预览」可取 |
| 控制台 | https://console.cloud.tencent.com/edgeone/makers/zone-3xztkp76ivtu/makers-2hjhxr3iull2 |

CLI 已登录（凭据在 `~/.edgeone`），后续部署直接：

```powershell
npm run build:deploy
edgeone makers deploy ./dist -n snake-game --area overseas --json
```

### 自有域名（DNSHE 免费二级域名）

| 项 | 值 |
| --- | --- |
| 域名 | `snake-game.de5.net`，DNSHE 注册，domain_id `5566474896` |
| 到期 | **2027-11-29**（默认注册期 1 年） |
| 权威 NS | `a.ns.dnshe.org` / `b.ns.dnshe.org` |
| DNS 记录 | `@ CNAME snake-game.de5.net.pages.dnsoe4.com`（TTL 600）；`edgeonereclaim TXT reclaim-…`（EdgeOne 归属权验证用，可保留） |
| 续期 | 到期前 180 天内可免费续期；「功能中心 → 域名永久升级」可转永久；未续期过赎回期或违规会删除 |
| 账号额度 | 5 个域名，同账号另有 `zj3.ccwu.cc`、`gastation.ccwu.cc` |

**这是过渡方案**：免费域名不归本人所有、默认 1 年需续期、不能 ICP 备案。长期运营应购买自有域名（买了也先用 overseas 区域，不必等备案，备案完再切含大陆区域）。

**DNSHE 注册页有 bug**：「确认注册」按钮的 submit 处理器只触发 `ajax_registration_requirements`，不发注册请求。绕过办法：

```js
const fd = new FormData(document.getElementById('registerForm'));
fd.set('domain_action', 'register');
await window.CFDomainListAjax.requestDomainAction(fd);  // 返回 domains_html，含新域名行
```

### EdgeOne 绑定自定义域名的实测流程

按此顺序操作，已完整跑通一次：

1. 控制台「域名管理 → 添加自定义域名」→ 填 `snake-game.de5.net` → 关联环境「生产」→ 下一步
2. **归属权验证 TXT**：EdgeOne 控制台显示的解析内容是 `edgeonereclaim.snake-game`（少一段），但接口 `VerifyDomainOwnership` 实际要求查询 **FQDN `edgeonereclaim.snake-game.de5.net`**。按 FQDN 建 TXT（记录名填 `edgeonereclaim`）才能通过
3. 点「验证」→ 接口返回 `"Status":"success"`，行状态转「部署中」
4. 等 EdgeOne 给出 CNAME 目标（从 `DescribePagesResources` 的 `Cname` 字段取，本项目为 `snake-game.de5.net.pages.dnsoe4.com`），在 DNSHE 建 `@ CNAME` 指向它
5. DNS 传播后状态自动转「已生效」
6. 「HTTPS 配置 → 配置 → 申请免费证书 → 自动验证 → 保存」，约 1-2 分钟签发并显示「已部署」
7. 勾选「强制 HTTPS」→ 弹出「强制 HTTPS 配置」对话框（配置状态勾选、重定向方式 302）→ 保存

**坑**：DNSHE 的记录名是相对当前域名拼接的 —— `edgeonereclaim` → `edgeonereclaim.snake-game.de5.net`，`@` → `snake-game.de5.net`。

### ⚠️ DNSHE 免费域名后缀被国际出口按 SNI 过滤（重要）

**现象**：本机（上海 China Mobile 出口 `39.182.6.145`）**直连** `snake-game.de5.net` 在 TLS 握手阶段被 RST（`ECONNRESET`，应用层完全无响应），走代理则 200 正常。

**判别实验**：Node `tls.connect` 直连**同一个** EdgeOne IP（`43.174.246.115` / `43.174.247.115`），只换 SNI，各测 8 次：

| SNI | 通过率 | 判定 |
| --- | --- | --- |
| `snake-game.de5.net` | **0/8（全部 RST）** | **被拦截（确定性）** |
| `snake-game.us.ci` / `cc.cd` / `new.tg` / `kz.ci` / `xyz.ci` / `ccwu.cc` | 0/2~2/2（全部 RST） | **被拦截 —— DNSHE 全部免费后缀** |
| `snake-game.pc.ci` | 7/8（失败为超时非 RST） | 未拦截 |
| `snake-game.cn.mt` | 6/8（失败为超时非 RST） | 未拦截 |
| `snake-game.eu.org` | 5/8 | 未拦截 |
| `snake-game.example.com`（对照组基线） | 5/8 | 基线本身就有超时 |
| `snake-game.workers.dev` / `vercel.app` / `netlify.app` | 0/2（全部 RST） | 被拦截 |
| `snake-game.pages.dev` / `acientemple.github.io` / `foo.net` / `foo.cn` | 全部 OK | 未拦截 |

**结论**：这是链路层按 SNI 做的域名过滤，命中的是 **DNSHE 免费域名后缀**（`de5.net` / `ccwu.cc` / `us.ci` 等 abused 严重的免费后缀），**不是 EdgeOne 的策略，也不是站点故障**。对照组基线 5/8 说明「超时」是常态噪声，只有 RST 才是拦截信号。

**影响面（itdog HTTPS 实测，335 个国内节点）**：**306 个返回 200、29 个失败**（约 91% 可用）。规律非常清晰：

- 解析到**国内 CDN IP** 的节点（`61.129.7.47` / `183.3.226.35` / `111.30.144.71` / `58.250.137.36` / `123.151.137.18` / `58.247.214.47`）→ 流量不出境，**不受过滤影响，全部 200**
- 解析到**海外 Anycast IP** 的节点（`43.174.246.115` / `43.174.247.115`）→ 流量走国际出口，**被 SNI 过滤后 RST**
- 失败的 29 个几乎全是**中国移动**节点，少数联通 —— 移动的解析器更容易把该域名调度到海外 Anycast 集群

**为什么不能靠 DNS 绕过**：EdgeOne 的 GeoDNS 按 ECS 解析，上述国内 IP 是**按省份/运营商的边缘节点**（itdog 节点与响应 IP 的省份一一对应），换节点也会变。DNSHE 只有 `us.ci` 与 `cn.mt` 两个后缀支持按运营商分线路，`de5.net` 不支持；把 A 记录钉死到某几个节点会漏掉其他省份的用户。

**为什么不能靠加速区域绕过**：`--area global`（全球可用区含中国大陆）确实让默认域名解析到**国内 IP**（`117.185.125.194`）且不被过滤，**但控制台对自定义域名强制要求 ICP 备案**（输入域名后「下一步」置灰，表单标记 `is-error`，提示「检测到当前域名未在工信部备案，将无法被顺利添加」）。免费 DNSHE 子域名没有注册商实名认证，**无法备案**。另外加速区域在**项目创建时固定**，`edgeone makers deploy --area global` 对已有项目无效（区域仍是「全球可用区（不含中国大陆）」）。

**当前应对**（用户 2026-11-29 决定：维持现状，不动域名）：**GitHub Pages 作为国内免 VPN 首选入口**（`acientemple.github.io` 直连实测未被拦截，首页与全部子资源 200、约 0.9s）；`snake-game.de5.net` 保留为**加速线路**（可用节点走国内 CDN，速度更快）。README 与「使用说明」页都已标注两个地址与「打不开就换另一个」。

**两条可选的根治路径**（都需用户付费/授权）：
- **DNSHE 注册 `snake-game.pc.ci`** —— 一次性 **$3.00**，**续期免费**，不占注册配额。已实测该后缀未被拦截；绑定到现有项目后，那 9% 拿到海外 Anycast IP 的用户也能连上（走境外节点，慢但可用）
- **买自有域名**（.com 约 ¥60/年）—— 同样不被拦截，且**可 ICP 备案**，备案后能把 EdgeOne 切到「含中国大陆」区域拿真正的大陆节点加速

> 注：端口 80 直连海外 Anycast IP 在本机整体不通（换任意 Host 均失败），但 443 正常。已开启强制 HTTPS，不影响使用。

### EdgeOne 部署链路

- `edgeone.json` — 平台配置，**两种用法字段不同，不要混用**：
  - **平台从仓库构建**：保留 `buildCommand: node scripts/build-deploy.js` + `outputDirectory: ./dist`，EdgeOne 克隆仓库后自己跑构建
  - **直接上传产物目录**：上传的目录里必须自带 `edgeone.json`，但**只能有 `name` + `rewrites`**，不能带 `buildCommand` / `outputDirectory` —— 平台会对上传包再跑一次构建，带着 `buildCommand` 会因为产物里没有 `scripts/` 而报 `Func build failed`（已实测）
- `scripts/build-deploy.js`（`npm run build:deploy`）— 把线上真正生效的 10 个文件复制到 `dist/`，并生成部署版 `dist/edgeone.json`（自动剥掉构建字段）。**不要把仓库根目录直接上传**：那里有 `node_modules/`、测试文件和 `debug-login.html` 等手工调试页，直接上传等于公开泄露
- **两条线路的字节不同属正常**：`dist/` 从本地工作区复制（`core.autocrlf=true` → **CRLF**），GitHub Pages 发布的是 git 提交内容（**LF**），所以同一文件在 EdgeOne 上比 GitHub Pages 大「行数」那么多字节（index.html 28101 vs 27542、snake.js 253075 vs 247268…）。`vendor/*.js` 因 `.gitattributes` 的 `-text` 保持字节级一致。**比对线上资源时先确认对的是哪条线路，别误判成版本不一致**
- `.github/workflows/deploy-edgeone.yml` — push 到 `master` 或手动触发时构建并部署。密钥走仓库 Secret `EDGEONE_API_TOKEN`；**未配置时该步安全跳过**（不报错），可用仓库变量 `EDGEONE_PROJECT_NAME`（默认 `snake-game`）、`EDGEONE_AREA`（`global` / `overseas`，默认 `overseas`）覆盖。**坑**：step 级 `if` 的可用上下文里没有 `secrets`（会报 `Unrecognized named-value: 'secrets'`），判断密钥为空要写在 `run` 脚本里
- 本地验证部署产物：`SNAKE_ROOT=dist npx playwright test`（`tests/e2e.spec.js` 支持 `SNAKE_ROOT` 环境变量指定被测目录）
- CLI：国内网络装包要加镜像源，否则 npm registry 拉不动
  `npm install --prefix "$env:TEMP\eo-cli" edgeone@1.7.7 --registry=https://registry.npmmirror.com`
- `edgeone login --site china` 会**自动改写 `.gitignore`**（追加 `.env` / `.edgeone/*` / `.tef_dist/*`，且写成 LF、末尾无换行）—— 登录后要重新整理 `.gitignore` 的换行符
- 匿名部署（免账号先上线，拿临时项目再认领）：
  `edgeone makers deploy ./dist -n snake-game --anonymous --site china --area global --json`
  返回的认领 token **有效期约 1 小时**（实测），认领：`edgeone makers claim --sid <token>`（需先 `edgeone login --site china`）或用控制台认领链接。逾期未认领的临时项目会被删除，重新跑一次匿名部署即可拿到新链接。**注意**：认领链接的 token 与账号绑定，重新注册的新账号在 token 过期后认领会静默失败（控制台只回到空工作空间），所以更稳的路子是直接 `edgeone login` + `makers deploy -n <项目名>` 建在账号下

### EdgeOne 的国内可访问性硬约束

官方规则，改方案前必须核对（2026-11 实测 + 官方口径）：

- **平台默认域名一律不可长期使用**。控制台原文：「默认域名链接仅提供 3 小时限时预览，不支持直接访问未携带校验信息的链接，建议及时添加自定义域名，以确保服务持续可用」。实测大陆 IP 访问默认域名返回 **401**（`X-EOP-MSG: eo_time missing`），带 `?eo_time=` 则是 `eo_time expired`；全站资源（含 `/index.html`、`/snake.js`、`/vendor/*`）一并被拦
- itdog 333 节点实测（默认域名 `snake-game-14u3o2wg.edgeone.dev`）：**中国大陆 277 节点全 401，港澳台/海外 43 节点全 200**，DNS 落在 `43.174.246.17` / `43.174.247.17`（Anycast/腾讯云）。说明 401 是**大陆地域门禁**，默认域名对海外用户免 token 可直接长期访问
- itdog 200 节点实测（自定义域名 `snake-game.de5.net`，2026-11-29，**HTTP**）：**198 个节点返回 200，仅 2 个失败**（安徽合肥移动、湖南长沙移动，均 10s 超时），覆盖电信 / 联通 / 移动 / 港澳台 / 海外。**自定义域名确实解决了大陆 401 门禁**
- itdog 335 节点实测（同一域名，**HTTPS**，启用强制 HTTPS 之后）：**306 个返回 200、29 个失败**。失败的全是解析到海外 Anycast IP 的节点（主要移动），原因见「DNSHE 免费域名后缀被国际出口按 SNI 过滤」一节
- 预览链接的机制：`?eo_token=…&eo_time=…` → **302** 并把 token 写成 **HttpOnly Cookie**（`Max-Age=10800` = 3 小时）→ 跳转干净 URL。浏览器带 cookie 正常 200；curl / itdog 这类不保存跨重定向 Cookie 的工具会 401 —— 这不是地域封锁，是工具特性
- 加速区域选「中国大陆可用区」或「全球可用区(含中国大陆)」时，**必须绑已 ICP 备案的自有域名**
- 选「全球可用区(不含中国大陆)」时**免备案**，且**绑定自定义域名后长期可用、不受 3 小时预览限制**，大陆用户可访问，只是走跨境境外节点（无大陆加速，延迟与稳定性无保障）
- 结论：**免备案 + 自有域名 → 大陆可长期访问（跨境线路）；要大陆节点加速 → 买域名 + ICP 备案 + 选含大陆区域**
- 免费版配额：项目 40 个、构建 500 次/月、存储 5 GB、单文件 25 MB、自定义域名 200 个、免费 SSL、Edge Functions 300 万/月、Cloud Functions 100 万/月
- `rewrites` 的 `/*` → `/index.html` 是 SPA 回退，不会拦截静态资源；**不要加全局长缓存 header**，否则 `service-worker.js` 永远不更新，部署流水线会失效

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

注：仓库曾有 `v1.4.0` / `v1.5.0` 两个错标标签（实际挂的是代码内版本 1.3.3 的提交，与标签名对不上），已于 2026-11-29 删除。现存唯一标签 `v1.3.0` 与其提交的代码内版本一致。**版本号一律以代码内四处为准**，建标签前先确认提交里的版本注释对得上。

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
- EdgeOne 的 API Token 只能放仓库 Secret `EDGEONE_API_TOKEN`（CI 里由 `${{ secrets.* }}` 注入），**不要写进仓库、配置文件或聊天记录**。CLI 匿名部署会在仓库根生成 `.edgeone/anonymous.json`（含认领 token）和 `*.zip` 上传包，两者都已 gitignore，**不要提交**
- 敏感词过滤列表（`getBadWords()`）属于用户可见内容的输入过滤，改动时不要当普通文案随意增删

## 验证清单

改动后至少确认：

1. `node --check` 四个 JS 文件全部通过
2. `npx playwright test` 全部通过（正常态 / SDK 缺失 / RTDB 不可达 / 断网离线）
3. `npx serve -l 3000` 打开首页，控制台无报错，方向键 / WASD 可移动、空格暂停、F 全屏正常
4. 涉及登录 / 排行榜 / 多人房间的改动需要 Firebase 凭据；多人房间要在两个浏览器会话同时进入同一 roomId 才能验证
5. 涉及 `firebase.js` / `service-worker.js` / `vendor/` 的改动要额外验证断网场景：加载一次后断网刷新，页面仍能初始化、游客模式可进入、方向键可移动（这是 PWA 离线能力的实际检验，已被 `tests/e2e.spec.js` 的 D 场景覆盖）
6. 涉及 `vendor/` 的改动要复核 SHA-256 与 `vendor/README.md` 一致
7. 改了 `scripts/build-deploy.js` 或 `edgeone.json` 后跑 `npm run build:deploy`，再用 `SNAKE_ROOT=dist npx playwright test` 验证部署产物本身；确认 `dist/` 里没有多余文件（尤其不能出现 `node_modules/`、`tests/`、`debug-login.html`）
