'use strict';
const crypto = require('node:crypto');
const { nowStr } = require('./shop-store');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const fail = msg => ({code:0,msg});
const ok = data => ({code:1,data,msg:'操作成功'});

module.exports = function vouchers(store, hub, req, body) {
  if (req.method !== 'POST' || !body) return fail('请求无效');
  const h = req.headers;
  const user = store.userByToken(String(h.token || h.siteauthtoken || h.authorization || '').replace(/^Bearer +/i,''));
  if (!user) return fail('请先登录前台账号');
  const {action} = body, pid = Number(body.ids);
  if (action === 'redeem' && !store.isRealnameVerified(user)) return fail('请先完成实名认证');
  if (!Number.isSafeInteger(pid) || pid < 1) return fail('请选择商品');
  if (action !== 'redeem' && (!user.is_admin || h['x-admin-token'] !== require('./admin-server').ADMIN_TOKEN))
    return fail('请同时登录前台超级管理员账号和管理后台');
  const {get, run, all, tx} = store.raw;
  store.db.exec(`CREATE TABLE IF NOT EXISTS rental_vouchers(
    id INTEGER PRIMARY KEY, hash TEXT UNIQUE NOT NULL, suffix TEXT NOT NULL, product_id INTEGER NOT NULL,
    issuer INTEGER NOT NULL, issued TEXT NOT NULL, revoked TEXT, buyer INTEGER, order_id INTEGER UNIQUE,
    session_id INTEGER, used TEXT, terms TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS voucher_listing ON rental_vouchers(product_id,id)`);
  return tx(()=>{
    const product = store.getProductById(pid);
    if (!product) return fail('商品不存在');
    const terms = digest(JSON.stringify([product.user_id,product.account,product.price_cents,product.deposit_cents,product.rental_hours]));
    if (action === 'list') return ok(all('SELECT id,suffix,issued,revoked,order_id,buyer,used,terms<>? AS changed FROM rental_vouchers WHERE product_id=? ORDER BY id DESC LIMIT 100',terms,pid));
    if (action === 'revoke') {
      const r = run('UPDATE rental_vouchers SET revoked=? WHERE id=? AND product_id=? AND revoked IS NULL AND order_id IS NULL',nowStr(),Number(body.id),pid);
      if (!r.changes) return fail('该码已失效或已使用');
      store.audit('作废兑换码','账号 #'+pid,'管理员 #'+user.id+' 作废 #'+body.id);
      return ok({});
    }
    if (action === 'issue') {
      if(product.status !== 'active' || Number(product.product_type)===2) return fail('请先上架出租账号');
      const code = crypto.randomBytes(12).toString('hex').toUpperCase();
      const r = run('INSERT INTO rental_vouchers(hash,suffix,product_id,issuer,issued,terms) VALUES(?,?,?,?,?,?)',digest(code),code.slice(-6),pid,user.id,nowStr(),terms);
      store.audit('签发兑换码','账号 #'+pid,'管理员 #'+user.id+' 发放 #'+r.lastInsertRowid);
      return ok({code:code.match(/.{4}/g).join('-')});
    }
    if(action !== 'redeem') return fail('未知操作');
    const code = String(body.code||'').toUpperCase().replace(/[\s-]/g,'');
    const v = get('SELECT * FROM rental_vouchers WHERE hash=? AND product_id=?',digest(code),pid);
    if(!v || v.revoked) return fail('兑换码无效或与账号不匹配');
    if(v.order_id){
      const old = get('SELECT * FROM orders WHERE id=? AND user_id=? AND state=20 AND lease_expire_ts>?',v.order_id,user.id,Math.floor(Date.now()/1000));
      return old ? ok({id:old.id,session_id:v.session_id}) : fail('兑换码已使用');
    }
    if(v.terms !== terms) return fail('账号或价格有变，请联系管理员重新发码');
    if(body.agreed !== true && body.agreed !== 'true') return fail('请先阅读并同意交易协议');
    const ts = Math.floor(Date.now()/1000), now = nowStr();
    if(get('SELECT id FROM orders WHERE product_id=? AND state IN (20,26,50,52) AND lease_expire_ts>?',pid,ts)) return fail('该账号正在租用中，兑换码未消耗');
    const result = store.createOrder(user,pid);
    if(!result.ok) return fail(result.msg);
    const o = result.order;
    store.holdRent(o);
    run(`UPDATE orders SET rent_cents=0,deposit_cents=0,pay_cents=0,state=20,order_status=20,
      pay_status=1,pay_type=90,paytime=?,paytime_ts=?,start_ts=?,lease_expire_ts=?,updated_at=?,remark=? WHERE id=?`,
      now,ts,ts,ts+o.hours*3600,now,'兑换码免付 #'+v.id,o.id);
    const order = get('SELECT * FROM orders WHERE id=?',o.id);
    const group = hub.ensureHandoverGroup(order,user);
    if(!group?.id) throw Error('建立对接群失败');
    run('UPDATE rental_vouchers SET buyer=?,order_id=?,session_id=?,used=? WHERE id=?',user.id,o.id,group.id,now,v.id);
    store.audit('兑换成功',o.order_no,'兑换码 #'+v.id+'，实付 ¥0.00');
    store.message(user.id,'兑换成功','订单 '+o.order_no+' 已生效，租金和押金全免。');

    return ok({id:o.id,session_id:group.id});
  });
};
