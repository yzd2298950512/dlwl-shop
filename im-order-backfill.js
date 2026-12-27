/* 一次性回填：把「有群名编号、但没有 order_id」的群聊匹配到订单（写回 im_sessions）
   用法（必须以 dlwl-app 身份运行，避免改变 sqlite/wal 文件属主）：
     runuser -u dlwl-app -- node /opt/dlwl-shop/im-order-backfill.js [站点目录] [--dry]
   站点目录默认 /opt/dlwl-shop，天空=/opt/dlwl-shop-sky，极客=/opt/dlwl-shop-geek
*/
const path = require('path');
const args = process.argv.slice(2);
const dry = args.indexOf('--dry') >= 0;
const ROOT = (args.filter((a) => a.charAt(0) !== '-')[0]) || '/opt/dlwl-shop';
const { createStore } = require(path.join(ROOT, 'shop-store.js'));
const { createImHub } = require(path.join(ROOT, 'im-hub.js'));

const store = createStore(ROOT);
const imHub = createImHub(store);

(function main() {
  const rows = store.raw.all("SELECT id,title,order_id,order_no,product_id FROM im_sessions WHERE type='group' AND IFNULL(order_id,0)=0 ORDER BY id ASC");
  console.log('[' + ROOT + '] [backfill] 待检查群聊：' + rows.length + (dry ? '（dry-run，不写库）' : ''));
  if (dry) {
    for (const s of rows) {
      const codes = String(s.title || '').match(/[A-Za-z]{1,4}\d{4,}/g) || [];
      console.log('  session ' + s.id + ' title=' + s.title + ' codes=' + JSON.stringify(codes));
    }
    process.exit(0);
    return;
  }
  const r = imHub.backfillGroupOrders();
  console.log('[' + ROOT + '] [backfill] 完成：扫描 ' + r.scanned + ' 个群聊，新关联订单 ' + r.linked + ' 个');
  process.exit(0);
})();
