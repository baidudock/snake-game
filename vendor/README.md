# vendor/ — 本地化的第三方运行时依赖

本目录存放**已本地化**的第三方脚本，作用是消除对境外 CDN 的运行时依赖。

国内用户访问 GitHub Pages 时，`www.gstatic.com` / `unpkg.com` 这类境外 CDN 可能加载缓慢甚至失败；
而 Firebase SDK 一旦加载失败，`firebase.js` 顶层会直接抛 `ReferenceError`，导致整页白屏。
把依赖放进仓库后，所有依赖都走**同源相对路径**，部署到任意托管平台都不需要改代码。

> 与 `service-worker.js` / `manifest.json` 的相对路径改造是同一思路：
> **路径与托管平台解耦，依赖与 CDN 解耦。**

## 当前文件

| 文件 | 版本 | 上游来源 | 许可 | 字节数 |
|---|---|---|---|---|
| `firebase-app-compat.js` | 9.22.0 | <https://www.gstatic.com/firebasejs/9.22.0/firebase-app-compat.js> | Apache-2.0 | 28,949 |
| `firebase-database-compat.js` | 9.22.0 | <https://www.gstatic.com/firebasejs/9.22.0/firebase-database-compat.js> | Apache-2.0 | 165,658 |
| `firebase-auth-compat.js` | 9.22.0 | <https://www.gstatic.com/firebasejs/9.22.0/firebase-auth-compat.js> | Apache-2.0 | 132,195 |
| `email.min.js` | 3.12.1 | <https://unpkg.com/@emailjs/browser@3/dist/email.min.js> | MIT | 2,058 |

- `@emailjs/browser@3` 的 `@3` 标签当前解析到 **3.12.1**。已与 npm 官方 tarball
  （`registry.npmmirror.com/@emailjs/browser/-/browser-3.12.1.tgz` 内的
  `package/dist/email.min.js`）做 SHA-256 比对，**字节级完全一致**。
- 三个文件均为自包含的单文件，**内部没有任何远程加载 / `importScripts` / 动态 chunk**。
- `firebase-database-compat.js` 末尾带 `//# sourceMappingURL=firebase-database-compat.js.map`，
  但本目录不附带 `.map` 文件。该请求只在开发者工具打开时触发，不影响玩家。

## SHA-256 校验值

```
249F5139F01396E20B067FBE6DB17315981FB1C36C64D64DF224BCF0F8750EAB  email.min.js
2D038B9F99CDC28119B4E5C2A4ED86D561FC36C051E515EF35176B1CABE780C1  firebase-app-compat.js
1FDD331F8FD0448F9D7CE97573CB828A83AAD7A7BB2C4DA0E75FDB9563EEF129  firebase-database-compat.js
1451E1285D1A09EED6C9F71B07BA01FB097ADD66B024D13E2454BA07D50A53C6  firebase-auth-compat.js
```

- `firebase-auth-compat.js` 于 2026-12-17 安全审计后新增，用于服务端鉴权改造
  （签发 Custom Token → 客户端换取 ID token → 数据库规则依据 `auth.uid` 鉴权）。
  该文件**不是**用 `<script src>` 直接引入，而是由 `firebase.js` 的 `loadAuthSdk()`
  在确认 app-compat 可用后动态注入 —— 避免 UMD 包装器读取
  `firebase.INTERNAL.modularAPIs` 时抛 `ReferenceError` 导致整页白屏。

## 更新流程

1. 从上表的上游来源下载新版本到对应文件名（保持上游文件名与版本一致）
2. 更新本文件的版本号、字节数与 SHA-256
3. 同步修改 `index.html` 中的 `src` 路径（版本号写在路径里时）
4. `node --check vendor/firebase-app-compat.js` 等做语法校验
5. **清理 Service Worker 缓存**：修改 `service-worker.js` 的 `CACHE_NAME` 版本号，
   否则老用户仍会用旧缓存（`activate` 事件只删除与当前 `CACHE_NAME` 不同的缓存）

## 约定

- 这里**只放第三方运行时依赖的原始副本**，不要放业务代码
- **不要手工修改**这些文件的内容，会破坏与上游的一致性，导致下次更新无法比对
- 新增依赖前先确认它确实需要运行时加载；能内联进 `snake.js` 的就不要新增文件
