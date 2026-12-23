/* 全站 · 下单权限拦截：仅俱乐部打手可下单（同步拦截，进详情页预取身份） */
(function () {
  'use strict';
  if (window.__DL_BUYER_GUARD__) return;
  window.__DL_BUYER_GUARD__ = true;

  var MODAL_ID = 'dl-buyer-guard';
  var state = { token: '', role: '', at: 0, loading: false };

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

  function notify(text) {
    var old = document.getElementById('dl-buyer-tip');
    if (old) old.remove();
    var el = document.createElement('div');
    el.id = 'dl-buyer-tip';
    el.textContent = text;
    el.style.cssText = 'position:fixed;left:50%;top:18%;transform:translateX(-50%);background:#fff3f3;color:#d93026;border:1px solid #f7c6c2;padding:12px 20px;border-radius:12px;font-size:15px;font-weight:700;z-index:2147483001;box-shadow:0 10px 30px rgba(0,0,0,.14);';
    document.body.appendChild(el);
    setTimeout(function () { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(function () { el.remove(); }, 320); }, 2800);
  }

  function modal() {
    if (document.getElementById(MODAL_ID)) return;
    var mask = document.createElement('div');
    mask.id = MODAL_ID;
    mask.style.cssText = 'position:fixed;inset:0;background:rgba(8,16,32,.55);z-index:2147483002;display:flex;align-items:center;justify-content:center;';
    mask.innerHTML = '<div style="width:360px;max-width:90vw;background:#fff;border-radius:16px;padding:24px 22px 18px;text-align:center;font-family:inherit;box-shadow:0 24px 60px rgba(0,0,0,.22)">' +
      '<div style="font-size:30px;line-height:1;margin-bottom:12px">🛡️</div>' +
      '<div style="font-size:17px;font-weight:800;color:#172033;margin-bottom:10px">仅俱乐部认证打手可下单</div>' +
      '<div style="font-size:13.5px;line-height:22px;color:#5b6a85">当前账号身份为「出租方」，暂不能购买账号。<br>请先进行俱乐部打手认证后再下单。</div>' +
      '<button id="dl-bg-close" style="width:100%;height:42px;margin-top:18px;border:1px solid #dfe5ef;border-radius:10px;background:#f6f8fc;color:#48566e;font-size:14px;cursor:pointer">我知道了</button>' +
      '<a href="/club-join" style="display:block;margin-top:10px;font-size:13px;color:#2f7df6;text-decoration:none">前往俱乐部打手认证 ›</a>' +
      '</div>';
    document.body.appendChild(mask);
    mask.querySelector('#dl-bg-close').onclick = function () { mask.remove(); };
    mask.addEventListener('click', function (e) { if (e.target === mask) mask.remove(); });
  }

  function loadRole() {
    var token = readToken();
    if (!token) { state = { token: '', role: '', at: 0, loading: false }; return; }
    if (state.loading && state.token === token) return;
    state.loading = true;
    fetch('/api/xilumarket.user/info', { headers: { token: token } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var d = (j && j.data) || {};
        var role = String(d.role_text || d.role || '');
        if (Number(d.is_admin) === 1) role = '超级管理员';
        state = { token: token, role: role, at: Date.now(), loading: false };
      })
      .catch(function () { state = { token: token, role: '', at: Date.now(), loading: false }; });
  }

  function isBuyButton(target) {
    var btn = target && target.closest ? target.closest('button, a') : null;
    if (!btn) return false;
    var t = String(btn.textContent || '').replace(/\s/g, '');
    return /^立即下单|^立即租赁|^立即购买/.test(t);
  }

  document.addEventListener('click', function (e) {
    if (!isBuyButton(e.target)) return;
    var token = readToken();
    if (!token) return;
    if (!state.role && Date.now() - state.at > 5000) loadRole();
    var role = state.role || '';
    if (!role) return; /* 身份未知时交给后端拦截 */
    if (role === '俱乐部打手' || role === '超级管理员') return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    notify('该账号仅俱乐部认证打手可下单');
    modal();
  }, true);

  function boot() {
    if (Date.now() - state.at > 25000) loadRole();
    setTimeout(boot, 5000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
