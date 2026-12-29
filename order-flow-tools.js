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
  var LABELS = [];
  for (var i = 0; i < STEPS.length; i++) LABELS.push(STEPS[i].label);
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
  /* 找到「最内层」且文本完全等于 label 的元素（不依赖 ol/span 标签） */
  function findLabel(root, label) {
    if (!root) return null;
    var nodes = root.querySelectorAll('span,div,p,b,strong,i,em,a');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (String(el.textContent || '').trim() !== label) continue;
      var inner = false;
      for (var j = 0; j < el.children.length; j++) {
        if (String(el.children[j].textContent || '').trim() === label) { inner = true; break; }
      }
      if (!inner) return el;
    }
    return null;
  }
  /* 向上找到同时包含全部 6 个步骤文字的容器 */
  function panelOf(anchor) {
    var node = anchor.parentElement;
    for (var d = 0; d < 9 && node; d++) {
      var t = String(node.textContent || '');
      var all = true;
      for (var i = 0; i < LABELS.length; i++) { if (t.indexOf(LABELS[i]) < 0) { all = false; break; } }
      if (all) return node;
      node = node.parentElement;
    }
    return anchor.parentElement;
  }
  function orderNoNear(panel) {
    var node = panel;
    for (var d = 0; d < 9 && node; d++) {
      var m = String(node.textContent || '').match(/订单号\s*[:：]?\s*([A-Za-z]{1,2}\d{5,})/);
      if (m) return m[1].toUpperCase();
      node = node.parentElement;
    }
    var m2 = String(document.body.textContent || '').match(/订单号\s*[:：]?\s*([A-Za-z]{1,2}\d{5,})/);
    if (m2) return m2[1].toUpperCase();
    var m3 = String(document.body.textContent || '').match(/([A-Za-z]{1,2}\d{6,})/);
    return m3 ? m3[1].toUpperCase() : '';
  }
  var cache = {};
  var state = { panel: null };
  var probed = false;
  function probe(listFound, no) {
    if (probed) return;
    probed = true;
    try {
      post('/xilumarket.order/flow_probe', {
        host: location.host, url: String(location.href).slice(0, 120),
        list: listFound ? 1 : 0, order_no: no || ''
      }).catch(function () {});
    } catch (e) {}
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
    if (key === 'paid') return Number(info.paid) === 1 ? { text: '已完成', enabled: false } : { text: '未支付', enabled: false };
    if (key === 'handover') return { text: '确认上号', step: 'handover', enabled: true };
    if (key === 'item') return { text: '确认物品', step: 'item', enabled: true };
    if (key === 'progress') return { text: '确认进行', step: 'item', enabled: st !== 2 };
    if (key === 'receipt') return { text: '确认收货', step: 'receipt', enabled: true };
    if (key === 'done') return { text: '确认完成', step: 'done', enabled: true };
    return null;
  }
  function mkBtn(text, enabled, key) {
    var btn = document.createElement('button');
    btn.className = 'dlwl-flow-admin';
    btn.type = 'button';
    btn.setAttribute('data-step', key);
    btn.textContent = text;
    btn.disabled = !enabled;
    btn.style.cssText = 'position:absolute;right:0;top:1px;padding:2px 8px;border:0;border-radius:10px;font-size:11px;line-height:16px;white-space:nowrap;cursor:' +
      (enabled ? 'pointer' : 'default') + ';background:' + (enabled ? '#2b6cff' : '#e9eef6') + ';color:' + (enabled ? '#fff' : '#8a99ad') + ';z-index:2';
    return btn;
  }
  function clearAll(panel) {
    var old = panel.querySelectorAll('.dlwl-flow-admin');
    for (var i = 0; i < old.length; i++) old[i].parentNode.removeChild(old[i]);
  }
  function submit(btn, no, step, panel) {
    if (btn.disabled || panel.getAttribute('data-busy') === '1') return;
    panel.setAttribute('data-busy', '1');
    var label = btn.textContent;
    btn.disabled = true;
    btn.textContent = '提交中';
    post('/xilumarket.order/admin_flow_step', { order_no: no, step: step }).then(function (j) {
      panel.removeAttribute('data-busy');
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
      panel.removeAttribute('data-busy');
      btn.disabled = false;
      btn.textContent = label;
    });
  }
  function ensure() {
    var anchor = findLabel(document.body, '打手确认租出物品') || findLabel(document.body, '打手确认收货');
    if (!anchor) { probe(false, ''); return; }
    var panel = panelOf(anchor);
    if (!panel) { probe(false, ''); return; }
    if (panel.getAttribute('data-busy') === '1') return;
    var no = orderNoNear(panel);
    probe(true, no);
    if (!no) return;
    var info = cache[no];
    if (!info) {
      if (!cache['_loading_' + no]) {
        cache['_loading_' + no] = 1;
        post('/xilumarket.order/flow_state', { order_no: no }).then(function (j) {
          cache['_loading_' + no] = 0;
          if (j && Number(j.code) === 1 && j.data) { cache[no] = j.data; ensure(); }
        }).catch(function () { cache['_loading_' + no] = 0; });
      }
      return;
    }
    /* 普通用户、打手不显示任何按钮 */
    if (Number(info.is_admin) !== 1) { clearAll(panel); return; }
    for (var s = 0; s < STEPS.length; s++) {
      var cfg = STEPS[s];
      var el = findLabel(panel, cfg.label);
      if (!el) continue;
      var row = el.parentElement;
      if (!row) continue;
      row.style.position = 'relative';
      row.style.paddingRight = '66px';
      var done = doneOf(cfg.key, info);
      var act = actionOf(cfg.key, info);
      if (!act) continue;
      var exist = row.querySelector('.dlwl-flow-admin');
      var text = done ? '已完成' : act.text;
      var enabled = !done && act.enabled;
      if (exist) {
        var busy = exist.textContent === '提交中' || exist.textContent === '已确认';
        if (busy) continue;
        if (exist.textContent === text && exist.disabled === !enabled) continue;
        exist.parentNode.removeChild(exist);
      }
      var btn = mkBtn(text, enabled, cfg.key);
      if (enabled) {
        (function (b, code, step, host) {
          b.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            submit(b, code, step, host);
          });
        })(btn, no, act.step, panel);
      }
      row.appendChild(btn);
    }
  }
  setInterval(ensure, 2000);
  document.addEventListener('DOMContentLoaded', ensure);
  setTimeout(ensure, 1200);
})();
