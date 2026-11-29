# 🐍 贪吃蛇游戏 在线玩，不用部署，不用注册，不一样的贪吃蛇：https://acientemple.github.io/snake-game/

一个支持多人在线对战、云端数据同步的贪吃蛇游戏。

## 🎮 游戏特性

- **用户系统** - 注册、登录、成就系统
- **云端存储** - Firebase 实时数据库，游戏数据自动同步
- **多种模式** - 经典模式、限时挑战、无尽模式、双人对战
- **道具系统** - 加速、减速、无敌等多种道具
- **皮肤系统** - 自定义蛇身颜色、食物样式、背景
- **音效系统** - 可开关的背景音乐和游戏音效

## 🌐 在线地址

- **GitHub Pages（国内免 VPN 首选，对外分享用这个）**: https://acientemple.github.io/snake-game/
  - 直连实测正常：首页与全部子资源均返回 200，响应约 0.9s，不受域名拦截影响。
- 腾讯云 EdgeOne Makers（加速线路）: https://snake-game.de5.net
  - 自有域名 + 免费 HTTPS 证书，已强制 HTTPS（HTTP 自动 302 跳转）。
  - 大部分国内用户会被调度到国内 CDN 节点，速度更快；但约 **9% 的节点**（主要为中国移动）会因 `de5.net` 后缀被国际出口按域名拦截而打不开 —— 实测 335 个国内节点中 29 个失败。
  - **打不开时请换上面那个 GitHub Pages 地址。**
- EdgeOne 平台默认域名: https://snake-game-14u3o2wg.edgeone.dev
  - ⚠️ 仅 3 小时限时预览，大陆访问返回 401，仅供内部调试用。

## 🕹️ 操作方式

| 按键 | 功能 |
|------|------|
| ↑ / W | 向上移动 |
| ↓ / S | 向下移动 |
| ← / A | 向左移动 |
| → / D | 向右移动 |
| 空格 | 暂停/继续 |
| F | 全屏切换 |

## 🛠️ 技术栈

- HTML5 Canvas
- JavaScript (原生)
- Firebase Realtime Database
- EmailJS 邮件服务

## 📁 项目结构

```
├── index.html    # 游戏主页面
├── snake.js      # 游戏核心逻辑
├── styles.css    # 样式文件
├── config.js     # 配置文件
└── README.md     # 说明文档
```

## 📝 详细使用说明

[查看完整使用说明](./README.html)

## 📄 许可证

MIT License
