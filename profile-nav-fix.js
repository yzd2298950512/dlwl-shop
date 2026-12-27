/* 全站链接点击修复：
   前端 SPA 路由在「登录态校验」等情况下会中断跳转（地址变了但内容不刷新，甚至空白），
   这里对站内页面链接统一改为整页跳转，绕开出问题的前端路由；同时对齐本地 token。 */
(function () {
  'use strict';

  var SKIP = /^\/(api\/|webStatic\/|uploads\/|admin-uploads\/|default-images\/|admin\b|ws-im)/;

  function plainToken() {
    var t = '';
    try { t = String(localStorage.getItem('token') || '').trim(); } catch (e) { return ''; }
    if (!t) return '';
    try { var p = JSON.parse(t); if (typeof p === 'string') return p.trim(); } catch (e2) {}
    return t.replace(/^"|"$/g, '');
  }

  function syncToken() {
    try {
      var tk = plainToken();
      if (!tk) return;
      var raw = localStorage.getItem('userinfo');
      if (!raw) return;
      var u = JSON.parse(raw);
      if (!u || typeof u !== 'object') return;
      if (String(u.token || '') !== tk) {
        u.token = tk;
        localStorage.setItem('userinfo', JSON.stringify(u));
      }
    } catch (e) {}
  }

  syncToken();
  window.addEventListener('storage', function (e) {
    if (!e.key || e.key === 'token' || e.key === 'userinfo') syncToken();
  });

  document.addEventListener('click', function (ev) {
    if (ev.defaultPrevented) return;
    if (ev.button !== 0) return;
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (!a) return;
    if (a.hasAttribute('download')) return;
    var target = String(a.getAttribute('target') || '');
    if (target && target !== '_self') return;
    var href = a.getAttribute('href') || '';
    if (href.charAt(0) !== '/' || href.charAt(1) === '/') return;
    if (SKIP.test(href)) return;
    if (href === location.pathname + location.search) { ev.preventDefault(); return; }
    ev.preventDefault();
    ev.stopPropagation();
    location.assign(href);
  }, true);
})();
