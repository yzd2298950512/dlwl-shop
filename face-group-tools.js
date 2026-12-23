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
  function hidden(t) { return t === '部分结算' || t === '强制结算'; }
  function tidy() {
    var btns = document.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      var t = String(btns[i].textContent || '').replace(/\s+/g, '');
      if (hidden(t)) {
        if (btns[i].style.display !== 'none') {
          btns[i].style.display = 'none';
          btns[i].setAttribute('aria-hidden', 'true');
        }
      }
    }
  }
  function toast(msg) {
    var el = document.createElement('div');
    el.textContent = msg;
    el.style.cssText = 'position:fixed;left:50%;top:16%;transform:translateX(-50%);background:rgba(15,23,42,.92);color:#fff;padding:10px 18px;border-radius:8px;font-size:13px;z-index:100001';
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 2600);
  }
  function findOrderNo() {
    var host = document.querySelector('.native-im__order-info') || document.querySelector('.native-im__order-flow') || document.body;
    var txt = String((host && host.textContent) || '');
    var m = txt.match(/([A-ES]{1,2}\d{5,})/);
    return m ? m[1] : '';
  }
  var lastAt = 0;
  document.addEventListener('click', function (ev) {
    var el = ev.target;
    while (el && el !== document.body) {
      if (String(el.tagName || '').toLowerCase() === 'button') {
        var t = String(el.textContent || '').replace(/\s+/g, '');
        if (t === '解人脸') {
          var now = Date.now();
          if (now - lastAt < 3000) return;
          var no = findOrderNo();
          if (!no) return;
          lastAt = now;
          fetch('/api/xilumarket.im.face_unlock', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', token: readToken() },
            body: JSON.stringify({ order_no: no })
          }).then(function (r) { return r.json(); }).then(function (j) {
            if (j && Number(j.code) === 1) toast('已在本群发送解人脸专用群二维码');
          }).catch(function () {});
          return;
        }
      }
      el = el.parentNode;
    }
  }, true);
  setInterval(tidy, 1500);
  document.addEventListener('DOMContentLoaded', tidy);
})();
