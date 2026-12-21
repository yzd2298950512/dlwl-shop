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
  '-1': '已取消', '0': '待支付', '1': '待交付', '2': '已发货', '3': '已完成', '4': '已完成',
  '5': '退款中', '6': '已退款', '20': '租赁中', '26': '待号主确认', '30': '已完成', '50': '待结算', '52': '待结算'
};

function createStore(rootDir) {
  const dataDir = path.join(rootDir, 'data');
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dataDir, 'shop.sqlite'));
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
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
  seed();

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
        check_status: 2, check_reason: String(u.check_reason || '')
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
      avatar: row.avatar || '', status: row.status === '禁用' ? 0 : 1,
      is_admin: row.is_admin ? 1 : 0, is_super_admin: row.is_admin ? 1 : 0,
      role: row.is_admin ? 'super_admin' : 'user', role_text: row.role || '普通用户',
      money, balance: money, commission_money: yuan(row.frozen_cents), total_commission_money: yuan(row.frozen_cents),
      freeze_money: yuan(row.frozen_cents), total_money: money, score: 0, points: 0, refresh_num: 0,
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
      money, balance: money, commission_money: yuan(row.frozen_cents), total_commission_money: yuan(row.frozen_cents),
      freeze_money: yuan(row.frozen_cents), total_money: money, score: 0, points: 0, refresh_num: 0,
      idcard_status: verified ? 1 : 0, user_identity: verified ? 1 : 0, realname_status: verified ? 1 : 0, auth_status: verified ? 1 : 0, is_vip: row.vip_level > 0 ? 1 : 0, vip_level: row.vip_level || 0,
      is_shareholder: 0, coupon_num: 0, message_count: 0, unread_count: countUnread(row.id)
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
      m, m, hashPassword(password), String(nickname || '').trim() || ('用户' + m.slice(-4)), '普通用户', '正常', '', '手机号注册', nowStr());
    const id = Number(r.lastInsertRowid);
    run('UPDATE users SET invite_code=? WHERE id=?', 'U' + String(id).padStart(5, '0'), id);
    audit('用户注册', '用户 ID ' + id, '手机号 ' + maskMobile(m));
    return { ok: true, user: userById(id) };
  }
  function loginUser(account, password) {
    const u = findUserByAccount(account);
    if (!u) return { ok: false, msg: '账号或密码错误' };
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
    if (c !== '123456') return { ok: false, msg: '验证码错误（当前无短信模式，验证码固定为 123456）' };
    const u = findUserByMobile(m);
    if (!u) return { ok: false, msg: '该手机号尚未注册，请先注册' };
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
  const PRODUCT_STATUS_TEXT = { pending: '待审核', active: '在售', offline: '已下架', rejected: '已驳回' };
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
  function firstImage(p) {
    const s = String(p.images || '').split(',').map(x => x.trim()).filter(Boolean);
    return s[0] || '';
  }
  function favCount(pid) { const r = get('SELECT COUNT(*) AS c FROM favorites WHERE product_id=?', pid); return r ? r.c : 0; }
  function isFav(uid, pid) { return !!(uid && get('SELECT 1 AS x FROM favorites WHERE user_id=? AND product_id=?', uid, pid)); }
  function toProduct(p, opts) {
    const o = opts || {};
    const payload = parsePayload(p);
    const seller = userById(p.user_id) || { id: p.user_id, nickname: '平台', avatar: '' };
    const info = cleanInfo(payload, p);
    const price = yuan(p.price_cents);
    return {
      id: p.id, product_id: p.id, name: p.name, product_type: p.product_type || 1,
      category_id: p.category_id || '', thumb_image: firstImage(p), images: p.images || '',
      want_num: p.want_num || 0, scan_num: p.scan_num || 0,
      salesprice: price, account_price: price, deposit_price: yuan(p.deposit_cents),
      line_price: price, discount_rate: '100.00',
      seller_is_online: 1, is_collection_count: favCount(p.id), is_collection: isFav(o.viewerId, p.id) ? 1 : 0,
      info,
      user: { id: seller.id, nickname: seller.nickname || '平台', avatar: seller.avatar || '', is_online: 1, is_self_operated_text: '' },
      publish_no: p.publish_no || '',
      status: p.status === 'active' ? 1 : 0,
      status_text: PRODUCT_STATUS_TEXT[p.status] || p.status,
      sale_out_status: 0, sale_status: 0,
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
      const m = s.match(/^(\d+(?:\.\d+)?)\s*(小时|h|时)?$/i);
      if (m) n = Number(m[1]);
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
  function genPublishNo(port) {
    const rawPort = String(port == null ? '' : port).trim();
    if (/^[A-Za-z]$/.test(rawPort)) {
      const now = new Date();
      const hour = now.getHours();
      // 白天 09:00-20:00 大写，晚上 20:00-09:00 小写；编号格式：端口字母 + MMDD + 2位当日流水
      const prefix = (hour >= 9 && hour < 20) ? rawPort.toUpperCase() : rawPort.toLowerCase();
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const dd = String(now.getDate()).padStart(2, '0');
      const base = prefix + mm + dd;
      let maxSeq = 0;
      const rows = all("SELECT publish_no FROM products WHERE publish_no IS NOT NULL AND publish_no<>''");
      for (const row of rows) {
        const no = String(row.publish_no || '');
        if (!no.startsWith(base)) continue;
        const tail = no.slice(base.length);
        if (/^\d+$/.test(tail)) {
          const n = parseInt(tail, 10);
          if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
        }
      }
      return base + String(maxSeq + 1).padStart(2, '0');
    }
    let no;
    do { no = 'A' + String(Math.floor(100000 + Math.random() * 900000)); } while (get('SELECT id FROM products WHERE publish_no=?', no));
    return no;
  }
  function saveProduct(user, payload) {
    const b = payload && typeof payload === 'object' ? payload : {};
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
      const pubNo = old.publish_no || genPublishNo();
      run('UPDATE products SET name=?,category_id=?,price_cents=?,deposit_cents=?,rental_hours=?,rental_period_text=?,login_method=?,images=?,payload=?,account=?,password=?,status=?,updated_at=?,admin_remark=?,publish_no=? WHERE id=?',
        buildProductName({ ...merged, name: merged.name || old.name }, old.id), String(merged.category_id != null ? merged.category_id : old.category_id), price, deposit, hours,
        String(merged.rental_period != null ? merged.rental_period : (old.rental_period_text || '')), String(merged.login_method || old.login_method || ''),
        String(images || ''), JSON.stringify(normalized), account, password, 'pending', now, '', pubNo, old.id);
      audit('编辑发布账号', (merged.name || old.name) + '（ID ' + old.id + '）', '已提交，等待重新审核');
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
    const pubNo = genPublishNo(b.order_port);
    const r = run(`INSERT INTO products(user_id,name,game,category_id,product_type,price_cents,deposit_cents,rental_hours,rental_period_text,login_method,images,payload,publish_no,account,password,status,created_at,updated_at,refreshtime)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      user.id, name, String(b.game || '三角洲行动'), String(b.category_id || ''), 1, price, deposit, hours,
      String(b.rental_period != null ? b.rental_period : ''), String(b.login_method || ''), String(images || ''),
      JSON.stringify(normalized), pubNo, account, password, 'pending', now, now, now);
    const id = Number(r.lastInsertRowid);
    if (user.role === '普通用户') run("UPDATE users SET role='出租方' WHERE id=? AND role='普通用户'", user.id);
    audit('发布出租账号', name + '（ID ' + id + '，编号 ' + pubNo + '）', '租金 ¥' + yuan(price) + '/租期，押金 ¥' + yuan(deposit) + '，等待审核');
    message(user.id, '发布成功，等待审核', '您发布的账号「' + name + '」已提交，管理员审核通过后将在租号大厅展示。');
    return { ok: true, id, publish_no: pubNo };
  }
  function listActiveProducts() {
    return all("SELECT * FROM products WHERE status='active' ORDER BY id DESC");
  }
  function getProductById(id) { return get('SELECT * FROM products WHERE id=?', Number(id) || 0) || null; }
  function myProducts(uid, state, page, pageSize) {
    let rows;
    if (String(state) === '5') rows = all("SELECT * FROM products WHERE user_id=? AND status='pending' ORDER BY id DESC", uid);
    else if (String(state) === '3') rows = all("SELECT * FROM products WHERE user_id=? AND status IN ('offline','rejected') ORDER BY id DESC", uid);
    else rows = all("SELECT * FROM products WHERE user_id=? AND status='active' ORDER BY id DESC", uid);
    const p = Math.max(1, Number(page) || 1), ps = Math.min(50, Math.max(1, Number(pageSize) || 10));
    const total = rows.length;
    const lastPage = Math.max(1, Math.ceil(total / ps));
    const list = rows.slice((p - 1) * ps, p * ps).map((row) => {
      const prod = toProduct(row, { viewerId: uid });
      const st = row.status;
      const fee = ensureListingFeeRow(row);
      const feePaid = Number(fee.pay_status) === 1 || st === 'active';
      return {
        ...prod,
        status: st === 'active' ? 2 : 0,
        check_status: st === 'active' ? 2 : st === 'pending' ? 1 : 3,
        sale_out_status: 0,
        listing_fee_id: fee.id,
        listing_fee: Number(yuan(fee.amount_cents)),
        listing_fee_amount: Number(yuan(fee.amount_cents)),
        listing_fee_paid: feePaid ? 1 : 0,
        need_listing_fee_pay: st === 'pending' && !feePaid ? 1 : 0,
        audit_remark: row.admin_remark || '',
        state_text: PRODUCT_STATUS_TEXT[st] || st
      };
    });
    return { total, per_page: ps, current_page: p, last_page: lastPage, data: list };
  }

  /* ---------- 上架费（待上架账号支付上架费后自动上架） ---------- */
  const LISTING_FEE_CENTS = 300;
  function ensureListingFeeRow(product) {
    const pid = Number(product && product.id) || 0;
    let row = get('SELECT * FROM listing_fees WHERE product_id=?', pid);
    if (row) return row;
    const now = nowStr();
    run('INSERT OR IGNORE INTO listing_fees(product_id,user_id,amount_cents,pay_status,pay_type,paid_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
      pid, product.user_id, LISTING_FEE_CENTS, 0, 0, '', now, now);
    return get('SELECT * FROM listing_fees WHERE product_id=?', pid);
  }
  function listingFeeResult(prod, fee) {
    const paid = Number(fee.pay_status) === 1 || prod.status === 'active';
    const feeYuan = Number(yuan(fee.amount_cents));
    return {
      product_id: prod.id, listing_fee_id: fee.id,
      listing_fee: feeYuan, listing_fee_amount: feeYuan,
      listing_fee_paid: paid ? 1 : 0, paid: paid, pay_status: paid ? 1 : 0,
      amount_cents: Number(fee.amount_cents), status: prod.status === 'active' ? 2 : 0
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
    const amount = Number(fee.amount_cents) || LISTING_FEE_CENTS;
    if (Number(fee.pay_status) === 1) return { ok: true, already: true, msg: '上架费已支付', data: listingFeeResult(prod, fee) };
    if (prod.status === 'active') return { ok: true, already: true, msg: '账号已上架，无需重复支付上架费', data: listingFeeResult(prod, fee) };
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
      for (const r of expired) run('UPDATE orders SET state=-1, order_status=-1, updated_at=? WHERE id=? AND state=0', nowStr(), r.id);
      const ended = all('SELECT id FROM orders WHERE state=20 AND lease_expire_ts>0 AND lease_expire_ts<?', nowSec);
      for (const r of ended) run('UPDATE orders SET state=4, order_status=4, finish_ts=?, updated_at=? WHERE id=? AND state=20', nowSec, nowStr(), r.id);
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
  function createOrder(user, rawIds) {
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
    const r = run(`INSERT INTO orders(order_no,user_id,seller_user_id,product_id,product_name,game,image,rent_cents,deposit_cents,pay_cents,hours,state,order_status,pay_status,pay_type,expire_ts,snapshot,credentials,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,0,0,0,0,?,?,?,?,?)`,
      genOrderNo(), user.id, p.user_id, p.id, p.name, p.game || '三角洲行动', prod.thumb_image, rent, deposit, pay, p.rental_hours || 24,
      nowSec + 30 * 60, snapshot, credentials, now, now);
    const id = Number(r.lastInsertRowid);
    run('UPDATE products SET want_num=want_num+1 WHERE id=?', p.id);
    audit('创建订单', '订单 #' + id + ' · ' + p.name, '买家 ' + (user.nickname || user.mobile) + '，应付 ¥' + yuan(pay));
    return { ok: true, order: get('SELECT * FROM orders WHERE id=?', id) };
  }
  function markOrderPaid(order, payType) {
    const now = nowStr(); const nowSec = Math.floor(Date.now() / 1000);
    const hours = Number(order.hours || 24);
    const lease = nowSec + hours * 3600;
    tx(() => {
      run('UPDATE orders SET state=20, order_status=20, pay_status=1, pay_type=?, paytime=?, paytime_ts=?, start_ts=?, lease_expire_ts=?, updated_at=? WHERE id=?',
        Number(payType) || 3, now, nowSec, nowSec, lease, now, order.id);
      if (order.seller_user_id) {
        adjustBalance(order.seller_user_id, order.rent_cents, 'sale_income', 1, '账号出租收入 · 订单 ' + order.order_no, order.id, order.order_no);
      }
      const payNames = { 1: '微信支付（商户确认）', 2: '支付宝支付（商户确认）', 3: '余额支付', 11: '组合支付（商户确认）' };
      audit('订单支付成功', order.order_no, (payNames[Number(payType)] || '其他方式') + '，金额 ¥' + yuan(order.pay_cents));
      message(order.user_id, '订单支付成功', '订单 ' + order.order_no + ' 已支付成功，账号信息已可在订单详情查看。租期至 ' + fmtTs(lease) + '。');
      message(order.seller_user_id, '账号已被租赁', '您发布的账号「' + order.product_name + '」已被租用，订单 ' + order.order_no + '，租金 ¥' + yuan(order.rent_cents) + ' 已入账。');
    });
  }
  function payOrder(user, orderId, payType) {
    const o = get('SELECT * FROM orders WHERE id=?', Number(orderId) || 0);
    if (!o) return { ok: false, msg: '订单不存在' };
    if (Number(o.user_id) !== Number(user.id)) return { ok: false, msg: '无权支付该订单' };
    if (Number(o.pay_status) > 0) return { ok: true, paid: true };
    if (Number(o.state) !== 0) return { ok: false, msg: '订单当前状态不可支付' };
    if (Number(o.expire_ts) > 0 && Number(o.expire_ts) < Math.floor(Date.now() / 1000)) {
      run('UPDATE orders SET state=-1, order_status=-1, updated_at=? WHERE id=?', nowStr(), o.id);
      return { ok: false, msg: '订单已超时关闭，请重新下单' };
    }
    const pt = Number(payType) || 3;
    if (pt === 3) {
      const u = userById(user.id);
      if (Number(u.balance_cents) < Number(o.pay_cents)) {
        const shortage = Number(o.pay_cents) - Number(u.balance_cents);
        return { ok: false, msg: '余额不足（还差 ¥' + yuan(shortage) + '），请选择微信/支付宝由商户确认收款，或联系客服充值余额' };
      }
      adjustBalance(user.id, -Number(o.pay_cents), 'order_pay', 7, '支付订单 ' + o.order_no, o.id, o.order_no);
      markOrderPaid(o, 3);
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
    markOrderPaid(o, Number(o.pay_type) || 1);
    return { ok: true };
  }
  function cancelOrder(user, orderId) {
    const o = get('SELECT * FROM orders WHERE id=?', Number(orderId) || 0);
    if (!o) return { ok: false, msg: '订单不存在' };
    if (user && !user.is_admin && Number(o.user_id) !== Number(user.id)) return { ok: false, msg: '无权操作该订单' };
    if (Number(o.state) !== 0) return { ok: false, msg: '当前订单状态不可取消' };
    run('UPDATE orders SET state=-1, order_status=-1, updated_at=? WHERE id=?', nowStr(), o.id);
    audit('取消订单', o.order_no, '订单已取消');
    return { ok: true };
  }
  function completeOrder(orderId, remark) {
    const o = get('SELECT * FROM orders WHERE id=?', Number(orderId) || 0);
    if (!o) return { ok: false, msg: '订单不存在' };
    if ([20, 4, 26, 50, 52, 2, 1].indexOf(Number(o.state)) < 0) return { ok: false, msg: '当前订单状态不可完成' };
    const nowSec = Math.floor(Date.now() / 1000);
    run('UPDATE orders SET state=3, order_status=3, finish_ts=?, updated_at=? WHERE id=?', nowSec, nowStr(), o.id);
    audit('完成订单', o.order_no, remark || '订单已完成');
    message(o.user_id, '订单已完成', '订单 ' + o.order_no + ' 已完成，感谢使用东来网络。');
    return { ok: true };
  }
  function refundOrder(orderId, remark) {
    const o = get('SELECT * FROM orders WHERE id=?', Number(orderId) || 0);
    if (!o) return { ok: false, msg: '订单不存在' };
    if ([5, 6, -1].indexOf(Number(o.state)) >= 0) return { ok: false, msg: '订单已取消或已退款' };
    tx(() => {
      const nowSec = Math.floor(Date.now() / 1000);
      if (Number(o.pay_status) > 0) {
        adjustBalance(o.user_id, Number(o.pay_cents), 'order_refund', 8, '订单退款 ' + o.order_no, o.id, o.order_no);
        if (o.seller_user_id) adjustBalance(o.seller_user_id, -Math.min(Number(o.rent_cents), Math.max(0, Number((userById(o.seller_user_id) || {}).balance_cents || 0))), 'order_refund_seller', 8, '订单退款扣回 ' + o.order_no, o.id, o.order_no);
      }
      run('UPDATE orders SET state=6, order_status=6, pay_status=0, refund_status=2, finish_ts=?, updated_at=? WHERE id=?', nowSec, nowStr(), o.id);
      audit('订单退款', o.order_no, (remark || '管理员退款') + '，退款金额 ¥' + yuan(o.pay_cents));
      message(o.user_id, '订单已退款', '订单 ' + o.order_no + ' 已退款 ¥' + yuan(o.pay_cents) + ' 至账户余额。');
    });
    return { ok: true };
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
    const reveal = paid && [-1, 0, 3, 4, 6, 30].indexOf(Number(o.state)) < 0;
    return {
      id: o.id, order_no: o.order_no, user_id: o.user_id, seller_user_id: o.seller_user_id,
      product_id: o.product_id, order_type: 2, order_source: 1,
      state: o.state, state_text: STATE_TEXT[String(o.state)] || String(o.state),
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
      const seller = userById(x.seller_user_id) || {};
      const buyer = userById(x.user_id) || {};
      return {
        id: x.id, order_no: x.order_no, user_id: x.user_id, seller_user_id: x.seller_user_id,
        order_type: 2, order_source: 1, state: x.state, state_text: STATE_TEXT[String(x.state)] || String(x.state),
        order_status: x.order_status, pay_status: x.pay_status, pay_type: x.pay_type,
        pay_price: yuan(x.pay_cents), account_price: yuan(x.rent_cents), prepay_consumption_price: '0.00',
        deposit_price: yuan(x.deposit_cents), express_price: '0.00', expiretime_text: fmtTs(x.expire_ts),
        lease_expire_time_text: fmtTs(x.lease_expire_ts), paytime_text: x.paytime || '', created_at: x.created_at,
        seller: { id: seller.id || 0, nickname: seller.nickname || '平台', avatar: seller.avatar || '', mobile: '' },
        buyer: { id: buyer.id || 0, nickname: buyer.nickname || '', avatar: buyer.avatar || '' },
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
      role: u.is_admin ? '超级管理员' : (u.role || '普通用户'), balance: Number(u.balance_cents || 0) / 100,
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
    const role = ['普通用户', '出租方', '俱乐部'].includes(b.role) ? b.role : '普通用户';
    const r = run('INSERT INTO users(mobile,username,password,nickname,role,balance_cents,vip_level,status,remark,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
      mobile, String(b.username || '').trim() || mobile, hashPassword(password), nickname, role,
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
      if (u.is_admin && b.role !== '超级管理员') return { ok: false, msg: '超级管理员角色不可修改' };
      if (!u.is_admin && b.role === '超级管理员') return { ok: false, msg: '不可通过此处提升为超级管理员' };
      if (!u.is_admin) run('UPDATE users SET role=? WHERE id=?', ['普通用户', '出租方', '俱乐部'].includes(b.role) ? b.role : '普通用户', id);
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
    audit('修改用户', (userById(id).nickname || '') + '（ID ' + id + '）', '资料 / 角色 / 状态已更新');
    return { ok: true, user: mapAdminUser(userById(id)) };
  }
  function adminDeleteUser(id) {
    const u = userById(id);
    if (!u) return { ok: false, msg: '用户不存在' };
    if (u.is_admin) return { ok: false, msg: '超级管理员账号不可删除' };
    const orders = (get('SELECT COUNT(*) AS c FROM orders WHERE user_id=? OR seller_user_id=?', id, id) || {}).c || 0;
    if (orders > 0) return { ok: false, msg: '该用户存在关联订单，无法删除，可改为禁用' };
    run('DELETE FROM sessions WHERE user_id=?', id);
    run('DELETE FROM favorites WHERE user_id=?', id);
    run('DELETE FROM messages WHERE user_id=?', id);
    run('DELETE FROM engagement WHERE user_id=?', id);
    run('UPDATE products SET status=\'offline\' WHERE user_id=?', id);
    run('DELETE FROM users WHERE id=?', id);
    audit('删除用户', (u.nickname || '') + '（ID ' + id + '）', '手机号 ' + maskMobile(u.mobile));
    return { ok: true };
  }
  function adminListProducts(opts) {
    const o = opts || {};
    let rows = all('SELECT * FROM products ORDER BY CASE status WHEN \'pending\' THEN 0 ELSE 1 END, id DESC');
    const q = String(o.q || '').trim().toLowerCase();
    if (q) rows = rows.filter(p => [p.name, String(p.id), p.publish_no, p.account, p.game, String(p.user_id)].join(' ').toLowerCase().includes(q));
    const stMap = { '待审核': 'pending', '正常': 'active', '在售': 'active', '已下架': 'offline', '已驳回': 'rejected' };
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
      run("UPDATE products SET status='active', admin_remark=?, updated_at=? WHERE id=?", String(remark || ''), nowStr(), p.id);
      audit('上架账号', p.name + '（ID ' + p.id + '）', remark || '管理员上架');
    } else {
      return { ok: false, msg: '未知操作' };
    }
    return { ok: true };
  }
  function adminUpdateProduct(id, b) {
    const p = getProductById(id);
    if (!p) return { ok: false, msg: '商品不存在' };
    if (b.account !== undefined) run('UPDATE products SET account=? WHERE id=?', String(b.account || '').trim(), id);
    if (b.password !== undefined) run('UPDATE products SET password=? WHERE id=?', String(b.password || '').trim(), id);
    if (b.name !== undefined && String(b.name).trim()) run('UPDATE products SET name=? WHERE id=?', String(b.name).trim().slice(0, 80), id);
    if (b.price !== undefined) run('UPDATE products SET price_cents=? WHERE id=?', Math.max(0, toCents(b.price)), id);
    if (b.deposit !== undefined) run('UPDATE products SET deposit_cents=? WHERE id=?', Math.max(0, toCents(b.deposit)), id);
    if (b.hours !== undefined) run('UPDATE products SET rental_hours=? WHERE id=?', Math.max(1, Math.min(24 * 365, Number(b.hours) || 24)), id);
    if (b.remark !== undefined) run('UPDATE products SET admin_remark=? WHERE id=?', String(b.remark || ''), id);
    run('UPDATE products SET updated_at=? WHERE id=?', nowStr(), id);
    audit('修改发布账号', (p.name || '') + '（ID ' + id + '）', '管理员更新了账号信息/凭证');
    return { ok: true, product: adminListProducts({ q: String(id), page: 1, pageSize: 5 }).list.find(x => x.id === Number(id)) };
  }
  function adminDeleteProduct(id) {
    const p = getProductById(id);
    if (!p) return { ok: false, msg: '商品不存在' };
    const activeOrders = (get('SELECT COUNT(*) AS c FROM orders WHERE product_id=? AND state IN (0,1,2,20,26,50,52)', id) || {}).c || 0;
    if (activeOrders > 0) return { ok: false, msg: '该账号存在进行中/待支付订单，无法删除，可先下架' };
    run('DELETE FROM favorites WHERE product_id=?', id);
    run('DELETE FROM products WHERE id=?', id);
    audit('删除发布账号', (p.name || '') + '（ID ' + id + '）', '管理员删除账号');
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
      return [x.order_no, x.product_name, x.game, b.nickname, s.nickname, x.credentials].join(' ').toLowerCase().includes(q);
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
    const info = (snap.product && snap.product.info) || snap.info || {};
    const digits = (v) => String(v == null ? '' : v).replace(/[^\d]/g, '');
    const gold = info.gold_coin != null && String(info.gold_coin).trim() !== '' ? String(info.gold_coin).trim() : '0';
    let flow = '';
    for (const k of ['total_assets', 'flow_coin', 'flow', 'liquid_coin', 'coin_flow', 'flowable_coin', 'liquid', 'flow_money']) {
      if (info[k] != null && String(info[k]).trim() !== '') { flow = String(info[k]).trim(); break; }
    }
    const trio = digits(info.insurance_slots) + digits(info.stamina) + digits(info.carry_weight);
    let aw = info.awm != null && String(info.awm).trim() !== '' ? String(info.awm).trim() : (info.aw != null && String(info.aw).trim() !== '' ? String(info.aw).trim() : '');
    aw = aw ? aw.replace(/^aw/i, '') : '';
    let knife = String(info.knife_skin || '').trim();
    if (['无', '没有', '暂无', '-', '0'].includes(knife)) knife = '';
    const parts = [x.order_no, '纯' + gold, '流' + flow, trio, 'aw' + aw];
    if (knife) parts.push(knife);
    return parts.join('  ');
  }
  function exportOrdersText(opts) {
    const o = opts || {};
    let rows = all('SELECT * FROM orders ORDER BY id DESC');
    const q = String(o.q || '').trim().toLowerCase();
    if (q) rows = rows.filter(x => {
      const b = userById(x.user_id) || {}; const s = userById(x.seller_user_id) || {};
      return [x.order_no, x.product_name, x.game, b.nickname, s.nickname, x.credentials].join(' ').toLowerCase().includes(q);
    });
    if (o.status) rows = rows.filter(x => (STATE_TEXT[String(x.state)] || '') === o.status || (o.status === '进行中' && [1, 2, 20, 26, 50, 52].includes(Number(x.state))));
    return rows.map(orderExportLine).join('\n');
  }
  function mapAdminOrder(x) {
    const b = userById(x.user_id) || {}; const s = userById(x.seller_user_id) || {};
    const payNames = { 1: '微信（待商户确认）', 2: '支付宝（待商户确认）', 3: '余额支付', 11: '组合支付（待商户确认）' };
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
      status: STATE_TEXT[String(x.state)] || String(x.state), state: x.state, order_status: x.order_status,
      pay_status: x.pay_status, pay_type: x.pay_type, pay_type_text: payNames[Number(x.pay_type)] || (x.pay_type ? '其他' : '未选择'),
      paytime: x.paytime || '', lease_expire_time_text: fmtTs(x.lease_expire_ts), expiretime_text: fmtTs(x.expire_ts),
      created_at: x.created_at, start_time: fmtTs(x.start_ts) || x.created_at, end_time: fmtTs(x.lease_expire_ts) || fmtTs(x.finish_ts),
      finish_time_text: fmtTs(x.finish_ts), remark: x.remark || '',
      can_confirm_pay: Number(x.state) === 0 && Number(x.pay_status) === 0,
      can_complete: [1, 2, 20, 26, 50, 52].includes(Number(x.state)),
      can_refund: (Number(x.pay_status) > 0 || Number(x.state) === 0) && ![6, -1].includes(Number(x.state))
    };
  }
  function adminGetOrder(id) { const x = get('SELECT * FROM orders WHERE id=?', Number(id) || 0); return x ? mapAdminOrder(x) : null; }
  /* 后台修改订单状态后：订单租金自动结算到卖家（号主）余额，已入账部分不重复加钱 */
  function adminSettleOrderIncome(orderId) {
    const fresh = get('SELECT * FROM orders WHERE id=?', Number(orderId) || 0);
    if (!fresh || !fresh.seller_user_id) return { credited: 0 };
    const due = Number(fresh.rent_cents) || 0;
    if (due <= 0) return { credited: 0 };
    const paid = get("SELECT COALESCE(SUM(amount_cents),0) AS s FROM wallet_logs WHERE order_id=? AND user_id=? AND kind='sale_income' AND amount_cents>0", fresh.id, fresh.seller_user_id);
    const already = Number(paid && paid.s) || 0;
    const diff = due - already;
    if (diff <= 0) return { credited: 0 };
    const res = adjustBalance(fresh.seller_user_id, diff, 'sale_income', 1, '账号出租收入 · 订单 ' + fresh.order_no, fresh.id, fresh.order_no);
    if (!res.ok) return { credited: 0 };
    message(fresh.seller_user_id, '订单租金已到账', '订单 ' + fresh.order_no + ' 的租金 ¥' + yuan(diff) + ' 已直接到账至您的账户余额。');
    return { credited: diff };
  }
  function adminUpdateOrder(id, b) {
    const o = get('SELECT * FROM orders WHERE id=?', Number(id) || 0);
    if (!o) return { ok: false, msg: '订单不存在' };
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
        } catch (e) { return { ok: false, msg: '订单号已存在或保存失败' }; }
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
        if (Number(o.pay_status) === 0) {
          run("UPDATE orders SET state=3, order_status=3, pay_status=1, pay_type=IFNULL(NULLIF(pay_type,0),3), paytime=IFNULL(NULLIF(paytime,''),?), paytime_ts=?, start_ts=?, lease_expire_ts=?, finish_ts=?, updated_at=? WHERE id=?",
            nowText, nowTs, nowTs, nowTs + Number(o.hours || 24) * 3600, nowTs, nowText, id);
        } else {
          run('UPDATE orders SET state=3, order_status=3, finish_ts=IFNULL(NULLIF(finish_ts,0),?), updated_at=? WHERE id=?', nowTs, nowText, id);
        }
      } else if (b.status === '已取消') {
        run('UPDATE orders SET state=-1, order_status=-1, updated_at=? WHERE id=?', nowText, id);
      } else if (b.status === '待支付') {
        run('UPDATE orders SET state=0, order_status=0, updated_at=? WHERE id=?', nowText, id);
      }
    }
    const fresh = get('SELECT * FROM orders WHERE id=?', id);
    const total = Number(fresh.rent_cents || 0) + Number(fresh.deposit_cents || 0);
    run('UPDATE orders SET pay_cents=?, updated_at=? WHERE id=?', total, nowStr(), id);
    let credited = 0;
    if (Number(fresh.pay_status) > 0 && [20, 3, 4, 26, 50, 52].includes(Number(fresh.state))) {
      try { credited = adminSettleOrderIncome(id).credited || 0; } catch (e) {}
    }
    if (statusChanged && fresh.user_id) {
      try { message(fresh.user_id, '订单状态已更新', '订单 ' + newOrderNo + ' 状态已更新为「' + statusChanged + '」。'); } catch (e) {}
    }
    audit('修改订单', newOrderNo, '管理员更新订单信息' + (credited > 0 ? '，租金 ¥' + yuan(credited) + ' 已自动到账卖家余额' : ''));
    return { ok: true, order: adminGetOrder(id), credited: credited / 100 };
  }
  function adminDeleteOrder(id) {
    const o = get('SELECT * FROM orders WHERE id=?', Number(id) || 0);
    if (!o) return { ok: false, msg: '订单不存在' };
    run('DELETE FROM orders WHERE id=?', id);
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
    db, raw: { run, get, all, tx },
    audit, message, publicUser, userAccountInfo, countUnread,
    findUserByMobile, findUserByAccount, userById, createSession, userByToken,
    registerUser, loginUser, loginByMobileCode, resetPassword, changePassword, adjustBalance,
    setUserIp, isBlacklisted, addBlacklistEntry, listBlacklist, removeBlacklist, adminBlacklistUser,
    exportOrdersText, orderExportLine,
    isRealnameVerified, maskIdcard, myAuthData, userProfileData, markRealnameVerified, idcardUsedByOther,
    saveProduct, listActiveProducts, getProductById, toProduct, parsePayload, cleanInfo, parseHours, myProducts, favCount, isFav,
    listMediaImages, getMediaImage, getDefaultMediaImage, defaultAccountImageUrl, addMediaImage, setDefaultMediaImage, deleteMediaImage,
    getProductListingFee, payProductListing, ensureListingFeeRow,
    orderPreview, createOrder, payOrder, confirmManualPay, cancelOrder, completeOrder, refundOrder, orderDetail, listOrders, refreshOrderStates,
    walletLogs, engagementOf, safeParse,
    toggleFavorite, favoriteList, messageList, markMessagesRead, lotteryDraw, getLotteryWins,
    adminUsers, adminGetUser, adminCreateUser, adminUpdateUser, adminDeleteUser, adminListProducts, adminReviewProduct, adminUpdateProduct, adminDeleteProduct,
    adminListOrders, adminGetOrder, adminUpdateOrder, adminDeleteOrder, adminOverview, auditList,
    expose: null
  };
}

module.exports = { createStore, nowStr, fmtTs, yuan, toCents, hashPassword, verifyPassword, STATE_TEXT };
