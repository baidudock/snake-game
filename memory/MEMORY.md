# 贪吃蛇游戏项目注意事项

## 版本控制规则
- **每次推送后等待用户指令再建立新版本号**
- 只有以下情况可以主动提醒用户建立新版本：
  1. 重大功能更新
  2. 距离上次版本更新已经较长时间

## 项目信息
- 当前版本: 1.3.4
- 部署地址: https://acientemple.github.io/snake-game/（GitHub Pages，国内访问不稳定）
- 腾讯云 EdgeOne Makers: 项目 `snake-game`（`makers-2hjhxr3iull2`），账号 库*西 / 工作空间 `makers-workspace`（`zone-3xztkp76ivtu`，免费版），加速区域 **overseas**（免备案）
  - 默认域名 https://snake-game-14u3o2wg.edgeone.dev —— **大陆访问 401**，只有 3 小时 eo_token 预览链接。**必须绑自定义域名**才能长期服务
  - 该区域绑自定义域名**不要求 ICP 备案**（大陆可访问，走跨境境外节点）；要大陆节点加速则需备案域名 + 切「含中国大陆」区域
  - 部署命令：`npm run build:deploy` → `edgeone makers deploy ./dist -n snake-game --area overseas --json`
  - CI：`.github/workflows/deploy-edgeone.yml`，密钥走仓库 Secret `EDGEONE_API_TOKEN`
- 主要功能: 贪吃蛇游戏，含登录、排行榜、成就、皮肤、敏感词过滤等
