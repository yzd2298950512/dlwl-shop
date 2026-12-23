/* 扫码落地：未登录用户进入订单详情页时验证手机号（无需注册/密码），验证通过即开通订单并进入订单页 */
(function () {
  'use strict';
  if (window.__DL_SCAN_BUY__) return;
  window.__DL_SCAN_BUY__ = true;

  var m = location.pathname.match(/^\/detail\/(\d+)/);
  if (!m) return;
  if (!/[?&]scan=1(&|$)/.test(location.search)) return;

  var productId = Number(m[1]) || 0;
  if (!productId) return;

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
  if (readToken()) return; /* 已登录用户按正常流程浏览 */

  var api = function (path, options) {
    return fetch('/api' + path, options).then(function (r) { return r.json(); });
  };

  var css = '' +
    '.dlscan-mask{position:fixed;inset:0;background:rgba(8,16,32,.66);z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto}' +
    '.dlscan-card{width:392px;max-width:100%;background:#fff;border-radius:20px;padding:26px 24px 22px;box-shadow:0 24px 60px rgba(0,0,0,.28);font-family:inherit;box-sizing:border-box}' +
    '.dlscan-badge{display:inline-block;padding:3px 10px;border-radius:999px;background:#eef4ff;color:#2f6bdd;font-size:12px;font-weight:700;margin-bottom:10px}' +
    '.dlscan-title{font-size:19px;font-weight:800;color:#172033;margin-bottom:6px}' +
    '.dlscan-sub{font-size:13px;line-height:20px;color:#6b7b96;margin-bottom:16px}' +
    '.dlscan-label{font-size:12.5px;color:#41506b;margin:12px 0 6px;font-weight:600}' +
    '.dlscan-input{width:100%;height:44px;border:1px solid #dae4ec;border-radius:11px;padding:0 12px;font-size:15px;color:#172033;outline:none;box-sizing:border-box;background:#fff}' +
    '.dlscan-input:focus{border-color:#2f7be0}' +
    '.dlscan-row{display:flex;gap:8px}' +
    '.dlscan-row .dlscan-input{flex:1}' +
    '.dlscan-code{height:44px;min-width:112px;padding:0 12px;border:1px solid #2f7be0;border-radius:11px;background:#f2f7ff;color:#2f6bdd;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap}' +
    '.dlscan-code:disabled{border-color:#d7dfea;background:#f5f7fa;color:#a3aebf;cursor:default}' +
    '.dlscan-tip{font-size:12px;line-height:19px;color:#8a97a8;margin-top:10px}' +
    '.dlscan-err{font-size:12.5px;color:#e34d59;min-height:18px;margin-top:8px}' +
    '.dlscan-btn{width:100%;height:46px;margin-top:12px;border:0;border-radius:12px;background:#12305c;color:#fff;font-size:15px;font-weight:700;cursor:pointer}' +
    '.dlscan-btn:disabled{opacity:.65;cursor:default}' +
    '.dlscan-btn2{background:#f1f5fb;color:#2b3a55;border:1px solid #dfe7f2}' +
    '.dlscan-ok{text-align:center}' +
    '.dlscan-okico{width:54px;height:54px;line-height:54px;margin:0 auto 12px;border-radius:50%;background:#e9f8ef;color:#22a06b;font-size:28px;font-weight:800}' +
    '.dlscan-okno{font-size:14px;color:#41506b;margin-bottom:4px}' +
    '.dlscan-okno b{color:#172033;font-size:16px}' +
    '.dlscan-oktip{font-size:12.5px;color:#8a97a8;line-height:20px;margin-top:6px}';

  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  var mask = document.createElement('div');
  mask.className = 'dlscan-mask';
  mask.innerHTML =
    '<div class="dlscan-card" id="dlscan-card">' +
      '<div class="dlscan-badge">扫码开通</div>' +
      '<div class="dlscan-title">验证手机号，立即开通订单</div>' +
      '<div class="dlscan-sub" id="dlscan-sub">订单编号读取中…</div>' +
      '<div class="dlscan-label">手机号</div>' +
      '<input class="dlscan-input" id="dlscan-mobile" type="tel" maxlength="11" placeholder="请输入 11 位手机号">' +
      '<div class="dlscan-label">短信验证码</div>' +
      '<div class="dlscan-row">' +
        '<input class="dlscan-input" id="dlscan-code" type="tel" maxlength="6" placeholder="6 位验证码">' +
        '<button class="dlscan-code" id="dlscan-send" type="button">获取验证码</button>' +
      '</div>' +
      '<div class="dlscan-tip">无需注册、无需设置密码，填写手机号并验证即可开通订单。该手机号即你的登录账号，以后登录同样使用短信验证码。</div>' +
      '<div class="dlscan-err" id="dlscan-err"></div>' +
      '<button class="dlscan-btn" id="dlscan-submit" type="button">验证并开通订单</button>' +
      '<button class="dlscan-btn dlscan-btn2" id="dlscan-close" type="button">暂不开通，先看看</button>' +
    '</div>';

  function mount() {
    if (!document.body) { setTimeout(mount, 50); return; }
    document.body.appendChild(mask);
    bind();
    loadOrderInfo();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();

  var $ = function (id) { return document.getElementById(id); };
  var countdown = 0;

  function showErr(msg) { $('dlscan-err').textContent = msg || ''; }

  function loadOrderInfo() {
    api('/xilumarket.product/detail?id=' + productId).then(function (j) {
      var d = (j && j.data) || {};
      var p = d.product || d.productList && d.productList[0] || d;
      var no = p.publish_no || p.order_no || d.publish_no || '';
      var name = p.name || p.product_name || '';
      var txt = no ? ('订单编号 ' + no) : ('订单 #' + productId);
      if (name) txt += ' · ' + name;
      $('dlscan-sub').textContent = txt;
    }).catch(function () { $('dlscan-sub').textContent = '订单 #' + productId; });
  }

  function bind() {
    $('dlscan-close').onclick = function () { mask.remove(); };

    $('dlscan-send').onclick = function () {
      var mobile = String($('dlscan-mobile').value || '').trim();
      if (!/^1[3-9]\d{9}$/.test(mobile)) { showErr('请输入正确的手机号'); return; }
      var btn = $('dlscan-send');
      btn.disabled = true; btn.textContent = '发送中…';
      showErr('');
      api('/sms/send', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mobile: mobile, event: 'scanbuy' })
      }).then(function (j) {
        if (Number(j && j.code) !== 1) throw new Error((j && j.msg) || '验证码发送失败');
        countdown = 60;
        btn.textContent = countdown + 's 后重发';
        var timer = setInterval(function () {
          countdown -= 1;
          if (countdown <= 0) { clearInterval(timer); btn.disabled = false; btn.textContent = '获取验证码'; return; }
          btn.textContent = countdown + 's 后重发';
        }, 1000);
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = '获取验证码';
        showErr(e.message || '验证码发送失败');
      });
    };

    $('dlscan-submit').onclick = function () {
      var mobile = String($('dlscan-mobile').value || '').trim();
      var code = String($('dlscan-code').value || '').trim();
      if (!/^1[3-9]\d{9}$/.test(mobile)) { showErr('请输入正确的手机号'); return; }
      if (!/^\d{6}$/.test(code)) { showErr('请输入 6 位短信验证码'); return; }
      var btn = $('dlscan-submit');
      btn.disabled = true; btn.textContent = '正在开通…';
      showErr('');
      api('/xilumarket.scan/purchase', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ product_id: productId, mobile: mobile, code: code })
      }).then(function (j) {
        if (Number(j && j.code) !== 1) throw new Error((j && j.msg) || '开通失败，请稍后重试');
        var d = j.data || {};
        var info = d.userinfo || {};
        if (d.token && !info.token) info.token = d.token;
        try {
          if (info.token) localStorage.setItem('token', JSON.stringify(info.token));
          localStorage.setItem('userinfo', JSON.stringify(info));
        } catch (e) {}
        renderSuccess(d.order || {}, info);
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = '验证并开通订单';
        showErr(e.message || '开通失败，请稍后重试');
      });
    };
  }

  function renderSuccess(order, info) {
    var card = $('dlscan-card');
    card.className = 'dlscan-card dlscan-ok';
    card.innerHTML =
      '<div class="dlscan-okico">✓</div>' +
      '<div class="dlscan-title">开通成功</div>' +
      '<div class="dlscan-okno">订单编号 <b>' + String(order.order_no || '') + '</b></div>' +
      '<div class="dlscan-oktip">正在进入订单页，请稍候…<br>进入订单页后点击「联系卖家」即可进入上号对接群。</div>' +
      '<button class="dlscan-btn" id="dlscan-go-group" type="button">立即进入订单页</button>' +
      '<button class="dlscan-btn dlscan-btn2" id="dlscan-go-mine" type="button">查看我的租赁</button>';
    var go = function () { location.href = '/order/' + (order.id || ''); };
    $('dlscan-go-group').onclick = go;
    $('dlscan-go-mine').onclick = function () { location.href = '/profile/my-buy'; };
    if (order.id) setTimeout(go, 1200);
  }
})();
