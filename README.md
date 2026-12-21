# 东来网络商行（dlwl.zlczg.com）

线上生产源码版本库。每次更新自动生成一个版本号（如 `0.001`、`0.002`……），GitHub 上对应一个 Tag / Release，同时服务器保留同版本离线备份，方便随时回滚。

## 线上环境
- 站点：https://dlwl.zlczg.com
- 服务器：8.141.4.157（`/opt/dlwl-shop`，systemd 服务 `dlwl-shop`，Nginx 反代 127.0.0.1:18901）
- 数据库：`/opt/dlwl-shop/data/shop.sqlite`（SQLite，运行数据不在版本库中，回滚不会覆盖数据库、商品和聊天记录）

## 版本规则
- 初始版本：`0.001`
- 每次功能更新/修复：版本号末位 +1（`0.001` → `0.002` → `0.003`……）
- 每个版本同时包含：
  1. GitHub 分支 `main` 的一次提交
  2. GitHub Tag：与版本号同名（如 `0.001`）
  3. GitHub Release：版本说明
  4. 服务器离线备份：`/opt/dlwl-releases/dlwl-<版本>.tar.gz` 与 `nginx-<版本>.conf`
- 生产目录中的 `VERSION` 文件记录当前运行版本。

## 回滚方法
在服务器执行：

```bash
bash /opt/dlwl-repo/scripts/rollback.sh 0.001
```

会恢复该版本的全部源码、前端静态资源与 Nginx 配置并重启服务，保留数据库、商品图片和聊天记录等运行数据。

也可在 GitHub 仓库的 Tags / Releases 中选择指定版本下载源码包。

## 仓库内容
- Node.js 后端：`server.js`、`shop-api.js`、`shop-store.js`、`im-hub.js`、`admin-server.js`、`pay-manual.js`、`offline-shim.js`、`footer-settings.js`
- 管理后台与页面：`admin.html`、`index.html`、`webStatic/`、`admin_uploads/`、`ext/`
- 部署配置备份：`deploy/`
- 发布/回滚脚本：`scripts/`
- 版本记录：`VERSION`、`CHANGELOG.md`
