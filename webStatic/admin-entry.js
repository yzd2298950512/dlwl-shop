/* 管理员后台入口：前台以超级管理员身份登录后，在手机端顶部标题栏（站名右侧、夜间模式图标左边）
   显示「管理后台」小按钮。点击后在当前页面内弹出后台（iframe），不会跳到其它浏览器/新窗口。 */
(function () {
  'use strict';
  var ID = 'dlAdminEntry';
  var WRAP_ID = 'dlAdminFrameWrap';
  var CHECK_MS = 1500;

  function isAdmin() {
    try {
      var raw = localStorage.getItem('userinfo');
      if (!raw) return false;
      var u = JSON.parse(raw);
      if (!u || typeof u !== 'object') return false;
      if (Number(u.is_admin) === 1 || Number(u.is_super_admin) === 1) return true;
      return String(u.role || '') === 'super_admin';
    } catch (e) { return false; }
  }

  function node() { return document.getElementById(ID); }

  function closeAdmin() {
    var w = document.getElementById(WRAP_ID);
    if (w && w.parentNode) w.parentNode.removeChild(w);
    document.documentElement.style.overflow = '';
  }

  function openAdmin() {
    if (document.getElementById(WRAP_ID)) return;
    var wrap = document.createElement('div');
    wrap.id = WRAP_ID;
    wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:#f4f6fb;display:flex;flex-direction:column';

    var bar = document.createElement('div');
    bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;'
      + 'padding:calc(env(safe-area-inset-top, 0px) + 8px) 12px 8px;background:#12305c;color:#fff;'
      + 'font:600 14px/1.2 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif';

    var title = document.createElement('span');
    title.textContent = '管理后台';

    var close = document.createElement('button');
    close.type = 'button';
    close.textContent = '关闭';
    close.style.cssText = 'padding:5px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.55);'
      + 'background:rgba(255,255,255,.12);color:#fff;font:600 13px/1 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;'
      + 'cursor:pointer;-webkit-tap-highlight-color:transparent';
    close.onclick = closeAdmin;

    bar.appendChild(title);
    bar.appendChild(close);

    var frame = document.createElement('iframe');
    frame.src = '/admin';
    frame.setAttribute('allow', 'clipboard-write');
    frame.style.cssText = 'flex:1;width:100%;border:0;background:#fff;display:block';
    /* 后台里点「返回前台」等离开 /admin 的跳转：直接关掉浮层，回到前台页面 */
    frame.addEventListener('load', function () {
      try {
        var p = String(frame.contentWindow.location.pathname || '');
        if (p !== '/admin' && p.indexOf('/admin/') !== 0) closeAdmin();
      } catch (e) {}
    });

    wrap.appendChild(bar);
    wrap.appendChild(frame);
    (document.body || document.documentElement).appendChild(wrap);
    document.documentElement.style.overflow = 'hidden';
  }

  /* 供 offline-shim.js 的桌面端「管理后台」按钮复用，保证电脑端也在当前页面内打开 */
  try { window.__dlOpenAdmin = openAdmin; } catch (e) {}

  function create() {
    var a = document.createElement('div');
    a.id = ID;
    a.setAttribute('role', 'button');
    a.setAttribute('tabindex', '0');
    a.title = '打开管理后台';
    a.textContent = '管理后台';
    a.style.cssText = [
      'position:fixed', 'left:56%', 'transform:translateX(-50%)',
      'top:calc(env(safe-area-inset-top, 0px) + 12px)',
      'z-index:2147483000', 'display:inline-flex', 'align-items:center', 'justify-content:center',
      'padding:5px 8px', 'border-radius:8px', 'white-space:nowrap', 'cursor:pointer',
      'font:600 11px/1.2 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif',
      'color:#1c3f7a', 'background:#fff', 'border:1px solid #c7d6f3',
      'box-shadow:0 1px 4px rgba(28,63,122,.12)', 'letter-spacing:0', '-webkit-tap-highlight-color:transparent'
    ].join(';');
    a.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      openAdmin();
    });
    (document.body || document.documentElement).appendChild(a);
  }

  function sync() {
    var embedded = false;
    try { embedded = window.self !== window.top; } catch (e) { embedded = true; }
    /* 嵌在后台浮层里时不再重复显示入口 */
    var on = !embedded && isAdmin() && window.innerWidth <= 820;
    var cur = node();
    if (on && !cur) create();
    else if (!on && cur && cur.parentNode) cur.parentNode.removeChild(cur);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync);
  else sync();
  setInterval(sync, CHECK_MS);
  window.addEventListener('resize', sync);
  window.addEventListener('orientationchange', sync);
  window.addEventListener('storage', function (e) {
    if (!e.key || e.key === 'userinfo' || e.key === 'token') sync();
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) sync(); });
})();
