# 贪吃蛇游戏项目注意事项

## 版本控制规则
- **每次推送后等待用户指令再建立新版本号**
- 只有以下情况可以主动提醒用户建立新版本：
  1. 重大功能更新
  2. 距离上次版本更新已经较长时间

## 项目信息
- 当前版本: 1.3.4
- **国内免 VPN 首选入口: https://acientemple.github.io/snake-game/**（GitHub Pages，直连实测未被 SNI 过滤，首页与全部子资源 200、约 0.9s）—— **对外分享、推荐玩家都用这个地址**
- **加速线路: https://snake-game.de5.net**（腾讯云 EdgeOne Makers + DNSHE 自有域名 + 免费 HTTPS 证书，已强制 HTTPS）
  - 大部分国内用户被调度到国内 CDN 节点，速度更快；但约 **9% 节点**（itdog HTTPS 335 节点中 29 个失败，主要移动）拿到海外 Anycast IP，因 `de5.net` 后缀被国际出口按 SNI 过滤而打不开
  - 2026-11-29 用户决定：**维持现状，不换域名**。两条根治路径待定：DNSHE 注册 `snake-game.pc.ci`（一次性 $3，续期免费，已实测不被拦截）／ 买自有域名（.com 约 ¥60/年，可 ICP 备案后切「含中国大陆」区域拿真加速）
  - 域名在 DNSHE 注册，到期 2027-11-29，默认 1 年期，到期前 180 天内可免费续期（可转永久）；免费域名不能 ICP 备案
- 腾讯云 EdgeOne Makers: 项目 `snake-game`（`makers-2hjhxr3iull2`），账号 库*西 / 工作空间 `makers-workspace`（`zone-3xztkp76ivtu`，免费版），加速区域 **overseas**（免备案）
  - CNAME: `snake-game.de5.net.pages.dnsoe4.com`
  - 默认域名 https://snake-game-14u3o2wg.edgeone.dev —— **大陆访问 401**，只有 3 小时 eo_token 预览链接，**仅供内部调试**
  - ⚠️ 含大陆区域（`--area global`）对自定义域名**强制要求 ICP 备案**（控制台 is-error 硬拦截），且加速区域**项目创建时固定**，对已有项目 `deploy --area` 无效
  - ⚠️ DNSHE **全部免费后缀**（de5.net / ccwu.cc / us.ci / cc.cd / new.tg / kz.ci / xyz.ci）在国内国际出口被按 SNI 过滤；`pc.ci` / `cn.mt` / `eu.org` / `pages.dev` / `github.io` 未被拦截
  - 部署命令：`npm run build:deploy` → `edgeone makers deploy ./dist -n snake-game --area overseas --json`
  - CI：`.github/workflows/deploy-edgeone.yml`，密钥走仓库 Secret `EDGEONE_API_TOKEN`
- 主要功能: 贪吃蛇游戏，含登录、排行榜、成就、皮肤、敏感词过滤等
