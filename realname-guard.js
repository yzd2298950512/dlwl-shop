/* 全站 · 未实名强制认证提示（新注册/邀请注册用户登录后强制弹窗） */
(function () {
  'use strict';
  if (window.__DL_REALNAME_GUARD__) return;
  window.__DL_REALNAME_GUARD__ = true;

  var MODAL_ID = 'dl-realname-guard';
  var AUTH_URL = '/profile/certificate-info';
  var checking = false;

  function readToken() {
    var raw = '';
    try { raw = localStorage.getItem('token') || ''; } catch (e) { return ''; }
    if (!raw) return '';
    try {
      var o = JSON.parse(raw);
      if (typeof o === 'string') return o.trim();
      if (o && typeof o === 'object') return String(o.token || o.access_token || '').trim();
      return String(raw).trim();
    } catch (e2) { return String(raw).replace(/^"+|"+$/g, '').trim(); }
  }

  function onAuthPage() {
    return location.pathname.indexOf('/profile/certificate-info') === 0;
  }

  function popup() {
    if (document.getElementById(MODAL_ID)) return;
    var mask = document.createElement('div');
    mask.id = MODAL_ID;
    mask.style.cssText = 'position:fixed;inset:0;background:rgba(8,16,32,.62);z-index:2147483000;display:flex;align-items:center;justify-content:center;';
    mask.innerHTML = '<div style="width:380px;max-width:90vw;background:#fff;border-radius:18px;padding:26px 24px 20px;box-shadow:0 24px 60px rgba(0,0,0,.24);text-align:center;font-family:inherit">' +
      '<div style="width:54px;height:54px;margin:0 auto 14px;border-radius:50%;background:#fff5e6;display:flex;align-items:center;justify-content:center;font-size:26px">🪪</div>' +
      '<div style="font-size:18px;font-weight:800;color:#172033;margin-bottom:10px">请先完成实名认证</div>' +
      '<div style="font-size:13.5px;line-height:23px;color:#5b6a85">根据平台规则，新注册用户必须完成实名认证后才能使用平台功能。<br>认证通过后，您的身份即为「出租方」。</div>' +
      '<button id="dl-rn-go" style="width:100%;height:44px;margin-top:20px;border:0;border-radius:12px;background:#12305c;color:#fff;font-size:15px;font-weight:700;cursor:pointer">立即前往实名认证</button>' +
      '<button id="dl-rn-out" style="width:100%;height:38px;margin-top:10px;border:1px solid #dfe5ef;border-radius:12px;background:#f6f8fc;color:#6b7b96;font-size:13px;cursor:pointer">退出登录</button>' +
      '<div style="margin-top:12px;font-size:12px;color:#9aa7bd">该提示不可跳过，完成认证后自动消失</div>' +
      '</div>';
    document.body.appendChild(mask);
    mask.querySelector('#dl-rn-go').onclick = function () {
      location.href = AUTH_URL;
    };
    mask.querySelector('#dl-rn-out').onclick = function () {
      try { localStorage.removeItem('token'); localStorage.removeItem('userinfo'); } catch (e) {}
      location.href = '/login';
    };
  }

  function close() {
    var el = document.getElementById(MODAL_ID);
    if (el) el.remove();
  }

  function check() {
    if (onAuthPage()) { close(); return; }
    var token = readToken();
    if (!token) { close(); return; }
    if (checking) return;
    checking = true;
    /* 俱乐部打手只需手机号认证，不走实名认证拦截 */
    fetch('/api/xilumarket.user/info', { headers: { token: token } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var info = (j && j.data) || {};
        if (String(info.role_text || '') === '俱乐部打手' || Number(info.is_admin) === 1) { close(); return null; }
        return fetch('/api/xilumarket.user/my_auth', { headers: { token: token } })
          .then(function (r) { return r.json(); })
          .then(function (j2) {
            var d = (j2 && j2.data) || {};
            var status = d.check_status;
            if (status === undefined || status === null) { close(); return; }
            if (Number(status) === 1) close();
            else popup();
          });
      })
      .catch(function () {})
      .then(function () { checking = false; });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', check);
  } else {
    check();
  }
  setInterval(check, 6000);
  window.addEventListener('popstate', check);
})();
