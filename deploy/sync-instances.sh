#!/bin/bash
# 将主站代码同步到「天空 / 极客」独立实例（各自数据库与上传目录保持不变）
set -euo pipefail
MAIN=/opt/dlwl-shop
for name in sky geek; do
  dir="$MAIN-$name"
  [ -d "$dir" ] || continue
  rsync -a \
    --exclude 'data/' --exclude 'api_cache/' --exclude 'admin_uploads/' \
    --exclude 'oss/' --exclude 'oss_lease123/' --exclude 'img_backup_webp/' \
    --exclude 'webStatic/' --exclude 'admin_data.json' --exclude 'admin_data.json.bak' \
    --exclude '*.bak*' --exclude 'backup_nickname_*.json' --exclude '*.log' \
    "$MAIN/" "$dir/"
  chown -R dlwl-app:dlwl-app "$dir"
  find "$dir" -maxdepth 1 -type f -exec chmod 644 {} +
  systemctl restart "dlwl-shop-$name"
  echo "synced: $dir"
done
systemctl is-active dlwl-shop dlwl-shop-sky dlwl-shop-geek
