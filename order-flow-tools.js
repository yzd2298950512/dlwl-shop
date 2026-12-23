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
  function api(path, body) {
    return fetch('/api' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', token: readToken() },
      body: JSON.stringify(body || {})
    }).then(function (r) { return r.json(); });
  }
  var cache = {};
  /* 找到所有「订单流程」列表（群聊右侧面板、订单状态弹层都支持） */
  function flowLists() {
    var out = [];
    var ols = document.querySelectorAll('ol');
    for (var i = 0; i < ols.length; i++) {
      var t = String(ols[i].textContent || '');
      if (t.indexOf('打手确认出租物品') >= 0 || t.indexOf('打手确认收货') >= 0) out.push(ols[i]);
    }
    return out;
  }
  function orderNoNear(el) {
    var node = el;
    for (var d = 0; d < 4 && node; d++) {
      var t = String(node.textContent || '');
      var m = t.match(/订单号\s*[:：]?\s*([A-ES]{1,2}\d{5,})/);
      if (m) return m[1];
      node = node.parentElement;
    }
    var host = document.querySelector('.native-im__order-info-card') || document.body;
    var m2 = String((host && host.textContent) || '').match(/([A-ES]{1,2}\d{5,})/);
    return m2 ? m2[1] : '';
  }
  function mkBtn(text, color) {
    var btn = document.createElement('button');
    btn.className = 'dlwl-flow-confirm';
    btn.textContent = text;
    btn.style.cssText = 'margin-top:8px;padding:5px 16px;border:0;border-radius:15px;background:' + (color || '#2b6cff') + ';color:#fff;font-size:12px;line-height:18px;cursor:pointer';
    return btn;
  }
  function submit(el, path, no, okText) {
    if (el.disabled) return;
    el.disabled = true;
    el.textContent = '提交中';
    api(path, { order_no: no }).then(function (j) {
      if (j && Number(j.code) === 1) {
        el.textContent = okText || '已确认';
        cache = {};
        setTimeout(function () { location.reload(); }, 700);
      } else {
        el.disabled = false;
        el.textContent = okText || '确认';
        alert((j && j.msg) || '操作失败');
      }
    }).catch(function () { el.disabled = false; el.textContent = '确认'; });
  }
  function ensure() {
    var lists = flowLists();
    if (!lists.length) return;
    for (var k = 0; k < lists.length; k++) {
      var ol = lists[k];
      var no = orderNoNear(ol);
      if (!no) continue;
      var info = cache[no];
      if (!info) {
        if (!cache['_loading_' + no]) {
          cache['_loading_' + no] = 1;
          fetch('/api/xilumarket.order/flow_state', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', token: readToken() },
            body: JSON.stringify({ order_no: no })
          }).then(function (r) { return r.json(); }).then(function (j) {
            cache['_loading_' + no] = 0;
            if (j && Number(j.code) === 1 && j.data) { cache[no] = j.data; ensure(); }
          }).catch(function () { cache['_loading_' + no] = 0; });
        }
        continue;
      }
      var lis = ol.querySelectorAll('li');
      for (var i = 0; i < lis.length; i++) {
        var li = lis[i];
        var span = li.querySelector('span');
        var label = span ? String(span.textContent || '').trim() : '';
        var box = li.querySelector('div');
        if (!box) continue;
        var exists = box.querySelector('.dlwl-flow-confirm, .dlwl-flow-done');
        if (label === '上号对接') {
          if (exists) continue;
          if (Number(info.both_ready) === 1) {
            var tip = document.createElement('small');
            tip.className = 'dlwl-flow-done';
            tip.textContent = '双方已确认上号完毕';
            tip.style.cssText = 'display:block;margin-top:6px;color:#16a34a;font-size:12px';
            box.appendChild(tip);
          } else if (Number(info.my_ready) === 1) {
            var tip2 = document.createElement('small');
            tip2.className = 'dlwl-flow-done';
            tip2.textContent = '你已点「上号完毕」，等待对方确认';
            tip2.style.cssText = 'display:block;margin-top:6px;color:#d97706;font-size:12px';
            box.appendChild(tip2);
          } else if (Number(info.can_handover) === 1) {
            var b0 = mkBtn('上号完毕', '#0ea5e9');
            (function (el, no2) {
              el.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); submit(el, '/xilumarket.order/handover_done', no2, '上号完毕'); });
            })(b0, no);
            box.appendChild(b0);
          }
          continue;
        }
        if (label === '打手确认出租物品') {
          if (Number(info.can_item) !== 1) { if (exists) exists.remove(); continue; }
          if (exists) continue;
          var b1 = mkBtn('确认无误', '#2b6cff');
          (function (el, no2) {
            el.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); submit(el, '/xilumarket.order/confirm_item', no2, '确认无误'); });
          })(b1, no);
          box.appendChild(b1);
          continue;
        }
        if (label === '打手确认收货') {
          if (Number(info.can_receipt) !== 1) { if (exists) exists.remove(); continue; }
          if (exists) continue;
          var b2 = mkBtn('确认收货', '#2b6cff');
          (function (el, no2) {
            el.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); submit(el, '/xilumarket.order/confirm_receipt', no2, '确认收货'); });
          })(b2, no);
          box.appendChild(b2);
        }
      }
    }
  }
  setInterval(ensure, 2000);
  document.addEventListener('DOMContentLoaded', ensure);
})();
