/* 东来网络 · 站内实时聊天（IM）：会话/消息存储 + WebSocket 协议 + 客服工作台接口 */
const crypto = require('node:crypto');
const { nowStr, fmtTs, yuan, STATE_TEXT } = require('./shop-store.js');

const LOGO = '/webStatic/donglai-day.png';
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const CSR_NAME = '平台客服';
const PAGE_SIZE = 30;

function nowSec() { return Math.floor(Date.now() / 1000); }

function createImHub(store) {
  const db = store.db;
  const raw = store.raw;

  db.exec(`
    CREATE TABLE IF NOT EXISTS im_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL DEFAULT 'single',
      kind TEXT NOT NULL DEFAULT '',
      title TEXT DEFAULT '',
      order_id INTEGER DEFAULT 0,
      order_no TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_msg_at INTEGER DEFAULT 0,
      last_msg TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS im_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER DEFAULT 0,
      session_id INTEGER DEFAULT 0,
      type TEXT DEFAULT 'user',
      describe TEXT DEFAULT '',
      mobile TEXT DEFAULT '',
      images TEXT DEFAULT '',
      csr_id INTEGER DEFAULT 0,
      status INTEGER DEFAULT 0,
      created_at TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS im_members (
      session_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      last_read_id INTEGER DEFAULT 0,
      hidden INTEGER NOT NULL DEFAULT 0,
      joined_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (session_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS im_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      sender_id INTEGER NOT NULL,
      type TEXT NOT NULL DEFAULT 'default',
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      created_ts INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS im_msg_session ON im_messages(session_id, id);
    CREATE TABLE IF NOT EXISTS im_admin_read (
      session_id INTEGER PRIMARY KEY,
      last_id INTEGER NOT NULL DEFAULT 0
    );
  `);

  (function migrateIm() {
    const cols = raw.all('PRAGMA table_info(im_sessions)').map((c) => c.name);
    if (!cols.includes('product_id')) db.exec('ALTER TABLE im_sessions ADD COLUMN product_id INTEGER DEFAULT 0');
    const mcols = raw.all('PRAGMA table_info(im_messages)').map((c) => c.name);
    if (!mcols.includes('recalled')) db.exec('ALTER TABLE im_messages ADD COLUMN recalled INTEGER DEFAULT 0');
    if (!mcols.includes('recall_text')) db.exec("ALTER TABLE im_messages ADD COLUMN recall_text TEXT DEFAULT ''");
    if (!cols.includes('notice')) db.exec('ALTER TABLE im_sessions ADD COLUMN notice TEXT');
  })();

  /* ---------- 连接管理 ---------- */
  const conns = new Map(); // userId -> Set(conn)
  function registerConn(conn) {
    if (!conns.has(conn.userId)) conns.set(conn.userId, new Set());
    conns.get(conn.userId).add(conn);
  }
  function unregisterConn(conn) {
    const set = conns.get(conn.userId);
    if (set) { set.delete(conn); if (!set.size) conns.delete(conn.userId); }
  }
  function sendToUser(userId, payload) {
    const set = conns.get(Number(userId));
    if (!set) return;
    for (const c of set) sendJsonWs(c, payload);
  }

  /* ---------- 基础查询 ---------- */
  function platformSuperAdmin() {
    return raw.get("SELECT * FROM users WHERE mobile='17585520396'") || adminRow();
  }
  function adminRow() {
    return raw.get('SELECT * FROM users WHERE is_admin=1 ORDER BY id ASC LIMIT 1') || raw.get('SELECT * FROM users WHERE id=1') || null;
  }
  function getUser(id) { return raw.get('SELECT * FROM users WHERE id=?', Number(id) || 0); }
  function getSession(id) { return raw.get('SELECT * FROM im_sessions WHERE id=?', Number(id) || 0); }
  function membersOf(sessionId) {
    return raw.all('SELECT m.user_id, m.role, m.last_read_id, m.hidden, u.nickname, u.avatar, u.is_admin FROM im_members m JOIN users u ON u.id=m.user_id WHERE m.session_id=?', sessionId);
  }
  function memberOf(sessionId, userId) {
    return raw.get('SELECT * FROM im_members WHERE session_id=? AND user_id=?', sessionId, userId);
  }
  function publicUserInfo(u) {
    const admin = Number(u && u.is_admin) === 1;
    return {
      id: u ? u.id : 0,
      nickname: admin ? CSR_NAME : ((u && u.nickname) || '用户'),
      avatar: (u && u.avatar) || LOGO,
      type: admin ? 'csr' : 'user'
    };
  }
  function decodeContent(row) {
    if (!row) return '';
    if (row.type && row.type !== 'default') {
      const c = String(row.content || '');
      if (c.startsWith('{') || c.startsWith('[')) { try { return JSON.parse(c); } catch (e) {} }
    }
    return row.content;
  }
  function encodeContent(type, message) {
    if (typeof message === 'string') return message;
    try { return JSON.stringify(message); } catch (e) { return String(message); }
  }
  function previewOf(row) {
    if (!row) return '';
    if (Number(row.recalled) === 1) return String(row.recall_text || '消息已撤回');
    const m = decodeContent(row);
    if (row.type === 'image') return '[图片]';
    if (row.type === 'audio') return '[语音]';
    if (row.type === 'video') return '[视频]';
    if (m && typeof m === 'object') return String(m.text || m.tips || m.title || '[消息]');
    return String(m || '').replace(/\s+/g, ' ').slice(0, 60);
  }
  function lastMessageRow(sessionId) {
    return raw.get('SELECT * FROM im_messages WHERE session_id=? ORDER BY id DESC LIMIT 1', sessionId);
  }
  function unreadCount(sessionId, userId) {
    const m = memberOf(sessionId, userId);
    const lastId = m ? (Number(m.last_read_id) || 0) : 0;
    const row = raw.get('SELECT COUNT(*) AS c FROM im_messages WHERE session_id=? AND id>? AND sender_id<>?', sessionId, lastId, userId);
    return row ? Number(row.c) || 0 : 0;
  }
  function messageRaw(row, viewerId) {
    if (Number(row.recalled) === 1) {
      const text = String(row.recall_text || '客服撤回了一条消息');
      return {
        id: row.id,
        sender_id: 0,
        type: 'system',
        message: { message: text, recall: 1 },
        createtime: Number(row.created_ts) || 0,
        createtime_text: row.created_at || '',
        sender: 'you',
        read_number: 0,
        status: { value: 1 },
        recalled: true,
        systemCard: null,
        userInfo: publicUserInfo(adminRow())
      };
    }
    const u = getUser(row.sender_id) || adminRow();
    return {
      id: row.id,
      sender_id: row.sender_id,
      type: row.type || 'default',
      message: decodeContent(row),
      createtime: Number(row.created_ts) || 0,
      createtime_text: row.created_at || nowStr(new Date((Number(row.created_ts) || 0) * 1000)),
      sender: Number(row.sender_id) === Number(viewerId) ? 'me' : 'you',
      read_number: 0,
      status: { value: 1 },
      userInfo: publicUserInfo(u)
    };
  }

  /* ---------- 会话创建 ---------- */
  function createSessionRow(fields) {
    const now = nowStr();
    const ts = nowSec();
    raw.run('INSERT INTO im_sessions(type,kind,title,order_id,order_no,product_id,created_at,updated_at,last_msg_at,last_msg) VALUES(?,?,?,?,?,?,?,?,?,?)',
      fields.type || 'single', fields.kind || '', fields.title || '', Number(fields.order_id) || 0, fields.order_no || '', Number(fields.product_id) || 0, now, now, ts, '');
    const row = raw.get('SELECT * FROM im_sessions WHERE id=(SELECT MAX(id) FROM im_sessions)');
    return row;
  }
  function addMember(sessionId, userId, role) {
    const res = raw.run('INSERT OR IGNORE INTO im_members(session_id,user_id,role,last_read_id,hidden,joined_at) VALUES(?,?,?,?,0,?)', sessionId, userId, role || 'member', 0, nowSec());
    return !!(res && Number(res.changes) > 0);
  }
  function broadcastMessage(session, row, opts) {
    if (!session || !row) return;
    const o = opts || {};
    const fresh = getSession(session.id) || session;
    const members = membersOf(session.id);
    for (const m of members) {
      if (o.skipUserIds && o.skipUserIds.indexOf(Number(m.user_id)) >= 0) continue;
      const unread = unreadCount(session.id, m.user_id);
      sendToUser(m.user_id, { a: 'new_message', data: { sessionInfo: sessionInfo(fresh, m.user_id), messageData: messageRaw(row, m.user_id), unreadMessagesNumber: unread, unread: unread } });
    }
  }
  function insertMessage(sessionId, senderId, type, message) {
    const session = getSession(sessionId);
    if (!session) return null;
    const ts = nowSec();
    const at = nowStr();
    const content = encodeContent(type || 'default', message);
    raw.run('INSERT INTO im_messages(session_id,sender_id,type,content,created_at,created_ts) VALUES(?,?,?,?,?,?)', sessionId, senderId, type || 'default', content, at, ts);
    const row = raw.get('SELECT * FROM im_messages WHERE id=(SELECT MAX(id) FROM im_messages)');
    raw.run('UPDATE im_sessions SET updated_at=?, last_msg_at=?, last_msg=? WHERE id=?', at, ts, previewOf(row), sessionId);
    return row;
  }

  function ensureServiceSession(user) {
    if (!user) return null;
    const admin = adminRow();
    if (!admin || Number(user.id) === Number(admin.id)) return null;
    const existing = raw.get("SELECT s.* FROM im_sessions s JOIN im_members m ON m.session_id=s.id WHERE s.kind='service' AND m.user_id=? ORDER BY s.id ASC LIMIT 1", user.id);
    if (existing) {
      // 客服归属账号可能有变化，补齐管理员成员
      addMember(existing.id, admin.id, 'csr');
      return existing;
    }
    const s = createSessionRow({ type: 'single', kind: 'service', title: CSR_NAME });
    addMember(s.id, user.id, 'user');
    addMember(s.id, admin.id, 'csr');
    insertMessage(s.id, admin.id, 'default', '您好，这里是' + (previewBrand() || '东来网络') + '平台客服，请问有什么可以帮您？');
    raw.run('UPDATE im_sessions SET last_msg_at=? WHERE id=?', nowSec(), s.id);
    return getSession(s.id);
  }
  function previewBrand() { return '东来网络'; }

  /* 发布订单（账号）时直接创建订单群聊 */
  function ensureProductGroup(product, sellerUser) {
    if (!product) return null;
    /* 群内只自动拉入指定管理员（手机号 17585520396） */
    const admin = platformSuperAdmin();
    let s = raw.get("SELECT * FROM im_sessions WHERE product_id=? AND kind IN ('product','order') ORDER BY id ASC LIMIT 1", Number(product.id) || 0);
    if (!s) {
      const no = product.publish_no || ('#' + product.id);
      s = createSessionRow({ type: 'group', kind: 'product', title: '订单群 · ' + no, product_id: product.id });
      if (product.user_id) addMember(s.id, product.user_id, 'seller');
      addGroupAdmins(s.id);
      insertMessage(s.id, admin ? admin.id : 0, 'default', '订单群已创建（发布编号 ' + no + '），买家下单后会自动拉入本群，买卖双方可在此沟通租赁事宜。');
      raw.run('UPDATE im_sessions SET last_msg_at=? WHERE id=?', nowSec(), s.id);
      s = getSession(s.id);
    } else {
      if (product.user_id) addMember(s.id, product.user_id, 'seller');
      addGroupAdmins(s.id);
    }
    return s;
  }
  /* 关联订单：复用发布时创建的群，并把买家等关联用户直接拉进群聊 */
  function ensureOrderGroup(order) {
    if (!order) return null;
    const admin = platformSuperAdmin();
    let s = null;
    if (order.product_id) s = raw.get("SELECT * FROM im_sessions WHERE product_id=? AND kind IN ('product','order') ORDER BY id ASC LIMIT 1", Number(order.product_id));
    if (!s) s = raw.get("SELECT * FROM im_sessions WHERE order_id=? ORDER BY id ASC LIMIT 1", Number(order.id));
    if (!s) {
      s = createSessionRow({ type: 'group', kind: 'order', title: '订单群 · ' + handoverOrderInfo(order).no, order_id: order.id, order_no: order.order_no || '', product_id: order.product_id || 0 });
      if (order.seller_user_id) addMember(s.id, order.seller_user_id, 'seller');
      if (order.user_id) addMember(s.id, order.user_id, 'buyer');
      addGroupAdmins(s.id);
      insertMessage(s.id, admin ? admin.id : 0, 'default', '订单群已创建，订单号 ' + (order.order_no || order.id) + '，买家已加入群聊，买卖双方可在此沟通租赁事宜。');
      raw.run('UPDATE im_sessions SET last_msg_at=? WHERE id=?', nowSec(), s.id);
      s = getSession(s.id);
      return s;
    }
    raw.run('UPDATE im_sessions SET order_id=?, order_no=?, title=?, updated_at=? WHERE id=?',
      Number(order.id) || 0, order.order_no || '', '订单群 · ' + handoverOrderInfo(order).no, nowStr(), s.id);
    const buyerAdded = order.user_id ? addMember(s.id, order.user_id, 'buyer') : false;
    const sellerAdded = order.seller_user_id ? addMember(s.id, order.seller_user_id, 'seller') : false;
    addGroupAdmins(s.id);
    if (buyerAdded || sellerAdded) {
      const buyer = order.user_id ? getUser(order.user_id) : null;
      const who = buyerAdded && buyer ? '买家「' + (buyer.nickname || '用户') + '」' : '关联用户';
      const notice = insertMessage(s.id, admin ? admin.id : 0, 'default', '订单 ' + (order.order_no || order.id) + ' 已关联，' + who + ' 已自动加入订单群聊。');
      raw.run('UPDATE im_sessions SET last_msg_at=? WHERE id=?', nowSec(), s.id);
      const fresh = getSession(s.id);
      if (notice) broadcastMessage(fresh, notice, {});
    }
    return getSession(s.id);
  }
  /* 上号对接群：按关联订单编号 + 订单金额命名，并分配管理员（客服）进群 */
  function formatHandoverAmount(cents) {
    const n = Number(cents) || 0;
    if (n % 100 === 0) return String(n / 100);
    return String((n / 100).toFixed(2)).replace(/0+$/, '').replace(/\.$/, '');
  }
  function handoverOrderInfo(order) {
    let publishNo = '';
    if (order.product_id) {
      const p = raw.get('SELECT * FROM products WHERE id=?', Number(order.product_id));
      if (p && p.publish_no) publishNo = String(p.publish_no);
    }
    if (!publishNo) {
      try {
        const snap = JSON.parse(order.snapshot || '{}');
        publishNo = String((snap.product && (snap.product.publish_no || snap.product.publishNo)) || snap.publish_no || '');
      } catch (e) {}
    }
    const no = publishNo || String(order.order_no || '') || ('#' + order.id);
    const cents = Number(order.pay_cents) > 0 ? Number(order.pay_cents) : (Number(order.rent_cents) || 0);
    const amount = formatHandoverAmount(cents);
    const completed = Number(order.state) === 3 || Number(order.order_status) === 3;
    return { publish_no: publishNo, no, amount, completed, title: no + '  ' + amount + '（' + (completed ? '已完结' : '未完结') + '）' };
  }

  /* ---------- 群聊订单兜底匹配：群名编号 -> 订单 ---------- */
  /* 从群名里提取编号，如 “订单群 · E122301” / “DL122602” */
  function extractGroupCodes(text) {
    const t = String(text || '');
    const out = [];
    const re = /[A-Za-z]{1,4}\d{4,}/g;
    let m;
    while ((m = re.exec(t))) {
      const code = String(m[0]).toUpperCase();
      if (out.indexOf(code) < 0) out.push(code);
    }
    return out;
  }
  /* 编号既可能是 orders.order_no，也可能是 products.publish_no */
  function findOrderByCode(code) {
    const c = String(code || '').toUpperCase();
    if (!c) return null;
    const byNo = raw.get('SELECT * FROM orders WHERE UPPER(order_no)=? ORDER BY id DESC LIMIT 1', c);
    if (byNo) return byNo;
    const p = raw.get('SELECT * FROM products WHERE UPPER(publish_no)=? ORDER BY id DESC LIMIT 1', c);
    if (!p) return null;
    return raw.get("SELECT * FROM orders WHERE product_id=? ORDER BY (CASE WHEN state IN (1,2,20,26,50,52) THEN 0 ELSE 1 END) ASC, id DESC LIMIT 1", Number(p.id)) || null;
  }
  function codesOfSession(session) {
    const codes = [];
    if (session && Number(session.product_id) > 0) {
      const p = raw.get('SELECT publish_no FROM products WHERE id=?', Number(session.product_id));
      if (p && p.publish_no) codes.push(String(p.publish_no).toUpperCase());
    }
    for (const c of extractGroupCodes(session && session.title)) if (codes.indexOf(c) < 0) codes.push(c);
    return codes;
  }
  /* 对没有 order_id 的群，用群名/发布编号兜底匹配订单并写回 im_sessions（持久化） */
  const autoLinkCheckedAt = new Map();
  function autoLinkOrder(session, force) {
    if (!session || session.type !== 'group') return session;
    const sid = Number(session.id) || 0;
    const linkedId = Number(session.order_id) || 0;
    /* 已绑定订单已结束（完成/取消/退款）但该商品又有新的进行中订单时，改绑到新的进行中订单 */
    if (linkedId > 0) {
      const cur = raw.get('SELECT id,state,product_id FROM orders WHERE id=?', linkedId);
      if (cur && [3, 4, 30, -1, 6].indexOf(Number(cur.state)) >= 0) {
        const act = raw.get("SELECT * FROM orders WHERE product_id=? AND pay_status>0 AND state IN (1,2,20,26,50,52) ORDER BY id DESC LIMIT 1", Number(cur.product_id) || 0);
        if (act && Number(act.id) !== linkedId) {
          raw.run('UPDATE im_sessions SET order_id=?, order_no=?, updated_at=? WHERE id=?', Number(act.id) || 0, act.order_no || '', nowStr(), sid);
          console.log('[im] re-link order: session ' + sid + ' -> order ' + act.id + ' (' + (act.order_no || '') + ')');
          return getSession(sid) || session;
        }
      }
      return session;
    }
    const last = Number(autoLinkCheckedAt.get(sid)) || 0;
    if (!force && last && (nowSec() - last) < 60) return session;
    autoLinkCheckedAt.set(sid, nowSec());
    for (const c of codesOfSession(session)) {
      const order = findOrderByCode(c);
      if (!order) continue;
      raw.run('UPDATE im_sessions SET order_id=?, order_no=?, updated_at=? WHERE id=?', Number(order.id) || 0, order.order_no || '', nowStr(), sid);
      console.log('[im] auto-link order: session ' + sid + ' -> order ' + order.id + ' (' + (order.order_no || '') + ') code=' + c);
      return getSession(sid) || session;
    }
    return session;
  }
  /* 历史会话一次性回填 */
  function backfillGroupOrders() {
    const rows = raw.all("SELECT * FROM im_sessions WHERE type='group' AND IFNULL(order_id,0)=0 ORDER BY id ASC");
    let linked = 0;
    for (const s of rows) {
      const before = Number(s.order_id) || 0;
      const after = autoLinkOrder(s, true);
      if (after && Number(after.order_id) > before) linked += 1;
    }
    return { scanned: rows.length, linked };
  }
  function orderFlowOf(order) {
    const st = Number(order.state);
    const paid = Number(order.pay_status) > 0;
    if (st === -1 || st === 6) {
      return [
        { label: '下单', time: order.created_at || '', done: 1 },
        { label: st === 6 ? '已退款' : '已取消', time: order.updated_at || '', done: 1 }
      ];
    }
    const reached = (list) => (list.indexOf(st) >= 0 ? 1 : 0);
    return [
      { label: '下单', time: order.created_at || '', done: 1 },
      { label: '支付', time: order.paytime || '', done: paid ? 1 : 0 },
      { label: '上号交付', time: order.start_ts ? fmtTs(order.start_ts) : '', done: reached([2, 20, 26, 50, 52, 3, 4, 30]) },
      { label: '租赁中', time: order.start_ts ? fmtTs(order.start_ts) : '', done: reached([20, 26, 50, 52, 3, 4, 30]) },
      { label: '待确认结算', time: '', done: reached([26, 50, 52, 3, 4, 30]) },
      { label: '已完成', time: order.finish_ts ? fmtTs(order.finish_ts) : '', done: reached([3, 4, 30]) }
    ];
  }
  /* 群聊订单脱敏信息：不含登录凭证、手机号等敏感字段 */
  /* 订单完成后若商品已重新在售，聊天内状态与后台保持一致显示「在售」 */
  function orderStateText(order) {
    const st = String(order && order.state);
    let text = STATE_TEXT[st] || '订单';
    if ([3, 4, 30].indexOf(Number(st)) >= 0) {
      try {
        const pr = raw.get('SELECT status FROM products WHERE id=?', Number(order.product_id) || 0);
        if (pr && pr.status === 'active') text = '在售';
      } catch (e) {}
    }
    return text;
  }
  function publicGroupOrder(order, viewer) {
    const myId = Number(viewer && viewer.id) || 0;
    let role = '成员';
    if (viewer && Number(viewer.is_admin) === 1) role = '客服';
    else if (myId && myId === Number(order.user_id)) role = '买家';
    else if (myId && myId === Number(order.seller_user_id)) role = '卖家';
    return {
      id: Number(order.id) || 0,
      order_no: order.order_no || '',
      product_name: order.product_name || '账号租赁',
      game: order.game || '',
      state: Number(order.state),
      state_text: orderStateText(order),
      rental_period_text: (Number(order.hours) || 24) + '小时',
      rent_price: yuan(order.rent_cents),
      deposit_price: yuan(order.deposit_cents),
      pay_price: yuan(order.pay_cents),
      pay_status: Number(order.pay_status) || 0,
      created_at: order.created_at || '',
      paytime: order.paytime || '',
      finish_at: order.finish_ts ? fmtTs(order.finish_ts) : '',
      role_text: role,
      flow: orderFlowOf(order)
    };
  }
  function canSeeSession(session, viewer) {
    if (!session || !viewer) return false;
    if (Number(viewer.is_admin) === 1) return true;
    return !!memberOf(session.id, viewer.id);
  }
  /* 供 HTTP 接口使用：按 session_id 或群名定位群聊，并返回关联订单（无则 order=null） */
  function resolveGroupOrder(opts) {
    const o = opts || {};
    const viewer = o.user || null;
    if (!viewer) return { ok: false, msg: '请先登录', is_group: 0, session: null, order: null };
    let session = null;
    const sid = Number(o.sessionId) || 0;
    if (sid > 0) {
      const s = getSession(sid);
      if (s && s.type === 'group' && canSeeSession(s, viewer)) session = s;
    }
    const name = String(o.name || '').trim();
    if (!session && name) {
      const exact = raw.get("SELECT * FROM im_sessions WHERE type='group' AND title=? ORDER BY id DESC LIMIT 1", name);
      if (exact && canSeeSession(exact, viewer)) session = exact;
      if (!session) {
        for (const c of extractGroupCodes(name)) {
          const list = raw.all("SELECT * FROM im_sessions WHERE type='group' AND (UPPER(title) LIKE ? OR UPPER(order_no)=?) ORDER BY id DESC LIMIT 20", '%' + c + '%', c);
          const hit = list.filter((s) => canSeeSession(s, viewer))[0];
          if (hit) { session = hit; break; }
          const p = raw.get('SELECT id FROM products WHERE UPPER(publish_no)=? ORDER BY id DESC LIMIT 1', c);
          if (p) {
            const g = raw.get("SELECT * FROM im_sessions WHERE type='group' AND product_id=? ORDER BY id DESC LIMIT 1", Number(p.id));
            if (g && canSeeSession(g, viewer)) { session = g; break; }
          }
        }
      }
    }
    if (!session) return { ok: true, is_group: 0, session: null, order: null };
    const linked = autoLinkOrder(session, false) || session;
    let order = null;
    if (Number(linked.order_id) > 0) order = raw.get('SELECT * FROM orders WHERE id=?', Number(linked.order_id));
    if (!order) {
      for (const c of codesOfSession(linked)) {
        const found = findOrderByCode(c);
        if (found) { order = found; break; }
      }
    }
    return {
      ok: true,
      is_group: 1,
      session: { id: linked.id, title: groupDisplayName(linked), order_id: Number(linked.order_id) || 0 },
      order: order ? publicGroupOrder(order, viewer) : null
    };
  }

  function adminRowsAll() {
    return raw.all("SELECT * FROM users WHERE is_admin=1 AND role='超级管理员' AND status='正常' ORDER BY id");
  }
  function addGroupAdmins(id) {
    let changed = false;
    for (const a of adminRowsAll()) {
      if (addMember(id, a.id, 'csr')) {
        changed = true;
        sendToUser(a.id, {a:'reload_session_list',data:{}});
      }
    }
    return changed;
  }
  function syncGroupAdmins(userId = 0) {
    for (const a of adminRowsAll()) {
      if (userId && Number(a.id) !== Number(userId)) continue;
      raw.run("INSERT OR IGNORE INTO im_members(session_id,user_id,role,last_read_id,hidden,joined_at) SELECT s.id,?,'csr',0,0,? FROM im_sessions s WHERE s.type='group' AND s.kind IN ('product','order','handover') AND NOT EXISTS (SELECT 1 FROM im_members m WHERE m.session_id=s.id AND m.user_id=?)", a.id, nowSec(), a.id);
    }
  }
  syncGroupAdmins();
  function ensureHandoverGroup(order, actor) {
    if (!order) return null;
    const admin = platformSuperAdmin();
    const info = handoverOrderInfo(order);
    /* 订单群即交易群：优先复用发布时创建的那个群，不再单独建“交易群” */
    let s = raw.get("SELECT * FROM im_sessions WHERE kind IN ('product','order') AND (order_id=? OR (product_id>0 AND product_id=?)) ORDER BY id ASC LIMIT 1", Number(order.id), Number(order.product_id) || 0);
    if (!s) s = raw.get("SELECT * FROM im_sessions WHERE kind='handover' AND order_id=? ORDER BY id ASC LIMIT 1", Number(order.id));
    if (!s) {
      s = createSessionRow({ type: 'group', kind: 'order', title: info.title, order_id: order.id, order_no: order.order_no || '', product_id: order.product_id || 0 });
      if (order.user_id) addMember(s.id, order.user_id, 'buyer');
      if (order.seller_user_id) addMember(s.id, order.seller_user_id, 'seller');
      if (actor && actor.id) addMember(s.id, actor.id, 'user');
      addGroupAdmins(s.id);
      const msg = insertMessage(s.id, admin ? admin.id : 0, 'default', '上号对接群已创建（' + info.no + '  ' + info.amount + '），已分配平台客服，请在此对接上号。');
      raw.run('UPDATE im_sessions SET last_msg_at=? WHERE id=?', nowSec(), s.id);
      s = getSession(s.id);
      if (msg) broadcastMessage(s, msg, {});
      for (const m of membersOf(s.id)) sendToUser(m.user_id, { a: 'reload_session_list', data: {} });
      return s;
    }
    if (s.title !== info.title) raw.run('UPDATE im_sessions SET title=?, order_no=?, product_id=?, updated_at=? WHERE id=?', info.title, order.order_no || '', order.product_id || 0, nowStr(), s.id);
    let added = false;
    if (order.user_id) added = addMember(s.id, order.user_id, 'buyer') || added;
    if (order.seller_user_id) added = addMember(s.id, order.seller_user_id, 'seller') || added;
    if (actor && actor.id) added = addMember(s.id, actor.id, 'user') || added;
    added = addGroupAdmins(s.id) || added;
    s = getSession(s.id);
    if (added) {
      for (const m of membersOf(s.id)) sendToUser(m.user_id, { a: 'reload_session_list', data: {} });
    }
    return s;
  }
  function syncHandoverTitleByOrder(orderId) {
    const order = raw.get('SELECT * FROM orders WHERE id=?', Number(orderId) || 0);
    if (!order) return;
    const info = handoverOrderInfo(order);
    const rows = raw.all("SELECT * FROM im_sessions WHERE kind='handover' AND order_id=?", Number(order.id));
    for (const s of rows) {
      if (s.title === info.title) continue;
      raw.run('UPDATE im_sessions SET title=?, updated_at=? WHERE id=?', info.title, nowStr(), s.id);
      for (const m of membersOf(s.id)) sendToUser(m.user_id, { a: 'reload_session_list', data: {} });
    }
  }
  function ensureSessionsForUser(user) {
    if (!user) return;
    if (Number(user.is_admin) === 1) syncGroupAdmins(user.id);
    if (Number(user.is_admin) !== 1) ensureServiceSession(user);
    try {
      const prods = raw.all('SELECT * FROM products WHERE user_id=? ORDER BY id DESC LIMIT 100', user.id);
      for (const p of prods) ensureProductGroup(p, user);
    } catch (e) {}
    const orders = raw.all('SELECT * FROM orders WHERE user_id=? OR seller_user_id=? ORDER BY id DESC LIMIT 100', user.id, user.id);
    for (const o of orders) ensureOrderGroup(o);
  }
  function ensureProductGroupById(productId) {
    const p = raw.get('SELECT * FROM products WHERE id=?', Number(productId) || 0);
    if (!p) return null;
    return ensureProductGroup(p, getUser(p.user_id));
  }
  function ensureOrderGroupById(orderId) {
    const o = raw.get('SELECT * FROM orders WHERE id=?', Number(orderId) || 0);
    if (!o) return null;
    return ensureOrderGroup(o);
  }
  function ensureDirectSession(a, b) {
    const [x, y] = [Number(a.id), Number(b.id)].sort((m, n) => m - n);
    let s = raw.get("SELECT s.* FROM im_sessions s JOIN im_members m1 ON m1.session_id=s.id AND m1.user_id=? JOIN im_members m2 ON m2.session_id=s.id AND m2.user_id=? WHERE s.kind='direct' AND s.type='single' ORDER BY s.id ASC LIMIT 1", x, y);
    if (!s) {
      s = createSessionRow({ type: 'single', kind: 'direct', title: '' });
      addMember(s.id, x, 'member');
      addMember(s.id, y, 'member');
    }
    return s;
  }

  /* ---------- 会话信息（对齐前端原生 IM 数据结构） ---------- */
  function groupDisplayName(session) {
    if (session.order_id && ['product','order'].includes(session.kind)) {
      const order = raw.get('SELECT id, product_id, snapshot, order_no FROM orders WHERE id=?', session.order_id);
      if (order) return '订单群 · ' + handoverOrderInfo(order).no;
    }
    return session.title || '订单群';
  }
  function sessionInfo(session, viewerId) {
    /* 兜底：没有关联订单的群，用群名编号匹配订单后自然出现原生「订单状态」面板 */
    if (session && session.type === 'group' && !Number(session.order_id)) session = autoLinkOrder(session, false) || session;
    const members = membersOf(session.id);
    const base = { id: session.id, type: session.type || 'single', chat_id: 0, top: 0, chat_closed: 0, block_messages: 0, shield: 0, bio: '' };
    if (session.type === 'group') {
      const info = { id: session.id, nickname: groupDisplayName(session), avatar: LOGO, user_count: Math.max(2, members.length), type: 'group', is_order_group: session.order_id ? 1 : 0, bio: session.order_id ? ('xilumarket_order:' + session.order_id) : '' };
      base.sessionUser = info;
      base.groupChatInfo = info;
      if (session.order_id) {
        base.orderGroup = { order_id: session.order_id, order_no: session.order_no || '' };
        base.is_order_group = 1;
        info.is_order_group = 1;
      }
      const me = members.find((m) => Number(m.user_id) === Number(viewerId));
      if (me) base.orderGroupRole = me.role === 'csr' ? 'csr' : 'member';
      return base;
    }
    const viewerRow = getUser(viewerId) || {};
    const viewerIsAdmin = Number(viewerRow.is_admin) === 1;
    const _others = members.filter((m) => Number(m.user_id) !== Number(viewerId));
    let other;
    if (viewerIsAdmin) other = _others.find((m) => Number(m.is_admin) !== 1) || _others[0] || members[0] || {};
    else other = _others[0] || members[0] || {};
    const isCsr = !viewerIsAdmin && (session.kind === 'service' || Number(other.is_admin) === 1 || other.role === 'csr');
    const admin = isCsr ? (adminRow() || {}) : null;
    const push = {
      id: other.user_id || (admin && admin.id) || 1,
      nickname: isCsr ? CSR_NAME : (other.nickname || '用户'),
      avatar: isCsr ? LOGO : (other.avatar || LOGO),
      type: isCsr ? 'csr' : 'user',
      bio: ''
    };
    base.pushUser = push;
    base.sessionUser = { id: push.id, nickname: push.nickname, avatar: push.avatar, type: push.type, bio: '' };
    return base;
  }
  function sessionListItem(session, viewerId) {
    const last = lastMessageRow(session.id);
    return {
      sessionInfo: sessionInfo(session, viewerId),
      lastMessage: { last_message: last ? previewOf(last) : '', last_time: Number(session.last_msg_at) || 0 },
      unreadMessagesNumber: unreadCount(session.id, viewerId)
    };
  }
  function sessionListForUser(user) {
    ensureSessionsForUser(user);
    const rows = raw.all("SELECT s.* FROM im_members m JOIN im_sessions s ON s.id=m.session_id WHERE m.user_id=? AND m.hidden=0 ORDER BY s.last_msg_at DESC, s.id DESC LIMIT 200", user.id);
    /* 聊天系统只保留联系客服：不再下发订单群（kind=order）会话 */
    const visible = rows.filter((s) => String(s.kind || '') !== 'order');
    return visible.map((s) => sessionListItem(s, user.id));
  }
  function markRead(sessionId, userId) {
    const m = memberOf(sessionId, userId);
    if (!m) return;
    const row = raw.get('SELECT MAX(id) AS mx FROM im_messages WHERE session_id=?', sessionId);
    const mx = Number(row && row.mx) || 0;
    if (mx > (Number(m.last_read_id) || 0)) raw.run('UPDATE im_members SET last_read_id=? WHERE session_id=? AND user_id=?', mx, sessionId, userId);
  }

  /* ---------- 客户端动作处理 ---------- */
  function safeHandle(conn, msg) {
    try { handleAction(conn, msg || {}); } catch (e) { console.error('[im] handleAction error:', e && e.message); }
  }
  function handleAction(conn, msg) {
    const c = String(msg.c || '');
    const a = String(msg.a || '');
    try {
      if (/^(groupChatAt|groupChatMember|infoDetail|loadContact|search|searchNewContact|openSession|loadSessionList)$/.test(String(msg.a || ''))) {
        require('fs').appendFileSync(require('path').join(__dirname, 'data', 'im_act.log'), new Date().toISOString() + ' ' + String(msg.c) + '/' + String(msg.a) + ' uid=' + (conn.userId || 0) + ' d=' + JSON.stringify(msg.data || {}).slice(0, 200) + '\n');
      }
    } catch (e) {}
    const d = msg.data && typeof msg.data === 'object' ? msg.data : {};

    if (c === 'ImBase' && a === 'login') {
      const tokens = d.tokens || {};
      const tok = String(tokens.token || d.token || '').trim();
      const user = tok ? store.userByToken(tok) : null;
      if (!user || user.status === '禁用') {
        sendJsonWs(conn, { event: 'login_error', data: { msg: '登录状态已失效，请重新登录后使用聊天' } });
        return;
      }
      conn.userId = user.id;
      conn.user = user;
      registerConn(conn);
      sendJsonWs(conn, { event: 'login_success', data: { userinfo: publicUserInfo(user) } });
      return;
    }
    if (c === 'ImBase') {
      if (a === 'ping') sendJsonWs(conn, { a: 'pong', data: { time: Date.now() } });
      else if (a === 'getUploadMultipart') sendJsonWs(conn, { a: 'upload_multipart', data: { multipart: {} } });
      else if (a === 'changeStatus') {
        const st = Number(d.status) || 0;
        const stNames = { 0: '下线', 1: '在线', 2: '小休', 3: '离线' };
        sendJsonWs(conn, { a: 'change_status', status: st, status_chinese: stNames[st] || '未知' });
      } else if (a === 'userAllFastReply') {
        sendJsonWs(conn, { a: 'user_all_fast_reply', list: [], categories: [] });
      } else if (a === 'updateUserConfig') {
        sendJsonWs(conn, { a: 'show_msg', type: 'success', msg: '已保存' });
      } else if (a === 'report') {
        const rUid = Number(conn.userId || 0);
        const rType = String(d.type || 'user');
        const rDesc = String(d.describe || '').trim();
        if (!rDesc) {
          sendJsonWs(conn, { a: 'report', data: { ok: 0, msg: '请填写投诉说明' } });
          sendJsonWs(conn, { a: 'show_msg', type: 'error', msg: '请填写投诉说明' });
          return;
        }
        const rImages = String(d.reportimage || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean).join(',');
        try {
          raw.run('INSERT INTO im_reports(user_id,session_id,type,describe,mobile,images,csr_id,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
            rUid, Number(d.session_id) || 0, rType, rDesc, String(d.mobile || ''), rImages, Number(d.user_id) || 0, 0, nowStr());
        } catch (e) { try { console.log('[IM] report insert err', e.message); } catch (e2) {} }
        const rRow = raw.get('SELECT id FROM im_reports ORDER BY id DESC LIMIT 1');
        sendJsonWs(conn, { a: 'report', data: { ok: 1, id: rRow ? Number(rRow.id) : 0, type: rType } });
        sendJsonWs(conn, { a: 'show_msg', type: 'success', msg: rType === 'feedback' ? '反馈已提交，感谢您的建议' : '投诉已提交，客服会尽快处理' });
        try {
          const rAdmin = adminRow();
          if (rAdmin && rUid && Number(rAdmin.id) !== rUid) {
            sendToUser(rAdmin.id, { a: 'show_msg', type: 'info', msg: (rType === 'feedback' ? '收到新的用户反馈' : '收到新的客服投诉') + '，请在后台查看' });
          }
        } catch (e) {}
      }
      return;
    }
    if (!conn.userId) return;
    const user = getUser(conn.userId);
    if (!user) return;

    if (c === 'User' && a === 'loadSessionList') {
      const scope = String(d.client_request_scope || '');
      const filter = String(d.list_filter || 'active');
      const reqToken = Number(d.client_request_token) || 0;
      const lookupOrderId = Number(d.lookup_order_id) || 0;
      if (lookupOrderId > 0) {
        const order = raw.get('SELECT * FROM orders WHERE id=?', lookupOrderId);
        if (order && (Number(order.user_id) === Number(user.id) || Number(order.seller_user_id) === Number(user.id))) ensureOrderGroup(order);
      }
      const list = sessionListForUser(user);
      sendJsonWs(conn, { a: 'load_session_list', data: { data: { list_filter: filter, client_request_scope: scope, client_request_token: reqToken, lookup_order_id: lookupOrderId, lookup_order_no: String(d.lookup_order_no || ''), unread_by_session: {} }, session: list } });
      return;
    }
    if (c === 'User' && a === 'loadSession') {
      const sid = Number(d.session_id) || 0;
      const session = getSession(sid);
      if (!session || !memberOf(sid, user.id)) {
        sendJsonWs(conn, { a: 'load_session', data: { info: {}, data: { page: Number(d.page) || 1, session_id: sid, client_load_token: Number(d.client_load_token) || 0 }, message: [], nextpage: 0 } });
        return;
      }
      if (session.type === 'group') {
        try { globalThis.__imLastGroup = globalThis.__imLastGroup || {}; globalThis.__imLastGroup[user.id] = sid; } catch (e) {}
      }
      const page = Math.max(1, Number(d.page) || 1);
      const totalRow = raw.get('SELECT COUNT(*) AS c FROM im_messages WHERE session_id=?', sid);
      const total = Number(totalRow && totalRow.c) || 0;
      const rowsDesc = raw.all('SELECT * FROM im_messages WHERE session_id=? ORDER BY id DESC LIMIT ? OFFSET ?', sid, PAGE_SIZE, (page - 1) * PAGE_SIZE);
      const rows = rowsDesc.slice().reverse();
      conn.activeSessionId = sid;
      if (page === 1) markRead(sid, user.id);
      const hasMore = total > page * PAGE_SIZE;
      sendJsonWs(conn, {
        a: 'load_session',
        data: {
          info: sessionInfo(session, user.id),
          lastMessage: {},
          message: [{ data: rows.map((r) => messageRaw(r, user.id)) }],
          nextpage: hasMore ? page + 1 : 0,
          chat_closed: 0,
          unreadFixedMsg: null,
          data: { page, session_id: sid, client_load_token: Number(d.client_load_token) || 0, refresh: d.refresh ? 1 : 0 }
        }
      });
      return;
    }
    if (c === 'Message' && a === 'sendMessage') {
      const sid = Number(d.session_id) || 0;
      const session = getSession(sid);
      if (!session || !memberOf(sid, user.id)) {
        sendJsonWs(conn, { a: 'send_message', data: { message_id: String(d.message_id || ''), new_message_id: 0, status: 4, createtime: 0, sendToYourself: 1 } });
        return;
      }
      conn.activeSessionId = sid;
      const text = d.message;
      if (text === undefined || text === null || text === '') return;
      const type = String(d.type || 'default');
      const row = insertMessage(sid, user.id, type, text);
      sendJsonWs(conn, { a: 'send_message', data: { message_id: String(d.message_id || ''), new_message_id: row.id, status: 1, createtime: Number(row.created_ts) || nowSec(), sendToYourself: 0 } });
      const members = membersOf(sid);
      for (const m of members) {
        if (Number(m.user_id) === Number(user.id)) continue;
        const unread = unreadCount(sid, m.user_id);
        sendToUser(m.user_id, {
          a: 'new_message',
          data: {
            sessionInfo: sessionInfo(session, m.user_id),
            messageData: messageRaw(row, m.user_id),
            unreadMessagesNumber: unread,
            unread: unread
          }
        });
      }
      return;
    }
    if (c === 'Message' && a === 'readMessage') {
      const sid = Number(d.session_id || d.id) || 0;
      let stype = 'single';
      try {
        const session = getSession(sid);
        if (session && memberOf(sid, user.id)) { conn.activeSessionId = sid; markRead(sid, user.id); stype = session.type; }
      } catch (e) {}
      sendJsonWs(conn, { a: 'read_message', data: { session_id: sid, sessionType: stype, status: 1 } });
      return;
    }
    if (c === 'Message' && a === 'openSession') {
      const targetId = Number(d.id) || 0;
      const targetType = String(d.type || 'user');
      let session = null;
      if (targetType === 'service') {
        session = ensureServiceSession(user);
      } else if (targetType === 'group') {
        session = getSession(targetId);
        if (!session || !memberOf(session.id, user.id)) {
          const order = raw.get('SELECT * FROM orders WHERE id=?', targetId);
          if (order && (Number(order.user_id) === Number(user.id) || Number(order.seller_user_id) === Number(user.id))) session = ensureOrderGroup(order);
          else session = null;
        }
      } else {
        const bySession = getSession(targetId);
        if (bySession && bySession.type === 'group' && memberOf(bySession.id, user.id)) {
          session = bySession;
        } else {
          const target = getUser(targetId);
          if (target && Number(target.is_admin) === 1) session = ensureServiceSession(user);
          else if (target && target.status !== '禁用') session = ensureDirectSession(user, target);
          else if (bySession && memberOf(bySession.id, user.id)) session = bySession;
        }
      }
      if (!session) { sendJsonWs(conn, { a: 'show_msg', type: 'error', msg: '会话不存在或无权访问', session_id: 0 }); return; }
      if (memberOf(session.id, user.id)) raw.run('UPDATE im_members SET hidden=0 WHERE session_id=? AND user_id=? AND hidden=1', session.id, user.id);
      conn.activeSessionId = session.id;
      if (session.type === 'group') {
        try { globalThis.__imLastGroup = globalThis.__imLastGroup || {}; globalThis.__imLastGroup[user.id] = session.id; } catch (e) {}
      }
      const last = lastMessageRow(session.id);
      sendJsonWs(conn, {
        a: 'open_session',
        data: {
          sessionInfo: sessionInfo(session, user.id),
          lastMessage: { last_message: last ? previewOf(last) : '', last_time: Number(session.last_msg_at) || 0 },
          unreadMessagesNumber: unreadCount(session.id, user.id)
        }
      });
      return;
    }
    if (c === 'Message' && a === 'selectCsrScene') {
      const session = ensureServiceSession(user);
      if (!session) return;
      conn.activeSessionId = session.id;
      const last = lastMessageRow(session.id);
      sendJsonWs(conn, {
        a: 'open_session',
        data: { sessionInfo: sessionInfo(session, user.id), lastMessage: { last_message: last ? previewOf(last) : '', last_time: Number(session.last_msg_at) || 0 }, unreadMessagesNumber: unreadCount(session.id, user.id) }
      });
      return;
    }
    if (c === 'Message' && a === 'orderGroupAction') {
      const action = String(d.action || '');
      if (action === 'push_status_card' || action === 'face_unlock') {
        const oid = Number(d.order_id) || 0;
        let order = oid > 0 ? raw.get('SELECT * FROM orders WHERE id=?', oid) : null;
        if (order && Number(order.user_id) !== Number(user.id) && Number(order.seller_user_id) !== Number(user.id) && Number(user.is_admin) !== 1) order = null;
        let session = conn.activeSessionId ? getSession(conn.activeSessionId) : null;
        if (session && !memberOf(session.id, user.id)) session = null;
        if (!session && order) session = ensureOrderGroup(order);
        if (!order && session && session.order_id) order = raw.get('SELECT * FROM orders WHERE id=?', session.order_id);
        if (!session) { sendJsonWs(conn, { a: 'show_msg', type: 'error', msg: '当前不是订单群，无法推送' }); return; }
        if (!order) { sendJsonWs(conn, { a: 'show_msg', type: 'error', msg: '该群未关联订单，暂无法推送' }); return; }
        conn.activeSessionId = session.id;
        let text = '';
        if (action === 'face_unlock') {
          text = ['【解人脸教程】', '1. 打开游戏客户端并进入登录页', '2. 选择「人脸验证」后点击开始', '3. 按屏幕提示完成人脸识别', '4. 完成后回到本群回复「已完成」', '若多次失败请直接在群内联系客服协助处理。'].join('\n');
        } else {
          const stateMap = { '0': '待支付', '1': '待交付', '2': '待收货', '20': '进行中', '26': '待结算', '3': '已完成', '4': '已完成', '30': '已完成', '-1': '已取消', '6': '已取消', '50': '待号主确认', '52': '待号主确认' };
          const st = stateMap[String(order.state)] || '处理中';
          const amount = (Number(order.pay_cents || 0) / 100).toFixed(2);
          text = ['【订单状态卡片】', '订单号：' + (order.order_no || ''), '商品：' + (order.product_name || '账号租赁') + (order.game ? '（' + order.game + '）' : ''), '当前状态：' + st, '订单金额：￥' + amount, '更新时间：' + nowStr(), '如需协助请直接在群内留言。'].join('\n');
        }
        const row = insertMessage(session.id, user.id, 'default', text);
        if (row) broadcastMessage(session, row, {});
        sendJsonWs(conn, { a: 'order_group_action', data: { action: action, ok: 1, message_id: row ? Number(row.id) : 0, session_id: session.id } });
        try { console.log('[IM] push', action, 'sid=' + session.id, 'mid=' + (row ? row.id : 0)); } catch (e) {}
        return;
      }
      if (action !== 'contact_csr' && action !== 'open_group' && action !== 'enter_group') return;
      let order = null;
      if (Number(d.order_id) > 0) order = raw.get('SELECT * FROM orders WHERE id=?', Number(d.order_id));
      if (!order && Number(d.order_group_id) > 0) {
        const gs = getSession(Number(d.order_group_id));
        if (gs && gs.order_id) order = raw.get('SELECT * FROM orders WHERE id=?', gs.order_id);
        else if (gs && memberOf(gs.id, user.id)) {
          const l = lastMessageRow(gs.id);
          sendJsonWs(conn, { a: 'open_session', data: { sessionInfo: sessionInfo(gs, user.id), lastMessage: { last_message: l ? previewOf(l) : '', last_time: Number(gs.last_msg_at) || 0 }, unreadMessagesNumber: unreadCount(gs.id, user.id) } });
          return;
        }
      }
      if (!order) return;
      if (Number(order.user_id) !== Number(user.id) && Number(order.seller_user_id) !== Number(user.id)) return;
      const session = ensureOrderGroup(order);
      conn.activeSessionId = session.id;
      const last = lastMessageRow(session.id);
      sendJsonWs(conn, { a: 'open_session', data: { sessionInfo: sessionInfo(session, user.id), lastMessage: { last_message: last ? previewOf(last) : '', last_time: Number(session.last_msg_at) || 0 }, unreadMessagesNumber: unreadCount(session.id, user.id) } });
      return;
    }
    if (c === 'Message' && a === 'rateCsrService') {
      const rRating = Number(d.rating) || 0;
      const rSid = Number(d.session_id) || 0;
      const rHist = Number(d.reception_history_id) || 0;
      if (!rSid || [1, 2, 3].indexOf(rRating) < 0) {
        sendJsonWs(conn, { a: 'rate_csr_service', data: { ok: 0, msg: '评分参数无效' } });
        return;
      }
      try {
        raw.run('INSERT INTO im_reports(user_id,session_id,type,describe,mobile,images,csr_id,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
          user.id, rSid, 'rating', '评分:' + rRating, '', '', rHist, 0, nowStr());
      } catch (e) {}
      sendJsonWs(conn, { a: 'rate_csr_service', data: { ok: 1, rating: rRating, session_id: rSid } });
      sendJsonWs(conn, { a: 'show_msg', type: 'success', msg: '感谢您的评价' });
      return;
    }
    if (c === 'Message' && a === 'selectCsrOrder') {
      const oid = Number(d.order_id || d.id) || 0;
      const order = raw.get('SELECT * FROM orders WHERE id=?', oid);
      if (!order) return;
      const isAdmin = Number(user.is_admin) === 1;
      if (!isAdmin && Number(order.user_id) !== Number(user.id) && Number(order.seller_user_id) !== Number(user.id)) return;
      let session = conn.activeSessionId ? getSession(conn.activeSessionId) : null;
      if (!session || !memberOf(session.id, user.id)) {
        if (isAdmin) {
          const adminSessions = raw.all("SELECT s.* FROM im_sessions s JOIN im_members m ON m.session_id=s.id WHERE m.user_id=? ORDER BY s.last_msg_at DESC, s.id DESC LIMIT 1", user.id);
          session = adminSessions[0] ? getSession(adminSessions[0].id) : null;
        } else {
          session = ensureServiceSession(user);
        }
      }
      if (!session) return;
      conn.activeSessionId = session.id;
      const stateMap = { '0': '待支付', '1': '待交付', '2': '待收货', '20': '进行中', '26': '待结算', '3': '已完成', '4': '已完成', '30': '已完成', '-1': '已取消', '6': '已取消', '50': '待号主确认', '52': '待号主确认' };
      const seller = order.seller_user_id ? getUser(order.seller_user_id) : null;
      const amount = (Number(order.pay_cents || 0) / 100).toFixed(2).replace(/\.00$/, '');
      const lines = [
        '【订单信息】',
        '订单号：' + (order.order_no || ''),
        '商品：' + (order.product_name || '账号租赁') + (order.game ? '（' + order.game + '）' : ''),
        '金额：¥' + amount,
        '状态：' + (stateMap[Number(order.state)] || '订单')
      ];
      if (seller) lines.push('卖家：' + (seller.nickname || seller.mobile || ('用户 ' + seller.id)));
      if (order.created_at) lines.push('下单时间：' + order.created_at);
      const row = insertMessage(session.id, user.id, 'default', lines.join('\n'));
      raw.run('UPDATE im_sessions SET last_msg_at=?, updated_at=? WHERE id=?', nowSec(), nowStr(), session.id);
      markRead(session.id, user.id);
      const fresh = getSession(session.id);
      for (const m of membersOf(session.id)) {
        const unread = unreadCount(session.id, m.user_id);
        sendToUser(m.user_id, {
          a: 'new_message',
          data: {
            sessionInfo: sessionInfo(fresh, m.user_id),
            messageData: messageRaw(row, m.user_id),
            unreadMessagesNumber: unread,
            unread: unread
          }
        });
      }
      sendToUser(user.id, { a: 'reload_session_list', data: {} });
      return;
    }
    if (c === 'User' && a === 'sessionOperation') {
      const action = String(d.action || '');
      if (action === 'session-info') {
        const sidInfo = Number(d.id || d.session_id || 0) || 0;
        const gsInfo = sidInfo ? getSession(sidInfo) : null;
        sendJsonWs(conn, { a: 'session_info', info: gsInfo && memberOf(gsInfo.id, user.id) ? sessionInfo(gsInfo, user.id) : null });
        return;
      }
      /* 兼容前端可能传 chat_id / session_id / order_id 的情况 */
      let sid = Number(d.id) || Number(d.session_id) || Number(d.chat_id) || 0;
      if ((!sid || !memberOf(sid, user.id)) && Number(d.chat_id)) sid = Number(d.chat_id);
      if ((!sid || !memberOf(sid, user.id)) && Number(d.order_id)) {
        const byOrder = raw.get("SELECT s.id FROM im_sessions s WHERE s.order_id=? ORDER BY s.id ASC LIMIT 1", Number(d.order_id));
        if (byOrder) sid = byOrder.id;
      }
      if (!sid && Number(d.order_no)) {
        const byNo = raw.get("SELECT s.id FROM im_sessions s WHERE s.order_no=? ORDER BY s.id ASC LIMIT 1", String(d.order_no));
        if (byNo) sid = byNo.id;
      }
      const wantRemove = /remove|delete|hide/i.test(action);
      if (sid && memberOf(sid, user.id) && wantRemove) {
        raw.run('UPDATE im_members SET hidden=1 WHERE session_id=? AND user_id=?', sid, user.id);
        console.log('[im] remove session sid=' + sid + ' user=' + user.id);
      } else {
        console.log('[im] remove skipped sid=' + sid + ' action=' + action + ' user=' + user.id + ' data=' + JSON.stringify(d).slice(0, 200));
      }
      sendJsonWs(conn, { a: 'session-operation-tips', data: { type: 'success', msg: '操作成功' } });
      sendJsonWs(conn, { a: 'reload_session_list', data: {} });
      return;
    }
    /* ---------- 会话/群资料 ---------- */
    if (c === 'User' && a === 'infoDetail') {
      const sid = Number(d.id) || 0;
      const ses = getSession(sid);
      if (ses && ses.type === 'group' && memberOf(sid, user.id)) {
        const mem = membersOf(sid);
        const lead = mem.find((x) => Number(x.is_admin) === 1) || mem[0] || {};
        sendJsonWs(conn, { a: 'info-detail', data: { type: 'group' }, info: { id: ses.id, type: 'group', chat_id: ses.id, nickname: groupDisplayName(ses), avatar: LOGO, user_count: mem.length, max_user_count: 500, bio: '', leader: { id: Number(lead.user_id) || 0, nickname: lead.nickname || '', avatar: lead.avatar || LOGO } } });
        return;
      }
      sendJsonWs(conn, { a: 'info-detail', data: { type: String(d.type || '') }, info: null });
      return;
    }
    /* ---------- 群聊 @：返回可 @ 的群成员（按关键字过滤） ---------- */
    if (c === 'Message' && a === 'groupChatAt') {
      const sid = Number(d.session_id) || 0;
      const kw = String(d.keywords || '').trim().toLowerCase();
      const gs = getSession(sid);
      try { globalThis.__imLastGroup = globalThis.__imLastGroup || {}; globalThis.__imLastGroup[user.id] = sid; } catch (e) {}
      const list = [];
      if (gs && memberOf(sid, user.id)) {
        for (const mm of membersOf(sid)) {
          const uid = Number(mm.user_id) || 0;
          if (!uid) continue;
          const nm = String(mm.nickname || ('用户' + uid));
          const mb = String((getUser(uid) || {}).mobile || '');
          if (kw && nm.toLowerCase().indexOf(kw) < 0 && mb.indexOf(kw) < 0) continue;
          list.push({ id: uid, nickname: nm, avatar: mm.avatar || LOGO, type: 'user', is_admin: Number(mm.is_admin) || 0 });
          if (list.length >= 300) break;
        }
      }
      try { require('fs').appendFileSync(require('path').join(__dirname, 'data', 'im_act.log'), new Date().toISOString() + ' groupChatAt sid=' + sid + ' gs=' + (!!gs) + ' member=' + !!memberOf(sid, user.id) + ' ret=' + list.length + '\n'); } catch (e) {}
      sendJsonWs(conn, { a: 'group_chat_at', data: { session_id: sid, keywords: String(d.keywords || '') }, group_member: list });
      return;
    }
    /* ---------- 群成员列表（群设置 / 成员管理） ---------- */
    if (c === 'Message' && a === 'groupChatMember') {
      const gmMethod = String(d.method || 'get-all');
      if (gmMethod === 'save-groupmember-nickname') {
        sendJsonWs(conn, { a: 'show_msg', type: 'success', msg: '群昵称已保存' });
        return;
      }
      const sid = Number(d.id || d.session_id) || 0;
      const gs = getSession(sid);
      const list = [];
      if (gs && memberOf(sid, user.id)) {
        for (const mm of membersOf(sid)) {
          const uid = Number(mm.user_id) || 0;
          if (!uid) continue;
          list.push({ id: uid, nickname: mm.nickname || ('用户' + uid), avatar: mm.avatar || LOGO, type: 'user', role: mm.role || 'member', is_admin: Number(mm.is_admin) || 0 });
          if (list.length >= 300) break;
        }
      }
      sendJsonWs(conn, { a: 'group_chat_member', group_member: list, group_member_total: list.length, info: null });
      return;
    }
    /* ---------- 0.071 聊天健壮性补全：前端所有动作必须有回包，避免界面永久 loading ---------- */
    if (c === 'User' && a === 'sessionOperation' && String(d.action || '') === 'session-info') {
      const sid0 = Number(d.id || d.session_id || 0) || 0;
      const gs0 = sid0 ? getSession(sid0) : null;
      sendJsonWs(conn, { a: 'session_info', info: gs0 && memberOf(gs0.id, user.id) ? sessionInfo(gs0, user.id) : null });
      return;
    }
    if (c === 'Message' && a === 'groupChatNotice') {
      const gid = Number(d.group_id || d.id || 0) || 0;
      const gs = gid ? getSession(gid) : null;
      const gm = gs ? memberOf(gs.id, user.id) : null;
      if (!gs || !gm) { sendJsonWs(conn, { a: 'group_chat_notice', list: [], isLeader: 0, type: 'error', msg: '群聊不存在或无权访问' }); return; }
      const method = String(d.method || 'list');
      const isLeader = Number(gm.role === 'owner' || gm.role === 'csr') ? 1 : 0;
      if (method !== 'list' && method !== 'get') {
        if (!isLeader) { sendJsonWs(conn, { a: 'group_chat_notice', list: [], isLeader: 0, type: 'error', msg: '仅群主可编辑公告' }); return; }
        const txt = String(d.notice || d.content || d.message || '').slice(0, 800);
        raw.run('UPDATE im_sessions SET notice=?, updated_at=? WHERE id=?', txt, nowStr(), gs.id);
        const r2 = insertMessage(gs.id, user.id, 'default', '【群公告】' + (txt || '（已清空）'));
        if (r2) { try { broadcastMessage(getSession(gs.id), r2, {}); } catch (e) {} }
        sendJsonWs(conn, { a: 'group_chat_notice', list: txt ? [{ id: 1, session_id: gs.id, content: txt, notice: txt, createtime: nowSec() }] : [], isLeader: 1, type: 'success', msg: '公告已更新' });
        return;
      }
      const noticeTxt = String(gs.notice || '');
      sendJsonWs(conn, { a: 'group_chat_notice', list: noticeTxt ? [{ id: 1, session_id: gs.id, content: noticeTxt, notice: noticeTxt, createtime: Number(gs.updated_at ? Date.parse(gs.updated_at) / 1000 : 0) || 0, nickname: '群公告' }] : [], isLeader, type: 'success', msg: '' });
      return;
    }
    if (c === 'Message' && a === 'groupChatNoticeOpt') {
      sendJsonWs(conn, { a: 'group_chat_notice_info', info: null, method: String(d.method || ''), type: 'success', msg: '已处理' });
      return;
    }
    if (c === 'Message' && a === 'receiptGroupChatNotice') {
      sendJsonWs(conn, { a: 'receipt_group_chat_notice', msg: '已读' });
      return;
    }
    if (c === 'ImBase' && a === 'changeStatus') {
      const st = Number(d.status) || 0;
      const stNames = { 0: '下线', 1: '在线', 2: '小休', 3: '离线' };
      sendJsonWs(conn, { a: 'change_status', status: st, status_chinese: stNames[st] || '未知' });
      return;
    }
    if (c === 'ImBase' && a === 'userAllFastReply') {
      sendJsonWs(conn, { a: 'user_all_fast_reply', list: [], categories: [] });
      return;
    }
    if (c === 'User' && a === 'sessionSetting') {
      const sid1 = Number(d.session_id || d.id || 0) || 0;
      const gs1 = sid1 ? getSession(sid1) : null;
      sendJsonWs(conn, { a: 'session-setting', info: gs1 && memberOf(gs1.id, user.id) ? sessionInfo(gs1, user.id) : null, type: 'success' });
      return;
    }
    if (c === 'Message' && a === 'loadKbs') {
      sendJsonWs(conn, { a: 'show_msg', msg: '', type: 'success', list: [] });
      return;
    }
    if (c === 'Message' && a === 'pendingCsrList') {
      sendJsonWs(conn, { a: 'csr_pending_list', list: [], count: 0 });
      return;
    }
    if (c === 'Message' && a === 'inputStatusNotice') {
      sendJsonWs(conn, { a: 'input_status', session_id: Number(d.session_id || d.id || 0) || 0, status: Number(d.status) || 0 });
      return;
    }
    if (c === 'Message' && a === 'forward') {
      const mid = Number(d.message_ids || d.message_id || d.id || 0) || 0;
      const targets = String(d.pickuser || '').split(',').map((x) => Number(x)).filter(Boolean);
      const src = mid ? raw.get('SELECT * FROM im_messages WHERE id=?', mid) : null;
      const sent = [];
      if (src && targets.length && memberOf(src.session_id, user.id)) {
        const content = decodeContent(src);
        for (const tid of targets) {
          const ts = getSession(tid);
          if (!ts || !memberOf(ts.id, user.id)) continue;
          const rr = insertMessage(ts.id, user.id, src.type || 'default', content);
          if (rr) { try { broadcastMessage(getSession(ts.id), rr, {}); } catch (e) {} sent.push(ts.id); }
        }
      }
      sendJsonWs(conn, { a: 'forward_message', session_ids: sent, message: src ? previewOf(src) : '', type: sent.length ? 'success' : 'error', msg: sent.length ? ('已转发到 ' + sent.length + ' 个会话') : '转发失败' });
      return;
    }
    if (c === 'Message' && a === 'createGroup') {
      const uids = String(d.pickuser || d.members || '').split(',').map((x) => Number(x)).filter(Boolean);
      const title = String(d.title || d.name || d.group_name || '群聊').slice(0, 40);
      const ns = createSessionRow({ type: 'group', kind: 'normal', title });
      addMember(ns.id, user.id, 'owner');
      let cnt = 0;
      for (const uid of uids) {
        if (!uid || Number(uid) === Number(user.id) || !getUser(uid)) continue;
        addMember(ns.id, uid, 'member'); cnt++;
      }
      const r3 = insertMessage(ns.id, user.id, 'default', '群聊「' + title + '」已创建');
      if (r3) { try { broadcastMessage(getSession(ns.id), r3, {}); } catch (e) {} }
      sendJsonWs(conn, { a: 'create_group', sessionInfo: sessionInfo(getSession(ns.id), user.id), type: 'success', msg: '群聊已创建' });
      return;
    }
    if (c === 'Message' && a === 'invitationGroupmember') {
      const gid2 = Number(d.id || d.group_id || 0) || 0;
      const gs2 = gid2 ? getSession(gid2) : null;
      let added = 0;
      if (gs2 && memberOf(gs2.id, user.id)) {
        const uids2 = String(d.pickuser || '').split(',').map((x) => Number(x)).filter(Boolean);
        for (const uid of uids2) { if (uid && getUser(uid)) { addMember(gs2.id, uid, 'member'); added++; } }
      }
      sendJsonWs(conn, { a: 'show_msg', session_id: gid2, type: added ? 'success' : 'error', msg: added ? ('已邀请 ' + added + ' 人加入群聊') : '邀请失败，请重试' });
      return;
    }
    if (c === 'User' && a === 'delContact') {
      const sid2 = Number(d.id || d.session_id || 0) || 0;
      if (sid2 && memberOf(sid2, user.id)) raw.run('UPDATE im_members SET hidden=1 WHERE session_id=? AND user_id=?', sid2, user.id);
      sendJsonWs(conn, { a: 'del-contact', type: 'success', msg: '已删除' });
      return;
    }
    if (c === 'User' && a === 'updateFriendInfo') {
      sendJsonWs(conn, { a: 'show_msg', type: 'success', msg: '已保存' });
      return;
    }
    if (c === 'Message' && a === 'messageOperation') {
      const mid = Number(d.id) || 0;
      const act = String(d.action || '');
      if (act === 'message-recall') {
        const r = recallMessage(mid, user);
        if (!r.ok) sendJsonWs(conn, { a: 'message_operation', method: 'show_msg', type: 'error', msg: r.msg || '撤回失败' });
        return;
      }
      if (act === 'message-copy' || act === 'message-quote') {
        const row = raw.get('SELECT * FROM im_messages WHERE id=?', mid);
        if (row && memberOf(row.session_id, user.id) && Number(row.recalled) !== 1) {
          let content = decodeContent(row);
          if (content && typeof content === 'object') content = content.text || content.url || '';
          sendJsonWs(conn, { a: 'message_operation', data: { action: act, id: mid, session_id: row.session_id }, messageInfo: { messageText: String(content == null ? '' : content) } });
        }
      }
      return;
    }
    if (c === 'User' && a === 'search') {
      const kw = String(d.keyword || '').trim().toLowerCase();
      /* 搜索包含已被移除的会话，输入订单编号也能找回 */
      const list = raw.all("SELECT s.* FROM im_members m JOIN im_sessions s ON s.id=m.session_id WHERE m.user_id=? ORDER BY s.last_msg_at DESC, s.id DESC LIMIT 200", user.id).map((s2) => sessionListItem(s2, user.id));
      const matched = kw ? list.filter((it) => {
        const info = it.sessionInfo || {};
        const name = String((info.pushUser && info.pushUser.nickname) || (info.sessionUser && info.sessionUser.nickname) || (info.groupChatInfo && info.groupChatInfo.nickname) || (info.orderGroup && info.orderGroup.order_no) || '').toLowerCase();
        const prev = String(it.lastMessage && it.lastMessage.last_message || '').toLowerCase();
        return name.includes(kw) || prev.includes(kw);
      }) : [];
      /* 手机号 / 用户ID / 登录名 搜索：自动建立私聊会话，直接出现在搜索结果里 */
      let hitCount = 0;
      let searchErr = '';
      if (kw) {
        try {
          const kwd = kw.replace(/[^\d]/g, '');
          const us = raw.all("SELECT id,nickname,avatar,mobile,username FROM users WHERE status='正常' AND id<>? LIMIT 800", user.id);
          for (const u2 of us) {
            const md = String(u2.mobile || '').replace(/[^\d]/g, '');
            const hit = (kwd.length >= 5 && md === kwd) || (String(u2.mobile || '') === kw) || (String(u2.username || '') === kw) || (String(u2.id) === kw);
            if (!hit) continue;
            hitCount++;
            try {
              const ses = ensureDirectSession(user, u2);
              const dup = matched.some((x) => Number((x.sessionInfo && x.sessionInfo.id) || x.id) === Number(ses.id));
              if (!dup) matched.unshift(sessionListItem(ses, user.id));
            } catch (e1) {}
            if (matched.length >= 30) break;
          }
        } catch (e2) { searchErr = String((e2 && e2.message) || e2); }
      }
      /* 订单群搜索：支持按订单号/群名查找，客服可跨会话检索 */
      if (kw) {
        try {
          const isStaff = Number(user.is_admin) === 1 || /管理员|客服/.test(String(user.role || ''));
          const like = '%' + kw + '%';
          const gs = isStaff
            ? raw.all("SELECT s.* FROM im_sessions s WHERE s.type='group' AND (LOWER(COALESCE(s.title,'')) LIKE ? OR LOWER(COALESCE(s.order_no,'')) LIKE ?) ORDER BY s.id DESC LIMIT 20", like, like)
            : raw.all("SELECT s.* FROM im_sessions s JOIN im_members m ON m.session_id=s.id AND m.user_id=? WHERE s.type='group' AND (LOWER(COALESCE(s.title,'')) LIKE ? OR LOWER(COALESCE(s.order_no,'')) LIKE ?) ORDER BY s.id DESC LIMIT 20", user.id, like, like);
          for (const g of gs) {
            if (!memberOf(g.id, user.id) && isStaff) addMember(g.id, user.id, 'csr');
            const dupG = matched.some((x) => Number((x.sessionInfo || {}).id) === Number(g.id));
            if (!dupG) matched.unshift(sessionListItem(g, user.id));
          }
        } catch (e4) {}
      }
      try {
        require('fs').appendFileSync(require('path').join(__dirname, 'data', 'im_act.log'), new Date().toISOString() + ' search kw=' + kw + ' hit=' + hitCount + ' ret=' + matched.length + ' err=' + searchErr + '\n');
      } catch (e3) {}
      /* 信封结构与 load_session_list 一致：data.data 放类型标记，data 根放结果字段 */
      sendJsonWs(conn, { a: 'user_search', data: { type: 'all' }, lately_session: matched, group_chat: [] });
      return;
    }

    /* ---------- 通讯录搜索：订单群（编号/标题）+ 用户，含已被移除的会话 ---------- */
    if (c === 'User' && a === 'searchNewContact') {
      const kw = String(d.keyword || '').trim();
      const type = String(d.type || 'friends').toLowerCase();
      const kwl = kw.toLowerCase();
      const res = [];
      if (kw) {
        const gses = raw.all("SELECT DISTINCT s.* FROM im_sessions s JOIN im_members m ON m.session_id=s.id AND m.user_id=? WHERE s.type='group' ORDER BY s.last_msg_at DESC, s.id DESC", user.id);
        for (const ses of gses) {
          const name = String(ses.title || '').toLowerCase();
          const no = String(ses.order_no || '').toLowerCase();
          if (!name.includes(kwl) && !no.includes(kwl)) continue;
          const members = membersOf(ses.id);
          const isOrder = ses.order_id && ['product', 'order'].includes(ses.kind);
          res.push({ id: ses.id, nickname: groupDisplayName(ses), avatar: LOGO, type: 'group', user_count: Math.max(2, members.length), max_user_count: Math.max(2, members.length), bio: isOrder ? ('订单编号 ' + (ses.order_no || '')) : '', is_group_user: 1 });
          if (res.length >= 20) break;
        }
        if (type.indexOf('group') < 0) {
          const us = raw.all("SELECT id,nickname,avatar,mobile,username FROM users WHERE status='正常' AND id<>? LIMIT 1000", user.id);
          for (const u2 of us) {
            const kwd = kw.replace(/[^\d]/g, '');
            const md = String(u2.mobile || '').replace(/[^\d]/g, '');
            const hit = (kwd.length >= 5 && md === kwd) || (String(u2.mobile || '') === kw) || (String(u2.username || '') === kw) || (String(u2.id) === kw) || String(u2.nickname || '').toLowerCase().includes(kwl);
            if (!hit) continue;
            res.push({ id: u2.id, nickname: u2.nickname || '用户', avatar: u2.avatar || LOGO, type: 'user', bio: '', is_friend: 1 });
            if (res.length >= 40) break;
          }
        }
      }
      sendJsonWs(conn, { a: 'search_new_contact', res: res });
      return;
    }
    /* ---------- 通讯录：好友 / 群聊列表 ---------- */
    if (c === 'User' && a === 'loadContact') {
      const method = String(d.method || 'get');
      const items = [];
      if (method === 'all-group-chat') {
        const gs = raw.all("SELECT s.* FROM im_members m JOIN im_sessions s ON s.id=m.session_id WHERE m.user_id=? AND s.type='group' ORDER BY COALESCE(s.last_msg_at,'') DESC, s.id DESC LIMIT 300", user.id);
        for (const ses of gs) items.push({ id: ses.id, nickname: groupDisplayName(ses), avatar: LOGO, type: 'group', user_count: Math.max(2, membersOf(ses.id).length), is_group_user: 1, bio: '' });
      } else {
        const ds = raw.all("SELECT s.* FROM im_members m JOIN im_sessions s ON s.id=m.session_id WHERE m.user_id=? AND s.type='single' AND s.kind IN ('direct','service') ORDER BY COALESCE(s.last_msg_at,'') DESC, s.id DESC LIMIT 300", user.id);
        for (const ses of ds) {
          const other = membersOf(ses.id).find((x) => Number(x.user_id) !== Number(user.id));
          if (!other) continue;
          const ou = getUser(Number(other.user_id));
          if (!ou) continue;
          items.push({ id: ou.id, friend_id: ou.id, nickname: ou.nickname || ('用户' + String(ou.mobile || '').slice(-4)), avatar: ou.avatar || LOGO, type: 'user', is_friend: 1, bio: '' });
        }
      }
      if (method !== 'all-group-chat' && (Number(user.is_admin) === 1 || /管理员|客服/.test(String(user.role || '')))) {
        const have = new Set(items.map((it) => Number(it.id)));
        const us = raw.all("SELECT id,nickname,avatar,mobile FROM users WHERE status='正常' AND id<>? ORDER BY id DESC LIMIT 200", user.id);
        for (const u3 of us) {
          if (have.has(Number(u3.id))) continue;
          items.push({ id: u3.id, friend_id: u3.id, nickname: u3.nickname || ('用户' + String(u3.mobile || '').slice(-4)), avatar: u3.avatar || LOGO, type: 'user', is_friend: 1, bio: '' });
        }
      }
      sendJsonWs(conn, { a: 'load_contact', res: { initialPinyinArr: { '#': items } }, data: { method: method } });
      return;
    }
    /* ---------- 通讯录：添加好友（手机号搜索后可直接添加） ---------- */
    if (c === 'User' && a === 'createNewContact') {
      const uid = Number(d.id) || 0;
      const target = uid ? getUser(uid) : null;
      if (!target) { sendJsonWs(conn, { a: 'new_friends_option', msg: '用户不存在', type: 'error' }); return; }
      if (Number(target.id) === Number(user.id)) { sendJsonWs(conn, { a: 'new_friends_option', msg: '不能添加自己为好友', type: 'error' }); return; }
      ensureDirectSession(user, target);
      sendJsonWs(conn, { a: 'create_new_contact', info: { id: target.id, nickname: target.nickname || ('用户' + String(target.mobile || '').slice(-4)), avatar: target.avatar || LOGO, type: 'user', is_friend: 1, bio: '' }, data: { type: 'friends', method: 'post' }, group: [] });
      try { sendToUser(Number(target.id), { a: 'reload_session_list', data: {} }); } catch (e) {}
      try { sendToUser(Number(user.id), { a: 'reload_session_list', data: {} }); } catch (e) {}
      return;
    }
    /* ---------- 通讯录：好友申请处理 ---------- */
    if (c === 'User' && a === 'newFriendsOption') {
      sendJsonWs(conn, { a: 'new_friends_option', msg: '已处理', type: 'success', session_id: Number(d.session_id) || 0 });
      return;
    }
  }

  /* ---------- 消息撤回：仅客服（管理员）可撤回他人消息，普通用户只能撤回自己的消息 ---------- */
  function recallMessage(messageId, actor) {
    const mid = Number(messageId) || 0;
    const row = raw.get('SELECT * FROM im_messages WHERE id=?', mid);
    if (!row) return { ok: false, msg: '消息不存在' };
    if (!actor) return { ok: false, msg: '请先登录' };
    const isAdmin = Number(actor.is_admin) === 1;
    const isOwn = Number(row.sender_id) === Number(actor.id);
    if (!isAdmin && !isOwn) return { ok: false, msg: '只有客服（管理员）可以撤回他人消息' };
    const s = getSession(row.session_id);
    if (!s) return { ok: false, msg: '会话不存在' };
    if (!isAdmin && !memberOf(s.id, actor.id)) return { ok: false, msg: '无权操作该消息' };
    if (Number(row.recalled) === 1) return { ok: true, row, already: true, text: String(row.recall_text || '客服撤回了一条消息') };
    const text = isAdmin ? '客服撤回了一条消息' : '对方撤回了一条消息';
    raw.run('UPDATE im_messages SET recalled=1, recall_text=? WHERE id=?', text, row.id);
    const last = lastMessageRow(s.id);
    const isLast = last && Number(last.id) === Number(row.id);
    if (isLast) raw.run('UPDATE im_sessions SET last_msg=? WHERE id=?', text, s.id);
    const fresh = getSession(s.id);
    const preview = isLast ? text : previewOf(last);
    const payload = {
      a: 'message_operation',
      data: { action: 'message-recall', id: row.id, session_id: s.id, related_ids: [], operator_id: actor.id },
      messageInfo: {
        recall_text: text,
        message: { message: text, recall: 1 },
        last_message: preview || text,
        last_time: Number(fresh.last_msg_at) || nowSec()
      }
    };
    const notifyIds = new Set(membersOf(s.id).map((m) => Number(m.user_id)));
    notifyIds.add(Number(actor.id));
    for (const uid of notifyIds) sendToUser(uid, payload);
    const updated = raw.get('SELECT * FROM im_messages WHERE id=?', row.id);
    return { ok: true, row: updated, text };
  }
  function adminRecallMessage(messageId) {
    const admin = adminRow();
    if (!admin) return { ok: false, msg: '管理员账号不存在' };
    const r = recallMessage(messageId, admin);
    if (!r.ok) return r;
    return { ok: true, message: adminMessageMap(r.row) };
  }

  /* ---------- 客服工作台（管理后台） ---------- */
  function sessionTitleOf(session, members) {
    if (session.type === 'group') return groupDisplayName(session);
    const admin = adminRow() || {};
    const other = members.find((m) => Number(m.is_admin) !== 1 && Number(m.user_id) !== Number(admin.id)) || members.find((m) => Number(m.is_admin) !== 1) || members.find((m) => Number(m.user_id) !== Number(admin.id)) || members[0] || {};
    const label = session.kind === 'service' ? CSR_NAME + ' 会话' : '私聊';
    return label + ' · ' + (other.nickname || ('用户 ' + (other.user_id || '')));
  }
  function adminUnread(sessionId) {
    const admin = adminRow();
    if (!admin) return 0;
    const r = raw.get('SELECT last_id FROM im_admin_read WHERE session_id=?', sessionId);
    const lastId = Number(r && r.last_id) || 0;
    const c = raw.get('SELECT COUNT(*) AS c FROM im_messages WHERE session_id=? AND id>? AND sender_id<>?', sessionId, lastId, admin.id);
    return Number(c && c.c) || 0;
  }
  function adminChatSessions() {
    const admin = adminRow() || {};
    const sessions = raw.all("SELECT * FROM im_sessions WHERE kind IN ('service','order') OR type='group' ORDER BY last_msg_at DESC, id DESC LIMIT 200");
    return sessions.map((s) => {
      const members = membersOf(s.id);
      const last = lastMessageRow(s.id);
      return {
        id: s.id,
        kind: s.kind,
        type: s.type,
        title: sessionTitleOf(s, members),
        order_no: s.order_no || '',
        members: members.filter((m) => Number(m.user_id) !== Number(admin.id)).map((m) => ({ id: m.user_id, nickname: m.nickname || ('用户 ' + m.user_id), role: m.role })),
        last_message: last ? previewOf(last) : '',
        last_time: Number(s.last_msg_at) || 0,
        last_time_text: last ? last.created_at : '',
        unread: adminUnread(s.id)
      };
    });
  }
  function adminChatSession(sessionId) {
    const s = getSession(sessionId);
    if (!s) return null;
    const members = membersOf(s.id);
    return { id: s.id, kind: s.kind, type: s.type, title: sessionTitleOf(s, members), order_no: s.order_no || '', members: members.map((m) => ({ id: m.user_id, nickname: m.nickname || ('用户 ' + m.user_id), role: m.role, is_admin: Number(m.is_admin) === 1 })) };
  }
  function adminMessageMap(row) {
    const admin = adminRow() || {};
    const sender = getUser(row.sender_id) || admin;
    const isAdmin = Number(row.sender_id) === Number(admin.id) || Number(sender.is_admin) === 1;
    const recalled = Number(row.recalled) === 1;
    let content = recalled ? String(row.recall_text || '客服撤回了一条消息') : decodeContent(row);
    if (!recalled && content && typeof content === 'object') content = content.text || content.url || JSON.stringify(content);
    return {
      id: row.id,
      sender_id: row.sender_id,
      sender_name: isAdmin ? CSR_NAME : (sender.nickname || ('用户 ' + row.sender_id)),
      is_admin: isAdmin ? 1 : 0,
      type: row.type || 'default',
      content: String(content == null ? '' : content),
      recalled: recalled ? 1 : 0,
      created_at: row.created_at || '',
      created_ts: Number(row.created_ts) || 0
    };
  }
  function adminChatMessages(sessionId, afterId) {
    const s = getSession(sessionId);
    if (!s) return [];
    const after = Number(afterId) || 0;
    let rows;
    if (after > 0) rows = raw.all('SELECT * FROM im_messages WHERE session_id=? AND id>? ORDER BY id ASC LIMIT 100', sessionId, after);
    else rows = raw.all('SELECT * FROM (SELECT * FROM im_messages WHERE session_id=? ORDER BY id DESC LIMIT 100) ORDER BY id ASC', sessionId);
    const mx = raw.get('SELECT MAX(id) AS mx FROM im_messages WHERE session_id=?', sessionId);
    raw.run('INSERT INTO im_admin_read(session_id,last_id) VALUES(?,?) ON CONFLICT(session_id) DO UPDATE SET last_id=excluded.last_id', sessionId, Number(mx && mx.mx) || 0);
    return rows.map(adminMessageMap);
  }
  function adminChatSend(sessionId, text) {
    const admin = adminRow();
    if (!admin) return { ok: false, msg: '管理员账号不存在' };
    const s = getSession(sessionId);
    if (!s) return { ok: false, msg: '会话不存在' };
    const content = String(text == null ? '' : text).trim();
    if (!content) return { ok: false, msg: '请输入回复内容' };
    if (content.length > 1000) return { ok: false, msg: '回复内容最长 1000 字' };
    const row = insertMessage(sessionId, admin.id, 'default', content);
    raw.run('INSERT INTO im_admin_read(session_id,last_id) VALUES(?,?) ON CONFLICT(session_id) DO UPDATE SET last_id=excluded.last_id', sessionId, row.id);
    const members = membersOf(sessionId);
    for (const m of members) {
      if (Number(m.user_id) === Number(admin.id)) continue;
      const unread = unreadCount(sessionId, m.user_id);
      sendToUser(m.user_id, {
        a: 'new_message',
        data: { sessionInfo: sessionInfo(getSession(sessionId), m.user_id), messageData: messageRaw(row, m.user_id), unreadMessagesNumber: unread, unread }
      });
    }
    return { ok: true, message: adminMessageMap(row) };
  }

  /* ---------- HTTP 初始化接口 ---------- */
  function originOf(req) {
    const proto = String((req.headers && req.headers['x-forwarded-proto']) || 'http').split(',')[0].trim() || 'http';
    const host = String((req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || 'dlwl.zlczg.com').split(',')[0].trim();
    return proto + '://' + host;
  }
  function handleHttp(pathname, search, req) {
    const api = pathname.replace(/^\/offline-mock/, '').replace(/^\/api/, '');
    const q = new URLSearchParams(search || '');
    if (api === '/addons/fastim/index/initialize') {
      const tok = String(q.get('token') || '').trim();
      const user = tok ? store.userByToken(tok) : null;
      if (!user) return { code: 401, msg: '请先登录后再使用在线客服', time: String(nowSec()), data: null };
      if (user.status === '禁用') return { code: 403, msg: '账号已被禁用，无法使用聊天功能', time: String(nowSec()), data: null };
      const origin = originOf(req);
      const hash = crypto.createHash('sha1').update(tok + ':im').digest('hex').slice(0, 16);
      const avatar = user.avatar ? (/^https?:\/\//i.test(user.avatar) ? user.avatar : origin + (String(user.avatar).startsWith('/') ? '' : '/') + user.avatar) : origin + LOGO;
      const isAdmin = Number(user.is_admin) === 1;
      return {
        code: 1,
        msg: '',
        time: String(nowSec()),
        data: {
          tokens: { im_tourists_token: 'imt_' + user.id + '_' + hash, auth_token: 'ima_' + user.id + '_' + hash, token: tok },
          config: {
            websocket_port: 443,
            wss_switch: 1,
            __CDN__: origin,
            h5_url: origin,
            upload: { uploadurl: origin + '/offline-mock/addons/fastim/index/upload', multipart: {} }
          },
          userinfo: {
            id: user.id,
            nickname: user.nickname || '用户',
            avatar,
            type: isAdmin ? 'csr' : 'user',
            identity: 'u' + user.id,
            auth_token: 'ima_' + user.id + '_' + hash
          }
        }
      };
    }
    if (api === '/addons/fastim/index/getEmoji') return { code: 1, msg: '', time: String(nowSec()), data: { emoji: [] } };
    if (api === '/addons/fastim/index/getConfigItemData') return { code: 1, msg: '', time: String(nowSec()), data: { imConfigGroup: [] } };
    return { code: 0, msg: '接口不存在', time: String(nowSec()), data: null };
  }

  /* ---------- WebSocket 实现（RFC6455） ---------- */
  function wsAccept(key) { return crypto.createHash('sha1').update(String(key || '') + WS_GUID).digest('base64'); }
  function encodeFrame(payload, opcode) {
    const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload || ''), 'utf8');
    const len = buf.length;
    let head;
    if (len < 126) { head = Buffer.alloc(2); head[1] = len; }
    else if (len < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(len, 2); }
    else { head = Buffer.alloc(10); head[1] = 127; head.writeUInt32BE(0, 2); head.writeUInt32BE(len, 6); }
    head[0] = 0x80 | (opcode || 1);
    return Buffer.concat([head, buf]);
  }
  /* 统一回包信封：前端只从 data 内读取结果字段（D=A.data），
     历史回包把 lately_session/res/sessionInfo 等放在消息顶层导致前端读不到，
     此处把所有顶层业务字段复制进 data，保证兼容。 */
  function normalizeOutbound(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;
    const d = obj.data;
    if (Array.isArray(d)) return obj;
    if (d !== undefined && d !== null && typeof d !== 'object') return obj;
    const merged = (d && typeof d === 'object') ? { ...d } : {};
    for (const k of Object.keys(obj)) {
      if (k === 'a' || k === 'c' || k === 'event' || k === 'data') continue;
      if (!(k in merged)) merged[k] = obj[k];
    }
    return Object.assign({}, obj, { data: merged });
  }
  function sendJsonWs(conn, obj) {
    if (!conn || !conn.socket || conn.socket.destroyed) return;
    try { conn.socket.write(encodeFrame(JSON.stringify(normalizeOutbound(obj)), 1)); } catch (e) {}
  }
  function cleanupConn(conn) {
    if (conn.cleaned) return;
    conn.cleaned = true;
    if (conn.userId) unregisterConn(conn);
    try { conn.socket.destroy(); } catch (e) {}
  }
  function attachSocket(conn) {
    const socket = conn.socket;
    socket.on('data', (chunk) => {
      conn.buf = conn.buf && conn.buf.length ? Buffer.concat([conn.buf, chunk]) : chunk;
      for (;;) {
        if (!conn.buf || conn.buf.length < 2) break;
        const b0 = conn.buf[0], b1 = conn.buf[1];
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7f;
        let offset = 2;
        if (len === 126) { if (conn.buf.length < 4) break; len = conn.buf.readUInt16BE(2); offset = 4; }
        else if (len === 127) { if (conn.buf.length < 10) break; const hi = conn.buf.readUInt32BE(2); const lo = conn.buf.readUInt32BE(6); len = hi * 4294967296 + lo; offset = 10; }
        let maskKey = null;
        if (masked) { if (conn.buf.length < offset + 4) break; maskKey = conn.buf.slice(offset, offset + 4); offset += 4; }
        if (conn.buf.length < offset + len) break;
        const payload = Buffer.from(conn.buf.slice(offset, offset + len));
        if (maskKey) { for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i % 4]; }
        conn.buf = conn.buf.slice(offset + len);
        if (opcode === 8) { try { socket.write(encodeFrame(Buffer.alloc(0), 8)); } catch (e) {} cleanupConn(conn); return; }
        if (opcode === 9) { try { socket.write(encodeFrame(payload, 10)); } catch (e) {} continue; }
        if (opcode === 10) continue;
        if (opcode === 1 || opcode === 2) {
          let msg = null;
          try { msg = JSON.parse(payload.toString('utf8')); } catch (e) { continue; }
          if (msg) safeHandle(conn, msg);
        }
      }
    });
    socket.on('close', () => cleanupConn(conn));
    socket.on('error', () => cleanupConn(conn));
  }
  function handleUpgrade(req, socket) {
    const key = req.headers && req.headers['sec-websocket-key'];
    if (!key) { try { socket.destroy(); } catch (e) {} return; }
    try {
      socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + wsAccept(key) + '\r\n\r\n');
      socket.setNoDelay(true);
    } catch (e) { return; }
    const conn = { socket, userId: 0, user: null, buf: null, cleaned: false };
    attachSocket(conn);
  }

  return {
    handleUpgrade,
    handleHttp,
    adminChatSessions,
    adminChatSession,
    adminChatMessages,
    adminChatSend,
    adminRecallMessage,
    ensureServiceSession,
    ensureOrderGroup,
    ensureProductGroupById,
    ensureOrderGroupById,
    ensureHandoverGroup,
    ensureDirectSession,
    notifySessionList: function (uid) { sendToUser(Number(uid) || 0, { a: 'reload_session_list', data: {} }); },
    syncHandoverTitleByOrder,
    handoverOrderInfo,
    resolveGroupOrder,
    backfillGroupOrders,
    autoLinkOrder,
    dissolveSession: function (sessionId) {
      const sid = Number(sessionId) || 0;
      const ss = getSession(sid);
      if (!ss) return { ok: false, msg: '会话不存在' };
      const ms = membersOf(sid);
      raw.run('DELETE FROM im_members WHERE session_id=?', sid);
      raw.run('DELETE FROM im_messages WHERE session_id=?', sid);
      raw.run('DELETE FROM im_sessions WHERE id=?', sid);
      for (const m of ms) { try { sendToUser(m.user_id, { a: 'reload_session_list', data: {} }); } catch (e) {} }
      return { ok: true };
    },
    adminComplaints: function (opts) {
      opts = opts || {};
      const stRaw = opts.status;
      const page = Math.max(1, Number(opts.page) || 1);
      const ps = Math.min(100, Math.max(1, Number(opts.pageSize) || 20));
      const q = String(opts.q || '').trim();
      const where = [];
      const args = [];
      if (stRaw !== undefined && stRaw !== null && String(stRaw) !== '') {
        where.push('status=?');
        args.push(Number(stRaw) || 0);
      }
      if (q) {
        where.push('(describe LIKE ? OR mobile LIKE ? OR CAST(user_id AS TEXT)=?)');
        args.push('%' + q + '%', '%' + q + '%', q);
      }
      const w = where.length ? (' WHERE ' + where.join(' AND ')) : '';
      const totalRow = raw.get('SELECT COUNT(*) AS c FROM im_reports' + w, ...args);
      const total = Number(totalRow && totalRow.c) || 0;
      const rows = raw.all('SELECT * FROM im_reports' + w + ' ORDER BY id DESC LIMIT ? OFFSET ?', ...args, ps, (page - 1) * ps);
      const list = rows.map(function (r) {
        const u = getUser(Number(r.user_id) || 0) || {};
        return {
          id: r.id, user_id: r.user_id, session_id: r.session_id, type: r.type,
          describe: r.describe, mobile: r.mobile, images: r.images,
          status: r.status, created_at: r.created_at,
          nickname: u.nickname || '', user_phone: u.mobile || u.phone || ''
        };
      });
      return { total: total, page: page, pageSize: ps, list: list };
    },
    adminComplaintHandle: function (id, status) {
      const rid = Number(id) || 0;
      if (!rid) return { ok: false, msg: '参数错误' };
      const st = [0, 1, 2].indexOf(Number(status)) >= 0 ? Number(status) : 1;
      raw.run('UPDATE im_reports SET status=? WHERE id=?', st, rid);
      return { ok: true, status: st };
    },
    sendCustomMessage: function (sessionId, senderId, type, message) {
      const ss = getSession(Number(sessionId) || 0);
      if (!ss) return null;
      const row = insertMessage(ss.id, Number(senderId) || 0, type || 'default', message);
      if (row) { try { broadcastMessage(ss, row); } catch (e) {} }
      return row;
    }
  };
}

module.exports = { createImHub };
