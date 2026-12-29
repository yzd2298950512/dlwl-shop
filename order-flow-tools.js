/* 订单群「订单状态」面板：仅管理员显示「确认下一步」按钮（普通用户 / 打手不显示） */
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
  function post(path, body) {
    return fetch('/api' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', token: readToken() },
      body: JSON.stringify(body || {})
    }).then(function (r) { return r.json(); });
  }
  var cache = {};
  function flowLists() {
    var out = [];
    var ols = document.querySelectorAll('ol');
    for (var i = 0; i < ols.length; i++) {
      var t = String(ols[i].textContent || '');
      if (t.indexOf('打手确认租出物品') >= 0 || t.indexOf('打手确认收货') >= 0) out.push(ols[i]);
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
  function findStep(ol, label) {
    var lis = ol.querySelectorAll('li');
    for (var i = 0; i < lis.length; i++) {
      var span = lis[i].querySelector('span');
      var text = span ? String(span.textContent || '').trim() : '';
      if (text.indexOf(label) >= 0) return lis[i];
    }
    return null;
  }
  function stepOf(stage) {
    if (stage === 'handover') return { label: '上号对接', action: '确认上号完毕' };
    if (stage === 'item') return { label: '打手确认租出物品', action: '确认出租物品' };
    if (stage === 'receipt') return { label: '打手确认收货', action: '确认收货并完成' };
    return null;
  }
  function clearAdminBtn(ol) {
    var old = ol.querySelectorAll('.dlwl-flow-admin');
    for (var i = 0; i < old.length; i++) old[i].parentNode.removeChild(old[i]);
  }
  function submit(btn, no) {
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = '提交中…';
    post('/xilumarket.order/admin_flow_next', { order_no: no }).then(function (j) {
      if (j && Number(j.code) === 1) {
        btn.textContent = (j.msg || '已确认');
        cache = {};
        setTimeout(function () { location.reload(); }, 800);
      } else {
        btn.disabled = false;
        btn.textContent = btn.getAttribute('data-label') || '确认下一步';
        alert((j && j.msg) || '操作失败');
      }
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = btn.getAttribute('data-label') || '确认下一步';
    });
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
          post('/xilumarket.order/flow_state', { order_no: no }).then(function (j) {
            cache['_loading_' + no] = 0;
            if (j && Number(j.code) === 1 && j.data) { cache[no] = j.data; ensure(); }
          }).catch(function () { cache['_loading_' + no] = 0; });
        }
        continue;
      }
      /* 普通用户、打手不显示任何按钮 */
      if (Number(info.is_admin) !== 1) { clearAdminBtn(ol); continue; }
      var step = stepOf(info.stage);
      if (!step) { clearAdminBtn(ol); continue; }
      var li = findStep(ol, step.label);
      if (!li) continue;
      var box = li.querySelector('div') || li;
      if (box.querySelector('.dlwl-flow-admin')) continue;
      var btn = document.createElement('button');
      btn.className = 'dlwl-flow-admin';
      btn.type = 'button';
      btn.setAttribute('data-label', step.action);
      btn.textContent = step.action;
      btn.style.cssText = 'margin-top:8px;padding:5px 16px;border:0;border-radius:15px;background:#2b6cff;color:#fff;font-size:12px;line-height:18px;cursor:pointer';
      (function (el, code) {
        el.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); submit(el, code); });
      })(btn, no);
      box.appendChild(btn);
    }
  }
  setInterval(ensure, 2000);
  document.addEventListener('DOMContentLoaded', ensure);
})();
