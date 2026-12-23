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
  function isMobile() {
    return /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(navigator.userAgent || '');
  }
  function toast(msg) {
    var el = document.createElement('div');
    el.textContent = msg;
    el.style.cssText = 'position:fixed;left:50%;top:18%;transform:translateX(-50%);background:rgba(15,23,42,.9);color:#fff;padding:10px 18px;border-radius:8px;font-size:14px;z-index:100001';
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 2600);
  }
  function findOrderNo(el) {
    var node = el;
    for (var i = 0; i < 8 && node && node !== document.body; i++) {
      var txt = (node.textContent || '').trim();
      if (txt.length < 500) {
        var m = txt.match(/([A-ES]{1,2}\d{5,})/);
        if (m) return m[1];
      }
      node = node.parentNode;
    }
    return '';
  }
  function call(kind, orderNo) {
    if (!isMobile()) { toast('请用手机端进行操作拨打电话'); return; }
    fetch('/api/xilumarket.im/call_number', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', token: readToken() },
      body: JSON.stringify({ target: kind, order_no: orderNo })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || Number(j.code) !== 1 || !j.data || !j.data.phone) { toast((j && j.msg) || '暂时无法拨打'); return; }
      location.href = 'tel:' + String(j.data.phone).replace(/[^0-9+]/g, '');
    }).catch(function () { toast('拨打失败，请稍后重试'); });
  }
  function handler(ev) {
    var el = ev.target;
    while (el && el !== document.body) {
      var tag = String(el.tagName || '').toLowerCase();
      if (tag === 'button' || tag === 'a') {
        var txt = (el.textContent || '').replace(/\s+/g, '');
        if (txt === '联系客服' || txt === '联系打手' || txt === '联系号主' || txt === '联系老板') {
          if (!el.closest || !el.closest('[class*="native-im"]')) return;
          var no = findOrderNo(el);
          if (!no) return;
          ev.preventDefault();
          ev.stopImmediatePropagation();
          call(txt === '联系客服' ? 'csr' : 'peer', no);
          return;
        }
      }
      el = el.parentNode;
    }
  }
  document.addEventListener('click', handler, true);
})();
