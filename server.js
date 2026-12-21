/* 东来网络离线版本地服务：静态资源 + 离线接口缓存 + 图片 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { exec } = require('child_process');
const { createAdminServer } = require('./admin-server.js');
const { createStore } = require('./shop-store.js');
const { createShopApi } = require('./shop-api.js');
const { createImHub } = require('./im-hub.js');
const { renderPayManual, renderRealnameVerify } = require('./pay-manual.js');

const ROOT = __dirname;
const CACHE_DIR = path.join(ROOT, 'api_cache');
const OSS_DIR = path.join(ROOT, 'oss');
const LOG_FILE = path.join(ROOT, 'offline-server.log');
const store = createStore(ROOT);
const imHub = createImHub(store);
const shopApi = createShopApi(store, ROOT, imHub);
const adminServer = createAdminServer(ROOT, store, imHub);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

function logMiss(line) {
  try { fs.appendFileSync(LOG_FILE, new Date().toISOString() + ' ' + line + '\n'); } catch (e) {}
}

function normalizeKey(urlStr) {
  const u = new URL(urlStr, 'http://local.invalid');
  const params = [...u.searchParams.entries()].sort((a, b) => (a[0] + '=' + a[1]).localeCompare(b[0] + '=' + b[1]));
  const qs = params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  return u.pathname + (qs ? '?' + qs : '');
}
function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
}
function cacheKey(urlStr, method, body) {
  if (method && method.toUpperCase() !== 'GET') {
    return method.toUpperCase() + ' ' + normalizeKey(urlStr) + '|' + stableStringify(body === undefined ? null : body);
  }
  return normalizeKey(urlStr);
}
function cacheFile(apiPath, method, body) {
  const hash = crypto.createHash('sha1').update(cacheKey(apiPath, method, body)).digest('hex');
  return path.join(CACHE_DIR, hash + '.json');
}

function rewriteStrings(value) {
  if (typeof value === 'string') {
    let s = value;
    if (s.indexOf('oss.mddjclub.com') !== -1 || s.indexOf('www.mddjclub.com') !== -1 || s.indexOf('trans.mddjclub.com') !== -1 || s.indexOf('lease123.oss-cn-beijing.aliyuncs.com') !== -1) {
      s = s.replace(/https?:\/\/oss\.mddjclub\.com/gi, '/oss');
      s = s.replace(/\/\/oss\.mddjclub\.com/gi, '/oss');
      s = s.replace(/https?:\/\/www\.mddjclub\.com\/webStatic/gi, '/webStatic');
      s = s.replace(/https?:\/\/trans\.mddjclub\.com\/assets/gi, '/assets');
      s = s.replace(/https?:\/\/lease123\.oss-cn-beijing\.aliyuncs\.com/gi, '/oss_lease123');
      s = s.replace(/\/\/lease123\.oss-cn-beijing\.aliyuncs\.com/gi, '/oss_lease123');
    }
    return s;
  }
  if (Array.isArray(value)) return value.map(rewriteStrings);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value)) out[k] = rewriteStrings(value[k]);
    return out;
  }
  return value;
}

function emptyListResponse(apiPath, reqUrl) {
  const u = new URL(reqUrl, 'http://local.invalid');
  const page = Number(u.searchParams.get('page') || 1) || 1;
  const per = Number(u.searchParams.get('pageSize') || u.searchParams.get('pagesize') || 12) || 12;
  return { code: 1, msg: '', time: String(Math.floor(Date.now() / 1000)), data: { total: 0, per_page: per, current_page: page, last_page: 0, data: [] } };
}

/* ---------- 租号大厅商品列表：仅使用真实发布且在售的账号数据 ---------- */
function hasSkin(fieldValue, target) {
  const raw = String(fieldValue || '').trim();
  if (target === '无') return raw === '无' || raw === '';
  return raw.split(',').map(s => s.trim()).includes(target);
}

function publishedToProduct(a) {
  const p = a.payload && typeof a.payload === 'object' ? a.payload : {};
  const infoKeys = ['gold_coin', 'secret_kd', 'rank', 'level', 'insurance_slots', 'stamina', 'carry_weight', 'decontamination', 'diving_center', 'awm', 'six_head', 'six_armor', 'coffee_bean', 'blt', 'slot_9_trial_card', 'turtle_pack', 'other_red_egg', 'red_skin', 'knife_skin', 'gold_skin', 'rental_period', 'login_method', 'online_time', 'is_night_zone', 'ban_record', 'notes', 'listing_channel', 'realname_status'];
  const info = { id: a.id, product_id: a.id };
  for (const k of infoKeys) { if (p[k] !== undefined && p[k] !== null && p[k] !== '') info[k] = p[k]; }
  if (info.gold_coin === undefined) info.gold_coin = Number(a.gold_coin) || 0;
  if (info.insurance_slots === undefined) info.insurance_slots = a.insurance_slots || 0;
  if (info.stamina === undefined) info.stamina = a.stamina || 0;
  if (info.carry_weight === undefined) info.carry_weight = a.carry_weight || 0;
  if (info.decontamination === undefined) info.decontamination = a.decontamination || 0;
  if (info.diving_center === undefined) info.diving_center = a.diving_center || 0;
  if (!info.knife_skin) info.knife_skin = a.knife_skin || '无';
  if (!info.red_skin) info.red_skin = a.red_skin || '无';
  if (!info.gold_skin) info.gold_skin = a.gold_skin || '无';
  if (!info.login_method) info.login_method = a.login_method || '';
  const nowSec = Math.floor(Date.now() / 1000);
  if (!info.createtime) info.createtime = nowSec;
  if (!info.updatetime) info.updatetime = nowSec;
  const imgs = String(a.images || '').split(',').map(s => s.trim()).filter(Boolean);
  const price = Number(a.price || 0);
  return {
    id: a.id,
    user_id: 1,
    name: a.name,
    product_type: 1,
    thumb_image: imgs[0] || '',
    want_num: 1,
    salesprice: price.toFixed(2),
    account_price: price.toFixed(2),
    deposit_price: Number(a.deposit || 0).toFixed(2),
    line_price: price.toFixed(2),
    discount_rate: '100.00',
    seller_is_online: 0,
    is_collection_count: 0,
    info,
    user: { id: 1, nickname: a.seller || '超级管理员', avatar: '', is_online: 0, is_self_operated_text: '平台超级管理员' },
    status: a.status === '正常' || a.status === '待审核' ? 1 : 0,
    status_text: a.status || '待审核',
    offline_published: 1,
  };
}

function offlineProductList(reqUrl) {
  const u = new URL(reqUrl, 'http://local.invalid');
  const p = u.searchParams;
  const get = (k) => (p.get(k) || '').trim();

  let list = [];
  try {
    list = store.listActiveProducts().map((prod) => {
      const d = store.toProduct(prod, { viewerId: 0 });
      delete d.__seller; delete d.__payload;
      return d;
    });
  } catch (e) { logMiss('REAL_LIST_ERR ' + e.message); }

  const q = get('q').toLowerCase();
  if (q) {
    list = list.filter(item => {
      const hay = [item.name, item.info && item.info.knife_skin, item.info && item.info.red_skin, item.info && item.info.gold_skin].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }
  const eqField = (param, getter) => {
    const v = get(param);
    if (v) list = list.filter(item => String(getter(item) ?? '') === v);
  };
  eqField('insurance_slots', it => it.info && it.info.insurance_slots);
  eqField('stamina', it => it.info && it.info.stamina);
  eqField('carry_weight', it => it.info && it.info.carry_weight);
  eqField('login_method', it => it.info && it.info.login_method);
  eqField('gold_coin', it => it.info && it.info.gold_coin);
  eqField('secret_kd', it => it.info && it.info.secret_kd);
  const skinField = (param, key) => {
    const v = get(param);
    if (v) list = list.filter(item => hasSkin(item.info && item.info[key], v));
  };
  skinField('knife_skin', 'knife_skin');
  skinField('red_skin', 'red_skin');
  skinField('gold_skin', 'gold_skin');

  if (get('is_night_zone') === '1') list = list.filter(it => Number(it.info && it.info.is_night_zone) === 1);
  const startCoin = Number(get('start_coin'));
  const endCoin = Number(get('end_coin'));
  if (get('start_coin') && Number.isFinite(startCoin)) list = list.filter(it => Number(it.info && it.info.gold_coin) >= startCoin);
  if (get('end_coin') && Number.isFinite(endCoin)) list = list.filter(it => Number(it.info && it.info.gold_coin) <= endCoin);
  if (get('seller_is_online') === '1') list = list.filter(it => Number(it.seller_is_online) === 1);
  if (get('isawm') === '1') list = list.filter(it => Number(it.info && it.info.awm) > 0);

  // 排序
  if (get('isprice') === '1') {
    list.sort((a, b) => Number(a.salesprice) - Number(b.salesprice));
  } else if (get('newTime') === '1') {
    list.sort((a, b) => Number((b.info && (b.info.createtime || b.info.updatetime)) || 0) - Number((a.info && (a.info.createtime || a.info.updatetime)) || 0));
  } else if (get('isawm') === '1') {
    list.sort((a, b) => Number((b.info && b.info.awm) || 0) - Number((a.info && a.info.awm) || 0));
  }

  const page = Math.max(1, Number(get('page')) || 1);
  const perRaw = Number(get('pageSize') || get('pagesize')) || 12;
  const per = Math.min(100, Math.max(1, perRaw));
  const total = list.length;
  const lastPage = Math.max(1, Math.ceil(total / per));
  const rows = list.slice((page - 1) * per, page * per);
  return {
    code: 1,
    msg: '查询成功',
    time: String(Math.floor(Date.now() / 1000)),
    data: { total, per_page: per, current_page: page, last_page: lastPage, data: rows },
  };
}

function fallbackApi(method, apiPath, reqUrl) {
  const p0 = apiPath.split('?')[0];
  const nowT = String(Math.floor(Date.now() / 1000));
  if (method !== 'GET') {
    return { status: 200, body: { code: 1, msg: '操作成功', time: nowT, data: null } };
  }
  const p = p0;
  if (p === '/xilumarket.product/lists') {
    try {
      return { status: 200, body: offlineProductList(reqUrl) };
    } catch (e) {
      logMiss('OFFLINE_FILTER_ERR ' + e.message);
      return { status: 200, body: emptyListResponse(p, reqUrl) };
    }
  }
  if (p === '/xilumarket.product/detail') {
    return { status: 200, body: { code: 0, msg: '商品不存在或已下架', time: nowT, data: null } };
  }
  return { status: 200, body: emptyListResponse(p, reqUrl) };
}

function sendJson(res, status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(text),
  });
  res.end(text);
}

/* ---------- 离线版本地模拟超级管理员账号 ---------- */
const OFFLINE_ADMIN = {
  account: 'admin',
  password: 'admin123456',
  token: 'mddj-offline-super-admin-2026',
};

function nowSeconds() { return String(Math.floor(Date.now() / 1000)); }

function offlineAdminUser() {
  return {
    id: 1,
    user_id: 1,
    uid: 10001,
    display_uid: '10001',
    token: OFFLINE_ADMIN.token,
    nickname: '超级管理员',
    username: 'admin',
    account: OFFLINE_ADMIN.account,
    mobile: '13800000000',
    avatar: '/uploads/20260818/5f12d75ea8807288a5b67325334a4af8.png',
    status: 1,
    is_admin: 1,
    is_super_admin: 1,
    role: 'super_admin',
    role_id: 1,
    role_text: '超级管理员',
    money: '999999.00',
    balance: '999999.00',
    commission_money: '888888.00',
    total_commission_money: '888888.00',
    freeze_money: '0.00',
    total_money: '999999.00',
    score: 999999,
    points: 999999,
    refresh_num: 999,
    is_vip: 1,
    vip_level: 10,
    vip: 10,
    is_shareholder: 1,
    is_self_operated: 1,
    is_self_operated_text: '平台超级管理员',
    realname_status: 1,
    auth_status: 1,
    idcard_status: 1,
    mobile_bind: 1,
    message_count: 0,
    unread_count: 0,
    createtime: 1767225600,
    createtime_text: '2026-01-01 00:00:00',
    logintime: 1797817000,
    logintime_text: '刚刚在线',
    is_online: 1,
    invite_code: 'ADMIN888',
  };
}

function offlineAdminAccount() {
  const u = offlineAdminUser();
  return {
    money: u.money,
    balance: u.balance,
    commission_money: u.commission_money,
    total_commission_money: u.total_commission_money,
    freeze_money: u.freeze_money,
    total_money: u.total_money,
    score: u.score,
    points: u.points,
    refresh_num: u.refresh_num,
    idcard_status: 1,
    realname_status: 1,
    auth_status: 1,
    is_vip: 1,
    vip_level: 10,
    is_shareholder: 1,
    coupon_num: 0,
    message_count: 0,
    unread_count: 0,
  };
}

function emptyPage(per = 10) {
  return { code: 1, msg: '', time: nowSeconds(), data: { total: 0, per_page: per, current_page: 1, last_page: 0, data: [] } };
}

function isOfflineAdmin(req) {
  const raw = String(req.headers['token'] || req.headers['siteauthtoken'] || req.headers['authorization'] || '').trim();
  const token = raw.replace(/^Bearer\s+/i, '');
  return token === OFFLINE_ADMIN.token;
}

function getOfflineUserByReq(req) {
  const raw = String(req.headers['token'] || req.headers['siteauthtoken'] || req.headers['authorization'] || '').trim();
  const token = raw.replace(/^Bearer\s+/i, '');
  if (!token || token === OFFLINE_ADMIN.token) return null;
  try { return adminServer.getUserByToken(token); } catch (e) { return null; }
}

function offlineUserUserinfo(u) {
  const money = Number(u.balance || 0).toFixed(2);
  return {
    id: u.id,
    user_id: u.id,
    nickname: u.nickname || ('用户' + String(u.mobile || '').slice(-4)),
    avatar: '',
    mobile: u.mobile || '',
    phone: u.mobile || '',
    account: u.mobile || u.username || '',
    token: u.token || '',
    money,
    balance: money,
    commission_money: '0.00',
    total_commission_money: '0.00',
    freeze_money: '0.00',
    total_money: money,
    score: 0,
    points: 0,
    refresh_num: 0,
    is_vip: 0,
    vip_level: 0,
    vip: 0,
    is_shareholder: 0,
    is_self_operated: 0,
    realname_status: 0,
    auth_status: 0,
    idcard_status: 0,
    mobile_bind: 1,
    message_count: 0,
    unread_count: 0,
    is_admin: 0,
    role: u.role || '普通用户',
    createtime: 1767225600,
    createtime_text: u.created_at || '2026-01-01 00:00:00',
    logintime_text: '刚刚在线',
    is_online: 1,
    invite_code: 'U' + String(u.id).padStart(5, '0'),
    offline_registered: 1,
  };
}

function offlineUserAccount(u) {
  const money = Number(u.balance || 0).toFixed(2);
  return {
    money,
    balance: money,
    commission_money: '0.00',
    total_commission_money: '0.00',
    freeze_money: '0.00',
    total_money: money,
    score: 0,
    points: 0,
    refresh_num: 0,
    idcard_status: 0,
    realname_status: 0,
    auth_status: 0,
    is_vip: 0,
    vip_level: 0,
    is_shareholder: 0,
    coupon_num: 0,
    message_count: 0,
    unread_count: 0,
  };
}

// 注册短信验证码：复用太空网络（tkwl）后端的阿里云短信服务
let _spaceSmsSender = null;
async function sendSmsViaSpaceNetwork(phone, code) {
  const envPath = '/www/wwwroot/s.pbhysh.com/backend/.env';
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && /^ALIBABA_CLOUD_/.test(m[1]) && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
    }
  }
  if (!_spaceSmsSender) {
    const mod = await import('file:///www/wwwroot/s.pbhysh.com/backend/src/services/sms.js');
    _spaceSmsSender = mod.sendSmsCode;
  }
  return _spaceSmsSender(phone, code);
}

function offlineAdminApi(req, method, apiPath, body) {
  const p = apiPath.split('?')[0];

  // 登录：离线版不校验验证码，账号密码正确即返回本地管理员
  if (method === 'POST' && (p === '/xilumarket.user/login' || p === '/xilumarket.user/mobilelogin')) {
    const b = body && typeof body === 'object' ? body : {};
    const account = String(b.account || b.mobile || b.username || '').trim();
    const password = String(b.password || b.code || '').trim();
    const accountOk = account === OFFLINE_ADMIN.account || account === '13800000000' || account === 'admin@mddjclub.com';
    const passwordOk = p === '/xilumarket.user/mobilelogin' ? (password === OFFLINE_ADMIN.password || password === '123456') : password === OFFLINE_ADMIN.password;
    if (accountOk && passwordOk) {
      return { code: 1, msg: '登录成功', time: nowSeconds(), data: { userinfo: offlineAdminUser() } };
    }
    if (p === '/xilumarket.user/mobilelogin') {
      // 普通用户短信验证码登录
      const mobile = String(b.mobile || b.account || '').trim();
      const code = String(b.code || '').trim();
      if (/^1[3-9]\d{9}$/.test(mobile) && /^\d{6}$/.test(code)) {
        const cr = adminServer.consumeSmsCode(mobile, code);
        if (!cr.ok) return { code: 0, msg: cr.msg, time: nowSeconds(), data: null };
        const u = adminServer.findUserByPhone(mobile);
        if (!u) return { code: 0, msg: '该手机号尚未注册，请先注册', time: nowSeconds(), data: null };
        const saved = adminServer.ensureUserToken(u);
        return { code: 1, msg: '登录成功', time: nowSeconds(), data: { userinfo: offlineUserUserinfo(saved) } };
      }
      return { code: 0, msg: '验证码错误或已过期，请重新获取', time: nowSeconds(), data: null };
    }
    // 普通用户账号密码登录（手机号注册的账号）
    const regUser = adminServer.loginUser(account, password);
    if (regUser) {
      return { code: 1, msg: '登录成功', time: nowSeconds(), data: { userinfo: offlineUserUserinfo(regUser) } };
    }
    return { code: 0, msg: '账号或密码错误，请检查手机号/账号与密码', time: nowSeconds(), data: null };
  }

  const tokenUser = getOfflineUserByReq(req);
  if (tokenUser && !isOfflineAdmin(req)) {
    if (method === 'GET' && (p === '/xilumarket.user/info' || p === '/xilumarket.user/profile')) {
      return { code: 1, msg: '', time: nowSeconds(), data: offlineUserUserinfo(tokenUser) };
    }
    if (method === 'GET' && p === '/xilumarket.user/account') {
      return { code: 1, msg: '', time: nowSeconds(), data: offlineUserAccount(tokenUser) };
    }
    if (method === 'GET' && p === '/xilumarket.engagement/overview') {
      return { code: 1, msg: '', time: nowSeconds(), data: { signed_in: false, sign_in_days: 0, points: 0, lottery_chances: 0 } };
    }
  }

  if (!isOfflineAdmin(req)) return null;

  if (method === 'GET') {
    if (p === '/xilumarket.user/info' || p === '/xilumarket.user/profile') {
      return { code: 1, msg: '', time: nowSeconds(), data: offlineAdminUser() };
    }
    if (p === '/xilumarket.user/account') {
      return { code: 1, msg: '', time: nowSeconds(), data: offlineAdminAccount() };
    }
    if (p === '/xilumarket.user/my_income') {
      return { code: 1, msg: '', time: nowSeconds(), data: { money: 999999, commission_money: 888888, balance: 999999, enough: true } };
    }
    if (p === '/xilumarket.user/my_auth') {
      return { code: 1, msg: '', time: nowSeconds(), data: { idcard_status: 1, status: 1, realname_status: 1, real_name: '超级管理员', idcard: '110101199001011234', mobile: '13800000000' } };
    }
    if (p === '/xilumarket.user/display_uid_vip_info') {
      return { code: 1, msg: '', time: nowSeconds(), data: { vip_level: 10, vip_name: '黑金', is_vip: 1, display_uid: '10001' } };
    }
    if (p === '/xilumarket.user/wework_status') {
      return { code: 1, msg: '', time: nowSeconds(), data: { bound: 0, status: 0 } };
    }
    if (p === '/xilumarket.engagement/overview') {
      return { code: 1, msg: '', time: nowSeconds(), data: { signed_in: true, sign_in_days: 1, points: 999999, lottery_chances: adminServer.getLotteryChances() } };
    }
    const listPages = [
      '/xilumarket.user/myteam', '/xilumarket.user/commission_money_list', '/xilumarket.user/money_list',
      '/xilumarket.user/freeze_commission_list', '/xilumarket.user/lottery_log_list', '/xilumarket.user/refresh_log_list',
      '/xilumarket.coupon/my', '/xilumarket.coupon/available', '/xilumarket.coupon/available_withdraw',
      '/xilumarket.coupon/available_assured_listing', '/xilumarket.order/lists', '/xilumarket.order/sale_lists',
      '/xilumarket.order/csr_orders', '/xilumarket.message/system_list', '/xilumarket.message/interaction_list',
      '/xilumarket.appeal/lists', '/xilumarket.product/user_collection', '/xilumarket.product/mylists',
      '/xilumarket.forum/user_collection', '/xilumarket.forum/user_fans', '/xilumarket.forum/user_focus',
      '/xilumarket.dai/my_orders', '/xilumarket.dai/entry_records', '/xilumarket.dai/entry_exam_mine',
    ];
    if (listPages.includes(p)) return emptyPage();
  }

  if (method === 'POST') {
    if (p === '/xilumarket.engagement/sign_in' || p === '/xilumarket.user/updateUser' || p === '/xilumarket.message/set_read') {
      return { code: 1, msg: '操作成功', time: nowSeconds(), data: null };
    }
  }
  return null;
}

// 主站接口覆盖：后台的站点设置、轮播图修改后即时反映到离线主站
function mainSiteOverride(apiPath) {
  const p = apiPath.split('?')[0];
  if (p === '/xilumarket.offline/site_meta') {
    const s = adminServer.getSettings();
    return { code: 1, msg: '', time: nowSeconds(), data: { site_title: s.site_title || '', site_description: s.site_description || '', service_title:s.service_title||'', footer: require('./footer-settings').view(s) } };
  }
  if (p === '/xilumarket.banner/banners') {
    const banners = adminServer.getEnabledBanners().map(b => ({
      id: b.id,
      minapp_url: b.link || '',
      thumb_image: b.image,
    }));
    return { code: 1, msg: '查询成功', time: nowSeconds(), data: banners };
  }
  if (p === '/xilumarket.common/init_config') {
    const cf = cacheFile(apiPath, 'GET', null);
    if (fs.existsSync(cf)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(cf, 'utf8'));
        const s = adminServer.getSettings();
        if (parsed && parsed.data && parsed.data.config) {
          const c = parsed.data.config;
          const keys = ['logo', 'night_logo', 'pc_logo', 'customer_service', 'customer_service_wechat', 'service_hours', 'service_qrcode', 'fighter_group_qrcode', 'collision_trade_qrcode_day', 'collision_trade_qrcode_night', 'store_player_deposit_qrcode_day', 'store_player_deposit_qrcode_night', 'purchase_account_fee', 'top_scroll_notices'];
          keys.forEach(k => { if (s[k] !== undefined) c[k] = s[k]; });
        }
        return parsed;
      } catch (e) {}
    }
  }
  // 离线版模拟发布：补全发布页/协议/导入等缺失接口
  if (p === '/xilumarket.singlepage/config_page') {
    const field = new URL(apiPath, 'http://local.invalid').searchParams.get('field') || '';
    const names = { seller_transaction: '号主（分享方）交易协议', buyer_transaction: '打手（使用方）交易协议', goods_rule: '发布协议', user_service: '服务协议' };
    const contents = {
      seller_transaction: `<h3>一、协议主体与适用范围</h3>
<p>本协议由账号出租方（分享方，以下简称“号主”）与东来网络平台共同订立，适用于号主在本平台发布、出租游戏账号的全部行为。</p>
<h3>二、号主权利与义务</h3>
<p>1. 号主应保证对发布的账号拥有合法使用权，如实填写账号等级、装备、库存、租赁价格、押金及登录方式等信息，不得发布虚假、夸大或误导性内容。</p>
<p>2. 号主应按约定配合承租方完成上号、验号及交接，提供真实有效的登录凭证；租赁期间不得擅自修改密码、顶号、找回账号或干扰承租方正常使用。</p>
<p>3. 号主应遵守平台交易规则，按照平台公示的结算规则收取租金；因号主原因造成订单无法正常履行的，平台有权取消订单并追究相应责任。</p>
<p>4. 号主发布账号即表示同意平台对账号信息进行审核，平台有权对违规或存在交易风险的账号进行下架处理。</p>
<h3>三、违约与争议处理</h3>
<p>号主违反本协议导致承租方或平台损失的，应依法承担赔偿责任；双方发生争议的，可申请平台客服介入处理，协商不成的可依法向有管辖权的人民法院提起诉讼。</p>`,
      goods_rule: `<h3>一、发布规范</h3>
<p>发布者应如实填写账号信息，包括游戏名称、账号等级、纯币数量、流动数量、保险体力负重、AWM子弹数量、刀皮及其他装备信息，发布内容须真实、准确、完整。</p>
<h3>二、禁止发布的内容</h3>
<p>严禁发布虚假信息、盗号账号、诈骗信息、违法违规内容以及与平台交易无关的信息。</p>
<h3>三、价格与审核</h3>
<p>发布者应合理设置租金、押金及租赁期限，平台有权对发布内容进行审核；对不符合平台规范的发布内容，平台有权要求修改或直接下架处理。</p>
<h3>四、责任承担</h3>
<p>因发布虚假信息或违反平台规则造成其他用户损失或平台损失的，发布者应承担相应法律责任。</p>`,
      buyer_transaction: `<h3>一、协议主体与适用范围</h3>
<p>本协议由账号使用方（打手/承租方，以下简称“承租方”）与东来网络平台共同订立，适用于承租方在本平台租赁、使用游戏账号的全部行为。</p>
<h3>二、承租方权利与义务</h3>
<p>1. 承租方应按照订单约定的时间、用途使用账号，爱护账号内角色、装备、道具及资产，不得删号、毁号、恶意消耗资源或私自转移账号财产。</p>
<p>2. 承租方不得利用租赁账号从事外挂、作弊、诈骗、传播违法信息或其他违反游戏规则及法律法规的行为，不得将账号转租、出借给第三方。</p>
<p>3. 承租方应妥善保管登录凭证，使用完毕及时下线；因承租方保管不善或违规操作造成账号封禁、被盗或损失的，应承担赔偿责任。</p>
<p>4. 租赁期满后承租方应按约定及时归还账号，超过约定时间未归还的，平台有权按照订单规则处理。</p>
<h3>三、免责与争议处理</h3>
<p>因游戏官方处罚、网络故障等不可归责于平台的原因造成的损失，平台不承担直接责任；如发生纠纷，可向平台客服申请介入协调。</p>`,
      user_service: `<h3>一、服务内容</h3>
<p>东来网络为用户提供游戏账号发布、租赁交易撮合、订单管理及在线客服等服务。用户使用平台服务即视为同意本协议。</p>
<h3>二、账号与实名</h3>
<p>用户应使用真实有效的手机号注册并按平台要求完成实名认证，妥善保管账号、密码及验证码，不得出租、出借或转让账号。</p>
<h3>三、用户行为规范</h3>
<p>用户在使用平台过程中不得从事任何违法违规行为，不得发布虚假信息、恶意刷单、恶意退款、攻击平台系统或损害其他用户合法权益。</p>
<h3>四、隐私与安全</h3>
<p>平台仅在提供服务和保障交易安全所必需的范围内收集和使用用户信息，并采取合理措施保护用户信息安全。</p>
<h3>五、协议变更与争议处理</h3>
<p>平台有权根据业务需要调整服务内容和协议条款，用户继续使用平台服务即视为接受调整内容；发生争议时，双方应友好协商解决。</p>`,
    };
    return { code: 1, msg: '', time: nowSeconds(), data: { name: names[field] || '平台协议', content: contents[field] || '<p>请遵守东来网络平台交易规则。</p>' } };
  }
  if (p === '/xilumarket.config/config') {
    const tryFiles = [cacheFile(apiPath, 'GET', null), cacheFile('/xilumarket.config/config', 'GET', null)];
    for (const cf of tryFiles) {
      if (fs.existsSync(cf)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(cf, 'utf8'));
          if (parsed && parsed.data) return parsed;
        } catch (e) {}
      }
    }
    return { code: 1, msg: '', time: nowSeconds(), data: { apply: { apply_status: '1', apply_rate: '1.5', apply_small_money: '10', apply_large_money: '2000.00', apply_daily_num: '5', apply_rule: '1.单笔最高提现2000元，单笔最低提现10元。\n2.提现收取1.5%手续费\n3.银行卡提现24小时内到账，支付宝72小时内到账。\n4.在平台注册满24小时后可申请提现。' } } };
  }
  if (p === '/xilumarket.game_account_import/import_options') {
    return { code: 1, msg: '', time: nowSeconds(), data: { qq: false, wechat: false } };
  }
  if (p === '/xilumarket.dai/entry_config') {
    return { code: 1, msg: '', time: nowSeconds(), data: {} };
  }
  if (p === '/xilumarket.engagement/lottery_win_broadcast') {
    return { code: 1, msg: '', time: nowSeconds(), data: { list: adminServer.getLotteryWins().slice(0, 40) } };
  }
  return null;
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function serveIndexHtml(res) {
  const indexPath = path.join(ROOT, 'index.html');
  let html;
  try { html = fs.readFileSync(indexPath, 'utf8'); } catch (e) { res.writeHead(404); return res.end('index.html missing'); }
  try {
    const s = adminServer.getSettings();
    if (s.site_title) html = html.replace(/<title>[\s\S]*?<\/title>/i, '<title>' + escapeHtml(s.site_title) + '</title>');
    if (s.site_description) {
      const desc = escapeHtml(s.site_description);
      if (/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i.test(html)) {
        html = html.replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, '<meta name="description" content="' + desc + '">');
      } else {
        html = html.replace(/<\/head>/i, '<meta name="description" content="' + desc + '">\n</head>');
      }
    }
  } catch (e) {}
  const buf = Buffer.from(html, 'utf8');
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store, no-cache, must-revalidate',
  });
  res.end(buf);
}

function handleApi(req, res, pathname, search) {
  const apiPath = pathname.replace(/^\/api/, '') + search;
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' });
    return res.end();
  }
  const respond = (method, body) => {
    const p0 = apiPath.split('?')[0];
    // 真实业务接口（注册登录 / 发布 / 下单 / 支付 / 钱包 / 消息等）
    try {
      const realResult = shopApi.handleApi(req, method, apiPath, body);
      if (realResult) return sendJson(res, 200, rewriteStrings(realResult));
    } catch (e) {
      logMiss('SHOP_API_ERR ' + apiPath + ' ' + ((e && e.stack) || e));
      return sendJson(res, 200, { code: 0, msg: '服务器处理失败：' + ((e && e.message) || e), time: nowSeconds(), data: null });
    }
    // 商品列表 / 详情只使用真实发布的账号数据，不再读取旧快照缓存
    if (method === 'GET' && p0 === '/xilumarket.product/lists') {
      return sendJson(res, 200, rewriteStrings(offlineProductList(req.url)));
    }
    if (method === 'GET' && p0 === '/xilumarket.product/detail') {
      return sendJson(res, 200, { code: 0, msg: '商品不存在或已下架', time: nowSeconds(), data: null });
    }
    // 离线版模拟发布出租：提交保存到本地后台账号列表
    if (method === 'POST' && p0 === '/xilumarket.product/add') {
      if (!isOfflineAdmin(req)) {
        return sendJson(res, 200, { code: 0, msg: '请先登录（离线版超级管理员）再发布', time: nowSeconds(), data: null });
      }
      try {
        const acc = adminServer.addPublishedAccount(body);
        return sendJson(res, 200, { code: 1, msg: '发布成功，等待审核', time: nowSeconds(), data: { id: acc.id, product_id: acc.id, listing_fee_paid: 0 } });
      } catch (e) {
        logMiss('PUBLISH_ERR ' + e.message);
        return sendJson(res, 200, { code: 0, msg: '发布失败：' + e.message, time: nowSeconds(), data: null });
      }
    }
    if (method === 'POST' && p0 === '/xilumarket.product/autoprice') {
      return sendJson(res, 200, { code: 0, msg: '离线版不自动定价，请手动填写租金', time: nowSeconds(), data: null });
    }
    if (method === 'POST' && p0 === '/xilumarket.product/del') {
      const b = body && typeof body === 'object' ? body : {};
      const rawId = b.id || b.product_id || (Array.isArray(b.product_id_list) ? b.product_id_list[0] : 0);
      const id = Number(rawId || 0);
      if (id) adminServer.removePublishedAccount(id);
      return sendJson(res, 200, { code: 1, msg: '操作成功', time: nowSeconds(), data: null });
    }
    if (method === 'POST' && (p0 === '/xilumarket.product/multi_status' || p0 === '/xilumarket.product/change_price' || p0 === '/xilumarket.product/refresh_product')) {
      return sendJson(res, 200, { code: 1, msg: '操作成功', time: nowSeconds(), data: null });
    }
    // 离线版模拟幸运抽奖
    if (method === 'POST' && p0 === '/xilumarket.engagement/lottery_draw') {
      if (!isOfflineAdmin(req)) {
        return sendJson(res, 200, { code: 0, msg: '请先登录（离线版超级管理员）再抽奖', time: nowSeconds(), data: null });
      }
      let prizes = [];
      try {
        const parsed = JSON.parse(fs.readFileSync(cacheFile('/xilumarket.engagement/lottery_prizes', 'GET', null), 'utf8'));
        prizes = (parsed && parsed.data && Array.isArray(parsed.data.list)) ? parsed.data.list : [];
      } catch (e) {}
      if (!prizes.length) {
        return sendJson(res, 200, { code: 0, msg: '奖品数据缺失', time: nowSeconds(), data: null });
      }
      const weighted = prizes.map(x => {
        const t = String(x.prize_type || '');
        const w = t === 'none' ? 45 : t === 'coupon' ? 18 : t === 'virtual' ? 12 : t === 'physical' ? 6 : 8;
        return { p: x, w };
      });
      const total = weighted.reduce((s, x) => s + x.w, 0);
      let r = Math.random() * total;
      let picked = weighted[0].p;
      for (const x of weighted) { r -= x.w; if (r <= 0) { picked = x.p; break; } }
      const dr = adminServer.lotteryDraw(picked);
      if (!dr.ok) {
        return sendJson(res, 200, { code: 0, msg: '抽奖次数已用完', time: nowSeconds(), data: null });
      }
      return sendJson(res, 200, { code: 1, msg: '抽奖成功', time: nowSeconds(), data: { prize: picked, lottery_chances: dr.chances } });
    }
    // 离线版模拟每日签到
    if (method === 'POST' && p0 === '/xilumarket.engagement/sign_in') {
      if (!isOfflineAdmin(req)) {
        return sendJson(res, 200, { code: 0, msg: '请先登录（离线版超级管理员）再签到', time: nowSeconds(), data: null });
      }
      return sendJson(res, 200, { code: 1, msg: '签到成功', time: nowSeconds(), data: { signed_in: true, sign_in_days: 1, points: 999999, lottery_chances: adminServer.getLotteryChances() } });
    }
    // 注册短信验证码：接入太空网络（tkwl）的阿里云短信接口
    if (method === 'POST' && p0 === '/sms/send') {
      (async () => {
        try {
          const b = body && typeof body === 'object' ? body : {};
          const mobile = String(b.mobile || '').trim();
          if (!/^1[3-9]\d{9}$/.test(mobile)) return sendJson(res, 200, { code: 0, msg: '请输入正确的手机号', time: nowSeconds(), data: null });
          if (adminServer.findUserByPhone(mobile)) return sendJson(res, 200, { code: 0, msg: '该手机号已注册，请直接登录', time: nowSeconds(), data: null });
          const rate = adminServer.checkSmsRate(mobile);
          if (!rate.ok) return sendJson(res, 200, { code: 0, msg: rate.msg, time: nowSeconds(), data: null });
          const code = String(Math.floor(100000 + Math.random() * 900000));
          await sendSmsViaSpaceNetwork(mobile, code);
          adminServer.saveSmsCode(mobile, code);
          return sendJson(res, 200, { code: 1, msg: '验证码已发送，5 分钟内有效', time: nowSeconds(), data: null });
        } catch (e) {
          logMiss('SMS_SEND_ERR ' + ((e && e.message) || e));
          return sendJson(res, 200, { code: 0, msg: '短信发送失败：' + ((e && e.message) || '未知错误'), time: nowSeconds(), data: null });
        }
      })();
      return;
    }
    // 注册（校验短信验证码，保存到离线本地用户）
    if (method === 'POST' && p0 === '/xilumarket.user/register') {
      const b = body && typeof body === 'object' ? body : {};
      const mobile = String(b.mobile || '').trim();
      const password = String(b.password || '');
      const code = String(b.code || '').trim();
      if (!/^1[3-9]\d{9}$/.test(mobile)) return sendJson(res, 200, { code: 0, msg: '请输入正确的手机号', time: nowSeconds(), data: null });
      if (password.length < 6) return sendJson(res, 200, { code: 0, msg: '密码至少 6 位', time: nowSeconds(), data: null });
      if (!/^\d{6}$/.test(code)) return sendJson(res, 200, { code: 0, msg: '请输入 6 位短信验证码', time: nowSeconds(), data: null });
      if (adminServer.findUserByPhone(mobile)) return sendJson(res, 200, { code: 0, msg: '该手机号已注册，请直接登录', time: nowSeconds(), data: null });
      const cr = adminServer.consumeSmsCode(mobile, code);
      if (!cr.ok) return sendJson(res, 200, { code: 0, msg: cr.msg, time: nowSeconds(), data: null });
      const u = adminServer.registerUser({ mobile, password });
      return sendJson(res, 200, { code: 1, msg: '注册成功，请登录', time: nowSeconds(), data: { userinfo: offlineUserUserinfo(u) } });
    }
    const siteResult = mainSiteOverride(apiPath);
    if (siteResult) return sendJson(res, 200, rewriteStrings(siteResult));
    const adminResult = offlineAdminApi(req, method, apiPath, body);
    if (adminResult) return sendJson(res, 200, rewriteStrings(adminResult));
    // 旧缓存仅用于静态内容兜底：401 快照、离线版错误文案一律不再返回给前端
    const authToken = String(req.headers['token'] || req.headers['siteauthtoken'] || req.headers['authorization'] || '').trim().replace(/^Bearer\s+/i, '');
    const authenticated = isOfflineAdmin(req) || !!getOfflineUserByReq(req) || !!(authToken && store.userByToken(authToken));
    const keyFile = cacheFile(apiPath, method, body);
    if (fs.existsSync(keyFile)) {
      try {
        const raw = fs.readFileSync(keyFile, 'utf8');
        const parsed = JSON.parse(raw);
        const badMsg = parsed && typeof parsed.msg === 'string' && /离线版|暂未缓存|暂未开放/.test(parsed.msg);
        if (!(parsed && Number(parsed.code) === 401 && parsed.data == null) && !badMsg) {
          return sendJson(res, 200, rewriteStrings(parsed));
        }
      } catch (e) {
        logMiss('CACHE_READ_ERR ' + apiPath + ' ' + e.message);
      }
    }
    logMiss(method + ' MISS ' + apiPath + (body ? ' BODY ' + JSON.stringify(body) : ''));
    const fb = fallbackApi(method, apiPath, req.url);
    return sendJson(res, fb.status, rewriteStrings(fb.body));
  };

  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 1e6) req.destroy(); });
    req.on('end', () => {
      let body = null;
      try { body = raw ? JSON.parse(raw) : null; } catch (e) { body = raw || null; }
      respond(req.method, body);
    });
    return;
  }
  return respond(req.method, null);
}

function serveFile(res, filePath, extraHeaders) {
  let stat;
  try { stat = fs.statSync(filePath); } catch (e) { return false; }
  if (!stat.isFile()) return false;
  let ext = path.extname(filePath).toLowerCase();
  let type = MIME[ext] || 'application/octet-stream';
  if (ext === '.webp') type = 'image/webp';
  const noCache = ['.html', '.js', '.mjs', '.css', '.json'].includes(ext);
  const headers = {
    'Content-Type': type,
    'Content-Length': stat.size,
    'Cache-Control': noCache ? 'no-store, no-cache, must-revalidate' : 'public, max-age=2592000',
    ...(extraHeaders || {}),
  };
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
  return true;
}

function safeJoin(base, rel) {
  const p = path.normalize(path.join(base, rel));
  if (!p.startsWith(base)) return null;
  return p;
}

function detectImageExt(buf) {
  if (buf && buf.length > 12) {
    if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'jpg';
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return 'png';
    if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'webp';
    if (buf.slice(0, 3).toString() === 'GIF') return 'gif';
  }
  return '';
}
function handleCommonUpload(req, res, opts) {
  const opt = opts || {};
  const chunks = []; let size = 0; let aborted = false;
  req.on('data', (c) => {
    size += c.length;
    if (size > 12 * 1024 * 1024) { aborted = true; try { req.destroy(); } catch (e) {} return; }
    chunks.push(c);
  });
  req.on('end', () => {
    if (aborted) return;
    try {
      const buf = Buffer.concat(chunks);
      const ct = String(req.headers['content-type'] || '');
      const m = ct.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
      if (!m) return sendJson(res, 200, { code: 0, msg: '上传格式不正确', time: nowSeconds(), data: null });
      const bBuf = Buffer.from('--' + (m[1] || m[2]).trim());
      let idx = buf.indexOf(bBuf);
      let fileBuf = null; let fileExt = '';
      while (idx >= 0) {
        const start = idx + bBuf.length;
        if (buf.slice(start, start + 2).toString() === '--') break;
        const next = buf.indexOf(bBuf, start);
        if (next < 0) break;
        const part = buf.slice(start, next);
        const headEnd = part.indexOf('\r\n\r\n');
        if (headEnd > 0) {
          const head = part.slice(0, headEnd).toString('utf8');
          let body = part.slice(headEnd + 4);
          if (body.slice(-2).toString() === '\r\n') body = body.slice(0, -2);
          if (/filename="/i.test(head)) { fileBuf = body; fileExt = detectImageExt(body); break; }
        }
        idx = next;
      }
      if (!fileBuf || !fileBuf.length) return sendJson(res, 200, { code: 0, msg: '未收到图片文件', time: nowSeconds(), data: null });
      if (!fileExt) return sendJson(res, 200, { code: 0, msg: '仅支持 JPG / PNG / WebP / GIF 图片', time: nowSeconds(), data: null });
      if (fileBuf.length > 8 * 1024 * 1024) return sendJson(res, 200, { code: 0, msg: '图片不能超过 8MB', time: nowSeconds(), data: null });
      const d = new Date(); const p = (n) => String(n).padStart(2, '0');
      const dirRel = 'uploads/' + (opt.subdir ? opt.subdir + '/' : '') + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate());
      const dirAbs = path.join(OSS_DIR, dirRel);
      fs.mkdirSync(dirAbs, { recursive: true });
      const name = crypto.createHash('sha1').update(fileBuf).digest('hex').slice(0, 16) + '_' + Date.now().toString(36) + '.' + fileExt;
      fs.writeFileSync(path.join(dirAbs, name), fileBuf);
      let url = '/' + dirRel + '/' + name;
      if (opt.absolute) {
        const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim() || 'http';
        const host = String(req.headers['host'] || '127.0.0.1');
        url = proto + '://' + host + url;
      }
      return sendJson(res, 200, { code: 1, msg: '上传成功', time: nowSeconds(), data: { url, fullurl: url, full_url: url, filename: name, size: fileBuf.length } });
    } catch (e) {
      logMiss('UPLOAD_ERR ' + ((e && e.message) || e));
      return sendJson(res, 200, { code: 0, msg: '上传失败', time: nowSeconds(), data: null });
    }
  });
  req.on('error', () => {});
}

const server = http.createServer((req, res) => {
  let u;
  try { u = new URL(req.url, 'http://127.0.0.1'); } catch (e) { res.writeHead(400); return res.end('bad request'); }
  const pathname = decodeURIComponent(u.pathname);
  const search = u.search || '';

  if ((pathname === '/api/common/upload' || pathname === '/common/upload') && req.method === 'POST') {
    return handleCommonUpload(req, res);
  }

  // 站内聊天（IM）初始化与上传接口
  if (pathname.startsWith('/offline-mock/addons/fastim/') || pathname.startsWith('/api/addons/fastim/')) {
    if (pathname === '/offline-mock/addons/fastim/index/upload' || pathname === '/api/addons/fastim/index/upload') {
      if (req.method === 'POST') return handleCommonUpload(req, res, { subdir: 'fastim', absolute: true });
      return sendJson(res, 200, { code: 0, msg: 'method not allowed', data: null });
    }
    if (req.method === 'GET') {
      const out = imHub.handleHttp(pathname, search, req);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(rewriteStrings(out)));
    }
    return sendJson(res, 200, { code: 0, msg: 'method not allowed', data: null });
  }

  if (pathname === '/default-images/current' && req.method === 'GET') {
    const def = store.getDefaultMediaImage('account');
    if (!def) { res.writeHead(404); return res.end('Not Found'); }
    res.writeHead(302, { Location: '/default-images/' + def.id, 'Cache-Control': 'no-store' });
    return res.end();
  }
  if (pathname.startsWith('/default-images/') && req.method === 'GET') {
    const id = Number((pathname.split('/')[2] || '').replace(/[^\d]/g, '')) || 0;
    const img = id ? store.getMediaImage(id, true) : null;
    if (!img || !img.data) { res.writeHead(404); return res.end('Not Found'); }
    const buf = Buffer.from(img.data, 'base64');
    res.writeHead(200, {
      'Content-Type': img.mime || 'image/png',
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=86400',
    });
    return res.end(buf);
  }

  if (pathname === '/api' || pathname.startsWith('/api/')) {
    return handleApi(req, res, pathname, search);
  }

  if (pathname === '/admin-api' || pathname.startsWith('/admin-api/')) {
    return adminServer.handle(req, res, pathname, search).catch((e) => {
      logMiss('ADMIN_API_ERR ' + e.message);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ code: 500, msg: '服务器内部错误：' + e.message, data: null }));
    });
  }

  if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin.html') {
    if (serveFile(res, path.join(ROOT, 'admin.html'))) return;
  }

  if (pathname.startsWith('/offline-mock/')) {
    return sendJson(res, 200, { code: 0, msg: '离线版不可用', time: String(Math.floor(Date.now() / 1000)), data: null });
  }

  if (pathname === '/__offline_ping') {
    return sendJson(res, 200, { ok: true, app: 'mddj-offline', version: 3 });
  }

  // 实名认证（人脸核身链接）页面
  if (pathname === '/realname-verify') {
    let token = '';
    try { token = new URL(req.url, 'http://127.0.0.1').searchParams.get('token') || ''; } catch (e) {}
    const rec = shopApi.getRealnameRecord(token);
    if (rec) rec.token = token;
    const html = renderRealnameVerify(rec, adminServer.getSettings());
    const buf = Buffer.from(html, 'utf8');
    res.writeHead(rec ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-store' });
    return res.end(buf);
  }

  // 线下收款（微信/支付宝）人工确认页面
  if (pathname === '/pay-manual') {
    let o = null;
    try {
      const no = new URL(req.url, 'http://127.0.0.1').searchParams.get('order_no') || '';
      if (no) o = store.raw.get('SELECT * FROM orders WHERE order_no=?', no);
    } catch (e) {}
    const html = renderPayManual(o, adminServer.getSettings());
    const buf = Buffer.from(html, 'utf8');
    res.writeHead(o ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-store' });
    return res.end(buf);
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405); return res.end('method not allowed');
  }

  // 后台后台上传的图片（支持浏览器优先返回压缩后的 .webp 副本）
  if (pathname.startsWith('/admin-uploads/')) {
    const rel = pathname.slice('/admin-uploads/'.length);
    const baseDir = path.join(ROOT, 'admin_uploads');
    if (/webp/i.test(String(req.headers['accept'] || ''))) {
      const webpFp = safeJoin(baseDir, rel + '.webp');
      if (webpFp && fs.existsSync(webpFp) && fs.statSync(webpFp).isFile() && serveFile(res, webpFp)) return;
    }
    const fp = safeJoin(baseDir, rel);
    if (fp && fs.existsSync(fp) && fs.statSync(fp).isFile() && serveFile(res, fp)) return;
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not Found');
  }

  // 图片：优先返回压缩后的 .webp 副本（文件名保持原 URL 不变）
  let ossRel = null;
  let ossBase = OSS_DIR;
  if (pathname.startsWith('/oss/')) ossRel = pathname.slice('/oss/'.length);
  else if (pathname.startsWith('/oss_lease123/')) { ossBase = path.join(ROOT, 'oss_lease123'); ossRel = pathname.slice('/oss_lease123/'.length); }
  else if (pathname.startsWith('/ext/')) { ossBase = path.join(ROOT, 'ext'); ossRel = pathname.slice('/ext/'.length); }
  else if (pathname.startsWith('/uploads/')) ossRel = pathname.slice(1);
  if (ossRel) {
    const webpPath = safeJoin(ossBase, ossRel + '.webp');
    if (webpPath && serveFile(res, webpPath)) return;
    const origPath = safeJoin(ossBase, ossRel);
    if (origPath && serveFile(res, origPath)) return;
    logMiss('IMAGE MISS ' + pathname);
    // 返回 1x1 透明占位图，避免页面报错
    const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
    res.writeHead(200, { 'Content-Type': 'image/gif', 'Content-Length': gif.length, 'Cache-Control': 'no-store' });
    return res.end(gif);
  }

  // 静态文件
  if (pathname !== '/') {
    const rel = pathname.replace(/^\/+/, '');
    const filePath = safeJoin(ROOT, rel);
    if(filePath && path.basename(filePath)==='footer-settings.js'){res.writeHead(404);return res.end()}
    if (filePath && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      if (serveFile(res, filePath)) return;
    }
    // 带扩展名但不存在 -> 404
    if (path.extname(pathname)) {
      logMiss('STATIC MISS ' + pathname);
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
  }

  // SPA 路由回退到 index.html（动态应用后台站点标题与描述）
  serveIndexHtml(res);
});

server.on('upgrade', (req, socket) => {
  try {
    if (String(req.url || '').indexOf('/ws-im') === 0) {
      imHub.handleUpgrade(req, socket);
    } else {
      socket.destroy();
    }
  } catch (e) {
    try { socket.destroy(); } catch (e2) {}
  }
});

function start(port, attempt) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && attempt < 20) {
      start(port + 1, attempt + 1);
    } else {
      console.error('启动失败：', err.message);
      process.exit(1);
    }
  });
  server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${port}/`;
    console.log('==============================================');
    console.log('  东来网络离线版 已启动');
    console.log('  访问地址: ' + url);
    console.log('  关闭本窗口即可停止离线服务');
    console.log('==============================================');
    try { fs.writeFileSync(LOG_FILE, '[' + new Date().toISOString() + '] started ' + url + '\n'); } catch (e) {}
    if (!process.argv.includes('--no-open')) {
      if (process.platform === 'win32') {
        exec(`start "" "${url}"`, { shell: 'cmd.exe' });
      } else if (process.platform === 'darwin') {
        exec(`open "${url}"`);
      } else {
        exec(`xdg-open "${url}"`);
      }
    }
  });
}

start(Number(process.env.OFFLINE_PORT) || 8901, 0);
