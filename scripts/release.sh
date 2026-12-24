#!/bin/bash
set -euo pipefail
VERSION="${1:?用法: release.sh <版本号> [更新说明]}"
NOTE="${2:-版本 $VERSION 更新}"
SHOP=/opt/dlwl-shop
REPO=/opt/dlwl-repo
REL=/opt/dlwl-releases
OWNER=yzd2298950512
RNAME=dlwl-shop
mkdir -p "$REL" "$REPO"

# 1. 同步生产源码到版本库（排除运行数据、日志与旧缓存）
find "$REPO" -mindepth 1 -maxdepth 1 \
  ! -name .git ! -name scripts ! -name deploy ! -name VERSION ! -name CHANGELOG.md ! -name README.md ! -name .gitignore \
  -exec rm -rf {} +
( cd "$SHOP" && tar \
  --exclude='./data' --exclude='./oss' --exclude='./oss_lease123' --exclude='./node_modules' --exclude='./api_cache' \
  --exclude='./img_backup_webp' --exclude='./admin_data.json' --exclude='./admin_data.json.bak' \
  --exclude='./offline-server.log' --exclude='./*.log' --exclude='./.uploads' --exclude='./VERSION' \
  -cf - . ) | ( cd "$REPO" && tar -xf - )

mkdir -p "$REPO/deploy"
cp /etc/nginx/sites-available/dlwl.zlczg.com "$REPO/deploy/nginx-dlwl.zlczg.com.conf"
cp /etc/systemd/system/dlwl-shop.service "$REPO/deploy/dlwl-shop.service" 2>/dev/null || true
printf '%s\n' "$VERSION" > "$REPO/VERSION"
printf '%s\n' "$VERSION" > "$SHOP/VERSION"
chown dlwl-app:dlwl-app "$SHOP/VERSION"
chmod 644 "$SHOP/VERSION"

# 2. 写入 CHANGELOG（新版本置顶）
python3 - "$REPO/CHANGELOG.md" "$VERSION" "$NOTE" <<'PY'
import sys, datetime
path, ver, note = sys.argv[1], sys.argv[2], sys.argv[3]
try:
    s = open(path, encoding='utf-8').read()
except FileNotFoundError:
    s = '# 更新日志\n\n'
entry = f"## {ver}（{datetime.date.today().isoformat()}）\n- {note}\n\n"
if f"## {ver}（" not in s:
    if s.startswith('# 更新日志'):
        idx = s.find('\n\n')
        s = s[:idx+2] + entry + s[idx+2:]
    else:
        s = '# 更新日志\n\n' + entry + s
    open(path, 'w', encoding='utf-8').write(s)
PY

cd "$REPO"
git add -A
if ! git diff --cached --quiet; then
  git commit -m "$VERSION $NOTE"
fi
git tag -f "$VERSION" >/dev/null

# 3. 服务器离线备份（源码+资源，不含运行数据）
cd "$SHOP"
tar --exclude='./data' --exclude='./oss' --exclude='./oss_lease123' --exclude='./node_modules' --exclude='./api_cache' \
  --exclude='./img_backup_webp' --exclude='./admin_data.json' --exclude='./admin_data.json.bak' \
  --exclude='./offline-server.log' --exclude='./*.log' --exclude='./.uploads' \
  -czf "$REL/dlwl-$VERSION.tar.gz" .
cp /etc/nginx/sites-available/dlwl.zlczg.com "$REL/nginx-$VERSION.conf"

# 4. 推送到 GitHub（需在环境变量 GH_TOKEN 中传入 token）
cd "$REPO"
if [ -n "${GH_TOKEN:-}" ]; then
  B64=$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 -w0)
  git -c http.extraheader="Authorization: Basic $B64" push "https://github.com/$OWNER/$RNAME.git" HEAD:main --tags
  B64=""
  python3 - "$OWNER" "$RNAME" "$VERSION" "$NOTE" <<'PY'
import sys, json, os, urllib.request
owner, repo, ver, note = sys.argv[1:5]
tok = os.environ.get('GH_TOKEN', '')
url = f'https://api.github.com/repos/{owner}/{repo}/releases'
payload = json.dumps({'tag_name': ver, 'name': ver, 'body': f'## {ver}\n- {note}'}).encode()
req = urllib.request.Request(url, data=payload, method='POST', headers={
    'Authorization': 'Bearer ' + tok, 'Accept': 'application/vnd.github+json',
    'Content-Type': 'application/json', 'User-Agent': 'dlwl-release'})
try:
    with urllib.request.urlopen(req, timeout=20) as r:
        print('GitHub release:', r.status)
except Exception as e:
    print('GitHub release note:', e)
PY
else
  echo "未提供 GH_TOKEN，已仅完成本地提交/标签/备份，未推送 GitHub"
fi
echo "版本 $VERSION 发布完成：标签 $VERSION，备份 $REL/dlwl-$VERSION.tar.gz"

# 5. 同步代码到「天空 / 极客」独立实例（保留各自数据）
if [ -x /opt/dlwl-sync-instances.sh ]; then
  bash /opt/dlwl-sync-instances.sh || echo "实例同步失败，请手动执行 /opt/dlwl-sync-instances.sh"
fi
