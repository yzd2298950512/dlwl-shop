const footer=require('./footer-settings');
/* 东来网络离线版 · 本地管理后台接口（用户 / 订单 / 概览） */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ADMIN_TOKEN = 'mddj-offline-admin-panel-2026';
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123456';
const ADMIN_MOBILE = process.env.ADMIN_MOBILE || '13800000000';

function nowStr(d) {
  const t = d || new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}`;
}
function dateOnly(d) {
  return nowStr(d).slice(0, 10);
}
function parseTime(s) {
  if (!s) return 0;
  const t = new Date(String(s).replace(/-/g, '/')).getTime();
  return Number.isFinite(t) ? t : 0;
}

function defaultSettings() {
  return {
    brand_name: '东来网络',
    site_title: '东来网络 - 专业游戏账号租赁平台',
    site_description: '国内专业的游戏账号租赁平台，提供安全、便捷、低价的一站式租号服务。',
    logo: '/webStatic/donglai-day.png',
    night_logo: '/webStatic/donglai-night.png',
    pc_logo: '',
    customer_service: '',
    customer_service_wechat: '',
    service_hours: '9:00-24:00',
    service_qrcode: '',
    fighter_group_qrcode: '/oss/uploads/20260921/06ff1082c8097236c00536c6b5905ccc.png',
    collision_trade_qrcode_day: '/oss/uploads/20261219/bdb52eff2f6c91eb094f4443ef40f1ee.png',
    collision_trade_qrcode_night: '/oss/uploads/20261007/350bf2b5d556a9118d593619c1647cb5.png',
    store_player_deposit_qrcode_day: '/oss/uploads/20261207/8765f9d69191367b234291d959802d67.png',
    store_player_deposit_qrcode_night: '/oss/uploads/20261207/aef61a4d5f5adbd0db7d06b79300f2c3.png',
    purchase_account_fee: '',
    top_scroll_notices: [],
  };
}
function defaultBanners() {
  return [
    {
      id: 1,
      title: '东来开放撞车业务了',
      image: '/admin-uploads/donglai-racing.png',
      link: '/collision-service/sell',
      sort: 1,
      status: '启用',
      remark: '首页默认轮播图',
      created_at: nowStr(),
    },
  ];
}

function seedData() {
  const users = [];
  const names = [
    ['超级管理员', 'admin', '13800000000', '超级管理员', 999999, 10, '正常'],
    ['夜色微凉', 'yese_weiliang', '13811220001', '普通用户', 1280.5, 3, '正常'],
    ['北城以北', 'beicheng', '13811220002', '出租方', 8560.0, 5, '正常'],
    ['三角洲老兵', 'delta_veteran', '13811220003', '出租方', 23680.8, 7, '正常'],
    ['小鹿乱撞', 'xiaolu', '13811220004', '普通用户', 326.0, 1, '正常'],
    ['云端筑梦', 'yunduan', '13811220005', '普通用户', 5200.0, 4, '正常'],
    ['阿狸的尾巴', 'ali_tail', '13811220006', '普通用户', 88.0, 0, '正常'],
    ['孤狼', 'gulang', '13811220007', '出租方', 12300.0, 6, '正常'],
    ['星河流转', 'xinghe', '13811220008', '普通用户', 640.0, 2, '正常'],
    ['奶盖三分糖', 'naigai', '13811220009', '普通用户', 150.0, 0, '正常'],
    ['橘子汽水', 'juzi_soda', '13811220010', '普通用户', 990.0, 3, '正常'],
    ['黑鹰', 'heiyin', '13811220011', '出租方', 18900.0, 8, '正常'],
    ['晚风', 'wanfeng', '13811220012', '普通用户', 76.5, 0, '正常'],
    ['零度', 'lingdu', '13811220013', '普通用户', 430.0, 1, '正常'],
    ['南巷', 'nanxiang', '13811220014', '普通用户', 128.0, 0, '禁用'],
    ['木子', 'muzi', '13811220015', '出租方', 7600.0, 5, '正常'],
    ['清风', 'qingfeng', '13811220016', '普通用户', 2150.0, 3, '正常'],
    ['山海', 'shanhai', '13811220017', '普通用户', 360.0, 1, '正常'],
    ['知秋', 'zhiqiu', '13811220018', '普通用户', 880.0, 2, '正常'],
    ['半岛铁盒', 'bandao', '13811220019', '俱乐部', 56800.0, 9, '正常'],
    ['不吃香菜', 'xiangcai', '13811220020', '普通用户', 52.0, 0, '正常'],
    ['旧梦', 'jiumeng', '13811220021', '普通用户', 1480.0, 3, '正常'],
    ['浅笑', 'qianxiao', '13811220022', '普通用户', 320.0, 1, '正常'],
    ['长安', 'changan', '13811220023', '出租方', 9450.0, 6, '正常'],
    ['暮色', 'muse', '13811220024', '普通用户', 610.0, 2, '禁用'],
  ];
  const baseTime = Date.now();
  names.forEach((n, i) => {
    const created = new Date(baseTime - (60 - i * 2) * 86400000 - i * 3600000);
    users.push({
      id: i + 1,
      nickname: n[0],
      username: n[1],
      mobile: n[2],
      role: n[3],
      balance: n[4],
      vip_level: n[5],
      status: n[6],
      created_at: nowStr(created),
      last_login_at: nowStr(new Date(baseTime - (i % 9) * 3600000 - i * 600000)),
      remark: i === 0 ? '离线版本地超级管理员账号' : '',
    });
  });

  const products = [
    ['巅峰1600m9格7体7负', '三角洲行动', 18.8],
    ['蚀金玫瑰 满改M4 全红皮', '三角洲行动', 26.8],
    ['绝密航天 9格保险 7体', '三角洲行动', 15.5],
    ['天际线 满级号 全武器', '三角洲行动', 32.0],
    ['午夜邮差 高配红皮', '三角洲行动', 22.8],
    ['狂怒 满改AWM 6格保险', '三角洲行动', 28.5],
    ['暗区突围 全金装 高配号', '暗区突围', 19.9],
    ['和平精英 满皮肤 车皮号', '和平精英', 12.8],
    ['王者荣耀 V10 全英雄', '王者荣耀', 9.9],
    ['永劫无间 满级武器皮肤', '永劫无间', 16.6],
  ];
  const statuses = ['待支付', '进行中', '已完成', '已完成', '进行中', '已完成', '已取消', '退款中'];
  const renters = users.filter(u => u.role === '普通用户');
  const sellers = users.filter(u => u.role === '出租方' || u.role === '俱乐部');
  const orders = [];
  const orderCount = 42;
  for (let i = 0; i < orderCount; i++) {
    const p = products[i % products.length];
    const buyer = renters[i % renters.length];
    const seller = sellers[i % sellers.length];
    const status = statuses[i % statuses.length];
    const duration = [1, 2, 3, 4, 6, 12, 24][i % 7];
    const rent = Math.round((p[2] * (0.8 + (i % 5) * 0.15)) * 100) / 100;
    const deposit = [0, 50, 100, 200, 300][i % 5];
    const created = new Date(baseTime - (i % 9) * 86400000 - (i % 11) * 3600000 - (i % 37) * 60000);
    const start = new Date(created.getTime() + 10 * 60000);
    const end = new Date(start.getTime() + duration * 3600000);
    orders.push({
      id: i + 1,
      order_no: 'MD' + dateOnly(created).replace(/-/g, '') + String(1000 + i * 7 + (i % 3) * 13).slice(-4),
      product_name: p[0],
      game_name: p[1],
      account: 'zh_' + String(100000 + i * 137).slice(-6),
      buyer_id: buyer.id,
      buyer_name: buyer.nickname,
      seller_id: seller.id,
      seller_name: seller.nickname,
      rent_amount: rent,
      deposit: deposit,
      duration: duration,
      total_amount: Math.round((rent + deposit) * 100) / 100,
      status: status,
      created_at: nowStr(created),
      start_time: nowStr(start),
      end_time: nowStr(end),
      remark: i % 6 === 0 ? '客户备注：请提前十分钟联系' : '',
    });
  }
  orders.sort((a, b) => parseTime(b.created_at) - parseTime(a.created_at));
  orders.forEach((o, idx) => { o.id = idx + 1; });

  return {
    users,
    orders,
    settings: defaultSettings(),
    banners: defaultBanners(),
    audit: [{ time: nowStr(), action: '系统初始化', target: '本地后台', detail: '已生成演示用户、订单、站点设置与轮播图数据' }],
    nextUserId: users.length + 1,
    nextOrderId: orders.length + 1,
    nextBannerId: 2,
  };
}

function createAdminServer(rootDir, store, imHub) {
  const DATA_FILE = path.join(rootDir, 'admin_data.json');
  const CACHE_DIR = path.join(rootDir, 'api_cache');
  let cache = null;

  /* ---------- 账号目录（来自离线缓存的商品列表）与账号兑换码 ---------- */
  function normalizeKey(urlStr) {
    const u = new URL(urlStr, 'http://local.invalid');
    const params = [...u.searchParams.entries()].sort((a, b) => (a[0] + '=' + a[1]).localeCompare(b[0] + '=' + b[1]));
    const qs = params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
    return u.pathname + (qs ? '?' + qs : '');
  }
  function cacheFileFor(apiPath) {
    const hash = crypto.createHash('sha1').update(normalizeKey(apiPath)).digest('hex');
    return path.join(CACHE_DIR, hash + '.json');
  }
  function loadCatalogAccounts() {
    const seen = new Set();
    const list = [];
    for (let p = 1; p <= 50; p++) {
      const api = '/xilumarket.product/lists?q=&page=' + p + '&pageSize=48&insurance_slots=&stamina=&carry_weight=&gold_coin=&secret_kd=&knife_skin=&red_skin=&gold_skin=&login_method=&constituency=';
      const f = cacheFileFor(api);
      if (!fs.existsSync(f)) continue;
      try {
        const j = JSON.parse(fs.readFileSync(f, 'utf8'));
        const rows = j && j.data && Array.isArray(j.data.data) ? j.data.data : [];
        for (const it of rows) {
          if (it && it.id !== undefined && !seen.has(it.id)) {
            seen.add(it.id);
            list.push(it);
          }
        }
      } catch (e) {}
    }
    return list;
  }
  function genUniqueCode(used) {
    let c;
    do { c = String(Math.floor(100000 + Math.random() * 900000)); } while (used.has(c));
    used.add(c);
    return c;
  }
  function buildAccountFromProduct(it, used) {
    return {
      id: it.id,
      name: String(it.name || ''),
      game: '三角洲行动',
      price: Number(it.salesprice) || 0,
      deposit: Number(it.deposit_price) || 0,
      seller: it.user && it.user.nickname ? String(it.user.nickname) : '',
      gold_coin: it.info && it.info.gold_coin != null ? it.info.gold_coin : '',
      status: '正常',
      redeem_code: genUniqueCode(used),
      remark: '',
      updated_at: nowStr(),
    };
  }
  function ensureAccounts(j) {
    let changed = false;
    if (!Array.isArray(j.accounts)) { j.accounts = []; changed = true; }
    // 不再从旧快照缓存自动灌入演示账号，账号管理统一使用真实发布的数据
    const used = new Set(j.accounts.map(a => String(a.redeem_code || '')).filter(c => /^\d{6}$/.test(c)));
    for (const a of j.accounts) {
      if (!/^\d{6}$/.test(String(a.redeem_code || ''))) {
        a.redeem_code = genUniqueCode(used);
        a.updated_at = nowStr();
        changed = true;
      }
      if (!a.status) { a.status = '正常'; changed = true; }
    }
    return changed;
  }
  function ensureLottery(j) {
    let changed = false;
    if (!j.lottery || typeof j.lottery !== 'object') { j.lottery = { chances: 99, wins: [] }; changed = true; }
    if (!Array.isArray(j.lottery.wins)) { j.lottery.wins = []; changed = true; }
    if (j.lottery.chances === undefined || j.lottery.chances === null) { j.lottery.chances = 99; changed = true; }
    return changed;
  }
  function ensureSms(j) {
    if (!Array.isArray(j.sms_codes)) { j.sms_codes = []; return true; }
    return false;
  }
  function hashPassword(pwd) {
    const salt = crypto.randomBytes(8).toString('hex');
    return salt + ':' + crypto.createHash('sha256').update(salt + ':' + String(pwd)).digest('hex');
  }
  function verifyPassword(pwd, stored) {
    const parts = String(stored || '').split(':');
    if (parts.length !== 2) return false;
    const h = crypto.createHash('sha256').update(parts[0] + ':' + String(pwd)).digest('hex');
    return h === parts[1];
  }
  function findUserByPhone(mobile) {
    const m = String(mobile || '').trim();
    if (!m) return null;
    return load().users.find(u => String(u.mobile || u.phone || '') === m) || null;
  }
  function findUserByAccount(account) {
    const a = String(account || '').trim();
    if (!a) return null;
    return load().users.find(u => String(u.mobile || u.phone || '') === a || String(u.username || '') === a) || null;
  }
  function getUserByToken(token) {
    const t = String(token || '').trim();
    if (!t || !t.startsWith('mddj-offline-user-')) return null;
    return load().users.find(u => u.token === t) || null;
  }
  function checkSmsRate(mobile) {
    const d = load();
    ensureSms(d);
    const now = Date.now();
    const list = d.sms_codes.filter(s => String(s.mobile) === String(mobile));
    const recent = list.find(s => now - Number(s.created_at || 0) < 60 * 1000);
    if (recent) return { ok: false, msg: '发送太频繁，请 60 秒后再试' };
    const dayCount = list.filter(s => now - Number(s.created_at || 0) < 24 * 60 * 60 * 1000).length;
    if (dayCount >= 10) return { ok: false, msg: '该手机号今日发送次数已达上限' };
    return { ok: true };
  }
  function saveSmsCode(mobile, code) {
    const d = load();
    ensureSms(d);
    const now = Date.now();
    d.sms_codes.unshift({ mobile: String(mobile), code: String(code), created_at: now, expires_at: now + 5 * 60 * 1000, used_at: null, fail_count: 0 });
    if (d.sms_codes.length > 200) d.sms_codes.length = 200;
    addAudit('发送短信验证码', String(mobile), '离线版接入太空网络短信接口发送');
    save();
  }
  function consumeSmsCode(mobile, code) {
    const d = load();
    ensureSms(d);
    const m = String(mobile || '').trim();
    const c = String(code || '').trim();
    const idx = d.sms_codes.findIndex(s => String(s.mobile) === m && !s.used_at);
    if (idx < 0) return { ok: false, msg: '请先获取验证码' };
    const row = d.sms_codes[idx];
    if (Date.now() > Number(row.expires_at || 0)) return { ok: false, msg: '验证码已过期，请重新获取' };
    if (Number(row.fail_count || 0) >= 5) return { ok: false, msg: '验证码错误次数过多，请重新获取' };
    if (String(row.code) !== c) {
      row.fail_count = Number(row.fail_count || 0) + 1;
      save();
      return { ok: false, msg: '验证码错误' };
    }
    row.used_at = Date.now();
    save();
    return { ok: true };
  }
  function registerUser({ mobile, password }) {
    const d = load();
    const m = String(mobile || '').trim();
    const maxId = d.users.reduce((mx, u) => Math.max(mx, Number(u.id) || 0), 0);
    const id = Math.max(Number(d.nextUserId) || 1, maxId + 1);
    d.nextUserId = id + 1;
    const token = 'mddj-offline-user-' + id + '-' + crypto.randomBytes(8).toString('hex');
    const user = {
      id,
      nickname: '用户' + m.slice(-4),
      username: m,
      mobile: m,
      role: '普通用户',
      balance: 0,
      vip_level: 0,
      status: '正常',
      created_at: nowStr(),
      last_login_at: nowStr(),
      remark: '手机号注册（离线版）',
      password_hash: hashPassword(password),
      token,
    };
    d.users.push(user);
    addAudit('用户注册', `${user.nickname}（${m}）`, '短信验证码注册（离线版）');
    save();
    return user;
  }
  function ensureUserToken(user) {
    const d = load();
    const u = d.users.find(x => Number(x.id) === Number(user.id));
    if (!u) return user;
    if (!u.token) {
      u.token = 'mddj-offline-user-' + u.id + '-' + crypto.randomBytes(8).toString('hex');
      save();
    }
    return u;
  }
  function loginUser(account, password) {
    const d = load();
    const u = d.users.find(x => (String(x.mobile || x.phone || '') === String(account || '').trim() || String(x.username || '') === String(account || '').trim()));
    if (!u || !u.password_hash) return null;
    if (!verifyPassword(password, u.password_hash)) return null;
    if (!u.token) u.token = 'mddj-offline-user-' + u.id + '-' + crypto.randomBytes(8).toString('hex');
    u.last_login_at = nowStr();
    save();
    return u;
  }

  function load() {
    if (cache) return cache;
    if (fs.existsSync(DATA_FILE)) {
      try {
        const j = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        if (j && Array.isArray(j.users) && Array.isArray(j.orders)) {
          j.audit = Array.isArray(j.audit) ? j.audit : [];
          j.nextUserId = j.nextUserId || (Math.max(0, ...j.users.map(u => u.id)) + 1);
          j.nextOrderId = j.nextOrderId || (Math.max(0, ...j.orders.map(o => o.id)) + 1);
          // 兼容旧数据文件：补齐站点设置与轮播图
          j.settings = Object.assign({}, defaultSettings(), j.settings && typeof j.settings === 'object' ? j.settings : {});
          if (!Array.isArray(j.banners)) j.banners = defaultBanners();
          j.nextBannerId = j.nextBannerId || (Math.max(0, ...j.banners.map(b => Number(b.id) || 0)) + 1);
          ensureAccounts(j);
          ensureLottery(j);
          ensureSms(j);
          cache = j;
          save();
          return cache;
        }
      } catch (e) {}
    }
    cache = seedData();
    ensureAccounts(cache);
    ensureLottery(cache);
    ensureSms(cache);
    save();
    return cache;
  }
  function save() {
    fs.writeFileSync(DATA_FILE, JSON.stringify(cache, null, 2), 'utf8');
  }
  function addAudit(action, target, detail) {
    cache.audit.unshift({ time: nowStr(), action, target, detail });
    if (cache.audit.length > 100) cache.audit.length = 100;
  }

  function ok(res, data) { sendJson(res, 200, { code: 0, msg: 'ok', data }); }
  function fail(res, msg, status = 200, code = 1) { sendJson(res, status, { code, msg, data: null }); }
  function sendJson(res, status, body) {
    const text = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(text) });
    res.end(text);
  }
  function readBody(req) {
    return new Promise((resolve) => {
      let raw = '';
      req.on('data', c => { raw += c; if (raw.length > 12e6) req.destroy(); });
      req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { resolve({}); } });
    });
  }
  function normalizeToken(v) {
    let raw = String(v || '').trim().replace(/^Bearer\s+/i, '');
    if (!raw) return '';
    if (raw.charAt(0) === '"' || raw.charAt(0) === '{') {
      try {
        const o = JSON.parse(raw);
        if (typeof o === 'string') raw = o.trim();
        else if (o && typeof o === 'object') raw = String(o.token || o.access_token || o.siteAuthToken || '').trim();
      } catch (e) {}
    }
    return raw.replace(/^"+|"+$/g, '').trim();
  }
  function authed(req) {
    const raw = normalizeToken(req.headers['x-admin-token'] || req.headers['authorization'] || '');
    if (raw === ADMIN_TOKEN) return true;
    if (!raw || !store || typeof store.userByToken !== 'function') return false;
    try {
      const u = store.userByToken(raw);
      return !!(u && Number(u.is_admin) === 1 && String(u.status || '正常') !== '禁用');
    } catch (e) { return false; }
  }
  function userWithStats(u) {
    const d = load();
    const orderCount = d.orders.filter(o => o.buyer_id === u.id || o.seller_id === u.id).length;
    return { ...u, order_count: orderCount };
  }
  function paginate(list, page, pageSize) {
    const total = list.length;
    const p = Math.max(1, Number(page) || 1);
    const ps = Math.min(100, Math.max(1, Number(pageSize) || 10));
    const last = Math.max(1, Math.ceil(total / ps));
    return { total, page: p, pageSize: ps, lastPage: last, list: list.slice((p - 1) * ps, p * ps) };
  }

  /* ---------- 真实业务数据（用户 / 订单 / 发布账号 / 审核 / 收款确认） ---------- */
  async function handleReal(req, res, method, p, url) {
    if (!store) return false;
    const qp = url.searchParams;
    if (p === '/overview' && method === 'GET') { ok(res, store.adminOverview()); return true; }
    if (p === '/chat/sessions' && method === 'GET') {
      ok(res, { sessions: imHub ? imHub.adminChatSessions() : [] });
      return true;
    }
    if (p === '/chat/messages' && method === 'GET') {
      const sid = Number(qp.get('session_id')) || 0;
      const after = Number(qp.get('after_id')) || 0;
      const session = imHub ? imHub.adminChatSession(sid) : null;
      if (!session) { fail(res, '会话不存在'); return true; }
      ok(res, { session, messages: imHub.adminChatMessages(sid, after) });
      return true;
    }
    if (p === '/chat/send' && method === 'POST') {
      const b = await readBody(req);
      const r = imHub ? imHub.adminChatSend(Number(b.session_id) || 0, b.message) : { ok: false, msg: '聊天服务未启用' };
      if (!r.ok) fail(res, r.msg); else ok(res, { message: r.message });
      return true;
    }
    if (p === '/chat/recall' && method === 'POST') {
      const b = await readBody(req);
      const r = imHub ? imHub.adminRecallMessage(Number(b.message_id) || 0) : { ok: false, msg: '聊天服务未启用' };
      if (!r.ok) fail(res, r.msg); else ok(res, { message: r.message || null });
      return true;
    }
    if (p === '/complaints' && method === 'GET') {
      const r = imHub ? imHub.adminComplaints({ status: qp.get('status'), q: qp.get('q'), page: qp.get('page'), pageSize: qp.get('pageSize') }) : { total: 0, list: [] };
      ok(res, r);
      return true;
    }
    if (p === '/complaints/handle' && method === 'POST') {
      const b = await readBody(req);
      const r = imHub ? imHub.adminComplaintHandle(Number(b.id) || 0, Number(b.status)) : { ok: false, msg: '聊天服务未启用' };
      if (!r.ok) fail(res, r.msg); else ok(res, { ok: true });
      return true;
    }
    if (p === '/accounts/export' && method === 'GET') {
      const text = store.exportProductsText({ q: qp.get('q'), status: qp.get('status') });
      ok(res, { text, count: text ? text.split('\n').filter(Boolean).length : 0 });
      return true;
    }
    const expM = p.match(/^\/accounts\/(\d+)\/export$/);
    if (expM && method === 'GET') {
      ok(res, { text: store.exportProductById(Number(expM[1])) });
      return true;
    }
    if (p === '/orders/export' && method === 'GET') {
      const text = store.exportOrdersText({ q: qp.get('q'), status: qp.get('status') });
      ok(res, { text, count: text ? text.split('\n').filter(Boolean).length : 0 });
      return true;
    }
    if (p === '/blacklist' && method === 'GET') {
      ok(res, store.listBlacklist({ q: qp.get('q'), page: qp.get('page'), pageSize: qp.get('pageSize') }));
      return true;
    }
    if (p === '/blacklist' && method === 'POST') {
      const b = await readBody(req);
      const type = b.type === 'ip' ? 'ip' : 'mobile';
      const r = store.addBlacklistEntry(type, b.value, { reason: String(b.reason || '管理员手动拉黑'), created_by: '超级管理员' });
      if (!r.ok) { fail(res, r.msg); return true; }
      if (!r.exists) store.audit('添加黑名单', type === 'mobile' ? '手机号' : 'IP', String(b.value || '').trim() + (b.reason ? '，原因：' + String(b.reason).trim() : ''));
      ok(res, { id: r.id, existed: !!r.exists });
      return true;
    }
    let blm = p.match(/^\/blacklist\/(\d+)$/);
    if (blm && method === 'DELETE') {
      const r = store.removeBlacklist(Number(blm[1]));
      if (!r.ok) fail(res, r.msg); else ok(res, { id: Number(blm[1]) });
      return true;
    }
    blm = p.match(/^\/users\/(\d+)\/blacklist$/);
    if (blm && method === 'POST') {
      const b = await readBody(req);
      const r = store.adminBlacklistUser(Number(blm[1]), String(b.reason || ''));
      if (!r.ok) fail(res, r.msg); else ok(res, { message: r.message });
      return true;
    }
    if (p === '/users' && method === 'GET') {
      ok(res, store.adminUsers({ q: qp.get('q'), status: qp.get('status'), role: qp.get('role'), page: qp.get('page'), pageSize: qp.get('pageSize') }));
      return true;
    }
    if (p === '/users' && method === 'POST') {
      const r = store.adminCreateUser(await readBody(req));
      if (!r.ok) fail(res, r.msg); else ok(res, r.user);
      return true;
    }
    let m = p.match(/^\/users\/(\d+)$/);
    if (m) {
      const id = Number(m[1]);
      if (method === 'GET') {
        const u = store.adminGetUser(id);
        if (!u) fail(res, '用户不存在'); else ok(res, u);
        return true;
      }
      if (method === 'PUT' || method === 'PATCH') {
        const r = store.adminUpdateUser(id, await readBody(req));
        if (!r.ok) fail(res, r.msg); else ok(res, r.user);
        return true;
      }
      if (method === 'DELETE') {
        const r = store.adminDeleteUser(id);
        if (!r.ok) fail(res, r.msg); else ok(res, { id });
        return true;
      }
    }
    m = p.match(/^\/users\/(\d+)\/balance$/);
    if (m && method === 'POST') {
      const id = Number(m[1]);
      const b = await readBody(req);
      const u = store.userById(id);
      if (!u) { fail(res, '用户不存在'); return true; }
      const amount = Math.round(Number(b.amount) * 100);
      if (!Number.isFinite(amount) || amount === 0) { fail(res, '请输入正确的调整金额（正数充值，负数扣减）'); return true; }
      const r = store.adjustBalance(id, amount, amount > 0 ? 'recharge' : 'admin_adjust', amount > 0 ? 10 : 7, String(b.remark || (amount > 0 ? '管理员充值' : '管理员扣减')), 0, '');
      if (!r.ok) { fail(res, r.msg); return true; }
      store.audit(amount > 0 ? '余额充值' : '余额扣减', (u.nickname || '') + '（ID ' + id + '）', (amount > 0 ? '+' : '-') + '¥' + Math.abs(amount / 100).toFixed(2) + '，' + (b.remark || ''));
      ok(res, { user: store.adminGetUser(id), balance: r.balance_cents / 100 });
      return true;
    }
    if (p === '/orders' && method === 'GET') {
      ok(res, store.adminListOrders({ q: qp.get('q'), status: qp.get('status'), page: qp.get('page'), pageSize: qp.get('pageSize') }));
      return true;
    }
    if (p === '/orders' && method === 'POST') {
      fail(res, '订单由用户下单自动生成，不支持后台手工新增');
      return true;
    }
    m = p.match(/^\/orders\/(\d+)$/);
    if (m) {
      const id = Number(m[1]);
      if (method === 'GET') {
        const o = store.adminGetOrder(id);
        if (!o) fail(res, '订单不存在'); else ok(res, o);
        return true;
      }
      if (method === 'PUT' || method === 'PATCH') {
        const r = store.adminUpdateOrder(id, await readBody(req));
        try { if (r.ok && imHub) { imHub.ensureOrderGroupById(id); imHub.syncHandoverTitleByOrder(id); } } catch (e) {}
        if (!r.ok) fail(res, r.msg); else ok(res, { order: r.order, credited: Number(r.credited) || 0 });
        return true;
      }
      if (method === 'DELETE') {
        const r = store.adminDeleteOrder(id);
        if (!r.ok) fail(res, r.msg); else ok(res, { id });
        return true;
      }
    }
    m = p.match(/^\/orders\/(\d+)\/(confirm-pay|complete|refund|ship)$/);
    if (m && method === 'POST') {
      const id = Number(m[1]);
      const action = m[2];
      const b = await readBody(req);
      let r;
      if (action === 'confirm-pay') r = store.confirmManualPay(id);
      else if (action === 'complete') r = store.completeOrder(id, String(b.remark || '管理员完成订单'));
      else if (action === 'refund') r = store.refundOrder(id, String(b.remark || '管理员退款'));
      else r = store.confirmManualPay(id);
      try { if (r.ok && imHub) { imHub.ensureOrderGroupById(id); imHub.syncHandoverTitleByOrder(id); } } catch (e) {}
      if (!r.ok) fail(res, r.msg); else ok(res, store.adminGetOrder(id));
      return true;
    }
    if (p === '/accounts' && method === 'GET') {
      ok(res, store.adminListProducts({ q: qp.get('q'), status: qp.get('status'), page: qp.get('page'), pageSize: qp.get('pageSize') }));
      return true;
    }
    m = p.match(/^\/accounts\/(\d+)\/status$/);
    if (m && method === 'POST') {
      const b = await readBody(req);
      const action = String(b.action || '');
      if (action !== 'online' && action !== 'offline') { fail(res, '不支持的操作'); return true; }
      const r = store.adminReviewProduct(Number(m[1]), action, '');
      if (!r.ok) fail(res, r.msg); else ok(res, { id: Number(m[1]) });
      return true;
    }
    m = p.match(/^\/accounts\/(\d+)\/link-mobile$/);
    if (m && method === 'POST') {
      const b = await readBody(req);
      const r = store.adminLinkProductMobile(Number(m[1]), b.mobile);
      if (!r.ok) fail(res, r.msg); else ok(res, r);
      return true;
    }
    m = p.match(/^\/accounts\/(\d+)$/);
    if (m) {
      const id = Number(m[1]);
      if (method === 'PUT' || method === 'PATCH') {
        const r = store.adminUpdateProduct(id, await readBody(req));
        if (!r.ok) fail(res, r.msg); else ok(res, store.adminListProducts({ q: String(id), page: 1, pageSize: 10 }).list.find(x => x.id === id));
        return true;
      }
      if (method === 'DELETE') {
        const r = store.adminDeleteProduct(id);
        if (!r.ok) fail(res, r.msg); else ok(res, { id });
        return true;
      }
    }
    if (p === '/audit' && method === 'GET') {
      ok(res, { list: store.auditList(Number(qp.get('limit')) || 50) });
      return true;
    }
    return false;
  }

  async function handle(req, res, pathname, search) {
    const url = new URL(pathname + (search || ''), 'http://local.invalid');
    const p = url.pathname.replace(/^\/admin-api/, '');
    const method = req.method;

    if (p === '/login' && method === 'POST') {
      const b = await readBody(req);
      const username = String(b.username || '').trim();
      const password = String(b.password || '').trim();
      if ((username === ADMIN_USERNAME || username === ADMIN_MOBILE) && password === ADMIN_PASSWORD) {
        return ok(res, {
          token: ADMIN_TOKEN,
          admin: { id: 1, nickname: '超级管理员', username: ADMIN_USERNAME, role: '超级管理员', mobile: ADMIN_MOBILE },
        });
      }
      return fail(res, '账号或密码错误');
    }

    /* 超级管理员免登录：用前台登录态换取后台令牌 */
    if (p === '/sso' && method === 'POST') {
      const b = await readBody(req);
      const ft = String(b.token || req.headers['token'] || '').trim();
      if (!ft) return fail(res, '未检测到前台登录状态', 401, 401);
      let u = null;
      try { u = store.userByToken(ft); } catch (e) { u = null; }
      if (!u) return fail(res, '登录状态已失效，请重新登录', 401, 401);
      if (String(u.status || '正常') === '禁用') return fail(res, '账号已被禁用', 403, 403);
      if (Number(u.is_admin) !== 1) return fail(res, '仅超级管理员可免登录进入后台', 403, 403);
      return ok(res, {
        token: ADMIN_TOKEN,
        admin: { id: u.id, nickname: u.nickname, username: u.mobile, role: '超级管理员', mobile: u.mobile },
      });
    }

    if (!authed(req)) return fail(res, '未登录或登录已过期，请重新登录', 401, 401);

    if (await handleReal(req, res, method, p, url)) return;

    const data = load();

    if (p === '/me' && method === 'GET') {
      return ok(res, { id: 1, nickname: '超级管理员', username: ADMIN_USERNAME, role: '超级管理员', mobile: ADMIN_MOBILE });
    }

    if (p === '/overview' && method === 'GET') {
      const totalUsers = data.users.length;
      const activeUsers = data.users.filter(u => u.status === '正常').length;
      const totalOrders = data.orders.length;
      const ongoing = data.orders.filter(o => o.status === '进行中').length;
      const pending = data.orders.filter(o => o.status === '待支付').length;
      const refund = data.orders.filter(o => o.status === '退款中').length;
      const completed = data.orders.filter(o => o.status === '已完成');
      const totalRevenue = Math.round(data.orders.filter(o => o.status !== '已取消' && o.status !== '待支付').reduce((s, o) => s + Number(o.rent_amount || 0), 0) * 100) / 100;
      const today = dateOnly(new Date());
      const todayOrders = data.orders.filter(o => String(o.created_at).slice(0, 10) === today).length;
      const todayUsers = data.users.filter(u => String(u.created_at).slice(0, 10) === today).length;
      const statusMap = { '待支付': 0, '进行中': 0, '已完成': 0, '已取消': 0, '退款中': 0 };
      data.orders.forEach(o => { if (statusMap[o.status] !== undefined) statusMap[o.status]++; });
      const trend = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(Date.now() - i * 86400000);
        const day = dateOnly(d);
        const dayOrders = data.orders.filter(o => String(o.created_at).slice(0, 10) === day);
        trend.push({ date: day.slice(5), orders: dayOrders.length, amount: Math.round(dayOrders.reduce((s, o) => s + Number(o.rent_amount || 0), 0) * 100) / 100 });
      }
      const recentOrders = data.orders.slice().sort((a, b) => parseTime(b.created_at) - parseTime(a.created_at)).slice(0, 6);
      const recentUsers = data.users.slice().sort((a, b) => parseTime(b.created_at) - parseTime(a.created_at)).slice(0, 6).map(userWithStats);
      return ok(res, {
        stats: {
          totalUsers, activeUsers, totalOrders, ongoing, pending, refund, completed: completed.length,
          totalRevenue, todayOrders, todayUsers,
          statusMap, trend, recentOrders, recentUsers, audit: data.audit.slice(0, 8),
        },
      });
    }

    // 用户列表
    if (p === '/users' && method === 'GET') {
      const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
      const status = url.searchParams.get('status') || '';
      const role = url.searchParams.get('role') || '';
      let list = data.users.map(userWithStats);
      if (q) list = list.filter(u => [u.nickname, u.username, u.mobile, String(u.id)].join(' ').toLowerCase().includes(q));
      if (status) list = list.filter(u => u.status === status);
      if (role) list = list.filter(u => u.role === role);
      list.sort((a, b) => b.id - a.id);
      const pg = paginate(list, url.searchParams.get('page'), url.searchParams.get('pageSize'));
      return ok(res, pg);
    }
    // 新增用户
    if (p === '/users' && method === 'POST') {
      const b = await readBody(req);
      const nickname = String(b.nickname || '').trim();
      const mobile = String(b.mobile || '').trim();
      if (!nickname) return fail(res, '请输入用户昵称');
      if (!/^1\d{10}$/.test(mobile)) return fail(res, '请输入正确的 11 位手机号');
      if (data.users.some(u => u.mobile === mobile)) return fail(res, '该手机号已存在');
      const user = {
        id: data.nextUserId++,
        nickname,
        username: String(b.username || '').trim() || 'user_' + Date.now().toString().slice(-6),
        mobile,
        role: b.role || '普通用户',
        balance: Number(b.balance) || 0,
        vip_level: Math.max(0, Math.min(10, Number(b.vip_level) || 0)),
        status: b.status === '禁用' ? '禁用' : '正常',
        created_at: nowStr(),
        last_login_at: nowStr(),
        remark: String(b.remark || ''),
      };
      data.users.push(user);
      addAudit('新增用户', `${user.nickname}（ID ${user.id}）`, `手机号 ${user.mobile}，角色 ${user.role}`);
      save();
      return ok(res, userWithStats(user));
    }
    // 用户详情 / 更新 / 删除
    let m = p.match(/^\/users\/(\d+)$/);
    if (m) {
      const id = Number(m[1]);
      const user = data.users.find(u => u.id === id);
      if (!user) return fail(res, '用户不存在');
      if (method === 'GET') return ok(res, userWithStats(user));
      if (method === 'PUT' || method === 'PATCH') {
        const b = await readBody(req);
        if (b.nickname !== undefined) {
          const v = String(b.nickname).trim();
          if (!v) return fail(res, '昵称不能为空');
          user.nickname = v;
        }
        if (b.mobile !== undefined) {
          const v = String(b.mobile).trim();
          if (!/^1\d{10}$/.test(v)) return fail(res, '请输入正确的 11 位手机号');
          if (data.users.some(u => u.mobile === v && u.id !== id)) return fail(res, '该手机号已被其他用户使用');
          user.mobile = v;
        }
        if (b.username !== undefined) user.username = String(b.username).trim() || user.username;
        if (b.role !== undefined) {
          if (id === 1 && b.role !== '超级管理员') return fail(res, '超级管理员角色不可修改');
          user.role = b.role;
        }
        if (b.balance !== undefined) user.balance = Math.round((Number(b.balance) || 0) * 100) / 100;
        if (b.vip_level !== undefined) user.vip_level = Math.max(0, Math.min(10, Number(b.vip_level) || 0));
        if (b.status !== undefined) {
          if (id === 1 && b.status === '禁用') return fail(res, '超级管理员账号不可禁用');
          user.status = b.status === '禁用' ? '禁用' : '正常';
        }
        if (b.remark !== undefined) user.remark = String(b.remark);
        addAudit('修改用户', `${user.nickname}（ID ${user.id}）`, `角色 ${user.role}，状态 ${user.status}，余额 ¥${Number(user.balance).toFixed(2)}`);
        save();
        return ok(res, userWithStats(user));
      }
      if (method === 'DELETE') {
        if (id === 1) return fail(res, '超级管理员账号不可删除');
        data.users = data.users.filter(u => u.id !== id);
        addAudit('删除用户', `${user.nickname}（ID ${user.id}）`, `手机号 ${user.mobile}`);
        save();
        return ok(res, { id });
      }
    }

    // 订单列表
    if (p === '/orders' && method === 'GET') {
      const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
      const status = url.searchParams.get('status') || '';
      let list = data.orders.slice();
      if (q) list = list.filter(o => [o.order_no, o.product_name, o.game_name, o.account, o.buyer_name, o.seller_name].join(' ').toLowerCase().includes(q));
      if (status) list = list.filter(o => o.status === status);
      list.sort((a, b) => parseTime(b.created_at) - parseTime(a.created_at) || b.id - a.id);
      const pg = paginate(list, url.searchParams.get('page'), url.searchParams.get('pageSize'));
      return ok(res, pg);
    }
    // 新增订单
    if (p === '/orders' && method === 'POST') {
      const b = await readBody(req);
      const productName = String(b.product_name || '').trim();
      const buyerName = String(b.buyer_name || '').trim();
      if (!productName) return fail(res, '请输入商品/账号名称');
      if (!buyerName) return fail(res, '请输入买家昵称');
      const rent = Math.max(0, Number(b.rent_amount) || 0);
      const deposit = Math.max(0, Number(b.deposit) || 0);
      const now = nowStr();
      const buyer = data.users.find(u => u.nickname === buyerName);
      const seller = data.users.find(u => u.nickname === String(b.seller_name || '').trim());
      const order = {
        id: data.nextOrderId++,
        order_no: String(b.order_no || '').trim() || ('MD' + dateOnly(new Date()).replace(/-/g, '') + String(Math.floor(1000 + Math.random() * 9000))),
        product_name: productName,
        game_name: String(b.game_name || '三角洲行动').trim(),
        account: String(b.account || '').trim() || ('zh_' + String(Math.floor(100000 + Math.random() * 899999))),
        buyer_id: buyer ? buyer.id : null,
        buyer_name: buyerName,
        seller_id: seller ? seller.id : null,
        seller_name: String(b.seller_name || '').trim() || '平台自营',
        rent_amount: Math.round(rent * 100) / 100,
        deposit: Math.round(deposit * 100) / 100,
        duration: Math.max(1, Number(b.duration) || 1),
        total_amount: Math.round((rent + deposit) * 100) / 100,
        status: b.status || '待支付',
        created_at: String(b.created_at || now),
        start_time: String(b.start_time || now),
        end_time: String(b.end_time || now),
        remark: String(b.remark || ''),
      };
      data.orders.unshift(order);
      addAudit('新增订单', order.order_no, `${order.product_name} · 买家 ${order.buyer_name} · ¥${order.total_amount.toFixed(2)}`);
      save();
      return ok(res, order);
    }
    m = p.match(/^\/orders\/(\d+)$/);
    if (m) {
      const id = Number(m[1]);
      const order = data.orders.find(o => o.id === id);
      if (!order) return fail(res, '订单不存在');
      if (method === 'GET') return ok(res, order);
      if (method === 'PUT' || method === 'PATCH') {
        const b = await readBody(req);
        const beforeStatus = order.status;
        const strFields = ['order_no', 'product_name', 'game_name', 'account', 'buyer_name', 'seller_name', 'status', 'created_at', 'start_time', 'end_time', 'remark'];
        for (const k of strFields) {
          if (b[k] !== undefined) {
            const v = String(b[k]).trim();
            if ((k === 'product_name' || k === 'buyer_name' || k === 'order_no') && !v) return fail(res, '订单号、商品名称、买家不能为空');
            if (k === 'order_no' && data.orders.some(o => o.order_no === v && o.id !== id)) return fail(res, '订单号已存在');
            order[k] = v;
          }
        }
        if (b.rent_amount !== undefined) order.rent_amount = Math.max(0, Number(b.rent_amount) || 0);
        if (b.deposit !== undefined) order.deposit = Math.max(0, Number(b.deposit) || 0);
        if (b.duration !== undefined) order.duration = Math.max(1, Number(b.duration) || 1);
        order.total_amount = Math.round((Number(order.rent_amount || 0) + Number(order.deposit || 0)) * 100) / 100;
        if (b.buyer_name !== undefined) {
          const buyer = data.users.find(u => u.nickname === order.buyer_name);
          order.buyer_id = buyer ? buyer.id : null;
        }
        if (b.seller_name !== undefined) {
          const seller = data.users.find(u => u.nickname === order.seller_name);
          order.seller_id = seller ? seller.id : null;
        }
        addAudit('修改订单', order.order_no, beforeStatus !== order.status ? `状态 ${beforeStatus} → ${order.status}，金额 ¥${order.total_amount.toFixed(2)}` : `已更新订单信息，金额 ¥${order.total_amount.toFixed(2)}`);
        save();
        return ok(res, order);
      }
      if (method === 'DELETE') {
        data.orders = data.orders.filter(o => o.id !== id);
        addAudit('删除订单', order.order_no, `${order.product_name} · 买家 ${order.buyer_name}`);
        save();
        return ok(res, { id });
      }
    }

    // 站点设置
    if (p === '/settings' && method === 'GET') {
      return ok(res, footer.settings(data.settings));
    }
    if (p === '/settings' && (method === 'PUT' || method === 'PATCH' || method === 'POST')) {
      const b = await readBody(req);
      const issue=footer.check(b);if(issue)return fail(res,issue);
      const allowed = [...footer.keys,'service_title','brand_name', 'site_title', 'site_description', 'logo', 'night_logo', 'pc_logo', 'customer_service', 'customer_service_wechat', 'service_hours', 'service_qrcode', 'fighter_group_qrcode', 'collision_trade_qrcode_day', 'collision_trade_qrcode_night', 'store_player_deposit_qrcode_day', 'store_player_deposit_qrcode_night', 'purchase_account_fee', 'listing_fee_enabled', 'listing_fee_amount'];
      for (const k of allowed) {
        if (b[k] !== undefined) data.settings[k] = String(b[k] == null ? '' : b[k]).trim();
      }
      if (b.top_scroll_notices !== undefined) {
        const arr = Array.isArray(b.top_scroll_notices) ? b.top_scroll_notices : String(b.top_scroll_notices).split(/\r?\n/);
        data.settings.top_scroll_notices = arr.map(s => String(s).trim()).filter(Boolean).slice(0, 20);
      }
      if (!data.settings.brand_name) data.settings.brand_name = '东来网络';
      if (!data.settings.site_title) data.settings.site_title = '东来网络';
      addAudit('修改站点设置', data.settings.site_title, '已更新站点基础信息 / Logo / 客服与二维码配置');
      save();
      return ok(res, footer.settings(data.settings));
    }

    // 轮播图管理
    if (p === '/banners' && method === 'GET') {
      const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
      const status = url.searchParams.get('status') || '';
      let list = data.banners.slice();
      if (q) list = list.filter(b => [b.title, b.link, b.remark, String(b.id)].join(' ').toLowerCase().includes(q));
      if (status) list = list.filter(b => b.status === status);
      list.sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0) || a.id - b.id);
      return ok(res, { list, total: list.length });
    }
    if (p === '/banners' && method === 'POST') {
      const b = await readBody(req);
      const title = String(b.title || '').trim();
      const image = String(b.image || '').trim();
      const link = String(b.link || '').trim();
      if (!title) return fail(res, '请输入轮播图标题');
      if (!image) return fail(res, '请上传轮播图图片或填写图片地址');
      if (!link) return fail(res, '请输入跳转链接（留空时主站不会显示该轮播图）');
      const banner = {
        id: data.nextBannerId++,
        title,
        image,
        link,
        sort: Number.isFinite(Number(b.sort)) ? Number(b.sort) : data.banners.length + 1,
        status: b.status === '停用' ? '停用' : '启用',
        remark: String(b.remark || '').trim(),
        created_at: nowStr(),
      };
      data.banners.push(banner);
      addAudit('新增轮播图', banner.title, `排序 ${banner.sort}，状态 ${banner.status}，链接 ${banner.link || '无'}`);
      save();
      return ok(res, banner);
    }
    m = p.match(/^\/banners\/(\d+)$/);
    if (m) {
      const id = Number(m[1]);
      const banner = data.banners.find(b => b.id === id);
      if (!banner) return fail(res, '轮播图不存在');
      if (method === 'GET') return ok(res, banner);
      if (method === 'PUT' || method === 'PATCH') {
        const b = await readBody(req);
        if (b.title !== undefined) {
          const v = String(b.title).trim();
          if (!v) return fail(res, '轮播图标题不能为空');
          banner.title = v;
        }
        if (b.image !== undefined) {
          const v = String(b.image).trim();
          if (!v) return fail(res, '轮播图图片不能为空');
          banner.image = v;
        }
        if (b.link !== undefined) {
          const v = String(b.link).trim();
          if (!v) return fail(res, '跳转链接不能为空（留空时主站不会显示该轮播图）');
          banner.link = v;
        }
        if (b.sort !== undefined) banner.sort = Number(b.sort) || 0;
        if (b.status !== undefined) banner.status = b.status === '停用' ? '停用' : '启用';
        if (b.remark !== undefined) banner.remark = String(b.remark).trim();
        addAudit('修改轮播图', banner.title, `排序 ${banner.sort}，状态 ${banner.status}`);
        save();
        return ok(res, banner);
      }
      if (method === 'DELETE') {
        data.banners = data.banners.filter(b => b.id !== id);
        addAudit('删除轮播图', banner.title, `链接 ${banner.link || '无'}`);
        save();
        return ok(res, { id });
      }
    }

    // 账号管理（含账号兑换码）
    if (p === '/accounts' && method === 'GET') {
      const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
      const status = url.searchParams.get('status') || '';
      let list = data.accounts.slice();
      if (q) list = list.filter(a => [a.name, a.id, a.redeem_code, a.seller, a.game].join(' ').toLowerCase().includes(q));
      if (status) list = list.filter(a => a.status === status);
      list.sort((a, b) => b.id - a.id);
      const pg = paginate(list, url.searchParams.get('page'), url.searchParams.get('pageSize'));
      return ok(res, pg);
    }
    let am = p.match(/^\/accounts\/(\d+)\/redeem-code$/);
    if (am && method === 'POST') {
      const id = Number(am[1]);
      const acc = data.accounts.find(a => a.id === id);
      if (!acc) return fail(res, '账号不存在');
      const used = new Set(data.accounts.map(a => String(a.redeem_code || '')));
      acc.redeem_code = genUniqueCode(used);
      acc.updated_at = nowStr();
      addAudit('重置账号兑换码', `${acc.name}（ID ${acc.id}）`, `新的兑换码：${acc.redeem_code}`);
      save();
      return ok(res, acc);
    }
    am = p.match(/^\/accounts\/(\d+)$/);
    if (am) {
      const id = Number(am[1]);
      const acc = data.accounts.find(a => a.id === id);
      if (!acc) return fail(res, '账号不存在');
      if (method === 'GET') return ok(res, acc);
      if (method === 'PUT' || method === 'PATCH') {
        const b = await readBody(req);
        if (b.redeem_code !== undefined) {
          const code = String(b.redeem_code).trim();
          if (!/^\d{6}$/.test(code)) return fail(res, '账号兑换码必须为 6 位数字');
          if (data.accounts.some(a => a.redeem_code === code && a.id !== id)) return fail(res, '该兑换码已被其他账号使用');
          acc.redeem_code = code;
        }
        if (b.status !== undefined) acc.status = b.status === '禁用' ? '禁用' : '正常';
        if (b.remark !== undefined) acc.remark = String(b.remark || '').trim();
        acc.updated_at = nowStr();
        addAudit('修改账号兑换码', `${acc.name}（ID ${acc.id}）`, `兑换码 ${acc.redeem_code}，状态 ${acc.status}`);
        save();
        return ok(res, acc);
      }
    }
    // 兑换码管理
    if (p === '/redeem-codes' && method === 'GET') {
      const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
      const status = url.searchParams.get('status') || '';
      let list = data.accounts.slice();
      if (q) list = list.filter(a => [a.redeem_code, a.name, a.id, a.seller].join(' ').toLowerCase().includes(q));
      if (status) list = list.filter(a => a.status === status);
      list.sort((a, b) => b.id - a.id);
      const pg = paginate(list, url.searchParams.get('page'), url.searchParams.get('pageSize'));
      pg.list = pg.list.map(a => ({ id: a.id, name: a.name, game: a.game, seller: a.seller, price: a.price, redeem_code: a.redeem_code, status: a.status, updated_at: a.updated_at }));
      return ok(res, pg);
    }
    if (p === '/redeem-codes/batch' && method === 'POST') {
      const used = new Set(data.accounts.map(a => String(a.redeem_code || '')));
      let count = 0;
      for (const a of data.accounts) {
        if (!/^\d{6}$/.test(String(a.redeem_code || ''))) {
          a.redeem_code = genUniqueCode(used);
          a.updated_at = nowStr();
          count++;
        }
      }
      addAudit('批量补全兑换码', '兑换码管理', `补全 ${count} 个账号的兑换码`);
      save();
      return ok(res, { count });
    }

    // 图片上传（Base64 -> 本地文件）
    // 默认图片管理（账号发布未上传图片时使用，图片数据保存在数据库 media_images 表）
    if (p === '/face-group-qr' && method === 'GET') {
      const list = store.listMediaImages('face_group_qr');
      const lastQr = list.length ? list[list.length - 1] : null;
      ok(res, { id: lastQr ? lastQr.id : 0, url: lastQr ? '/default-images/' + lastQr.id : '' });
      return true;
    }
    if (p === '/face-group-qr' && method === 'POST') {
      const b = await readBody(req);
      const dataUrl = String(b.dataUrl || '');
      const mm = dataUrl.match(/^data:image\/(png|jpe?g|webp|gif);base64,([\s\S]+)$/i);
      if (!mm) { fail(res, '仅支持 PNG / JPG / WebP / GIF 图片'); return true; }
      const ext = mm[1].toLowerCase() === 'jpeg' ? 'jpg' : mm[1].toLowerCase();
      const mime = 'image/' + (mm[1].toLowerCase() === 'jpg' ? 'jpeg' : mm[1].toLowerCase());
      const b64 = mm[2].replace(/\s+/g, '');
      const buf = Buffer.from(b64, 'base64');
      if (!buf.length) { fail(res, '图片内容为空'); return true; }
      if (buf.length > 8 * 1024 * 1024) { fail(res, '图片不能超过 8MB'); return true; }
      const id = store.addMediaImage({ kind: 'face_group_qr', filename: 'face-group-qr.' + ext, mime, data: b64, setDefault: false });
      if (!id) { fail(res, '保存二维码失败'); return true; }
      store.audit('上传解人脸群二维码', 'ID ' + id, '群内点击解人脸时自动发送');
      ok(res, { id, url: '/default-images/' + id });
      return true;
    }
    if (p === '/default-images' && method === 'GET') {
      const kind = url.searchParams.get('kind') === 'avatar' ? 'avatar' : 'account';
      const list = store.listMediaImages(kind).map((x) => Object.assign({}, x, { url: '/default-images/' + x.id }));
      const def = store.getDefaultMediaImage(kind);
      ok(res, { list, default_id: def ? def.id : 0 });
      return true;
    }
    if (p === '/default-images' && method === 'POST') {
      const b = await readBody(req);
      const dataUrl = String(b.dataUrl || '');
      const mm = dataUrl.match(/^data:image\/(png|jpe?g|webp|gif);base64,([\s\S]+)$/i);
      if (!mm) { fail(res, '仅支持 PNG / JPG / WebP / GIF 图片'); return true; }
      const ext = mm[1].toLowerCase() === 'jpeg' ? 'jpg' : mm[1].toLowerCase();
      const mime = 'image/' + (mm[1].toLowerCase() === 'jpg' ? 'jpeg' : mm[1].toLowerCase());
      const b64 = mm[2].replace(/\s+/g, '');
      const buf = Buffer.from(b64, 'base64');
      if (!buf.length) { fail(res, '图片内容为空'); return true; }
      if (buf.length > 8 * 1024 * 1024) { fail(res, '图片不能超过 8MB'); return true; }
      const kind = String(b.kind || '') === 'avatar' ? 'avatar' : 'account';
      const baseName = kind === 'avatar' ? 'avatar.' : 'default-account.';
      const filename = String(b.filename || (baseName + ext)).trim().slice(0, 120) || (baseName + ext);
      const id = store.addMediaImage({ kind, filename, mime, data: b64, setDefault: b.setDefault !== false });
      if (!id) { fail(res, '保存默认图片失败'); return true; }
      store.audit('上传默认图片', filename + '（ID ' + id + '）', '保存到数据库 media_images');
      ok(res, { id, url: '/default-images/' + id, filename, mime, size: buf.length });
      return true;
    }
    let dim = p.match(/^\/default-images\/(\d+)\/default$/);
    if (dim && method === 'POST') {
      const r = store.setDefaultMediaImage(Number(dim[1]), 'account');
      if (!r.ok) { fail(res, r.msg); return true; }
      store.audit('设置默认图片', '图片 ID ' + Number(dim[1]), '账号默认图片');
      ok(res, { id: r.id });
      return true;
    }
    dim = p.match(/^\/default-images\/(\d+)$/);
    if (dim && method === 'DELETE') {
      const r = store.deleteMediaImage(Number(dim[1]));
      if (!r.ok) { fail(res, r.msg); return true; }
      store.audit('删除默认图片', '图片 ID ' + Number(dim[1]), '账号默认图片');
      ok(res, { id: r.id });
      return true;
    }

    /* QQ群管理：图片 + 对应链接 + 链接编号 */
    if (p === '/qq-groups' && method === 'GET') {
      const list = store.listQqGroups().map((x) => Object.assign({}, x, { url: '/qq-group-images/' + x.id, has_image: Number(x.size) > 0 }));
      ok(res, { list });
      return true;
    }
    if (p === '/qq-groups/batch' && method === 'POST') {
      const b = await readBody(req);
      const items = Array.isArray(b.items) ? b.items.slice(0, 500) : [];
      if (!items.length) { fail(res, '请填写要批量添加的内容'); return true; }
      const added = [];
      const failed = [];
      for (const it of items) {
        const code = String((it && it.code) || '').trim().slice(0, 40);
        const link = String((it && it.link) || '').trim().slice(0, 500);
        if (!code) { failed.push({ code: '(空)', msg: '链接编号为空' }); continue; }
        if (!/^https?:\/\/\S+$/i.test(link)) { failed.push({ code: code, msg: '链接格式不正确' }); continue; }
        const r = store.addQqGroup({ code: code, link: link, filename: '', mime: '', data: '' });
        if (!r.ok) failed.push({ code: code, msg: r.msg });
        else added.push({ id: r.id, code: code, link: link });
      }
      store.audit('批量添加QQ群', '成功 ' + added.length + ' 条', '失败 ' + failed.length + ' 条');
      ok(res, { added: added, failed: failed });
      return true;
    }
    if (p === '/qq-groups' && method === 'POST') {
      const b = await readBody(req);
      const code = String(b.code || '').trim().slice(0, 40);
      const link = String(b.link || '').trim().slice(0, 500);
      if (!code) { fail(res, '请填写链接编号'); return true; }
      if (!/^https?:\/\/\S+$/i.test(link)) { fail(res, '请填写以 http:// 或 https:// 开头的链接'); return true; }
      const dataUrl = String(b.dataUrl || '').trim();
      let filename = '';
      let mime = '';
      let b64 = '';
      if (dataUrl) {
        const mm = dataUrl.match(/^data:image\/(png|jpe?g|webp|gif);base64,([\s\S]+)$/i);
        if (!mm) { fail(res, '仅支持 PNG / JPG / WebP / GIF 图片'); return true; }
        const ext = mm[1].toLowerCase() === 'jpeg' ? 'jpg' : mm[1].toLowerCase();
        mime = 'image/' + (mm[1].toLowerCase() === 'jpeg' ? 'jpeg' : mm[1].toLowerCase());
        b64 = mm[2].replace(/\s+/g, '');
        const buf = Buffer.from(b64, 'base64');
        if (!buf.length) { fail(res, '图片内容为空'); return true; }
        if (buf.length > 8 * 1024 * 1024) { fail(res, '图片不能超过 8MB'); return true; }
        filename = String(b.filename || ('qq-group.' + ext)).trim().slice(0, 120) || ('qq-group.' + ext);
      }
      const r = store.addQqGroup({ code, link, filename, mime, data: b64 });
      if (!r.ok) { fail(res, r.msg); return true; }
      store.audit('上传QQ群', '编号 ' + code + '（ID ' + r.id + '）', '图片 + 链接 ' + link);
      ok(res, { id: r.id, url: '/qq-group-images/' + r.id, code, link });
      return true;
    }
    const qgm = p.match(/^\/qq-groups\/(\d+)$/);
    if (qgm && method === 'POST') {
      const b = await readBody(req);
      const r = store.updateQqGroup(Number(qgm[1]), { code: b.code, link: b.link });
      if (!r.ok) { fail(res, r.msg); return true; }
      store.audit('修改QQ群', 'ID ' + r.id, '链接编号/链接更新');
      ok(res, { id: r.id });
      return true;
    }
    if (qgm && method === 'DELETE') {
      const r = store.deleteQqGroup(Number(qgm[1]));
      if (!r.ok) { fail(res, r.msg); return true; }
      store.audit('删除QQ群', 'ID ' + r.id, '');
      ok(res, { id: r.id });
      return true;
    }

    if (p === '/upload' && method === 'POST') {
      const b = await readBody(req);
      const dataUrl = String(b.dataUrl || '');
      const mm = dataUrl.match(/^data:image\/(png|jpe?g|webp|gif);base64,([\s\S]+)$/i);
      if (!mm) return fail(res, '仅支持 PNG / JPG / WebP / GIF 图片');
      const ext = mm[1].toLowerCase() === 'jpeg' ? 'jpg' : mm[1].toLowerCase();
      const buf = Buffer.from(mm[2], 'base64');
      if (!buf.length) return fail(res, '图片内容为空');
      if (buf.length > 8 * 1024 * 1024) return fail(res, '图片不能超过 8MB');
      const uploadDir = path.join(rootDir, 'admin_uploads');
      fs.mkdirSync(uploadDir, { recursive: true });
      const name = 'img_' + Date.now() + '_' + Math.floor(1000 + Math.random() * 9000) + '.' + ext;
      fs.writeFileSync(path.join(uploadDir, name), buf);
      return ok(res, { url: '/admin-uploads/' + name, filename: name, size: buf.length });
    }

    return fail(res, '接口不存在', 404, 404);
  }

  /* ---------- 离线版模拟发布出租：保存到账号列表 ---------- */
  function addPublishedAccount(payload) {
    const d = load();
    const used = new Set(d.accounts.map(a => String(a.redeem_code || '')));
    const maxId = d.accounts.reduce((m, a) => Math.max(m, Number(a.id) || 0), 0);
    const id = maxId + 1;
    const p = payload && typeof payload === 'object' ? payload : {};
    const gold = Number(p.gold_coin) || 0;
    const slots = p.insurance_slots != null ? String(p.insurance_slots) : '';
    const stamina = p.stamina != null ? String(p.stamina) : '';
    const weight = p.carry_weight != null ? String(p.carry_weight) : '';
    let name = String(p.name || p.title || '').trim();
    if (!name) {
      name = (gold ? gold + 'm' : '') + (slots ? slots + '格' : '') + (stamina ? stamina + '体' : '') + (weight ? weight + '负' : '');
      if (!name) name = '新发布账号 #' + id;
    }
    const acc = {
      id,
      name,
      game: '三角洲行动',
      price: Number(p.salesprice) || Number(p.account_price) || 0,
      deposit: Number(p.deposit_price) || 0,
      seller: '超级管理员',
      gold_coin: p.gold_coin != null ? p.gold_coin : '',
      insurance_slots: slots,
      stamina,
      carry_weight: weight,
      decontamination: p.decontamination != null ? String(p.decontamination) : '',
      diving_center: p.diving_center != null ? String(p.diving_center) : '',
      knife_skin: p.knife_skin || '无',
      red_skin: p.red_skin || '无',
      gold_skin: p.gold_skin || '无',
      login_method: p.login_method || '',
      images: p.images || '',
      status: '待审核',
      redeem_code: genUniqueCode(used),
      remark: '离线版模拟发布',
      source: 'published',
      payload: p,
      updated_at: nowStr(),
      created_at: nowStr(),
    };
    d.accounts.unshift(acc);
    addAudit('发布出租（离线模拟）', `${acc.name}（ID ${acc.id}）`, `租金 ¥${acc.price}，兑换码 ${acc.redeem_code}`);
    save();
    return acc;
  }
  function getPublishedAccounts() { return load().accounts.filter(a => a.source === 'published'); }
  function getPublishedAccount(id) { return load().accounts.find(a => Number(a.id) === Number(id) && a.source === 'published') || null; }
  function removePublishedAccount(id) {
    const d = load();
    const idx = d.accounts.findIndex(a => Number(a.id) === Number(id) && a.source === 'published');
    if (idx < 0) return false;
    const acc = d.accounts[idx];
    d.accounts.splice(idx, 1);
    addAudit('删除发布账号（离线模拟）', `${acc.name}（ID ${acc.id}）`, '离线版模拟发布账号已删除');
    save();
    return true;
  }

  /* ---------- 离线版模拟幸运抽奖 / 签到 ---------- */
  function lotteryDraw(prize) {
    const d = load();
    ensureLottery(d);
    if (Number(d.lottery.chances) <= 0) return { ok: false, chances: 0 };
    d.lottery.chances = Number(d.lottery.chances) - 1;
    const won = !!(prize && prize.prize_type !== 'none');
    const pname = won ? String(prize.name || '奖品') : '谢谢参与';
    if (won) {
      const nextId = d.lottery.wins.length ? (Number(d.lottery.wins[0].id) || 0) + 1 : 1;
      d.lottery.wins.unshift({ id: nextId, user: '超级管理员', prize: pname, time: nowStr() });
      if (d.lottery.wins.length > 50) d.lottery.wins.length = 50;
    }
    addAudit('幸运抽奖（离线模拟）', '幸运抽奖', '抽中：' + pname + '，剩余次数 ' + d.lottery.chances);
    save();
    return { ok: true, chances: d.lottery.chances };
  }
  function getLotteryChances() {
    const d = load();
    ensureLottery(d);
    return Number(d.lottery.chances) || 0;
  }
  function getLotteryWins() {
    const d = load();
    ensureLottery(d);
    return d.lottery.wins.slice();
  }

  return {
    handle,
    getSettings: () => load().settings,
    getEnabledBanners: () => load().banners.filter(b => b.status === '启用').slice().sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0) || a.id - b.id),
    getBanners: () => load().banners,
    addPublishedAccount,
    getPublishedAccounts,
    getPublishedAccount,
    removePublishedAccount,
    lotteryDraw,
    getLotteryChances,
    getLotteryWins,
    findUserByPhone,
    findUserByAccount,
    getUserByToken,
    checkSmsRate,
    saveSmsCode,
    consumeSmsCode,
    registerUser,
    loginUser,
    ensureUserToken,
  };
}

module.exports = { createAdminServer, ADMIN_TOKEN };
