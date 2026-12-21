#!/bin/bash
set -euo pipefail
VERSION="${1:?用法: rollback.sh <版本号，例如 0.001>}"
REL=/opt/dlwl-releases
TAR="$REL/dlwl-$VERSION.tar.gz"
SHOP=/opt/dlwl-shop
if [ ! -f "$TAR" ]; then
  echo "未找到版本 $VERSION 的离线备份：$TAR"
  echo "现有备份："; ls -1 "$REL"/dlwl-*.tar.gz 2>/dev/null || true
  exit 1
fi
# 只清理旧版本代码/静态文件，保留 data/oss/oss_lease123/admin_data.json 等运行数据
find "$SHOP" -mindepth 1 -maxdepth 1 \
  ! -name data ! -name oss ! -name oss_lease123 ! -name admin_data.json ! -name admin_data.json.bak \
  ! -name api_cache ! -name img_backup_webp ! -name offline-server.log ! -name '*.log' ! -name '.uploads' \
  -exec rm -rf {} +
tar -xzf "$TAR" -C "$SHOP"
if [ -f "$REL/nginx-$VERSION.conf" ]; then
  cp "$REL/nginx-$VERSION.conf" /etc/nginx/sites-available/dlwl.zlczg.com
  nginx -t && systemctl reload nginx
fi
chown -R dlwl-app:dlwl-app "$SHOP"
chmod -R a+rX "$SHOP/webStatic" 2>/dev/null || true
chmod a+r "$SHOP/offline-shim.js" "$SHOP/im-env.js" 2>/dev/null || true
for f in server.js shop-api.js shop-store.js im-hub.js admin-server.js pay-manual.js offline-shim.js; do
  [ -f "$SHOP/$f" ] && node --check "$SHOP/$f"
done
systemctl restart dlwl-shop
sleep 1.5
systemctl is-active dlwl-shop
echo "已回滚到版本 $VERSION"
