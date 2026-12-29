/* 订单群「订单状态 → 订单流程」：超级管理员在每个步骤右侧显示确认按钮（普通用户 / 打手不显示） */
(function () {
  'use strict';
  var STEPS = [
    { label: '已支付', key: 'paid' },
    { label: '上号对接', key: 'handover' },
    { label: '打手确认租出物品', key: 'item' },
    { label: '进行中', key: 'progress' },
    { label: '打手确认收货', key: 'receipt' },
    { label: '订单完成', key: 'done' }
  ];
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
  function doneOf(key, info) {
    var st = Number(info.state);
    var finished = (st === 3 || st === 4 || st === 30);
    if (key === 'paid') return Number(info.paid) === 1;
    if (key === 'handover') return Number(info.both_ready) === 1 || st === 2 || finished;
    if (key === 'item' || key === 'progress') return st === 2 || finished;
    if (key === 'receipt' || key === 'done') return finished;
    return false;
  }
  function actionOf(key, info) {
    var st = Number(info.state);
    if (key === 'paid') {
      return Number(info.paid) === 1
        ? { text: '已完成', enabled: false }
        : { text: '未支付', enabled: false };
    }
    if (key === 'handover') return { text: '确认上号', step: 'handover', enabled: true };
    if (key === 'item') return { text: '确认物品', step: 'item', enabled: true };
    if (key === 'progress') return { text: '确认进行', step: 'item', enabled: st === 2 ? false : true };
    if (key === 'receipt') return { text: '确认收货', step: 'receipt', enabled: true };
    if (key === 'done') return { text: '确认完成', step: 'done', enabled: true };
    return null;
  }
  function mkBtn(text, enabled) {
    var btn = document.createElement('button');
    btn.className = 'dlwl-flow-admin';
    btn.type = 'button';
    btn.textContent = text;
    btn.disabled = !enabled;
    btn.style.cssText = 'position:absolute;right:-2px;top:1px;padding:2px 8px;border:0;border-radius:10px;font-size:11px;line-height:16px;white-space:nowrap;cursor:' +
      (enabled ? 'pointer' : 'default') + ';background:' + (enabled ? '#2b6cff' : '#e9eef6') + ';color:' + (enabled ? '#fff' : '#8a99ad') + ';';
    return btn;
  }
  function clearAdminBtns(ol) {
    var old = ol.querySelectorAll('.dlwl-flow-admin');
    for (var i = 0; i < old.length; i++) old[i].parentNode.removeChild(old[i]);
    var lis = ol.querySelectorAll('li');
    for (var j = 0; j < lis.length; j++) lis[j].style.paddingRight = '';
  }
  function submit(btn, no, step, ol) {
    if (btn.disabled || ol.getAttribute('data-busy') === '1') return;
    ol.setAttribute('data-busy', '1');
    var label = btn.textContent;
    btn.disabled = true;
    btn.textContent = '提交中';
    post('/xilumarket.order/admin_flow_step', { order_no: no, step: step }).then(function (j) {
      ol.removeAttribute('data-busy');
      if (j && Number(j.code) === 1) {
        btn.textContent = '已确认';
        cache = {};
        setTimeout(function () { location.reload(); }, 700);
      } else {
        btn.disabled = false;
        btn.textContent = label;
        alert((j && j.msg) || '操作失败');
      }
    }).catch(function () {
      ol.removeAttribute('data-busy');
      btn.disabled = false;
      btn.textContent = label;
    });
  }
  function ensure() {
    var lists = flowLists();
    if (!lists.length) return;
    for (var k = 0; k < lists.length; k++) {
      var ol = lists[k];
      var no = orderNoNear(ol);
      if (!no) continue;
      if (ol.getAttribute('data-busy') === '1') continue;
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
      if (Number(info.is_admin) !== 1) { clearAdminBtns(ol); continue; }
      for (var s = 0; s < STEPS.length; s++) {
        var cfg = STEPS[s];
        var li = findStep(ol, cfg.label);
        if (!li) continue;
        li.style.position = 'relative';
        li.style.paddingRight = '66px';
        var done = doneOf(cfg.key, info);
        var act = actionOf(cfg.key, info);
        if (!act) continue;
        var exist = li.querySelector('.dlwl-flow-admin');
        var text = done ? '已完成' : act.text;
        var enabled = !done && act.enabled;
        if (exist) {
          var busy = exist.textContent === '提交中' || exist.textContent === '已确认';
          if (busy) continue;
          if (exist.textContent !== text || exist.disabled !== !enabled) {
            exist.parentNode.removeChild(exist);
          } else {
            continue;
          }
        }
        var btn = mkBtn(text, enabled);
        if (enabled) {
          (function (el, code, step, host) {
            el.addEventListener('click', function (ev) {
              ev.preventDefault();
              ev.stopPropagation();
              submit(el, code, step, host);
            });
          })(btn, no, act.step, ol);
        }
        li.appendChild(btn);
      }
    }
  }
  setInterval(ensure, 2000);
  document.addEventListener('DOMContentLoaded', ensure);
})();
