/* 登录页 · 手机号注册状态检测（未注册弹窗提示） */
(function () {
  'use strict';
  if (window.__DL_LOGIN_GUARD__) return;
  window.__DL_LOGIN_GUARD__ = true;

  var checking = false;
  var shown = {};

  function isLoginView() {
    var t = document.querySelector('.auth-title');
    return !!t && String(t.textContent || '').indexOf('登录') >= 0;
  }
  function mobileInput() {
    var list = document.querySelectorAll('input[placeholder="请输入手机号"]');
    for (var i = 0; i < list.length; i++) {
      if (list[i].offsetParent !== null) return list[i];
    }
    return null;
  }
  function popup(mobile) {
    if (document.getElementById('dl-login-guard')) return;
    var mask = document.createElement('div');
    mask.id = 'dl-login-guard';
    mask.style.cssText = 'position:fixed;inset:0;background:rgba(10,20,40,.45);z-index:999999;display:flex;align-items:center;justify-content:center;';
    mask.innerHTML = '<div style="width:340px;max-width:86vw;background:#fff;border-radius:16px;padding:24px 22px 18px;box-shadow:0 18px 48px rgba(0,0,0,.18);text-align:center;font-family:inherit">' +
      '<div style="font-size:17px;font-weight:700;color:#172033;margin-bottom:10px">该号码还未注册</div>' +
      '<div style="font-size:14px;line-height:22px;color:#5b6a85">' + mobile + ' 还未注册，请先注册再登录</div>' +
      '<div style="display:flex;gap:10px;margin-top:18px">' +
      '<button id="dl-lg-close" style="flex:1;height:40px;border-radius:10px;border:1px solid #dfe5ef;background:#f6f8fc;color:#48566e;font-size:14px;cursor:pointer">知道了</button>' +
      '<button id="dl-lg-reg" style="flex:1;height:40px;border-radius:10px;border:0;background:#12305c;color:#fff;font-size:14px;font-weight:600;cursor:pointer">立即注册</button>' +
      '</div></div>';
    document.body.appendChild(mask);
    mask.querySelector('#dl-lg-close').onclick = function () { mask.remove(); };
    mask.querySelector('#dl-lg-reg').onclick = function () { location.href = '/login?mode=register'; };
    mask.addEventListener('click', function (e) { if (e.target === mask) mask.remove(); });
  }
  function check() {
    if (!isLoginView()) return;
    var el = mobileInput();
    if (!el) return;
    var v = String(el.value || '').replace(/\D/g, '');
    if (!/^1[3-9]\d{9}$/.test(v)) return;
    if (checking) return;
    if (shown[v] && Date.now() - shown[v] < 8000) return;
    checking = true;
    fetch('/api/xilumarket.user/check_mobile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: v })
    }).then(function (r) { return r.json(); }).then(function (j) {
      var d = (j && j.data) || {};
      if (d.registered === false) { shown[v] = Date.now(); popup(v); }
    }).catch(function () {}).then(function () { checking = false; });
  }
  function bind() {
    if (!isLoginView()) return;
    var el = mobileInput();
    if (!el || el.__dlLoginGuard) return;
    el.__dlLoginGuard = true;
    el.addEventListener('blur', check);
    el.addEventListener('input', function () { setTimeout(check, 80); });
  }
  setInterval(bind, 700);
  bind();
})();
