# 贪吃蛇项目安全审计报告

**审计日期**：2026-12-17
**审计范围**：`index.html` / `snake.js` / `firebase.js` / `service-worker.js` / `config.js` / `vendor/` / `.github/` / Git 历史 / 线上部署（EdgeOne + GitHub Pages）
**审计方式**：静态代码审计 + 线上接口实测验证（匿名 HTTP 请求）+ Git 历史凭证回溯

---

## 一、结论摘要

本项目是**纯前端静态应用**，没有后端服务，所有安全边界完全依赖浏览器端代码 + Firebase 匿名读写权限。这一架构决定了：**当前项目不存在真正的服务端鉴权**，客户端的所有权限判断都可被绕过。

发现的问题按严重度分为 4 档：

| 严重度 | 数量 | 说明 |
| --- | --- | --- |
| 🔴 严重（Critical） | 3 | 可直接导致数据完全泄露 / 任意用户提权 |
| 🟠 高危（High） | 4 | 凭据泄露、存储型 XSS、密码明文留存 |
| 🟡 中危（Medium） | 5 | 会话伪造、弱哈希、密钥硬编码、缺安全头 |
| 🔵 低危（Low） | 3 | 调试页残留、CI 供应链、日志泄露 |

**核心结论**：最危险的不是某个 bug，而是**架构性缺陷**——Firebase 数据库开放匿名读写（已实测确认），而客户端是唯一的鉴权层。二者叠加意味着任何人只要打开浏览器控制台就能读写全部用户数据、给自己加管理员标记、修改他人密码。

---

## 二、严重问题（Critical）

### 🔴 C1. Firebase 数据库开放匿名读写 —— 全量数据可被任意读写

**证据（线上实测）**

```bash
# 匿名读取全库结构 —— HTTP 200
curl "https://snake-game-6e39e-default-rtdb.asia-southeast1.firebasedatabase.app/.json?shallow=true"
# 返回：{"users":true,"topRecords":true,"gameStates":true,"todolist":true,"records":true,"achievements":true}

# 匿名写入任意路径 —— HTTP 200，写入成功
curl -X PUT -d '"probe"' ".../__sec_audit_probe_2026.json"   # → "probe" / HTTP 200

# 匿名删除 —— HTTP 200
curl -X DELETE ".../__sec_audit_probe_2026.json"              # → null / HTTP 200
```

> 探测键已在审计过程中立即删除，未残留数据。

**影响**

| 数据表 | 泄露/篡改后果 |
| --- | --- |
| `users/` | 全部账号的密码哈希、邮箱、注册时间；可任意新增/删除/篡改用户 |
| `records/` `topRecords/` | 排行榜数据可被刷榜、清空或伪造 |
| `gameStates/` | 多人房间实时对局状态，可任意篡改或劫持房间 |
| `achievements/` | 成就数据可被伪造 |

**攻击链**：攻击者 `PUT /users/hacker.json` 写入 `{"isAdmin":true,"password":"<hash>"}`，随后即可用管理员身份登录，删除所有用户、清空排行榜，或将管理员密码改为自己掌握的值。

**根因**：审计时仓库中**没有任何 Firebase 安全规则文件**（无 `database.rules.json`、无 `firebase.json`），数据库沿用 Firebase 控制台的默认配置 —— 默认即开放读写。

**修复方向**
1. 在 Firebase 控制台部署严格规则（至少对 `users/` 落实基于 token 的写权限）；
2. 将 `database.rules.json` 纳入版本管理，杜绝"看不见的远端配置"；
3. 引入 Firebase Authentication 替换当前的 `simpleHash` 密码方案，让服务端规则能识别身份。

---

### 🔴 C2. 管理员权限完全由客户端标志位决定，可自行提权

**代码位置**（审计时）：`snake.js:1237`、`snake.js:1602`

**问题**：管理员身份的唯一依据是数据行里的 `isAdmin` 字段，而该字段存储在**任何人可写的** Firebase `users/` 表中。结合 C1，攻击者只需写一行数据即可成为管理员。

敏感操作（删用户、设管理员、重置密码）的守卫全部是客户端的 `if (!this.isAdmin)` —— 一个可被本地 `localStorage` 任意修改的布尔值。

**修复方向**：管理员权限必须由服务端裁决。可行路径：管理员账号走独立的认证流程（Firebase Auth 自定义 claims），并在数据库规则中限制 `isAdmin` 字段只能由管理员身份写入。

---

### 🔴 C3. Git 历史中泄露 GitHub Personal Access Token

**证据**（`git show <commit>:token-config.json`）

> ⚠️ **本报告不记录 Token 明文。** 审计报告本身也会进入 Git 历史 ——
> 若在报告里抄录完整 Token，等于把同一批凭据换个位置再泄露一次。

| Commit | 泄露的 Token（前缀） |
| --- | --- |
| `861647c` | `ghp_zhGKuTvY…` |
| `2559f46` | `ghp_YOETnG9p…` |
| `06aae8e` | `ghp_b9AnO3P9…` |
| `1b21bd2` | `ghp_G6ruSWFa…` |
| `698ed52` | `ghp_IjBBtWzN…` |

客户端会主动从 `https://acientemple.github.io/snake-game/token-config.json` 拉取并写入 `localStorage` 用于 GitHub Gist 同步。文件虽已从工作区删除（commit `2224204`），但这些 Token 仍完整存在于 Git 历史中，且已推送到远端。

**2026-12-17 复核结论**：5 个 Token 逐一请求 GitHub API `GET /user`，**全部返回 HTTP 401 —— 均已失效**（方法学对照：当前有效的 gh CLI Token 同接口返回 200）。

**影响**：GitHub PAT 可读写该账号名下的仓库（若 scope 含 `repo`），可被用于植入后门、窃取源码、读取私有仓库。

**修复方向（按优先级）**
1. **吊销这些 Token** —— 唯一真正止损的动作；
2. 清理 Git 历史（`git filter-repo` 或 BFG），注意历史重写需要强制推送且协作者需重新克隆；
3. 确认账号下没有其他已泄露凭据。

**⚠️ 历史清理教训**：清理时**不可**用 `--invert-paths --path-glob '*.json'` —— 这会删除历史中**所有** `.json` 文件（含 `package.json`、`manifest.json`、`edgeone.json` 等），而不只是 `token-config.json`。正确做法是用 `--replace-text` 替换 Token 字面量，或仅 `--path token-config.json`。

---

## 三、高危问题（High）

### 🟠 H1. 存储型 XSS —— 用户名注入到 innerHTML

**注入点**：注册用户名未做任何字符过滤
**渲染点**：管理员面板用户列表、榜单、房间玩家名等处直接拼进 `innerHTML`

**攻击链**
1. 攻击者注册恶意用户名
2. 该字符串经 Firebase `users/` 落库（无过滤）
3. 管理员打开管理面板 → 脚本在管理员浏览器中执行
4. 可窃取管理员的 GitHub Token、会话状态，或以管理员身份调用管理操作

**修复**：渲染层统一 `escapeHTML()`，输入层加白名单 `validateUsernameFormat()`。

### 🟠 H2. "记住密码"把明文密码存入 localStorage

早期版本把密码明文写入 `localStorage['snake-remember-password']`。任何同源脚本（含 XSS）都能直接读取。

**修复**：只存用户名，不再落盘密码。

### 🟠 H3. 密码使用非密码学哈希 simpleHash，且校验发生在客户端

`simpleHash` 是 djb2 变体，32 位输出、无盐、线性迭代，碰撞极易构造，可直接彩虹表反查。密码策略仅要求 ≥3 位。

**修复**：迁移到 Firebase Authentication；服务端用 bcrypt / Argon2。

### 🟠 H4. 密码重置验证码存于 localStorage，校验全在客户端

早期版本的真正写入在 `firebase.database().ref('users/' + resetUser + '/password').set(...)`，而 `resetUser` 取自可任意改写的 `localStorage['snake-reset-user']` —— 攻击者无需验证码即可重置任意用户密码。

**修复**：`beginResetSession()` / `consumeResetSession()` 把验证码、用户名、邮箱绑在一个对象里，加 10 分钟有效期与一次性消费；写库时目标用户名只能从已验证会话中取。

---

## 四、中危问题（Medium）

| 编号 | 问题 | 说明 / 修复 |
| --- | --- | --- |
| M1 | 会话可本地伪造 | 早期从 `localStorage['snake-admin']` 判定管理员，一行脚本即可提权；改为以服务端数据为准 |
| M2 | 默认管理员凭据硬编码 | 早期 `admin / 801228` 与邮箱硬编码且每次加载自动创建；已移除，改运行时随机生成 |
| M3 | 邮箱校验硬编码后门 | admin 账号跳过邮箱一致性检查；已移除 |
| M4 | EmailJS 配置硬编码 + 可覆盖 | Public Key 设计上公开，但账户需配置域白名单与频率限制 |
| M5 | 缺少安全响应头 | CSP / X-Frame-Options / HSTS / nosniff / Referrer-Policy 曾全缺；三线路已补齐 |

**CSP 注意**：`connect-src` 与 `script-src` 必须包含 `wss://*.firebasedatabase.app` 与 `https://*.firebasedatabase.app`，否则 Firebase 的 WebSocket 与长轮询被拦截，游戏不可用（已踩过）。

---

## 五、低危问题（Low）

- **L1**：16+ 调试页残留仓库根目录。`dist/` 构建产物已排除（EdgeOne / GitHub Pages 实测 404），但早期 Vercel 线路 `outputDirectory: "."` 整目录发布会暴露。已改为只发布 `dist/`。
- **L2**：CI 中 EdgeOne CLI 全局安装虽固定版本，但未做完整性校验。
- **L3**：大量 `console.log` 输出验证码、密码哈希、EmailJS 配置等敏感信息，生产环境应移除。
- **L4**：`.claude/settings.local.json` 被 Git 跟踪，含本地路径与工具白名单，不宜入库。

---

## 六、修复状态（2026-12-17 复核）

| 修复项 | 状态 | 证据 |
| --- | --- | --- |
| XSS 转义 | ✅ | `escapeHTML()` 已覆盖全部动态渲染点 |
| 明文密码落盘 | ✅ | 已移除 `snake-remember-password` |
| 硬编码凭据 | ✅ | `admin / 801228` 已清除 |
| 密码重置绕过 | ✅ | 会话绑定 + 有效期 + 一次性消费 |
| 管理员判定 | ✅ | 以服务端数据为准 |
| 安全响应头 | ✅ | 三线路（EdgeOne / Vercel / GitHub Pages meta） |
| 调试页残留 | ✅ | 移入 `dev/`，不进 `dist/` |
| 数据库规则文件 | ✅ | `database.rules.json` 已就绪 |
| 安全测试 | ✅ | `tests/security.spec.js` 10 项，9 通过 |
| **规则部署上线** | ❌ | **线上匿名读写仍返回 HTTP 200，规则未部署** |
| **服务端鉴权部署** | ❌ | `server/` 未部署，`SNAKE_AUTH_SERVER = ''` |
| **Git 历史清理** | ❌ | 5 个 Token 已失效，但历史仍含 `token-config.json`（清理因误操作回退） |

---

## 七、优先级处置清单

### 立即执行

1. **部署数据库规则** —— `firebase deploy --only database`（需先 `firebase login`）
2. **部署服务端鉴权** —— 按 `server/README.md`，启用 Firebase Auth Custom 登录方式、放 Service Account、配置 `SNAKE_AUTH_SERVER`，**再**部署规则（顺序颠倒会导致读写全部失败）
3. **吊销已泄露 Token**（已失效，可确认为止损完成）

### 短期

4. 密码哈希迁移 bcrypt / Argon2
5. Git 历史清理（用正确命令）+ 强推 + 协作者重新克隆
6. 密码重置全流程服务端化
7. 移除生产环境敏感 console.log

---

## 八、说明与边界

**已实测验证的结论**（非推测）：

- Firebase RTDB 匿名读、写、删均返回 HTTP 200 ✅
- 5 个泄露 Token 全部 HTTP 401（已失效）✅
- 线上未暴露调试页（EdgeOne / GitHub Pages 实测 404）✅
- `npm audit`：0 漏洞 ✅
- `vendor/` 三个第三方文件与上游 SHA-256 一致 ✅
- e2e 测试 4 项通过；安全测试 9 项通过、1 项如实失败（规则未部署）✅

**未覆盖**：Firebase 控制台规则实际配置、EdgeOne / Vercel 账户级设置、上游 SDK CVE、流量日志分析。

**最后提示**：在 Firebase 匿名写关闭之前，单独修补 XSS 的收益有限 —— 攻击者无需借助 XSS，直接写数据库即可获得同等权限。
