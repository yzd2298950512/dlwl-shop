/* 东来网络 · 真实业务数据层（SQLite） */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

function nowStr(d) {
  const t = d instanceof Date ? d : (d ? new Date(d) : new Date());
  const p = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}`;
}
function fmtTs(sec) {
  if (!sec) return '';
  return nowStr(new Date(Number(sec) * 1000));
}
function yuan(cents) { return (Number(cents || 0) / 100).toFixed(2); }
function toCents(v) {
  const n = Number(String(v == null ? '' : v).replace(/[^\d.-]/g, ''));
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}
function hashPassword(pwd) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pwd), salt, 32).toString('hex');
  return 'scrypt$' + salt + '$' + hash;
}
function verifyPassword(pwd, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const actual = crypto.scryptSync(String(pwd), parts[1], 32);
    const expect = Buffer.from(parts[2], 'hex');
    return actual.length === expect.length && crypto.timingSafeEqual(actual, expect);
  } catch (e) { return false; }
}
function randomToken(prefix) {
  return (prefix || 'dlwl_') + crypto.randomBytes(24).toString('hex');
}
function maskMobile(m) {
  const s = String(m || '');
  return s.length === 11 ? s.slice(0, 3) + '****' + s.slice(7) : s;
}

const STATE_TEXT = {
  '-1': '已取消', '0': '待支付', '1': '待交付', '2': '进行中', '3': '已完成', '4': '已完成',
  '5': '退款中', '6': '已退款', '20': '租赁中', '26': '待号主确认', '30': '已完成', '50': '待结算', '52': '待结算'
};

function createStore(rootDir) {
  const dataDir = path.join(rootDir, 'data');
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dataDir, 'shop.sqlite'));
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=NORMAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mobile TEXT UNIQUE NOT NULL,
      username TEXT UNIQUE,
      password TEXT NOT NULL,
      nickname TEXT NOT NULL DEFAULT '',
      avatar TEXT DEFAULT '',
      role TEXT NOT NULL DEFAULT '普通用户',
      is_admin INTEGER NOT NULL DEFAULT 0,
      balance_cents INTEGER NOT NULL DEFAULT 0,
      frozen_cents INTEGER NOT NULL DEFAULT 0,
      vip_level INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT '正常',
      invite_code TEXT DEFAULT '',
      remark TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      last_login_at TEXT DEFAULT '',
      real_name TEXT DEFAULT '',
      idcard_type INTEGER DEFAULT 1,
      idcard_no TEXT DEFAULT '',
      user_identity INTEGER DEFAULT 0,
      idcard_status INTEGER DEFAULT 0,
      check_reason TEXT DEFAULT '',
      bio TEXT DEFAULT '',
      register_ip TEXT DEFAULT '',
      last_ip TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS blacklist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      value TEXT NOT NULL,
      user_id INTEGER DEFAULT 0,
      nickname TEXT DEFAULT '',
      reason TEXT DEFAULT '',
      created_by TEXT DEFAULT '管理员',
      created_at TEXT NOT NULL,
      UNIQUE(type, value)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      game TEXT DEFAULT '三角洲行动',
      category_id TEXT DEFAULT '',
      product_type INTEGER DEFAULT 1,
      price_cents INTEGER DEFAULT 0,
      deposit_cents INTEGER DEFAULT 0,
      rental_hours INTEGER DEFAULT 24,
      rental_period_text TEXT DEFAULT '',
      login_method TEXT DEFAULT '',
      images TEXT DEFAULT '',
      payload TEXT DEFAULT '{}',
      publish_no TEXT DEFAULT '',
      account TEXT DEFAULT '',
      password TEXT DEFAULT '',
      status TEXT DEFAULT 'pending',
      admin_remark TEXT DEFAULT '',
      scan_num INTEGER DEFAULT 0,
      want_num INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      reviewed_at TEXT DEFAULT '',
      refreshtime TEXT DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_products_user ON products(user_id);
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no TEXT UNIQUE NOT NULL,
      user_id INTEGER NOT NULL,
      seller_user_id INTEGER DEFAULT 0,
      product_id INTEGER DEFAULT 0,
      product_name TEXT DEFAULT '',
      game TEXT DEFAULT '',
      image TEXT DEFAULT '',
      rent_cents INTEGER DEFAULT 0,
      deposit_cents INTEGER DEFAULT 0,
      pay_cents INTEGER DEFAULT 0,
      hours INTEGER DEFAULT 24,
      state INTEGER DEFAULT 0,
      order_status INTEGER DEFAULT 0,
      pay_status INTEGER DEFAULT 0,
      pay_type INTEGER DEFAULT 0,
      paytime TEXT DEFAULT '',
      paytime_ts INTEGER DEFAULT 0,
      expire_ts INTEGER DEFAULT 0,
      start_ts INTEGER DEFAULT 0,
      lease_expire_ts INTEGER DEFAULT 0,
      finish_ts INTEGER DEFAULT 0,
      freight_status INTEGER DEFAULT 1,
      receipt_status INTEGER DEFAULT 0,
      refund_status INTEGER DEFAULT 0,
      snapshot TEXT DEFAULT '{}',
      credentials TEXT DEFAULT '',
      remark TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_orders_product_state ON orders(product_id,state);
    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
    CREATE INDEX IF NOT EXISTS idx_orders_seller ON orders(seller_user_id);
    CREATE TABLE IF NOT EXISTS wallet_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      type INTEGER NOT NULL DEFAULT 0,
      amount_cents INTEGER NOT NULL DEFAULT 0,
      balance_after_cents INTEGER NOT NULL DEFAULT 0,
      order_id INTEGER DEFAULT 0,
      order_no TEXT DEFAULT '',
      remark TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wallet_user ON wallet_logs(user_id);
    CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT, time TEXT NOT NULL, action TEXT NOT NULL, target TEXT DEFAULT '', detail TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS engagement (
      user_id INTEGER PRIMARY KEY, sign_days INTEGER DEFAULT 0, last_sign TEXT DEFAULT '', points INTEGER DEFAULT 0, lottery_chances INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS lottery_wins (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER DEFAULT 0, user TEXT DEFAULT '', prize TEXT DEFAULT '', time TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS listing_fees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER UNIQUE NOT NULL,
      user_id INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL DEFAULT 300,
      pay_status INTEGER NOT NULL DEFAULT 0,
      pay_type INTEGER NOT NULL DEFAULT 0,
      paid_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_listing_fees_user ON listing_fees(user_id);
    CREATE TABLE IF NOT EXISTS favorites (
      user_id INTEGER NOT NULL, product_id INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(user_id, product_id)
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT DEFAULT '', content TEXT DEFAULT '', is_read INTEGER DEFAULT 0, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_messages_user ON messages(user_id, is_read);
    CREATE TABLE IF NOT EXISTS user_follows (
      user_id INTEGER NOT NULL, target_user_id INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(user_id, target_user_id)
    );
    CREATE TABLE IF NOT EXISTS product_views (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, product_id INTEGER NOT NULL, view_time INTEGER NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_product_views_user ON product_views(user_id);
    CREATE TABLE IF NOT EXISTS user_addresses (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT DEFAULT '', mobile TEXT DEFAULT '',
      province_id INTEGER DEFAULT 0, city_id INTEGER DEFAULT 0, region_id INTEGER DEFAULT 0, address TEXT DEFAULT '',
      is_default INTEGER DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS forum_topics (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT DEFAULT '', icon TEXT DEFAULT '',
      member_count INTEGER DEFAULT 0, post_count INTEGER DEFAULT 0, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS topic_members (
      user_id INTEGER NOT NULL, topic_id INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(user_id, topic_id)
    );
    CREATE TABLE IF NOT EXISTS forum_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, topic_id INTEGER DEFAULT 0,
      content TEXT DEFAULT '', images TEXT DEFAULT '', status TEXT DEFAULT 'approved',
      like_count INTEGER DEFAULT 0, collection_count INTEGER DEFAULT 0, comment_count INTEGER DEFAULT 0,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS forum_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
      content TEXT DEFAULT '', created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS forum_actions (
      user_id INTEGER NOT NULL, target_type TEXT NOT NULL, target_id INTEGER NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY(user_id, target_type, target_id)
    );
    CREATE TABLE IF NOT EXISTS club_applies (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, company_name TEXT DEFAULT '', club_name TEXT DEFAULT '',
      player_count INTEGER DEFAULT 0, contact TEXT DEFAULT '', contact_mobile TEXT DEFAULT '', benefit_type INTEGER DEFAULT 0,
      remark TEXT DEFAULT '', status TEXT DEFAULT 'pending', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS appeals (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, order_id INTEGER DEFAULT 0, order_product_id INTEGER DEFAULT 0,
      course INTEGER DEFAULT 1, reason TEXT DEFAULT '', content TEXT DEFAULT '', images TEXT DEFAULT '', price TEXT DEFAULT '',
      status TEXT DEFAULT 'pending', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS aftersales (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL, user_id INTEGER NOT NULL, type TEXT DEFAULT 'refund',
      reason TEXT DEFAULT '', content TEXT DEFAULT '', amount_cents INTEGER DEFAULT 0, status TEXT DEFAULT 'pending',
      remark TEXT DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS order_consumptions (
      order_id INTEGER PRIMARY KEY, detail TEXT DEFAULT '[]', price_cents INTEGER DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS withdrawals (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, amount_cents INTEGER NOT NULL, type TEXT DEFAULT 'balance',
      account TEXT DEFAULT '', remark TEXT DEFAULT '', status TEXT DEFAULT 'pending', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dai_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_no TEXT UNIQUE NOT NULL, user_id INTEGER NOT NULL, player_id INTEGER DEFAULT 0,
      category_id INTEGER DEFAULT 0, title TEXT DEFAULT '', service_type TEXT DEFAULT '', game_zone TEXT DEFAULT '',
      amount_cents INTEGER DEFAULT 0, deposit_cents INTEGER DEFAULT 0, pay_cents INTEGER DEFAULT 0,
      status TEXT DEFAULT 'pending', pay_status INTEGER DEFAULT 0, progress TEXT DEFAULT '', data TEXT DEFAULT '{}',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_dai_orders_user ON dai_orders(user_id);
    CREATE TABLE IF NOT EXISTS dai_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, player_class TEXT DEFAULT 'A', game_zone TEXT DEFAULT 'pc',
      real_name TEXT DEFAULT '', mobile TEXT DEFAULT '', idcard_no TEXT DEFAULT '', status TEXT DEFAULT 'pending',
      pay_status INTEGER DEFAULT 0, data TEXT DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dai_onboard (
      user_id INTEGER PRIMARY KEY, deposit_paid INTEGER DEFAULT 0, sign_fee_paid INTEGER DEFAULT 0, cheat_fee_paid INTEGER DEFAULT 0,
      status TEXT DEFAULT 'pending', data TEXT DEFAULT '{}', updated_at TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS dai_players (
      user_id INTEGER PRIMARY KEY, player_class TEXT DEFAULT 'A', game_zone TEXT DEFAULT 'pc', status TEXT DEFAULT 'idle',
      rating REAL DEFAULT 5, order_count INTEGER DEFAULT 0, skills TEXT DEFAULT '[]', updated_at TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS game_import_sessions (
      session_id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, type TEXT DEFAULT 'qq', status TEXT DEFAULT 'pending',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS invite_visits (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER DEFAULT 0, inviter_id INTEGER DEFAULT 0, path TEXT DEFAULT '',
      ip TEXT DEFAULT '', created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS media_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL DEFAULT 'account',
      filename TEXT NOT NULL DEFAULT '',
      mime TEXT NOT NULL DEFAULT 'image/png',
      size INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      sort INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_media_images_kind ON media_images(kind);
    CREATE TABLE IF NOT EXISTS qq_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL DEFAULT '',
      link TEXT NOT NULL DEFAULT '',
      filename TEXT NOT NULL DEFAULT '',
      mime TEXT NOT NULL DEFAULT 'image/png',
      size INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL DEFAULT '',
      sort INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_qq_groups_code ON qq_groups(code);
  `);

  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);

  /* 旧库补充实名认证相关字段 */
  (function migrateRealnameColumns() {
    const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
    const extra = {
      real_name: "TEXT DEFAULT ''", idcard_type: 'INTEGER DEFAULT 1', idcard_no: "TEXT DEFAULT ''",
      user_identity: 'INTEGER DEFAULT 0', idcard_status: 'INTEGER DEFAULT 0', check_reason: "TEXT DEFAULT ''", bio: "TEXT DEFAULT ''"
    };
    for (const [col, def] of Object.entries(extra)) {
      if (!cols.includes(col)) db.exec('ALTER TABLE users ADD COLUMN ' + col + ' ' + def);
    }
    const more = {
      register_ip: "TEXT DEFAULT ''", last_ip: "TEXT DEFAULT ''", display_uid: "TEXT DEFAULT ''",
      wework_userid: "TEXT DEFAULT ''", wework_bound: 'INTEGER DEFAULT 0', ai_cs_ack: 'INTEGER DEFAULT 0'
    };
    for (const [col, def] of Object.entries(more)) {
      if (!cols.includes(col)) db.exec('ALTER TABLE users ADD COLUMN ' + col + ' ' + def);
    }
    const pcols = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
    if (!pcols.includes('publish_no')) db.exec("ALTER TABLE products ADD COLUMN publish_no TEXT DEFAULT ''");
    (function backfillPublishNo() {
      const rows = db.prepare("SELECT id FROM products WHERE publish_no IS NULL OR publish_no=''").all();
      for (const r of rows) {
        let no;
        do { no = 'A' + String(Math.floor(100000 + Math.random() * 900000)); } while (db.prepare('SELECT id FROM products WHERE publish_no=?').get(no));
        db.prepare('UPDATE products SET publish_no=? WHERE id=?').run(no, r.id);
      }
    })();
  })();
  function tx(work) {
    db.exec('BEGIN IMMEDIATE');
    try { const v = work(); db.exec('COMMIT'); return v; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  /* ---------- 默认图片库（账号发布未上传图片时使用） ---------- */
  (function seedDefaultAccountImage() {
    try {
      if (get("SELECT id FROM media_images WHERE kind='account' LIMIT 1")) return;
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">'
        + '<rect width="800" height="500" fill="#fff6fa"/>'
        + '<rect x="24" y="24" width="752" height="452" rx="28" fill="#ffeaf4" stroke="#f2b7d5" stroke-width="3"/>'
        + '<circle cx="400" cy="180" r="54" fill="#f6c4dc"/>'
        + '<path d="M322 312c14-52 46-78 78-78s64 26 78 78" fill="#f6c4dc"/>'
        + '<text x="400" y="392" text-anchor="middle" font-family="Microsoft YaHei,PingFang SC,sans-serif" font-size="34" font-weight="700" fill="#d94f92">东来网络商行</text>'
        + '<text x="400" y="438" text-anchor="middle" font-family="Microsoft YaHei,PingFang SC,sans-serif" font-size="22" fill="#a57995">系统默认账号图片</text>'
        + '</svg>';
      const b64 = Buffer.from(svg, 'utf8').toString('base64');
      run('INSERT INTO media_images(kind,filename,mime,size,data,is_default,sort,created_at) VALUES(?,?,?,?,?,?,?,?)',
        'account' , 'default-account.svg', 'image/svg+xml', Buffer.byteLength(svg, 'utf8'), b64, 1, 0, nowStr());
    } catch (e) {}
  })();
  function listMediaImages(kind) {
    return all('SELECT id,kind,filename,mime,size,is_default,sort,created_at FROM media_images WHERE kind=? ORDER BY sort ASC, id DESC', kind || 'account');
  }
  function getMediaImage(id, withData) {
    const row = get('SELECT * FROM media_images WHERE id=?', Number(id) || 0);
    if (!row) return null;
    if (withData) return row;
    const out = { ...row };
    delete out.data;
    return out;
  }
  function getDefaultMediaImage(kind) {
    const k = kind || 'account';
    return get('SELECT * FROM media_images WHERE kind=? AND is_default=1 ORDER BY id DESC LIMIT 1', k)
      || get('SELECT * FROM media_images WHERE kind=? ORDER BY id DESC LIMIT 1', k) || null;
  }
  function defaultAccountImageUrl() {
    const row = getDefaultMediaImage('account');
    return row ? '/default-images/' + row.id : '';
  }
  function addMediaImage(entry) {
    const e = entry || {};
    const kind = String(e.kind || 'account').trim() || 'account';
    const filename = String(e.filename || '').trim();
    const mime = String(e.mime || 'image/png').trim() || 'image/png';
    const data = String(e.data || '').trim();
    if (!data) return 0;
    return tx(() => {
      const now = nowStr();
      const cnt = get('SELECT COUNT(*) AS c FROM media_images WHERE kind=?', kind);
      const wantDefault = e.setDefault === true || !Number(cnt && cnt.c);
      if (wantDefault) run('UPDATE media_images SET is_default=0 WHERE kind=?', kind);
      const r = run('INSERT INTO media_images(kind,filename,mime,size,data,is_default,sort,created_at) VALUES(?,?,?,?,?,?,?,?)',
        kind, filename, mime, Math.floor(data.length * 3 / 4), data, wantDefault ? 1 : 0, 0, now);
      return Number(r.lastInsertRowid) || 0;
    });
  }
  function setDefaultMediaImage(id, kind) {
    return tx(() => {
      const row = get('SELECT * FROM media_images WHERE id=?', Number(id) || 0);
      if (!row) return { ok: false, msg: '图片不存在' };
      if (kind && row.kind !== kind) return { ok: false, msg: '图片类型不匹配' };
      run('UPDATE media_images SET is_default=0 WHERE kind=?', row.kind);
      run('UPDATE media_images SET is_default=1 WHERE id=?', row.id);
      return { ok: true, id: row.id };
    });
  }
  function deleteMediaImage(id) {
    return tx(() => {
      const row = get('SELECT * FROM media_images WHERE id=?', Number(id) || 0);
      if (!row) return { ok: false, msg: '图片不存在' };
      run('DELETE FROM media_images WHERE id=?', row.id);
      if (Number(row.is_default) === 1) {
        const next = get('SELECT * FROM media_images WHERE kind=? ORDER BY id DESC LIMIT 1', row.kind);
        if (next) run('UPDATE media_images SET is_default=1 WHERE id=?', next.id);
      }
      return { ok: true, id: row.id };
    });
  }

  /* ---------- QQ群（后台手动上传：图片 + 对应链接 + 链接编号） ---------- */
  function listQqGroups() {
    return all('SELECT id,code,link,filename,mime,size,sort,created_at FROM qq_groups ORDER BY sort ASC, id DESC');
  }
  function getQqGroup(id, withData) {
    const row = get('SELECT * FROM qq_groups WHERE id=?', Number(id) || 0);
    if (!row) return null;
    if (withData) return row;
    const out = { ...row };
    delete out.data;
    return out;
  }
  function addQqGroup(entry) {
    const e = entry || {};
    const code = String(e.code || '').trim();
    const link = String(e.link || '').trim();
    const data = String(e.data || '').trim();
    if (!code) return { ok: false, msg: '请填写链接编号' };
    if (!link) return { ok: false, msg: '请填写链接' };
    if (get('SELECT id FROM qq_groups WHERE code=?', code)) return { ok: false, msg: '链接编号已存在：' + code };
    try {
      return tx(() => {
        const r = run('INSERT INTO qq_groups(code,link,filename,mime,size,data,sort,created_at) VALUES(?,?,?,?,?,?,?,?)',
          code, link, String(e.filename || '').trim().slice(0, 120), String(e.mime || 'image/png').trim() || 'image/png',
          Math.floor(data.length * 3 / 4), data, 0, nowStr());
        return { ok: true, id: Number(r.lastInsertRowid) || 0 };
      });
    } catch (err) {
      return { ok: false, msg: '保存失败：' + (err && err.message ? err.message : '未知错误') };
    }
  }
  function updateQqGroup(id, patchData) {
    const row = get('SELECT * FROM qq_groups WHERE id=?', Number(id) || 0);
    if (!row) return { ok: false, msg: '记录不存在' };
    const p = patchData || {};
    const code = String(p.code == null ? row.code : p.code).trim();
    const link = String(p.link == null ? row.link : p.link).trim();
    if (!code) return { ok: false, msg: '请填写链接编号' };
    if (!link) return { ok: false, msg: '请填写链接' };
    if (get('SELECT id FROM qq_groups WHERE code=? AND id<>?', code, row.id)) return { ok: false, msg: '链接编号已存在：' + code };
    try {
      run('UPDATE qq_groups SET code=?, link=? WHERE id=?', code, link, row.id);
      return { ok: true, id: row.id };
    } catch (err) {
      return { ok: false, msg: '保存失败：' + (err && err.message ? err.message : '未知错误') };
    }
  }
  function deleteQqGroup(id) {
    const row = get('SELECT id FROM qq_groups WHERE id=?', Number(id) || 0);
    if (!row) return { ok: false, msg: '记录不存在' };
    run('DELETE FROM qq_groups WHERE id=?', row.id);
    return { ok: true, id: row.id };
  }

  function audit(action, target, detail) {
    try { run('INSERT INTO audit(time,action,target,detail) VALUES(?,?,?,?)', nowStr(), String(action || ''), String(target || ''), String(detail || '')); } catch (e) {}
    try {
      const c = get('SELECT COUNT(*) AS c FROM audit');
      if (c && c.c > 2000) run('DELETE FROM audit WHERE id <= (SELECT MAX(id) - 1000 FROM audit)');
    } catch (e) {}
  }
  function message(userId, title, content) {
    if (!userId) return;
    try { run('INSERT INTO messages(user_id,title,content,is_read,created_at) VALUES(?,?,?,0,?)', userId, String(title || ''), String(content || ''), nowStr()); } catch (e) {}
  }

  /* ---------- 初始化：管理员账号 + 迁移离线旧数据 ---------- */
  function seed() {
    const admin = get("SELECT id FROM users WHERE is_admin=1 LIMIT 1");
    if (!admin) {
      run('INSERT INTO users(mobile,username,password,nickname,role,is_admin,status,invite_code,remark,created_at) VALUES(?,?,?,?,?,1,?,?,?,?)',
        '13800000000', 'admin', hashPassword('admin123456'), '超级管理员', '超级管理员', '正常', 'ADMIN888', '平台超级管理员', nowStr());
    }
    migrateLegacy();
  }
  function migrateLegacy() {
    const flag = get("SELECT v FROM (SELECT 'x' AS k, '' AS v) WHERE 0");
    void flag;
    const marker = path.join(dataDir, '.legacy_migrated');
    if (fs.existsSync(marker)) return;
    try {
      const legacyFile = path.join(rootDir, 'admin_data.json');
      if (fs.existsSync(legacyFile)) {
        const j = JSON.parse(fs.readFileSync(legacyFile, 'utf8'));
        if (Array.isArray(j.users)) {
          for (const u of j.users) {
            if (!u || !u.password_hash || !/^1[3-9]\d{9}$/.test(String(u.mobile || ''))) continue;
            if (get('SELECT id FROM users WHERE mobile=?', String(u.mobile))) continue;
            const token = String(u.token || '');
            const pass = String(u.password_hash || '');
            // 旧格式 salt:sha256 → 转为不可逆随机密码（需通过重置密码设置新密码）
            const stored = /^scrypt\$/.test(pass) ? pass : hashPassword(crypto.randomBytes(12).toString('hex'));
            const r = run('INSERT INTO users(mobile,username,password,nickname,role,balance_cents,status,invite_code,remark,created_at,last_login_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
              String(u.mobile), String(u.username || u.mobile), stored, String(u.nickname || ('用户' + String(u.mobile).slice(-4))), '普通用户',
              Math.round(Number(u.balance || 0) * 100), u.status === '禁用' ? '禁用' : '正常', 'U' + String(u.id || 0).padStart(5, '0'), '由离线旧数据迁移', String(u.created_at || nowStr()), String(u.last_login_at || ''));
            if (token && r && r.lastInsertRowid) {
              run('INSERT OR REPLACE INTO sessions(token,user_id,created_at,expires_at) VALUES(?,?,?,?)', token, Number(r.lastInsertRowid), nowStr(), Date.now() + 30 * 86400000);
            }
          }
        }
        if (Array.isArray(j.accounts)) {
          const admin = get('SELECT id FROM users WHERE is_admin=1 LIMIT 1');
          for (const a of j.accounts) {
            if (!a || a.source !== 'published') continue;
            const payload = a.payload && typeof a.payload === 'object' ? a.payload : {};
            const r = run('INSERT INTO products(user_id,name,game,price_cents,deposit_cents,images,payload,account,password,status,created_at,updated_at,refreshtime) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
              admin ? admin.id : 1, String(a.name || '未命名账号'), String(a.game || '三角洲行动'), toCents(a.price), toCents(a.deposit), String(a.images || ''),
              JSON.stringify(payload), String(payload.game_account || payload.account || ''), String(payload.game_password || payload.password || ''),
              'pending', String(a.created_at || nowStr()), String(a.updated_at || nowStr()), String(a.created_at || nowStr()));
            audit('迁移旧发布账号', String(a.name || ''), '已迁入真实数据库，状态：待审核 #' + (r && r.lastInsertRowid));
          }
        }
      }
    } catch (e) { try { audit('旧数据迁移失败', 'admin_data.json', String(e && e.message || e)); } catch (e2) {} }
    try { fs.writeFileSync(marker, nowStr(), 'utf8'); } catch (e) {}
  }

  /* ---------- 云股东邀请分红：表结构与邀请人字段 ---------- */
  const SHAREHOLDER_RATE = 0.05;
  (function migrateInviterColumn() {
    try {
      const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
      if (cols.indexOf('inviter_id') < 0) db.exec('ALTER TABLE users ADD COLUMN inviter_id INTEGER NOT NULL DEFAULT 0');
    } catch (e) {}
  })();
  (function ensureShareholderTable() {
    try {
      const info = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='shareholder_income'").get();
      if (info && String(info.sql || '').indexOf('source_user_id') < 0) {
        const cnt = db.prepare('SELECT COUNT(*) AS c FROM shareholder_income').get();
        if (!Number(cnt && cnt.c)) db.exec('DROP TABLE shareholder_income');
      }
    } catch (e) {}
  })();
  db.exec(`CREATE TABLE IF NOT EXISTS shareholder_income (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL,
    source_user_id INTEGER NOT NULL DEFAULT 0,
    buyer_id INTEGER NOT NULL DEFAULT 0,
    inviter_id INTEGER NOT NULL,
    base_cents INTEGER NOT NULL DEFAULT 0,
    amount_cents INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK(status IN ('held','released','void')),
    created TEXT NOT NULL,
    updated TEXT NOT NULL,
    UNIQUE(order_id, source_user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_shincome_inviter ON shareholder_income(inviter_id,status);
  CREATE INDEX IF NOT EXISTS idx_shincome_order ON shareholder_income(order_id);`);

  seed();
  try { run("ALTER TABLE products ADD COLUMN qr_content TEXT DEFAULT ''"); } catch (e) {}
  try { run("ALTER TABLE products ADD COLUMN qr_path TEXT DEFAULT ''"); } catch (e) {}
  try { run("ALTER TABLE users ADD COLUMN mobile_verified INTEGER DEFAULT 0"); } catch (e) {}
  try { run("ALTER TABLE orders ADD COLUMN handover_seller_ready INTEGER NOT NULL DEFAULT 0"); } catch (e) {}
  try { run("ALTER TABLE orders ADD COLUMN handover_buyer_ready INTEGER NOT NULL DEFAULT 0"); } catch (e) {}
  try {
    run("UPDATE users SET role='俱乐部打手' WHERE role='俱乐部'");
    run("UPDATE users SET role='出租方' WHERE role='普通用户'");
    run("UPDATE users SET role='出租方' WHERE role IS NULL OR role=''");
  } catch (e) {}
  const sms=require('./sms-service')({db,raw:{get,run,tx},findUserByMobile,isBlacklisted});
  // 租金单独记账。用户的 frozen_cents 属于原有佣金，可转出，不能用于保管待结算租金。
  db.exec(`CREATE TABLE IF NOT EXISTS rental_income (
    order_id INTEGER PRIMARY KEY, seller_id INTEGER NOT NULL, amount INTEGER NOT NULL CHECK(amount>=0),
    status TEXT NOT NULL CHECK(status IN ('held','released','void')), created TEXT NOT NULL, updated TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS rental_income_seller ON rental_income(seller_id,status)`);
  function incomeOf(id) {
    return get('SELECT * FROM rental_income WHERE order_id=?',id);
  }
  function holdRent(o,amount=o.rent_cents) {
    if (!o.seller_user_id || !amount) return;
    if (!Number.isSafeInteger(amount) || amount<0) throw Error('无效的租金');
    const now=nowStr();
    const deposit=Math.max(0,Number(o.deposit_cents||0));
    const r=run("INSERT OR IGNORE INTO rental_income VALUES(?,?,?,'held',?,?)",o.id,o.seller_user_id,amount,o.paytime||now,now);
    if (r.changes) {
      /* 冻结金额与订单一一对应：订单进行中 → 号主冻结金额 = 订单租金 + 押金 */
      run('UPDATE users SET frozen_cents=frozen_cents+? WHERE id=?',amount+deposit,o.seller_user_id);
      message(o.seller_user_id,'租金与押金已冻结','订单 '+o.order_no+' 租金 ¥'+yuan(amount)+(deposit>0?' + 押金 ¥'+yuan(deposit):'')+' 已计入冻结金额，后台完结后租金转入可用余额、押金退回买家。');
    }
  }
  // 兼容旧版已入账订单；旧兑换单仅在发码条件与当前商品一致时回填。
  tx(()=>{
    const hasCodes=get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rental_vouchers'");
    for(const o of all(`SELECT * FROM orders WHERE pay_status=1 AND state NOT IN (-1,6)
        AND refund_status<>2 AND seller_user_id>0 AND id NOT IN (SELECT order_id FROM rental_income)`)){
      const paid=get("SELECT SUM(amount_cents) n FROM wallet_logs WHERE order_id=? AND user_id=? AND kind='sale_income'",o.id,o.seller_user_id).n;
      if(paid>0){
        run("INSERT INTO rental_income VALUES(?,?,?,'released',?,?)",o.id,o.seller_user_id,paid,o.paytime||o.created_at,nowStr());
      }else if(o.pay_type===90 && hasCodes && ![3,30].includes(o.state)){
        const p=get('SELECT p.*,v.terms FROM products p JOIN rental_vouchers v ON p.id=v.product_id WHERE v.order_id=?',o.id);
        if(p && p.user_id===o.seller_user_id && p.terms===crypto.createHash('sha256').update(JSON.stringify([p.user_id,p.account,p.price_cents,p.deposit_cents,p.rental_hours])).digest('hex'))holdRent(o,p.price_cents);
      }else if(o.pay_type!==90 && ![3,30].includes(o.state))holdRent(o);
    }
  });
  function rentalTotals(row) {
    const s=get("SELECT SUM(amount) total,SUM(CASE WHEN status='held' THEN amount ELSE 0 END) held FROM rental_income WHERE seller_id=? AND status<>'void'",row.id);
    return {total_money:yuan(s.total||0),freeze_money:yuan(Number(row.frozen_cents||0))};
  }
  function frozenOrders(uid,page,size) {
    const p=Math.max(1,Math.floor(Number(page)||1)),ps=Math.max(1,Math.min(50,Math.floor(Number(size)||20)));
    const rows=all(`SELECT r.*,o.order_no,o.deposit_cents,u.nickname FROM rental_income r JOIN orders o ON o.id=r.order_id
      LEFT JOIN users u ON u.id=o.user_id WHERE r.seller_id=? AND r.status='held'
      ORDER BY r.order_id DESC`,uid).map(r=>{
        const deposit=Math.max(0,Number(r.deposit_cents||0));
        return {
          id:r.order_id,order_id:r.order_id,order_no:r.order_no,buyer_nickname:r.nickname||'',
          order_money:yuan(r.amount+deposit),commission_money:yuan(r.amount),deposit_money:yuan(deposit),money:yuan(r.amount+deposit),createtime_text:r.created,
          unfreezetime_text:'后台完结后',status_text:'冻结中',remark:deposit>0?'出租租金 + 押金':'出租租金',status:0
        };
      });
    /* 线下冻结（商品标记进行中但没有关联订单）同样展示在冻结明细里 */
    try {
      for (const s of all(`SELECT s.*,p.name,p.publish_no FROM product_settlements s JOIN products p ON p.id=s.product_id
          WHERE s.seller_id=? AND s.status='held' AND s.source='offline' AND s.amount_cents>0 ORDER BY s.updated DESC`,uid)) {
        rows.push({
          id:-s.product_id,order_id:-s.product_id,order_no:s.publish_no||('P'+s.product_id),buyer_nickname:'线下出租',
          order_money:yuan(s.amount_cents),commission_money:yuan(s.amount_cents),money:yuan(s.amount_cents),
          createtime_text:s.created,unfreezetime_text:'后台完结后',status_text:'冻结中',
          remark:'线下出租租金 · '+(s.name||''),status:0
        });
      }
    } catch (e) {}
    const total=rows.length;
    const data=rows.slice((p-1)*ps,(p-1)*ps+ps);
    return {total,data,rows:data,per_page:ps,current_page:p,last_page:Math.max(1,Math.ceil(total/ps))};
  }
  function releaseRent(o) {
    const r=incomeOf(o.id);
    if(!r || r.status!=='held')return 0;
    if(!o.pay_status || o.state!==3 || o.refund_status===2)throw Error('订单未完结');
    if(!run("UPDATE rental_income SET status='released',updated=? WHERE order_id=? AND status='held'",nowStr(),o.id).changes)return 0;
    const deposit=Math.max(0,Number(o.deposit_cents||0));
    run('UPDATE users SET frozen_cents=MAX(frozen_cents-?,0) WHERE id=?',r.amount+deposit,r.seller_id);
    const result=adjustBalance(r.seller_id,r.amount,'sale_income',1,'订单完结 · 租金到账 '+o.order_no,o.id,o.order_no);
    if(!result.ok)throw Error(result.msg);
    message(r.seller_id,'租金已到账','订单 '+o.order_no+' 已完结，租金 ¥'+yuan(r.amount)+' 已转入可用余额。');
    /* 押金原路退回买家（兑换码订单买家未实际支付押金，不退回） */
    if (deposit>0 && Number(o.user_id)>0 && Number(o.pay_type)!==90) {
      const back=adjustBalance(o.user_id,deposit,'deposit_refund',1,'订单完结 · 押金退回 '+o.order_no,o.id,o.order_no);
      if(back.ok)message(o.user_id,'押金已退回','订单 '+o.order_no+' 已完结，押金 ¥'+yuan(deposit)+' 已退回账户余额。');
    }
    return r.amount;
  }
  function voidRent(o) {
    const r=incomeOf(o.id);
    if(!r || r.status==='void')return;
    if(r.status==='released'){
      const result=adjustBalance(r.seller_id,-r.amount,'order_refund_seller',8,'订单退款扣回 '+o.order_no,o.id,o.order_no);
      if(!result.ok)throw Error('号主可用余额不足，无法扣回已结算租金');
    } else {
      /* 订单取消/退款：冻结的租金与押金一起退回 */
      run('UPDATE users SET frozen_cents=MAX(frozen_cents-?,0) WHERE id=?',r.amount+Math.max(0,Number(o.deposit_cents||0)),r.seller_id);
    }
    run("UPDATE rental_income SET status='void',updated=? WHERE order_id=?",nowStr(),o.id);
    message(r.seller_id,'订单收益已撤销','订单 '+o.order_no+' 的租金 ¥'+yuan(r.amount)+' 已撤销。');
  }
  /* ---------- 云股东邀请分红（买家侧 + 卖家侧，各按租金 5%） ---------- */
  function shareholderRows(orderId) {
    return all('SELECT * FROM shareholder_income WHERE order_id=?', Number(orderId) || 0);
  }
  function shareholderIncomeOf(orderId) {
    return get('SELECT * FROM shareholder_income WHERE order_id=? ORDER BY id LIMIT 1', Number(orderId) || 0) || null;
  }
  function inviterIdOf(uid) {
    const r = get('SELECT inviter_id FROM users WHERE id=?', Number(uid) || 0);
    return r ? (Number(r.inviter_id) || 0) : 0;
  }
  function bindInviter(userId, code) {
    const uid = Number(userId) || 0;
    const c = String(code || '').trim();
    if (!uid || !c) return { ok: false, msg: '缺少邀请码' };
    const u = userById(uid);
    if (!u) return { ok: false, msg: '用户不存在' };
    if (Number(u.inviter_id) > 0) return { ok: false, msg: '已绑定邀请人' };
    let inviter = get('SELECT id FROM users WHERE invite_code=? LIMIT 1', c);
    if (!inviter) {
      const nid = Number(String(c).replace(/^U0*/, ''));
      if (nid) inviter = get('SELECT id FROM users WHERE id=? LIMIT 1', nid);
    }
    if (!inviter || Number(inviter.id) === uid) return { ok: false, msg: '邀请码无效' };
    const r = run('UPDATE users SET inviter_id=? WHERE id=? AND inviter_id=0', inviter.id, uid);
    return r.changes ? { ok: true, inviter_id: inviter.id } : { ok: false, msg: '已绑定邀请人' };
  }
  function shareholderReleased(uid) {
    try {
      const s = get("SELECT COALESCE(SUM(amount_cents),0) c FROM shareholder_income WHERE inviter_id=? AND status='released'", Number(uid) || 0);
      return Number(s && s.c) || 0;
    } catch (e) { return 0; }
  }
  function shareholderTotals(uid) {
    const id = Number(uid) || 0;
    const s = get("SELECT COALESCE(SUM(CASE WHEN status='released' THEN amount_cents ELSE 0 END),0) rel, COALESCE(SUM(CASE WHEN status='held' THEN amount_cents ELSE 0 END),0) held FROM shareholder_income WHERE inviter_id=?", id) || {};
    return { released: Number(s.rel) || 0, held: Number(s.held) || 0 };
  }
  /* 单个被邀请人（买家/卖家）产生一笔冻结分红 */
  function issueShareholder(o, sourceUserId) {
    const sid = Number(sourceUserId) || 0;
    if (!sid) return 0;
    const base = Number((o && o.rent_cents) || 0);
    if (base <= 0) return 0;
    const inviterId = inviterIdOf(sid);
    if (!inviterId || inviterId === sid) return 0;
    const amount = Math.floor(base * SHAREHOLDER_RATE);
    if (amount <= 0) return 0;
    const now = nowStr();
    const r = run("INSERT OR IGNORE INTO shareholder_income(order_id,source_user_id,buyer_id,inviter_id,base_cents,amount_cents,status,created,updated) VALUES(?,?,?,?,?,?,'held',?,?)",
      o.id, sid, Number(o.user_id) || 0, inviterId, base, amount, o.paytime || now, now);
    if (r.changes) {
      message(inviterId, '云股东分红已冻结', '下级订单 ' + o.order_no + ' 产生分红 ¥' + yuan(amount) + '，订单完结后自动转为可提现佣金。');
    }
    return r.changes ? amount : 0;
  }
  /* 订单支付成功：买家和卖家两侧分别生成冻结分红 */
  function holdShareholder(o) {
    if (!o || !o.id || !o.pay_status) return 0;
    let sum = issueShareholder(o, o.user_id);
    if (Number(o.seller_user_id) && Number(o.seller_user_id) !== Number(o.user_id)) sum += issueShareholder(o, o.seller_user_id);
    return sum;
  }
  /* 订单完结：全部冻结分红解冻 -> 各邀请人可提现佣金（frozen_cents） */
  function releaseShareholder(o) {
    if (!o || !o.id) return 0;
    if (!o.pay_status || ![3, 4, 30].includes(Number(o.state)) || Number(o.refund_status) === 2) return 0;
    const rows = all("SELECT * FROM shareholder_income WHERE order_id=? AND status='held'", o.id);
    let sum = 0;
    for (const r of rows) {
      const now = nowStr();
      if (!run("UPDATE shareholder_income SET status='released',updated=? WHERE id=? AND status='held'", now, r.id).changes) continue;
      run('UPDATE users SET frozen_cents=frozen_cents+? WHERE id=?', r.amount_cents, r.inviter_id);
      const after = userById(r.inviter_id);
      try {
        run('INSERT INTO wallet_logs(user_id,kind,type,amount_cents,balance_after_cents,order_id,order_no,remark,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
          r.inviter_id, 'shareholder_commission', 1, Number(r.amount_cents) || 0, Number(after && after.frozen_cents) || 0,
          Number(o.id) || 0, o.order_no || '', '云股东分红 · 订单完结解冻', now);
      } catch (e) {}
      message(r.inviter_id, '云股东分红已到账', '订单 ' + (o.order_no || '') + ' 已完结，分红 ¥' + yuan(r.amount_cents) + ' 已转为可提现佣金。');
      sum += Number(r.amount_cents) || 0;
    }
    return sum;
  }
  /* 订单退款/取消：未解冻的分红作废 */
  function voidShareholder(o) {
    if (!o || !o.id) return 0;
    const rows = all("SELECT * FROM shareholder_income WHERE order_id=? AND status='held'", o.id);
    let sum = 0;
    for (const r of rows) {
      run("UPDATE shareholder_income SET status='void',updated=? WHERE id=? AND status='held'", nowStr(), r.id);
      message(r.inviter_id, '云股东分红已作废', '订单 ' + (o.order_no || '') + ' 已退款/取消，分红 ¥' + yuan(r.amount_cents) + ' 已作废。');
      sum += Number(r.amount_cents) || 0;
    }
    return sum;
  }
  function requestCompletion(id) {
    const r=run('UPDATE orders SET state=52,order_status=52,updated_at=? WHERE id=? AND pay_status=1 AND state IN (1,2,20,26,50,52)',nowStr(),id);
    return r.changes ? {ok:true} : {ok:false,msg:'订单当前不能申请结算'};
  }

  /* ---------- 用户 ---------- */
  function isRealnameVerified(u) {
    return !!(u && (Number(u.is_admin) === 1 || Number(u.user_identity) === 1 || Number(u.idcard_status) === 1));
  }
  function maskIdcard(s) {
    const v = String(s || '');
    return v.length >= 10 ? v.slice(0, 4) + '**********' + v.slice(-4) : v;
  }
  function myAuthData(u) {
    const verified = isRealnameVerified(u);
    return {
      check_status: verified ? 1 : 0, check_reason: String(u.check_reason || ''), is_admin: u.is_admin ? 1 : 0,
      real_name: verified ? (u.real_name || (u.is_admin ? '超级管理员' : '')) : '',
      idcard_type: Number(u.idcard_type) || 1, idcard_no: verified ? maskIdcard(u.idcard_no) : '',
      user: { id: u.id, idcard_status: verified ? 1 : 0, user_identity: verified ? 1 : 0, is_admin: u.is_admin ? 1 : 0 }
    };
  }
  function userProfileData(u, base) {
    const verified = isRealnameVerified(u);
    const userObj = Object.assign({}, base, { user_identity: verified ? 1 : 0, idcard_status: verified ? 1 : 0 });
    let auth = null;
    if (verified) {
      auth = {
        username: u.is_admin ? (u.real_name || '超级管理员') : (u.real_name || ''),
        idcard_type: Number(u.idcard_type) || 1,
        idcard_no: u.is_admin ? '' : maskIdcard(u.idcard_no),
        user: { id: u.id, user_identity: 1, idcard_status: 1 },
        check_status: 1, check_reason: String(u.check_reason || '')
      };
    }
    return Object.assign({}, base, { user: userObj, auth, check_reason: String(u.check_reason || '') });
  }
  function markRealnameVerified(userId, info) {
    const u = userById(userId);
    if (!u) return null;
    const d = info || {};
    run("UPDATE users SET real_name=?, idcard_type=?, idcard_no=?, user_identity=1, idcard_status=1, check_reason='' WHERE id=?",
      String(d.real_name || u.real_name || '').trim().slice(0, 40),
      Number(d.idcard_type) || Number(u.idcard_type) || 1,
      String(d.idcard_no || u.idcard_no || '').trim().toUpperCase(), userId);
    if (!Number(u.is_admin) && (u.role === '普通用户' || !u.role)) {
      run("UPDATE users SET role='出租方' WHERE id=?", userId);
      audit('实名认证通过', '用户 #' + userId + '（' + (u.nickname || u.mobile || '') + '）', '角色 普通用户 → 出租方');
    }
    return userById(userId);
  }
  function idcardUsedByOther(idcardNo, exceptUserId) {
    const row = get('SELECT id FROM users WHERE idcard_no=? AND id<>? AND (user_identity=1 OR idcard_status=1) LIMIT 1',
      String(idcardNo || '').trim().toUpperCase(), Number(exceptUserId) || 0);
    return !!row;
  }
  function publicUser(row) {
    if (!row) return null;
    const money = yuan(row.balance_cents);
    const verified = isRealnameVerified(row);
    return {
      bio: row.bio || '',
      real_name: verified ? (row.real_name || (row.is_admin ? '超级管理员' : '')) : '',
      user_identity: verified ? 1 : 0, idcard_status: verified ? 1 : 0,
      realname_status: verified ? 1 : 0, auth_status: verified ? 1 : 0,
      id: row.id, user_id: row.id, uid: 10000 + Number(row.id), display_uid: String(row.display_uid || (10000 + Number(row.id))),
      nickname: row.nickname || '', username: row.username || row.mobile,
      account: row.mobile, mobile: row.mobile, phone: row.mobile,
      avatar: row.avatar || libraryImageUrl('avatar', row.id), status: row.status === '禁用' ? 0 : 1,
      is_admin: row.is_admin ? 1 : 0, is_super_admin: row.is_admin ? 1 : 0,
      role: row.is_admin ? 'super_admin' : 'user', role_text: row.is_admin ? '超级管理员' : (row.role === '俱乐部' ? '俱乐部打手' : (row.role || '出租方')),
      money, balance: money, commission_money: yuan(shareholderTotals(row.id).available), total_commission_money: yuan(shareholderTotals(row.id).total),
      ...rentalTotals(row), score: 0, points: 0, refresh_num: 0,
      is_vip: row.vip_level > 0 ? 1 : 0, vip_level: row.vip_level || 0, vip: row.vip_level || 0,
      is_shareholder: 0, is_self_operated: row.is_admin ? 1 : 0, is_self_operated_text: row.is_admin ? '平台超级管理员' : '',
      mobile_bind: 1,
      message_count: 0, unread_count: countUnread(row.id),
      createtime: Math.floor(new Date(String(row.created_at || '').replace(/-/g, '/')).getTime() / 1000) || 0,
      createtime_text: row.created_at || '', logintime_text: '在线', is_online: 1,
      invite_code: row.invite_code || ('U' + String(row.id).padStart(5, '0'))
    };
  }
  function countUnread(uid) {
    try { const r = get('SELECT COUNT(*) AS c FROM messages WHERE user_id=? AND is_read=0', uid); return r ? r.c : 0; } catch (e) { return 0; }
  }
  function userAccountInfo(row) {
    const money = yuan(row.balance_cents);
    const verified = isRealnameVerified(row);
    return {
      money, balance: money, commission_money: yuan(shareholderTotals(row.id).available), total_commission_money: yuan(shareholderTotals(row.id).total),
      ...rentalTotals(row), score: 0, points: 0, refresh_num: 0,
      idcard_status: verified ? 1 : 0, user_identity: verified ? 1 : 0, realname_status: verified ? 1 : 0, auth_status: verified ? 1 : 0, is_vip: row.vip_level > 0 ? 1 : 0, vip_level: row.vip_level || 0,
      is_shareholder: 0, coupon_num: 0, message_count: 0, unread_count: countUnread(row.id),
      share_code: row.invite_code || ('U' + String(row.id).padStart(5, '0')),
      invite_code: row.invite_code || ('U' + String(row.id).padStart(5, '0'))
    };
  }
  function findUserByMobile(mobile) { return get('SELECT * FROM users WHERE mobile=?', String(mobile || '').trim()) || null; }
  function findUserByAccount(account) {
    const a = String(account || '').trim();
    if (!a) return null;
    return get('SELECT * FROM users WHERE mobile=? OR username=? OR id=? LIMIT 1', a, a, Number(a) || 0) || null;
  }
  function userById(id) { return get('SELECT * FROM users WHERE id=?', Number(id) || 0) || null; }
  function createSession(userId) {
    const token = randomToken('dlwl_');
    const exp = Date.now() + 30 * 86400000;
    run('INSERT INTO sessions(token,user_id,created_at,expires_at) VALUES(?,?,?,?)', token, Number(userId), nowStr(), exp);
    run('UPDATE users SET last_login_at=? WHERE id=?', nowStr(), Number(userId));
    return token;
  }
  function userByToken(token) {
    const t = String(token || '').trim();
    if (!t) return null;
    const s = get('SELECT * FROM sessions WHERE token=?', t);
    if (!s) return null;
    if (Number(s.expires_at) < Date.now()) { run('DELETE FROM sessions WHERE token=?', t); return null; }
    const u = userById(s.user_id);
    if (!u || u.status === '禁用') return null;
    u.__token = t;
    return u;
  }
  function setUserIp(userId, ip, isRegister) {
    const v = String(ip || '').trim();
    if (!v || !userId) return;
    if (isRegister) run('UPDATE users SET register_ip=?, last_ip=? WHERE id=?', v, v, Number(userId));
    else run('UPDATE users SET last_ip=? WHERE id=?', v, Number(userId));
  }
  function isBlacklisted(info) {
    const i = info || {};
    const mobile = String(i.mobile || '').trim();
    if (mobile) {
      const r = get("SELECT * FROM blacklist WHERE type='mobile' AND value=?", mobile);
      if (r) return r;
    }
    const ip = String(i.ip || '').trim();
    if (ip) {
      const r = get("SELECT * FROM blacklist WHERE type='ip' AND value=?", ip);
      if (r) return r;
    }
    return null;
  }
  function addBlacklistEntry(type, value, info) {
    const t = type === 'ip' ? 'ip' : 'mobile';
    const v = String(value || '').trim();
    if (!v) return { ok: false, msg: '缺少拉黑内容' };
    if (t === 'mobile' && !/^1[3-9]\d{9}$/.test(v)) return { ok: false, msg: '请输入正确的 11 位手机号' };
    if (t === 'ip' && !/^[0-9a-fA-F:.]{3,45}$/.test(v)) return { ok: false, msg: '请输入正确的 IP 地址' };
    const dup = get('SELECT * FROM blacklist WHERE type=? AND value=?', t, v);
    if (dup) return { ok: true, id: dup.id, exists: true };
    const d = info || {};
    run('INSERT INTO blacklist(type,value,user_id,nickname,reason,created_by,created_at) VALUES(?,?,?,?,?,?,?)',
      t, v, Number(d.user_id) || 0, String(d.nickname || ''), String(d.reason || ''), String(d.created_by || '管理员'), nowStr());
    const row = get('SELECT id FROM blacklist WHERE type=? AND value=?', t, v);
    return { ok: true, id: row ? row.id : 0 };
  }
  function listBlacklist(opts) {
    const o = opts || {};
    let rows = all('SELECT * FROM blacklist ORDER BY id DESC');
    const q = String(o.q || '').trim().toLowerCase();
    if (q) rows = rows.filter(r => [r.type, r.value, r.nickname, r.reason, String(r.user_id)].join(' ').toLowerCase().includes(q));
    const p = Math.max(1, Number(o.page) || 1), ps = Math.min(100, Math.max(1, Number(o.pageSize) || 20));
    const total = rows.length;
    const list = rows.slice((p - 1) * ps, p * ps).map((r) => ({
      id: r.id, type: r.type, type_text: r.type === 'mobile' ? '手机号' : 'IP', value: r.value,
      user_id: r.user_id, nickname: r.nickname, reason: r.reason, created_by: r.created_by, created_at: r.created_at
    }));
    return { total, page: p, pageSize: ps, lastPage: Math.max(1, Math.ceil(total / ps)), list };
  }
  function removeBlacklist(id) {
    const r = get('SELECT * FROM blacklist WHERE id=?', Number(id) || 0);
    if (!r) return { ok: false, msg: '记录不存在' };
    run('DELETE FROM blacklist WHERE id=?', r.id);
    audit('解除拉黑', r.type === 'mobile' ? maskMobile(r.value) : r.value, '解除拉黑（原关联：' + (r.nickname || ('用户#' + r.user_id)) + '）');
    return { ok: true };
  }
  function adminBlacklistUser(id, reason) {
    const u = userById(id);
    if (!u) return { ok: false, msg: '用户不存在' };
    if (u.is_admin) return { ok: false, msg: '超级管理员不可拉黑' };
    const ips = [...new Set([u.register_ip, u.last_ip].map(s => String(s || '').trim()).filter(Boolean))];
    addBlacklistEntry('mobile', u.mobile, { user_id: u.id, nickname: u.nickname || '', reason: String(reason || '管理员拉黑'), created_by: '管理员' });
    for (const ip of ips) addBlacklistEntry('ip', ip, { user_id: u.id, nickname: u.nickname || '', reason: '与拉黑用户同 IP（' + maskMobile(u.mobile) + '）', created_by: '管理员' });
    tx(() => {
      run('DELETE FROM favorites WHERE product_id IN (SELECT id FROM products WHERE user_id=?)', u.id);
      run('DELETE FROM products WHERE user_id=?', u.id);
      run('DELETE FROM sessions WHERE user_id=?', u.id);
      run('DELETE FROM favorites WHERE user_id=?', u.id);
      run('DELETE FROM messages WHERE user_id=?', u.id);
      run('DELETE FROM engagement WHERE user_id=?', u.id);
      run('DELETE FROM users WHERE id=?', u.id);
    });
    audit('拉黑用户', (u.nickname || '') + '（ID ' + u.id + '）', '手机号 ' + maskMobile(u.mobile) + (ips.length ? '，IP ' + ips.join('、') : '') + (reason ? '，原因：' + reason : '') + '；已自动删除该用户及其发布信息');
    return { ok: true, message: '已拉黑该用户，手机号' + (ips.length ? '与登录 IP ' : '') + '已加入黑名单，并已自动删除其发布信息' };
  }
  function registerUser({ mobile, password, nickname }) {
    const m = String(mobile || '').trim();
    if (!/^1[3-9]\d{9}$/.test(m)) return { ok: false, msg: '请输入正确的手机号' };
    if (String(password || '').length < 6) return { ok: false, msg: '密码至少 6 位' };
    if (findUserByMobile(m)) return { ok: false, msg: '该手机号已注册，请直接登录' };
    const r = run('INSERT INTO users(mobile,username,password,nickname,role,status,invite_code,remark,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
      m, m, hashPassword(password), String(nickname || '').trim() || randomDeltaNickname(), '普通用户', '正常', '', '手机号注册', nowStr());
    const id = Number(r.lastInsertRowid);
    run('UPDATE users SET invite_code=? WHERE id=?', 'U' + String(id).padStart(5, '0'), id);
    audit('用户注册', '用户 ID ' + id, '手机号 ' + maskMobile(m));
    return { ok: true, user: userById(id) };
  }
  function loginUser(account, password) {
    const u = findUserByAccount(account);
    if (!u) return { ok: false, msg: '该号码还未注册，请先注册再登录' };
    if (String(u.role || '') === '俱乐部打手') return { ok: false, msg: '俱乐部打手账号不设置密码，请使用手机验证码登录' };
    if (!verifyPassword(password, u.password)) return { ok: false, msg: '账号或密码错误' };
    if (u.status === '禁用') return { ok: false, msg: '账号已被禁用，请联系客服' };
    const token = createSession(u.id);
    const fresh = userById(u.id);
    fresh.__token = token;
    audit('用户登录', (fresh.nickname || '') + '（ID ' + fresh.id + '）', '账号密码登录');
    return { ok: true, user: fresh, token };
  }
  function loginByMobileCode(mobile, code) {
    const m = String(mobile || '').trim();
    const c = String(code || '').trim();
    if (!/^1[3-9]\d{9}$/.test(m)) return { ok: false, msg: '请输入正确的手机号' };
    if (!sms.consume(m,'mobilelogin',c)) return {ok:false,msg:'验证码错误或已过期'};
    let u = findUserByMobile(m);
    if (!u) {
      const reg = registerUser({ mobile: m, password: crypto.randomBytes(16).toString('hex') });
      if (!reg.ok) return { ok: false, msg: reg.msg };
      u = reg.user;
    }
    if (u.status === '禁用') return { ok: false, msg: '账号已被禁用，请联系客服' };
    const token = createSession(u.id);
    const fresh = userById(u.id);
    fresh.__token = token;
    return { ok: true, user: fresh, token };
  }
  function resetPassword(mobile, password) {
    const m = String(mobile || '').trim();
    const u = findUserByMobile(m);
    if (!u) return { ok: false, msg: '该手机号尚未注册' };
    if (String(password || '').length < 6) return { ok: false, msg: '密码至少 6 位' };
    run('UPDATE users SET password=? WHERE id=?', hashPassword(password), u.id);
    run('DELETE FROM sessions WHERE user_id=?', u.id);
    audit('重置密码', '用户 ID ' + u.id, '手机号 ' + maskMobile(m));
    return { ok: true };
  }
  function changePassword(user, oldPwd, newPwd) {
    const u = userById(user.id);
    if (!verifyPassword(oldPwd, u.password)) return { ok: false, msg: '原密码不正确' };
    if (String(newPwd || '').length < 6) return { ok: false, msg: '新密码至少 6 位' };
    run('UPDATE users SET password=? WHERE id=?', hashPassword(newPwd), u.id);
    return { ok: true };
  }
  function adjustBalance(userId, deltaCents, kind, type, remark, orderId, orderNo) {
    const u = userById(userId);
    if (!u) return { ok: false, msg: '用户不存在' };
    const next = Number(u.balance_cents) + Number(deltaCents);
    if (next < 0) return { ok: false, msg: '余额不足' };
    run('UPDATE users SET balance_cents=? WHERE id=?', next, u.id);
    run('INSERT INTO wallet_logs(user_id,kind,type,amount_cents,balance_after_cents,order_id,order_no,remark,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
      u.id, kind || 'adjust', type || 0, Number(deltaCents), next, Number(orderId) || 0, String(orderNo || ''), String(remark || ''), nowStr());
    return { ok: true, balance_cents: next };
  }

  /* ---------- 发布商品（账号出租） ---------- */
  const SENSITIVE_KEYS = ['password', 'game_password', 'login_password', 'account_password', 'mima', 'game_account', 'login_account', 'account', 'zhanghao'];
  const PRODUCT_STATUS_TEXT = { pending: '待审核', active: '在售', renting: '进行中', done: '已完结', offline: '已下架', rejected: '已驳回' };
  function parsePayload(p) {
    try { const j = JSON.parse(p.payload || '{}'); return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; }
  }
  function cleanInfo(payload, p) {
    const info = {};
    for (const k of Object.keys(payload || {})) {
      if (SENSITIVE_KEYS.includes(k)) continue;
      const v = payload[k];
      if (v === undefined || v === null || v === '' || v === 0 && !['gold_coin', 'total_assets', 'insurance_slots', 'stamina', 'carry_weight', 'decontamination', 'diving_center'].includes(k)) continue;
      if (Array.isArray(v)) { if (v.length) info[k] = v.join(','); continue; }
      if (typeof v === 'object') continue;
      info[k] = v;
    }
    if (info.gold_coin === undefined) info.gold_coin = Number(payload.gold_coin) || 0;
    if (!info.rental_period) info.rental_period = p.rental_period_text || '';
    if (!info.login_method && p.login_method) info.login_method = p.login_method;
    if (!info.knife_skin) info.knife_skin = payload.knife_skin || '无';
    if (!info.red_skin) info.red_skin = payload.red_skin || '无';
    if (!info.gold_skin) info.gold_skin = payload.gold_skin || '无';
    const nowSec = Math.floor(Date.now() / 1000);
    if (!info.createtime) info.createtime = Math.floor(new Date(String(p.created_at || '').replace(/-/g, '/')).getTime() / 1000) || nowSec;
    if (!info.updatetime) info.updatetime = Math.floor(new Date(String(p.updated_at || '').replace(/-/g, '/')).getTime() / 1000) || nowSec;
    return info;
  }
  /* 图片库（头像库）：按 ID 稳定随机取一张库内图片（30 秒缓存，避免频繁查库） */
  const libraryCache = new Map();
  function libraryImageIds(kind) {
    const k = kind || 'avatar';
    const c = libraryCache.get(k);
    if (c && Date.now() - c.at < 30000) return c.ids;
    const ids = all('SELECT id FROM media_images WHERE kind=? ORDER BY id ASC', k).map(r => Number(r.id));
    libraryCache.set(k, { at: Date.now(), ids });
    return ids;
  }
  function libraryImageUrl(kind, seed) {
    const ids = libraryImageIds(kind);
    if (!ids.length) return '';
    const i = Math.abs(Number(seed) || 0) % ids.length;
    return '/default-images/' + ids[i];
  }
  /* 三角洲行动风格随机昵称 */
  const DELTA_NAMES = ['红狼','威龙','蜂医','露娜','蛊','牧羊人','威兹','乌鲁鲁','无名','比特','哈夫克','长弓','巴克什','潮汐','曼德尔','阿萨拉','雷斯','零号大坝','航天基地','烽火地带','危险行动','全面战场','黑鹰','雷达站','水电站','钻石皇后','军械库','铁穹','潮汐监狱','大坝老兵'];
  const DELTA_SUFFIX = ['','7号','01','猎手','老兵','小队','行动组','先锋','信标','守夜人'];
  function randomDeltaNickname() {
    const a = DELTA_NAMES[Math.floor(Math.random() * DELTA_NAMES.length)];
    const b = DELTA_SUFFIX[Math.floor(Math.random() * DELTA_SUFFIX.length)];
    return b && b.length > 2 && !/^\d/.test(b) ? a + '·' + b : a + b;
  }
  function firstImage(p) {
    const s = String(p.images || '').split(',').map(x => x.trim()).filter(Boolean);
    if (s[0]) return s[0];
    return libraryImageUrl('avatar', p.id) || defaultAccountImageUrl();
  }
  function favCount(pid) { const r = get('SELECT COUNT(*) AS c FROM favorites WHERE product_id=?', pid); return r ? r.c : 0; }
  function isFav(uid, pid) { return !!(uid && get('SELECT 1 AS x FROM favorites WHERE user_id=? AND product_id=?', uid, pid)); }
  function hasRental(pid, except = 0) {
    const ts = Math.floor(Date.now() / 1000);
    return !!get(`SELECT 1 FROM orders WHERE product_id=? AND id<>? AND
      ((state=0 AND user_id>0 AND expire_ts>?) OR (pay_status>0 AND state IN (1,2,20,26,50,52,5))) LIMIT 1`, pid, except, ts);
  }
  /* 有效订单：已支付且未退款，且处于进行中/已完结（取消、退款、未支付的单不再把号钉死在「已出租」） */
  function hasRealOrder(pid) {
    /* 仅进行中的订单才算占用；已完结(3,4,30)不应让商品永久从大厅消失 */
    return !!get(`SELECT 1 FROM orders WHERE product_id=? AND pay_status>0 AND refund_status<>2
      AND state IN (1,2,20,26,50,52) LIMIT 1`, pid);
  }

  /* 列表卡片缩略图：若已生成 <原图>.thumb.webp，则列表只下载这张小图（详情页仍用原图） */
  function thumbOf(url) {
    const u = String(url || '');
    if (!u || u.indexOf('/uploads/') < 0) return u;
    try {
      const rel = u.replace(/^https?:\/\/[^/]+/, '').split('?')[0].replace(/^\/+/, '');
      if (fs.existsSync(path.join(rootDir, 'oss', rel) + '.thumb.webp')) return u + '.thumb.webp';
    } catch (e) {}
    return u;
  }
  function toProduct(p, opts) {
    const rented = hasRealOrder(p.id);
    const o = opts || {};
    const payload = parsePayload(p);
    const seller = userById(p.user_id) || { id: p.user_id, nickname: '平台', avatar: '' };
    const info = cleanInfo(payload, p);
    const price = yuan(p.price_cents);
    return {
      id: p.id, product_id: p.id, name: p.name, product_type: p.product_type || 1,
      category_id: p.category_id || '',
      port: (function (v) { const t = String(v || '').trim(); return /^(?:[A-E]{1,2}|DL|TK|JK)$/.test(t) ? t : 'S'; })(p.category_id),
      thumb_image: thumbOf(firstImage(p)), images: p.images || firstImage(p),
      image: firstImage(p), pic: firstImage(p), cover: firstImage(p), thumb_image_text: thumbOf(firstImage(p)),
      want_num: p.want_num || 0, scan_num: p.scan_num || 0,
      salesprice: price, account_price: price, deposit_price: yuan(p.deposit_cents),
      line_price: price, discount_rate: '100.00',
      seller_is_online: 1, is_collection_count: favCount(p.id), is_collection: isFav(o.viewerId, p.id) ? 1 : 0,
      info,
      user: { id: seller.id, nickname: seller.nickname || '平台', avatar: seller.avatar || '', is_online: 1, is_self_operated_text: '' },
      publish_no: p.publish_no || '',
      status: p.status === 'active' ? 1 : 0,
      status_text: rented ? '已出租' : PRODUCT_STATUS_TEXT[p.status] || p.status,
      is_rented: rented, sale_out_status: rented ? 1 : 0, sale_status: 0,
      check_status: p.status === 'active' ? 2 : p.status === 'pending' ? 1 : 3,
      offline_published: 1,
      login_method: p.login_method || info.login_method || '',
      rental_period: p.rental_period_text || info.rental_period || '',
      province_id: 0, city_id: 0,
      createtime: Math.floor(new Date(String(p.created_at || '').replace(/-/g, '/')).getTime() / 1000) || 0,
      updatetime: Math.floor(new Date(String(p.updated_at || '').replace(/-/g, '/')).getTime() / 1000) || 0,
      refreshtime: p.refreshtime || '', created_at: p.created_at, updated_at: p.updated_at,
      __seller: seller, __payload: payload
    };
  }
  function parseHours(payload, fallbackText) {
    const cand = [payload && payload.rental_period, fallbackText];
    for (const c of cand) {
      if (c === undefined || c === null || c === '') continue;
      const s = String(c).trim();
      let n = NaN;
      const m = s.match(/^(\d+(?:\.\d+)?)\s*(小时|h|时)$/i);
      if (m) n = Number(m[1]);
      else if (/^(\d+(?:\.\d+)?)$/.test(s)) n = Number(s) * 24;
      else if (/^(\d+(?:\.\d+)?)\s*(天|日|d)$/i.test(s)) n = Number(RegExp.$1) * 24;
      else if (/^(\d+(?:\.\d+)?)\s*(周|星期|w)$/i.test(s)) n = Number(RegExp.$1) * 24 * 7;
      else if (/^(\d+(?:\.\d+)?)\s*(包夜|夜)$/.test(s)) n = 12;
      if (Number.isFinite(n) && n > 0 && n <= 24 * 365) return Math.round(n);
    }
    return 24;
  }
  function pickCredential(payload, keys) {
    for (const k of keys) {
      const v = payload[k];
      if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
    }
    return '';
  }
  function buildProductName(payload, id) {
    let name = String(payload.name || payload.title || payload.product_name || '').trim();
    if (name) return name.slice(0, 80);
    const gold = Number(payload.gold_coin) || 0;
    const parts = [
      gold ? gold + 'm' : '',
      payload.rank ? String(payload.rank) : '',
      payload.insurance_slots ? String(payload.insurance_slots) + '格' : '',
      payload.stamina ? String(payload.stamina) + '体' : '',
      payload.carry_weight ? String(payload.carry_weight) + '负' : ''
    ].filter(Boolean);
    if (parts.length) return parts.join('');
    return '游戏账号 #' + (id || Date.now().toString().slice(-5));
  }
  db.exec("CREATE TABLE IF NOT EXISTS publish_serial(day TEXT PRIMARY KEY,n INTEGER NOT NULL)");
  db.exec("CREATE TABLE IF NOT EXISTS publish_seq(port TEXT PRIMARY KEY,n INTEGER NOT NULL)");
  db.exec("CREATE TABLE IF NOT EXISTS publish_seq_daily(day TEXT NOT NULL,port TEXT NOT NULL,n INTEGER NOT NULL,PRIMARY KEY(day,port))");
  /* 编号规则：端口 + 月日 + 该端口当日顺序；每天 00:00（北京时间）起序号从 01 重新排序 */
  function publishBizDay(nowMs) {
    const ms = (typeof nowMs === 'number' ? nowMs : Date.now()) + 8 * 3600000;
    return new Date(ms).toISOString().slice(0, 10).replaceAll('-', '');
  }
  function genPublishNo(port) {
    const day = publishBizDay();
    const pv = String(port || '').trim().toUpperCase();
    const prefix = /^(?:[A-E]{1,2}|DL|TK|JK)$/.test(pv) ? pv : 'S';
    const base = prefix + day.slice(4);
    /* 从 01 起找当天该端口未被占用的最小序号：编号被删除后释放占用，下一次发布优先复用 */
    for (let n = 1; n <= 9999; n++) {
      const no = base + String(n).padStart(2, '0');
      const used = get("SELECT id FROM products WHERE publish_no=? COLLATE NOCASE", no) || get("SELECT id FROM orders WHERE order_no=? COLLATE NOCASE", no);
      if (!used) return no;
    }
    throw new Error('发布编号已用尽');
  }
  /* 首次启动时按存量发布编号初始化各端口序号 */
  (function initPublishSeq() {
    try {
      if (get('SELECT port FROM publish_seq LIMIT 1')) return;
      const rows = db.prepare("SELECT publish_no FROM products WHERE publish_no<>''").all();
      const cnt = {};
      for (const r of rows) {
        const m = String(r.publish_no || '').trim().toUpperCase().match(/^([A-E]{1,2})\d{6}$/);
        const p = m ? m[1] : 'S';
        cnt[p] = (cnt[p] || 0) + 1;
      }
      for (const k of Object.keys(cnt)) db.prepare('INSERT INTO publish_seq(port,n) VALUES(?,?) ON CONFLICT(port) DO UPDATE SET n=excluded.n').run(k, cnt[k]);
    } catch (e) {}
  })();
  /* 订单二维码：发布成功后自动生成（管理员与出租方一致） */
  function ensureProductQr(productId) {
    try {
      const id = Number(productId) || 0;
      const p = get('SELECT id,publish_no,qr_content,qr_path FROM products WHERE id=?', id);
      if (!p) return null;
      const content = 'https://dlwl.zlczg.com/detail/' + p.id + '?scan=1';
      const rel = '/webStatic/qrcodes/p' + p.id + '.png';
      const dir = require('node:path').join(rootDir, 'webStatic', 'qrcodes');
      const file = require('node:path').join(rootDir, rel);
      if (!require('node:fs').existsSync(file)) {
        require('node:fs').mkdirSync(dir, { recursive: true });
        require('node:child_process').execFileSync('qrencode', ['-o', file, '-t', 'PNG', '-s', '10', '-m', '4', content], { timeout: 8000 });
        try { require('node:child_process').execFileSync('chown', ['dlwl-app:dlwl-app', file]); } catch (e) {}
        try { require('node:child_process').execFileSync('chmod', ['644', file]); } catch (e) {}
      }
      run('UPDATE products SET qr_content=?, qr_path=? WHERE id=?', content, rel, p.id);
      return { id: p.id, publish_no: p.publish_no || '', content: content, path: rel };
    } catch (e) { return null; }
  }
  function saveProduct(user, payload) {
    const b = payload && typeof payload === 'object' ? payload : {};
    if (b && /^(?:[A-E]{1,2}|DL|TK|JK)$/i.test(String(b.port || '').trim())) b.category_id = String(b.port).trim().toUpperCase();
    /* 端口权限：仅管理员可选择端口；出租方默认 S 端；DL/TK/JK 端由上层按域名规则下发 */
    if (!(user && Number(user.is_admin) === 1) && ['DL', 'TK', 'JK'].indexOf(String(b.category_id || '').trim().toUpperCase()) < 0) b.category_id = 'S';
    const now = nowStr();
    const editId = Number(b.product_id || b.id || 0);
    if (editId) {
      const old = get('SELECT * FROM products WHERE id=?', editId);
      if (!old) return { ok: false, msg: '商品不存在' };
      if (Number(old.user_id) !== Number(user.id) && !user.is_admin) return { ok: false, msg: '无权编辑该商品' };
      const oldPayload = parsePayload(old);
      const merged = { ...oldPayload, ...b };
      const moneySrc = (v) => {
        if (v === undefined || v === null) return null;
        const s = String(v).trim();
        if (!s) return null;
        const n = Number(s.replace(/[^\d.-]/g, ''));
        return Number.isFinite(n) ? Math.round(n * 100) : null;
      };
      const acctCents = moneySrc(merged.account_price);
      const saleCents = moneySrc(merged.salesprice);
      const depCents = moneySrc(merged.deposit_price);
      let price, deposit;
      if (acctCents !== null && acctCents > 0) {
        price = acctCents;
        deposit = depCents !== null ? depCents : (saleCents !== null ? saleCents : 0);
      } else {
        price = saleCents !== null ? saleCents : (acctCents !== null ? acctCents : 0);
        deposit = depCents !== null ? depCents : 0;
      }
      if (price <= 0) return { ok: false, msg: '请填写正确的租金' };
      deposit = Math.max(0, deposit);
      const crRaw = merged.coin_rate === undefined || merged.coin_rate === null ? '' : String(merged.coin_rate).trim();
      if (crRaw !== '') {
        const cr = Number(crRaw);
        if (!Number.isFinite(cr) || cr < 35 || cr > 55) return { ok: false, msg: '纯币比例需在35-55之间' };
      }
      let images = typeof merged.images === 'string' ? merged.images.trim() : (Array.isArray(merged.images) ? merged.images.filter(Boolean).join(',') : '');
      if (!images) images = old.images || defaultAccountImageUrl();
      const normalized = { ...merged, salesprice: yuan(price), account_price: yuan(price), deposit_price: yuan(deposit), images };
      const account = pickCredential(merged, ['game_account', 'account', 'login_account', 'account_name', 'zhanghao']) || old.account;
      const password = pickCredential(merged, ['game_password', 'password', 'login_password', 'account_password', 'mima']) || old.password;
      const hours = parseHours(merged, old.rental_period_text);
      const pubNo = old.publish_no || genPublishNo(merged.category_id);
      run('UPDATE products SET name=?,category_id=?,price_cents=?,deposit_cents=?,rental_hours=?,rental_period_text=?,login_method=?,images=?,payload=?,account=?,password=?,status=?,updated_at=?,admin_remark=?,publish_no=? WHERE id=?',
        buildProductName({ ...merged, name: merged.name || old.name }, old.id), String(merged.category_id != null ? merged.category_id : old.category_id), price, deposit, hours,
        String(merged.rental_period != null ? merged.rental_period : (old.rental_period_text || '')), String(merged.login_method || old.login_method || ''),
        String(images || ''), JSON.stringify(normalized), account, password, 'active', now, '', pubNo, old.id);
      audit('编辑发布账号', (merged.name || old.name) + '（ID ' + old.id + '）', '已保存，保持上架状态');
      return { ok: true, id: old.id, publish_no: pubNo };
    }
    const moneySrc = (v) => {
      if (v === undefined || v === null) return null;
      const s = String(v).trim();
      if (!s) return null;
      const n = Number(s.replace(/[^\d.-]/g, ''));
      return Number.isFinite(n) ? Math.round(n * 100) : null;
    };
    const acctCents = moneySrc(b.account_price);
    const saleCents = moneySrc(b.salesprice);
    const depCents = moneySrc(b.deposit_price);
    let price, deposit;
    if (acctCents !== null && acctCents > 0) {
      price = acctCents;
      deposit = depCents !== null ? depCents : (saleCents !== null ? saleCents : 0);
    } else {
      price = saleCents !== null ? saleCents : (acctCents !== null ? acctCents : 0);
      deposit = depCents !== null ? depCents : 0;
    }
    if (price <= 0) return { ok: false, msg: '请填写正确的租金（元/租期）' };
    deposit = Math.max(0, deposit);
    const crRaw = b.coin_rate === undefined || b.coin_rate === null ? '' : String(b.coin_rate).trim();
    if (crRaw !== '') {
      const cr = Number(crRaw);
      if (!Number.isFinite(cr) || cr < 35 || cr > 55) return { ok: false, msg: '纯币比例需在35-55之间' };
    }
    let images = typeof b.images === 'string' ? b.images.trim() : (Array.isArray(b.images) ? b.images.filter(Boolean).join(',') : '');
    if (!images) images = defaultAccountImageUrl();
    const normalized = { ...b, salesprice: yuan(price), account_price: yuan(price), deposit_price: yuan(deposit), images };
    const account = pickCredential(b, ['game_account', 'account', 'login_account', 'account_name', 'zhanghao']);
    const password = pickCredential(b, ['game_password', 'password', 'login_password', 'account_password', 'mima']);
    const hours = parseHours(b, b.rental_period);
    const name = buildProductName(b);
    const pubNo = genPublishNo(b.category_id);
    const r = run(`INSERT INTO products(user_id,name,game,category_id,product_type,price_cents,deposit_cents,rental_hours,rental_period_text,login_method,images,payload,publish_no,account,password,status,created_at,updated_at,refreshtime)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      user.id, name, String(b.game || '三角洲行动'), String(b.category_id || ''), 1, price, deposit, hours,
      String(b.rental_period != null ? b.rental_period : ''), String(b.login_method || ''), String(images || ''),
      JSON.stringify(normalized), pubNo, account, password, 'active', now, now, now);
    const id = Number(r.lastInsertRowid);
    if (user.role === '普通用户') run("UPDATE users SET role='出租方' WHERE id=? AND role='普通用户'", user.id);
    audit('发布出租账号', name + '（ID ' + id + '，编号 ' + pubNo + '）', '租金 ¥' + yuan(price) + '/租期，押金 ¥' + yuan(deposit) + '，已直接上架');
    message(user.id, '发布成功，已上架', '您发布的账号「' + name + '」已直接上架，现已在租号大厅展示。');
    const qr = ensureProductQr(id);
    return { ok: true, id, publish_no: pubNo, qr: qr };
  }
  function listActiveProducts() {
    return all("SELECT * FROM products WHERE status='active' ORDER BY id DESC");
  }
  function getProductById(id) { return get('SELECT * FROM products WHERE id=?', Number(id) || 0) || null; }
  function myProducts(uid, state, page, pageSize) {
    let rows;
    if (String(state) === '5') rows = all("SELECT * FROM products WHERE user_id=? AND status='pending' ORDER BY id DESC", uid);
    /* 下架标签同时承载「已完结」：完结的商品号主可在这里手动重新上架 */
    else if (String(state) === '3') rows = all("SELECT * FROM products WHERE user_id=? AND status IN ('offline','rejected','done') ORDER BY id DESC", uid);
    /* 在售标签同时承载「进行中(renting)」：号主随时能找到自己是租赁中的号 */
    else rows = all("SELECT * FROM products WHERE user_id=? AND status IN ('active','renting') ORDER BY id DESC", uid);
    const p = Math.max(1, Number(page) || 1), ps = Math.min(50, Math.max(1, Number(pageSize) || 10));
    const total = rows.length;
    const lastPage = Math.max(1, Math.ceil(total / ps));
    const list = rows.slice((p - 1) * ps, p * ps).map((row) => {
      const prod = toProduct(row, { viewerId: uid });
      /* 号主自己的列表不隐藏进行中的号，否则订单变进行中后在前台消失 */
      prod.is_rented = 0;
      const st = row.status;
      const onSale = st === 'active' || st === 'renting';
      const fee = ensureListingFeeRow(row);
      const feeCents = listingFeeCents();
      const feePaid = Number(fee.pay_status) === 1 || st === 'active' || feeCents === 0;
      return {
        ...prod,
        status: onSale ? 2 : 0,
        check_status: onSale ? 2 : st === 'pending' ? 1 : 3,
        sale_out_status: 0,
        listing_fee_id: feeCents > 0 ? fee.id : 0,
        listing_fee: Number(yuan(feeCents)),
        listing_fee_amount: Number(yuan(feeCents)),
        listing_fee_paid: feePaid ? 1 : 0,
        need_listing_fee_pay: st === 'pending' && !feePaid ? 1 : 0,
        audit_remark: row.admin_remark || '',
        state_text: PRODUCT_STATUS_TEXT[st] || st
      };
    });
    return { total, per_page: ps, current_page: p, last_page: lastPage, data: list };
  }

  /* ---------- 上架费（后台「站点设置 → 上架费」可开关 / 改金额，默认开启 ¥3） ---------- */
  const LISTING_FEE_CENTS = 300;
  let listingFeeCache = { at: -1, value: LISTING_FEE_CENTS };
  function listingFeeCents() {
    try {
      const file = path.join(rootDir, 'admin_data.json');
      const st = fs.statSync(file);
      if (listingFeeCache.at === st.mtimeMs) return listingFeeCache.value;
      const s = (JSON.parse(fs.readFileSync(file, 'utf8')) || {}).settings || {};
      let value = LISTING_FEE_CENTS;
      const on = String(s.listing_fee_enabled == null ? '1' : s.listing_fee_enabled).trim().toLowerCase();
      if (on === '0' || on === 'false' || on === 'off' || on === '关闭') {
        value = 0;
      } else {
        const raw = String(s.listing_fee_amount == null ? '' : s.listing_fee_amount).trim();
        if (raw !== '') {
          const n = Number(raw.replace(/[^\d.]/g, ''));
          if (Number.isFinite(n)) value = Math.max(0, Math.round(n * 100));
        }
      }
      listingFeeCache = { at: st.mtimeMs, value };
      return value;
    } catch (e) { return listingFeeCache.value; }
  }
  function ensureListingFeeRow(product) {
    const pid = Number(product && product.id) || 0;
    let row = get('SELECT * FROM listing_fees WHERE product_id=?', pid);
    if (row) return row;
    const now = nowStr();
    run('INSERT OR IGNORE INTO listing_fees(product_id,user_id,amount_cents,pay_status,pay_type,paid_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
      pid, product.user_id, listingFeeCents(), 0, 0, '', now, now);
    return get('SELECT * FROM listing_fees WHERE product_id=?', pid);
  }
  function listingFeeResult(prod, fee) {
    const feeCents = listingFeeCents();
    const paid = Number(fee.pay_status) === 1 || prod.status === 'active' || feeCents === 0;
    const feeYuan = Number(yuan(feeCents));
    return {
      product_id: prod.id, listing_fee_id: feeCents > 0 ? fee.id : 0,
      listing_fee: feeYuan, listing_fee_amount: feeYuan,
      listing_fee_paid: paid ? 1 : 0, paid: paid, pay_status: paid ? 1 : 0,
      amount_cents: feeCents, status: prod.status === 'active' ? 2 : 0
    };
  }
  function getProductListingFee(user, productId) {
    const prod = getProductById(productId);
    if (!prod) return { ok: false, msg: '商品不存在' };
    if (Number(prod.user_id) !== Number(user.id) && !user.is_admin) return { ok: false, msg: '无权操作该商品' };
    const fee = ensureListingFeeRow(prod);
    return { ok: true, data: listingFeeResult(prod, fee) };
  }
  function payProductListing(user, listingFeeId, payType) {
    const fee = get('SELECT * FROM listing_fees WHERE id=?', Number(listingFeeId) || 0);
    if (!fee) return { ok: false, msg: '上架费信息不存在' };
    const prod = getProductById(fee.product_id);
    if (!prod) return { ok: false, msg: '商品不存在' };
    if (Number(prod.user_id) !== Number(user.id) && !user.is_admin) return { ok: false, msg: '无权操作该商品' };
    const amount = listingFeeCents();
    if (Number(fee.pay_status) === 1) return { ok: true, already: true, msg: '上架费已支付', data: listingFeeResult(prod, fee) };
    if (prod.status === 'active') return { ok: true, already: true, msg: '账号已上架，无需重复支付上架费', data: listingFeeResult(prod, fee) };
    if (amount === 0) {
      const now = nowStr();
      run('UPDATE listing_fees SET pay_status=1,pay_type=?,paid_at=?,updated_at=? WHERE id=?', Number(payType) || 0, now, now, fee.id);
      if (prod.status !== 'active') run("UPDATE products SET status='active', admin_remark='', reviewed_at=?, updated_at=?, refreshtime=? WHERE id=?", now, now, now, prod.id);
      return { ok: true, data: listingFeeResult(getProductById(prod.id), get('SELECT * FROM listing_fees WHERE id=?', fee.id)) };
    }
    const pt = Number(payType) || 0;
    if (pt !== 3) return { ok: false, msg: '当前仅支持余额支付，请选择「余额支付」' };
    const u = userById(user.id);
    if (Number(u.balance_cents || 0) < amount) return { ok: false, msg: '余额不足（需支付 ¥' + yuan(amount) + '），请先充值余额后再选择「余额支付」' };
    const bal = adjustBalance(user.id, -amount, 'listing_fee', 7, '支付账号上架费（商品ID ' + prod.id + '）', 0, prod.publish_no || '');
    if (!bal.ok) return { ok: false, msg: bal.msg || '扣款失败' };
    const now = nowStr();
    run('UPDATE listing_fees SET pay_status=1,pay_type=?,paid_at=?,updated_at=? WHERE id=?', pt, now, now, fee.id);
    if (prod.status !== 'active') {
      run("UPDATE products SET status='active', admin_remark='', reviewed_at=?, updated_at=?, refreshtime=? WHERE id=?", now, now, now, prod.id);
    }
    audit('支付上架费', prod.name + '（ID ' + prod.id + '）', '¥' + yuan(amount) + ' 余额支付，账号已上架');
    message(user.id, '上架成功', '账号「' + prod.name + '」已支付上架费，现已在租号大厅上架展示。');
    const freshProd = getProductById(prod.id);
    const freshFee = get('SELECT * FROM listing_fees WHERE id=?', fee.id);
    return { ok: true, data: listingFeeResult(freshProd, freshFee) };
  }

  /* ---------- 订单 ---------- */
  function safeParse(s) { try { const j = JSON.parse(s || '{}'); return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; } }
  /* 订单号：沿用发布订单的编号规则（如 A122212），重号时追加 -2、-3 */
  function orderNoFromPublish(p) {
    const base = String((p && p.publish_no) || '').trim();
    if (!base) return genOrderNo();
    let no = base, i = 1;
    while (get('SELECT id FROM orders WHERE order_no=?', no)) { i++; no = base + '-' + i; }
    return no;
  }
  function genOrderNo() {
    const d = new Date(); const p = (n) => String(n).padStart(2, '0');
    const base = 'DL' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
    let no;
    do { no = base + String(Math.floor(100 + Math.random() * 900)); } while (get('SELECT id FROM orders WHERE order_no=?', no));
    return no;
  }
  function refreshOrderStates() {
    const nowSec = Math.floor(Date.now() / 1000);
    try {
      const expired = all('SELECT id FROM orders WHERE state=0 AND expire_ts>0 AND expire_ts<?', nowSec);
      for (const r of expired) {
        run('UPDATE orders SET state=-1, order_status=-1, updated_at=? WHERE id=? AND state=0', nowStr(), r.id);
        syncProductForOrder(get('SELECT * FROM orders WHERE id=?', r.id));
      }
      const ended = all('SELECT id FROM orders WHERE state=20 AND lease_expire_ts>0 AND lease_expire_ts<?', nowSec);
      for (const r of ended) {
        const state=incomeOf(r.id)?.status==='held'?52:4;
        run('UPDATE orders SET state=?, order_status=?, finish_ts=?, updated_at=? WHERE id=? AND state=20',state,state,nowSec,nowStr(),r.id);
        syncProductForOrder(get('SELECT * FROM orders WHERE id=?', r.id));
      }
    } catch (e) {}
  }
  /* 订单驱动商品状态：进行中→下架主页(renting)，已完结→done，取消/退款/未支付→回到在售 */
  const LEASING_STATES = [1, 2, 20, 26, 50, 52];
  const DONE_STATES = [3, 4, 30];
  function syncProductForOrder(o) {
    if (!o) return;
    const pid = Number(o.product_id) || 0;
    if (!pid) return;
    try {
      const prod = getProductById(pid);
      if (!prod) return;
      const st = Number(o.state) || 0;
      const paid = Number(o.pay_status) > 0 && Number(o.refund_status) !== 2;
      const now = nowStr();
      if (paid && LEASING_STATES.includes(st)) {
        if (prod.status !== 'renting') run("UPDATE products SET status='renting', updated_at=? WHERE id=?", now, pid);
        /* 幂等结算：确保订单托管租金，同时把之前线下冻结的金额退回 */
        settleProductStatus(pid, 'renting');
        return;
      }
      if (DONE_STATES.includes(st)) {
        if (prod.status === 'renting' || prod.status === 'active') {
          run("UPDATE products SET status='done', updated_at=? WHERE id=?", now, pid);
          settleProductStatus(pid, 'done');
        }
        return;
      }
      /* 已取消 / 已退款 / 未支付：该商品若因订单被置为进行中，且没有其它有效订单，则恢复在售 */
      if (prod.status === 'renting') {
        const other = get('SELECT id FROM orders WHERE product_id=? AND id<>? AND pay_status>0 AND refund_status<>2 AND state IN (1,2,20,26,50,52) LIMIT 1', pid, Number(o.id) || 0);
        if (!other) {
          run("UPDATE products SET status='active', updated_at=? WHERE id=?", now, pid);
          settleProductStatus(pid, 'active');
        }
      }
    } catch (e) {}
  }

  function orderProductItem(o) {
    const snap = safeParse(o.snapshot);
    const prod = snap.product || {};
    return {
      id: prod.product_id || prod.id || o.product_id,
      product_id: prod.product_id || prod.id || o.product_id,
      product_name: prod.name || o.product_name, image: prod.image || o.image,
      product_price: yuan(o.rent_cents), account_price: yuan(o.rent_cents), deposit_price: yuan(o.deposit_cents),
      sum_price: yuan(o.pay_cents), product_type: 1, info: prod.info || {}
    };
  }
  function orderPreview(user, rawIds) {
    const pid = Number(Array.isArray(rawIds) ? rawIds[0] : rawIds) || 0;
    const p = getProductById(pid);
    if (!p) return { ok: false, msg: '商品不存在或已下架' };
    if (p.status !== 'active') return { ok: false, msg: '该商品当前不可租赁（' + (PRODUCT_STATUS_TEXT[p.status] || p.status) + '）' };
    if (!user) return { ok: false, msg: '请先登录', code: 401 };
    if (Number(p.user_id) === Number(user.id)) return { ok: false, msg: '不能租赁自己发布的账号' };
    if (hasRental(p.id)) return {ok:false,msg:'该账号已出租'};
    const prod = toProduct(p, { viewerId: user.id });
    const price = p.price_cents, deposit = p.deposit_cents, total = price + deposit;
    const item = {
      id: p.id, product_id: p.id, product_name: p.name, image: prod.thumb_image,
      product_price: yuan(price), account_price: yuan(price), deposit_price: yuan(deposit),
      sum_price: yuan(total), product_type: 1, info: prod.info
    };
    return {
      ok: true, product: p, hours: p.rental_hours || 24,
      data: {
        order_type: 2, order_source: 1, extra_consumption_mode: 0, package_consumption_snapshot: null, order_address: null,
        order_product: [item],
        productList: [{
          id: p.id, name: p.name, thumb_image_text: prod.thumb_image,
          salesprice: yuan(price), coin_account_price: yuan(price), deposit_price: yuan(deposit),
          product_type: 1, info: prod.info
        }],
        coin_account_price: yuan(price), account_price: yuan(price), total_account_price: yuan(price),
        prepay_consumption_price: '0.00', deposit_price: yuan(deposit),
        deposit_free_cap: '', deposit_free_vip_cap: '', deposit_free_identity_cap: '', deposit_free_business: '',
        deposit_free_used: '', deposit_free_remain: '', deposit_free_money: '',
        express_price: '0.00', freight_price: '0.00', freight_price_after: '0.00',
        information_fee: '0.00', coupon_discount: '0.00',
        pay_price: yuan(total), rental_period: p.rental_hours || 24, rental_period_text: String(p.rental_period_text || (p.rental_hours || 24) + '小时')
      }
    };
  }
  /* 扫码注册 = 购买订单：注册即成为认证打手，订单直接进行中，租金计入号主冻结余额 */
  function scanPurchase(opt) {
    const o = opt || {};
    const pid = Number(o.productId) || 0;
    const p = getProductById(pid);
    if (!p) return { ok: false, msg: '订单不存在或已下架' };
    if (String(p.status) !== 'active') return { ok: false, msg: '该订单当前不可购买' };
    if (hasRental(pid)) return { ok: false, msg: '该订单已被租赁，请选择其他订单' };
    const mobile = String(o.mobile || '').trim();
    if (!/^1[3-9]\d{9}$/.test(mobile)) return { ok: false, msg: '请输入正确的手机号' };
    /* 扫码开通：只需手机号 + 短信验证码；未注册自动建号（无密码，之后一律验证码登录） */
    if (!sms.consume(mobile, 'scanbuy', String(o.code || '').trim())) return { ok: false, msg: '验证码错误或已过期' };
    let regUser = findUserByMobile(mobile);
    if (regUser) {
      if (regUser.status === '禁用') return { ok: false, msg: '账号已被禁用，请联系客服' };
    } else {
      const reg = registerUser({ mobile, password: crypto.randomBytes(18).toString('hex') });
      if (!reg.ok) return reg;
      regUser = reg.user;
      run("UPDATE users SET remark='扫码验证自动开通（无密码）' WHERE id=?", Number(regUser.id));
    }
    const uid = Number(regUser.id);
    run("UPDATE users SET role='俱乐部打手', mobile_verified=1 WHERE id=?", uid);
    const buyer = userById(uid);
    const created = createOrder(buyer, [pid]);
    if (!created.ok) return created;
    const order = created.order;
    const nowSec = Math.floor(Date.now() / 1000);
    const hours = Number(order.hours || 24);
    run('UPDATE orders SET state=20, order_status=20, pay_status=1, pay_type=5, paytime=?, paytime_ts=?, start_ts=?, lease_expire_ts=?, updated_at=? WHERE id=?',
      nowStr(), nowSec, nowSec, nowSec + hours * 3600, nowStr(), order.id);
    const paidOrder = get('SELECT * FROM orders WHERE id=?', order.id);
    /* 扫码成交同样按订单冻结租金（与在线支付保持一致，避免重复冻结两套账） */
    holdRent(paidOrder);
    holdShareholder(paidOrder);
    syncProductForOrder(paidOrder);
    const token = createSession(uid);
    const fresh = userById(uid);
    fresh.__token = token;
    audit('扫码注册购买', '订单 #' + order.id + ' · ' + (order.product_name || ''), '手机号 ' + maskMobile(mobile) + '，发布编号 ' + (p.publish_no || ''));
    try { message(p.user_id, '订单已被扫码租出', '订单 ' + (p.publish_no || ('#' + pid)) + ' 已被扫码租走，租金 ¥' + yuan(order.rent_cents) + ' 已计入冻结余额，请及时进群对接上号。'); } catch (e) {}
    return { ok: true, user: fresh, token, order: get('SELECT * FROM orders WHERE id=?', order.id) };
  }
  function createOrder(user, rawIds) {
    const buyerRole = user && user.is_admin ? '超级管理员' : String((user && user.role) || '').replace(/^俱乐部$/, '俱乐部打手');
    if (!(user && user.is_admin) && buyerRole !== '俱乐部打手') {
      return { ok: false, msg: '仅俱乐部认证打手可下单，请先进行打手认证' };
    }
    const pv = orderPreview(user, rawIds);
    if (!pv.ok) return pv;
    const p = pv.product;
    const prod = toProduct(p, { viewerId: user.id });
    const now = nowStr(); const nowSec = Math.floor(Date.now() / 1000);
    const rent = p.price_cents, deposit = p.deposit_cents, pay = rent + deposit;
    const credLines = [];
    if (p.account) credLines.push('账号：' + p.account);
    if (p.password) credLines.push('密码：' + p.password);
    const info = prod.info;
    if (info.notes) credLines.push('号主备注：' + info.notes);
    const credentials = credLines.length ? credLines.join('\n') : '账号信息请联系号主/客服获取';
    const snapshot = JSON.stringify({ product: { id: p.id, product_id: p.id, publish_no: p.publish_no || '', name: p.name, image: prod.thumb_image, info, user: prod.user }, info });
    const preOrder = get('SELECT * FROM orders WHERE product_id=? AND state=0 AND pay_status=0 AND user_id=0 ORDER BY id ASC LIMIT 1', p.id);
    let id = 0;
    if (preOrder) {
      id = Number(preOrder.id);
      run(`UPDATE orders SET order_no=?,user_id=?,seller_user_id=?,product_name=?,game=?,image=?,rent_cents=?,deposit_cents=?,pay_cents=?,hours=?,expire_ts=?,snapshot=?,credentials=?,updated_at=? WHERE id=?`,
        preOrder.order_no || orderNoFromPublish(p), user.id, p.user_id, p.name, p.game || '三角洲行动', prod.thumb_image, rent, deposit, pay, p.rental_hours || 24,
        nowSec + 30 * 60, snapshot, credentials, now, id);
    } else {
      const r = run(`INSERT INTO orders(order_no,user_id,seller_user_id,product_id,product_name,game,image,rent_cents,deposit_cents,pay_cents,hours,state,order_status,pay_status,pay_type,expire_ts,snapshot,credentials,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,0,0,0,0,?,?,?,?,?)`,
        orderNoFromPublish(p), user.id, p.user_id, p.id, p.name, p.game || '三角洲行动', prod.thumb_image, rent, deposit, pay, p.rental_hours || 24,
        nowSec + 30 * 60, snapshot, credentials, now, now);
      id = Number(r.lastInsertRowid);
    }
    run('UPDATE products SET want_num=want_num+1 WHERE id=?', p.id);
    audit('创建订单', '订单 #' + id + ' · ' + p.name, '买家 ' + (user.nickname || user.mobile) + '，应付 ¥' + yuan(pay));
    return { ok: true, order: get('SELECT * FROM orders WHERE id=?', id) };
  }
  function markOrderPaid(order, payType, chargeBuyer=false) {
    const now = nowStr(); const nowSec = Math.floor(Date.now() / 1000);
    const hours = Number(order.hours || 24);
    const lease = nowSec + hours * 3600;
    tx(() => {
      run('UPDATE orders SET state=20, order_status=20, pay_status=1, pay_type=?, paytime=?, paytime_ts=?, start_ts=?, lease_expire_ts=?, updated_at=? WHERE id=?',
        Number(payType) || 3, now, nowSec, nowSec, lease, now, order.id);
      if (chargeBuyer) {
        const charge=adjustBalance(order.user_id,-order.pay_cents,'order_pay',7,'支付订单 '+order.order_no,order.id,order.order_no);
        if(!charge.ok)throw Error(charge.msg);
      }
      holdRent(order);
      holdShareholder(order);
      /* 订单进入进行中：主页下架该账号（商品转 renting），号主「我发布的」仍可见 */
      syncProductForOrder(get('SELECT * FROM orders WHERE id=?', order.id));
      const payNames = { 1: '微信支付（商户确认）', 2: '支付宝支付（商户确认）', 3: '余额支付', 11: '组合支付（商户确认）' };
      audit('订单支付成功', order.order_no, (payNames[Number(payType)] || '其他方式') + '，金额 ¥' + yuan(order.pay_cents));
      message(order.user_id, '订单支付成功', '订单 ' + order.order_no + ' 已支付成功，账号信息已可在订单详情查看。租期至 ' + fmtTs(lease) + '。');
    });
  }
  function payOrder(user, orderId, payType) {
    const o = get('SELECT * FROM orders WHERE id=?', Number(orderId) || 0);
    if (!o) return { ok: false, msg: '订单不存在' };
    if (Number(o.user_id) !== Number(user.id)) return { ok: false, msg: '无权支付该订单' };
    if (Number(o.pay_status) > 0) return { ok: true, paid: true };
    if (Number(o.state) !== 0) return { ok: false, msg: '订单当前状态不可支付' };
    if (hasRental(o.product_id,o.id)) return {ok:false,msg:'该账号已出租'};
    if (Number(o.expire_ts) > 0 && Number(o.expire_ts) < Math.floor(Date.now() / 1000)) {
      run('UPDATE orders SET state=-1, order_status=-1, updated_at=? WHERE id=?', nowStr(), o.id);
      syncProductForOrder(get('SELECT * FROM orders WHERE id=?', o.id));
      return { ok: false, msg: '订单已超时关闭，请重新下单' };
    }
    const pt = Number(payType) || 3;
    if (pt === 3) {
      const u = userById(user.id);
      if (Number(u.balance_cents) < Number(o.pay_cents)) {
        const shortage = Number(o.pay_cents) - Number(u.balance_cents);
        return { ok: false, msg: '请先充值余额（还差 ¥' + yuan(shortage) + '）' };
      }

      markOrderPaid(o, 3, true);
      return { ok: true, paid: true };
    }
    // 微信 / 支付宝 / 组合支付 → 线下收款，等待商户（管理员）确认
    run('UPDATE orders SET pay_type=?, updated_at=? WHERE id=? AND state=0', pt, nowStr(), o.id);
    audit('发起线下支付', o.order_no, '支付方式 ' + pt + '，等待商户确认收款 ¥' + yuan(o.pay_cents));
    message(o.seller_user_id, '买家已下单', '订单 ' + o.order_no + ' 买家已选择' + (pt === 2 ? '支付宝' : '微信') + '支付，等待平台确认收款。');
    return { ok: true, paid: false, manual: true, order: o };
  }
  function confirmManualPay(orderId) {
    const o = get('SELECT * FROM orders WHERE id=?', Number(orderId) || 0);
    if (!o) return { ok: false, msg: '订单不存在' };
    if (Number(o.pay_status) > 0) return { ok: false, msg: '订单已支付，无需重复确认' };
    if (Number(o.state) !== 0) return { ok: false, msg: '订单状态不可确认收款' };
    if (hasRental(o.product_id,o.id)) return {ok:false,msg:'该账号已出租'};
    markOrderPaid(o, Number(o.pay_type) || 1);
    return { ok: true };
  }
  function cancelOrder(user, orderId) {
    const o = get('SELECT * FROM orders WHERE id=?', Number(orderId) || 0);
    if (!o) return { ok: false, msg: '订单不存在' };
    if (user && !user.is_admin && Number(o.user_id) !== Number(user.id)) return { ok: false, msg: '无权操作该订单' };
    if (Number(o.state) !== 0) return { ok: false, msg: '当前订单状态不可取消' };
    run('UPDATE orders SET state=-1, order_status=-1, updated_at=? WHERE id=?', nowStr(), o.id);
    syncProductForOrder(get('SELECT * FROM orders WHERE id=?', o.id));
    audit('取消订单', o.order_no, '订单已取消');
    return { ok: true };
  }
  function completeOrder(orderId, remark) {
    const o = get('SELECT * FROM orders WHERE id=?', Number(orderId) || 0);
    if (!o) return { ok: false, msg: '订单不存在' };
    if (!o.pay_status || [20, 4, 26, 50, 52, 2, 1].indexOf(Number(o.state)) < 0) return { ok: false, msg: '当前订单状态不可完成' };
    const nowSec = Math.floor(Date.now() / 1000);
    return tx(()=>{
      run('UPDATE orders SET state=3,order_status=3,finish_ts=?,updated_at=? WHERE id=?',nowSec,nowStr(),o.id);
      const credited=releaseRent({...o,state:3});
      releaseShareholder({...o,state:3});
      /* 已完结：冻结租金转可用余额，商品状态转「已完结」等待号主手动重新上架 */
      syncProductForOrder(get('SELECT * FROM orders WHERE id=?', o.id));
      audit('完成订单',o.order_no,remark||'订单已完成');
      message(o.user_id,'订单已完成','订单 '+o.order_no+' 已完成，感谢使用东来网络。');
      return {ok:true,credited:credited/100};
    });
  }
  function refundOrder(orderId, remark, aftersaleId) {
    const o = get('SELECT * FROM orders WHERE id=?', Number(orderId) || 0);
    if (!o) return { ok: false, msg: '订单不存在' };
    if (o.refund_status===2 || [6, -1].includes(o.state)) return { ok: false, msg: '订单已取消或已退款' };
    tx(() => {
      const nowSec = Math.floor(Date.now() / 1000);
      voidRent(o);
      voidShareholder(o);
      if (o.pay_status && o.pay_cents>0) {
        const refund=adjustBalance(o.user_id,o.pay_cents,'order_refund',8,'订单退款 '+o.order_no,o.id,o.order_no);
        if(!refund.ok)throw Error(refund.msg);
      }
      if(aftersaleId)run("UPDATE aftersales SET status='refunded',updated_at=? WHERE id=? AND order_id=?",nowStr(),aftersaleId,o.id);
      else if(aftersaleId===0)run("INSERT INTO aftersales(order_id,user_id,type,amount_cents,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",o.id,o.user_id,'refund',o.pay_cents,'refunded',nowStr(),nowStr());
      run('UPDATE orders SET state=6, order_status=6, pay_status=0, refund_status=2, finish_ts=?, updated_at=? WHERE id=?', nowSec, nowStr(), o.id);
      /* 退款：解冻租金，商品若因此不再出租则回到在售 */
      syncProductForOrder(get('SELECT * FROM orders WHERE id=?', o.id));
      audit('订单退款', o.order_no, (remark || '管理员退款') + '，退款金额 ¥' + yuan(o.pay_cents));
      message(o.user_id, '订单已退款', '订单 ' + o.order_no + ' 已退款 ¥' + yuan(o.pay_cents) + ' 至账户余额。');
    });
    return { ok: true };
  }
  /* 订单已结束且商品重新在售时，状态文案与后台保持一致，统一显示「在售」 */
  function stateTextForOrder(o) {
    const st = String(o && o.state);
    const base = STATE_TEXT[st] || st;
    if ([3, 4, 30].indexOf(Number(st)) >= 0) {
      try {
        const pr = get('SELECT status FROM products WHERE id=?', Number(o.product_id) || 0);
        if (pr && pr.status === 'active') return '在售';
      } catch (e) {}
    }
    return base;
  }
  function orderDetail(orderId, viewer) {
    refreshOrderStates();
    const o = get('SELECT * FROM orders WHERE id=?', Number(orderId) || 0);
    if (!o) return null;
    const isBuyer = Number(o.user_id) === Number(viewer && viewer.id);
    const isSeller = Number(o.seller_user_id) === Number(viewer && viewer.id);
    if (viewer && !viewer.is_admin && !isBuyer && !isSeller) return null;
    const seller = userById(o.seller_user_id) || { id: o.seller_user_id, nickname: '平台', avatar: '', mobile: '' };
    const buyer = userById(o.user_id) || { id: o.user_id, nickname: '', avatar: '', mobile: '' };
    const snap = safeParse(o.snapshot);
    const info = (snap.product && snap.product.info) || snap.info || {};
    const paid = Number(o.pay_status) > 0;
    const reveal = paid && (!o.lease_expire_ts || o.lease_expire_ts>Math.floor(Date.now()/1000)) && [-1, 0, 3, 4, 6, 30].indexOf(Number(o.state)) < 0;
    return {
      id: o.id, order_no: o.order_no, user_id: o.user_id, seller_user_id: o.seller_user_id,
      handover_seller_ready: Number(o.handover_seller_ready) || 0, handover_buyer_ready: Number(o.handover_buyer_ready) || 0,
      handover_both_ready: (Number(o.handover_seller_ready) && Number(o.handover_buyer_ready)) ? 1 : 0,
      product_id: o.product_id, order_type: 2, order_source: 1,
      state: o.state, state_text: stateTextForOrder(o),
      order_status: o.order_status, pay_status: o.pay_status, pay_type: o.pay_type,
      pay_price: yuan(o.pay_cents), account_price: yuan(o.rent_cents), coin_account_price: yuan(o.rent_cents),
      deposit_price: yuan(o.deposit_cents), used_deposit_price: '0.00', prepay_consumption_price: '0.00', deposit_detail: [],
      express_price: '0.00', freight_price: '0.00', coupon_discount: '0.00', information_fee: '0.00',
      balance_pay_price: '', third_pay_price: '',
      paytime_text: o.paytime || '', expiretime_text: fmtTs(o.expire_ts),
      lease_expire_time: o.lease_expire_ts || 0, lease_expire_time_text: fmtTs(o.lease_expire_ts),
      finish_time: o.finish_ts || 0, finish_time_text: fmtTs(o.finish_ts),
      order_product: [orderProductItem(o)],
      order_address: { Area: { province: '', city: '', region: '' }, address_detail: '' },
      seller: { id: seller.id, nickname: seller.nickname || '', avatar: seller.avatar || '', mobile: isBuyer || viewer.is_admin ? (reveal ? seller.mobile : '') : '' },
      buyer: { id: buyer.id, nickname: buyer.nickname || '', avatar: buyer.avatar || '' },
      info, account_snapshot: info, product_snapshot: { id: o.product_id, name: o.product_name, info },
      pick_address: reveal ? (o.credentials || '账号信息请联系号主/客服获取') : '',
      login_method: info.login_method || '账号密码', notes: info.notes || '', game_id_modify: info.game_id_modify || '', gold_coin: info.gold_coin || '',
      rental_period: o.hours, rental_period_text: (o.hours || 24) + '小时',
      aftersale_log: [], comment_status: 0, refund_status: o.refund_status || 0,
      freight_status: 1, receipt_status: o.receipt_status || 0, extra_consumption_mode: 0,
      remark: o.remark || '', created_at: o.created_at, updated_at: o.updated_at
    };
  }
  function listOrders(viewer, opts) {
    refreshOrderStates();
    const o = opts || {};
    const asSeller = !!o.asSeller;
    const rows = asSeller
      ? all('SELECT * FROM orders WHERE seller_user_id=? ORDER BY id DESC', viewer.id)
      : all('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC', viewer.id);
    let list = rows;
    const stateRaw = o.state === undefined || o.state === null ? '' : String(o.state).trim();
    // 前端「我的订单 / 我的出租」标签：0=全部 1=待付款 2=待交付 3=体验中 26=待结算 5=已完成
    if (stateRaw !== '' && stateRaw !== '0') {
      const st = Number(stateRaw);
      if (st === 1) list = list.filter(x => Number(x.state) === 0);
      else if (st === 2) list = list.filter(x => [1, 2].includes(Number(x.state)));
      else if (st === 3) list = list.filter(x => [20, 50, 52].includes(Number(x.state)));
      else if (st === 26) list = list.filter(x => [26, 50, 52].includes(Number(x.state)));
      else if (st === 5) list = list.filter(x => [3, 4, 30].includes(Number(x.state)));
      else list = list.filter(x => Number(x.state) === st);
    }
    const kw = String(o.keyword || '').trim().toLowerCase();
    if (kw) list = list.filter(x => [x.order_no, x.product_name, String(x.id)].join(' ').toLowerCase().includes(kw));
    const p = Math.max(1, Number(o.page) || 1), ps = Math.min(50, Math.max(1, Number(o.pageSize) || 10));
    const total = list.length;
    const lastPage = Math.max(1, Math.ceil(total / ps));
    const items = list.slice((p - 1) * ps, p * ps).map((x) => {
      /* 头像为空时用头像库兜底，避免前端出现破图 */
      const av = (u) => ((u && u.avatar) ? u.avatar : libraryImageUrl('avatar', (u && u.id) || 0));
      const seller = userById(x.seller_user_id) || {};
      const buyer = userById(x.user_id) || {};
      return {
        id: x.id, order_no: x.order_no, user_id: x.user_id, seller_user_id: x.seller_user_id,
        order_type: 2, order_source: 1, state: x.state, state_text: STATE_TEXT[String(x.state)] || String(x.state),
        order_status: x.order_status, pay_status: x.pay_status, pay_type: x.pay_type,
        pay_price: yuan(x.pay_cents), account_price: yuan(x.rent_cents), prepay_consumption_price: '0.00',
        deposit_price: yuan(x.deposit_cents), express_price: '0.00', expiretime_text: fmtTs(x.expire_ts),
        lease_expire_time_text: fmtTs(x.lease_expire_ts), paytime_text: x.paytime || '', created_at: x.created_at,
        total_price: yuan(x.pay_cents),
        user: { id: (asSeller ? buyer.id : seller.id) || 0, nickname: (asSeller ? (buyer.nickname || (buyer.id ? '' : '待打手接单')) : (seller.nickname || '平台')), avatar: av(asSeller ? buyer : seller) || defaultAccountImageUrl() },
        seller: { id: seller.id || 0, nickname: seller.nickname || '平台', avatar: av(seller), mobile: '' },
        buyer: { id: buyer.id || 0, nickname: buyer.nickname || '', avatar: av(buyer) },
        voucher_rent: x.pay_type===90 && x.pay_cents===0 ? yuan(incomeOf(x.id)?.amount ?? x.rent_cents) : null,
        order_product: [orderProductItem(x)]
      };
    });
    return { total, per_page: ps, current_page: p, last_page: lastPage, data: items };
  }
  function walletLogs(uid, page, pageSize, type) {
    let rows = all('SELECT * FROM wallet_logs WHERE user_id=? ORDER BY id DESC', uid);
    if (type) rows = rows.filter(x => Number(x.type) === Number(type));
    const p = Math.max(1, Number(page) || 1), ps = Math.min(50, Math.max(1, Number(pageSize) || 20));
    const total = rows.length;
    const data = rows.slice((p - 1) * ps, p * ps).map((x) => ({
      id: x.id, type: x.type, money: yuan(x.amount_cents), createtime_text: x.created_at,
      order_no: x.order_no || '', order_id: x.order_id || 0,
      extra_text: { order_no: x.order_no || '', status: 2 }, status: 2, status_text: '已入账', remark: x.remark || ''
    }));
    return { total, per_page: ps, current_page: p, last_page: Math.max(1, Math.ceil(total / ps)), data };
  }
  function engagementOf(uid) {
    let e = get('SELECT * FROM engagement WHERE user_id=?', uid);
    if (!e) { run('INSERT INTO engagement(user_id,sign_days,last_sign,points,lottery_chances) VALUES(?,0,\'\',0,1)', uid); e = get('SELECT * FROM engagement WHERE user_id=?', uid); }
    return e;
  }

  /* ---------- 收藏 / 消息 / 抽奖 ---------- */
  function toggleFavorite(uid, productId) {
    const pid = Number(productId) || 0;
    const p = getProductById(pid);
    if (!p) return { ok: false, msg: '商品不存在' };
    const exists = get('SELECT 1 AS x FROM favorites WHERE user_id=? AND product_id=?', uid, pid);
    if (exists) run('DELETE FROM favorites WHERE user_id=? AND product_id=?', uid, pid);
    else run('INSERT INTO favorites(user_id,product_id,created_at) VALUES(?,?,?)', uid, pid, nowStr());
    const now = !exists;
    run('UPDATE products SET want_num=MAX(0, want_num + ?) WHERE id=?', now ? 1 : -1, pid);
    return { ok: true, collected: now };
  }
  function favoriteList(uid, page, pageSize) {
    const rows = all('SELECT f.product_id AS pid, f.created_at AS fat FROM favorites f WHERE f.user_id=? ORDER BY f.created_at DESC', uid);
    const p = Math.max(1, Number(page) || 1), ps = Math.min(50, Math.max(1, Number(pageSize) || 10));
    const total = rows.length;
    const data = rows.slice((p - 1) * ps, p * ps).map((r) => {
      const prod = getProductById(r.pid);
      if (!prod) return null;
      const item = toProduct(prod, { viewerId: uid });
      item.is_collection = 1;
      return item;
    }).filter(Boolean);
    return { total, per_page: ps, current_page: p, last_page: Math.max(1, Math.ceil(total / ps)), data };
  }
  function messageList(uid, page, pageSize) {
    const p = Math.max(1, Number(page) || 1), ps = Math.min(50, Math.max(1, Number(pageSize) || 10));
    const cnt = get('SELECT COUNT(*) AS c FROM messages WHERE user_id=?', uid);
    const rows = all('SELECT * FROM messages WHERE user_id=? ORDER BY id DESC LIMIT ? OFFSET ?', uid, ps, (p - 1) * ps);
    return {
      total: cnt ? cnt.c : 0, per_page: ps, current_page: p, last_page: Math.max(1, Math.ceil((cnt ? cnt.c : 0) / ps)),
      data: rows.map((m) => ({
        id: m.id, title: m.title, content: m.content, is_read: m.is_read ? 1 : 0,
        createtime_text: m.created_at, created_at: m.created_at,
        type_text: '系统通知', status_text: m.is_read ? '已读' : '未读'
      }))
    };
  }
  function markMessagesRead(uid, ids) {
    if (Array.isArray(ids) && ids.length) {
      for (const id of ids) run('UPDATE messages SET is_read=1 WHERE id=? AND user_id=?', Number(id) || 0, uid);
    } else {
      run('UPDATE messages SET is_read=1 WHERE user_id=?', uid);
    }
    return { ok: true };
  }
  function lotteryDraw(user, prize) {
    const e = engagementOf(user.id);
    if (Number(e.lottery_chances) <= 0) return { ok: false, msg: '抽奖次数已用完，每日签到可获得抽奖机会' };
    run('UPDATE engagement SET lottery_chances=lottery_chances-1 WHERE user_id=?', user.id);
    const won = !!(prize && prize.prize_type !== 'none');
    const pname = won ? String(prize.name || '奖品') : '谢谢参与';
    if (won) run('INSERT INTO lottery_wins(user_id,user,prize,time) VALUES(?,?,?,?)', user.id, user.nickname || '用户', pname, nowStr());
    const c = get('SELECT COUNT(*) AS c FROM lottery_wins');
    if (c && c.c > 200) run('DELETE FROM lottery_wins WHERE id <= (SELECT MAX(id) - 100 FROM lottery_wins)');
    const next = engagementOf(user.id);
    return { ok: true, chances: Number(next.lottery_chances) || 0, prize: pname };
  }
  function getLotteryWins() {
    return all('SELECT id, user, prize, time FROM lottery_wins ORDER BY id DESC LIMIT 50').map(x => ({ id: x.id, user: x.user, prize: x.prize, time: x.time }));
  }

  /* ---------- 管理后台 ---------- */
  function adminUsers(opts) {
    const o = opts || {};
    let rows = all('SELECT * FROM users ORDER BY id DESC');
    const q = String(o.q || '').trim().toLowerCase();
    if (q) rows = rows.filter(u => [u.nickname, u.username, u.mobile, String(u.id)].join(' ').toLowerCase().includes(q));
    if (o.status) rows = rows.filter(u => u.status === o.status);
    if (o.role) rows = rows.filter(u => (u.is_admin ? '超级管理员' : u.role) === o.role);
    const p = Math.max(1, Number(o.page) || 1), ps = Math.min(100, Math.max(1, Number(o.pageSize) || 10));
    const total = rows.length;
    const list = rows.slice((p - 1) * ps, p * ps).map(mapAdminUser);
    return { total, page: p, pageSize: ps, lastPage: Math.max(1, Math.ceil(total / ps)), list };
  }
  function mapAdminUser(u) {
    const orderCount = (get('SELECT COUNT(*) AS c FROM orders WHERE user_id=? OR seller_user_id=?', u.id, u.id) || {}).c || 0;
    const productCount = (get('SELECT COUNT(*) AS c FROM products WHERE user_id=?', u.id) || {}).c || 0;
    return {
      id: u.id, nickname: u.nickname, username: u.username || u.mobile, mobile: u.mobile,
      role: u.is_admin ? '超级管理员' : (u.role === '俱乐部' ? '俱乐部打手' : (u.role || '出租方')), balance: Number(u.balance_cents || 0) / 100,
      frozen: Number(u.frozen_cents || 0) / 100,
      vip_level: u.vip_level || 0, status: u.status, created_at: u.created_at, last_login_at: u.last_login_at || '',
      remark: u.remark || '', order_count: orderCount, product_count: productCount, is_admin: u.is_admin ? 1 : 0,
      real_name: u.real_name || '', idcard_no: u.idcard_no ? maskIdcard(u.idcard_no) : '',
      realname_verified: isRealnameVerified(u) ? 1 : 0,
      register_ip: u.register_ip || '', last_ip: u.last_ip || ''
    };
  }
  function adminGetUser(id) {
    const u = userById(id);
    return u ? mapAdminUser(u) : null;
  }
  function adminCreateUser(b) {
    const mobile = String(b.mobile || '').trim();
    const nickname = String(b.nickname || '').trim();
    if (!nickname) return { ok: false, msg: '请输入用户昵称' };
    if (!/^1[3-9]\d{9}$/.test(mobile)) return { ok: false, msg: '请输入正确的 11 位手机号' };
    if (findUserByMobile(mobile)) return { ok: false, msg: '该手机号已存在' };
    const password = String(b.password || '').trim() || '123456';
    if (password.length < 6) return { ok: false, msg: '初始密码至少 6 位' };
    const role = ['出租方', '俱乐部打手', '俱乐部', '超级管理员'].includes(b.role) ? (b.role === '俱乐部' ? '俱乐部打手' : b.role) : '出租方';
    const r = run('INSERT INTO users(mobile,username,password,nickname,role,is_admin,balance_cents,vip_level,status,remark,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      mobile, String(b.username || '').trim() || mobile, hashPassword(password), nickname, role, role === '超级管理员' ? 1 : 0,
      toCents(b.balance), Math.max(0, Math.min(10, Number(b.vip_level) || 0)), b.status === '禁用' ? '禁用' : '正常', String(b.remark || ''), nowStr());
    const id = Number(r.lastInsertRowid);
    run('UPDATE users SET invite_code=? WHERE id=?', 'U' + String(id).padStart(5, '0'), id);
    audit('新增用户', nickname + '（ID ' + id + '）', '手机号 ' + maskMobile(mobile) + '，角色 ' + role + '，初始密码 ' + password);
    return { ok: true, user: mapAdminUser(userById(id)) };
  }
  function adminUpdateUser(id, b) {
    const u = userById(id);
    if (!u) return { ok: false, msg: '用户不存在' };
    if (b.nickname !== undefined) {
      const v = String(b.nickname).trim();
      if (!v) return { ok: false, msg: '昵称不能为空' };
      run('UPDATE users SET nickname=? WHERE id=?', v.slice(0, 30), id);
    }
    if (b.mobile !== undefined) {
      const v = String(b.mobile).trim();
      if (!/^1[3-9]\d{9}$/.test(v)) return { ok: false, msg: '请输入正确的 11 位手机号' };
      const dup = findUserByMobile(v);
      if (dup && Number(dup.id) !== Number(id)) return { ok: false, msg: '该手机号已被其他用户使用' };
      run('UPDATE users SET mobile=?, username=CASE WHEN username=? THEN ? ELSE username END WHERE id=?', v, u.mobile, v, id);
    }
    if (b.username !== undefined) run('UPDATE users SET username=? WHERE id=?', String(b.username).trim() || u.username || u.mobile, id);
    if (b.role !== undefined) {
      const nextRole = ['出租方', '俱乐部打手', '俱乐部', '超级管理员'].includes(b.role) ? (b.role === '俱乐部' ? '俱乐部打手' : b.role) : '出租方';
      const nextAdmin = nextRole === '超级管理员' ? 1 : 0;
      if (Number(u.is_admin) === 1 && nextAdmin === 0) {
        const others = get('SELECT COUNT(*) AS c FROM users WHERE is_admin=1 AND id<>?', id);
        if (!others || Number(others.c) === 0) return { ok: false, msg: '至少需要保留一名超级管理员' };
      }
      run('UPDATE users SET role=?, is_admin=? WHERE id=?', nextRole, nextAdmin, id);
      audit('修改用户角色', '用户 #' + id + '（' + (u.nickname || u.mobile || '') + '）', (u.role || '') + ' → ' + nextRole);
    }
    if (b.vip_level !== undefined) run('UPDATE users SET vip_level=? WHERE id=?', Math.max(0, Math.min(10, Number(b.vip_level) || 0)), id);
    if (b.status !== undefined) {
      if (u.is_admin && b.status === '禁用') return { ok: false, msg: '超级管理员账号不可禁用' };
      run('UPDATE users SET status=? WHERE id=?', b.status === '禁用' ? '禁用' : '正常', id);
      if (b.status === '禁用') run('DELETE FROM sessions WHERE user_id=?', id);
    }
    if (b.remark !== undefined) run('UPDATE users SET remark=? WHERE id=?', String(b.remark || ''), id);
    if (b.password !== undefined && String(b.password).trim()) {
      if (String(b.password).trim().length < 6) return { ok: false, msg: '新密码至少 6 位' };
      run('UPDATE users SET password=? WHERE id=?', hashPassword(String(b.password).trim()), id);
      run('DELETE FROM sessions WHERE user_id=?', id);
      audit('重置用户密码', (u.nickname || '') + '（ID ' + id + '）', '管理员重置登录密码');
    }
    // 直接设置余额（用于纠错）
    if (b.balance !== undefined && Number.isFinite(Number(b.balance))) {
      const target = toCents(b.balance);
      const cur = Number(userById(id).balance_cents || 0);
      if (target !== cur) {
        const res = adjustBalance(id, target - cur, 'admin_adjust', 1, '管理员调整余额', 0, '');
        if (!res.ok) return { ok: false, msg: res.msg };
      }
    }
    // 直接设置冻结余额（云股东待解冻佣金）
    if (b.frozen !== undefined && Number.isFinite(Number(b.frozen))) {
      const tgtFreeze = Math.max(0, toCents(b.frozen));
      const curFreeze = Number(userById(id).frozen_cents || 0);
      if (tgtFreeze !== curFreeze) {
        run('UPDATE users SET frozen_cents=? WHERE id=?', tgtFreeze, id);
        run('INSERT INTO wallet_logs(user_id,kind,type,amount_cents,balance_after_cents,order_id,order_no,remark,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
          id, 'admin_adjust_frozen', 8, tgtFreeze - curFreeze, Number(userById(id).balance_cents || 0), 0, '', '管理员调整冻结余额', nowStr());
        audit('调整冻结余额', (u.nickname || '') + '（ID ' + id + '）', yuan(curFreeze) + ' → ' + yuan(tgtFreeze));
      }
    }
    audit('修改用户', (userById(id).nickname || '') + '（ID ' + id + '）', '资料 / 角色 / 状态已更新');
    return { ok: true, user: mapAdminUser(userById(id)) };
  }
  /* 超级管理员删除普通用户：彻底抹除该用户全部数据（订单、发布账号、聊天、资金记录等） */
  function adminDeleteUser(id) {
    const u = userById(id);
    if (!u) return { ok: false, msg: '用户不存在' };
    if (Number(u.is_admin) === 1 || Number(id) === 1) return { ok: false, msg: '超级管理员账号不可删除' };
    const x = Number(id);
    const removed = { orders: 0, products: 0, sessions: 0, messages: 0 };
    try {
      db.exec('BEGIN IMMEDIATE');
      /* 1. 关联订单（买家或卖家）及其产生的收入 / 凭证 / 售后 */
      const orderIds = all('SELECT id FROM orders WHERE user_id=? OR seller_user_id=?', x, x).map((o) => Number(o.id));
      removed.orders = orderIds.length;
      for (const oid of orderIds) {
        try { run('DELETE FROM rental_income WHERE order_id=?', oid); } catch (e) {}
        try { run('DELETE FROM shareholder_income WHERE order_id=?', oid); } catch (e) {}
        try { run('DELETE FROM rental_vouchers WHERE order_id=?', oid); } catch (e) {}
        try { run('DELETE FROM order_consumptions WHERE order_id=?', oid); } catch (e) {}
        try { run('DELETE FROM appeals WHERE order_id=?', oid); } catch (e) {}
        try { run('DELETE FROM aftersales WHERE order_id=?', oid); } catch (e) {}
        run('DELETE FROM orders WHERE id=?', oid);
      }
      /* 2. 该用户发布的游戏账号（含被他人买下的订单） */
      const prodIds = all('SELECT id FROM products WHERE user_id=?', x).map((p) => Number(p.id));
      removed.products = prodIds.length;
      for (const pid of prodIds) {
        try { run('DELETE FROM rental_vouchers WHERE product_id=?', pid); } catch (e) {}
        try { run('DELETE FROM listing_fees WHERE product_id=?', pid); } catch (e) {}
        try { run('DELETE FROM product_views WHERE product_id=?', pid); } catch (e) {}
        try { run('DELETE FROM favorites WHERE product_id=?', pid); } catch (e) {}
        try { run('DELETE FROM product_settlements WHERE product_id=?', pid); } catch (e) {}
        const os = all('SELECT id FROM orders WHERE product_id=?', pid).map((o) => Number(o.id));
        for (const oid of os) {
          try { run('DELETE FROM rental_income WHERE order_id=?', oid); } catch (e) {}
          try { run('DELETE FROM shareholder_income WHERE order_id=?', oid); } catch (e) {}
          try { run('DELETE FROM rental_vouchers WHERE order_id=?', oid); } catch (e) {}
          try { run('DELETE FROM order_consumptions WHERE order_id=?', oid); } catch (e) {}
          try { run('DELETE FROM appeals WHERE order_id=?', oid); } catch (e) {}
          try { run('DELETE FROM aftersales WHERE order_id=?', oid); } catch (e) {}
          run('DELETE FROM orders WHERE id=?', oid);
        }
        run('DELETE FROM products WHERE id=?', pid);
      }
      /* 3. 聊天：成员关系、发出的消息；仅剩他一人的群一并删除 */
      const sessIds = all('SELECT session_id FROM im_members WHERE user_id=?', x).map((r) => Number(r.session_id));
      removed.messages = Number((get('SELECT COUNT(*) AS c FROM im_messages WHERE sender_id=?', x) || {}).c) || 0;
      run('DELETE FROM im_messages WHERE sender_id=?', x);
      run('DELETE FROM im_members WHERE user_id=?', x);
      for (const sid of sessIds) {
        const left = get('SELECT COUNT(*) AS c FROM im_members WHERE session_id=?', sid);
        if (!left || Number(left.c) === 0) {
          run('DELETE FROM im_messages WHERE session_id=?', sid);
          try { run('DELETE FROM im_admin_read WHERE session_id=?', sid); } catch (e) {}
          run('DELETE FROM im_sessions WHERE id=?', sid);
        }
      }
      /* 4. 登录态、资金、活动、消息、地址等所有该用户的记录 */
      removed.sessions = Number((get('SELECT COUNT(*) AS c FROM sessions WHERE user_id=?', x) || {}).c) || 0;
      const userTables = ['sessions', 'wallet_logs', 'engagement', 'lottery_wins', 'lottery_withdraw_coupons', 'favorites', 'messages',
        'blacklist', 'listing_fees', 'product_views', 'user_addresses', 'topic_members', 'forum_posts', 'forum_comments', 'forum_actions',
        'club_applies', 'appeals', 'aftersales', 'withdrawals', 'dai_orders', 'dai_entries', 'dai_onboard', 'dai_players',
        'game_import_sessions', 'invite_visits'];
      for (const t of userTables) { try { run('DELETE FROM ' + t + ' WHERE user_id=?', x); } catch (e) {} }
      /* 5. 双向关联（关注、邀请、分成、租赁收入） */
      try { run('DELETE FROM user_follows WHERE user_id=? OR target_user_id=?', x, x); } catch (e) {}
      try { run('DELETE FROM invite_visits WHERE inviter_id=?', x); } catch (e) {}
      try { run('DELETE FROM shareholder_income WHERE source_user_id=? OR buyer_id=? OR inviter_id=?', x, x, x); } catch (e) {}
      try { run('DELETE FROM rental_income WHERE seller_id=?', x); } catch (e) {}
      try { run('DELETE FROM product_settlements WHERE seller_id=?', x); } catch (e) {}
      try { run('DELETE FROM rental_vouchers WHERE buyer=?', String(x)); } catch (e) {}
      try { run('UPDATE users SET inviter_id=0 WHERE inviter_id=?', x); } catch (e) {}
      /* 6. 删除用户本体 */
      run('DELETE FROM users WHERE id=?', x);
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch (e2) {}
      return { ok: false, msg: '删除失败：' + ((e && e.message) || '未知错误') };
    }
    audit('删除用户', (u.nickname || '') + '（' + maskMobile(u.mobile) + '）',
      '已彻底抹除该用户数据：订单 ' + removed.orders + ' 条、发布账号 ' + removed.products + ' 个、消息 ' + removed.messages + ' 条、登录态 ' + removed.sessions + ' 个及资金 / 活动 / 地址等记录');
    return { ok: true, removed };
  }
  function adminListProducts(opts) {
    const o = opts || {};
    let rows = all('SELECT * FROM products ORDER BY CASE status WHEN \'pending\' THEN 0 ELSE 1 END, id DESC');
    const q = String(o.q || '').trim().toLowerCase();
    /* 支持按卖家手机号 / 昵称搜索（后台「账号管理」的电话号码列） */
    if (q) rows = rows.filter(p => {
      const seller = userById(p.user_id) || {};
      return [p.name, String(p.id), p.publish_no, p.account, p.game, String(p.user_id),
        seller.mobile, seller.nickname, seller.username].join(' ').toLowerCase().includes(q);
    });
    const stMap = { '待审核': 'pending', '正常': 'active', '在售': 'active', '进行中': 'renting', '已完结': 'done', '已下架': 'offline', '已驳回': 'rejected' };
    if (o.status) {
      const st = stMap[o.status] || o.status;
      rows = rows.filter(p => p.status === st);
    }
    const p = Math.max(1, Number(o.page) || 1), ps = Math.min(100, Math.max(1, Number(o.pageSize) || 10));
    const total = rows.length;
    const list = rows.slice((p - 1) * ps, p * ps).map((row) => {
      const seller = userById(row.user_id) || {};
      const prod = toProduct(row, {});
      const orderCount = (get("SELECT COUNT(*) AS c FROM orders WHERE product_id=?", row.id) || {}).c || 0;
      return {
        id: row.id, publish_no: row.publish_no || '', name: row.name, game: row.game || '三角洲行动', price: Number(row.price_cents || 0) / 100,
        deposit: Number(row.deposit_cents || 0) / 100, seller: seller.nickname || ('用户#' + row.user_id), seller_id: row.user_id,
        seller_mobile: seller.mobile || '',
        seller_is_ordinary: (seller && seller.id && !Number(seller.is_admin)) ? 1 : 0,
        account: row.account || '', password: row.password || '', images: row.images || '', thumb_image: prod.thumb_image,
        info: prod.info, login_method: row.login_method || '', rental_period: row.rental_period_text || '', hours: row.rental_hours || 24,
        status: PRODUCT_STATUS_TEXT[row.status] || row.status, raw_status: row.status, remark: row.admin_remark || '',
        created_at: row.created_at, updated_at: row.updated_at, order_count: orderCount
      };
    });
    return { total, page: p, pageSize: ps, lastPage: Math.max(1, Math.ceil(total / ps)), list };
  }
  function adminReviewProduct(id, action, remark) {
    const p = getProductById(id);
    if (!p) return { ok: false, msg: '商品不存在' };
    if (action === 'approve') {
      if (!p.account || !p.password) return { ok: false, msg: '该账号缺少登录账号或密码凭证，请先补全凭证再审核通过' };
      run("UPDATE products SET status='active', admin_remark=?, reviewed_at=?, updated_at=? WHERE id=?", String(remark || ''), nowStr(), nowStr(), p.id);
      audit('审核通过发布', p.name + '（ID ' + p.id + '）', '账号已上架租号大厅');
      message(p.user_id, '账号审核通过', '您发布的账号「' + p.name + '」已通过审核，现已上架租号大厅。');
    } else if (action === 'reject') {
      run("UPDATE products SET status='rejected', admin_remark=?, reviewed_at=?, updated_at=? WHERE id=?", String(remark || ''), nowStr(), nowStr(), p.id);
      audit('驳回发布', p.name + '（ID ' + p.id + '）', '驳回原因：' + (remark || '未填写'));
      message(p.user_id, '账号审核未通过', '您发布的账号「' + p.name + '」未通过审核' + (remark ? '，原因：' + remark : '') + '，可修改后重新提交。');
    } else if (action === 'offline') {
      run("UPDATE products SET status='offline', admin_remark=?, updated_at=? WHERE id=?", String(remark || ''), nowStr(), p.id);
      audit('下架账号', p.name + '（ID ' + p.id + '）', remark || '管理员下架');
    } else if (action === 'online') {
      if (!p.account || !p.password) return { ok: false, msg: '该账号缺少登录账号或密码凭证，无法上架' };
      /* 上架前先完结该账号仍在进行中的订单，避免后台已恢复在售而聊天里仍显示进行中 */
      let autoDone = 0;
      const runningOrders = all("SELECT id FROM orders WHERE product_id=? AND pay_status>0 AND refund_status<>2 AND state IN (1,2,20,26,50,52)", p.id);
      for (const ro of runningOrders) {
        try {
          const rr = completeOrder(ro.id, '管理员上架时自动完结');
          if (rr && rr.ok) autoDone += 1;
        } catch (e) {}
      }
      run("UPDATE products SET status='active', admin_remark=?, updated_at=? WHERE id=?", String(remark || ''), nowStr(), p.id);
      audit('上架账号', p.name + '（ID ' + p.id + '）', (remark || '管理员上架') + (autoDone ? '，同步完结 ' + autoDone + ' 笔进行中订单' : ''));
    } else {
      return { ok: false, msg: '未知操作' };
    }
    return { ok: true };
  }
  /* 关联手机号：管理员发布的订单过户给指定手机号（不存在则自动注册，默认密码 12345678） */
  function adminLinkProductMobile(id, mobile) {
    const pid = Number(id) || 0;
    try { db.exec('ALTER TABLE products ADD COLUMN link_count INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
    const p = getProductById(pid);
    if (!p) return { ok: false, msg: '订单不存在' };
    const owner = userById(p.user_id) || null;
    if (!owner) return { ok: false, msg: '订单不属于任何用户，无法关联' };
    /* 管理员发布的订单，或已经关联过的订单，都可以继续关联（不限制次数） */
    if (!Number(owner.is_admin) && Number(p.link_count || 0) <= 0) return { ok: false, msg: '仅管理员发布的订单可关联手机号' };
    const m = String(mobile || '').trim();
    if (!/^1[3-9]\d{9}$/.test(m)) return { ok: false, msg: '请输入正确的手机号' };
    let u = findUserByMobile(m), isNew = false;
    if (!u) {
      const r = run('INSERT INTO users(mobile,username,password,nickname,role,status,invite_code,remark,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
        m, m, hashPassword('12345678'), randomDeltaNickname(), '出租方', '正常', '', '后台关联手机号创建', nowStr());
      const newId = Number(r.lastInsertRowid);
      run('UPDATE users SET invite_code=? WHERE id=?', 'U' + String(newId).padStart(5, '0'), newId);
      u = userById(newId); isNew = true;
    }
    const uid = Number(u.id);
    run('UPDATE products SET user_id=?, updated_at=?, link_count=COALESCE(link_count,0)+1 WHERE id=?', uid, nowStr(), pid);
    run('UPDATE orders SET seller_user_id=? WHERE product_id=?', uid, pid);
    try {
      const anyOrder = get('SELECT id, order_no FROM orders WHERE product_id=? ORDER BY id ASC LIMIT 1', pid);
      if (anyOrder) run("UPDATE im_sessions SET order_id=?, order_no=? WHERE product_id=? AND kind IN ('product','order')", Number(anyOrder.id) || 0, String(anyOrder.order_no || p.publish_no || ''), pid);
    } catch (e) {}
    const existOrder = get('SELECT id FROM orders WHERE product_id=? LIMIT 1', pid);
    if (!existOrder) {
      run(`INSERT INTO orders(order_no,user_id,seller_user_id,product_id,product_name,game,image,rent_cents,deposit_cents,pay_cents,hours,state,order_status,pay_status,pay_type,snapshot,credentials,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,0,0,0,0,'{}','',?,?)`,
        String(p.publish_no || ('O' + pid)), 0, uid, pid, p.name || '', p.game || '三角洲行动', defaultAccountImageUrl(),
        Number(p.price_cents || 0), Number(p.deposit_cents || 0), Number(p.price_cents || 0) + Number(p.deposit_cents || 0),
        Number(p.rental_hours || 24), nowStr(), nowStr());
    }
    run('UPDATE rental_income SET seller_id=? WHERE order_id IN (SELECT id FROM orders WHERE product_id=?)', uid, pid);
    const rec = get('SELECT * FROM product_settlements WHERE product_id=?', pid);
    if (rec) {
      const amount = Number(rec.amount_cents || 0);
      if (String(rec.status) === 'held' && amount > 0 && Number(owner.id) !== uid) {
        run('UPDATE users SET frozen_cents=MAX(frozen_cents-?,0) WHERE id=?', amount, owner.id);
        run('UPDATE users SET frozen_cents=frozen_cents+? WHERE id=?', amount, uid);
      }
      run('UPDATE product_settlements SET seller_id=?, updated=? WHERE product_id=?', uid, nowStr(), pid);
    }
    audit('关联手机号', (p.publish_no || ('#' + pid)) + ' · ' + (p.name || ''), (isNew ? '自动注册并' : '') + '过户给手机号 ' + maskMobile(m));
    try { message(uid, '订单已过户到你的账号', '订单 ' + (p.publish_no || ('#' + pid)) + ' 已关联到手机号 ' + m + (isNew ? '，初始密码 12345678，请及时修改。' : '。')); } catch (e) {}
    /* 过户完成后，把原手机号账号直接从平台删除（超级管理员账号保留） */
    let removedOld = null;
    try {
      const oid = Number(owner.id) || 0;
      if (oid && oid !== uid && oid !== 1 && Number(owner.is_admin) !== 1) {
        const dr = adminDeleteUser(oid);
        if (dr && dr.ok) removedOld = oid;
      }
    } catch (e) { removedOld = null; }
    return { ok: true, user: { id: uid, mobile: m, nickname: u.nickname || '', is_new: isNew }, product_id: pid, removed_old_user: removedOld };
  }
  function adminUpdateProduct(id, b) {
    const p = getProductById(id);
    if (!p) return { ok: false, msg: '商品不存在' };
    const stMap = { '待审核': 'pending', '在售': 'active', '正常': 'active', '已上架': 'active', '进行中': 'renting', '已完结': 'done', '已下架': 'offline', '已驳回': 'rejected', pending: 'pending', active: 'active', renting: 'renting', done: 'done', offline: 'offline', rejected: 'rejected' };
    let nextStatus = null;
    if (b.status !== undefined) {
      nextStatus = stMap[String(b.status).trim()];
      if (!nextStatus) return { ok: false, msg: '状态值不合法（可填：待审核/在售/已下架/已驳回）' };
      const nextAccount = b.account !== undefined ? String(b.account || '').trim() : String(p.account || '').trim();
      const nextPassword = b.password !== undefined ? String(b.password || '').trim() : String(p.password || '').trim();
      if (nextStatus === 'active' && (!nextAccount || !nextPassword)) return { ok: false, msg: '上架前请先补全游戏登录账号和密码' };
    }
    if (b.account !== undefined) run('UPDATE products SET account=? WHERE id=?', String(b.account || '').trim(), id);
    if (b.password !== undefined) run('UPDATE products SET password=? WHERE id=?', String(b.password || '').trim(), id);
    if (b.name !== undefined && String(b.name).trim()) run('UPDATE products SET name=? WHERE id=?', String(b.name).trim().slice(0, 80), id);
    if (b.price !== undefined) run('UPDATE products SET price_cents=? WHERE id=?', Math.max(0, toCents(b.price)), id);
    if (b.deposit !== undefined) run('UPDATE products SET deposit_cents=? WHERE id=?', Math.max(0, toCents(b.deposit)), id);
    if (b.hours !== undefined) run('UPDATE products SET rental_hours=? WHERE id=?', Math.max(1, Math.min(24 * 365, Number(b.hours) || 24)), id);
    if (b.publishNo !== undefined || b.publish_no !== undefined) {
      const no = String(b.publishNo !== undefined ? b.publishNo : b.publish_no).trim().slice(0, 40);
      if (no) {
        const dup = get('SELECT id FROM products WHERE publish_no=? AND id<>?', no, id);
        if (dup) return { ok: false, msg: '订单编号已被其他账号使用：' + no };
      }
      run('UPDATE products SET publish_no=? WHERE id=?', no, id);
    }
    if (b.game !== undefined && String(b.game).trim()) run('UPDATE products SET game=? WHERE id=?', String(b.game).trim().slice(0, 40), id);
    if (b.images !== undefined) {
      const imageStr = String(b.images || '').trim();
      if (imageStr !== String(p.images || '').trim()) run('UPDATE products SET images=? WHERE id=?', imageStr, id);
    }
    if (b.info && typeof b.info === 'object') {
      const oldPayload = parsePayload(p);
      const merged = { ...oldPayload };
      const numericKeys = ['gold_coin','total_assets','coin_rate','secret_kd','level','awm','blt','six_head','six_armor','other_red_egg','coffee_bean','turtle_pack','slot_9_trial_card'];
      const allowedKeys = ['total_assets','gold_coin','renew_six_slots','level','insurance_slots','stamina','carry_weight','decontamination','diving_center','rank','secret_kd','coin_rate','ban_record','login_method','online_time','realname_status','game_id_modify','listing_channel','rental_period','notes','knife_skin','gold_skin','red_skin','awm','blt','six_head','six_armor','other_red_egg','coffee_bean','turtle_pack','slot_9_trial_card'];
      for (const k of allowedKeys) {
        if (b.info[k] === undefined) continue;
        let val = b.info[k] === null ? '' : String(b.info[k]).trim();
        if (numericKeys.includes(k)) {
          if (val === '') {
            if (k === 'coin_rate') { merged[k] = ''; continue; }
            val = 0;
          } else {
            const n = Number(val);
            if (!Number.isFinite(n) || n < 0) return { ok: false, msg: '上架信息中的数值不合法：' + k };
            if (k === 'coin_rate' && (n < 35 || n > 55)) return { ok: false, msg: '纯币比例需在35-55之间' };
            val = n;
          }
        }
        merged[k] = val;
      }
      if (b.price !== undefined) {
        const priceYuan = yuan(Math.max(0, toCents(b.price)));
        merged.account_price = priceYuan;
        merged.salesprice = priceYuan;
      }
      if (b.deposit !== undefined) merged.deposit_price = yuan(Math.max(0, toCents(b.deposit)));
      if (b.hours !== undefined) {
        const h = Math.max(1, Math.min(24 * 365, Number(b.hours) || 24));
        if (Number.isInteger(h / 24)) merged.rental_period = String(h / 24);
        else merged.rental_period = String(Math.round(h / 24 * 10) / 10);
      }
      if (b.images !== undefined) merged.images = String(b.images || '').trim();
      const loginMethod = merged.login_method !== undefined ? String(merged.login_method || '') : String(p.login_method || '');
      let rentalText = String(p.rental_period_text || '');
      if (merged.rental_period !== undefined && String(merged.rental_period).trim() !== '') {
        const rv = String(merged.rental_period).trim();
        rentalText = rv.endsWith('天') ? rv : (rv + '天');
      }
      run('UPDATE products SET payload=?, login_method=?, rental_period_text=? WHERE id=?', JSON.stringify(merged), loginMethod, rentalText, id);
    } else if (b.price !== undefined || b.deposit !== undefined || b.hours !== undefined) {
      const oldPayload = parsePayload(p);
      const merged = { ...oldPayload };
      if (b.price !== undefined) { const py = yuan(Math.max(0, toCents(b.price))); merged.account_price = py; merged.salesprice = py; }
      if (b.deposit !== undefined) merged.deposit_price = yuan(Math.max(0, toCents(b.deposit)));
      if (b.hours !== undefined) { const h = Math.max(1, Math.min(24 * 365, Number(b.hours) || 24)); merged.rental_period = Number.isInteger(h / 24) ? String(h / 24) : String(Math.round(h / 24 * 10) / 10); }
      run('UPDATE products SET payload=? WHERE id=?', JSON.stringify(merged), id);
    }
    if (nextStatus) {
      /* 后台标记「已完结」：存在进行中订单时走完单流程，冻结租金才会真正转入号主可用余额 */
      if (nextStatus === 'done') {
        const act = get('SELECT * FROM orders WHERE product_id=? AND pay_status>0 AND refund_status<>2 AND state IN (1,2,20,26,50,52) ORDER BY id DESC LIMIT 1', id);
        if (act) {
          const done = completeOrder(act.id, '后台标记已完结');
          if (done && done.ok === false) return done;
        }
      }
      /* 后台标记「进行中」：商品关联的订单同步转为租赁中并冻结租金（线下订单往往是未支付状态） */
      if (nextStatus === 'renting') {
        const act = get('SELECT * FROM orders WHERE product_id=? AND pay_status>0 AND refund_status<>2 AND state IN (1,2,20,26,50,52) ORDER BY id DESC LIMIT 1', id);
        if (act) {
          holdRent(act);
          holdShareholder(act);
        } else {
          const pend = get('SELECT * FROM orders WHERE product_id=? AND pay_status=0 AND state=0 AND refund_status<>2 ORDER BY id DESC LIMIT 1', id);
          if (pend) {
            const nowTs = Math.floor(Date.now() / 1000);
            const nowText = nowStr();
            run("UPDATE orders SET state=20, order_status=20, pay_status=1, pay_type=IFNULL(NULLIF(pay_type,0),3), "
              + "paytime=IFNULL(NULLIF(paytime,''),?), paytime_ts=IFNULL(NULLIF(paytime_ts,0),?), start_ts=?, lease_expire_ts=?, "
              + "freight_status=1, pay_cents=rent_cents+deposit_cents, updated_at=? WHERE id=?",
              nowText, nowTs, nowTs, nowTs + Number(pend.hours || 24) * 3600, nowText, pend.id);
            const fresh = get('SELECT * FROM orders WHERE id=?', pend.id);
            holdRent(fresh);
            holdShareholder(fresh);
            syncProductForOrder(fresh);
          } else if (Number(p.user_id) > 0) {
            /* 纯线下出租（该商品从未有过任何订单）：补建一条线下订单，号主「我的出租订单」和订单群里才能看到订单状态 */
            const nowTs = Math.floor(Date.now() / 1000);
            const nowText = nowStr();
            const prod = toProduct(p, { viewerId: p.user_id });
            const info = (prod && prod.info) || {};
            const credLines = [];
            if (p.account) credLines.push('账号：' + p.account);
            if (p.password) credLines.push('密码：' + p.password);
            if (info.notes) credLines.push('号主备注：' + info.notes);
            const credentials = credLines.length ? credLines.join('\n') : '账号信息请联系号主/客服获取';
            const snapshot = JSON.stringify({ product: { id: p.id, product_id: p.id, publish_no: p.publish_no || '', name: p.name, image: prod.thumb_image, info, user: prod.user }, info });
            const rent = Math.max(0, Number(p.price_cents || 0));
            const deposit = Math.max(0, Number(p.deposit_cents || 0));
            const hours = Math.max(1, Number(p.rental_hours || 24));
            const ins = run(`INSERT INTO orders(order_no,user_id,seller_user_id,product_id,product_name,game,image,rent_cents,deposit_cents,pay_cents,hours,state,order_status,pay_status,pay_type,paytime,paytime_ts,expire_ts,start_ts,lease_expire_ts,snapshot,credentials,created_at,updated_at)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,20,20,1,5,?,?,0,?,?,?,?,?,?)`,
              orderNoFromPublish(p), 0, Number(p.user_id), p.id, p.name, p.game || '三角洲行动', prod.thumb_image, rent, deposit, rent + deposit, hours,
              nowText, nowTs, nowTs, nowTs + hours * 3600, snapshot, credentials, nowText, nowText);
            const offline = get('SELECT * FROM orders WHERE id=?', Number(ins.lastInsertRowid));
            if (offline) {
              holdRent(offline);
              holdShareholder(offline);
              syncProductForOrder(offline);
              audit('创建线下订单', offline.order_no + ' · ' + p.name, '后台标记进行中，已自动生成线下出租订单 #' + offline.id);
            }
          }
        }
      }
      /* 后台标记「进行中」：同步把该商品已支付的订单推进到进行中，订单群流程面板才会显示进行中 */
      if (nextStatus === 'renting') {
        const renting = all("SELECT * FROM orders WHERE product_id=? AND pay_status=1 AND state IN (0,1,20)", id);
        for (const o of renting) {
          run('UPDATE orders SET handover_seller_ready=1, handover_buyer_ready=1, state=2, order_status=2, receipt_status=1, updated_at=? WHERE id=?', nowStr(), o.id);
          audit('后台标记进行中', o.order_no, '管理员设置商品为进行中，订单同步进入进行中');
        }
      }
      const settle = settleProductStatus(id, nextStatus);
      if (settle && settle.ok === false) return settle;
      run('UPDATE products SET status=?, updated_at=?, reviewed_at=CASE WHEN ?=? THEN ? ELSE reviewed_at END WHERE id=?',
        nextStatus, nowStr(), nextStatus, 'active', nowStr(), id);
    }
    if (b.remark !== undefined) run('UPDATE products SET admin_remark=? WHERE id=?', String(b.remark || ''), id);
    run('UPDATE products SET updated_at=? WHERE id=?', nowStr(), id);
    audit('修改发布账号', (p.name || '') + '（ID ' + id + '）', '管理员更新了账号信息/凭证/订单编号/状态');
    return { ok: true, product: adminListProducts({ q: String(id), page: 1, pageSize: 5 }).list.find(x => x.id === Number(id)) };
  }
  /* ---------- 订单状态结算：进行中冻结租金，已完结转可用 ---------- */
  function ensureSettlementTable() {
    db.exec(`CREATE TABLE IF NOT EXISTS product_settlements (
      product_id INTEGER PRIMARY KEY, seller_id INTEGER NOT NULL, amount_cents INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'held', created TEXT NOT NULL, updated TEXT NOT NULL);`);
    try { run("ALTER TABLE product_settlements ADD COLUMN source TEXT NOT NULL DEFAULT 'order'"); } catch (e) {}
    try { run("ALTER TABLE product_settlements ADD COLUMN rent_cents INTEGER NOT NULL DEFAULT 0"); } catch (e) {}
  }
  /* 商品状态结算记录：有订单时冻结/解冻一律由订单驱动（holdRent / releaseRent / voidRent），这里只维护记录；
     没有关联订单（线下出租）时，按「商品价 + 押金」冻结号主，完结时解冻并把商品价转入可用余额 */
  function settleProductStatus(productId, nextStatus) {
    try {
      ensureSettlementTable();
      const p = getProductById(productId);
      if (!p) return null;
      const sellerId = Number(p.user_id || 0);
      const rec = get('SELECT * FROM product_settlements WHERE product_id=?', productId);
      const now = nowStr();
      const order = get('SELECT * FROM orders WHERE product_id=? AND pay_status>0 AND refund_status<>2 AND state IN (1,2,20,26,50,52) ORDER BY id DESC LIMIT 1', productId);
      const heldIncome = get("SELECT 1 AS x FROM rental_income r JOIN orders o ON o.id=r.order_id WHERE o.product_id=? AND r.status='held' LIMIT 1", productId);
      const anyIncome = get("SELECT 1 AS x FROM rental_income r JOIN orders o ON o.id=r.order_id WHERE o.product_id=? AND r.status<>'void' LIMIT 1", productId);
      const rentCents = order ? Math.max(0, Number(order.rent_cents || 0)) : Math.max(0, Number(p.price_cents || 0));
      const depositCents = order ? Math.max(0, Number(order.deposit_cents || 0)) : Math.max(0, Number(p.deposit_cents || 0));
      const amount = rentCents + depositCents;
      const offlineHeld = !!(rec && rec.status === 'held' && rec.source === 'offline' && Number(rec.amount_cents) > 0);
      const upsert = (status, src, amt, rent) => {
        const cents = amt === undefined ? amount : amt;
        const rentVal = rent === undefined ? rentCents : rent;
        if (rec) run('UPDATE product_settlements SET seller_id=?, amount_cents=?, rent_cents=?, status=?, source=?, updated=? WHERE product_id=?', sellerId, cents, rentVal, status, src, now, productId);
        else run('INSERT INTO product_settlements(product_id,seller_id,amount_cents,rent_cents,status,source,created,updated) VALUES(?,?,?,?,?,?,?,?)', productId, sellerId, cents, rentVal, status, src, now, now);
      };
      if (nextStatus === 'renting') {
        if (order || heldIncome) {
          /* 订单已托管租金：之前线下冻结的金额先退回，避免与订单冻结重复 */
          if (offlineHeld) run('UPDATE users SET frozen_cents=MAX(frozen_cents-?,0) WHERE id=?', rec.amount_cents, rec.seller_id);
          upsert('held', 'order');
          return { ok: true };
        }
        /* 没有关联订单：线下出租，按「商品价 + 押金」冻结（已冻结则不重复加钱） */
        if (!offlineHeld && amount > 0 && sellerId > 0) {
          run('UPDATE users SET frozen_cents=frozen_cents+? WHERE id=?', amount, sellerId);
          const after = userById(sellerId);
          try {
            run('INSERT INTO wallet_logs(user_id,kind,type,amount_cents,balance_after_cents,order_id,order_no,remark,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
              sellerId, 'rent_freeze', 9, amount, Number(after && after.frozen_cents) || 0, 0, String(p.publish_no || ''), '商品进行中 · 租金与押金转入冻结余额', now);
          } catch (e) {}
          message(sellerId, '租金与押金已冻结', '商品「' + (p.name || '') + '」已标记进行中，租金 ¥' + yuan(rentCents) + (depositCents > 0 ? ' + 押金 ¥' + yuan(depositCents) : '') + ' 已计入冻结金额，后台完结后商品价转入可用余额。');
        }
        upsert('held', 'offline');
        return { ok: true };
      }
      if (nextStatus === 'done') {
        if (offlineHeld) {
          const credit = Number(rec.rent_cents) > 0 ? Number(rec.rent_cents) : rentCents;
          run('UPDATE users SET frozen_cents=MAX(frozen_cents-?,0) WHERE id=?', rec.amount_cents, rec.seller_id);
          if (!anyIncome) {
            const result = adjustBalance(rec.seller_id, credit, 'sale_income', 1, '商品完结 · 租金到账 ' + (p.publish_no || p.name || ''), 0, String(p.publish_no || ''));
            if (!result.ok) return { ok: false, msg: result.msg };
            message(rec.seller_id, '租金已到账', '商品「' + (p.name || '') + '」已完结，租金 ¥' + yuan(credit) + ' 已转入可用余额。');
          }
          upsert('released', 'offline', rec.amount_cents, credit);
          return { ok: true };
        }
        upsert('released', rec && rec.source === 'offline' ? 'offline' : 'order', rec ? Number(rec.amount_cents) : amount, rec && Number(rec.rent_cents) > 0 ? Number(rec.rent_cents) : rentCents);
        return { ok: true };
      }
      /* 在售 / 下架 / 驳回 / 待审核：线下冻结的租金与押金退回 */
      if (offlineHeld) run('UPDATE users SET frozen_cents=MAX(frozen_cents-?,0) WHERE id=?', rec.amount_cents, rec.seller_id);
      if (rec) run("UPDATE product_settlements SET status='void', updated=? WHERE product_id=?", now, productId);
      return { ok: true };
    } catch (e) { return { ok: false, msg: '结算失败：' + (e && e.message ? e.message : e) }; }
  }
  ensureSettlementTable();
  function adminDeleteProduct(id) {
    const p = getProductById(id);
    if (!p) return { ok: false, msg: '商品不存在' };
    let removedOrders = 0;
    try {
      const os = all('SELECT id FROM orders WHERE product_id=?', id) || [];
      removedOrders = os.length;
      for (const o of os) {
        try { run('DELETE FROM rental_income WHERE order_id=?', o.id); } catch (e) {}
        try { run('DELETE FROM shareholder_income WHERE order_id=?', o.id); } catch (e) {}
        try { run('DELETE FROM rental_vouchers WHERE order_id=?', o.id); } catch (e) {}
      }
      run('DELETE FROM orders WHERE product_id=?', id);
    } catch (e) {}
    try { run('DELETE FROM rental_vouchers WHERE product_id=?', id); } catch (e) {}
    try { run('DELETE FROM listing_fees WHERE product_id=?', id); } catch (e) {}
    try { run('DELETE FROM product_views WHERE product_id=?', id); } catch (e) {}
    run('DELETE FROM favorites WHERE product_id=?', id);
    run('DELETE FROM products WHERE id=?', id);
    audit('删除发布账号', (p.name || '') + '（ID ' + id + '）', '管理员强制删除账号' + (removedOrders ? '，同时删除关联订单 ' + removedOrders + ' 条（用户端不再显示）' : ''));
    return { ok: true };
  }
  const ADMIN_STATUS_TO_STATE = { '待支付': 0, '进行中': 20, '已完成': 3, '已取消': -1, '退款中': 5 };
  function adminListOrders(opts) {
    refreshOrderStates();
    const o = opts || {};
    let rows = all('SELECT * FROM orders ORDER BY id DESC');
    const q = String(o.q || '').trim().toLowerCase();
    if (q) rows = rows.filter(x => {
      const b = userById(x.user_id) || {}; const s = userById(x.seller_user_id) || {};
      return [x.order_no, x.product_name, x.game, b.nickname, s.nickname, b.mobile, s.mobile, x.credentials].join(' ').toLowerCase().includes(q);
    });
    if (o.status) rows = rows.filter(x => (STATE_TEXT[String(x.state)] || '') === o.status || (o.status === '进行中' && [1, 2, 20, 26, 50, 52].includes(Number(x.state))));
    const p = Math.max(1, Number(o.page) || 1), ps = Math.min(100, Math.max(1, Number(o.pageSize) || 10));
    const total = rows.length;
    const list = rows.slice((p - 1) * ps, p * ps).map(mapAdminOrder);
    return { total, page: p, pageSize: ps, lastPage: Math.max(1, Math.ceil(total / ps)), list };
  }
  function orderExportLine(x) {
    let snap = {};
    try { snap = JSON.parse(x.snapshot || '{}') || {}; } catch (e) {}
    let info = (snap.product && snap.product.info) || snap.info || {};
    if (!info || !Object.keys(info).length) {
      const prod = get('SELECT payload FROM products WHERE id=?', Number(x.product_id) || 0);
      if (prod) { try { info = JSON.parse(prod.payload || '{}') || {}; } catch (e) { info = {}; } }
    }
    const digits = (v) => String(v == null ? '' : v).replace(/[^\d]/g, '');
    const gold = info.gold_coin != null && String(info.gold_coin).trim() !== '' ? String(info.gold_coin).trim() : '0';
    let flow = '';
    for (const k of ['total_assets', 'flow_coin', 'flow', 'liquid_coin', 'coin_flow', 'flowable_coin', 'liquid', 'flow_money']) {
      if (info[k] != null && String(info[k]).trim() !== '') { flow = String(info[k]).trim(); break; }
    }
    const trio = digits(info.insurance_slots) + digits(info.stamina) + digits(info.carry_weight);
    let aw = info.awm != null && String(info.awm).trim() !== '' ? String(info.awm).trim() : (info.aw != null && String(info.aw).trim() !== '' ? String(info.aw).trim() : '');
    aw = aw ? aw.replace(/^aw/i, '') : '';
    aw = aw.replace(/[^\d]/g, '');
    if (aw === '0') aw = '';
    let knife = String(info.knife_skin || '').trim();
    if (['无', '没有', '暂无', '-', '0'].includes(knife)) knife = '';
    const flowText = (!flow || Number(flow) === 0) ? '盲盒' : flow;
    return [String(x.order_no), '纯' + gold, '流' + flowText, trio, aw ? 'AW' + aw : '', knife].filter(Boolean).join(' ');
  }
  function exportOrdersText(opts) {
    const o = opts || {};
    let rows = all('SELECT * FROM orders ORDER BY id DESC');
    const q = String(o.q || '').trim().toLowerCase();
    if (q) rows = rows.filter(x => {
      const b = userById(x.user_id) || {}; const s = userById(x.seller_user_id) || {};
      return [x.order_no, x.product_name, x.game, b.nickname, s.nickname, b.mobile, s.mobile, x.credentials].join(' ').toLowerCase().includes(q);
    });
    if (o.status) rows = rows.filter(x => (STATE_TEXT[String(x.state)] || '') === o.status || (o.status === '进行中' && [1, 2, 20, 26, 50, 52].includes(Number(x.state))));
    return rows.map(orderExportLine).join('\n');
  }
  function productExportLine(p) {
    let info = {};
    try { info = JSON.parse(p.payload || '{}') || {}; } catch (e) { info = {}; }
    const digits = (v) => String(v == null ? '' : v).replace(/[^\d]/g, '');
    const gold = info.gold_coin != null && String(info.gold_coin).trim() !== '' ? String(info.gold_coin).trim() : '0';
    let flow = '';
    for (const k of ['total_assets', 'flow_coin', 'flow', 'liquid_coin', 'coin_flow', 'flowable_coin', 'liquid', 'flow_money']) {
      if (info[k] != null && String(info[k]).trim() !== '') { flow = String(info[k]).trim(); break; }
    }
    const trio = digits(info.insurance_slots) + digits(info.stamina) + digits(info.carry_weight);
    let aw = digits(info.awm);
    if (aw === '0') aw = '';
    let knife = String(info.knife_skin || '').trim();
    if (['无', '没有', '暂无', '-', '0'].includes(knife)) knife = '';
    const flowText = (!flow || Number(flow) === 0) ? '盲盒' : flow;
    return [String(p.publish_no || ('#' + p.id)), '纯' + gold, '流' + flowText, trio, aw ? 'AW' + aw : '', knife].filter(Boolean).join(' ');
  }
  function exportProductById(id) {
    const row = get('SELECT * FROM products WHERE id=?', Number(id) || 0);
    return row ? productExportLine(row) : '';
  }
  function exportProductsText(opts) {
    const o = opts || {};
    let rows = all("SELECT * FROM products ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, id DESC");
    const q = String(o.q || '').trim().toLowerCase();
    if (q) rows = rows.filter(p => {
      const seller = userById(p.user_id) || {};
      return [p.name, String(p.id), p.publish_no, p.account, p.game, String(p.user_id),
        seller.mobile, seller.nickname, seller.username].join(' ').toLowerCase().includes(q);
    });
    const stMap = { '待审核': 'pending', '正常': 'active', '在售': 'active', '进行中': 'renting', '已完结': 'done', '已下架': 'offline', '已驳回': 'rejected' };
    if (o.status) {
      const st = stMap[o.status] || o.status;
      rows = rows.filter(p => p.status === st);
    }
    return rows.map(productExportLine).filter(Boolean).join('\n');
  }
  function mapAdminOrder(x) {
    const income=incomeOf(x.id);
    const b = userById(x.user_id) || {}; const s = userById(x.seller_user_id) || {};
    const payNames = { 1: '微信（待商户确认）', 2: '支付宝（待商户确认）', 3: '余额支付', 11: '组合支付（待商户确认）', 90: '兑换码免付' };
    let snapInfo = {};
    try { const sj = JSON.parse(x.snapshot || '{}') || {}; snapInfo = (sj.product && sj.product.info) || sj.info || {}; } catch (e) {}
    return {
      info: snapInfo,
      export_line: orderExportLine(x),
      id: x.id, order_no: x.order_no, product_name: x.product_name, product_id: x.product_id,
      game_name: x.game || '三角洲行动', account: x.account_masked || '', credentials: x.credentials || '',
      buyer_id: x.user_id, buyer_name: b.nickname || ('用户#' + x.user_id), buyer_mobile: b.mobile || '',
      seller_id: x.seller_user_id, seller_name: s.nickname || '平台', seller_mobile: s.mobile || '',
      rent_amount: Number(x.rent_cents || 0) / 100, deposit: Number(x.deposit_cents || 0) / 100,
      duration: x.hours || 24, total_amount: Number(x.pay_cents || 0) / 100,
      status: x.state===4 && income?.status==='held'?'待结算':STATE_TEXT[String(x.state)] || String(x.state), state: x.state, order_status: x.order_status,
      pay_status: x.pay_status, pay_type: x.pay_type, pay_type_text: payNames[Number(x.pay_type)] || (x.pay_type ? '其他' : '未选择'),
      paytime: x.paytime || '', lease_expire_time_text: fmtTs(x.lease_expire_ts), expiretime_text: fmtTs(x.expire_ts),
      created_at: x.created_at, start_time: fmtTs(x.start_ts) || x.created_at, end_time: fmtTs(x.lease_expire_ts) || fmtTs(x.finish_ts),
      finish_time_text: fmtTs(x.finish_ts), remark: x.remark || '',
      can_confirm_pay: Number(x.state) === 0 && Number(x.pay_status) === 0,
      seller_income:(income?.amount||0)/100, income_status:income?.status||'',
      can_complete: !!x.pay_status && ([1,2,20,26,50,52].includes(x.state) || (x.state===4 && income?.status==='held')),
      can_refund: (Number(x.pay_status) > 0 || Number(x.state) === 0) && ![6, -1].includes(Number(x.state))
    };
  }
  function adminGetOrder(id) { const x = get('SELECT * FROM orders WHERE id=?', Number(id) || 0); return x ? mapAdminOrder(x) : null; }
  function adminUpdateOrder(id,b) {
    return tx(()=>editOrder(id,b));
  }
  function editOrder(id,b) {
    const o=get('SELECT * FROM orders WHERE id=?',Number(id)||0);
    if(!o)return {ok:false,msg:'订单不存在'};
    const income=incomeOf(o.id);
    if (b.status==='已完结') b.status='已完成';
    if (b.status===mapAdminOrder(o).status) b={...b,status:undefined};
    if (b.status && ([-1,6,3,30].includes(o.state) || o.refund_status===2 || income?.status==='void'))return {ok:false,msg:'已结束订单不能重新流转'};
    if (b.status==='进行中' && hasRental(o.product_id,o.id)) return {ok:false,msg:'该账号已出租'};
    if (b.status==='待支付' && o.pay_status)return {ok:false,msg:'已支付订单不能改回待支付'};
    if (b.status==='已完成' && !o.pay_status)return {ok:false,msg:'请先确认收款，再完结订单'};
    if (b.status==='已取消' && o.pay_status && o.pay_cents>0)return {ok:false,msg:'已收款订单请使用退款操作'};
    if(o.pay_status && ((b.rent_amount!==undefined && toCents(b.rent_amount)!==o.rent_cents)||(b.deposit!==undefined && toCents(b.deposit)!==o.deposit_cents)))return {ok:false,msg:'已支付订单不可修改金额'};
    let newOrderNo = o.order_no;
    if (b.order_no !== undefined) {
      const nextNo = String(b.order_no || '').trim();
      if (!nextNo) return { ok: false, msg: '订单号不能为空' };
      if (nextNo.length > 40) return { ok: false, msg: '订单号长度不能超过 40 个字符' };
      if (nextNo !== o.order_no) {
        if (get('SELECT id FROM orders WHERE order_no=? AND id<>?', nextNo, id)) return { ok: false, msg: '订单号已存在，请更换' };
        try {
          run('UPDATE orders SET order_no=? WHERE id=?', nextNo, id);
          run('UPDATE im_sessions SET order_no=? WHERE order_id=?', nextNo, id);
          run('UPDATE wallet_logs SET order_no=? WHERE order_id=?', nextNo, id);
        } catch (e) { throw Error('订单号保存失败'); }
        newOrderNo = nextNo;
        audit('修改订单号', o.order_no + ' → ' + nextNo, '管理员修改订单号');
      }
    }
    if (b.remark !== undefined) run('UPDATE orders SET remark=? WHERE id=?', String(b.remark || ''), id);
    if (b.rent_amount !== undefined) run('UPDATE orders SET rent_cents=? WHERE id=?', Math.max(0, toCents(b.rent_amount)), id);
    if (b.deposit !== undefined) run('UPDATE orders SET deposit_cents=? WHERE id=?', Math.max(0, toCents(b.deposit)), id);
    if (b.credentials !== undefined) run('UPDATE orders SET credentials=? WHERE id=?', String(b.credentials || ''), id);
    let statusChanged = '';
    if (b.status !== undefined && ADMIN_STATUS_TO_STATE[b.status] !== undefined) {
      const nowTs = Math.floor(Date.now() / 1000);
      const nowText = nowStr();
      if (b.status !== o.status) statusChanged = b.status;
      if (b.status === '进行中') {
        if (Number(o.pay_status) === 0) {
          run("UPDATE orders SET state=20, order_status=20, pay_status=1, pay_type=IFNULL(NULLIF(pay_type,0),3), paytime=IFNULL(NULLIF(paytime,''),?), paytime_ts=?, start_ts=?, lease_expire_ts=?, freight_status=1, updated_at=? WHERE id=?",
            nowText, nowTs, nowTs, nowTs + Number(o.hours || 24) * 3600, nowText, id);
        } else {
          run('UPDATE orders SET state=20, order_status=20, updated_at=? WHERE id=?', nowText, id);
        }
      } else if (b.status === '已完成') {
        run('UPDATE orders SET state=3,order_status=3,finish_ts=?,updated_at=? WHERE id=?',nowTs,nowText,id);
      } else if (b.status === '已取消') {
        run('UPDATE orders SET state=-1, order_status=-1, updated_at=? WHERE id=?', nowText, id);
      } else if (b.status === '待支付') {
        run('UPDATE orders SET state=0, order_status=0, updated_at=? WHERE id=?', nowText, id);
      }
    }
    const fresh = get('SELECT * FROM orders WHERE id=?', id);
    const total = Number(fresh.rent_cents || 0) + Number(fresh.deposit_cents || 0);
    run('UPDATE orders SET pay_cents=?, updated_at=? WHERE id=?', total, nowStr(), id);
    if (!o.pay_status && fresh.pay_status) holdRent(fresh);
    if (!o.pay_status && fresh.pay_status) holdShareholder(fresh);
    if (fresh.state===-1) voidRent(fresh);
    if ([6,-1].includes(Number(fresh.state))) voidShareholder(fresh);
    const credited = fresh.state===3 ? releaseRent(fresh) : 0;
    if (fresh.state===3) releaseShareholder(fresh);
    /* 后台改订单状态同样要同步商品状态：进行中→下架主页，已完结→done，取消→回在售 */
    syncProductForOrder(fresh);
    if (statusChanged && fresh.user_id) {
      try { message(fresh.user_id, '订单状态已更新', '订单 ' + newOrderNo + ' 状态已更新为「' + statusChanged + '」。'); } catch (e) {}
    }
    audit('修改订单', newOrderNo, '管理员更新订单信息' + (credited > 0 ? '，租金 ¥' + yuan(credited) + ' 已自动到账卖家余额' : ''));
    return { ok: true, order: adminGetOrder(id), credited: credited / 100 };
  }
  function adminDeleteOrder(id) {
    const o = get('SELECT * FROM orders WHERE id=?', Number(id) || 0);
    if (!o) return { ok: false, msg: '订单不存在' };
    if(incomeOf(o.id)?.status==='held')return {ok:false,msg:'租金冻结中，请先完结或退款'};
    run('DELETE FROM orders WHERE id=?', id);
    /* 订单删除后：商品若仍卡在进行中且无其它有效订单，恢复在售 */
    try {
      const prod = getProductById(o.product_id);
      if (prod && prod.status === 'renting') {
        const other = get('SELECT id FROM orders WHERE product_id=? AND pay_status>0 AND refund_status<>2 AND state IN (1,2,20,26,50,52) LIMIT 1', o.product_id);
        if (!other) {
          run("UPDATE products SET status='active', updated_at=? WHERE id=?", nowStr(), o.product_id);
          settleProductStatus(o.product_id, 'active');
        }
      }
    } catch (e) {}
    audit('删除订单', o.order_no, o.product_name || '');
    return { ok: true };
  }
  function adminOverview() {
    refreshOrderStates();
    const users = all('SELECT * FROM users');
    const orders = all('SELECT * FROM orders');
    const products = all('SELECT * FROM products');
    const totalUsers = users.length;
    const activeUsers = users.filter(u => u.status === '正常').length;
    const totalOrders = orders.length;
    const ongoing = orders.filter(o => [1, 2, 20, 26, 50, 52].includes(Number(o.state))).length;
    const pending = orders.filter(o => Number(o.state) === 0).length;
    const refund = orders.filter(o => Number(o.state) === 5).length;
    const completed = orders.filter(o => [3, 4, 30].includes(Number(o.state)));
    const totalRevenue = Math.round(orders.filter(o => Number(o.pay_status) > 0).reduce((s, o) => s + Number(o.rent_cents || 0), 0)) / 100;
    const today = nowStr().slice(0, 10);
    const todayOrders = orders.filter(o => String(o.created_at).slice(0, 10) === today).length;
    const todayUsers = users.filter(u => String(u.created_at).slice(0, 10) === today).length;
    const statusMap = { '待支付': 0, '进行中': 0, '已完成': 0, '已取消': 0, '退款中': 0 };
    orders.forEach(o => {
      const st = Number(o.state);
      if (st === 0) statusMap['待支付']++;
      else if ([1, 2, 20, 26, 50, 52].includes(st)) statusMap['进行中']++;
      else if ([3, 4, 30].includes(st)) statusMap['已完成']++;
      else if (st === -1) statusMap['已取消']++;
      else if ([5, 6].includes(st)) statusMap['退款中']++;
    });
    const trend = [];
    for (let i = 6; i >= 0; i--) {
      const day = nowStr(new Date(Date.now() - i * 86400000)).slice(0, 10);
      const dayOrders = orders.filter(o => String(o.created_at).slice(0, 10) === day);
      trend.push({ date: day.slice(5), orders: dayOrders.length, amount: Math.round(dayOrders.reduce((s, o) => s + (Number(o.pay_status) > 0 ? Number(o.rent_cents || 0) : 0), 0)) / 100 });
    }
    const recentOrders = orders.slice().sort((a, b) => b.id - a.id).slice(0, 6).map(mapAdminOrder);
    const recentUsers = users.slice().sort((a, b) => b.id - a.id).slice(0, 6).map(mapAdminUser);
    const pendingProducts = products.filter(p => p.status === 'pending').length;
    const activeProducts = products.filter(p => p.status === 'active').length;
    return {
      stats: {
        totalUsers, activeUsers, totalOrders, ongoing, pending, refund, completed: completed.length,
        totalRevenue, todayOrders, todayUsers, statusMap, trend, recentOrders, recentUsers,
        pendingProducts, activeProducts, totalProducts: products.length,
        audit: all('SELECT time, action, target, detail FROM audit ORDER BY id DESC LIMIT 8')
      }
    };
  }
  function auditList(limit) {
    return all('SELECT time, action, target, detail FROM audit ORDER BY id DESC LIMIT ?', Number(limit) || 50);
  }

  return {
    db, sms, raw: { run, get, all, tx },
    audit, message, publicUser, userAccountInfo, countUnread,
    findUserByMobile, findUserByAccount, userById, createSession, userByToken,
    registerUser, loginUser, loginByMobileCode, resetPassword, changePassword, adjustBalance,
    setUserIp, isBlacklisted, addBlacklistEntry, listBlacklist, removeBlacklist, adminBlacklistUser,
    exportOrdersText, orderExportLine, exportProductsText, productExportLine, exportProductById,
    isRealnameVerified, maskIdcard, myAuthData, userProfileData, markRealnameVerified, idcardUsedByOther,
    saveProduct, ensureProductQr, listActiveProducts, getProductById, toProduct, parsePayload, cleanInfo, parseHours, myProducts, favCount, isFav,
    listMediaImages, getMediaImage, getDefaultMediaImage, defaultAccountImageUrl, addMediaImage, setDefaultMediaImage, deleteMediaImage,
    listQqGroups, getQqGroup, addQqGroup, updateQqGroup, deleteQqGroup,
    getProductListingFee, payProductListing, ensureListingFeeRow,
    orderPreview, createOrder, scanPurchase, payOrder, confirmManualPay, cancelOrder, completeOrder, refundOrder, orderDetail, listOrders, refreshOrderStates,
    holdRent, frozenOrders, requestCompletion, walletLogs, engagementOf, safeParse,
    bindInviter, inviterIdOf, holdShareholder, releaseShareholder, voidShareholder, shareholderTotals, shareholderIncomeOf,
    toggleFavorite, favoriteList, messageList, markMessagesRead, lotteryDraw, getLotteryWins,
    adminUsers, adminGetUser, adminCreateUser, adminUpdateUser, adminDeleteUser, adminListProducts, adminReviewProduct, adminUpdateProduct, adminDeleteProduct, adminLinkProductMobile,
    adminListOrders, adminGetOrder, adminUpdateOrder, adminDeleteOrder, adminOverview, auditList,
    expose: null
  };
}

module.exports = { createStore, nowStr, fmtTs, yuan, toCents, hashPassword, verifyPassword, STATE_TEXT };
