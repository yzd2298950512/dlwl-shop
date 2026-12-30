/* IM 搜索兜底补丁 v3：接管搜索提交 + 自绘结果面板（支持单聊/群聊/订单群） */
(function () {
  if (window.__imSearchFix) return;
  window.__imSearchFix = 5;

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

  function hideNativeLoading() {
    try {
      var nodes = document.querySelectorAll('div,span,p');
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (el.children.length) continue;
        var t = (el.textContent || '').trim();
        if (t === '正在搜索...' || t === '正在搜索…' || t === '正在搜索' || t === '没有搜索结果~' || t === '没有搜索结果') el.style.display = 'none';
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

  function mountPanel(p) {
    try {
      if (p.isConnected) return;
      var inp = document.querySelector('input[type="search"]') || document.querySelector('input[placeholder*="搜索"]');
      if (!inp) throw 0;
      var wrap = inp.parentElement;
      var holder = wrap && wrap.parentElement;
      if (!holder) throw 0;
      holder.insertBefore(p, wrap.nextSibling);
      p.style.width = 'auto';
    } catch (e) {
      document.body.appendChild(p);
      p.style.position = 'fixed';
      p.style.right = '16px';
      p.style.top = '84px';
      p.style.width = '318px';
      p.style.zIndex = '2147483000';
      p.style.boxShadow = '0 10px 34px rgba(0,0,0,.20)';
    }
  }

  function anchorPanel(p) {
    try {
      var inp = document.querySelector('input[type="search"]') || document.querySelector('input[placeholder*="搜索"]');
      if (!inp) throw 0;
      var r = inp.getBoundingClientRect();
      if (!r.width) throw 0;
      var w = Math.max(272, Math.min(r.width + 90, 400));
      p.style.left = Math.max(8, r.left) + 'px';
      p.style.top = (r.bottom + 8) + 'px';
      p.style.width = w + 'px';
      p.style.right = 'auto';
    } catch (e) {
      p.style.left = 'auto';
      p.style.right = '16px';
      p.style.top = '84px';
      p.style.width = '318px';
    }
  }

  function ensurePanel() {
    var p = document.getElementById('__im_srch_panel');
    if (p) return p;
    p = document.createElement('div');
    p.id = '__im_srch_panel';
    p.style.cssText = 'background:#fff;border:1px solid #eef0f4;border-radius:10px;margin:6px 8px;font:14px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:#222;display:none;overflow:auto;max-height:56vh';
    p.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;padding:9px 12px;border-bottom:1px solid #eee"><b style="font-size:14px">搜索结果</b><span id="__im_srch_x" style="cursor:pointer;font-size:18px;line-height:1;color:#999;padding:0 4px">×</span></div><div id="__im_srch_list"></div>';
    document.body.appendChild(p);
    document.getElementById('__im_srch_x').onclick = function () { p.style.display = 'none'; };
    return p;
  }

  function render(items, emptyText) {
    var p = ensurePanel();
    var list = document.getElementById('__im_srch_list');
    if (!items.length) {
      list.innerHTML = '<div style="padding:18px 12px;color:#999;text-align:center;font-size:13px">' + esc(emptyText || '未找到相关用户') + '</div>';
    } else {
      var html = '';
      items.forEach(function (it, i) {
        var initial = esc(String(it.nick || '?').slice(0, 1));
        html += '<div style="display:flex;align-items:center;gap:9px;padding:10px 12px;border-bottom:1px solid #f5f5f5">'
          + (it.avatar ? '<img src="' + esc(it.avatar) + '" style="width:36px;height:36px;border-radius:50%;object-fit:cover;background:#eee;flex:none">' : '<div style="width:36px;height:36px;border-radius:50%;background:#e8eefc;color:#3b6ef6;display:flex;align-items:center;justify-content:center;flex:none;font-weight:600">' + initial + '</div>')
          + '<div style="flex:1;min-width:0">'
          + '<div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(it.nick) + '</div>'
          + '<div style="color:#999;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(it.desc) + '</div>'
          + '</div>'
          + '<button data-i="' + i + '" data-act="open" style="flex:none;border:0;background:#3b6ef6;color:#fff;border-radius:8px;padding:6px 10px;font-size:12px;cursor:pointer">打开</button>'
          + (it.isGroup ? '' : '<button data-i="' + i + '" data-act="add" style="flex:none;border:1px solid #dfe3ea;background:#fff;color:#444;border-radius:8px;padding:6px 8px;font-size:12px;cursor:pointer">加好友</button>')
          + '</div>';
      });
      list.innerHTML = html;
      Array.prototype.forEach.call(list.querySelectorAll('button[data-act]'), function (btn) {
        btn.onclick = function () {
          var it = items[Number(btn.getAttribute('data-i'))] || {};
          if (btn.getAttribute('data-act') === 'open') {
            wsSend('Message', 'openSession', { id: it.sid || it.uid, type: it.isGroup ? 'group' : 'user' });
            report('fix_open', { sid: it.sid, uid: it.uid, g: it.isGroup ? 1 : 0 });
          } else {
            wsSend('User', 'createNewContact', { id: it.uid });
            btn.textContent = '已添加';
            btn.disabled = true;
            report('fix_add', { uid: it.uid });
          }
        };
      });
    }
    mountPanel(p);
    p.style.display = 'block';
    hideNativeLoading();
  }

  /* 接管搜索框提交：不依赖原生 store 的 search 方法 */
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
    var box = document.querySelector('input[type="search"]') || document.querySelector('input[placeholder*="搜索"]');
    if (box) submitSearch(box.value);
  }, true);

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
        setTimeout(hideNativeLoading, 120);
        setTimeout(hideNativeLoading, 600);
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

