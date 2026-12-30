/* IM 搜索补丁 v8：搜索结果真正内嵌聊天左栏列表（无浮层、无外框） */
(function () {
  if (window.__imSearchFix === 9) return;
  window.__imSearchFix = 9;

  function report(tag, payload) {
    try {
      fetch('/api/xilumarket.order/flow_probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag: tag, ua: location.host, t: Date.now(), p: payload })
      });
    } catch (e) {}
  }

  var OrigWS = window.WebSocket;
  if (!OrigWS) return;
  var WSREF = null;
  var lastSig = '';
  var lastAt = 0;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function wsSend(c, a, data) {
    try { if (WSREF && WSREF.readyState === 1) WSREF.send(JSON.stringify({ c: c, a: a, data: data || {} })); } catch (e) {}
  }

  function visible(el) {
    var r = el.getBoundingClientRect();
    if (r.width < 40 || r.height < 14) return false;
    var st = window.getComputedStyle(el);
    return !(st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0);
  }

  function findInput() {
    var sels = [
      'input[placeholder*="搜索会话"]',
      'input[placeholder*="其实很简单"]',
      '[class*="native-im"] input[type="search"]',
      '[class*="native-im"] input[placeholder*="搜索"]'
    ];
    for (var i = 0; i < sels.length; i++) {
      var els = document.querySelectorAll(sels[i]);
      for (var j = 0; j < els.length; j++) if (visible(els[j])) return els[j];
    }
    var all = document.querySelectorAll('input[type="search"], input[placeholder*="搜索"]');
    var best = null, bestRight = -1;
    for (var k = 0; k < all.length; k++) {
      if (!visible(all[k])) continue;
      var r2 = all[k].getBoundingClientRect();
      if (r2.right > bestRight) { bestRight = r2.right; best = all[k]; }
    }
    return best;
  }

  function submitSearch(kw) {
    var v = String(kw || '').trim();
    if (!v) return;
    var now = Date.now();
    if (v === lastSig && now - lastAt < 400) return;
    lastSig = v;
    lastAt = now;
    wsSend('User', 'search', { keyword: v, method: 'lately-session|group-chat', type: 'all' });
    report('fix_send_search', { kw: v });
  }

  function hideNativeNoise() {
    try {
      var nodes = document.querySelectorAll('div,span,p');
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (el.children.length) continue;
        var t = (el.textContent || '').trim();
        if (t === '正在搜索...' || t === '正在搜索…' || t === '正在搜索' || t === '没有搜索结果~' || t === '没有搜索结果') {
          el.style.display = 'none';
        }
      }
    } catch (e) {}
  }

  function pickList(d) {
    var out = [];
    var data = (d && d.data) || {};
    var ls = data.lately_session || d.lately_session || [];
    var res = data.res || d.res || [];
    if (Array.isArray(ls)) {
      ls.forEach(function (it) {
        var si = (it && (it.sessionInfo || it.info)) || it || {};
        var isGroup = si.type === 'group';
        var p = si.pushUser || si.sessionUser || si.user || si.groupChatInfo || {};
        var uid = isGroup ? 0 : (Number(p.id) || 0);
        var sid = Number(si.id) || 0;
        if (!uid && !sid) return;
        var desc;
        if (isGroup) {
          var on = (si.orderGroup && si.orderGroup.order_no) || '';
          desc = '群聊 · ' + (on ? '订单 ' + on : '会话 ' + sid);
        } else {
          desc = '会话 ' + (sid || '-') + (uid ? ' · 用户ID ' + uid : '');
        }
        out.push({ uid: uid, sid: sid, nick: p.nickname || si.nickname || ('会话' + sid), avatar: p.avatar || si.avatar || '', desc: desc, isGroup: isGroup });
      });
    }
    if (Array.isArray(res)) {
      res.forEach(function (r) {
        var uid = Number(r.id) || 0;
        if (!uid) return;
        out.push({ uid: uid, sid: 0, nick: r.nickname || ('用户' + uid), avatar: r.avatar || '', desc: (r.type === 'group' ? '群聊 · ' : '用户ID ') + uid + (r.bio ? ' · ' + r.bio : ''), isGroup: r.type === 'group' });
      });
    }
    return out;
  }

  function ensureStyle() {
    if (document.getElementById('__im_srch_style')) return;
    var st = document.createElement('style');
    st.id = '__im_srch_style';
    st.textContent = '#__im_srch_panel{scrollbar-width:none;-ms-overflow-style:none}#__im_srch_panel::-webkit-scrollbar{display:none;width:0;height:0}';
    document.head.appendChild(st);
  }

  function ensurePanel() {
    ensureStyle();
    var p = document.getElementById('__im_srch_panel');
    if (p) return p;
    p = document.createElement('div');
    p.id = '__im_srch_panel';
    p.style.cssText = 'display:none;background:#fff;overflow:auto;max-height:62vh;font:14px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:#222';
    p.innerHTML = '<div id="__im_srch_head" style="padding:8px 12px 4px;font-size:12px;color:#9aa3af">搜索结果</div><div id="__im_srch_list"></div>';
    document.body.appendChild(p);
    return p;
  }

  function floatPlace(p) {
    var inp = findInput();
    var vw = window.innerWidth || document.documentElement.clientWidth;
    if (!inp) { p.style.left = '12px'; p.style.top = '80px'; p.style.width = '300px'; return; }
    var r = inp.getBoundingClientRect();
    var wrap = inp.parentElement;
    var wr = wrap ? wrap.getBoundingClientRect() : r;
    var baseW = (wr.width && wr.width > 120) ? wr.width : (r.width + 48);
    var w = Math.max(180, Math.min(baseW, Math.min(vw - 24, 420)));
    var left = Math.max(4, Math.min(wr.left !== undefined ? wr.left : r.left, vw - w - 4));
    p.style.left = Math.round(left) + 'px';
    p.style.top = Math.round(r.bottom + 6) + 'px';
    p.style.width = Math.round(w) + 'px';
  }

  function mount(p) {
    var inp = findInput();
    var wrap = inp && inp.parentElement;
    var holder = wrap && wrap.parentElement;
    if (holder && wrap) {
      try {
        if (p.parentNode !== holder) holder.insertBefore(p, wrap.nextSibling);
        var r = p.getBoundingClientRect();
        if (r.width >= 80 && r.height >= 24) {
          p.style.position = 'static';
          p.style.left = '';
          p.style.top = '';
          p.style.width = '100%';
          p.style.boxSizing = 'border-box';
          p.style.borderRadius = '0';
          p.style.boxShadow = 'none';
          p.style.border = '0';
          p.style.margin = '0';
          return;
        }
      } catch (e) {}
    }
    /* 兜底：真实内嵌不可用时，退回贴靠左栏的浮层，保证一定可见 */
    if (p.parentNode !== document.body) document.body.appendChild(p);
    p.style.position = 'fixed';
    p.style.boxSizing = 'border-box';
    p.style.border = '1px solid #e8ebf0';
    p.style.borderRadius = '10px';
    p.style.boxShadow = '0 8px 24px rgba(0,0,0,.12)';
    p.style.margin = '0';
    p.style.zIndex = '2147483000';
    floatPlace(p);
  }

  function render(items, emptyText) {
    hideNativeNoise();
    var p = ensurePanel();
    var list = p.querySelector('#__im_srch_list');
    if (!items.length) {
      list.innerHTML = '<div style="padding:18px 12px;color:#999;text-align:center;font-size:13px">' + esc(emptyText || '未找到相关用户') + '</div>';
    } else {
      var html = '';
      items.forEach(function (it, i) {
        var initial = esc(String(it.nick || '?').slice(0, 1));
        html += '<div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:1px solid #f5f5f5">'
          + (it.avatar ? '<img src="' + esc(it.avatar) + '" style="width:38px;height:38px;border-radius:50%;object-fit:cover;background:#eee;flex:none">' : '<div style="width:38px;height:38px;border-radius:50%;background:#e8eefc;color:#3b6ef6;display:flex;align-items:center;justify-content:center;flex:none;font-weight:600">' + initial + '</div>')
          + '<div style="flex:1;min-width:0">'
          + '<div style="font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(it.nick) + '</div>'
          + '<div style="color:#9aa3af;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(it.desc) + '</div>'
          + '</div>'
          + '<button data-i="' + i + '" data-act="open" style="flex:none;border:0;background:#3b6ef6;color:#fff;border-radius:6px;padding:5px 10px;font-size:12px;cursor:pointer">打开</button>'
          + (it.isGroup ? '' : '<button data-i="' + i + '" data-act="add" style="flex:none;border:1px solid #dfe3ea;background:#fff;color:#444;border-radius:6px;padding:5px 8px;font-size:12px;cursor:pointer">加好友</button>')
          + '</div>';
      });
      list.innerHTML = html;
      Array.prototype.forEach.call(list.querySelectorAll('button[data-act]'), function (btn) {
        btn.onclick = function () {
          var it = items[Number(btn.getAttribute('data-i'))] || {};
          if (btn.getAttribute('data-act') === 'open') {
            wsSend('Message', 'openSession', { id: it.sid || it.uid, type: it.isGroup ? 'group' : 'user' });
            report('fix_open', { sid: it.sid, uid: it.uid, g: it.isGroup ? 1 : 0 });
            p.style.display = 'none';
          } else {
            wsSend('User', 'createNewContact', { id: it.uid });
            btn.textContent = '已添加';
            btn.disabled = true;
            report('fix_add', { uid: it.uid });
          }
        };
      });
    }
    p.style.display = 'block';
    mount(p);
    hideNativeNoise();
    report('fix_render', { n: items.length, pos: p.style.position, w: p.style.width, left: p.style.left });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    var el = e.target;
    if (!el || el.tagName !== 'INPUT') return;
    var ph = String(el.getAttribute('placeholder') || '');
    if (ph.indexOf('搜索') < 0) return;
    submitSearch(el.value);
  }, true);

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || t.tagName !== 'BUTTON') return;
    if (String(t.textContent || '').trim() !== '搜索') return;
    var inp = findInput();
    if (inp) submitSearch(inp.value);
  }, true);

  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || el.tagName !== 'INPUT') return;
    if (String(el.value || '').trim() !== '') return;
    var p = document.getElementById('__im_srch_panel');
    if (p) p.style.display = 'none';
  }, true);

  var reTimer = null;
  function onViewportChange() {
    if (reTimer) return;
    reTimer = setTimeout(function () {
      reTimer = null;
      var p = document.getElementById('__im_srch_panel');
      if (p && p.style.display === 'block') mount(p);
    }, 150);
  }
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('scroll', onViewportChange, true);

  function hook(ws) {
    WSREF = ws;
    try {
      ws.addEventListener('message', function (ev) {
        var d = null;
        try { d = JSON.parse(ev.data); } catch (e) { return; }
        var a = d && (d.a || d.event);
        if (a !== 'user_search' && a !== 'search_new_contact') return;
        var data = d.data || {};
        var items = pickList(d);
        report('fix_' + a, { dataLen: (data.lately_session || []).length, topLen: (d.lately_session || []).length, resLen: (data.res || []).length, n: items.length });
        render(items, a === 'user_search' ? '未找到该手机号/昵称/订单号对应的结果' : '未找到相关用户，请检查手机号是否正确');
        setTimeout(hideNativeNoise, 150);
        setTimeout(hideNativeNoise, 700);
      });
    } catch (e) {}
  }

  function Wrapped(url, protocols) {
    var ws = protocols === undefined ? new OrigWS(url) : new OrigWS(url, protocols);
    hook(ws);
    return ws;
  }
  Wrapped.prototype = OrigWS.prototype;
  ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(function (k) { try { Wrapped[k] = OrigWS[k]; } catch (e) {} });
  window.WebSocket = Wrapped;

  window.addEventListener('error', function (e) { report('js_error', { msg: String((e && e.message) || '') }); });
})();

