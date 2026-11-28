# 贪吃蛇游戏项目注意事项

## 版本控制规则
- **每次推送后等待用户指令再建立新版本号**
- 只有以下情况可以主动提醒用户建立新版本：
  1. 重大功能更新
  2. 距离上次版本更新已经较长时间

## 项目信息
- 当前版本: 1.3.4
- 部署地址: https://acientemple.github.io/snake-game/（GitHub Pages，备用线路）
- 备选线路: 腾讯云 EdgeOne Makers（`npm run build:deploy` → `dist/`，CI 见 `.github/workflows/deploy-edgeone.yml`）。**长期访问必须绑自有域名**：含大陆加速区域需 ICP 备案，免备案方案只能走境外节点，详见 AGENTS.md「部署与托管」
- 主要功能: 贪吃蛇游戏，含登录、排行榜、成就、皮肤、敏感词过滤等
