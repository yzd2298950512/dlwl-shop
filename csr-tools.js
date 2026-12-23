(function () {
  'use strict';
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
  function api(path, body, method) {
    var opt = { method: method || 'POST', headers: { 'Content-Type': 'application/json', token: readToken() } };
    if (opt.method === 'POST') opt.body = JSON.stringify(body || {});
    return fetch('/api' + path, opt).then(function (r) { return r.json(); });
  }
  function toast(msg) {
    var el = document.createElement('div');
    el.textContent = msg;
    el.style.cssText = 'position:fixed;left:50%;top:16%;transform:translateX(-50%);background:rgba(15,23,42,.92);color:#fff;padding:10px 18px;border-radius:8px;font-size:13px;z-index:100005';
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 2500);
  }
  function orderNo() {
    var host = document.querySelector('.native-im__order-info-card') || document.querySelector('.native-im__header') || document.querySelector('.native-im__title-row');
    var txt = String((host && host.textContent) || '');
    var m = txt.match(/([A-ES]{1,2}\d{5,})/);
    return m ? m[1] : '';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  var panel = null;
  function closePanel() { if (panel && panel.parentNode) panel.parentNode.removeChild(panel); panel = null; }
  function openPanel() {
    var no = orderNo();
    if (!no) { toast('请先打开订单群'); return; }
    closePanel();
    panel = document.createElement('div');
    panel.style.cssText = 'position:fixed;inset:0;background:rgba(8,20,45,.45);z-index:100004;display:flex;align-items:center;justify-content:center';
    var box = document.createElement('div');
    box.style.cssText = 'width:min(600px,94vw);max-height:80vh;overflow:auto;background:#fff;border-radius:14px;padding:16px 18px;box-shadow:0 18px 50px rgba(15,23,42,.25)';
    box.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><b style="font-size:15px">群管理 · ' + esc(no) + '</b><button type="button" id="dlwlCsrClose" style="border:0;background:#f1f4fa;border-radius:8px;padding:4px 10px;cursor:pointer">关闭</button></div>' +
      '<div id="dlwlCsrBody" style="font-size:13px;color:#334155">加载中...</div>' +
      '<div style="margin-top:14px;display:flex;gap:10px"><button type="button" id="dlwlCsrDissolve" style="border:0;background:#ef4444;color:#fff;border-radius:8px;padding:7px 16px;cursor:pointer">解散群聊</button></div>';
    panel.appendChild(box);
    panel.addEventListener('click', function (ev) { if (ev.target === panel) closePanel(); });
    document.body.appendChild(panel);
    document.getElementById('dlwlCsrClose').onclick = closePanel;
    var sid = 0;
    api('/xilumarket.im.csr_members?keyword=' + encodeURIComponent(no), null, 'GET').then(function (j) {
      if (!j || Number(j.code) !== 1) { document.getElementById('dlwlCsrBody').textContent = (j && j.msg) || '加载失败'; return; }
      sid = Number(j.data.session && j.data.session.id) || 0;
      var list = j.data.list || [];
      var html = '<div style="font-weight:600;margin:6px 0 8px">群成员（' + list.length + '）</div>';
      list.forEach(function (m) {
        var isAdmin = Number(m.is_admin) === 1;
        html += '<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid #f1f5f9">' +
          '<span>' + esc(m.nickname || ('用户' + m.id)) + '（' + esc(m.role || '成员') + '）' + (m.mobile ? ' ' + esc(m.mobile) : '') + '</span>' +
          (isAdmin ? '<span style="color:#94a3b8;font-size:12px">管理员</span>' : '<button type="button" data-block="' + m.id + '" style="border:0;background:#fee2e2;color:#b91c1c;border-radius:8px;padding:4px 10px;cursor:pointer">拉黑并删除</button>') +
          '</div>';
      });
      html += '<div style="font-weight:600;margin:14px 0 8px">最近消息</div><div id="dlwlCsrMsgs">加载中...</div>';
      document.getElementById('dlwlCsrBody').innerHTML = html;
      box.querySelectorAll('[data-block]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var uid = Number(btn.getAttribute('data-block'));
          if (!uid) return;
          if (!confirm('拉黑后将删除该用户在本平台的全部信息（账号、订单、发布、聊天、资金记录），且其手机号与 IP 无法再注册。确定继续？')) return;
          btn.disabled = true;
          api('/xilumarket.im.block_user', { user_id: uid, reason: '客服拉黑：群内违规' }).then(function (r) {
            if (r && Number(r.code) === 1) { toast('已拉黑并删除该用户'); openPanel(); }
            else { btn.disabled = false; toast((r && r.msg) || '操作失败'); }
          }).catch(function () { btn.disabled = false; });
        });
      });
      if (!sid) { document.getElementById('dlwlCsrMsgs').textContent = '未获取到会话'; return; }
      api('/xilumarket.im.admin_messages?session_id=' + sid, null, 'GET').then(function (r2) {
        var box2 = document.getElementById('dlwlCsrMsgs');
        if (!box2) return;
        if (!r2 || Number(r2.code) !== 1) { box2.textContent = (r2 && r2.msg) || '加载失败'; return; }
        var msgs = r2.data.list || [];
        if (!msgs.length) { box2.textContent = '暂无消息'; return; }
        box2.innerHTML = msgs.map(function (m) {
          var text = String(m.text || m.message || '');
          if (typeof m.message === 'object' && m.message) text = String(m.message.text || m.message.url || '');
          if (text.length > 60) text = text.slice(0, 60) + '…';
          return '<div style="display:flex;justify-content:space-between;gap:10px;padding:4px 0;border-bottom:1px solid #f8fafc"><span style="color:#475569">' + esc(text || ('[消息' + m.id + ']')) + '</span><button type="button" data-recall="' + m.id + '" style="border:0;background:#eff6ff;color:#1d4ed8;border-radius:8px;padding:3px 9px;cursor:pointer">撤回</button></div>';
        }).join('');
        box2.querySelectorAll('[data-recall]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var mid = Number(btn.getAttribute('data-recall'));
            if (!mid) return;
            btn.disabled = true;
            api('/xilumarket.im.recall', { message_id: mid }).then(function (r3) {
              if (r3 && Number(r3.code) === 1) { toast('已撤回'); openPanel(); }
              else { btn.disabled = false; toast((r3 && r3.msg) || '撤回失败'); }
            }).catch(function () { btn.disabled = false; });
          });
        });
      });
    }).catch(function () { document.getElementById('dlwlCsrBody').textContent = '加载失败'; });
    document.getElementById('dlwlCsrDissolve').onclick = function () {
      if (!sid) { toast('未获取到会话'); return; }
      if (!confirm('确定解散该群聊？群成员、聊天记录将全部删除，不可恢复。')) return;
      api('/xilumarket.im.dissolve', { session_id: sid }).then(function (r) {
        if (r && Number(r.code) === 1) { toast('群聊已解散'); closePanel(); setTimeout(function () { location.reload(); }, 600); }
        else toast((r && r.msg) || '解散失败');
      }).catch(function () {});
    };
  }
  var adminState = 0;
  function readUser() {
    var cands = [];
    ['token', 'userinfo', 'userInfo'].forEach(function (k) {
      try { cands.push(JSON.parse(localStorage.getItem(k) || 'null')); } catch (e) {}
    });
    for (var i = 0; i < cands.length; i++) {
      var o = cands[i];
      if (!o) continue;
      if (o.userinfo) o = o.userinfo;
      if (Array.isArray(o)) o = o[0];
      if (o && typeof o === 'object' && (Number(o.is_admin) === 1 || String(o.role || '').indexOf('客服') >= 0)) return o;
    }
    return null;
  }
  function detectAdmin() {
    adminState = -2;
    if (readUser()) { adminState = 1; return; }
    var paths = ['/xilumarket.user/info', '/xilumarket.user/userinfo', '/xilumarket.user/detail'];
    (function next(i) {
      if (i >= paths.length) { adminState = -1; return; }
      fetch('/api' + paths[i], { headers: { token: readToken() } }).then(function (r) { return r.json(); }).then(function (j) {
        var d = j && j.data;
        if (d && (Number(d.is_admin) === 1 || String(d.role || '').indexOf('客服') >= 0 || (d.userinfo && (Number(d.userinfo.is_admin) === 1 || String(d.userinfo.role || '').indexOf('客服') >= 0)))) { adminState = 1; return; }
        next(i + 1);
      }).catch(function () { next(i + 1); });
    })(0);
  }
  function ensureBtn() {
    if (adminState !== 1) { if (adminState === 0) detectAdmin(); return; }
    var hdr = document.querySelector('.native-im__header') || document.querySelector('.native-im__title-row');
    if (!hdr) return;
    if (document.getElementById('dlwlCsrBtn')) return;
    var b = document.createElement('button');
    b.id = 'dlwlCsrBtn';
    b.type = 'button';
    b.textContent = '群管理';
    b.style.cssText = 'margin-left:8px;border:1px solid #dbe3f0;background:#f8fafc;color:#334155;border-radius:8px;padding:3px 10px;font-size:12px;cursor:pointer';
    b.addEventListener('click', openPanel);
    hdr.appendChild(b);
  }
  setInterval(ensureBtn, 2000);
  document.addEventListener('DOMContentLoaded', ensureBtn);
})();
