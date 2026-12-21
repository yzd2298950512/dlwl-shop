/* 东来网络 · 真实业务接口（/api/* 主站接口） */
const crypto = require('node:crypto');
const { nowStr, fmtTs, yuan, STATE_TEXT } = require('./shop-store.js');

function nowSec() { return String(Math.floor(Date.now() / 1000)); }

/* ---------- 上架自动估价 ---------- */
function calcAutoPrice(b) {
  const body = b && typeof b === 'object' ? b : {};
  const num = (v) => {
    const n = Number(String(v == null ? '' : v).replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const money = (n) => round2(n).toFixed(2);
  const fmtRate = (n) => String(round2(n));
  const goldCoin = Math.max(0, num(body.gold_coin));
  const BASE_RATE = 20; // 基础比例：1 元 = 20 万哈夫币（1m = 100 万，即 1m 基础租金 5 元）

  // 皮肤/刀皮/干员皮肤估价权重（与前端展示规则保持一致）
  const skinWeightOf = (key, raw) => {
    const vals = (Array.isArray(raw) ? raw : String(raw == null ? '' : raw).split(','))
      .map((s) => String(s || '').trim())
      .filter((s) => s && s !== '无' && !/^无[（(]/.test(s));
    let total = 0;
    for (const v of vals) {
      if (key === 'knife_skin' && ['处刑者', '电锯', '黑鹰'].includes(v)) continue;
      if (['赤枭', '龙牙', '威龙-蛟龙特战队'].includes(v)) { total += 2; continue; }
      if (key === 'red_skin' || key === 'knife_skin') total += 1;
    }
    return total;
  };
  const skinWeight = skinWeightOf('red_skin', body.red_skin) + skinWeightOf('knife_skin', body.knife_skin) + skinWeightOf('gold_skin', body.gold_skin);
  const skinBonus = skinWeight * 30; // 每点权重增加 30 元租金

  // 纯币基础租金：gold_coin 单位为 m（1m = 100 万哈夫币），1 元 = 20 万哈夫币
  const coinPriceBase = goldCoin * 100 / BASE_RATE;
  const basePrice = round2(coinPriceBase + skinBonus);

  // 系统推荐折扣（按纯币数量），与前端推荐规则一致
  const maxDiscount = goldCoin >= 600 ? 95 : goldCoin >= 500 ? 96 : goldCoin >= 400 ? 97 : goldCoin >= 300 ? 98 : 100;
  const dtype = String(body.discount_type || '').trim();
  let sate = 100;
  if (dtype === 'system_recommend' || dtype === 'system') {
    sate = maxDiscount;
  } else if (dtype === 'custom') {
    const raw = String(body.custom_discount == null ? '' : body.custom_discount).trim();
    const cd = Number(raw);
    if (raw !== '' && Number.isFinite(cd) && cd < 100) sate = Math.min(maxDiscount, Math.max(80, Math.round(cd)));
  }
  const price = round2(basePrice * sate / 100);
  const rate = sate > 0 ? BASE_RATE * 100 / sate : BASE_RATE;

  // 上架通道服务费率：安心区/VIP区 5%，普通区 10%
  const chRaw = String(body.listing_channel || '').trim();
  const isAssured = /安心|VIP|vip|assured|operated/i.test(chRaw);
  const feeRate = isAssured ? 5 : 10;
  const serviceFee = round2(price * feeRate / 100);
  const received = round2(price - serviceFee);

  // 额外消耗品费用（与前端消耗品单价/阶梯价一致，单位：元）
  const extraQty = {
    awm: num(body.awm), six_head: num(body.six_head), six_armor: num(body.six_armor),
    other_red_egg: num(body.other_red_egg), coffee_bean: num(body.coffee_bean),
    turtle_pack: num(body.turtle_pack), slot_9_trial_card: num(body.slot_9_trial_card), blt: num(body.blt)
  };
  const extraUnit = {
    awm: extraQty.awm <= 99 ? 0.6 : extraQty.awm <= 199 ? 0.5 : 0.4,
    six_head: extraQty.six_head <= 10 ? 1.2 : 0.8,
    six_armor: extraQty.six_armor <= 10 ? 2 : 1.5,
    other_red_egg: 3,
    coffee_bean: 0.3,
    turtle_pack: extraQty.turtle_pack <= 10 ? 1 : 0.5,
    slot_9_trial_card: 0,
    blt: 0.2
  };
  let consumption = 0;
  for (const k of Object.keys(extraQty)) {
    if (extraQty[k] > 0) consumption += extraQty[k] * extraUnit[k];
  }

  return {
    price: money(price),
    account_price: money(price),
    base_price: money(basePrice),
    coin_price: money(price),
    base_rate: fmtRate(BASE_RATE),
    rate: fmtRate(rate),
    sate,
    consumption_price: money(consumption),
    account_service_fee: money(serviceFee),
    account_service_fee_rate: feeRate,
    amount_received: money(received),
    listing_channel: isAssured ? '安心区' : '普通区',
    skin_weight: skinWeight
  };
}

function createShopApi(store, rootDir, imHub) {
  function clientIp(req) {
    let ip = String((req.headers && req.headers['x-real-ip']) || '').trim();
    if (!ip) ip = String((req.headers && req.headers['x-forwarded-for']) || '').split(',')[0].trim();
    if (!ip) ip = String((req.socket && req.socket.remoteAddress) || '').trim();
    ip = ip.replace(/^::ffff:/, '');
    if (ip === '::1') ip = '127.0.0.1';
    return ip;
  }
  function ok(data, msg) { return { code: 1, msg: msg || '', time: nowSec(), data: data === undefined ? null : data }; }
  function fail(msg, code) { return { code: code === undefined ? 0 : code, msg: msg || '操作失败', time: nowSec(), data: null }; }
  function emptyPage(per) {
    return ok({ total: 0, per_page: per || 10, current_page: 1, last_page: 0, data: [] });
  }
  function tokenOf(req) {
    const raw = String(req.headers['token'] || req.headers['siteauthtoken'] || req.headers['authorization'] || '').trim();
    return raw.replace(/^Bearer\s+/i, '');
  }
  function currentUser(req) { return store.userByToken(tokenOf(req)); }
  function userinfoPayload(u, token) {
    const info = store.publicUser(u);
    info.token = token || (u && u.__token) || '';
    return info;
  }
  function query(apiPath) {
    const u = new URL(apiPath, 'http://local.invalid');
    return u.searchParams;
  }
  /* ---------- 实名认证 ---------- */
  const eidTokens = new Map();
  function originOf(req) {
    const proto = String(req.headers['x-forwarded-proto'] || ((req.socket && req.socket.encrypted) ? 'https' : 'http')).split(',')[0].trim();
    const host = String(req.headers['host'] || 'dlwl.zlczg.com');
    return proto + '://' + host;
  }
  function checkIdNumber(no) {
    const s = String(no || '').trim().toUpperCase();
    if (!/^[1-9]\d{5}(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{3}[\dX]$/.test(s)) return { ok: false, msg: '请输入正确的 18 位身份证号码' };
    const w = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    const map = '10X98765432';
    let sum = 0;
    for (let i = 0; i < 17; i++) sum += Number(s[i]) * w[i];
    if (map[sum % 11] !== s[17]) return { ok: false, msg: '身份证号码校验位不正确，请核对后重试' };
    const y = Number(s.slice(6, 10)), m = Number(s.slice(10, 12)), d = Number(s.slice(12, 14));
    const birth = new Date(y, m - 1, d);
    if (birth.getFullYear() !== y || birth.getMonth() !== m - 1 || birth.getDate() !== d) return { ok: false, msg: '身份证出生日期不正确，请核对后重试' };
    const now = new Date();
    let age = now.getFullYear() - y;
    if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
    if (age < 18) return { ok: false, msg: '未满 18 周岁，无法进行实名认证' };
    return { ok: true, idNo: s };
  }
  function checkRealnameInput(b, user) {
    const name = String(b.username || b.real_name || '').trim();
    const idType = Number(b.idcard_type) || 1;
    const idNo = String(b.idcard_no || '').trim().toUpperCase();
    if (!name) return { ok: false, msg: '请填写真实姓名' };
    if (!/^[\u4e00-\u9fa5·A-Za-z\s]{2,20}$/.test(name)) return { ok: false, msg: '请填写正确的真实姓名（2-20 位中文或字母）' };
    if (!idType) return { ok: false, msg: '请选择证件类型' };
    if (!idNo) return { ok: false, msg: '请填写证件号码' };
    if (idType === 1) {
      const ck = checkIdNumber(idNo);
      if (!ck.ok) return ck;
    } else if (idNo.length < 5) return { ok: false, msg: '请填写正确的证件号码' };
    if (store.idcardUsedByOther(idNo, user ? user.id : 0)) return { ok: false, msg: '该证件号已被其他账号实名认证' };
    return { ok: true, name, idType, idNo };
  }
  function getRealnameRecord(token) {
    const rec = eidTokens.get(String(token || ''));
    if (!rec || (Date.now() - rec.createdAt) > 30 * 60 * 1000) return null;
    return { username: rec.username, idcardNo: store.maskIdcard(rec.idcardNo), verified: rec.verified };
  }
  /* 签到状态（字段与前端约定对齐：signed_today 决定是否再弹签到窗） */
  function engagementState(user) {
    const e = store.engagementOf(user.id);
    const now = new Date();
    const today = nowStr(now).slice(0, 10);
    const day = now.getDay() || 7;
    const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (day - 1));
    const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
    const signedToday = e.last_sign === today;
    const days = Number(e.sign_days) || 0;
    return {
      signed_today: signedToday,
      signed_in: signedToday,
      sign_in_days: days,
      streak_days: days,
      week_sign_count: Math.min(7, days),
      last_sign_date: e.last_sign || '',
      week_start_date: nowStr(mon).slice(0, 10),
      week_end_date: nowStr(sun).slice(0, 10),
      points: Number(e.points) || 0,
      lottery_chances: Number(e.lottery_chances) || 0,
      sign_activity_enabled: 1,
      show_profile_entry: 1,
      daily_polish_limit: 5,
      daily_polish_exposure: 50
    };
  }

  function handleApi(req, method, apiPath, body) {
    const u = new URL(apiPath, 'http://local.invalid');
    const p = u.pathname;
    const q = u.searchParams;
    const b = body && typeof body === 'object' ? body : {};
    const user = currentUser(req);
    if (user) user.__token = tokenOf(req);

    /* ----- 公共接口 ----- */
    if (p === '/sms/captcha_config' && method === 'GET') return ok({ enabled: false, app_id: '' });
    if (p === '/sms/send' && method === 'POST') {
      const mobile = String(b.mobile || '').trim();
      if (!/^1[3-9]\d{9}$/.test(mobile)) return fail('请输入正确的手机号');
      return ok({ dev: true }, '验证码已发送（当前为无短信模式，验证码固定为 123456，5 分钟内有效）');
    }
    if (p === '/xilumarket.user/register' && method === 'POST') {
      const mobile = String(b.mobile || '').trim();
      const password = String(b.password || '');
      const code = String(b.code || '').trim();
      const ip = clientIp(req);
      if (!/^1[3-9]\d{9}$/.test(mobile)) return fail('请输入正确的手机号');
      const blocked = store.isBlacklisted({ mobile, ip });
      if (blocked) return fail(blocked.type === 'mobile' ? '该手机号已被列入黑名单，无法注册本平台' : '当前网络 IP 已被列入黑名单，无法注册本平台');
      if (password.length < 6) return fail('密码至少 6 位');
      if (code !== '123456') return fail('验证码错误（当前为无短信模式，验证码固定为 123456）');
      const r = store.registerUser({ mobile, password });
      if (!r.ok) return fail(r.msg);
      store.setUserIp(r.user.id, ip, true);
      return ok({ userinfo: userinfoPayload(r.user) }, '注册成功，请登录');
    }
    if (p === '/xilumarket.user/login' && method === 'POST') {
      const account = String(b.account || b.mobile || b.username || '').trim();
      const password = String(b.password || '').trim();
      if (!account || !password) return fail('请输入手机号和密码');
      const r = store.loginUser(account, password);
      if (!r.ok) return fail(r.msg);
      store.setUserIp(r.user.id, clientIp(req), false);
      return ok({ userinfo: userinfoPayload(r.user) }, '登录成功');
    }
    if (p === '/xilumarket.user/mobilelogin' && method === 'POST') {
      const mobile = String(b.mobile || b.account || '').trim();
      const code = String(b.code || b.password || '').trim();
      const r = store.loginByMobileCode(mobile, code);
      if (!r.ok) return fail(r.msg);
      store.setUserIp(r.user.id, clientIp(req), false);
      return ok({ userinfo: userinfoPayload(r.user) }, '登录成功');
    }
    if (p === '/xilumarket.user/resetpassword' && method === 'POST') {
      const mobile = String(b.mobile || '').trim();
      const code = String(b.code || '').trim();
      const password = String(b.password || b.new_password || '');
      if (code !== '123456') return fail('验证码错误（当前为无短信模式，验证码固定为 123456）');
      const r = store.resetPassword(mobile, password);
      if (!r.ok) return fail(r.msg);
      return ok(null, '密码已重置，请使用新密码登录');
    }
    if (p === '/xilumarket.pay/pay_status' && method === 'GET') {
      const id = Number(q.get('order_id') || 0);
      const no = String(q.get('order_no') || '');
      const o = id ? store.raw.get('SELECT * FROM orders WHERE id=?', id) : (no ? store.raw.get('SELECT * FROM orders WHERE order_no=?', no) : null);
      if (!o) return fail('订单不存在');
      return ok({ paid: Number(o.pay_status) > 0, pay_status: Number(o.pay_status), state: Number(o.state), order_no: o.order_no, pay_price: yuan(o.pay_cents), pay_type: o.pay_type, paytime: o.paytime || '' });
    }
    if (p === '/xilumarket.engagement/lottery_win_broadcast' && method === 'GET') {
      return ok({ list: store.getLotteryWins() });
    }
    if (p === '/xilumarket.realname/confirm' && method === 'POST') {
      const rec = eidTokens.get(String(b.token || ''));
      if (!rec) return fail('验证链接无效或已过期，请返回重新获取');
      if ((Date.now() - rec.createdAt) > 30 * 60 * 1000) return fail('验证链接已过期，请返回重新获取');
      rec.verified = true;
      const u = store.userById(rec.userId);
      if (u) store.markRealnameVerified(rec.userId, { real_name: rec.username, idcard_type: rec.idcardType, idcard_no: rec.idcardNo });
      store.audit('实名验证完成', '用户 ID ' + rec.userId, rec.username + ' ' + store.maskIdcard(rec.idcardNo));
      return ok({ verified: true }, '实名验证完成');
    }
    if (p === '/xilumarket.product/detail' && method === 'GET') {
      const pid = Number(q.get('product_id') || q.get('id') || 0);
      const prod = pid ? store.getProductById(pid) : null;
      if (!prod) return null; // 非真实发布商品 → 交给缓存/离线逻辑
      if (prod.status !== 'active' && !(user && (user.is_admin || Number(user.id) === Number(prod.user_id)))) {
        if (prod.status === 'pending') return fail('该账号正在审核中，暂未上架');
        if (prod.status === 'rejected') return fail('该账号未通过审核');
        return fail('该账号已下架');
      }
      const data = store.toProduct(prod, { viewerId: user ? user.id : 0 });
      delete data.__seller; delete data.__payload;
      return ok(data);
    }

    /* ----- 以下需要登录 ----- */
    const needLogin = [
      '/xilumarket.user/info', '/xilumarket.user/profile', '/xilumarket.user/account', '/xilumarket.user/my_income',
      '/xilumarket.user/my_auth', '/xilumarket.user/display_uid_vip_info', '/xilumarket.user/wework_status',
      '/xilumarket.user/money_list', '/xilumarket.user/freeze_commission_list', '/xilumarket.user/myteam',
      '/xilumarket.user/commission_money_list', '/xilumarket.user/lottery_log_list', '/xilumarket.user/refresh_log_list',
      '/xilumarket.user/updateUser', '/xilumarket.user/setpassword', '/xilumarket.user/withdraw', '/xilumarket.user/commission_withdraw',
      '/xilumarket.engagement/overview', '/xilumarket.engagement/sign_in', '/xilumarket.engagement/lottery_draw',
      '/xilumarket.product/add', '/xilumarket.product/mylists', '/xilumarket.product/multi_status', '/xilumarket.product/change_price',
      '/xilumarket.product/del', '/xilumarket.product/refresh_product', '/xilumarket.product/toggle_collection',
      '/xilumarket.product/user_collection', '/xilumarket.product/autoprice',
      '/xilumarket.user/checkIdcardAvailable', '/xilumarket.user/auth', '/xilumarket.user/getEidToken', '/xilumarket.user/getEidResult',
      '/xilumarket.order/sure', '/xilumarket.order/create_order', '/xilumarket.order/order_detail', '/xilumarket.order/seller_detail',
      '/xilumarket.order/lists', '/xilumarket.order/sale_lists', '/xilumarket.order/csr_orders', '/xilumarket.order/cancel', '/xilumarket.order/receive',
      '/xilumarket.order/settlement', '/xilumarket.order/request_package_settlement', '/xilumarket.order/handover', '/xilumarket.pay/pay', '/xilumarket.pay/PayExtraOrder',
      '/xilumarket.pay/getProductListingFee', '/xilumarket.pay/payProductListing',
      '/xilumarket.message/system_list', '/xilumarket.message/interaction_list', '/xilumarket.message/set_read',
      '/xilumarket.coupon/my', '/xilumarket.coupon/available', '/xilumarket.coupon/available_withdraw', '/xilumarket.coupon/available_assured_listing',
      '/xilumarket.appeal/lists', '/xilumarket.appeal/cancel', '/xilumarket.forum/user_collection', '/xilumarket.forum/user_fans', '/xilumarket.forum/user_focus'
    ];
    if (needLogin.includes(p) && !user) return fail('请先登录', 401);

    /* ----- 用户中心 ----- */
    if (p === '/xilumarket.user/info' && method === 'GET') return ok(userinfoPayload(user));
    if (p === '/xilumarket.user/profile' && method === 'GET') return ok(store.userProfileData(user, userinfoPayload(user)));
    if (p === '/xilumarket.user/profile' && method === 'POST') {
      if (b.nickname !== undefined) {
        const nick = String(b.nickname || '').trim();
        if (!nick) return fail('昵称不能为空');
        if (nick.length > 20) return fail('昵称最长 20 个字符');
        store.raw.run('UPDATE users SET nickname=? WHERE id=?', nick, user.id);
      }
      if (b.avatar !== undefined && String(b.avatar).trim()) store.raw.run('UPDATE users SET avatar=? WHERE id=?', String(b.avatar).trim().slice(0, 500), user.id);
      if (b.bio !== undefined) store.raw.run('UPDATE users SET bio=? WHERE id=?', String(b.bio || '').trim().slice(0, 100), user.id);
      const fresh = store.userById(user.id);
      return ok(Object.assign(store.publicUser(fresh), { token: user.__token, avatar: fresh.avatar || '', nickname: fresh.nickname || '', bio: fresh.bio || '' }), '保存成功');
    }
    if (p === '/xilumarket.user/account' && method === 'GET') return ok(store.userAccountInfo(user));
    if (p === '/xilumarket.user/my_income' && method === 'GET') {
      const u = store.userById(user.id);
      const money = yuan(u.balance_cents);
      return ok({ money, balance: money, commission_money: yuan(u.frozen_cents), total_commission_money: yuan(u.frozen_cents), total_money: money, freeze_money: yuan(u.frozen_cents), enough: true, is_enough: 1 });
    }
    if (p === '/xilumarket.user/my_auth' && method === 'GET') return ok(store.myAuthData(user));
    if (p === '/xilumarket.user/display_uid_vip_info' && method === 'GET') return ok({ vip_level: user.vip_level || 0, vip_name: (user.vip_level || 0) > 0 ? 'VIP' + user.vip_level : '普通会员', is_vip: (user.vip_level || 0) > 0 ? 1 : 0, display_uid: String(10000 + Number(user.id)) });
    if (p === '/xilumarket.user/wework_status' && method === 'GET') return ok({ bound: 0, status: 0 });
    if (p === '/xilumarket.user/updateUser' && method === 'POST') {
      if (b.nickname !== undefined) {
        const nick = String(b.nickname || '').trim();
        if (!nick) return fail('昵称不能为空');
        if (nick.length > 20) return fail('昵称最长 20 个字符');
        store.raw.run('UPDATE users SET nickname=? WHERE id=?', nick, user.id);
      }
      if (b.avatar !== undefined && String(b.avatar).trim()) store.raw.run('UPDATE users SET avatar=? WHERE id=?', String(b.avatar).trim().slice(0,500), user.id);
      if (b.bio !== undefined) store.raw.run('UPDATE users SET bio=? WHERE id=?', String(b.bio || '').trim().slice(0, 100), user.id);
      // 实名认证状态回写：仅在核身/提交验证已完成时生效
      if (b.user_identity === 1 && b.BizToken) {
        const rec = eidTokens.get(String(b.BizToken));
        if (rec && rec.userId === user.id && rec.verified) {
          store.markRealnameVerified(user.id, { real_name: rec.username, idcard_type: rec.idcardType, idcard_no: rec.idcardNo });
        }
      }
      if (b.idcard_status === 1) {
        const cur = store.userById(user.id);
        if (cur && cur.real_name && cur.idcard_no) store.markRealnameVerified(user.id, {});
      }
      return ok(userinfoPayload(store.userById(user.id), user.__token), '保存成功');
    }
    /* ----- 实名认证 ----- */
    if (p === '/xilumarket.user/checkIdcardAvailable' && (method === 'POST' || method === 'GET')) {
      if (user.is_admin) return ok(null, '该证件号可用');
      const no = method === 'POST' ? (b.idcard_no || b.idcardNo) : (q.get('idcard_no') || '');
      const ck = checkIdNumber(no);
      if (!ck.ok) return fail(ck.msg);
      if (store.idcardUsedByOther(ck.idNo, user.id)) return fail('该证件号已被其他账号实名认证');
      return ok(null, '该证件号可用');
    }
    if (p === '/xilumarket.user/getEidToken' && (method === 'GET' || method === 'POST')) {
      if (user.is_admin) return fail('超级管理员无需实名认证');
      const src = method === 'GET' ? { username: q.get('username'), idcard_no: q.get('idcard_no'), idcard_type: 1 } : b;
      const ck = checkRealnameInput(src, user);
      if (!ck.ok) return fail(ck.msg);
      const token = 'eid_' + crypto.randomBytes(18).toString('hex');
      eidTokens.set(token, { userId: user.id, username: ck.name, idcardType: ck.idType, idcardNo: ck.idNo, verified: false, createdAt: Date.now() });
      if (eidTokens.size > 500) { eidTokens.delete(eidTokens.keys().next().value); }
      const url = originOf(req) + '/realname-verify?token=' + token;
      return ok({ Url: url, url: url, BizToken: token }, '获取核身链接成功');
    }
    if (p === '/xilumarket.user/getEidResult' && method === 'GET') {
      const token = String(q.get('BizToken') || q.get('bizToken') || '');
      const rec = eidTokens.get(token);
      if (!rec || rec.userId !== user.id) return ok({ identity_result: 0, err_msg: '验证会话不存在或已过期，请重新获取链接' });
      if ((Date.now() - rec.createdAt) > 30 * 60 * 1000) return ok({ identity_result: 0, err_msg: '验证链接已过期，请重新获取' });
      if (!rec.verified) return ok({ identity_result: 0, err_msg: '请先打开链接完成实名验证后再查询' });
      return ok({ identity_result: 1 });
    }
    if (p === '/xilumarket.user/auth' && method === 'POST') {
      if (user.is_admin) return ok({ check_status: 1 }, '提交成功');
      const ck = checkRealnameInput(b, user);
      if (!ck.ok) return fail(ck.msg);
      if (Number(b.type) === 1) {
        const rec = b.BizToken ? eidTokens.get(String(b.BizToken)) : null;
        if (!rec || rec.userId !== user.id || !rec.verified) return fail('请先完成人脸核身后再提交');
      }
      const saved = store.markRealnameVerified(user.id, { real_name: ck.name, idcard_type: ck.idType, idcard_no: ck.idNo });
      store.audit('实名认证通过', (saved.nickname || '') + '（ID ' + saved.id + '）', ck.name + ' ' + store.maskIdcard(ck.idNo) + '，方式：' + (Number(b.type) === 1 ? '人脸核身' : '身份证实名'));
      store.message(user.id, '实名认证通过', '您的实名认证已通过，现在可以正常发布账号与下单租赁。');
      return ok({ check_status: 1, real_name: ck.name, idcard_type: ck.idType, idcard_no: store.maskIdcard(ck.idNo) }, '提交成功');
    }
    if (p === '/xilumarket.user/setpassword' && method === 'POST') {
      const oldPwd = String(b.old_password || b.oldpassword || b.password_old || '');
      const newPwd = String(b.password || b.new_password || b.newpassword || '');
      if (oldPwd) {
        const r = store.changePassword(user, oldPwd, newPwd);
        if (!r.ok) return fail(r.msg);
        return ok(null, '密码修改成功');
      }
      if (newPwd.length < 6) return fail('新密码至少 6 位');
      store.raw.run('UPDATE users SET password=? WHERE id=?', require('./shop-store.js').hashPassword(newPwd), user.id);
      return ok(null, '密码设置成功');
    }
    if (p === '/xilumarket.user/money_list' && method === 'GET') {
      const page = Number(q.get('page') || 1), ps = Number(q.get('pagesize') || q.get('pageSize') || 20), type = q.get('type') || '';
      return ok(store.walletLogs(user.id, page, ps, type));
    }
    if (p === '/xilumarket.user/freeze_commission_list' && method === 'GET') return emptyPage(20);
    if (p === '/xilumarket.user/myteam' && method === 'GET') return emptyPage(10);
    if (p === '/xilumarket.user/commission_money_list' && method === 'GET') return emptyPage(10);
    if (p === '/xilumarket.user/lottery_log_list' && method === 'GET') return emptyPage(10);
    if (p === '/xilumarket.user/refresh_log_list' && method === 'GET') return emptyPage(10);
    if ((p === '/xilumarket.user/withdraw' || p === '/xilumarket.user/commission_withdraw') && method === 'POST') {
      return fail('在线提现暂未开放，如需提现请联系客服人工处理');
    }
    if (p === '/xilumarket.coupon/my' || p === '/xilumarket.coupon/available' || p === '/xilumarket.coupon/available_withdraw' || p === '/xilumarket.coupon/available_assured_listing') {
      if (method === 'GET') return emptyPage(10);
    }

    /* ----- 签到 / 抽奖 ----- */
    if (p === '/xilumarket.engagement/overview' && method === 'GET') {
      return ok(engagementState(user));
    }
    if (p === '/xilumarket.engagement/sign_in' && method === 'POST') {
      const e = store.engagementOf(user.id);
      const today = nowStr().slice(0, 10);
      if (e.last_sign === today) {
        return ok(engagementState(user), '今日已签到');
      }
      const yest = nowStr(new Date(Date.now() - 86400000)).slice(0, 10);
      const days = e.last_sign === yest ? (Number(e.sign_days) || 0) + 1 : 1;
      store.raw.run('UPDATE engagement SET sign_days=?, last_sign=?, points=points+10, lottery_chances=lottery_chances+1 WHERE user_id=?', days, today, user.id);
      return ok(engagementState(user), '签到成功，获得 10 积分和 1 次抽奖机会');
    }
    if (p === '/xilumarket.engagement/lottery_draw' && method === 'POST') {
      const prizes = [
        { name: '谢谢参与', prize_type: 'none', weight: 40 },
        { name: '1 元租号立减券', prize_type: 'coupon', weight: 25 },
        { name: '5 积分', prize_type: 'virtual', weight: 20 },
        { name: '10 元租号立减券', prize_type: 'coupon', weight: 10 },
        { name: '限定游戏周边', prize_type: 'physical', weight: 5 }
      ];
      const total = prizes.reduce((s, x) => s + x.weight, 0);
      let r = Math.random() * total, picked = prizes[0];
      for (const x of prizes) { r -= x.weight; if (r <= 0) { picked = x; break; } }
      const res = store.lotteryDraw(user, picked);
      if (!res.ok) return fail(res.msg);
      return ok({ prize: picked, lottery_chances: res.chances }, '抽奖成功：' + picked.name);
    }

    /* ----- 发布 / 商品管理 ----- */
    if (p === '/xilumarket.product/add' && method === 'POST') {
      const r = store.saveProduct(user, b);
      if (!r.ok) return fail(r.msg);
      // 发布订单时直接创建订单群聊
      try { if (imHub) imHub.ensureProductGroupById(r.id); } catch (e) {}
      return ok({ id: r.id, product_id: r.id, order_no: r.publish_no || '', publish_no: r.publish_no || '', listing_fee_paid: 0, listing_fee: 0, listing_fee_id: 0 }, '发布成功，等待审核');
    }
    if (p === '/xilumarket.product/autoprice' && (method === 'POST' || method === 'GET')) {
      const src = method === 'POST' ? b : Object.fromEntries(q.entries());
      return ok(calcAutoPrice(src));
    }
    if (p === '/xilumarket.product/mylists' && method === 'GET') {
      return ok(store.myProducts(user.id, q.get('state') === null ? '0' : q.get('state'), q.get('page'), q.get('pageSize') || q.get('pagesize')));
    }
    if (p === '/xilumarket.product/multi_status' && method === 'POST') {
      const pid = Number(b.product_id || b.id || 0);
      const prod = store.getProductById(pid);
      if (!prod) return fail('商品不存在');
      if (Number(prod.user_id) !== Number(user.id) && !user.is_admin) return fail('无权操作该商品');
      const wantActive = Number(b.status) === 2;
      if (wantActive) {
        if (prod.status === 'pending') return fail('账号正在审核中，暂不可上架');
        if (prod.status === 'rejected') return fail('账号审核未通过，请修改后重新提交');
        if (!prod.account || !prod.password) return fail('账号凭证不完整，请联系管理员补全');
        store.raw.run("UPDATE products SET status='active', updated_at=? WHERE id=?", nowStr(), pid);
      } else {
        if (prod.status === 'pending') return fail('账号正在审核中，暂不可下架');
        store.raw.run("UPDATE products SET status='offline', updated_at=? WHERE id=?", nowStr(), pid);
      }
      store.audit(wantActive ? '用户上架账号' : '用户下架账号', prod.name + '（ID ' + pid + '）', '');
      return ok({ status: wantActive ? 2 : 0 }, wantActive ? '上架成功' : '下架成功');
    }
    if (p === '/xilumarket.product/change_price' && method === 'POST') {
      const pid = Number(b.product_id || b.id || 0);
      const prod = store.getProductById(pid);
      if (!prod) return fail('商品不存在');
      if (Number(prod.user_id) !== Number(user.id) && !user.is_admin) return fail('无权操作该商品');
      const price = Math.round(Number(b.salesprice) * 100);
      if (!Number.isFinite(price) || price <= 0) return fail('请输入正确的租金');
      store.raw.run('UPDATE products SET price_cents=?, updated_at=? WHERE id=?', price, nowStr(), pid);
      return ok({ salesprice: yuan(price) }, '修改成功');
    }
    if (p === '/xilumarket.product/del' && method === 'POST') {
      const rawId = b.product_id || b.id || (Array.isArray(b.product_id_list) ? b.product_id_list[0] : 0);
      const pid = Number(rawId) || 0;
      const prod = store.getProductById(pid);
      if (!prod) return fail('商品不存在');
      if (Number(prod.user_id) !== Number(user.id) && !user.is_admin) return fail('无权操作该商品');
      const active = store.raw.get('SELECT COUNT(*) AS c FROM orders WHERE product_id=? AND state IN (0,1,2,20,26,50,52)', pid);
      if (active && active.c > 0) return fail('该账号有进行中或待支付订单，暂不可删除');
      store.raw.run('DELETE FROM favorites WHERE product_id=?', pid);
      store.raw.run('DELETE FROM products WHERE id=?', pid);
      store.audit('删除发布账号', prod.name + '（ID ' + pid + '）', '发布者删除');
      return ok(null, '删除成功');
    }
    if (p === '/xilumarket.product/refresh_product' && method === 'POST') {
      const pid = Number(b.product_id || b.id || 0);
      const prod = store.getProductById(pid);
      if (!prod) return fail('商品不存在');
      if (Number(prod.user_id) !== Number(user.id) && !user.is_admin) return fail('无权操作该商品');
      store.raw.run('UPDATE products SET refreshtime=?, updated_at=? WHERE id=?', nowStr(), nowStr(), pid);
      return ok(null, '刷新成功');
    }
    if (p === '/xilumarket.product/report_rent_search' && method === 'POST') return ok(null, '已记录');
    if (p === '/xilumarket.product/toggle_collection' && method === 'POST') {
      const r = store.toggleFavorite(user.id, b.product_id || b.id);
      if (!r.ok) return fail(r.msg);
      return ok({ is_collection: r.collected ? 1 : 0 }, r.collected ? '已加入收藏' : '已取消收藏');
    }
    if (p === '/xilumarket.product/user_collection' && method === 'GET') {
      return ok(store.favoriteList(user.id, q.get('page'), q.get('pageSize') || q.get('pagesize')));
    }

    /* ----- 订单 ----- */
    if (p === '/xilumarket.order/sure' && method === 'POST') {
      const r = store.orderPreview(user, b.ids);
      if (!r.ok) return fail(r.msg, r.code);
      return ok(r.data);
    }
    if (p === '/xilumarket.order/create_order' && method === 'POST') {
      const r = store.createOrder(user, b.ids);
      if (!r.ok) return fail(r.msg, r.code);
      // 关联订单时把买家直接拉进该账号的订单群聊
      try { if (imHub) imHub.ensureOrderGroupById(r.order.id); } catch (e) {}
      return ok({ id: r.order.id, order_no: r.order.order_no }, '下单成功');
    }
    if (p === '/xilumarket.order/order_detail' && method === 'POST') {
      const d = store.orderDetail(Number(b.order_id || 0), user);
      if (!d) return fail('订单不存在或无权查看');
      return ok(d);
    }
    if ((p === '/xilumarket.order/seller_detail') && (method === 'POST' || method === 'GET')) {
      const oid = Number(b.order_id || q.get('order_id') || q.get('id') || 0);
      const d = store.orderDetail(oid, user);
      if (!d) return fail('订单不存在或无权查看');
      return ok(d);
    }
    if (p === '/xilumarket.order/lists' && method === 'GET') {
      return ok(store.listOrders(user, { asSeller: false, state: q.get('state'), keyword: q.get('keyword'), page: q.get('page'), pageSize: q.get('pageSize') || q.get('pagesize') }));
    }
    if (p === '/xilumarket.order/sale_lists' && method === 'GET') {
      return ok(store.listOrders(user, { asSeller: true, state: q.get('state'), keyword: q.get('keyword'), page: q.get('page'), pageSize: q.get('pageSize') || q.get('pagesize') }));
    }
    if (p === '/xilumarket.order/cancel' && method === 'POST') {
      const r = store.cancelOrder(user, b.order_id || b.id);
      if (!r.ok) return fail(r.msg);
      return ok(null, '取消成功');
    }
    if (p === '/xilumarket.order/receive' && method === 'POST') {
      const o = store.raw.get('SELECT * FROM orders WHERE id=?', Number(b.order_id || b.id || 0));
      if (!o) return fail('订单不存在');
      if (Number(o.user_id) !== Number(user.id)) return fail('无权操作该订单');
      if (Number(o.pay_status) <= 0) return fail('订单尚未支付');
      store.raw.run('UPDATE orders SET receipt_status=1, updated_at=? WHERE id=?', nowStr(), o.id);
      store.audit('买家确认交付', o.order_no, '买家已确认账号信息无误');
      return ok(null, '确认成功');
    }
    if (p === '/xilumarket.order/settlement' && method === 'POST') {
      const o = store.raw.get('SELECT * FROM orders WHERE id=?', Number(b.order_id || b.id || 0));
      if (!o) return fail('订单不存在');
      if (Number(o.seller_user_id) !== Number(user.id) && !user.is_admin) return fail('无权操作该订单');
      const r = store.completeOrder(o.id, '号主结算完成');
      if (!r.ok) return fail(r.msg);
      try { if (imHub) imHub.syncHandoverTitleByOrder(o.id); } catch (e) {}
      return ok(null, '结算成功');
    }
    if (p === '/xilumarket.order/request_package_settlement' && method === 'POST') {
      const o = store.raw.get('SELECT * FROM orders WHERE id=?', Number(b.order_id || b.id || 0));
      if (!o) return fail('订单不存在');
      if (Number(o.user_id) !== Number(user.id)) return fail('无权操作该订单');
      const r = store.completeOrder(o.id, '买家申请完成订单');
      if (!r.ok) return fail(r.msg);
      try { if (imHub) imHub.syncHandoverTitleByOrder(o.id); } catch (e) {}
      return ok(null, '已提交');
    }
    if (p === '/xilumarket.order/handover' && method === 'POST') {
      if (Number(user.is_admin) === 1) return fail('管理员账号是平台客服，无需使用上号对接');
      const oid = Number(b.order_id || b.id || 0);
      const ono = String(b.order_no || '').trim();
      let o = null;
      if (oid > 0) o = store.raw.get('SELECT * FROM orders WHERE id=?', oid);
      else if (ono) o = store.raw.get('SELECT * FROM orders WHERE order_no=?', ono);
      if (!o) return fail('订单不存在');
      if (Number(o.user_id) !== Number(user.id) && Number(o.seller_user_id) !== Number(user.id)) return fail('无权操作该订单');
      if (!imHub) return fail('聊天服务暂不可用');
      const s = imHub.ensureHandoverGroup(o, user);
      if (!s) return fail('创建群聊失败');
      const info = imHub.handoverOrderInfo ? imHub.handoverOrderInfo(o) : { title: s.title, no: '', amount: '' };
      return ok({ session_id: s.id, session_type: 'group', title: s.title || info.title, order_id: o.id, order_no: o.order_no, publish_no: info.publish_no || '', amount: info.amount || '' }, '已创建上号对接群聊');
    }
    if (p === '/xilumarket.order/editOrder' && method === 'POST') {
      const o = store.raw.get('SELECT * FROM orders WHERE id=?', Number(b.order_id || b.id || 0));
      if (!o) return fail('订单不存在');
      if (Number(o.seller_user_id) !== Number(user.id) && !user.is_admin) return fail('无权操作该订单');
      if (Number(o.state) !== 0) return fail('订单已支付，不可修改');
      return ok(null, '操作成功');
    }
    if (p === '/xilumarket.pay/getProductListingFee' && (method === 'POST' || method === 'GET')) {
      const pid = Number((method === 'GET' ? (q.get('product_id') || q.get('id')) : (b.product_id || b.id)) || 0);
      const r = store.getProductListingFee(user, pid);
      if (!r.ok) return fail(r.msg);
      return ok(r.data, r.msg || '');
    }
    if (p === '/xilumarket.pay/payProductListing' && method === 'POST') {
      const r = store.payProductListing(user, b.listing_fee_id || b.id, b.pay_type || 3);
      if (!r.ok) return fail(r.msg);
      return ok(r.data, r.msg || '上架费支付成功');
    }
    if (p === '/xilumarket.pay/pay' && (method === 'GET' || method === 'POST')) {
      const orderId = Number((method === 'GET' ? (q.get('order_id') || q.get('id')) : (b.order_id || b.id)) || 0);
      const payType = Number((method === 'GET' ? q.get('pay_type') : b.pay_type) || 3);
      const r = store.payOrder(user, orderId, payType);
      if (!r.ok) return fail(r.msg);
      try { if (imHub) imHub.ensureOrderGroupById(orderId); } catch (e) {}
      if (r.paid) return ok({ paid: true, pay_status: 1, need_pay: 0 }, '支付成功');
      const proto = String(req.headers['x-forwarded-proto'] || ((req.socket && req.socket.encrypted) ? 'https' : 'http')).split(',')[0].trim();
      const host = String(req.headers['host'] || 'dlwl.zlczg.com');
      const o = store.raw.get('SELECT * FROM orders WHERE id=?', orderId);
      const payUrl = proto + '://' + host + '/pay-manual?order_no=' + encodeURIComponent(o.order_no);
      return ok({ paid: false, need_pay: 1, pay_status: 0, payUrl, payData: payUrl, payDataType: 'payurl', order_no: o.order_no, pay_price: yuan(o.pay_cents) });
    }
    if (p === '/xilumarket.pay/PayExtraOrder' && method === 'POST') {
      return fail('订单已完成，无额外费用需要支付');
    }

    /* ----- 聊天窗口「用户订单」侧栏 / 客服选择订单 ----- */
    if (p === '/xilumarket.order/csr_orders' && method === 'GET') {
      const tab = String(q.get('tab') || b.tab || 'all').trim();
      const page = Math.max(1, Number(q.get('page') || b.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(q.get('pageSize') || q.get('pagesize') || b.pageSize) || 20));
      const isAdmin = Number(user.is_admin) === 1;
      let rows = isAdmin
        ? store.raw.all('SELECT * FROM orders ORDER BY id DESC LIMIT 500')
        : store.raw.all('SELECT * FROM orders WHERE user_id=? OR seller_user_id=? ORDER BY id DESC', user.id, user.id);
      const tabFilter = (st) => {
        const n = Number(st);
        if (tab === 'unpaid') return n === 0;
        if (tab === 'ongoing') return [1, 2, 20, 26, 50, 52].includes(n);
        if (tab === 'owner_confirm') return [1, 2, 26, 50, 52].includes(n);
        if (tab === 'completed') return [3, 4, 30].includes(n);
        if (tab === 'cancelled') return [-1, 6].includes(n);
        return true;
      };
      rows = rows.filter((o) => tabFilter(o.state));
      const list = rows.slice((page - 1) * pageSize, page * pageSize).map((o) => {
        const seller = o.seller_user_id ? store.raw.get('SELECT id,nickname,mobile FROM users WHERE id=?', o.seller_user_id) : null;
        const amount = Number(o.pay_cents || 0) / 100;
        const stateText = STATE_TEXT[Number(o.state)] || '订单';
        const roleText = Number(o.user_id) === Number(user.id) ? '买家' : (Number(o.seller_user_id) === Number(user.id) ? '卖家' : '订单');
        const sellerName = seller ? (seller.nickname || ('用户 ' + seller.id)) : '平台订单';
        const img = o.image || '';
        const prod = {
          product_name: o.product_name || '账号租赁',
          product_spec: o.game || '',
          sku_name: o.game || '',
          game_name: o.game || '',
          image: img,
          thumb_image: img,
          thumb_image_text: '账号租赁',
          quantity: 1,
          count: 1,
          sum_price: amount
        };
        return {
          id: o.id,
          order_id: o.id,
          order_no: o.order_no,
          orderNo: o.order_no,
          state: Number(o.state),
          state_text: stateText,
          order_status_text: stateText,
          createtime_text: o.created_at || '',
          createtime: o.created_at || '',
          product_name: prod.product_name,
          game_name: o.game || '',
          product_spec: o.game || '',
          pay_price: amount,
          total_price: amount,
          pay_cents: Number(o.pay_cents || 0),
          role_text: roleText,
          image: img,
          seller_id: o.seller_user_id || 0,
          seller: seller ? { id: seller.id, nickname: sellerName } : null,
          seller_name: sellerName,
          order_product: [prod]
        };
      });
      return ok({ data: list, list: list, total: rows.length, page: page, pageSize: pageSize, per_page: pageSize, current_page: page, last_page: Math.max(1, Math.ceil(rows.length / pageSize)) });
    }

    /* ----- 消息 ----- */
    if (p === '/xilumarket.message/system_list' && method === 'GET') {
      return ok(store.messageList(user.id, q.get('page'), q.get('pageSize') || q.get('pagesize')));
    }
    if (p === '/xilumarket.message/interaction_list' && method === 'GET') return emptyPage(10);
    if (p === '/xilumarket.message/set_read' && method === 'POST') {
      store.markMessagesRead(user.id, b.ids || b.id);
      return ok(store.countUnread(user.id), '操作成功');
    }
    if (p === '/xilumarket.appeal/lists' && method === 'GET') return emptyPage(10);
    if (p === '/xilumarket.appeal/cancel' && method === 'POST') return fail('申诉不存在');

    return null;
  }

  return { handleApi, userinfoPayload, getRealnameRecord };
}

module.exports = { createShopApi, nowSec };
