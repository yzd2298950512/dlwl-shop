/* 东来网络 · 真实业务接口（/api/* 主站接口） */
const crypto = require('node:crypto');
const { nowStr, fmtTs, yuan, STATE_TEXT } = require('./shop-store.js');

function nowSec() { return String(Math.floor(Date.now() / 1000)); }

/* 三角洲账号评估 0.2 参数：1 元 = 35 万哈夫币（参考系数 35），12 款皮肤每款 +5 元，物资市场单价 */
const EVAL_BASE_RATE = 35;
const EVAL_SKIN_BONUS = { '怜悯': 5, '龙牙': 5, '赤枭': 5, '北极星': 5, '黑海': 5, '影锋': 5, '信条': 5, '电锯': 5, '夜枭': 5, '破晓': 5, '猎隼': 5, '苍穹': 5 };
const EVAL_MATERIAL_UNIT = { awm: 0.6, six_head: 1, six_armor: 2, other_red_egg: 6, coffee_bean: 3 };

/* ---------- 上架自动估价（比例与单价按照《三角洲账号评估 0.2》） ---------- */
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
  // 纯币比例：用户可自行填写 35-55（1 元 = N 万哈夫币），未填写或超出范围时回退到默认 35
  const rateRaw = String(body.coin_rate == null ? '' : body.coin_rate).trim();
  const rateNum = Number(rateRaw);
  const BASE_RATE = (rateRaw !== '' && Number.isFinite(rateNum) && rateNum >= 35 && rateNum <= 55) ? rateNum : EVAL_BASE_RATE;

  // 皮肤加成：按照《三角洲账号评估 0.2》，12 款皮肤每款固定 +5 元
  const skinNames = [];
  for (const key of ['red_skin', 'knife_skin', 'gold_skin']) {
    const vals = (Array.isArray(body[key]) ? body[key] : String(body[key] == null ? '' : body[key]).split(','))
      .map((s) => String(s || '').trim())
      .filter((s) => s && s !== '无' && !/^无[（(]/.test(s));
    for (const v of vals) {
      if (EVAL_SKIN_BONUS[v] !== undefined && !skinNames.includes(v)) skinNames.push(v);
    }
  }
  const skinWeight = skinNames.length;
  const skinBonus = skinNames.reduce((sum, name) => sum + Number(EVAL_SKIN_BONUS[name] || 0), 0);

  // 纯币评估：gold_coin 单位为 m（1m = 100 万哈夫币），1 亿 = 10000 / 35 ≈ 285.71 元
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

  // 上架通道标识
  const chRaw = String(body.listing_channel || '').trim();
  const isAssured = /安心|VIP|vip|assured|operated/i.test(chRaw);

  // 额外物品打包合计价格（按打包出售单价/阶梯价计算，单位：元）
  const extraQty = {
    awm: num(body.awm), six_head: num(body.six_head), six_armor: num(body.six_armor),
    other_red_egg: num(body.other_red_egg), coffee_bean: num(body.coffee_bean),
    turtle_pack: num(body.turtle_pack), slot_9_trial_card: num(body.slot_9_trial_card), blt: num(body.blt)
  };
  const extraUnit = {
    awm: EVAL_MATERIAL_UNIT.awm,
    six_head: EVAL_MATERIAL_UNIT.six_head,
    six_armor: EVAL_MATERIAL_UNIT.six_armor,
    other_red_egg: EVAL_MATERIAL_UNIT.other_red_egg,
    coffee_bean: EVAL_MATERIAL_UNIT.coffee_bean,
    turtle_pack: 1,
    slot_9_trial_card: 0,
    blt: 0.2
  };
  const includeRaw = Array.isArray(body.package_included)
    ? body.package_included.join(',')
    : String(body.package_included == null ? '' : body.package_included);
  const includeSet = includeRaw.trim()
    ? new Set(includeRaw.split(',').map((s) => String(s).trim()).filter(Boolean))
    : null;
  let packageTotal = 0;
  for (const k of Object.keys(extraQty)) {
    if (includeSet && !includeSet.has(k)) continue;
    if (extraQty[k] <= 0) continue;
    const unit = k === 'turtle_pack' ? (extraQty[k] >= 10 ? 0.5 : 1) : extraUnit[k];
    packageTotal += extraQty[k] * unit;
  }
  packageTotal = round2(packageTotal);

  // 到手金额 = 纯币按比例结算结果 + 额外物品打包合计价格
  const coinSettlement = round2(coinPriceBase);
  const received = round2(coinSettlement + packageTotal);

  return {
    price: money(received),
    account_price: money(received),
    base_price: money(coinSettlement),
    coin_price: money(coinSettlement),
    coin_settlement: money(coinSettlement),
    package_total: money(packageTotal),
    base_rate: fmtRate(BASE_RATE),
    coin_rate: fmtRate(BASE_RATE),
    rate: fmtRate(BASE_RATE),
    sate: 100,
    consumption_price: money(packageTotal),
    account_service_fee: money(0),
    account_service_fee_rate: 0,
    amount_received: money(received),
    listing_channel: isAssured ? '安心上架' : '普通区',
    skin_weight: skinWeight,
    skin_bonus: money(skinBonus),
    skin_names: skinNames
  };
}

function createShopApi(store, rootDir, imHub) {
  /* 读取后台站点设置里的客服配置，用于「上号对接」缺少专属群时的兜底 */
  function customerServiceFallback() {
    try {
      const fs = require('node:fs');
      const path = require('node:path');
      const data = JSON.parse(fs.readFileSync(path.join(rootDir, 'admin_data.json'), 'utf8'));
      const s = data.settings || {};
      const qq = String(s.customer_service || '').replace(/[^\d]/g, '');
      if (qq) return { link: 'https://wpa.qq.com/msgrd?v=3&uin=' + qq + '&site=qq&menu=yes', label: '客服QQ ' + qq };
      const wx = String(s.customer_service_wechat || '').trim();
      if (wx) return { link: '', label: '客服微信 ' + wx };
    } catch (e) {}
    return null;
  }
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
  const db = store.db;
  const q1 = (sql, ...args) => store.raw.get(sql, ...args);
  const qa = (sql, ...args) => store.raw.all(sql, ...args);
  const qr = (sql, ...args) => store.raw.run(sql, ...args);
  store.db.exec(`CREATE TABLE IF NOT EXISTS lottery_withdraw_coupons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,win_id INTEGER NOT NULL UNIQUE,
    expires INTEGER NOT NULL,withdrawal_id INTEGER UNIQUE,discount_cents INTEGER,used_at TEXT);
    CREATE INDEX IF NOT EXISTS lottery_coupons_owner ON lottery_withdraw_coupons(user_id,expires);`);
  const withdrawPrize = readCachedGet('/xilumarket.engagement/lottery_prizes')?.list?.find(x=>x.id===3 && x.coupon?.type===3);
  function couponInfo(row,fee=0) {
    const status=row.withdrawal_id?1:row.expires<=nowSec()?2:0;
    return {...withdrawPrize?.coupon,id:row.id,type:3,name:'提现减免券',status,status_text:['未使用','已使用','已过期'][status],
      expiretime:row.expires,expiretime_text:fmtTs(row.expires),min_fee:'0.00',max_discount:'20.00',discount_value:'20.00',
      discount_amount:yuan(Math.min(2000,fee)),rule:'抵扣提现手续费，最高减免20元，限用一次'};
  }
  const feeFor=cents=>Math.round(cents*5/100);
  function pageArgs(q, defPer) {
    const page = Math.max(1, Number(q.get('page') || q.get('current_page') || 1) || 1);
    const per = Math.min(100, Math.max(1, Number(q.get('pagesize') || q.get('pageSize') || q.get('per_page') || defPer || 10) || (defPer || 10)));
    return { page, per, offset: (page - 1) * per };
  }
  function pageData(rows, total, page, per) {
    return ok({ total: Number(total) || 0, per_page: per, current_page: page, last_page: Math.ceil((Number(total) || 0) / per), data: rows });
  }
  function rawPage(rows, total, page, per) {
    return { total: Number(total) || 0, per_page: per, current_page: page, last_page: Math.max(1, Math.ceil((Number(total) || 0) / per)), rows: rows, data: rows };
  }
  /* 仅读取旧缓存中的静态配置内容（协议、公告、表单等），不读取商品/用户等业务快照 */
  function readCachedGet(urlStr) {
    try {
      const u = new URL(urlStr, 'http://local.invalid');
      const params = [...u.searchParams.entries()].sort((a, b) => (a[0] + '=' + a[1]).localeCompare(b[0] + '=' + b[1]));
      const qs = params.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
      const key = u.pathname + (qs ? '?' + qs : '');
      const hash = crypto.createHash('sha1').update(key).digest('hex');
      const file = require('node:path').join(rootDir, 'api_cache', hash + '.json');
      if (!require('node:fs').existsSync(file)) return null;
      const parsed = JSON.parse(require('node:fs').readFileSync(file, 'utf8'));
      return parsed && Number(parsed.code) === 1 ? parsed.data : null;
    } catch (e) { return null; }
  }
  function userCard(u) {
    if (!u) return null;
    return {
      id: u.id, user_id: u.id, nickname: u.nickname || ('用户' + String(u.mobile || '').slice(-4)),
      avatar: u.avatar || '', bio: u.bio || '', mobile: String(u.mobile || '').replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2'),
      display_uid: String(u.display_uid || (10000 + Number(u.id))), is_vip: (u.vip_level || 0) > 0 ? 1 : 0,
      vip_level: u.vip_level || 0, createtime: Math.floor(new Date(String(u.created_at || '').replace(/-/g, '/')).getTime() / 1000) || 0,
      createtime_text: u.created_at || ''
    };
  }
  function followStats(uid, viewerId) {
    const fans = q1('SELECT COUNT(*) AS c FROM user_follows WHERE target_user_id=?', uid);
    const focus = q1('SELECT COUNT(*) AS c FROM user_follows WHERE user_id=?', uid);
    const isFocus = viewerId ? q1('SELECT 1 AS x FROM user_follows WHERE user_id=? AND target_user_id=?', viewerId, uid) : null;
    return { fans_count: Number(fans && fans.c) || 0, focus_count: Number(focus && focus.c) || 0, is_focus_count: isFocus ? 1 : 0 };
  }
  const CONSUMPTION_FIELDS = [
    { key: 'awm', name: 'AWM', type: 'number', price: '0.7', unit: '发', remark: 'AWM子弹数量', default: 0 },
    { key: 'six_head', name: '6头（满耐）', type: 'number', price: '1.5', unit: '个', remark: '请输入数字', default: 0 },
    { key: 'six_armor', name: '6甲（满耐）', type: 'number', price: '2.5', unit: '个', remark: '请输入数字', default: 0 },
    { key: 'other_red_egg', name: '红蛋（组）', type: 'number', price: '6', unit: '组', remark: '请输入数字', default: 0 },
    { key: 'coffee_bean', name: '咖啡豆', type: 'number', price: '2', unit: '个', remark: '请输入数字', default: 0 },
    { key: 'turtle_pack', name: '乌龟包', type: 'number', price: '1', unit: '个', remark: '请输入数字', default: 0 },
    { key: 'slot_9_trial_card', name: '3*3体验卡（赛季九格禁止填写）', type: 'number', price: '4', unit: '天', remark: '请输入数字', default: 0 },
    { key: 'blt', name: '巴雷特子弹', type: 'number', price: '0.4', unit: '发', remark: '请输入数字', default: 0 }
  ];
  const PACKAGE_CONSUMPTION_FIELDS = [
    { key: 'awm', name: 'AWM', price: '0.6', tier_rules: '', unit: '发', max: '2000', remark_lines: ['统一0.6元/发'] },
    { key: 'six_head', name: '6头', price: '1', tier_rules: '', unit: '个', max: '2000', remark_lines: ['统一1元/个'] },
    { key: 'six_armor', name: '6甲', price: '2', tier_rules: '', unit: '个', max: '2000', remark_lines: ['统一2元/个'] },
    { key: 'other_red_egg', name: '红蛋（组）', price: '6', tier_rules: '', unit: '组', max: '2000', remark_lines: ['统一6元/组'] },
    { key: 'coffee_bean', name: '咖啡豆', price: '3', tier_rules: '', unit: '个', max: '2000', remark_lines: ['统一3元/个'] },
    { key: 'turtle_pack', name: '乌龟包', price: '', tier_rules: '0-9:1;10+:0.5', unit: '个', max: '2000', remark_lines: ['10个以下1元/个', '10个以上统一0.5元/个'] },
    { key: 'slot_9_trial_card', name: '3*3体验卡', price: '0', tier_rules: '', unit: '天', max: '2000', remark_lines: ['统一0元/天'] },
    { key: 'blt', name: '巴雷特子弹', price: '0.2', tier_rules: '', unit: '发', max: '2000', remark_lines: ['统一0.2元/发'] }
  ];
  /* 三角洲账号评估 0.2 单价覆盖：AWM 0.6、6头 1、6甲 2、红蛋 6、咖啡豆 3 */
  const EVAL_CONSUMPTION_PRICE = { awm: '0.6', six_head: '1', six_armor: '2', other_red_egg: '6', coffee_bean: '3' };
  const EVAL_REMARK_OVERRIDE = {
    awm: '请输入您的AWM数量，单价0.6/发',
    six_head: '请输入您的6头（满耐）数量，单价1/个',
    six_armor: '请输入您的6甲（满耐）数量，单价2/个',
    coffee_bean: '选填，默认0，单价3/个（不计入预付金额）'
  };
  function applyEvalConsumption(list) {
    if (!Array.isArray(list)) return list;
    return list.map((f) => {
      if (!f || !f.key || EVAL_CONSUMPTION_PRICE[f.key] === undefined) return f;
      const price = EVAL_CONSUMPTION_PRICE[f.key];
      const out = Object.assign({}, f, { price });
      if (f.tier_rules !== undefined) { out.tier_rules = ''; out.remark_lines = ['统一' + price + '元/' + (f.unit || '个')]; }
      return out;
    });
  }
  function packageCost(body) {
    const b = body || {};
    const n = (v) => { const x = Number(String(v == null ? '' : v).replace(/[^\d.-]/g, '')); return Number.isFinite(x) && x > 0 ? x : 0; };
    const qty = { awm: n(b.awm), six_head: n(b.six_head), six_armor: n(b.six_armor), other_red_egg: n(b.other_red_egg), coffee_bean: n(b.coffee_bean), turtle_pack: n(b.turtle_pack), slot_9_trial_card: n(b.slot_9_trial_card), blt: n(b.blt) };
    let total = 0;
    total += qty.awm * EVAL_MATERIAL_UNIT.awm;
    total += qty.six_head * EVAL_MATERIAL_UNIT.six_head;
    total += qty.six_armor * EVAL_MATERIAL_UNIT.six_armor;
    total += qty.other_red_egg * EVAL_MATERIAL_UNIT.other_red_egg + qty.coffee_bean * EVAL_MATERIAL_UNIT.coffee_bean;
    total += qty.turtle_pack * 1;
    total += qty.slot_9_trial_card * 0 + qty.blt * 0.2;
    return { price: (Math.round(total * 100) / 100).toFixed(2), qty };
  }
  const FAQ_ARTICLES = [
    { id: 1, name: '如何发布账号出租？', content: '<p>登录后点击顶部「发布出租」，按页面提示填写账号信息、纯币数量、消耗品与租金，系统会自动为您估价；确认无误后提交发布。发布完成后在「个人中心 - 我发布的」中支付 ¥3 上架费即可完成上架。</p>', tags: '发布,出租', createtime: 1767225600, updatetime: 1767225600 },
    { id: 2, name: '如何租用账号？', content: '<p>在「租号大厅」或首页选择心仪的账号，进入详情页点击「立即租用」提交订单，订单支付成功后可在「我的租赁」查看账号信息，并按订单指引上号使用。</p>', tags: '租号,下单', createtime: 1767225600, updatetime: 1767225600 },
    { id: 3, name: '租金与押金如何结算？', content: '<p>订单支付金额由租金与押金组成。租赁完成后，租金按平台规则结算至号主账户；押金在订单正常完结后按规则原路退回或结算。如产生额外消耗品消耗，将按提交的消耗信息结算。</p>', tags: '结算,押金', createtime: 1767225600, updatetime: 1767225600 },
    { id: 4, name: '公司资质', content: '<p>东来网络商行依法合规经营，平台提供游戏账号租赁撮合、订单管理及在线客服等服务。如需查看营业执照等资质文件或有商务合作需求，请联系平台在线客服。</p>', tags: '资质,公司', createtime: 1767225600, updatetime: 1767225600 },
    { id: 5, name: '账号无法登录或被顶号怎么办？', content: '<p>请第一时间联系在线客服并保留下单记录。号主应当保证租赁期间账号可正常登录使用，如因号主原因导致无法正常使用，平台将协助核实并按规则处理退款或补偿。</p>', tags: '登录,售后', createtime: 1767225600, updatetime: 1767225600 },
    { id: 6, name: '提现与到账说明', content: '<p>账户余额中的可提现资金可在「我的钱包」发起提现申请，平台审核后按所选渠道打款；如遇通道维护，客服会及时通知并协助处理。云股东收益可在「云股东中心」转入余额后提现。</p>', tags: '提现,账户', createtime: 1767225600, updatetime: 1767225600 }
  ];
  const AGREEMENT_FALLBACK = {
    user_agreement: { name: '用户服务协议', content: '<h3>一、服务内容</h3><p>东来网络为用户提供游戏账号发布、租赁交易撮合、订单管理及在线客服等服务。用户使用平台服务即视为同意本协议。</p><h3>二、账号与实名</h3><p>用户应使用真实有效的手机号注册并按平台要求完成实名认证，妥善保管账号、密码及验证码，不得出租、出借或转让账号。</p><h3>三、用户行为规范</h3><p>用户不得利用平台从事违法违规行为，不得发布虚假信息、恶意刷单、恶意退款、攻击平台系统或损害其他用户合法权益。</p><h3>四、争议处理</h3><p>发生争议时，双方应友好协商解决；协商不成的，可申请平台客服介入或依法向有管辖权的人民法院提起诉讼。</p>' },
    privacy_agreement: { name: '隐私政策', content: '<h3>一、信息收集</h3><p>平台仅在提供服务和保障交易安全所必需的范围内收集您的手机号、实名认证信息、订单信息及设备网络信息。</p><h3>二、信息使用</h3><p>收集的信息用于账号登录、交易履约、风控审核、客户服务及依法配合监管，不会用于与平台服务无关的用途。</p><h3>三、信息保护</h3><p>平台采取加密存储、访问控制等措施保护您的个人信息安全，未经授权不会向第三方披露，法律法规另有规定的除外。</p><h3>四、您的权利</h3><p>您有权查询、更正或申请删除您的个人信息，可通过平台在线客服联系我们。</p>' },
    share_service: { name: '云股东服务协议', content: '<h3>一、服务说明</h3><p>云股东服务是东来网络为推广用户提供的收益分享计划，邀请好友注册并在平台完成交易后，邀请人可按平台公示规则获得相应推广收益。</p><h3>二、收益规则</h3><p>推广收益比例、结算周期及发放方式以平台公示规则为准，平台有权根据运营情况调整并提前公告。</p><h3>三、行为规范</h3><p>严禁通过虚假注册、刷单、作弊等不正当手段获取收益，一经发现平台有权取消违规收益并追究责任。</p><h3>四、其他</h3><p>本协议与平台用户服务协议具有同等效力，未尽事宜以平台公示规则为准。</p>' }
  };
  const AGREEMENT_EXTRA = {
    seller_transaction: { name: '号主（分享方）交易协议', content: `<h3>一、协议主体与适用范围</h3>
<p>本协议由账号出租方（分享方，以下简称“号主”）与东来网络平台共同订立，适用于号主在本平台发布、出租游戏账号的全部行为。</p>
<h3>二、号主权利与义务</h3>
<p>1. 号主应保证对发布的账号拥有合法使用权，如实填写账号等级、装备、库存、租赁价格、押金及登录方式等信息，不得发布虚假、夸大或误导性内容。</p>
<p>2. 号主应按约定配合承租方完成上号、验号及交接，提供真实有效的登录凭证；租赁期间不得擅自修改密码、顶号、找回账号或干扰承租方正常使用。</p>
<p>3. 号主应遵守平台交易规则，按照平台公示的结算规则收取租金；因号主原因造成订单无法正常履行的，平台有权取消订单并追究相应责任。</p>
<p>4. 号主发布账号即表示同意平台对账号信息进行审核，平台有权对违规或存在交易风险的账号进行下架处理。</p>
<h3>三、违约与争议处理</h3>
<p>号主违反本协议导致承租方或平台损失的，应依法承担赔偿责任；双方发生争议的，可申请平台客服介入处理，协商不成的可依法向有管辖权的人民法院提起诉讼。</p>` },
    goods_rule: { name: '发布协议', content: `<h3>一、发布规范</h3>
<p>发布者应如实填写账号信息，包括游戏名称、账号等级、纯币数量、流动数量、保险体力负重、AWM子弹数量、刀皮及其他装备信息，发布内容须真实、准确、完整。</p>
<h3>二、禁止发布的内容</h3>
<p>严禁发布虚假信息、盗号账号、诈骗信息、违法违规内容以及与平台交易无关的信息。</p>
<h3>三、价格与审核</h3>
<p>发布者应合理设置租金、押金及租赁期限，平台有权对发布内容进行审核；对不符合平台规范的发布内容，平台有权要求修改或直接下架处理。</p>
<h3>四、责任承担</h3>
<p>因发布虚假信息或违反平台规则造成其他用户损失或平台损失的，发布者应承担相应法律责任。</p>` },
    buyer_transaction: { name: '打手（使用方）交易协议', content: `<h3>一、协议主体与适用范围</h3>
<p>本协议由账号使用方（打手/承租方，以下简称“承租方”）与东来网络平台共同订立，适用于承租方在本平台租赁、使用游戏账号的全部行为。</p>
<h3>二、承租方权利与义务</h3>
<p>1. 承租方应按照订单约定的时间、用途使用账号，爱护账号内角色、装备、道具及资产，不得删号、毁号、恶意消耗资源或私自转移账号财产。</p>
<p>2. 承租方不得利用租赁账号从事外挂、作弊、诈骗、传播违法信息或其他违反游戏规则及法律法规的行为，不得将账号转租、出借给第三方。</p>
<p>3. 承租方应妥善保管登录凭证，使用完毕及时下线；因承租方保管不善或违规操作造成账号封禁、被盗或损失的，应承担赔偿责任。</p>
<p>4. 租赁期满后承租方应按约定及时归还账号，超过约定时间未归还的，平台有权按照订单规则处理。</p>
<h3>三、免责与争议处理</h3>
<p>因游戏官方处罚、网络故障等不可归责于平台的原因造成的损失，平台不承担直接责任；如发生纠纷，可向平台客服申请介入协调。</p>` },
    user_service: { name: '服务协议', content: '<h3>一、服务内容</h3><p>东来网络为用户提供游戏账号发布、租赁交易撮合、订单管理及在线客服等服务。用户使用平台服务即视为同意本协议。</p><h3>二、账号与实名</h3><p>用户应使用真实有效的手机号注册并按平台要求完成实名认证，妥善保管账号、密码及验证码。</p><h3>三、用户行为规范</h3><p>用户不得从事任何违法违规行为，不得发布虚假信息、恶意刷单、恶意退款、攻击平台系统或损害其他用户合法权益。</p><h3>四、隐私与安全</h3><p>平台仅在提供服务和保障交易安全所必需的范围内收集和使用用户信息。</p>' }
  };
  function allAgreements() {
    const cached = readCachedGet('/xilumarket.singlepage/config_page') || {};
    const out = {};
    Object.keys(AGREEMENT_FALLBACK).forEach((k) => {
      const c = cached[k];
      out[k] = (c && c.content) ? { name: c.name || AGREEMENT_FALLBACK[k].name, content: c.content } : AGREEMENT_FALLBACK[k];
    });
    Object.keys(AGREEMENT_EXTRA).forEach((k) => { out[k] = AGREEMENT_EXTRA[k]; });
    return out;
  }
  function siteHostName() {
    const d = String(__dirname || '');
    if (d.indexOf('-sky') >= 0) return 'tk.zlczg.com';
    if (d.indexOf('-geek') >= 0) return 'jk.zlczg.com';
    return 'dlwl.zlczg.com';
  }
  function brandizeNoticeText(v) {
    try { return String(v == null ? '' : v).replace(/https?:\/\/(?:www\.)?mddjclub\.com/gi, 'https://' + siteHostName()); } catch (e) { return v; }
  }
  function noticesFromCache() {
    const merged = [];
    const seen = {};
    for (let p = 1; p <= 4; p++) {
      const data = readCachedGet('/xilumarket.article/notice?page=' + p + '&pageSize=10');
      const rows = (data && Array.isArray(data.data)) ? data.data : [];
      for (const r of rows) {
        if (!r || !r.id || seen[r.id] || String(r.name || '').indexOf('严正声明') >= 0) continue;
        seen[r.id] = 1;
        merged.push(Object.assign({}, r, { name: brandizeNoticeText(r.name), content: brandizeNoticeText(r.content) }));
      }
      if (rows.length < 10) break;
    }
    return merged;
  }
  const EXPRESS_COMPANIES = [
    { id: 1, name: '顺丰速运', code: 'SF' }, { id: 2, name: '中通快递', code: 'ZTO' }, { id: 3, name: '圆通速递', code: 'YTO' },
    { id: 4, name: '韵达快递', code: 'YD' }, { id: 5, name: '申通快递', code: 'STO' }, { id: 6, name: '京东物流', code: 'JD' },
    { id: 7, name: '邮政EMS', code: 'EMS' }, { id: 8, name: '极兔速递', code: 'JTSD' }
  ];
  const BANKS = [
    { id: 1, name: '中国工商银行', code: 'ICBC', bin: ['622200','622202','622203','622208','621226','620200','621721','621723','622210','622211','955880'] },
    { id: 2, name: '中国农业银行', code: 'ABC', bin: ['622848','622845','622846','622849','621282','621336','623052','95599'] },
    { id: 3, name: '中国银行', code: 'BOC', bin: ['621661','621660','621663','621667','621785','622760','622761','622762','622763','456351','601382'] },
    { id: 4, name: '中国建设银行', code: 'CCB', bin: ['621700','622700','622280','436742','436745','621081','621082','621466','621467','622966','622988'] },
    { id: 5, name: '交通银行', code: 'BOCOM', bin: ['622260','622261','622262','621002','621069','621436','621335'] },
    { id: 6, name: '招商银行', code: 'CMB', bin: ['622588','622576','622577','622578','622579','621286','621483','621485','621486','622575'] },
    { id: 7, name: '中国邮政储蓄银行', code: 'PSBC', bin: ['622188','622150','622151','622199','621098','621095','621599','621798','621799','622812','95580'] },
    { id: 8, name: '中国民生银行', code: 'CMBC', bin: ['622622','622617','622619','622620','621691','421393','415599'] },
    { id: 9, name: '兴业银行', code: 'CIB', bin: ['622908','622909','622906','621084','621043','621083','438588'] },
    { id: 10, name: '中信银行', code: 'CITIC', bin: ['622690','622691','622692','622696','622698','622998','621771','621772','442729','433669'] },
    { id: 11, name: '浦发银行', code: 'SPDB', bin: ['622521','622522','622523','621390','621351','621792','622600','622601'] },
    { id: 12, name: '平安银行', code: 'PAB', bin: ['622155','622156','622297','622983','621626','622535','622536'] },
    { id: 13, name: '广发银行', code: 'CGB', bin: ['622568','622569','622570','621462','621463','621464','436768'] },
    { id: 14, name: '华夏银行', code: 'HXB', bin: ['622630','622631','622632','622633','621222','621020','621021','623020'] },
    { id: 15, name: '中国光大银行', code: 'CEB', bin: ['622660','622661','622662','622663','622664','622665','622666','622667','622668','622669','621489','621492','620535'] },
    { id: 16, name: '北京银行', code: 'BOB', bin: ['621468','622850','622851','602969','621030','621469'] }
  ];
  const AFTERSALE_CONFIG = {
    reason: [
      { name: '账号与描述不符' }, { name: '账号无法登录' }, { name: '账号被顶号/被找回' }, { name: '号主不配合' },
      { name: '账号被封禁/处罚' }, { name: '恶意消耗账号资产' }, { name: '其他问题' }
    ],
    seller_reason: [
      { name: '承租方恶意消耗资源' }, { name: '承租方违规开挂导致封号' }, { name: '承租方超时未归还' },
      { name: '承租方擅自修改账号信息' }, { name: '承租方拒不结算消耗品费用' }, { name: '其他问题' }
    ]
  };
  const DAI_CATEGORIES = [
    { id: 1, name: '哈夫币代肝', subtitle: '纯币跑刀，安全高效', content: '专业跑手为您代肝哈夫币，纯币按量结算，全程可查进度。', children: [
      { id: 11, name: '1000万哈夫币', subtitle: '约 5 小时完成' }, { id: 12, name: '2000万哈夫币', subtitle: '约 10 小时完成' }, { id: 13, name: '5000万哈夫币', subtitle: '约 24 小时完成' }
    ] },
    { id: 2, name: '赛季任务代练', subtitle: '主线/支线任务全清', content: '日常任务、赛季任务、成就代练，按时交付。', children: [
      { id: 21, name: '日常任务代清', subtitle: '1 天内完成' }, { id: 22, name: '赛季主线任务', subtitle: '按进度结算' }
    ] },
    { id: 3, name: '装备/物资收集', subtitle: '指定装备物资代刷', content: '按需求代刷指定装备与物资，价格透明。', children: [
      { id: 31, name: '红装收集', subtitle: '按件结算' }, { id: 32, name: '消耗品补给', subtitle: '按需结算' }
    ] }
  ];
  function ensureDaiSeeds() {
    const c = q1('SELECT COUNT(*) AS c FROM forum_topics');
    if (!c || !Number(c.c)) {
      const topics = [
        ['三角洲行动', '三角洲行动玩家交流与攻略分享'], ['哈夫币交易', '哈夫币行情、比例与交易经验'],
        ['账号出租经验', '号主出租账号的心得与注意事项'], ['跑刀日常', '跑刀代练接单与日常分享']
      ];
      const now = nowStr();
      for (const t of topics) qr('INSERT INTO forum_topics(name,description,icon,member_count,post_count,created_at) VALUES(?,?,?,?,?,?)', t[0], t[1], '', 0, 0, now);
    }
  }
  try { ensureDaiSeeds(); } catch (e) {}
  function userRow(id) { return store.userById(id); }
  function productFromRow(prod, viewerId) {
    if (!prod) return null;
    const d = store.toProduct(prod, { viewerId: viewerId || 0 });
    delete d.__seller; delete d.__payload;
    return d;
  }
  function forumPostView(row, viewerId) {
    const u = userRow(row.user_id);
    const isCol = viewerId ? !!q1("SELECT 1 AS x FROM forum_actions WHERE user_id=? AND target_type='collection' AND target_id=?", viewerId, row.id) : false;
    const isFav = viewerId ? !!q1("SELECT 1 AS x FROM forum_actions WHERE user_id=? AND target_type='fav' AND target_id=?", viewerId, row.id) : false;
    const images = String(row.images || '').split(',').map((s) => s.trim()).filter(Boolean);
    return {
      id: row.id, forum_id: row.id, user_id: row.user_id, topic_id: row.topic_id,
      content: row.content || '', images: images, image: images[0] || '',
      like_count: Number(row.like_count || 0), is_fav_count: isFav ? 1 : 0, is_fav: isFav ? 1 : 0,
      collection_count: Number(row.collection_count || 0), is_collection_count: isCol ? 1 : 0,
      comment_count: Number(row.comment_count || 0), status: row.status || 'approved',
      createtime: Math.floor(new Date(String(row.created_at || '').replace(/-/g, '/')).getTime() / 1000) || 0,
      createtime_text: row.created_at || '', created_at: row.created_at || '',
      user: userCard(u) || { id: row.user_id, nickname: '用户' + row.user_id, avatar: '' }
    };
  }
  function daiOrderView(row) {
    if (!row) return null;
    let extra = {};
    try { extra = JSON.parse(row.data || '{}') || {}; } catch (e) {}
    const amount = Number(row.amount_cents || 0) / 100;
    const pay = Number(row.pay_cents || 0) / 100;
    const deposit = Number(row.deposit_cents || 0) / 100;
    const user = userRow(row.user_id);
    const player = row.player_id ? q1('SELECT * FROM dai_players WHERE user_id=?', row.player_id) : null;
    return {
      id: row.id, order_id: row.id, order_no: row.order_no,
      user_id: row.user_id, player_id: row.player_id, category_id: row.category_id,
      title: row.title || extra.title || '跑刀代练订单', service_name: row.title || extra.title || '跑刀代练',
      category_name: row.title || extra.title || '跑刀代练', service_type: row.service_type || '', game_zone: row.game_zone || 'pc',
      amount: amount.toFixed(2), price: amount.toFixed(2), pay_price: pay.toFixed(2), total_price: amount.toFixed(2),
      deposit: deposit.toFixed(2), deposit_amount: deposit.toFixed(2),
      status: row.status, status_text: ({ pending: '待支付', paid: '待接单', grabbing: '已接单', doing: '进行中', done: '待确认', completed: '已完成', cancelled: '已取消' })[row.status] || row.status,
      pay_status: Number(row.pay_status) || 0, paid: Number(row.pay_status) > 0,
      progress: row.progress || '', data: extra, boost_detail: extra.boost_detail || extra, boostDetail: extra.boost_detail || extra,
      remark: extra.remark || '', game_account: extra.account || '', account: extra.account || '', password: extra.password || '',
      created_at: row.created_at, createtime: Math.floor(new Date(String(row.created_at || '').replace(/-/g, '/')).getTime() / 1000) || 0,
      createtime_text: row.created_at, user: userCard(user),
      player: player ? { user_id: player.user_id, nickname: (userRow(player.user_id) || {}).nickname || ('跑手' + player.user_id), avatar: (userRow(player.user_id) || {}).avatar || '', player_class: player.player_class, rating: player.rating } : null,
      grab_lock_text: '', can_grab_slot: true,
      order: extra, orderInfo: extra, order_info: extra
    };
  }
  function onBoardView(user) {
    const row = q1('SELECT * FROM dai_onboard WHERE user_id=?', user.id);
    const entry = q1("SELECT * FROM dai_entries WHERE user_id=? ORDER BY id DESC LIMIT 1", user.id);
    const player = q1('SELECT * FROM dai_players WHERE user_id=?', user.id);
    let data = {};
    if (row) { try { data = JSON.parse(row.data || '{}') || {}; } catch (e) {} }
    const depositPaid = row ? Number(row.deposit_paid) : 0;
    const signPaid = row ? Number(row.sign_fee_paid) : 0;
    const cheatPaid = row ? Number(row.cheat_fee_paid) : 0;
    const isPlayer = !!player;
    const stage = isPlayer || depositPaid ? 'complete' : (entry ? 'audit' : 'apply');
    return Object.assign({
      user_id: user.id, is_player: isPlayer ? 1 : 0, player_class: player ? player.player_class : (entry ? entry.player_class : 'A'),
      player_class_text: (player && player.player_class === 'B') || (entry && entry.player_class === 'B') ? '金牌跑手' : '普通跑手',
      game_zone: player ? player.game_zone : (entry ? entry.game_zone : 'pc'),
      onboard_stage: stage, status: row ? row.status : 'none', deposit_paid: depositPaid, sign_fee_paid: signPaid, cheat_fee_paid: cheatPaid,
      need_deposit: depositPaid ? 0 : 1, deposit_amount: '100.00', sign_fee: '0.00', cheat_fee: '0.00',
      can_take_orders: isPlayer && !(row && row.status === 'offline') ? 1 : 0,
      receive_status: row && row.status === 'offline' ? 'offline' : 'online',
      entry: entry || null, active_entry: entry || null, onboard: null, players: player ? [player] : []
    }, data, { onboard_stage: stage });
  }
  const DAI_CONFIG = {
    enabled: 1, title: '跑刀代练', notice: '平台跑刀代练服务已开通，下单后系统将为您匹配专业跑手。',
    min_amount: 10, service_fee_rate: 0, deposit_amount: 100, need_onboard: 0, entry_enabled: 1,
    support_zones: ['pc', 'mobile'], player_classes: [{ value: 'A', label: '普通跑手' }, { value: 'B', label: '金牌跑手' }],
    rule: '跑刀订单请在完成后及时确认，超时未确认系统将自动确认。'
  };
  function inviteCodeOfId(inviterId) { const u = userRow(inviterId); return u ? (u.invite_code || ('U' + String(u.id).padStart(5, '0'))) : ''; }
  function resolveTierFromProductPayload(prod, body) {
    const payload = store.parsePayload ? store.parsePayload(prod) : {};
    return Object.assign({}, payload, body || {});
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
    // 证件号码允许被多个账号重复使用（按运营要求放开）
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

  /* ---------- 阿里云号码隐私保护（AXB 隐私号） ---------- */
  function readCallConfig() {
    try {
      const fsp = require('fs');
      const p2 = rootDir + '/data/privacy_call.json';
      if (!fsp.existsSync(p2)) return { service_phone: '17585520396', aliyun: {} };
      const j = JSON.parse(fsp.readFileSync(p2, 'utf8') || '{}');
      return { service_phone: String(j.service_phone || '17585520396'), aliyun: j.aliyun || {} };
    } catch (e) {
      return { service_phone: '17585520396', aliyun: {} };
    }
  }
  function aliyunPercentEncode(v) {
    return encodeURIComponent(String(v)).replace(/[!'()*]/g, function (c) { return '%' + c.charCodeAt(0).toString(16).toUpperCase(); });
  }
  function aliyunBindAxb(cfg, aPhone, bPhone, expireAtSec) {
    return new Promise(function (resolve, reject) {
      const crypto = require('crypto');
      const https = require('https');
      const params = {
        AccessKeyId: cfg.access_key_id,
        Action: 'BindAxb',
        Format: 'JSON',
        RegionId: cfg.region_id || 'cn-hangzhou',
        SignatureMethod: 'HMAC-SHA1',
        SignatureNonce: String(Date.now()) + Math.random().toString(36).slice(2, 8),
        SignatureVersion: '1.0',
        Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        Version: '2017-05-25',
        PoolKey: cfg.pool_key,
        PhoneNoA: aPhone,
        PhoneNoB: bPhone,
        ExpireTime: new Date((Number(expireAtSec) || Math.floor(Date.now() / 1000) + 7200) * 1000).toISOString().replace('T', ' ').slice(0, 19)
      };
      if (cfg.expect_city) params.ExpectCity = cfg.expect_city;
      const keys = Object.keys(params).sort();
      const canonical = keys.map(function (k) { return aliyunPercentEncode(k) + '=' + aliyunPercentEncode(params[k]); }).join('&');
      const stringToSign = 'GET&' + aliyunPercentEncode('/') + '&' + aliyunPercentEncode(canonical);
      const signature = crypto.createHmac('sha1', cfg.access_key_secret + '&').update(stringToSign).digest('base64');
      const url = 'https://dyplsapi.aliyuncs.com/?Signature=' + aliyunPercentEncode(signature) + '&' + canonical;
      const req2 = https.get(url, function (res2) {
        let buf = '';
        res2.on('data', function (d) { buf += d; });
        res2.on('end', function () {
          try { resolve(JSON.parse(buf)); } catch (e) { reject(new Error('aliyun parse fail: ' + buf.slice(0, 200))); }
        });
      });
      req2.on('error', reject);
      req2.setTimeout(8000, function () { req2.destroy(new Error('aliyun timeout')); });
    });
  }

  async function handleApi(req, method, apiPath, body) {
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
      const event = String(b.event || '');
      return store.sms.send(mobile,event,clientIp(req)).then(error=>error?fail(error):ok({expires_in:300},'验证码已发送，5 分钟内有效'));
    }
    if (p === '/sms/check' || p === '/user/changemobile') return fail('暂不支持在线换绑，请联系客服');
    if (p === '/xilumarket.user/register' && method === 'POST') {
      const mobile = String(b.mobile || '').trim();
      const password = String(b.password || '');
      const code = String(b.code || '').trim();
      const ip = clientIp(req);
      if (!/^1[3-9]\d{9}$/.test(mobile)) return fail('请输入正确的手机号');
      const blocked = store.isBlacklisted({ mobile, ip });
      if (blocked) return fail(blocked.type === 'mobile' ? '该手机号已被列入黑名单，无法注册本平台' : '当前网络 IP 已被列入黑名单，无法注册本平台');
      if (password.length < 6) return fail('密码至少 6 位');
      if(!store.sms.consume(mobile,'register',code))return fail('验证码错误或已过期');
      const r = store.registerUser({ mobile, password });
      if (!r.ok) return fail(r.msg);
      const inviteCode = String(b.puser_code || b.invite_code || b.invite || b.share_code || q.get('invite') || q.get('share_code') || '').trim();
      if (inviteCode) { try { store.bindInviter(r.user.id, inviteCode); } catch (e) {} }
      store.setUserIp(r.user.id, ip, true);
      return ok({ userinfo: userinfoPayload(r.user) }, '注册成功，请登录');
    }
    /* 扫码注册 = 购买订单 */
    if (p === '/xilumarket.scan/purchase' && method === 'POST') {
      const r = store.scanPurchase({ mobile: b.mobile, password: b.password, code: b.code, productId: b.product_id || b.productId || b.id });
      if (!r.ok) return fail(r.msg, r.code || 0);
      try { if (imHub) imHub.ensureOrderGroupById(r.order.id); } catch (e) {}
      return ok({ userinfo: userinfoPayload(r.user), order: { id: r.order.id, order_no: r.order.order_no, state: Number(r.order.state) } }, '注册成功，订单已开通');
    }
    if (p === '/xilumarket.user/check_mobile') {
      const mobile = String(b.mobile || q.get('mobile') || '').trim();
      if (!/^1[3-9]\d{9}$/.test(mobile)) return fail('请输入正确的手机号');
      const exists = !!q1('SELECT id FROM users WHERE mobile=?', mobile);
      return ok({ mobile, registered: exists }, exists ? '已注册' : '该号码还未注册');
    }
    if (p === '/xilumarket.user/login' && method === 'POST') {
      const account = String(b.account || b.mobile || b.username || '').trim();
      const password = String(b.password || '').trim();
      if (!account || !password) return fail('请输入手机号和密码');
      const r = store.loginUser(account, password);
      if (!r.ok) return fail(r.msg);
      store.setUserIp(r.user.id, clientIp(req), false);
      try { const ic = String(b.puser_code || b.share_code || q.get('invite') || q.get('share_code') || '').trim(); if (ic) store.bindInviter(r.user.id, ic); } catch (e) {}
      return ok({ userinfo: userinfoPayload(r.user) }, '登录成功');
    }
    if (p === '/xilumarket.user/mobilelogin' && method === 'POST') {
      const mobile = String(b.mobile || b.account || '').trim();
      const code = String(b.code || b.password || '').trim();
      const r = store.loginByMobileCode(mobile, code);
      if (!r.ok) return fail(r.msg);
      store.setUserIp(r.user.id, clientIp(req), false);
      try { const ic = String(b.puser_code || b.share_code || q.get('invite') || q.get('share_code') || '').trim(); if (ic) store.bindInviter(r.user.id, ic); } catch (e) {}
      return ok({ userinfo: userinfoPayload(r.user) }, '登录成功');
    }
    if (p === '/xilumarket.user/resetpassword' && method === 'POST') {
      const mobile = String(b.mobile || '').trim();
      const code = String(b.code || '').trim();
      const password = String(b.password || b.new_password || '');
      if(password.length<6)return fail('密码至少 6 位');
      if(!store.sms.consume(mobile,'resetpwd',code))return fail('验证码错误或已过期');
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
    if (p === '/xilumarket.product/qr' && method === 'GET') {
      const q = query(apiPath);
      const qr = store.ensureProductQr(Number(q.get('id') || q.get('product_id') || 0));
      if (!qr) return fail('二维码生成失败，请稍后重试');
      return ok(qr);
    }
    /* 订单群内联系对方：创建/复用与号主或打手的私聊 */
    if (p === '/xilumarket.im/contact_peer' && method === 'POST') {
      if (!user) return fail('请先登录', 401);
      const kw = String(b.keyword || b.session_id || '').trim();
      if (!kw) return fail('缺少群聊标识');
      let srow = null;
      if (/^\d+$/.test(kw)) srow = q1('SELECT * FROM im_sessions WHERE id=?', Number(kw));
      if (!srow) srow = q1('SELECT * FROM im_sessions WHERE title LIKE ? ORDER BY id DESC LIMIT 1', '%' + kw + '%');
      if (!srow) return fail('群聊不存在');
      const order = srow.order_id ? q1('SELECT * FROM orders WHERE id=?', Number(srow.order_id)) : null;
      const prod = (!order && srow.product_id) ? q1('SELECT * FROM products WHERE id=?', Number(srow.product_id)) : null;
      let peerId = 0;
      if (order) {
        if (Number(order.user_id) === Number(user.id)) peerId = Number(order.seller_user_id) || 0;
        else if (Number(order.seller_user_id) === Number(user.id)) peerId = Number(order.user_id) || 0;
      }
      if (!peerId && prod && Number(prod.user_id) === Number(user.id)) return fail('该群暂无打手，请等待下单后再联系');
      if (!peerId) return fail('未找到可联系的对方');
      const peer = q1('SELECT * FROM users WHERE id=?', Number(peerId));
      if (!peer) return fail('对方账号不存在');
      if (!imHub || typeof imHub.ensureDirectSession !== 'function') return fail('聊天服务不可用');
      const ds = imHub.ensureDirectSession(user, peer);
      try { if (imHub.notifySessionList) { imHub.notifySessionList(user.id); imHub.notifySessionList(peer.id); } } catch (e) {}
      return ok({ session_id: ds ? ds.id : 0, peer: { id: peer.id, nickname: peer.nickname || '', avatar: peer.avatar || '' } }, '已发起私聊');
    }
    /* 阿里云隐私号通话记录回调（无需登录） */
    if (p === '/xilumarket.call/callback') {
      try {
        require('fs').appendFileSync(rootDir + '/data/privacy_call.log', new Date().toISOString() + ' CALLBACK ' + JSON.stringify(b).slice(0, 600) + '\n');
      } catch (e) {}
      return ok({ code: 'OK' });
    }

    /* 订单流程：双方点击上号完毕 */
    if (p === '/xilumarket.order/handover_done' && method === 'POST') {
      if (!user) return fail('请先登录', 401);
      const no = String(b.order_no || '');
      const o = q1('SELECT * FROM orders WHERE order_no=? OR id=?', no, Number(b.order_id) || 0);
      if (!o) return fail('订单不存在');
      const isBuyer = Number(o.user_id) === Number(user.id);
      const isSeller = Number(o.seller_user_id) === Number(user.id);
      if (!isBuyer && !isSeller) return fail('无权操作该订单', 403);
      const st = Number(o.state);
      if (![0, 1, 20].includes(st)) return fail('当前阶段无需确认上号');
      if (isBuyer) qr('UPDATE orders SET handover_buyer_ready=1, updated_at=? WHERE id=?', new Date().toISOString(), o.id);
      else qr('UPDATE orders SET handover_seller_ready=1, updated_at=? WHERE id=?', new Date().toISOString(), o.id);
      const fresh = q1('SELECT handover_seller_ready, handover_buyer_ready FROM orders WHERE id=?', o.id) || {};
      const both = (Number(fresh.handover_seller_ready) && Number(fresh.handover_buyer_ready)) ? 1 : 0;
      return ok({ both_ready: both, role: isBuyer ? 'buyer' : 'seller' });
    }

    /* 订单流程：打手确认出租物品 / 确认收货 */
    if (p === '/xilumarket.order/flow_state' && method === 'POST') {
      if (!user) return fail('请先登录', 401);
      const no = String(b.order_no || '');
      const o = q1('SELECT * FROM orders WHERE order_no=? OR id=?', no, Number(b.order_id) || 0);
      if (!o) return fail('订单不存在');
      const isBuyer = Number(o.user_id) === Number(user.id);
      const isSeller = Number(o.seller_user_id) === Number(user.id);
      const isAdmin = /超级管理员/.test(String(user.role || ''));
      if (!isBuyer && !isSeller && !isAdmin) return fail('无权查看该订单', 403);
      const st = Number(o.state);
      const sr = Number(o.handover_seller_ready) || 0, br = Number(o.handover_buyer_ready) || 0;
      const myReady = isBuyer ? br : sr;
      const bothReady = (sr && br) ? 1 : 0;
      let stage = 'done';
      if (st === 0 || st === 1 || st === 20) stage = bothReady ? 'item' : 'handover';
      else if (st === 2) stage = 'receipt';
      return ok({
        role: isBuyer ? 'buyer' : isSeller ? 'seller' : 'admin', state: st,
        is_admin: isAdmin ? 1 : 0, stage: stage, paid: Number(o.pay_status) > 0 ? 1 : 0,
        can_item: isBuyer && (st === 1 || st === 20) && sr === 1 && br === 1,
        can_receipt: isBuyer && st === 2,
        can_handover: (isBuyer || isSeller) && (st === 1 || st === 20 || st === 0) && !myReady,
        my_ready: myReady ? 1 : 0,
        both_ready: bothReady
      });
    }
    /* IM 群成员：供 @ 面板使用（默认取该用户最近活跃的群） */
    if (p === '/xilumarket.order/im_group_members') {
      if (!user) return fail('请先登录', 401);
      const map = globalThis.__imLastGroup || {};
      let sid = Number(b.session_id) || Number(map[user.id]) || 0;
      if (!sid) {
        const g = q1("SELECT s.id AS id FROM im_members m JOIN im_sessions s ON s.id=m.session_id WHERE m.user_id=? AND s.type='group' ORDER BY COALESCE(s.last_msg_at,'') DESC, s.id DESC LIMIT 1", user.id);
        sid = Number(g && g.id) || 0;
      }
      let rows = [];
      let errMsg = '';
      if (sid) {
        try {
          rows = store.raw.all("SELECT u.id AS id, u.nickname AS nickname, u.avatar AS avatar FROM im_members m JOIN users u ON u.id=m.user_id WHERE m.session_id=? ORDER BY u.id", sid);
        } catch (e) { rows = []; errMsg = String((e && e.message) || e); }
      }
      try {
        require('fs').appendFileSync(rootDir + '/data/flow_probe.log', new Date().toISOString() + ' {"tag":"im_members","uid":' + Number(user.id) + ',"sid":' + Number(sid) + ',"n":' + rows.length + ',"err":"' + String(errMsg).replace(/"/g, "'") + '"}\n');
      } catch (e) {}
      return ok({ session_id: sid, list: rows.map((r) => ({ id: Number(r.id) || 0, nickname: String(r.nickname || ('用户' + String(r.id))), avatar: String(r.avatar || '/webStatic/donglai-day.png') })) });
    }
    /* 订单流程：前端探测（定位面板失败时用于排查） */
    if (p === '/xilumarket.order/flow_probe') {
      try {
        require('fs').appendFileSync(rootDir + '/data/flow_probe.log', new Date().toISOString() + ' ' + JSON.stringify(b).slice(0, 500) + '\n');
      } catch (e) {}
      return ok({});
    }
    /* 订单流程：超级管理员在群聊订单面板按步骤手动确认 */
    if (p === '/xilumarket.order/admin_flow_step' && method === 'POST') {
      if (!user) return fail('请先登录', 401);
      if (!/超级管理员/.test(String(user.role || ''))) return fail('仅超级管理员可操作', 403);
      const no = String(b.order_no || '');
      const o = q1('SELECT * FROM orders WHERE order_no=? OR id=?', no, Number(b.order_id) || 0);
      if (!o) return fail('订单不存在');
      const step = String(b.step || '');
      const st = Number(o.state);
      const nowIso = new Date().toISOString();
      if (st === -1 || st === 6) return fail('订单已取消或已退款');
      if (!Number(o.pay_status)) return fail('订单尚未支付，无法推进');
      if (step === 'handover') {
        if (st === 2 || st === 3) return ok({ state: st }, '已进入进行中');
        qr('UPDATE orders SET handover_seller_ready=1, handover_buyer_ready=1, updated_at=? WHERE id=?', nowIso, o.id);
        try { store.audit('管理员确认上号', o.order_no, '管理员手动确认双方上号完毕'); } catch (e) {}
        return ok({ state: st }, '已确认上号完毕');
      }
      if (step === 'item') {
        if (st === 2 || st === 3) return ok({ state: st }, '订单已在进行中');
        qr('UPDATE orders SET handover_seller_ready=1, handover_buyer_ready=1, state=2, order_status=2, receipt_status=1, updated_at=? WHERE id=?', nowIso, o.id);
        try { store.audit('管理员确认出租物品', o.order_no, '管理员手动确认出租物品，订单进入进行中'); } catch (e) {}
        return ok({ state: 2 }, '已确认出租物品，订单进入进行中');
      }
      if (step === 'receipt' || step === 'done') {
        if (st === 3 || st === 4 || st === 30) return ok({ state: st }, '订单已完成');
        const r = store.completeOrder(o.id, step === 'receipt' ? '管理员确认收货' : '管理员手动完成订单');
        if (!r || !r.ok) return fail((r && r.msg) || '确认失败');
        return ok({ state: 3 }, '订单已完成');
      }
      return fail('未知的流程步骤');
    }
    /* 订单流程：超级管理员在群聊订单面板手动确认下一步 */
    if (p === '/xilumarket.order/admin_flow_next' && method === 'POST') {
      if (!user) return fail('请先登录', 401);
      if (!/超级管理员/.test(String(user.role || ''))) return fail('仅超级管理员可操作', 403);
      const no = String(b.order_no || '');
      const o = q1('SELECT * FROM orders WHERE order_no=? OR id=?', no, Number(b.order_id) || 0);
      if (!o) return fail('订单不存在');
      const st = Number(o.state);
      const nowIso = new Date().toISOString();
      const sr = Number(o.handover_seller_ready) || 0, br = Number(o.handover_buyer_ready) || 0;
      if (st === 0 || st === 1 || st === 20) {
        if (!(sr && br)) {
          qr('UPDATE orders SET handover_seller_ready=1, handover_buyer_ready=1, updated_at=? WHERE id=?', nowIso, o.id);
          try { store.audit('管理员确认上号', o.order_no, '管理员手动确认双方上号完毕'); } catch (e) {}
          return ok({ stage: 'item', state: st }, '已确认上号完毕');
        }
        qr('UPDATE orders SET state=2, order_status=2, receipt_status=1, updated_at=? WHERE id=?', nowIso, o.id);
        try { store.audit('管理员确认出租物品', o.order_no, '管理员手动确认出租物品，订单进入进行中'); } catch (e) {}
        return ok({ stage: 'receipt', state: 2 }, '已确认出租物品，订单进入进行中');
      }
      if (st === 2) {
        const r = store.completeOrder(o.id, '管理员确认收货');
        if (!r || !r.ok) return fail((r && r.msg) || '确认失败');
        return ok({ stage: 'done', state: 3 }, '订单已完成');
      }
      return fail('订单已完成，无需继续确认');
    }
    if (p === '/xilumarket.order/confirm_item' && method === 'POST') {
      if (!user) return fail('请先登录', 401);
      const no = String(b.order_no || '');
      const o = q1('SELECT * FROM orders WHERE order_no=? OR id=?', no, Number(b.order_id) || 0);
      if (!o) return fail('订单不存在');
      if (Number(o.user_id) !== Number(user.id)) return fail('仅打手可确认', 403);
      if (![1, 20].includes(Number(o.state))) return fail('当前状态不可确认');
      if (!(Number(o.handover_seller_ready) && Number(o.handover_buyer_ready))) return fail('请双方先点击「上号完毕」');
      qr('UPDATE orders SET state=2, order_status=2, receipt_status=1, updated_at=? WHERE id=?', new Date().toISOString(), o.id);
      try { store.audit('确认出租物品', o.order_no, '打手已确认出租物品，订单进入进行中'); } catch (e) {}
      return ok({ state: 2 });
    }
    if (p === '/xilumarket.order/confirm_receipt' && method === 'POST') {
      if (!user) return fail('请先登录', 401);
      const no = String(b.order_no || '');
      const o = q1('SELECT * FROM orders WHERE order_no=? OR id=?', no, Number(b.order_id) || 0);
      if (!o) return fail('订单不存在');
      if (Number(o.user_id) !== Number(user.id)) return fail('仅打手可确认', 403);
      if (Number(o.state) !== 2) return fail('当前状态不可确认收货');
      const r = store.completeOrder(o.id, '打手确认收货');
      if (!r || !r.ok) return fail((r && r.msg) || '确认失败');
      return ok({ state: 3 });
    }

    /* 客服：群成员（独立接口，避免与通用列表路由冲突） */
    if (p === '/xilumarket.im.csr_members' && method === 'GET') {
      if (!user || (Number(user.is_admin) !== 1 && String(user.role || '').indexOf('客服') < 0)) return fail('仅客服可操作', 403);
      const kw = String(query(apiPath).get('keyword') || '').trim();
      if (!kw) return fail('缺少群聊标识');
      let srow = /^\d+$/.test(kw) ? q1('SELECT * FROM im_sessions WHERE id=?', Number(kw)) : null;
      if (!srow) srow = q1('SELECT * FROM im_sessions WHERE title LIKE ? ORDER BY id DESC LIMIT 1', '%' + kw + '%');
      if (!srow) return fail('未找到该群聊');
      const rows = store.raw ? store.raw.all("SELECT m.role AS member_role, m.user_id, u.nickname, u.avatar, u.role AS user_role, u.is_admin, u.mobile FROM im_members m JOIN users u ON u.id=m.user_id WHERE m.session_id=? ORDER BY CASE m.role WHEN 'seller' THEN 1 WHEN 'buyer' THEN 2 WHEN 'csr' THEN 3 ELSE 4 END, m.user_id", srow.id) : [];
      const list = (rows || []).map(function (r) {
        const role = r.member_role === 'seller' ? '出租方' : r.member_role === 'buyer' ? '打手' : r.member_role === 'csr' ? '管理员' : (Number(r.is_admin) === 1 ? '管理员' : '成员');
        return { id: Number(r.user_id), nickname: r.nickname || ('用户' + r.user_id), avatar: r.avatar || '', role: role, is_admin: Number(r.is_admin) === 1, mobile: String(r.mobile || '') };
      });
      return ok({ session: { id: srow.id, title: srow.title || '' }, total: list.length, list: list });
    }

    /* 客服群管理：群成员、撤回、解散、拉黑 */
    if (p === '/xilumarket.im.dissolve' && method === 'POST') {
      if (!user || (Number(user.is_admin) !== 1 && String(user.role || '').indexOf('客服') < 0)) return fail('仅客服可操作', 403);
      const sid = Number(b.session_id) || 0;
      if (!sid) return fail('缺少会话');
      const r = imHub.dissolveSession(sid);
      if (!r.ok) return fail(r.msg || '解散失败');
      return ok({ dissolved: true });
    }
    if (p === '/xilumarket.im.recall' && method === 'POST') {
      if (!user || (Number(user.is_admin) !== 1 && String(user.role || '').indexOf('客服') < 0)) return fail('仅客服可操作', 403);
      const mid = Number(b.message_id) || 0;
      if (!mid) return fail('缺少消息');
      const r = imHub.adminRecallMessage(mid);
      if (!r.ok) return fail(r.msg || '撤回失败');
      return ok({ recalled: true });
    }
    if (p === '/xilumarket.im.admin_messages' && method === 'GET') {
      if (!user || (Number(user.is_admin) !== 1 && String(user.role || '').indexOf('客服') < 0)) return fail('仅客服可操作', 403);
      const sid = Number(query(apiPath).get('session_id')) || 0;
      if (!sid) return fail('缺少会话');
      const rows = imHub.adminChatMessages(sid, 0) || [];
      return ok({ list: rows.slice(-30) });
    }
    if (p === '/xilumarket.im.block_user' && method === 'POST') {
      if (!user || (Number(user.is_admin) !== 1 && String(user.role || '').indexOf('客服') < 0)) return fail('仅客服可操作', 403);
      const uid = Number(b.user_id) || 0;
      const target = q1('SELECT * FROM users WHERE id=?', uid);
      if (!target) return fail('用户不存在');
      if (Number(target.is_admin) === 1 || uid === 1) return fail('不能拉黑管理员账号');
      const reason = String(b.reason || '客服拉黑违规用户');
      try { store.addBlacklistEntry('mobile', target.mobile, { reason }); } catch (e) {}
      const ip = String(target.register_ip || target.last_ip || '').trim();
      if (ip) { try { store.addBlacklistEntry('ip', ip, { reason }); } catch (e) {} }
      const del = store.adminDeleteUser(uid);
      if (!del || !del.ok) return fail((del && del.msg) || '删除用户失败');
      return ok({ deleted: true, mobile: target.mobile });
    }

    /* 解人脸专用群：群内发送说明与二维码 */
    if (p === '/xilumarket.im.face_unlock' && method === 'POST') {
      if (!user) return fail('请先登录', 401);
      const no = String(b.order_no || '').trim();
      if (!no) return fail('未识别订单号');
      let gs = q1('SELECT * FROM im_sessions WHERE order_no=? ORDER BY id ASC LIMIT 1', no);
      if (!gs) gs = q1("SELECT * FROM im_sessions WHERE kind IN ('product','order') AND title LIKE ? ORDER BY id DESC LIMIT 1", '%' + no + '%');
      if (!gs) return fail('未找到订单群');
      const mem = q1('SELECT * FROM im_members WHERE session_id=? AND user_id=?', gs.id, user.id);
      if (!mem) return fail('不在该群', 403);
      const imgs = store.listMediaImages('face_group_qr') || [];
      const lastQr = imgs.length ? imgs[imgs.length - 1] : null;
      const qrUrl = lastQr ? ('/default-images/' + lastQr.id) : '';
      const text = '解人脸专用群\n申请加群时请填写订单号：' + no + ' 验证进群\n解开人脸后请及时退出群聊';
      imHub.sendCustomMessage(gs.id, user.id, 'default', text);
      if (qrUrl) imHub.sendCustomMessage(gs.id, user.id, 'image', qrUrl);
      return ok({ sent: true, qr: qrUrl });
    }
    if (p === '/xilumarket.config.face_qr' && method === 'GET') {
      const imgs = store.listMediaImages('face_group_qr') || [];
      const lastQr = imgs.length ? imgs[imgs.length - 1] : null;
      return ok({ url: lastQr ? ('/default-images/' + lastQr.id) : '', id: lastQr ? lastQr.id : 0 });
    }

    /* 拨打电话：手机端获取客服/对方号码（虚拟号接入后替换为 X 号码） */
    if (p === '/xilumarket.im/call_number' && (method === 'POST' || method === 'GET')) {
      if (!user) return fail('请先登录', 401);
      const src = method === 'POST' ? b : Object.fromEntries(q.entries());
      const target = String(src.target || 'peer');
      if (target === 'csr') {
        let row = q1("SELECT mobile FROM users WHERE is_admin=1 AND mobile<>'' AND (role LIKE '%客服%' OR nickname LIKE '%客服%') ORDER BY id ASC LIMIT 1");
        if (!row) row = q1("SELECT mobile FROM users WHERE is_admin=1 AND mobile<>'' ORDER BY id ASC LIMIT 1");
        const cfg = readCallConfig();
        const csrPhone = String(cfg.service_phone || (row && row.mobile) || '17585520396');
        if (!csrPhone) return fail('客服电话未配置');
        return ok({ phone: csrPhone, virtual: false, target: 'csr' });
      }
      const rawNo = String(src.order_no || src.keyword || '').trim();
      let order = null;
      if (/^\d+$/.test(rawNo)) order = q1('SELECT * FROM orders WHERE id=?', Number(rawNo));
      if (!order && rawNo) order = q1('SELECT * FROM orders WHERE order_no=? LIMIT 1', rawNo);
      if (!order) {
        const g = q1('SELECT * FROM im_sessions WHERE title LIKE ? ORDER BY id DESC LIMIT 1', '%' + rawNo + '%');
        if (g && g.order_id) order = q1('SELECT * FROM orders WHERE id=?', Number(g.order_id));
        if (!order && g && g.product_id) {
          const p2 = q1('SELECT * FROM products WHERE id=?', Number(g.product_id));
          if (p2 && Number(p2.user_id) !== Number(user.id)) {
            const u2 = q1('SELECT mobile FROM users WHERE id=?', Number(p2.user_id));
            if (u2 && u2.mobile) return ok({ phone: u2.mobile, virtual: false, target: 'seller' });
          }
          return fail('暂无可拨打的对方号码');
        }
      }
      if (!order) return fail('未找到订单');
      const peerId = Number(order.user_id) === Number(user.id) ? Number(order.seller_user_id) : Number(order.user_id);
      if (!peerId) return fail('暂无可拨打的对方号码');
      const peer = q1('SELECT mobile FROM users WHERE id=?', Number(peerId));
      if (!peer || !peer.mobile) return fail('对方未预留手机号');
      const peerTarget = Number(order.user_id) === Number(user.id) ? 'seller' : 'buyer';
      const myPhone = String(user.mobile || '');
      const cfg = readCallConfig();
      const ali = cfg.aliyun || {};
      let phone = peer.mobile;
      let virtual = false;
      if (ali.enabled && ali.access_key_id && ali.access_key_secret && ali.pool_key && myPhone) {
        const orderNo = String(order.order_no || order.id);
        const nowTs = nowSec();
        const cachedRow = q1('SELECT * FROM privacy_bindings WHERE order_no=? AND a_phone=? AND b_phone=? AND expire_at>?', orderNo, myPhone, peer.mobile, nowTs);
        if (cachedRow && cachedRow.secret_no) {
          phone = cachedRow.secret_no;
          virtual = true;
        } else {
          const expireAt = nowTs + Number(ali.expire_seconds || 7200);
          try {
            const jr = await aliyunBindAxb(ali, myPhone, peer.mobile, expireAt);
            if (jr && jr.Code === 'OK' && jr.SecretNo) {
              phone = jr.SecretNo;
              virtual = true;
              try {
                store.raw.run('INSERT OR REPLACE INTO privacy_bindings(order_no,a_phone,b_phone,secret_no,bind_id,expire_at,created_at) VALUES(?,?,?,?,?,?,?)', orderNo, myPhone, peer.mobile, jr.SecretNo, String(jr.BindId || ''), expireAt, new Date().toISOString());
              } catch (e) {}
            } else {
              try { require('fs').appendFileSync(rootDir + '/data/privacy_call.log', new Date().toISOString() + ' BIND_FAIL ' + JSON.stringify(jr).slice(0, 400) + '\n'); } catch (e2) {}
            }
          } catch (e) {
            try { require('fs').appendFileSync(rootDir + '/data/privacy_call.log', new Date().toISOString() + ' BIND_ERR ' + ((e && e.message) || e) + '\n'); } catch (e2) {}
          }
        }
      }
      return ok({ phone, virtual, target: peerTarget });
    }
    /* 群成员列表（订单群/商品群） */
    if (p === '/xilumarket.im/members' && method === 'GET') {
      const q = query(apiPath);
      const kw = String(q.get('keyword') || q.get('session_id') || '').trim();
      const db = store.raw || store.db;
      if (!db || typeof db.get !== 'function') return fail('群聊数据不可用');
      if (!kw) return fail('缺少群聊标识');
      let srow = null;
      if (/^\d+$/.test(kw)) srow = db.get('SELECT * FROM im_sessions WHERE id=?', Number(kw));
      if (!srow) srow = db.get('SELECT * FROM im_sessions WHERE title LIKE ? ORDER BY id DESC LIMIT 1', '%' + kw + '%');
      if (!srow) return fail('未找到该群聊');
      const rows = db.all("SELECT m.role AS member_role, m.user_id, u.nickname, u.avatar, u.role AS user_role, u.is_admin, u.mobile FROM im_members m JOIN users u ON u.id=m.user_id WHERE m.session_id=? ORDER BY CASE m.role WHEN 'seller' THEN 1 WHEN 'buyer' THEN 2 WHEN 'csr' THEN 3 ELSE 4 END, m.user_id", srow.id);
      const list = (rows || []).map(function (r) {
        const role = r.member_role === 'seller' ? '出租方' : r.member_role === 'buyer' ? '打手' : r.member_role === 'csr' ? '管理员' : (Number(r.is_admin) === 1 ? '管理员' : '成员');
        const mob = String(r.mobile || '');
        return { id: Number(r.user_id), nickname: r.nickname || '用户', avatar: r.avatar || '', role: role, member_role: r.member_role || 'member', mobile: mob.length >= 7 ? mob.slice(0, 3) + '****' + mob.slice(-4) : '' };
      });
      return ok({ session: { id: srow.id, title: srow.title || '' }, total: list.length, list: list });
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
      if (!data.images_text || (Array.isArray(data.images_text) && !data.images_text.length)) data.images_text = data.images || "";
      if (!data.thumb_image_text) data.thumb_image_text = data.thumb_image || "";
      delete data.__seller; delete data.__payload;
      if (user) {
        try {
          const nowTs = Math.floor(Date.now() / 1000);
          const prev = store.raw.get('SELECT id FROM product_views WHERE user_id=? AND product_id=?', user.id, pid);
          if (prev) store.raw.run('UPDATE product_views SET view_time=?, created_at=? WHERE id=?', nowTs, nowStr(), prev.id);
          else store.raw.run('INSERT INTO product_views(user_id,product_id,view_time,created_at) VALUES(?,?,?,?)', user.id, pid, nowTs, nowStr());
        } catch (e) {}
      }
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
      '/xilumarket.appeal/lists', '/xilumarket.appeal/cancel', '/xilumarket.forum/user_collection', '/xilumarket.forum/user_fans', '/xilumarket.forum/user_focus',
      '/xilumarket.user/footer_view', '/xilumarket.user/home', '/xilumarket.user/home_product', '/xilumarket.user/home_forum', '/xilumarket.user/my_topic',
      '/xilumarket.user/display_uid_vip_draw', '/xilumarket.user/display_uid_vip_set', '/xilumarket.user/poster', '/xilumarket.user/deleteaccount',
      '/xilumarket.user/commission_transfer', '/xilumarket.user/wework_config', '/xilumarket.user/wework_bind',
      '/xilumarket.user_address/lists', '/xilumarket.user/lottery_log_address', '/xilumarket.user/lottery_log_virtual_claim',
      '/xilumarket.forum/toggle_focus', '/xilumarket.forum/toggle_collection', '/xilumarket.forum/toggle_fav', '/xilumarket.forum/toggle_del',
      '/xilumarket.forum/add_forum', '/xilumarket.forum_comment/add_comment', '/xilumarket.comment/add_comment', '/xilumarket.topic/toggle_join',
      '/xilumarket.club_apply/my', '/xilumarket.club_apply/submit',
      '/xilumarket.product/change_discount', '/xilumarket.product/change_accept_negotiate', '/xilumarket.product/remind_owner_online',
      '/xilumarket.product/remind_owner_quota', '/xilumarket.product/negotiate_owner_quota', '/xilumarket.game_account_import/qr_create',
      '/xilumarket.owner_online_consult/submit_negotiate', '/xilumarket.owner_online_consult/respond',
      '/xilumarket.order/send_address', '/xilumarket.order/send_freight', '/xilumarket.order/order_consumption', '/xilumarket.order/addExtraConsumption',
      '/xilumarket.pay/payOrderResponse', '/xilumarket.Recovery/create_order_response',
      '/xilumarket.aftersale/agree_apply', '/xilumarket.aftersale/refund', '/xilumarket.aftersale/refuse', '/xilumarket.aftersale/refuse_consumption',
      '/xilumarket.appeal/appeal', '/xilumarket.appeal/before_appeal', '/xilumarket.ai_cs/acknowledge_disclosure'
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
      return ok({...store.userAccountInfo(u),enough:true,is_enough:1});
    }
    if (p === '/xilumarket.user/my_auth' && method === 'GET') return ok(store.myAuthData(user));
    if (p === '/xilumarket.user/display_uid_vip_info' && method === 'GET') return ok({ vip_level: user.vip_level || 0, vip_name: (user.vip_level || 0) > 0 ? 'VIP' + user.vip_level : '普通会员', is_vip: (user.vip_level || 0) > 0 ? 1 : 0, display_uid: String(user.display_uid || (10000 + Number(user.id))), current_uid: String(user.display_uid || (10000 + Number(user.id))), can_draw: 1, can_custom: 1, can_set: 1, min: 6, max: 10, display_uid_vip_tier: 1 });
    if (p === '/xilumarket.user/wework_status' && method === 'GET') return ok({ bound: Number(user.wework_bound) === 1 ? 1 : 0, binding: Number(user.wework_bound) === 1, status: Number(user.wework_bound) === 1 ? 1 : 0, wework_userid: user.wework_userid || '' });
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
    if (p === '/xilumarket.user/freeze_commission_list' && method === 'GET') return ok(store.frozenOrders(user.id,q.get('page'),q.get('pagesize')||q.get('pageSize')));
    if (p === '/xilumarket.user/myteam' && method === 'GET') {
      const { page, per, offset } = pageArgs(q, 10);
      const total = Number((q1('SELECT COUNT(*) AS c FROM users WHERE inviter_id=?', user.id) || {}).c) || 0;
      const rows = qa('SELECT * FROM users WHERE inviter_id=? ORDER BY id DESC LIMIT ? OFFSET ?', user.id, per, offset).map((r) => ({
        id: r.id,
        user: { id: r.id, nickname: r.nickname || ('用户' + String(r.mobile || '').slice(-4)), avatar: r.avatar || '', is_self_operated: r.is_admin ? 1 : 0 },
        bindtime_text: String(r.created_at || '').slice(0, 10) || '--'
      }));
      return pageData(rows, total, page, per);
    }
    if (p === '/xilumarket.user/commission_money_list' && method === 'GET') {
      const { page, per, offset } = pageArgs(q, 10);
      const category = String(q.get('category') || 'all');
      const rows = [];
      if (category !== 'withdraw') {
        for (const r of qa(`SELECT s.*, o.order_no, o.product_name, u.nickname AS buyer_nickname
            FROM shareholder_income s
            LEFT JOIN orders o ON o.id = s.order_id
            LEFT JOIN users u ON u.id = s.source_user_id
            WHERE s.inviter_id=? ORDER BY s.order_id DESC LIMIT 300`, user.id)) {
          rows.push({
            id: 'sh' + r.order_id, type: 1, money: yuan(r.amount_cents),
            status: r.status === 'held' ? '0' : (r.status === 'void' ? '-1' : '1'),
            status_text: r.status === 'held' ? '冻结中' : (r.status === 'void' ? '已取消' : '已入账'),
            createtime_text: r.created || '',
            memo: '订单分红 ' + (r.order_no || ''),
            extra_text: { order_no: r.order_no || '', source_nickname: r.buyer_nickname || '', product_name: r.product_name || '', frozen: r.status === 'held' ? 1 : 0, status: r.status === 'held' ? 0 : (r.status === 'void' ? 3 : 2) }
          });
        }
      }
      for (const w of qa(`SELECT * FROM wallet_logs WHERE user_id=? AND kind IN ('withdraw','commission_transfer') ORDER BY id DESC LIMIT 300`, user.id)) {
        rows.push({
          id: 'w' + w.id, type: w.kind === 'withdraw' ? 4 : 10, money: yuan(w.amount_cents),
          status: '1', createtime_text: w.created_at || '', memo: w.remark || '',
          extra_text: { status: w.kind === 'withdraw' ? 2 : 1 }
        });
      }
      rows.sort((a, b) => String(b.createtime_text).localeCompare(String(a.createtime_text)));
      const list = category === 'withdraw' ? rows.filter((r) => Number(r.type) === 4) : rows;
      return pageData(list.slice(offset, offset + per), list.length, page, per);
    }
    if (p === '/xilumarket.user/lottery_log_list' && method === 'GET') {
      const { page, per, offset } = pageArgs(q, 10);
      const total = Number((q1('SELECT COUNT(*) AS c FROM lottery_wins WHERE user_id=?', user.id) || {}).c) || 0;
      const rows=qa('SELECT * FROM lottery_wins WHERE user_id=? ORDER BY id DESC LIMIT ? OFFSET ?',user.id,per,offset).map(r=>{
        const item={id:r.id,prize:r.prize,prize_name:r.prize,name:r.prize,time:r.time,created_at:r.time,status:0,status_text:'待领取',receiver:{filled:false}};
        const c=q1('SELECT * FROM lottery_withdraw_coupons WHERE user_id=? AND win_id=?',user.id,r.id);
        return c?{...item,prize_type:'coupon',coupon:couponInfo(c),status:1,handle_status:1,handle_status_text:'已发放',status_text:'已发放'}:item;
      });
      return pageData(rows, total, page, per);
    }
    if (p === '/xilumarket.user/refresh_log_list' && method === 'GET') return emptyPage(10);
    if ((p === '/xilumarket.user/withdraw' || p === '/xilumarket.user/commission_withdraw') && method === 'POST') {
      const isCommission = p === '/xilumarket.user/commission_withdraw';
      const moneyRaw = String(b.money == null ? '' : b.money).trim();
      const cents = Math.round(Number(moneyRaw) * 100);
      if (!moneyRaw || !Number.isFinite(cents) || cents <= 0) return fail('请输入正确的提现金额');
      return store.raw.tx(()=>{
      const fresh = userRow(user.id);
      const source = isCommission ? Number(fresh.frozen_cents) : Number(fresh.balance_cents);
      if (cents > source) return fail(isCommission ? '可提现佣金不足' : '账户余额不足');
      const now = nowStr();
      const account = String(b.account || b.bank_account || b.alipay_account || b.wechat_account || '').trim();
      const couponId=Number(b.user_coupon_id||0),fee=feeFor(cents),discount=Math.min(fee,2000);
      const requested=b.user_coupon_id!=null && String(b.user_coupon_id)!=='0' && b.user_coupon_id!=='';
      if(requested && (isCommission || !discount || !Number.isSafeInteger(couponId) ||
        !q1('SELECT id FROM lottery_withdraw_coupons WHERE id=? AND user_id=? AND withdrawal_id IS NULL AND expires>?',couponId,user.id,nowSec())))
        return fail('提现减免券已失效或不适用于本次提现');
      if (isCommission) qr('UPDATE users SET frozen_cents=frozen_cents-? WHERE id=?', cents, user.id);
      else qr('UPDATE users SET balance_cents=balance_cents-? WHERE id=?', cents, user.id);
      const detail=requested?'提现减免券 #'+couponId+' 抵扣 ¥'+yuan(discount)+'，剩余手续费 ¥'+yuan(fee-discount)+'，预计到账 ¥'+yuan(cents-fee+discount):'';
      const receipt=qr('INSERT INTO withdrawals(user_id,amount_cents,type,account,remark,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
        user.id,cents,isCommission?'commission':'balance',account,[detail,String(b.remark||'')].filter(Boolean).join(' | '),'pending',now,now);
      if(requested && !qr('UPDATE lottery_withdraw_coupons SET withdrawal_id=?,discount_cents=?,used_at=? WHERE id=? AND user_id=? AND withdrawal_id IS NULL',
        Number(receipt.lastInsertRowid),discount,now,couponId,user.id).changes)throw Error('优惠券使用失败');
      const after = userRow(user.id);
      try { qr('INSERT INTO wallet_logs(user_id,kind,type,amount_cents,balance_after_cents,order_id,order_no,remark,created_at) VALUES(?,?,?,?,?,?,?,?,?)', user.id, 'withdraw', 0, -cents, Number(after.balance_cents) || 0, 0, '', '提现申请（' + (isCommission ? '佣金' : '余额') + '）', now); } catch (e) {}
      store.audit('提现申请', (fresh.nickname || fresh.mobile) + '（ID ' + user.id + '）', '¥' + (cents / 100).toFixed(2) + ' ' + (isCommission ? '佣金' : '余额'));
      store.message(user.id, '提现申请已提交', '您的提现申请 ¥' + (cents / 100).toFixed(2) + ' 已提交，客服将在 24 小时内审核处理。');
      return ok({ money: yuan(after.balance_cents), balance: yuan(after.balance_cents), commission_money: yuan(after.frozen_cents) }, '提现申请已提交，客服将在 24 小时内处理');
      });
    }
    if (p === '/xilumarket.coupon/my' && method === 'GET') {
      if(Number(q.get('type')) && Number(q.get('type'))!==3)return emptyPage(10);
      const {page,per,offset}=pageArgs(q,10);
      const status=Number(q.get('status')||0);
      const rows=qa('SELECT * FROM lottery_withdraw_coupons WHERE user_id=? ORDER BY id DESC',user.id).map(r=>couponInfo(r)).filter(c=>c.status===status);
      const data=rows.slice(offset,offset+per);
      return ok({...rawPage(data,rows.length,page,per),list:data});
    }
    if ((p === '/xilumarket.coupon/available'||p === '/xilumarket.coupon/available_assured_listing') && method==='GET')return emptyPage(10);
    if (p === '/xilumarket.coupon/available_withdraw' && method === 'GET') {
      const cents=Math.round(Number(q.get('money'))*100);
      const fee=Number.isSafeInteger(cents)&&cents>0?feeFor(cents):0;
      const list=fee?qa('SELECT * FROM lottery_withdraw_coupons WHERE user_id=? AND withdrawal_id IS NULL AND expires>? ORDER BY expires',user.id,nowSec()).map(c=>couponInfo(c,fee)):[];
      return ok({apply_rate:'5',rate_money:yuan(fee),list,total:list.length,data:list});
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
        { ...withdrawPrize,id:3,name:'提现减免券一张',prize_type:'coupon',weight:35 },
        { name: '5 积分', prize_type: 'virtual', weight: 20 },
        { name: '限定游戏周边', prize_type: 'physical', weight: 5 }
      ];
      const total = prizes.reduce((s, x) => s + x.weight, 0);
      let r = Math.random() * total, picked = prizes[0];
      for (const x of prizes) { r -= x.weight; if (r <= 0) { picked = x; break; } }
      return store.raw.tx(()=>{
        const res=store.lotteryDraw(user,picked);
        if(!res.ok)return fail(res.msg);
        if(picked.prize_type==='coupon'){
          const win=q1('SELECT id FROM lottery_wins WHERE user_id=? ORDER BY id DESC LIMIT 1',user.id);
          const coupon=qr('INSERT INTO lottery_withdraw_coupons(user_id,win_id,expires) VALUES(?,?,?)',user.id,win.id,Number(nowSec())+7*86400);
          picked.user_coupon_id=Number(coupon.lastInsertRowid);
        }
        return ok({prize:picked,lottery_chances:res.chances},'抽奖成功：'+picked.name);
      });
    }

    /* ----- 发布 / 商品管理 ----- */
    if (p === '/xilumarket.product/add' && method === 'POST') {
      /* 仅 dlwl.zlczg.com：客服 13658514546 与普通用户只能使用 DL 端口 */
      try {
        const host = String((req.headers['x-forwarded-host'] || req.headers.host) || '').split(',')[0].split(':')[0].trim().toLowerCase();
        if (host === 'dlwl.zlczg.com') {
          const locked = !(user && Number(user.is_admin) === 1) || Number(user.id) === 44 || String(user.mobile || '') === '13658514546';
          if (locked) { b.category_id = 'DL'; b.port = 'DL'; }
        } else if (host === 'tk.zlczg.com') {
          b.category_id = 'TK'; b.port = 'TK';
        } else if (host === 'jk.zlczg.com') {
          b.category_id = 'JK'; b.port = 'JK';
        }
      } catch (e) {}
      const r = store.saveProduct(user, b);
      if (!r.ok) return fail(r.msg);
      // 发布订单时不再创建订单群聊
      return ok({ id: r.id, product_id: r.id, order_no: r.publish_no || '', publish_no: r.publish_no || '', listing_fee_paid: (Number(b.product_id || b.id || 0) > 0 ? 1 : 0), listing_fee: 0, listing_fee_id: 0, qr: user && user.is_admin ? (r.qr || null) : null }, '发布成功，已上架');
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
      const r = store.requestCompletion(o.id);
      if (!r.ok) return fail(r.msg);
      try { if (imHub) imHub.syncHandoverTitleByOrder(o.id); } catch (e) {}
      return ok(null, '已提交，等待后台完结');
    }
    if (p === '/xilumarket.order/request_package_settlement' && method === 'POST') {
      const o = store.raw.get('SELECT * FROM orders WHERE id=?', Number(b.order_id || b.id || 0));
      if (!o) return fail('订单不存在');
      if (Number(o.user_id) !== Number(user.id)) return fail('无权操作该订单');
      const r = store.requestCompletion(o.id);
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
      /* 未支付 / 已关闭的订单还没有账号可对接，给明确提示，避免误报「未配置链接」 */
      const handoverState = Number(o.state);
      if (Number(o.pay_status) !== 1 || handoverState === -1 || handoverState === 0 || handoverState === 6) {
        return fail('订单还未支付，支付成功后才能进行上号对接');
      }
      /* 上号对接改为跳转后台「QQ群管理」里同编号记录的链接，不再创建/跳转聊天群 */
      const info = imHub && imHub.handoverOrderInfo ? imHub.handoverOrderInfo(o) : {};
      const pubNo = String(info.publish_no || info.no || o.order_no || '').trim();
      let qg = null;
      try { qg = store.raw.get('SELECT id,code,link FROM qq_groups WHERE code=? COLLATE NOCASE', pubNo); } catch (e) { qg = null; }
      if (!qg || !qg.link) {
        /* 该编号还没配置专属对接群：兜底转平台客服，不再让买家卡在报错上 */
        const fb = customerServiceFallback();
        if (fb && fb.link) {
          try { store.audit('上号对接转客服', o.order_no + ' · ' + pubNo, String(fb.link)); } catch (e) {}
          return ok({ link: fb.link, code: pubNo, order_id: o.id, order_no: o.order_no, publish_no: pubNo }, '该编号暂无专属对接群，正在打开' + fb.label);
        }
        return fail('该编号（' + pubNo + '）还没有配置上号对接群，请' + (fb ? '添加' + fb.label : '联系平台客服'));
      }
      try { store.audit('上号对接跳转', o.order_no + ' · ' + qg.code, String(qg.link)); } catch (e) {}
      return ok({ link: qg.link, code: qg.code, order_id: o.id, order_no: o.order_no, publish_no: pubNo }, '正在打开上号对接链接');
    }
    if (p === '/xilumarket.order/editOrder' && method === 'POST') {
      const o = store.raw.get('SELECT * FROM orders WHERE id=?', Number(b.order_id || b.id || 0));
      if (!o) return fail('订单不存在');
      if (Number(o.seller_user_id) !== Number(user.id) && !user.is_admin) return fail('无权操作该订单');
      const nextStatus = b.order_status !== undefined ? Number(b.order_status) : (b.state !== undefined ? Number(b.state) : null);
      if (nextStatus === 50 && [20, 26].includes(Number(o.state))) {
        store.raw.run('UPDATE orders SET state=50, order_status=50, updated_at=? WHERE id=?', nowStr(), o.id);
        store.audit('号主确认结算', o.order_no, '订单进入待结算状态');
        return ok(null, '操作成功');
      }
      if (nextStatus === 26 && Number(o.state) === 20) {
        store.raw.run('UPDATE orders SET state=26, order_status=26, updated_at=? WHERE id=?', nowStr(), o.id);
        return ok(null, '操作成功');
      }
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

    /* ----- 站内聊天：群聊「订单状态」（无关联订单时 order=null） ----- */
    if (p === '/im/group-order' && method === 'GET') {
      let viewer = user;
      if (!viewer) {
        let tk = '';
        try {
          const ck = String((req.headers && req.headers.cookie) || '');
          const mm = ck.match(/(?:^|;\s*)siteAuthToken=([^;]+)/);
          if (mm) tk = decodeURIComponent(mm[1]);
        } catch (e) {}
        if (!tk) tk = String(q.get('token') || '').trim();
        if (tk) viewer = store.userByToken(tk);
      }
      if (!viewer) return fail('请先登录后再查看订单状态', 401);
      if (!imHub || typeof imHub.resolveGroupOrder !== 'function') return fail('聊天服务暂不可用');
      const res = imHub.resolveGroupOrder({
        sessionId: Number(q.get('session_id') || b.session_id) || 0,
        name: String(q.get('name') || b.name || ''),
        user: viewer
      });
      if (!res || res.ok === false) return fail((res && res.msg) || '查询失败', 401);
      return ok({ is_group: Number(res.is_group) || 0, session: res.session || null, order: res.order || null });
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

    /* ================= 协议 / 公告 / 常见问题 ================= */
    if (p === '/xilumarket.singlepage/config_page' && method === 'GET') {
      const field = String(q.get('field') || '').trim();
      const all = allAgreements();
      if (field) {
        const keyMap = { user: 'user_agreement', privacy: 'privacy_agreement' };
        const key = keyMap[field] || field;
        return ok(all[key] || { name: '平台协议', content: '<p>请遵守东来网络平台交易规则。</p>' });
      }
      return ok(all);
    }
    if (p === '/xilumarket.article/notice' && method === 'GET') {
      const { page, per, offset } = pageArgs(q, 10);
      const list = noticesFromCache();
      return pageData(list.slice(offset, offset + per), list.length, page, per);
    }
    if (p === '/xilumarket.article/question' && method === 'GET') {
      const { page, per, offset } = pageArgs(q, 10);
      const list = FAQ_ARTICLES;
      return pageData(list.slice(offset, offset + per), list.length, page, per);
    }
    if (p === '/xilumarket.article/detail' && (method === 'GET' || method === 'POST')) {
      const src = method === 'GET' ? { article_id: q.get('article_id') || q.get('id'), type: q.get('type') || q.get('field') } : b;
      const type = String(src.type || src.field || '').trim();
      if (type) {
        const all = allAgreements();
        const keyMap = { user: 'user_agreement', privacy: 'privacy_agreement' };
        const item = all[keyMap[type] || type];
        if (item) return ok({ id: 0, name: item.name, title: item.name, content: item.content, tags: '', createtime: 1767225600, updatetime: 1767225600 });
      }
      const id = Number(src.article_id || src.id || 0);
      const all = noticesFromCache().concat(FAQ_ARTICLES);
      const item = all.find((x) => Number(x.id) === id);
      if (!item) return fail('文章不存在或已删除');
      return ok(item);
    }
    if (p === '/xilumarket.article/noticePopup' && method === 'GET') return ok({ list: [], popup: null });
    if (p === '/xilumarket.article/entityChangeAgree' && method === 'POST') return ok(null, '已同意');

    /* ================= 用户扩展 ================= */
    if (p === '/xilumarket.user/footer_view' && method === 'GET') {
      const { page, per, offset } = pageArgs(q, 10);
      const total = Number((q1('SELECT COUNT(*) AS c FROM product_views WHERE user_id=?', user.id) || {}).c) || 0;
      const rows = qa('SELECT * FROM product_views WHERE user_id=? ORDER BY view_time DESC LIMIT ? OFFSET ?', user.id, per, offset);
      const data = rows.map((r) => {
        const prod = store.getProductById(r.product_id);
        return { footer_id: r.product_id, product_id: r.product_id, view_time: Number(r.view_time), product: productFromRow(prod, user.id) };
      });
      return pageData(data, total, page, per);
    }
    if (p === '/xilumarket.user/home' && method === 'GET') {
      const uid = Number(q.get('user_id') || q.get('id') || 0);
      const u = userRow(uid);
      if (!u) return fail('用户不存在');
      const st = followStats(uid, user ? user.id : 0);
      const postCount = Number((q1("SELECT COUNT(*) AS c FROM forum_posts WHERE user_id=? AND status='approved'", uid) || {}).c) || 0;
      const productCount = Number((q1("SELECT COUNT(*) AS c FROM products WHERE user_id=? AND status='active'", uid) || {}).c) || 0;
      return ok(Object.assign(userCard(u), st, { post_count: postCount, product_count: productCount, is_follow: st.is_focus_count }));
    }
    if (p === '/xilumarket.user/home_product' && method === 'GET') {
      const uid = Number(q.get('user_id') || 0) || (user ? user.id : 0);
      const { page, per, offset } = pageArgs(q, 10);
      const rows = qa("SELECT * FROM products WHERE user_id=? AND status='active' ORDER BY id DESC LIMIT ? OFFSET ?", uid, per, offset);
      const total = Number((q1("SELECT COUNT(*) AS c FROM products WHERE user_id=? AND status='active'", uid) || {}).c) || 0;
      return pageData(rows.map((r) => productFromRow(r, user ? user.id : 0)), total, page, per);
    }
    if (p === '/xilumarket.user/home_forum' && method === 'GET') {
      const uid = Number(q.get('user_id') || 0) || (user ? user.id : 0);
      const { page, per, offset } = pageArgs(q, 10);
      const rows = qa("SELECT * FROM forum_posts WHERE user_id=? AND status='approved' ORDER BY id DESC LIMIT ? OFFSET ?", uid, per, offset);
      const total = Number((q1("SELECT COUNT(*) AS c FROM forum_posts WHERE user_id=? AND status='approved'", uid) || {}).c) || 0;
      return pageData(rows.map((r) => forumPostView(r, user ? user.id : 0)), total, page, per);
    }
    if (p === '/xilumarket.user/my_topic' && method === 'GET') {
      const { page, per, offset } = pageArgs(q, 10);
      const rows = qa('SELECT t.*, m.created_at AS joined_at FROM topic_members m JOIN forum_topics t ON t.id=m.topic_id WHERE m.user_id=? ORDER BY m.created_at DESC LIMIT ? OFFSET ?', user.id, per, offset);
      const total = Number((q1('SELECT COUNT(*) AS c FROM topic_members WHERE user_id=?', user.id) || {}).c) || 0;
      const data = rows.map((t) => ({ id: t.id, topic_id: t.id, name: t.name, description: t.description || '', icon: t.icon || '', member_count: Number(t.member_count || 0), post_count: Number(t.post_count || 0), joined_at: t.joined_at || '' }));
      return pageData(data, total, page, per);
    }
    if (p === '/xilumarket.user/display_uid_vip_draw' && method === 'POST') {
      let uid = '';
      for (let i = 0; i < 30; i++) {
        uid = String(Math.floor(10000000 + Math.random() * 89999999));
        if (!q1('SELECT id FROM users WHERE display_uid=? AND id<>?', uid, user.id)) break;
      }
      qr('UPDATE users SET display_uid=? WHERE id=?', uid, user.id);
      store.audit('抽取UID', (user.nickname || user.mobile) + '（ID ' + user.id + '）', '新 UID：' + uid);
      return ok({ display_uid: uid, current_uid: uid, can_draw: 0, can_custom: 1, can_set: 1, min: 6, max: 10, display_uid_vip_tier: 1 }, 'UID 抽取成功');
    }
    if (p === '/xilumarket.user/display_uid_vip_set' && method === 'POST') {
      const uid = String(b.display_uid || b.uid || '').trim();
      if (!/^\d{6,10}$/.test(uid)) return fail('请输入 6-10 位数字 UID');
      if (q1('SELECT id FROM users WHERE display_uid=? AND id<>?', uid, user.id)) return fail('该 UID 已被占用，请更换');
      qr('UPDATE users SET display_uid=? WHERE id=?', uid, user.id);
      return ok({ display_uid: uid, current_uid: uid, can_draw: 0, can_custom: 0, can_set: 0, min: 6, max: 10, display_uid_vip_tier: 1 }, 'UID 保存成功');
    }
    if (p === '/xilumarket.user/poster' && method === 'GET') {
      const link = originOf(req) + '/login?invite=' + encodeURIComponent(user.invite_code || ('U' + String(user.id).padStart(5, '0')));
      return ok({ text1: '邀请你加入东来网络', text2: '注册即享专属权益，邀请码：' + (user.invite_code || ''), poster_img: '/favicon.png', img1: '/favicon.png', img2: '', invite_link: link, share_code: user.invite_code || '' });
    }
    if (p === '/xilumarket.user/deleteaccount' && method === 'POST') {
      store.message(user.id, '账号注销申请已提交', '您的账号注销申请已提交，客服将在 1-3 个工作日内联系您核实处理。');
      store.audit('提交账号注销申请', (user.nickname || user.mobile) + '（ID ' + user.id + '）', String(b.reason || ''));
      return ok(null, '注销申请已提交，客服将在 1-3 个工作日内与您联系');
    }
    if (p === '/xilumarket.user/commission_transfer' && method === 'POST') {
      const money = String(b.money == null ? '' : b.money).trim();
      const cents = money === '' ? null : Math.round(Number(money) * 100);
      const fresh = userRow(user.id);
      const frozen = Number(fresh.frozen_cents) || 0;
      const amount = cents === null ? frozen : cents;
      if (!Number.isFinite(amount) || amount <= 0) return fail('可转入金额不足');
      if (amount > frozen) return fail('佣金余额不足');
      store.raw.tx(() => {
        qr('UPDATE users SET frozen_cents=frozen_cents-?, balance_cents=balance_cents+? WHERE id=?', amount, amount, user.id);
        const after = userRow(user.id);
        qr('INSERT INTO wallet_logs(user_id,kind,type,amount_cents,balance_after_cents,order_id,order_no,remark,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
          user.id, 'commission_transfer', 1, amount, Number(after.balance_cents) || 0, 0, '', '云股东佣金转入余额', nowStr());
      });
      const after = userRow(user.id);
      return ok({ money: yuan(after.balance_cents), balance: yuan(after.balance_cents), commission_money: yuan(after.frozen_cents), total_commission_money: yuan(after.frozen_cents) }, '转入成功');
    }
    if (p === '/xilumarket.user/wework_config' && method === 'GET') {
      return ok({ enabled: false, corp_id: '', agent_id: '', redirect_uri: originOf(req) + '/profile/wework' });
    }
    if (p === '/xilumarket.user/wework_bind' && method === 'POST') {
      const code = String(b.code || '').trim();
      if (!code) return fail('缺少授权码，请从企业微信授权页面进入');
      qr('UPDATE users SET wework_userid=?, wework_bound=1 WHERE id=?', code.slice(0, 64), user.id);
      return ok({ binding: true, wework_userid: code.slice(0, 64) }, '绑定成功');
    }
    if (p === '/xilumarket.user_address/lists' && method === 'GET') {
      const rows = qa('SELECT * FROM user_addresses WHERE user_id=? ORDER BY is_default DESC, id DESC', user.id);
      return ok(rows.map((r) => ({ id: r.id, name: r.name || '', mobile: r.mobile || '', province_id: Number(r.province_id || 0), city_id: Number(r.city_id || 0), region_id: Number(r.region_id || 0), address: r.address || '', is_default: Number(r.is_default || 0) })));
    }
    if (p === '/xilumarket.user/lottery_log_address' && method === 'POST') {
      const name = String(b.name || '').trim();
      const mobile = String(b.mobile || '').trim();
      const address = String(b.address || '').trim();
      if (!name) return fail('请填写收货人');
      if (!/^1\d{10}$/.test(mobile)) return fail('请填写正确手机号');
      if (!address) return fail('请填写详细地址');
      const now = nowStr();
      if (Number(b.address_id) > 0) {
        qr('UPDATE user_addresses SET name=?, mobile=?, province_id=?, city_id=?, region_id=?, address=?, updated_at=? WHERE id=? AND user_id=?',
          name, mobile, Number(b.province_id) || 0, Number(b.city_id) || 0, Number(b.region_id) || 0, address, now, Number(b.address_id), user.id);
      } else {
        qr('INSERT INTO user_addresses(user_id,name,mobile,province_id,city_id,region_id,address,is_default,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
          user.id, name, mobile, Number(b.province_id) || 0, Number(b.city_id) || 0, Number(b.region_id) || 0, address, 0, now, now);
      }
      return ok({ receiver: { filled: true, name, mobile, address }, lottery_log_id: Number(b.lottery_log_id) || 0 }, '收货地址已保存');
    }
    if (p === '/xilumarket.user/lottery_log_virtual_claim' && method === 'POST') {
      return ok({ claimed: true }, '领取成功');
    }
    if (p === '/xilumarket.invite_visit/track' && method === 'POST') {
      const code = String(b.invite_code || b.code || '').trim();
      let inviter = null;
      if (code) inviter = q1('SELECT id FROM users WHERE invite_code=? LIMIT 1', code);
      qr('INSERT INTO invite_visits(user_id,inviter_id,path,ip,created_at) VALUES(?,?,?,?,?)', user ? user.id : 0, inviter ? inviter.id : 0, String(b.path || '').slice(0, 200), clientIp(req), nowStr());
      return ok(null, '');
    }
    if (p === '/xilumarket.ai_cs/config' && method === 'GET') {
      return ok({
        enabled: false, ai_enabled: false, ai_name: '东来智能客服', welcome: '您好，我是东来网络智能客服，有什么可以帮您？',
        disclosure_title: '智能客服服务说明', disclosure_body: '当前对话由智能客服助手提供初步咨询与引导，涉及订单、支付、售后等具体业务时，平台人工客服会及时介入处理。',
        ai_reply_footer: '以上内容由智能客服提供，仅供参考'
      });
    }
    if (p === '/xilumarket.ai_cs/disclosure_status' && method === 'GET') {
      return ok({ acknowledged: user ? Number(user.ai_cs_ack) === 1 : true });
    }
    if (p === '/xilumarket.ai_cs/acknowledge_disclosure' && method === 'POST') {
      if (user) qr('UPDATE users SET ai_cs_ack=1 WHERE id=?', user.id);
      return ok({ acknowledged: true }, '');
    }

    /* ================= 社区 / 关注 / 收藏 ================= */
    if (p === '/xilumarket.forum/toggle_focus' && method === 'POST') {
      const tid = Number(b.user_id || b.target_user_id || 0);
      if (!tid) return fail('用户不存在');
      if (tid === Number(user.id)) return fail('不能关注自己');
      if (!userRow(tid)) return fail('用户不存在');
      const exists = q1('SELECT 1 AS x FROM user_follows WHERE user_id=? AND target_user_id=?', user.id, tid);
      if (exists) { qr('DELETE FROM user_follows WHERE user_id=? AND target_user_id=?', user.id, tid); return ok({ is_focus_count: 0 }, '已取消关注'); }
      qr('INSERT INTO user_follows(user_id,target_user_id,created_at) VALUES(?,?,?)', user.id, tid, nowStr());
      return ok({ is_focus_count: 1 }, '关注成功');
    }
    if (p === '/xilumarket.forum/user_focus' && method === 'GET') {
      const { page, per, offset } = pageArgs(q, 10);
      const total = Number((q1('SELECT COUNT(*) AS c FROM user_follows WHERE user_id=?', user.id) || {}).c) || 0;
      const rows = qa('SELECT f.target_user_id, f.created_at FROM user_follows f WHERE f.user_id=? ORDER BY f.created_at DESC LIMIT ? OFFSET ?', user.id, per, offset);
      const data = rows.map((r) => {
        const u = userRow(r.target_user_id);
        return Object.assign(userCard(u) || { id: r.target_user_id, nickname: '用户' + r.target_user_id, avatar: '' }, followStats(r.target_user_id, user.id), { is_focus_count: 1, focused_at: r.created_at });
      });
      return pageData(data, total, page, per);
    }
    if (p === '/xilumarket.forum/user_fans' && method === 'GET') {
      const { page, per, offset } = pageArgs(q, 10);
      const total = Number((q1('SELECT COUNT(*) AS c FROM user_follows WHERE target_user_id=?', user.id) || {}).c) || 0;
      const rows = qa('SELECT f.user_id, f.created_at FROM user_follows f WHERE f.target_user_id=? ORDER BY f.created_at DESC LIMIT ? OFFSET ?', user.id, per, offset);
      const data = rows.map((r) => {
        const u = userRow(r.user_id);
        return Object.assign(userCard(u) || { id: r.user_id, nickname: '用户' + r.user_id, avatar: '' }, followStats(r.user_id, user.id), { fans_at: r.created_at });
      });
      return pageData(data, total, page, per);
    }
    if (p === '/xilumarket.forum/toggle_collection' && method === 'POST') {
      const id = Number(b.forum_id || b.id || 0);
      if (!id || !q1('SELECT id FROM forum_posts WHERE id=?', id)) return fail('帖子不存在');
      const ex = q1("SELECT 1 AS x FROM forum_actions WHERE user_id=? AND target_type='collection' AND target_id=?", user.id, id);
      if (ex) { qr("DELETE FROM forum_actions WHERE user_id=? AND target_type='collection' AND target_id=?", user.id, id); qr('UPDATE forum_posts SET collection_count=MAX(0,collection_count-1) WHERE id=?', id); return ok({ is_collection_count: 0 }, '已取消收藏'); }
      qr("INSERT INTO forum_actions(user_id,target_type,target_id,created_at) VALUES(?,?,?,?)", user.id, 'collection', id, nowStr());
      qr('UPDATE forum_posts SET collection_count=collection_count+1 WHERE id=?', id);
      return ok({ is_collection_count: 1 }, '收藏成功');
    }
    if (p === '/xilumarket.forum/toggle_fav' && method === 'POST') {
      const id = Number(b.forum_id || b.id || 0);
      if (!id || !q1('SELECT id FROM forum_posts WHERE id=?', id)) return fail('帖子不存在');
      const ex = q1("SELECT 1 AS x FROM forum_actions WHERE user_id=? AND target_type='fav' AND target_id=?", user.id, id);
      if (ex) { qr("DELETE FROM forum_actions WHERE user_id=? AND target_type='fav' AND target_id=?", user.id, id); qr('UPDATE forum_posts SET like_count=MAX(0,like_count-1) WHERE id=?', id); return ok({ is_fav_count: 0 }, '已取消点赞'); }
      qr("INSERT INTO forum_actions(user_id,target_type,target_id,created_at) VALUES(?,?,?,?)", user.id, 'fav', id, nowStr());
      qr('UPDATE forum_posts SET like_count=like_count+1 WHERE id=?', id);
      return ok({ is_fav_count: 1 }, '点赞成功');
    }
    if (p === '/xilumarket.forum/toggle_del' && method === 'POST') {
      const id = Number(b.forum_id || b.id || 0);
      const post = q1('SELECT * FROM forum_posts WHERE id=?', id);
      if (!post) return fail('帖子不存在');
      if (Number(post.user_id) !== Number(user.id) && !user.is_admin) return fail('无权删除该帖子');
      qr("UPDATE forum_posts SET status='deleted', updated_at=? WHERE id=?", nowStr(), id);
      return ok(null, '删除成功');
    }
    if (p === '/xilumarket.forum/user_collection' && method === 'GET') {
      const { page, per, offset } = pageArgs(q, 10);
      const total = Number((q1("SELECT COUNT(*) AS c FROM forum_actions a JOIN forum_posts p ON p.id=a.target_id WHERE a.user_id=? AND a.target_type='collection' AND p.status='approved'", user.id) || {}).c) || 0;
      const rows = qa("SELECT p.* FROM forum_actions a JOIN forum_posts p ON p.id=a.target_id WHERE a.user_id=? AND a.target_type='collection' AND p.status='approved' ORDER BY a.created_at DESC LIMIT ? OFFSET ?", user.id, per, offset);
      return pageData(rows.map((r) => forumPostView(r, user.id)), total, page, per);
    }
    if (p === '/xilumarket.forum/add_forum' && method === 'POST') {
      const content = String(b.content || '').trim();
      if (!content) return fail('请填写帖子内容');
      if (content.length > 600) return fail('帖子限制600字');
      const topicId = Number(b.topic_id || 0) || 0;
      const images = Array.isArray(b.images) ? b.images.join(',') : String(b.images || '');
      const now = nowStr();
      const r = qr("INSERT INTO forum_posts(user_id,topic_id,content,images,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)", user.id, topicId, content, images.slice(0, 2000), 'approved', now, now);
      if (topicId) qr('UPDATE forum_topics SET post_count=post_count+1 WHERE id=?', topicId);
      return ok({ id: Number(r.lastInsertRowid), forum_id: Number(r.lastInsertRowid) }, '发布成功');
    }
    if (p === '/xilumarket.forum/detail' && method === 'GET') {
      const id = Number(q.get('forum_id') || q.get('id') || 0);
      const post = q1('SELECT * FROM forum_posts WHERE id=?', id);
      if (!post || post.status === 'deleted') return fail('帖子不存在或已删除');
      const view = forumPostView(post, user ? user.id : 0);
      const topic = post.topic_id ? q1('SELECT * FROM forum_topics WHERE id=?', post.topic_id) : null;
      const comments = qa('SELECT * FROM forum_comments WHERE post_id=? ORDER BY id ASC LIMIT 100', id).map((c) => {
        const cu = userRow(c.user_id);
        return { id: c.id, forum_id: id, post_id: id, user_id: c.user_id, content: c.content, created_at: c.created_at, createtime_text: c.created_at, user: userCard(cu) || { id: c.user_id, nickname: '用户' + c.user_id, avatar: '' } };
      });
      const detail = Object.assign(view, { comments: comments, comment_list: comments, topic: topic || null, forum_comment: comments });
      return ok(detail);
    }
    if (p === '/xilumarket.forum_comment/lists' && method === 'GET') {
      const id = Number(q.get('forum_id') || q.get('post_id') || q.get('id') || 0);
      const { page, per, offset } = pageArgs(q, 10);
      const total = Number((q1('SELECT COUNT(*) AS c FROM forum_comments WHERE post_id=?', id) || {}).c) || 0;
      const rows = qa('SELECT * FROM forum_comments WHERE post_id=? ORDER BY id ASC LIMIT ? OFFSET ?', id, per, offset).map((c) => {
        const cu = userRow(c.user_id);
        return { id: c.id, forum_id: id, post_id: id, user_id: c.user_id, content: c.content, created_at: c.created_at, createtime_text: c.created_at, user: userCard(cu) || { id: c.user_id, nickname: '用户' + c.user_id, avatar: '' } };
      });
      return pageData(rows, total, page, per);
    }
    if ((p === '/xilumarket.forum_comment/add_comment' || p === '/xilumarket.comment/add_comment') && method === 'POST') {
      const pid = Number(b.forum_id || b.post_id || b.commentable_id || b.target_id || b.id || 0);
      const content = String(b.content || b.comment_content || b.comment || '').trim();
      if (!content) return fail('请填写评论内容');
      if (content.length > 300) return fail('评论限制300字');
      const post = q1('SELECT * FROM forum_posts WHERE id=?', pid);
      if (!post) return fail('帖子不存在');
      const now = nowStr();
      const r = qr('INSERT INTO forum_comments(post_id,user_id,content,created_at) VALUES(?,?,?,?)', pid, user.id, content, now);
      qr('UPDATE forum_posts SET comment_count=comment_count+1 WHERE id=?', pid);
      const cu = userRow(user.id);
      return ok({ id: Number(r.lastInsertRowid), forum_id: pid, post_id: pid, content: content, created_at: now, user: userCard(cu) }, '评论成功');
    }
    if (p === '/xilumarket.topic/lists' && method === 'GET') {
      const { page, per, offset } = pageArgs(q, 20);
      const total = Number((q1('SELECT COUNT(*) AS c FROM forum_topics') || {}).c) || 0;
      const rows = qa('SELECT * FROM forum_topics ORDER BY id ASC LIMIT ? OFFSET ?', per, offset);
      const data = rows.map((t) => {
        const joined = user ? !!q1('SELECT 1 AS x FROM topic_members WHERE user_id=? AND topic_id=?', user.id, t.id) : false;
        const mc = Number((q1('SELECT COUNT(*) AS c FROM topic_members WHERE topic_id=?', t.id) || {}).c) || 0;
        return { id: t.id, topic_id: t.id, name: t.name, description: t.description || '', icon: t.icon || '', member_count: mc, post_count: Number(t.post_count || 0), is_join: joined ? 1 : 0, is_joined: joined ? 1 : 0 };
      });
      const res = ok({ total: total, last_page: Math.max(1, Math.ceil(total / per)), data: data, rows: data, list: data });
      res.data.last_page = Math.max(1, Math.ceil(total / per));
      return res;
    }
    if (p === '/xilumarket.topic/toggle_join' && method === 'POST') {
      const tid = Number(b.topic_id || b.id || 0);
      if (!tid || !q1('SELECT id FROM forum_topics WHERE id=?', tid)) return fail('圈子不存在');
      const ex = q1('SELECT 1 AS x FROM topic_members WHERE user_id=? AND topic_id=?', user.id, tid);
      if (ex) { qr('DELETE FROM topic_members WHERE user_id=? AND topic_id=?', user.id, tid); return ok({ is_join: 0 }, '已退出圈子'); }
      qr('INSERT INTO topic_members(user_id,topic_id,created_at) VALUES(?,?,?)', user.id, tid, nowStr());
      return ok({ is_join: 1 }, '加入成功');
    }

    /* ================= 发布表单 / 商品议价 ================= */
    if (p === '/xilumarket.form/consumption' && method === 'GET') {
      const cached = readCachedGet('/xilumarket.form/consumption');
      return ok(applyEvalConsumption(Array.isArray(cached) ? cached : CONSUMPTION_FIELDS));
    }
    if (p === '/xilumarket.form/package_consumption' && method === 'GET') {
      const cached = readCachedGet('/xilumarket.form/package_consumption');
      return ok(applyEvalConsumption(Array.isArray(cached) ? cached : PACKAGE_CONSUMPTION_FIELDS));
    }
    if (p === '/xilumarket.form/data' && method === 'GET') {
      const applyPublishOverrides = (arr) => {
        let list = Array.isArray(arr) ? arr.slice() : [];
        // 删除：下赛季是否续6格、折扣区、指定买家
        list = list.filter((f) => f && !['renew_six_slots', 'discount_type', 'custom_discount', 'designated_buyer_uid'].includes(f.key));
        // 账号图片：改为选填（不上传时系统自动使用默认图片）
        list = list.map((f) => {
          if (f.key === 'imgs') return Object.assign({}, f, { required: false, remark: '' });
          if (f.key === 'notes') return Object.assign({}, f, { required: false, remark: '选填：打手不可使用的物品，仓库不允许动的物品请仔细说明' });
          if (f.key === 'deposit_price') return Object.assign({}, f, { remark: '若您账号内的收藏品、消耗品、皮肤较多，请你根据账号价值设定足额押金！若租客发生违规行为，将会根据平台规则以及实际情况扣除其全部押金或部分押金对您进行补偿，若您押金过低则可能无法覆盖潜在风险。此商业风险由您自行权衡与承担。安心上架押金最低500元' });
          if (f.key === 'listing_channel') {
            return Object.assign({}, f, {
              name: '上架说明', required: true, default: '安心上架',
              options: [{ value: '安心上架', key: '安心上架', remark: '十年封禁 洗号赔付租金+押金，仅本商行认证打手可租赁' }],
              remark: ['十年封禁 洗号赔付租金+押金，仅本商行认证打手可租赁']
            });
          }
          return f;
        });
        // 纯币比例：用户自行填写（35-55），供核心信息中的输入框与自动估价使用
        const rateField = {
          key: 'coin_rate', name: '纯币比例', type: 'number', options: [],
          remark: '填写范围35-55（1元=填写数值万哈夫币），到手金额按填写比例自动计算',
          required: true, filterable: false, default: '35', min: 35, max: 55, placeholder: '35-55'
        };
        const ri = list.findIndex((f) => f && f.key === 'coin_rate');
        if (ri >= 0) list[ri] = Object.assign({}, list[ri], rateField);
        else {
          const gi = list.findIndex((f) => f && f.key === 'gold_coin');
          list.splice(gi >= 0 ? gi + 1 : 0, 0, rateField);
        }
        // 流动资产总数（独立字段，不影响纯币和估价）
        const totalField = {
          key: 'total_assets', name: '流动资产总数', type: 'number', options: [],
          remark: '填写仓库全部流动资产总数（单位 M，1M=100万，1亿=100M），仅独立填写，不影响纯币和估价。',
          required: false, filterable: false, min: 0, max: 99999, placeholder: '请输入'
        };
        const ti = list.findIndex((f) => f && f.key === 'total_assets');
        if (ti >= 0) list[ti] = Object.assign({}, list[ti], totalField);
        else {
          const gi = list.findIndex((f) => f && f.key === 'gold_coin');
          list.splice(gi >= 0 ? gi + 1 : 0, 0, totalField);
        }
        return list;
      };
      const withTotalAssets = applyPublishOverrides;
      const cached = readCachedGet('/xilumarket.form/data');
      if (Array.isArray(cached)) {
        const list = cached.map((f) => (f && EVAL_REMARK_OVERRIDE[f.key]) ? Object.assign({}, f, { remark: EVAL_REMARK_OVERRIDE[f.key] }) : f);
        return ok(withTotalAssets(list));
      }
      return ok(withTotalAssets([
        { key: 'gold_coin', name: '纯币', type: 'number', options: [], remark: '纯币备注单位为M（1m=100w）', required: true, filterable: true, min: 20, max: 2099 },
        { key: 'secret_kd', name: '绝密KD', type: 'number', options: [], remark: '请输入绝密模式KD值', required: true, filterable: true, min: 0, step: 0.01 },
        { key: 'rank', name: '段位', type: 'select', options: ['青铜', '白银', '黄金', '铂金', '钻石', '黑鹰', '巅峰'].map((x) => ({ value: x, key: x })), remark: '', required: true },
        { key: 'level', name: '等级', type: 'number', options: [], remark: '最高60级', required: true, min: 1, max: 60 },
        { key: 'insurance_slots', name: '保险格数', type: 'select', options: ['4', '6', '9'].map((x) => ({ value: x, key: x })), remark: '', required: true, filterable: true },
        { key: 'stamina', name: '体力', type: 'select', options: ['1', '2', '3', '4', '5', '6', '7'].map((x) => ({ value: x, key: x })), remark: '', required: true, filterable: true },
        { key: 'carry_weight', name: '负重', type: 'select', options: ['1', '2', '3', '4', '5', '6', '7'].map((x) => ({ value: x, key: x })), remark: '', required: true, filterable: true }
      ]));
    }
    if (p === '/xilumarket.form/costconsumption' && method === 'POST') {
      const r = packageCost(b);
      return ok({ price: r.price, total_price: r.price, detail: r.qty });
    }
    if (p === '/xilumarket.product_category/lists' && method === 'GET') {
      const cached = readCachedGet('/xilumarket.product_category/lists');
      if (Array.isArray(cached) && cached.length) return ok(cached);
      return ok([{ id: 7, name: '三角洲', thumb_image: '/favicon.png', status_text: '', thumb_image_text: '/favicon.png', childlist: [{ id: 12, name: '三角洲', pid: 7, thumb_image: '/favicon.png', status_text: '', thumb_image_text: '/favicon.png' }] }]);
    }
    if (p === '/xilumarket.product_category/recommend_second_lists' && method === 'GET') {
      const cached = readCachedGet('/xilumarket.product_category/lists');
      return ok(Array.isArray(cached) ? cached : [{ id: 12, name: '三角洲', pid: 7, status: 1 }]);
    }
    if (p === '/xilumarket.product/change_discount' && method === 'POST') {
      const pid = Number(b.product_id || b.id || 0);
      const prod = store.getProductById(pid);
      if (!prod) return fail('商品不存在');
      if (Number(prod.user_id) !== Number(user.id) && !user.is_admin) return fail('无权操作该商品');
      const payload = store.parsePayload(prod);
      const rate = Number(b.discount_rate || b.discount || 100);
      if (!Number.isFinite(rate) || rate < 80 || rate > 100) return fail('折扣需在 80%-100% 之间');
      payload.discount_type = 'custom';
      payload.custom_discount = Math.round(rate);
      qr('UPDATE products SET payload=?, updated_at=? WHERE id=?', JSON.stringify(payload), nowStr(), pid);
      return ok({ discount_rate: String(Math.round(rate)) }, '修改成功');
    }
    if (p === '/xilumarket.product/change_accept_negotiate' && method === 'POST') {
      const pid = Number(b.product_id || b.id || 0);
      const prod = store.getProductById(pid);
      if (!prod) return fail('商品不存在');
      if (Number(prod.user_id) !== Number(user.id) && !user.is_admin) return fail('无权操作该商品');
      const payload = store.parsePayload(prod);
      payload.accept_negotiate = Number(b.accept_negotiate) === 1 || b.accept_negotiate === true ? 1 : 0;
      qr('UPDATE products SET payload=?, updated_at=? WHERE id=?', JSON.stringify(payload), nowStr(), pid);
      return ok({ accept_negotiate: payload.accept_negotiate }, '保存成功');
    }
    if (p === '/xilumarket.product/remind_owner_online' && method === 'POST') {
      const pid = Number(b.product_id || b.id || 0);
      const prod = pid ? store.getProductById(pid) : null;
      if (prod && prod.user_id) store.message(prod.user_id, '有买家提醒您上线', '您的账号「' + prod.name + '」有买家正在等待，请尽快上线处理订单。');
      return ok(null, '已提醒号主上线');
    }
    if (p === '/xilumarket.product/remind_owner_quota' && method === 'POST') {
      const pid = Number(b.product_id || b.id || 0);
      const prod = pid ? store.getProductById(pid) : null;
      if (prod && prod.user_id) store.message(prod.user_id, '有买家提醒您补充库存', '您的账号「' + prod.name + '」库存不足，请及时补充。');
      return ok({ remain: 3 }, '已提醒号主');
    }
    if (p === '/xilumarket.product/negotiate_owner_quota' && method === 'GET') {
      return ok({ quota: 5, total: 5, used: 0, remain: 5 });
    }
    if (p === '/xilumarket.owner_online_consult/negotiate_meta' && method === 'GET') {
      const pid = Number(q.get('product_id') || 0);
      const prod = pid ? store.getProductById(pid) : null;
      return ok({ enabled: 1, can_negotiate: 1, product_id: pid, discount_min: 80, discount_max: 100, current_price: prod ? yuan(prod.price_cents) : '0.00', scripts: [] });
    }
    if (p === '/xilumarket.owner_online_consult/scripts' && method === 'GET') {
      return ok({ list: [
        { id: 1, title: '咨询能否优惠', content: '您好，请问这个账号租金可以优惠一点吗？' },
        { id: 2, title: '咨询账号档期', content: '您好，请问这个账号现在可以租吗？' },
        { id: 3, title: '咨询库存情况', content: '您好，请问账号内纯币和消耗品数量准确吗？' }
      ] });
    }
    if (p === '/xilumarket.owner_online_consult/preview_negotiate' && (method === 'GET' || method === 'POST')) {
      const src = method === 'GET' ? { product_id: q.get('product_id'), discount_rate: q.get('discount_rate') } : b;
      const pid = Number(src.product_id || src.id || 0);
      const prod = pid ? store.getProductById(pid) : null;
      const rate = Math.min(100, Math.max(80, Number(src.discount_rate || 100) || 100));
      const base = prod ? Number(prod.price_cents || 0) : 0;
      const price = Math.round(base * rate / 100);
      return ok({ price: yuan(price), salesprice: yuan(price), discount_rate: String(rate), original_price: yuan(base), max_discount: 80, can_submit: 1 });
    }
    if ((p === '/xilumarket.owner_online_consult/submit_negotiate' || p === '/xilumarket.owner_online_consult/respond') && method === 'POST') {
      const pid = Number(b.product_id || 0);
      const prod = pid ? store.getProductById(pid) : null;
      if (prod && prod.user_id) store.message(prod.user_id, '收到议价申请', '有用户对账号「' + prod.name + '」提交了议价申请（折扣 ' + (b.discount_rate || b.rate || '') + '%），请及时处理。');
      return ok({ id: Date.now(), status: 'pending' }, p.indexOf('respond') !== -1 ? '已回复' : '议价申请已提交');
    }
    if (p === '/xilumarket.game_account_import/qr_create' && method === 'POST') {
      const sid = 'imp_' + crypto.randomBytes(12).toString('hex');
      const now = nowStr();
      qr('INSERT INTO game_import_sessions(session_id,user_id,type,status,created_at,updated_at) VALUES(?,?,?,?,?,?)', sid, user.id, String(b.type || 'qq'), 'pending', now, now);
      return ok({ session_id: sid, qr_code: 'https://dlwl.zlczg.com/favicon.png', qr_url: '/favicon.png', url: '/favicon.png', status: 'pending', expires_in: 300 });
    }
    if (p === '/xilumarket.game_account_import/qr_poll' && method === 'GET') {
      const sid = String(q.get('session_id') || '');
      const row = q1('SELECT * FROM game_import_sessions WHERE session_id=?', sid);
      if (!row) return fail('二维码已过期，请重新获取');
      return ok({ session_id: sid, status: row.status || 'pending', expired: false });
    }

    /* ================= 俱乐部 / 银行 / 地区 / 售后配置 ================= */
    if (p === '/xilumarket.club_apply/config' && method === 'GET') {
      return ok({
        hero_title: '俱乐部入驻', hero_subtitle: '提供专属服务及权益，与平台共建优质生态', deposit_amount: 5000,
        conditions: ['入驻俱乐部需保证旗下打手均已成年，且在俱乐部已缴纳押金', '需要向平台提供企业名称、俱乐部名称、旗下打手人数、联系方式', '需缴纳俱乐部保证金，并与平台签署合作协议（电子签）'],
        benefits: [
          { title: '专属流量扶持', desc: '入驻俱乐部可获得平台推荐位与曝光资源' },
          { title: '俱乐部管理工具', desc: '打手管理、订单协同与数据看板一站式支持' },
          { title: '平台客服协同', desc: '售后申诉、纠纷处理优先接入平台客服团队' },
          { title: '合作权益保障', desc: '签署电子合作协议，保证金机制保障双方权益' }
        ],
        benefit_options: [{ value: 1, label: '免押' }, { value: 2, label: '服务费优惠' }, { value: 3, label: '额外收益' }],
        steps: [
          { key: 'submit', title: '提交申请', desc: '填写企业及俱乐部信息并提交入驻申请' },
          { key: 'review', title: '平台审核', desc: '平台将在 1-3 个工作日内完成资质审核' },
          { key: 'pay', title: '缴纳保证金', desc: '审核通过后缴纳保证金并签署电子合作协议' },
          { key: 'done', title: '入驻成功', desc: '开通俱乐部管理后台，享受专属权益' }
        ]
      });
    }
    if (p === '/xilumarket.club_apply/my' && method === 'GET') {
      const row = q1('SELECT * FROM club_applies WHERE user_id=? ORDER BY id DESC LIMIT 1', user.id);
      if (!row) return ok({ applied: 0, status: '', can_apply: 1 });
      const statusText = row.status === 'approved' ? '已通过' : row.status === 'rejected' ? '已驳回' : '审核中';
      return ok({ applied: 1, id: row.id, status: row.status, status_text: statusText, can_apply: row.status === 'rejected' ? 1 : 0, company_name: row.company_name, club_name: row.club_name, player_count: row.player_count, contact: row.contact, contact_mobile: row.contact_mobile, benefit_type: row.benefit_type, remark: row.remark, created_at: row.created_at });
    }
    if (p === '/xilumarket.club_apply/submit' && method === 'POST') {
      const companyName = String(b.company_name || b.company || '').trim();
      const clubName = String(b.club_name || b.club || '').trim();
      const contact = String(b.contact || b.contact_name || '').trim();
      const contactMobile = String(b.contact_mobile || b.mobile || b.phone || '').trim();
      const playerCount = Math.max(0, Number(b.player_count || b.playerCount || 0) || 0);
      if (!companyName) return fail('请填写企业名称');
      if (!clubName) return fail('请填写俱乐部名称');
      if (!contact) return fail('请填写联系人');
      if (!/^1[3-9]\d{9}$/.test(contactMobile)) return fail('请填写正确的联系手机号');
      const pending = q1("SELECT id FROM club_applies WHERE user_id=? AND status='pending'", user.id);
      if (pending) return fail('您已有审核中的入驻申请，请耐心等待');
      const now = nowStr();
      qr('INSERT INTO club_applies(user_id,company_name,club_name,player_count,contact,contact_mobile,benefit_type,remark,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
        user.id, companyName, clubName, playerCount, contact, contactMobile, Number(b.benefit_type || 0) || 0, String(b.remark || ''), 'pending', now, now);
      store.audit('俱乐部入驻申请', clubName, companyName + ' / ' + contact + ' ' + contactMobile);
      return ok({ status: 'pending' }, '申请已提交，请等待平台审核');
    }
    if (p === '/xilumarket.bank_code/lists' && method === 'GET') {
      const kw = String(q.get('keyword') || q.get('q') || '').trim().toLowerCase();
      const list = (kw ? BANKS.filter((x) => x.name.toLowerCase().includes(kw) || x.code.toLowerCase().includes(kw)) : BANKS)
        .map((x) => ({ id: x.id, name: x.name, code: x.code, bank_name: x.name, bank_code: x.code, bin: x.bin || [] }));
      return ok({ list, total: list.length });
    }
    if (p === '/xilumarket.common/area_tree' && method === 'GET') {
      const cached = readCachedGet('/xilumarket.common/area_tree');
      if (Array.isArray(cached) && cached.length) return ok(cached);
      return ok([
        { id: 1, name: '北京市', childlist: [{ id: 101, name: '北京市', childlist: [{ id: 10101, name: '朝阳区' }, { id: 10102, name: '海淀区' }, { id: 10103, name: '东城区' }] }] },
        { id: 2, name: '上海市', childlist: [{ id: 201, name: '上海市', childlist: [{ id: 20101, name: '浦东新区' }, { id: 20102, name: '徐汇区' }, { id: 20103, name: '静安区' }] }] },
        { id: 3, name: '广东省', childlist: [{ id: 301, name: '广州市', childlist: [{ id: 30101, name: '天河区' }, { id: 30102, name: '越秀区' }] }, { id: 302, name: '深圳市', childlist: [{ id: 30201, name: '南山区' }, { id: 30202, name: '福田区' }] }] },
        { id: 4, name: '浙江省', childlist: [{ id: 401, name: '杭州市', childlist: [{ id: 40101, name: '西湖区' }, { id: 40102, name: '滨江区' }] }] },
        { id: 5, name: '四川省', childlist: [{ id: 501, name: '成都市', childlist: [{ id: 50101, name: '武侯区' }, { id: 50102, name: '锦江区' }] }] }
      ]);
    }
    if (p === '/xilumarket.common/aftersale_config' && method === 'GET') {
      return ok(AFTERSALE_CONFIG);
    }

    /* ================= 订单物流 / 消耗品 / 售后 / 申诉 / 支付 ================= */
    function orderForUser(oid, allowSeller) {
      const o = q1('SELECT * FROM orders WHERE id=?', Number(oid) || 0);
      if (!o) return null;
      if (Number(o.user_id) !== Number(user.id) && !(allowSeller && Number(o.seller_user_id) === Number(user.id)) && !user.is_admin) return null;
      return o;
    }
    if (p === '/xilumarket.order/express_company' && (method === 'POST' || method === 'GET')) return ok(EXPRESS_COMPANIES);
    if (p === '/xilumarket.order/send_address' && method === 'POST') {
      const o = orderForUser(b.order_id || b.id, true);
      if (!o) return fail('订单不存在或无权操作');
      if (Number(o.state) !== 1 && Number(o.state) !== 20) return fail('当前订单不可发货');
      const cred = JSON.stringify({ account: b.account || '', password: b.password || '', address: b.address || '', note: b.remark || '' });
      qr('UPDATE orders SET credentials=?, state=CASE WHEN state=1 THEN 2 ELSE state END, order_status=CASE WHEN order_status=1 THEN 2 ELSE order_status END, freight_status=2, updated_at=? WHERE id=?', cred, nowStr(), o.id);
      store.audit('订单发货', o.order_no, '号主已提交发货信息');
      store.message(o.user_id, '号主已发货', '订单 ' + o.order_no + ' 号主已提交账号交付信息，请及时查看。');
      return ok(null, '发货成功');
    }
    if (p === '/xilumarket.order/send_freight' && method === 'POST') {
      const o = orderForUser(b.order_id || b.id, true);
      if (!o) return fail('订单不存在或无权操作');
      if (Number(o.state) !== 1 && Number(o.state) !== 20) return fail('当前订单不可发货');
      const comp = EXPRESS_COMPANIES.find((x) => Number(x.id) === Number(b.express_company_id || 0));
      const no = String(b.express_no || '').trim();
      if (!comp) return fail('请选择物流公司');
      if (!no) return fail('请填写物流单号');
      const cred = JSON.stringify({ express_company: comp.name, express_no: no });
      qr('UPDATE orders SET credentials=?, state=CASE WHEN state=1 THEN 2 ELSE state END, order_status=CASE WHEN order_status=1 THEN 2 ELSE order_status END, freight_status=2, updated_at=? WHERE id=?', cred, nowStr(), o.id);
      store.audit('订单发货', o.order_no, comp.name + ' ' + no);
      return ok(null, '发货成功');
    }
    if (p === '/xilumarket.order/order_consumption' && method === 'GET') {
      const oid = Number(q.get('order_id') || q.get('id') || 0);
      const o = orderForUser(oid, true);
      if (!o) return fail('订单不存在或无权查看');
      const fields = CONSUMPTION_FIELDS.map((f) => Object.assign({}, f));
      const saved = q1('SELECT * FROM order_consumptions WHERE order_id=?', oid);
      let existing = [];
      if (saved) { try { existing = JSON.parse(saved.detail || '[]'); } catch (e) {} }
      return ok({ fields: fields, list: fields, items: fields, deposit_detail: Array.isArray(existing) ? existing : [], order_no: o.order_no });
    }
    if (p === '/xilumarket.order/addExtraConsumption' && method === 'POST') {
      const oid = Number(b.order_id || b.id || 0);
      const o = orderForUser(oid, false);
      if (!o) return fail('订单不存在或无权操作');
      if (Number(o.state) !== 20) return fail('当前订单不可重复填写消耗信息');
      const detail = Array.isArray(b.deposit_detail) ? b.deposit_detail : (Array.isArray(b.detail) ? b.detail : []);
      const map = {};
      for (const d of detail) { if (d && d.key) map[d.key] = d.value; }
      const cost = packageCost(map);
      const now = nowStr();
      const priceCents = Math.round(Number(cost.price) * 100);
      qr('INSERT INTO order_consumptions(order_id,detail,price_cents,created_at,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(order_id) DO UPDATE SET detail=excluded.detail, price_cents=excluded.price_cents, updated_at=excluded.updated_at',
        oid, JSON.stringify(detail), priceCents, now, now);
      qr('UPDATE orders SET state=26, order_status=26, updated_at=? WHERE id=?', now, oid);
      store.message(o.seller_user_id || 0, '买家已提交消耗信息', '订单 ' + o.order_no + ' 买家已提交消耗信息，消耗金额 ¥' + cost.price + '，请确认。');
      store.audit('提交消耗信息', o.order_no, '消耗金额 ¥' + cost.price);
      return ok({ price: cost.price, order_status: 26 }, '提交成功');
    }
    if (p === '/xilumarket.Recovery/create_order_response' && method === 'POST') {
      const oid = Number(b.orderid || b.order_id || b.id || 0);
      const o = orderForUser(oid, true);
      if (!o) return fail('订单不存在或无权操作');
      return ok({ response_id: o.id, id: o.id, order_no: o.order_no });
    }
    if (p === '/xilumarket.pay/payOrderResponse' && method === 'POST') {
      const oid = Number(b.response_id || b.order_id || b.id || 0);
      const o = orderForUser(oid, true);
      if (!o) return fail('订单不存在或无权操作');
      const payType = Number(b.pay_type || 0);
      if (payType === 3 || payType === 0) {
        const r = store.payOrder(user, oid, 3);
        if (!r.ok) return fail(r.msg);
        return ok({ paid: true, pay_status: 1, need_pay: 0, order_no: o.order_no }, '支付成功');
      }
      const proto = String(req.headers['x-forwarded-proto'] || ((req.socket && req.socket.encrypted) ? 'https' : 'http')).split(',')[0].trim();
      const host = String(req.headers['host'] || 'dlwl.zlczg.com');
      const payUrl = proto + '://' + host + '/pay-manual?order_no=' + encodeURIComponent(o.order_no);
      return ok({ paid: false, need_pay: 1, pay_status: 0, payUrl: payUrl, pay_url: payUrl, payData: payUrl, payDataType: 'payurl', order_no: o.order_no, pay_price: yuan(o.pay_cents) });
    }
    if (p === '/xilumarket.aftersale/agree_apply' && method === 'POST') {
      const oid = Number(b.order_id || b.id || 0);
      const o = orderForUser(oid, true);
      if (!o) return fail('订单不存在或无权操作');
      const now = nowStr();
      const ex = q1('SELECT * FROM aftersales WHERE order_id=? ORDER BY id DESC LIMIT 1', oid);
      if (ex) qr("UPDATE aftersales SET status='agreed', updated_at=? WHERE id=?", now, ex.id);
      else qr("INSERT INTO aftersales(order_id,user_id,type,reason,content,amount_cents,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)", oid, user.id, 'agree', String(b.reason || ''), String(b.content || ''), Number(o.pay_cents || 0), 'agreed', now, now);
      return ok(null, '已同意售后申请');
    }
    if (p === '/xilumarket.aftersale/refuse' && method === 'POST') {
      const oid = Number(b.order_id || b.id || 0);
      const o = orderForUser(oid, true);
      if (!o) return fail('订单不存在或无权操作');
      const now = nowStr();
      const ex = q1('SELECT * FROM aftersales WHERE order_id=? ORDER BY id DESC LIMIT 1', oid);
      const why = String(b.refuse_content || b.remark || b.reason || '');
      if (ex) qr("UPDATE aftersales SET status='refused', remark=?, updated_at=? WHERE id=?", why, now, ex.id);
      else qr("INSERT INTO aftersales(order_id,user_id,type,reason,status,remark,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)", oid, user.id, 'refuse', String(b.reason || ''), 'refused', why, now, now);
      store.message(o.user_id, '售后申请被拒绝', '订单 ' + o.order_no + ' 的售后申请已被拒绝' + (why ? '，原因：' + why : '。'));
      return ok(null, '操作成功');
    }
    if (p === '/xilumarket.aftersale/refund' && method === 'POST') {
      const asId = Number(b.aftersale_id || b.id || 0);
      let row = asId ? q1('SELECT * FROM aftersales WHERE id=?', asId) : null;
      if (!row && b.order_id) row = q1('SELECT * FROM aftersales WHERE order_id=? ORDER BY id DESC LIMIT 1', Number(b.order_id));
      let o = row ? q1('SELECT * FROM orders WHERE id=?', row.order_id) : q1('SELECT * FROM orders WHERE id=?', Number(b.order_id || 0));
      if (!o) return fail('售后信息错误');
      if (Number(o.seller_user_id) !== Number(user.id) && !user.is_admin) return fail('无权操作该订单');
      const result=store.refundOrder(o.id,'售后退款',row?.id||0);
      if(!result.ok)return fail(result.msg);
      return ok(null, '操作成功');
    }
    if (p === '/xilumarket.aftersale/refuse_consumption' && method === 'POST') {
      const oid = Number(b.order_id || b.id || 0);
      const o = orderForUser(oid, true);
      if (!o) return fail('订单不存在或无权操作');
      const why = String(b.refuse_content || b.remark || '').trim();
      if (!why) return fail('请填写拒绝原因');
      qr("UPDATE orders SET state=20, order_status=20, remark=?, updated_at=? WHERE id=?", (o.remark ? o.remark + ' | ' : '') + '拒绝消耗结算：' + why, nowStr(), oid);
      store.message(o.user_id, '号主拒绝消耗信息', '订单 ' + o.order_no + ' 号主拒绝了您提交的消耗信息，原因：' + why);
      return ok(null, '操作成功');
    }
    if (p === '/xilumarket.appeal/before_appeal' && method === 'GET') {
      const oid = Number(q.get('order_id') || 0);
      const o = orderForUser(oid, true);
      if (!o) return fail('订单不存在或无权查看');
      const prod = { id: o.product_id || o.id, product_name: o.product_name || '账号租赁', product_spec: o.game || '', image: o.image || '', thumb_image: o.image || '', price: yuan(o.rent_cents), pay_price: yuan(o.pay_cents) };
      return ok({ order_product: [prod], pay_price: yuan(o.rent_cents), total_price: yuan(o.pay_cents), order_no: o.order_no, state: Number(o.state), course: Number(q.get('course') || 1) });
    }
    if (p === '/xilumarket.appeal/appeal' && method === 'POST') {
      const oid = Number(b.order_id || 0);
      const o = oid ? q1('SELECT * FROM orders WHERE id=?', oid) : null;
      if (o && Number(o.user_id) !== Number(user.id) && Number(o.seller_user_id) !== Number(user.id) && !user.is_admin) return fail('无权操作该订单');
      const reason = String(b.reason || '').trim();
      const content = String(b.appeal_content || b.content || '').trim();
      if (!reason) return fail('请选择申诉原因');
      if (!content) return fail('请填写申诉说明');
      if (content.length > 600) return fail('说明限制600字');
      const images = Array.isArray(b.images) ? b.images.join(',') : String(b.images || '');
      const now = nowStr();
      qr('INSERT INTO appeals(user_id,order_id,order_product_id,course,reason,content,images,price,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
        user.id, oid, Number(b.order_product_id || 0) || 0, Number(b.course || 1) || 1, reason, content, images.slice(0, 2000), String(b.price || ''), 'pending', now, now);
      store.audit('提交申诉', o ? o.order_no : ('订单 ' + oid), reason + '：' + content.slice(0, 80));
      if (o) store.message(o.seller_user_id || 0, '订单收到申诉', '订单 ' + o.order_no + ' 收到申诉：' + reason + '，客服将尽快介入处理。');
      return ok({ id: Number(q1('SELECT MAX(id) AS id FROM appeals').id) }, '申诉已提交，客服将尽快处理');
    }

    /* ================= 跑刀代练（dai） ================= */
    if (p.indexOf('/xilumarket.dai/') === 0) {
      const act = p.slice('/xilumarket.dai/'.length);
      const daiAuthNeeded = !['config', 'categories', 'boost_options', 'entry_config', 'entry_notice', 'entry_requirements', 'store_rule_config'].includes(act);
      if (daiAuthNeeded && !user) return fail('请先登录', 401);
      const uid = user ? user.id : 0;
      const daiOrder = (id) => {
        const oid = Number(id || 0);
        const row = oid ? q1('SELECT * FROM dai_orders WHERE id=?', oid) : null;
        if (!row) return null;
        if (Number(row.user_id) !== uid && Number(row.player_id) !== uid && !(user && user.is_admin)) return null;
        return row;
      };
      if (act === 'config' && method === 'GET') return ok(DAI_CONFIG);
      if (act === 'categories' && method === 'GET') return ok(DAI_CATEGORIES);
      if (act === 'boost_options' && method === 'GET') {
        return ok({ enabled: 1, min_amount: 10, coin_price: 5, service_fee_rate: 0, categories: DAI_CATEGORIES,
          coin_options: [10, 20, 50, 100, 200, 500].map((x) => ({ value: x, label: x + 'm 哈夫币', price: (x * 5).toFixed(2) })),
          time_options: [{ value: 'now', label: '立即开始' }, { value: 'appoint', label: '预约时间' }],
          zones: [{ value: 'pc', label: '端游' }, { value: 'mobile', label: '手游' }],
          notice: DAI_CONFIG.notice, rules: DAI_CONFIG.rule });
      }
      if (act === 'entry_config' && method === 'GET') {
        return ok({ enabled: 1, entry_enabled: 1, title: '跑手入驻', notice: '完成入驻审核并通过考核后即可接单', deposit_amount: '0.00', need_deposit: 0,
          requirements: ['年满 18 周岁并完成实名认证', '具备三角洲行动游戏经验', '同意跑手服务协议'], player_classes: DAI_CONFIG.player_classes,
          classes: DAI_CONFIG.player_classes, rules: DAI_CONFIG.rule, active_entry: user ? q1('SELECT * FROM dai_entries WHERE user_id=? ORDER BY id DESC LIMIT 1', uid) : null, is_player: user ? !!q1('SELECT user_id FROM dai_players WHERE user_id=?', uid) : false });
      }
      if (act === 'entry_notice' && method === 'GET') {
        return ok({ title: '跑手入驻须知', content: '欢迎申请成为东来网络跑刀代练跑手。请确保已满 18 周岁并完成实名认证，接单后请按约定时间完成代练任务，严禁使用外挂或违规操作。' });
      }
      if (act === 'entry_requirements' && method === 'GET') {
        return ok({ title: '考核要求', requirements: ['完成实名认证', '熟悉三角洲行动地图与跑刀路线', '通过平台规则考核'], pass_score: 80, questions: [] });
      }
      if (act === 'entry_my' && method === 'GET') {
        const eid = Number(q.get('entry_id') || 0);
        const row = eid ? q1('SELECT * FROM dai_entries WHERE id=? AND user_id=?', eid, uid) : q1('SELECT * FROM dai_entries WHERE user_id=? ORDER BY id DESC LIMIT 1', uid);
        if (!row) return ok(null);
        const onboard = q1('SELECT * FROM dai_onboard WHERE user_id=?', uid);
        return ok(Object.assign({ id: row.id, entry_id: row.id, user_id: row.user_id, player_class: row.player_class, player_class_text: row.player_class === 'B' ? '金牌跑手' : '普通跑手', game_zone: row.game_zone, status: row.status, pay_status: row.pay_status, pay_fee: '0.00', active: 1, onboard: onboard || null }, JSON.parse(row.data || '{}')));
      }
      if (act === 'entry_apply' && method === 'POST') {
        const cls = String(b.player_class || 'A').toUpperCase() === 'B' ? 'B' : 'A';
        const zone = ['pc', 'mobile', 'both'].includes(b.game_zone) ? b.game_zone : 'pc';
        const now = nowStr();
        const r = qr('INSERT INTO dai_entries(user_id,player_class,game_zone,real_name,mobile,idcard_no,status,pay_status,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
          uid, cls, zone, String(b.real_name || ''), String(b.mobile || (user && user.mobile) || ''), String(b.idcard_no || ''), 'approved', 1, JSON.stringify(b), now, now);
        const eid = Number(r.lastInsertRowid);
        if (!q1('SELECT user_id FROM dai_players WHERE user_id=?', uid)) qr('INSERT INTO dai_players(user_id,player_class,game_zone,status,rating,order_count,skills,updated_at) VALUES(?,?,?,?,?,?,?,?)', uid, cls, zone, 'idle', 5, 0, '[]', now);
        else qr('UPDATE dai_players SET player_class=?, game_zone=?, updated_at=? WHERE user_id=?', cls, zone, now, uid);
        if (!q1('SELECT user_id FROM dai_onboard WHERE user_id=?', uid)) qr("INSERT INTO dai_onboard(user_id,deposit_paid,sign_fee_paid,cheat_fee_paid,status,data,updated_at) VALUES(?,?,?,?,?,?,?)", uid, 0, 0, 0, 'online', '{}', now);
        store.audit('跑手入驻申请', (user.nickname || user.mobile) + '（ID ' + uid + '）', '类型 ' + cls + ' 区域 ' + zone);
        return ok({ id: eid, entry_id: eid, status: 'approved', player_class: cls, game_zone: zone, active: 1 }, '申请已通过，欢迎加入跑手团队');
      }
      if (act === 'entry_records' && method === 'GET') {
        const { page, per, offset } = pageArgs(q, 10);
        const total = Number((q1('SELECT COUNT(*) AS c FROM dai_entries WHERE user_id=?', uid) || {}).c) || 0;
        const rows = qa('SELECT * FROM dai_entries WHERE user_id=? ORDER BY id DESC LIMIT ? OFFSET ?', uid, per, offset).map((r) => ({ id: r.id, entry_id: r.id, player_class: r.player_class, game_zone: r.game_zone, status: r.status, status_text: r.status === 'approved' ? '已通过' : '审核中', created_at: r.created_at }));
        return ok(rawPage(rows, total, page, per));
      }
      if (act === 'entry_dual_zone' && method === 'POST') return ok({ found: false, is_player: false, players: [] });
      if (act === 'entry_exam_hall' && method === 'GET') return ok(rawPage([], 0, 1, 10));
      if (act === 'entry_exam_mine' && method === 'GET') return ok(rawPage([], 0, 1, 10));
      if (act === 'entry_exam_grab' && method === 'POST') return ok({ entry_id: Number(b.entry_id || 0), status: 'grabbed' }, '接取成功');
      if (act === 'entry_train_finish' && method === 'POST') return ok({ entry_id: Number(b.entry_id || 0), status: 'finished' }, '确认成功');
      if (act === 'entry_pay' && method === 'POST') {
        const eid = Number(b.entry_id || b.id || 0);
        if (eid) qr('UPDATE dai_entries SET pay_status=1, status=?, updated_at=? WHERE id=? AND user_id=?', 'approved', nowStr(), eid, uid);
        return ok({ paid: true, pay_status: 1, need_pay: 0, entry_id: eid }, '支付成功');
      }
      if (act === 'onboard_status' && method === 'GET') return ok(onBoardView(user));
      if (act === 'deposit_pay' && method === 'POST') {
        const pid = Number(b.player_id || 0) || uid;
        const now = nowStr();
        if (!q1('SELECT user_id FROM dai_onboard WHERE user_id=?', uid)) qr("INSERT INTO dai_onboard(user_id,deposit_paid,sign_fee_paid,cheat_fee_paid,status,data,updated_at) VALUES(?,?,?,?,?,?,?)", uid, 1, 0, 0, 'online', '{}', now);
        else qr('UPDATE dai_onboard SET deposit_paid=1, updated_at=? WHERE user_id=?', now, uid);
        return ok({ paid: true, deposit_paid: 1, pay_status: 1, need_pay: 0, player_id: pid }, '支付成功');
      }
      if (act === 'onboard_fee_pay' && method === 'POST') {
        const now = nowStr();
        const field = b.fee_type === 'cheat' ? 'cheat_fee_paid' : 'sign_fee_paid';
        if (!q1('SELECT user_id FROM dai_onboard WHERE user_id=?', uid)) qr("INSERT INTO dai_onboard(user_id,deposit_paid,sign_fee_paid,cheat_fee_paid,status,data,updated_at) VALUES(?,?,?,?,?,?,?)", uid, 0, field === 'sign_fee_paid' ? 1 : 0, field === 'cheat_fee_paid' ? 1 : 0, 'online', '{}', now);
        else qr('UPDATE dai_onboard SET ' + field + '=1, updated_at=? WHERE user_id=?', now, uid);
        return ok({ paid: true, sign_fee_paid: 1, cheat_fee_paid: 1, pay_status: 1, need_pay: 0, player_id: Number(b.player_id || 0) || uid }, '支付成功');
      }
      if (act === 'store_rule_config' && method === 'GET') return ok({ enabled: 1, title: '店铺规则考核', rules: '请认真阅读平台跑手规则后开始考核。', pass_score: 80, questions: [] });
      if (act === 'store_rule_start' && method === 'POST') return ok({ exam_id: 1, questions: [], title: '店铺规则考核' }, '考核已开始');
      if (act === 'store_rule_submit' && method === 'POST') return ok({ passed: 1, score: 100, exam_id: Number(b.exam_id || 1) }, '考核通过');
      if (act === 'exit_shop_status' && method === 'GET') return ok({ can_apply: 1, status: 'none', pending: 0 });
      if (act === 'exit_shop_apply' && method === 'POST') {
        const reason = String(b.reason || '').trim();
        if (!reason) return fail('请填写退店原因');
        return ok({ status: 'pending' }, '退店申请已提交，请等待审核');
      }
      if (act === 'agreement_current' && method === 'GET') return ok({ id: 1, title: '跑手服务协议', version: '2026-01', content: '欢迎成为东来网络跑刀代练跑手。您应保证不使用外挂、不恶意消耗账号资产、按约定时间完成代练任务，并遵守平台各项规则。', required: 1 });
      if (act === 'agreement_sign' && method === 'POST') {
        if (!String(b.agreement_video_url || '').trim()) return fail('请先上传本人协议确认视频');
        return ok({ signed: 1, status: 'signed', agreement_id: Number(b.agreement_id || 1), signed_at: nowStr() }, '签署成功');
      }
      if (act === 'boost_quote' && method === 'POST') {
        const qty = Number(b.gold_coin || b.coin || b.amount_m || b.coin_wan || b.quantity || 10) || 10;
        let price = Number(b.price || 0);
        if (!(price > 0)) price = Math.max(10, Math.round(qty * 5 * 100) / 100);
        const money = price.toFixed(2);
        return ok({ price: money, amount: money, pay_price: money, total_price: money, service_fee: '0.00', deposit: '0.00', need_pay: money, coin: qty, quote: { price: money, amount: money, total_price: money, service_fee: '0.00' } });
      }
      if (act === 'publish' && method === 'POST') {
        const qty = Number(b.gold_coin || b.coin || b.amount_m || b.coin_wan || b.quantity || 10) || 10;
        let price = Number(b.price || b.amount || 0);
        if (!(price > 0)) price = Math.max(10, Math.round(qty * 5 * 100) / 100);
        const cents = Math.round(price * 100);
        const now = nowStr();
        let orderNo;
        do { orderNo = 'D' + Date.now() + String(Math.floor(100 + Math.random() * 900)); } while (q1('SELECT id FROM dai_orders WHERE order_no=?', orderNo));
        const catId = Number(b.category_id || b.service_id || 0) || 0;
        let title = String(b.title || b.service_name || '').trim();
        if (!title) {
          for (const c of DAI_CATEGORIES) { for (const ch of c.children) { if (Number(ch.id) === catId) title = c.name + ' · ' + ch.name; } if (Number(c.id) === catId) title = c.name; }
        }
        if (!title) title = '跑刀代练';
        const extra = { boost_detail: Object.assign({}, b, { price: price.toFixed(2) }), title: title, remark: String(b.remark || b.note || ''), account: String(b.account || b.game_account || ''), password: String(b.password || b.game_password || ''), raw: b };
        const r = qr("INSERT INTO dai_orders(order_no,user_id,player_id,category_id,title,service_type,game_zone,amount_cents,deposit_cents,pay_cents,status,pay_status,progress,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
          orderNo, uid, 0, catId, title, String(b.service_type || 'boost'), String(b.game_zone || 'pc'), cents, 0, cents, 'pending', 0, '', JSON.stringify(extra), now, now);
        const row = q1('SELECT * FROM dai_orders WHERE id=?', Number(r.lastInsertRowid));
        const view = daiOrderView(row);
        return ok(Object.assign({}, view, { order: view, orderInfo: view, order_info: view, need_pay: 1, pay_price: (cents / 100).toFixed(2) }), '下单成功');
      }
      if (act === 'pay' && method === 'POST') {
        const row = daiOrder(b.order_id || b.id);
        if (!row) return fail('订单不存在或无权操作');
        if (Number(row.pay_status) > 0) return ok({ paid: true, pay_status: 1, need_pay: 0, order_id: row.id }, '订单已支付');
        const payType = Number(b.pay_type || 0);
        if (payType === 3 || payType === 0) {
          const payCents = Number(row.pay_cents || 0);
          if (payCents > 0) {
            const r = store.adjustBalance(uid, -payCents, 'dai_pay', 0, '跑刀代练订单支付 · ' + row.order_no, 0, row.order_no);
            if (!r.ok) return fail('余额不足，请先充值或选择其他支付方式');
          }
          qr("UPDATE dai_orders SET pay_status=1, status='paid', updated_at=? WHERE id=?", nowStr(), row.id);
          return ok({ paid: true, pay_status: 1, need_pay: 0, order_id: row.id, order_no: row.order_no }, '支付成功');
        }
        const proto = String(req.headers['x-forwarded-proto'] || ((req.socket && req.socket.encrypted) ? 'https' : 'http')).split(',')[0].trim();
        const host = String(req.headers['host'] || 'dlwl.zlczg.com');
        const payUrl = proto + '://' + host + '/pay-manual?order_no=' + encodeURIComponent(row.order_no) + '&dai=1';
        return ok({ paid: false, need_pay: 1, pay_status: 0, payUrl: payUrl, pay_url: payUrl, payData: payUrl, order_no: row.order_no, pay_price: yuan(row.pay_cents), order_id: row.id });
      }
      if (act === 'detail' && method === 'GET') {
        const row = daiOrder(q.get('order_id') || q.get('id'));
        if (!row) return fail('订单不存在或无权查看');
        const view = daiOrderView(row);
        return ok(Object.assign({}, view, { order: view, orderInfo: view, order_info: view }));
      }
      if (act === 'my_orders' && method === 'GET') {
        const { page, per, offset } = pageArgs(q, 10);
        const total = Number((q1('SELECT COUNT(*) AS c FROM dai_orders WHERE user_id=?', uid) || {}).c) || 0;
        const rows = qa('SELECT * FROM dai_orders WHERE user_id=? ORDER BY id DESC LIMIT ? OFFSET ?', uid, per, offset).map(daiOrderView);
        return ok(rawPage(rows, total, page, per));
      }
      if (act === 'hall' && method === 'GET') {
        const { page, per, offset } = pageArgs(q, 10);
        const total = Number((q1("SELECT COUNT(*) AS c FROM dai_orders WHERE pay_status=1 AND status='paid'") || {}).c) || 0;
        const rows = qa("SELECT * FROM dai_orders WHERE pay_status=1 AND status='paid' ORDER BY id DESC LIMIT ? OFFSET ?", per, offset).map(daiOrderView);
        return ok(rawPage(rows, total, page, per));
      }
      if (act === 'taken' && method === 'GET') {
        const { page, per, offset } = pageArgs(q, 10);
        const total = Number((q1("SELECT COUNT(*) AS c FROM dai_orders WHERE player_id=? OR (pay_status=1 AND status IN ('grabbing','doing'))", uid) || {}).c) || 0;
        const rows = qa("SELECT * FROM dai_orders WHERE player_id=? OR (pay_status=1 AND status IN ('grabbing','doing')) ORDER BY id DESC LIMIT ? OFFSET ?", uid, per, offset).map(daiOrderView);
        return ok(rawPage(rows, total, page, per));
      }
      if (act === 'players' && method === 'GET') {
        const rows = qa('SELECT p.*, u.nickname, u.avatar FROM dai_players p LEFT JOIN users u ON u.id=p.user_id ORDER BY p.rating DESC, p.order_count DESC LIMIT 100');
        return ok(rows.map((p) => ({ user_id: p.user_id, id: p.user_id, nickname: p.nickname || ('跑手' + p.user_id), avatar: p.avatar || '', player_class: p.player_class, player_class_text: p.player_class === 'B' ? '金牌跑手' : '普通跑手', game_zone: p.game_zone, status: p.status, rating: p.rating, order_count: p.order_count })));
      }
      if (act === 'assign_player_list' && method === 'GET') {
        const { page, per, offset } = pageArgs(q, 10);
        const cls = String(q.get('player_class') || '').trim();
        const kw = String(q.get('keyword') || '').trim();
        let rows = qa('SELECT p.*, u.nickname, u.avatar, u.mobile FROM dai_players p LEFT JOIN users u ON u.id=p.user_id WHERE 1=1', ...[]);
        if (cls) rows = rows.filter((r) => r.player_class === cls);
        if (kw) rows = rows.filter((r) => String(r.user_id) === kw || String(r.nickname || '').includes(kw));
        const total = rows.length;
        const sliced = rows.slice(offset, offset + per).map((p) => ({ user_id: p.user_id, id: p.user_id, nickname: p.nickname || ('跑手' + p.user_id), avatar: p.avatar || '', player_class: p.player_class, player_class_text: p.player_class === 'B' ? '金牌跑手' : '普通跑手', game_zone: p.game_zone, status: p.status, rating: p.rating, order_count: p.order_count }));
        return ok(Object.assign(rawPage(sliced, total, page, per), { mode: 'recommend' }));
      }
      if (act === 'player_profile' && method === 'GET') {
        const pid = Number(q.get('user_id') || 0);
        const p = q1('SELECT * FROM dai_players WHERE user_id=?', pid);
        const u = userRow(pid);
        if (!p && !u) return fail('打手信息不存在');
        const done = Number((q1("SELECT COUNT(*) AS c FROM dai_orders WHERE player_id=? AND status='completed'", pid) || {}).c) || 0;
        return ok({ player: { user_id: pid, player_class: p ? p.player_class : 'A', player_class_text: p && p.player_class === 'B' ? '金牌跑手' : '普通跑手', game_zone: p ? p.game_zone : 'pc', status: p ? p.status : 'idle', rating: p ? p.rating : 5, order_count: done, nickname: u ? u.nickname : '跑手' + pid, avatar: u ? u.avatar : '' }, stats: { order_count: done, rating: p ? p.rating : 5, good_rate: '100%' }, reviews: [] });
      }
      if (act === 'player_work_status' && method === 'GET') {
        const p = q1('SELECT * FROM dai_players WHERE user_id=?', uid);
        return ok({ status: p ? p.status : 'idle' });
      }
      if (act === 'player_work_status_set' && method === 'POST') {
        const status = String(b.status || 'idle');
        qr('UPDATE dai_players SET status=?, updated_at=? WHERE user_id=?', status, nowStr(), uid);
        if (status === 'offline') {
          if (!q1('SELECT user_id FROM dai_onboard WHERE user_id=?', uid)) qr("INSERT INTO dai_onboard(user_id,status,updated_at) VALUES(?,?,?)", uid, 'offline', nowStr());
          else qr("UPDATE dai_onboard SET status='offline', updated_at=? WHERE user_id=?", nowStr(), uid);
        } else if (q1('SELECT user_id FROM dai_onboard WHERE user_id=?', uid)) {
          qr("UPDATE dai_onboard SET status='online', updated_at=? WHERE user_id=?", nowStr(), uid);
        }
        return ok({ status: status }, '状态已更新');
      }
      if (act === 'player_skills' && method === 'GET') {
        const p = q1('SELECT skills FROM dai_players WHERE user_id=?', uid);
        let skills = [];
        try { skills = JSON.parse((p && p.skills) || '[]'); } catch (e) {}
        return ok({ skills: skills, list: skills });
      }
      if (act === 'player_skills_set' && method === 'POST') {
        const skills = Array.isArray(b.skills) ? b.skills : (Array.isArray(b.list) ? b.list : []);
        if (!q1('SELECT user_id FROM dai_players WHERE user_id=?', uid)) qr('INSERT INTO dai_players(user_id,player_class,game_zone,status,rating,order_count,skills,updated_at) VALUES(?,?,?,?,?,?,?,?)', uid, 'A', 'pc', 'idle', 5, 0, JSON.stringify(skills), nowStr());
        qr('UPDATE dai_players SET skills=?, updated_at=? WHERE user_id=?', JSON.stringify(skills), nowStr(), uid);
        return ok({ skills: skills }, '技能保存成功');
      }
      if (act === 'player_rating_submit' && method === 'POST') {
        const pid = Number(b.player_id || b.user_id || 0);
        const score = Math.min(5, Math.max(1, Number(b.rating || b.score || 5) || 5));
        if (pid) {
          const p = q1('SELECT * FROM dai_players WHERE user_id=?', pid);
          if (p) { const n = Number((q1("SELECT COUNT(*) AS c FROM dai_orders WHERE player_id=? AND status='completed'", pid) || {}).c) || 0; qr('UPDATE dai_players SET rating=?, updated_at=? WHERE user_id=?', ((Number(p.rating) * Math.max(1, n) + score) / (Math.max(1, n) + 1)).toFixed(2), nowStr(), pid); }
        }
        return ok({ rating: score }, '评价成功');
      }
      if (act === 'player_sms_status' && method === 'GET') return ok({ verified: 1, need_player_sms: 0, need_grab_sms: 0 });
      if (act === 'player_sms_send' && method === 'POST') return ok({ sent: true, dev: true, expires_in: 300 }, '验证码已发送（固定 123456）');
      if (act === 'settle_records' && method === 'GET') {
        const { page, per, offset } = pageArgs(q, 10);
        const total = Number((q1("SELECT COUNT(*) AS c FROM dai_orders WHERE player_id=? AND status='completed'", uid) || {}).c) || 0;
        const rows = qa("SELECT * FROM dai_orders WHERE player_id=? AND status='completed' ORDER BY id DESC LIMIT ? OFFSET ?", uid, per, offset).map(daiOrderView);
        return ok(rawPage(rows, total, page, per));
      }
      if (act === 'grab' && method === 'POST') {
        const row = q1('SELECT * FROM dai_orders WHERE id=?', Number(b.order_id || b.id || 0));
        if (!row) return fail('订单不存在或已被抢走');
        if (Number(row.user_id) === uid) return fail('不能接取自己发布的订单');
        if (Number(row.pay_status) < 1) return fail('订单尚未支付，暂不可接单');
        if (row.player_id && Number(row.player_id) !== uid) return fail('订单已被其他跑手接取');
        qr("UPDATE dai_orders SET player_id=?, status='doing', updated_at=? WHERE id=?", uid, nowStr(), row.id);
        try { store.message(row.user_id, '跑手已接单', '您的跑刀代练订单 ' + row.order_no + ' 已有跑手接单，请保持联系。'); } catch (e) {}
        return ok(daiOrderView(q1('SELECT * FROM dai_orders WHERE id=?', row.id)), '接单成功');
      }
      if (act === 'cancel' && method === 'POST') {
        const row = daiOrder(b.order_id || b.id);
        if (!row) return fail('订单不存在或无权操作');
        if (!['pending', 'paid'].includes(row.status)) return fail('当前订单状态不可取消');
        qr("UPDATE dai_orders SET status='cancelled', updated_at=? WHERE id=?", nowStr(), row.id);
        if (Number(row.pay_status) > 0 && Number(row.pay_cents) > 0) {
          const refunded = q1("SELECT COUNT(*) AS c FROM wallet_logs WHERE order_no=? AND kind='dai_refund'", row.order_no);
          if (!refunded || !Number(refunded.c)) store.adjustBalance(row.user_id, Number(row.pay_cents), 'dai_refund', 1, '跑刀订单取消退款 · ' + row.order_no, 0, row.order_no);
        }
        return ok(daiOrderView(q1('SELECT * FROM dai_orders WHERE id=?', row.id)), '订单已取消');
      }
      if (act === 'confirm' && method === 'POST') {
        const row = daiOrder(b.order_id || b.id);
        if (!row) return fail('订单不存在或无权操作');
        qr("UPDATE dai_orders SET status='completed', progress='100', updated_at=? WHERE id=?", nowStr(), row.id);
        return ok(daiOrderView(q1('SELECT * FROM dai_orders WHERE id=?', row.id)), '已确认完成');
      }
      if (['start_login', 'assist_account'].includes(act) && method === 'POST') {
        const row = daiOrder(b.order_id || b.id);
        if (!row) return fail('订单不存在或无权操作');
        qr("UPDATE dai_orders SET status='doing', progress=CASE WHEN progress='' THEN '已上号' ELSE progress END, updated_at=? WHERE id=?", nowStr(), row.id);
        return ok({ order_id: row.id, status: 'doing' }, '操作成功');
      }
      if (act === 'progress_hourly' && method === 'POST') {
        const row = daiOrder(b.order_id);
        if (!row) return fail('订单不存在或无权操作');
        const coin = Number(b.coin_wan || 0);
        qr("UPDATE dai_orders SET progress=?, updated_at=? WHERE id=?", '已跑 ' + coin + ' 万哈夫币', nowStr(), row.id);
        return ok({ order_id: row.id, progress: '已跑 ' + coin + ' 万哈夫币' }, '进度已提交');
      }
      if (act === 'progress' && method === 'POST') {
        const row = daiOrder(b.order_id);
        if (!row) return fail('订单不存在或无权操作');
        const progress = typeof b.progress === 'string' ? b.progress : JSON.stringify(b.progress || '');
        qr('UPDATE dai_orders SET progress=?, updated_at=? WHERE id=?', progress.slice(0, 500), nowStr(), row.id);
        return ok({ order_id: row.id, progress: progress }, '进度已更新');
      }
      if (act === 'slot_schedule' && method === 'POST') return ok({ order_id: Number(b.order_id || 0), slots: [], scheduled: true }, '时段确认成功');
      if (act === 'slot_confirm' && method === 'POST') return ok({ order_id: Number(b.order_id || 0), slot_index: Number(b.slot_index || 0), confirmed: true }, '确认成功');
      if (act === 'transfer_apply' && method === 'POST') {
        const row = daiOrder(b.order_id);
        if (!row) return fail('订单不存在或无权操作');
        return ok({ id: row.id, transfer_id: row.id, status: 'pending' }, '申请已提交');
      }
      if (act === 'transfer_fine_status' && method === 'GET') return ok({ need_pay: 0, paid: 1, fine_amount: '0.00', status: 'none' });
      if (act === 'transfer_fine_pay' && method === 'POST') return ok({ paid: true, pay_status: 1, need_pay: 0, transfer_id: Number(b.transfer_id || 0) }, '支付成功');
      if (act === 'appeal_apply' && method === 'POST') {
        const row = daiOrder(b.order_id);
        if (!row) return fail('订单不存在或无权操作');
        return ok({ id: row.id, status: 'pending' }, '申诉已提交，客服将尽快处理');
      }
      if (act === 'group_aftersale_status' && method === 'GET') return ok({ applied: 0, status: 'none', order_id: Number(q.get('order_id') || 0) });
      if (act === 'group_apply_aftersale' && method === 'POST') return ok({ ok: 1, status: 'pending', msg: '售后申请已提交' });
      if (method === 'GET') return ok({});
      return ok(null, '操作成功');
    }

    return null;
  }

  return { handleApi, userinfoPayload, getRealnameRecord };
}

module.exports = { createShopApi, nowSec };
