(function () {
  'use strict';

  /* 读取登录 token（兼容 JSON 字符串） */
  function readToken() {
    var v = '';
    try { v = localStorage.getItem('token') || ''; } catch (e) {}
    try {
      var o = JSON.parse(v);
      if (typeof o === 'string') v = o;
      else if (o && o.token) v = o.token;
      else if (o && o.userinfo && o.userinfo.token) v = o.userinfo.token;
    } catch (e) {}
    return String(v || '').replace(/^"|"$/g, '');
  }

  function findGroupKeyword() {
    var nodes = document.querySelectorAll('[class*="native-im"]');
    var i, t, m;
    for (i = 0; i < nodes.length; i++) {
      t = (nodes[i].textContent || '').trim();
      if (t.length > 80) continue;
      m = t.match(/订单群\s*[·:：]\s*([A-Za-z0-9_-]+)/);
      if (m) return m[1];
    }
    /* 退路：聊天区标题里通常直接带发布编号，如 A122212 */
    for (i = 0; i < nodes.length; i++) {
      var cls = String(nodes[i].className || '');
      if (!/title|name|header/i.test(cls)) continue;
      t = (nodes[i].textContent || '').trim();
      if (t.length > 80) continue;
      m = t.match(/([A-Z]\d{5,})/);
      if (m) return m[1];
    }
    return '';
  }

  function hideServiceButton() {
    var btns = document.querySelectorAll('.native-im__composer-order-action');
    for (var i = 0; i < btns.length; i++) {
      if ((btns[i].textContent || '').trim() === '联系客服') btns[i].style.display = 'none';
    }
  }

  function ensureMembersButton() {
    var acts = document.querySelectorAll('.native-im__composer-order-action');
    if (!acts.length) return;
    var host = acts[acts.length - 1].parentNode;
    if (!host || host.querySelector('[data-dl-members]')) return;
    var kw = findGroupKeyword();
    if (!kw) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'native-im__composer-order-action';
    b.setAttribute('data-dl-members', '1');
    b.textContent = '群成员';
    b.addEventListener('click', function () { openPanel(kw); });
    host.appendChild(b);
  }

  var overlay = null;
  function closePanel() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
  }

  function openPanel(keyword) {
    closePanel();
    overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:99999;display:flex;align-items:center;justify-content:center';
    var card = document.createElement('div');
    card.style.cssText = 'width:360px;max-width:92vw;max-height:76vh;background:#fff;border-radius:14px;box-shadow:0 18px 46px rgba(15,23,42,.24);display:flex;flex-direction:column;overflow:hidden';
    card.innerHTML = '<div style="padding:14px 16px;border-bottom:1px solid #eef2f7;display:flex;align-items:center;justify-content:space-between">' +
      '<strong style="font-size:15px;color:#1f2d3d">群成员</strong>' +
      '<span data-dl-close style="cursor:pointer;color:#8a99ad;font-size:20px;line-height:1">×</span></div>' +
      '<div data-dl-body style="padding:8px 6px;overflow:auto;flex:1"><div style="padding:24px;text-align:center;color:#8a99ad;font-size:13px">加载中…</div></div>';
    overlay.appendChild(card);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closePanel(); });
    card.querySelector('[data-dl-close]').addEventListener('click', closePanel);
    document.body.appendChild(overlay);

    var body = card.querySelector('[data-dl-body]');
    fetch('/api/xilumarket.im/members?keyword=' + encodeURIComponent(keyword), { headers: { token: readToken() } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (Number(j.code) !== 1) throw new Error(j.msg || '获取成员失败');
        var d = j.data || {};
        var list = d.list || [];
        if (!list.length) { body.innerHTML = '<div style="padding:24px;text-align:center;color:#8a99ad;font-size:13px">暂无成员</div>'; return; }
        var html = '<div style="padding:4px 10px 8px;color:#8a99ad;font-size:12px">' + (d.session && d.session.title ? d.session.title : '') + ' · 共 ' + list.length + ' 人</div>';
        list.forEach(function (m) {
          var initial = String(m.nickname || '用').slice(0, 1);
          var avatar = m.avatar ? '<img src="' + m.avatar + '" alt="" style="width:38px;height:38px;border-radius:50%;object-fit:cover;background:#eef2f7">'
            : '<div style="width:38px;height:38px;border-radius:50%;background:#eaf1ff;color:#2f7df6;display:flex;align-items:center;justify-content:center;font-size:15px">' + initial + '</div>';
          var tagColor = m.member_role === 'seller' ? '#2f7df6' : m.member_role === 'buyer' ? '#18a058' : m.member_role === 'csr' ? '#f0a020' : '#8a99ad';
          html += '<div style="display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:10px">' + avatar +
            '<div style="flex:1;min-width:0"><div style="font-size:14px;color:#1f2d3d;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + (m.nickname || '用户') + '</div>' +
            (m.mobile ? '<div style="font-size:12px;color:#8a99ad">' + m.mobile + '</div>' : '') + '</div>' +
            '<span style="font-size:12px;color:' + tagColor + ';border:1px solid ' + tagColor + '33;background:' + tagColor + '14;border-radius:20px;padding:2px 8px">' + (m.role || '成员') + '</span></div>';
        });
        body.innerHTML = html;
      })
      .catch(function (e) {
        body.innerHTML = '<div style="padding:24px;text-align:center;color:#e34d59;font-size:13px">' + (e.message || '获取成员失败') + '</div>';
      });
  }

  var peerCache = {};
  function currentUserId() {
    return fetch('/api/xilumarket.user/info', { headers: { token: readToken() } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var d = (j && j.data) || {};
        if (d.userinfo && d.userinfo.id) return Number(d.userinfo.id);
        return Number(d.id || d.user_id || 0);
      })
      .catch(function () { return 0; });
  }

  function toast(msg) {
    var el = document.createElement('div');
    el.textContent = msg;
    el.style.cssText = 'position:fixed;left:50%;top:18%;transform:translateX(-50%);background:rgba(15,23,42,.88);color:#fff;padding:9px 16px;border-radius:8px;font-size:13px;z-index:100000';
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 2200);
  }

  function bindPeerClick(btn) {
    if (btn.__dlPeerBound) return;
    btn.__dlPeerBound = 1;
    btn.addEventListener('click', function (ev) {
      var role = btn.__dlPeerRole || '';
      if (role !== 'seller' && role !== 'buyer') return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      var kw = findGroupKeyword();
      if (!kw) return;
      fetch('/api/xilumarket.im/contact_peer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', token: readToken() },
        body: JSON.stringify({ keyword: kw })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (Number(j && j.code) !== 1) { toast((j && j.msg) || '联系失败'); return; }
        var nick = (j.data && j.data.peer && j.data.peer.nickname) || '对方';
        toast('已发起与「' + nick + '」的私聊');
        setTimeout(function () {
          var sel = '.native-im__session-item,.native-im__session-list-item,[class*="session-item"],[class*="sessionItem"],[class*="conversation-item"]';
          var items = document.querySelectorAll(sel);
          for (var i = 0; i < items.length; i++) {
            if ((items[i].textContent || '').indexOf(nick) >= 0) { items[i].click(); return; }
          }
          /* 兜底：在 IM 相关节点里找包含昵称的最小可点击节点 */
          var all = document.querySelectorAll('[class*="native-im"]');
          var best = null;
          for (var k = 0; k < all.length; k++) {
            var el = all[k];
            var txt = (el.textContent || '').trim();
            if (txt.length > 60 || txt.indexOf(nick) < 0) continue;
            if (!best || txt.length < (best.textContent || '').trim().length) best = el;
          }
          if (best) best.click();
        }, 1500);
      }).catch(function () { toast('联系失败，请稍后重试'); });
    }, true);
  }

  function setPeerText(btns, role) {
    var label = role === 'seller' ? '联系打手' : role === 'buyer' ? '联系号主' : '投诉客服';
    for (var i = 0; i < btns.length; i++) {
      btns[i].__dlPeerRole = role;
      if ((btns[i].textContent || '').trim() !== label) btns[i].textContent = label;
      bindPeerClick(btns[i]);
    }
  }

  function syncPeerButton() {
    var btns = document.querySelectorAll('.native-im__session-action--complaint');
    if (!btns.length) return;
    var kw = findGroupKeyword();
    if (!kw) return;
    if (peerCache[kw]) { setPeerText(btns, peerCache[kw]); return; }
    if (peerCache['#' + kw] === 'loading') return;
    peerCache['#' + kw] = 'loading';
    Promise.all([
      currentUserId(),
      fetch('/api/xilumarket.im/members?keyword=' + encodeURIComponent(kw), { headers: { token: readToken() } })
        .then(function (r) { return r.json(); })
        .catch(function () { return null; })
    ]).then(function (res) {
      var myId = res[0] || 0;
      var j = res[1] || {};
      var list = (j.data && j.data.list) || [];
      var mine = null;
      for (var i = 0; i < list.length; i++) if (Number(list[i].id) === Number(myId)) mine = list[i];
      peerCache[kw] = mine ? String(mine.member_role || '') : '';
      delete peerCache['#' + kw];
      if (peerCache[kw]) setPeerText(document.querySelectorAll('.native-im__session-action--complaint'), peerCache[kw]);
    }).catch(function () { delete peerCache['#' + kw]; });
  }

  function tick() {
    hideServiceButton();
    ensureMembersButton();
    syncPeerButton();
  }

  var timer = null;
  function schedule() {
    if (timer) return;
    timer = setTimeout(function () { timer = null; tick(); }, 300);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(tick, 2000);

  window.__dlGroupTools = true;
  window.__dlGroupKeyword = findGroupKeyword;
  window.__dlOpenMembers = openPanel;
})();
