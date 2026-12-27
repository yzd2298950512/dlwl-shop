/* 站内聊天（native IM）群聊「订单状态」面板
   - 仅群聊显示；私聊不显示
   - 原生的订单群面板（.native-im__order-info / 原生「订单」按钮）存在时不重复展示
   - 没有关联订单的群显示「暂无关联订单」
   数据来自同源接口 GET /api/im/group-order?name=群名（或 session_id），接口按群名编号匹配订单。 */
(function () {
  'use strict';
  if (window.__dlImOrderPanel) return;
  window.__dlImOrderPanel = true;

  var API = '/api/im/group-order';
  var BTN_ATTR = 'data-dl-order-panel';
  var CACHE_TTL = 60000;

  var cache = {};
  var current = null;   /* { name, is_group, order } */
  var busy = false;
  var drawer = null;
  var drawerName = '';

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

  function headerEl() { return document.querySelector('.native-im__conversation-head'); }

  /* 当前群聊名称：优先标题按钮，其次标题容器 */
  function currentTitle() {
    var head = headerEl();
    if (!head) return '';
    var el = head.querySelector('.native-im__title-trigger');
    var t = el ? String(el.textContent || '').trim() : '';
    if (!t) { el = head.querySelector('.native-im__title-row'); t = el ? String(el.textContent || '').trim() : ''; }
    if (!t) { el = head.querySelector('.native-im__title'); t = el ? String(el.textContent || '').trim() : ''; }
    return t.replace(/\s+/g, ' ').slice(0, 60);
  }

  /* 原生订单面板是否已存在（订单群） */
  function nativePanelExists() {
    return !!(document.querySelector('.native-im__order-info') || document.querySelector('.native-im__session-action--order-status'));
  }

  function injectStyle() {
    if (document.getElementById('dl-im-order-style')) return;
    var st = document.createElement('style');
    st.id = 'dl-im-order-style';
    st.textContent = [
      '.dl-im-order-btn{padding:0 10px;height:28px;border-radius:14px;border:1px solid #d7e2f0;background:#f5f9ff;color:#2f7df6;font-size:12px;line-height:26px;cursor:pointer;white-space:nowrap;margin-left:8px;font-family:inherit}',
      '.dl-im-order-btn:hover{background:#e9f2ff;border-color:#a9c8f7}',
      '.dl-im-order-btn--edge{margin-left:auto}',
      '.dl-im-order-mask{position:fixed;inset:0;background:rgba(15,23,42,.35);z-index:99998}',
      '.dl-im-order-drawer{position:fixed;top:0;right:0;bottom:0;width:360px;max-width:92vw;background:#fff;z-index:99999;display:flex;flex-direction:column;box-shadow:-12px 0 32px rgba(15,23,42,.18);font-family:inherit}',
      '.dl-im-order-drawer-head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #eef2f7}',
      '.dl-im-order-drawer-head b{font-size:15px;color:#1f2d3d}',
      '.dl-im-order-drawer-head .dl-im-order-state{font-size:12px;color:#2f7df6;background:#eef5ff;border-radius:12px;padding:2px 8px;margin-left:8px}',
      '.dl-im-order-close{cursor:pointer;color:#8a99ad;font-size:22px;line-height:1;background:none;border:0}',
      '.dl-im-order-body{flex:1;overflow:auto;padding:14px 16px 24px}',
      '.dl-im-order-empty{padding:56px 12px;text-align:center;color:#8a99ad;font-size:13px;line-height:2}',
      '.dl-im-order-row{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px dashed #f0f4f9;font-size:13px}',
      '.dl-im-order-row span{color:#8a99ad;flex:0 0 78px}',
      '.dl-im-order-row strong{color:#1f2d3d;font-weight:600;text-align:right;word-break:break-all}',
      '.dl-im-order-price{color:#e34d59!important}',
      '.dl-im-order-flow-title{font-size:13px;color:#1f2d3d;font-weight:700;margin:16px 0 8px}',
      '.dl-im-order-flow{list-style:none;margin:0;padding:0}',
      '.dl-im-order-flow li{position:relative;padding:0 0 14px 20px;font-size:13px;color:#b3bfd0}',
      '.dl-im-order-flow li:before{content:"";position:absolute;left:2px;top:4px;width:8px;height:8px;border-radius:50%;background:#dfe6ef}',
      '.dl-im-order-flow li:after{content:"";position:absolute;left:5px;top:14px;bottom:2px;width:2px;background:#eef2f7}',
      '.dl-im-order-flow li:last-child:after{display:none}',
      '.dl-im-order-flow li.is-done{color:#1f2d3d}',
      '.dl-im-order-flow li.is-done:before{background:#2f7df6}',
      '.dl-im-order-flow li small{display:block;color:#8a99ad;font-size:12px;margin-top:2px}'
    ].join('');
    document.head.appendChild(st);
  }

  function removeButton() {
    var nodes = document.querySelectorAll('[' + BTN_ATTR + ']');
    for (var i = 0; i < nodes.length; i++) if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
  }

  function ensureButton() {
    var head = headerEl();
    if (!head || !current || !current.is_group || nativePanelExists()) { removeButton(); return; }
    if (head.querySelector('[' + BTN_ATTR + ']')) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute(BTN_ATTR, '1');
    btn.setAttribute('aria-label', '查看订单状态');
    btn.className = 'dl-im-order-btn';
    btn.textContent = '订单状态';
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      openDrawer();
    }, true);
    var host = head.querySelector('.native-im__session-actions');
    if (host) host.appendChild(btn);
    else { btn.className = 'dl-im-order-btn dl-im-order-btn--edge'; head.appendChild(btn); }
  }

  function closeDrawer() {
    if (drawer && drawer.parentNode) drawer.parentNode.removeChild(drawer);
    drawer = null;
    drawerName = '';
  }

  function row(label, value, cls) {
    if (!value) return '';
    return '<div class="dl-im-order-row"><span>' + label + '</span><strong class="' + (cls || '') + '">' + value + '</strong></div>';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function buildBody(data) {
    var order = data && data.order;
    if (!order) {
      return '<div class="dl-im-order-empty"><div>暂无关联订单</div><div>该群聊还没有匹配到订单，可在群内联系客服</div></div>';
    }
    var html = '';
    html += row('订单号', esc(order.order_no));
    html += row('商品', esc(order.product_name) + (order.game ? '<br><small style="color:#8a99ad;font-weight:400">' + esc(order.game) + '</small>' : ''));
    html += row('状态', esc(order.state_text));
    html += row('租期', esc(order.rental_period_text));
    html += row('成交金额', '¥' + esc(order.pay_price), 'dl-im-order-price');
    html += row('租金', order.rent_price ? '¥' + esc(order.rent_price) : '');
    html += row('押金', order.deposit_price ? '¥' + esc(order.deposit_price) : '');
    html += row('下单时间', esc(order.created_at));
    if (order.paytime) html += row('支付时间', esc(order.paytime));
    if (order.role_text) html += row('我的身份', esc(order.role_text));
    var flow = order.flow || [];
    if (flow.length) {
      html += '<div class="dl-im-order-flow-title">订单流程</div><ol class="dl-im-order-flow">';
      for (var i = 0; i < flow.length; i++) {
        html += '<li class="' + (Number(flow[i].done) ? 'is-done' : '') + '">' + esc(flow[i].label) +
          (flow[i].time ? '<small>' + esc(flow[i].time) + '</small>' : '') + '</li>';
      }
      html += '</ol>';
    }
    return html;
  }

  function renderDrawer(data) {
    if (!drawer) return;
    var head = drawer.querySelector('.dl-im-order-head-title');
    var body = drawer.querySelector('.dl-im-order-body');
    if (head) {
      var order = data && data.order;
      head.innerHTML = '<b>订单状态</b>' + (order ? '<span class="dl-im-order-state">' + esc(order.state_text) + '</span>' : '');
    }
    if (body) body.innerHTML = buildBody(data);
  }

  function openDrawer() {
    closeDrawer();
    injectStyle();
    drawerName = currentTitle();
    drawer = document.createElement('div');
    var mask = document.createElement('div');
    mask.className = 'dl-im-order-mask';
    mask.addEventListener('click', closeDrawer);
    var panel = document.createElement('div');
    panel.className = 'dl-im-order-drawer';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '订单状态');
    panel.innerHTML = '<div class="dl-im-order-drawer-head"><div class="dl-im-order-head-title"><b>订单状态</b></div>' +
      '<button type="button" class="dl-im-order-close" aria-label="关闭订单状态">×</button></div>' +
      '<div class="dl-im-order-body"><div class="dl-im-order-empty">加载中…</div></div>';
    panel.querySelector('.dl-im-order-close').addEventListener('click', closeDrawer);
    drawer.appendChild(mask);
    drawer.appendChild(panel);
    document.body.appendChild(drawer);
    renderDrawer(current);
    /* 打开时刷新一次，拿到最新状态 */
    fetchOrder(currentTitle(), true).then(function (d) {
      if (d && drawer) renderDrawer(d);
    });
  }

  function fetchOrder(name, force) {
    if (!name) return Promise.resolve(null);
    var c = cache[name];
    if (!force && c && (Date.now() - c.ts) < CACHE_TTL) return Promise.resolve(c.data);
    return fetch(API + '?name=' + encodeURIComponent(name), {
      headers: { token: readToken() },
      credentials: 'same-origin'
    }).then(function (r) { return r.json(); }).then(function (j) {
      var payload = (j && j.data) || {};
      var data = {
        name: name,
        is_group: Number(j && j.code) === 1 ? (Number(payload.is_group) || 0) : 0,
        order: payload.order || null
      };
      cache[name] = { ts: Date.now(), data: data };
      return data;
    }).catch(function () { return null; });
  }

  function tick() {
    injectStyle();
    var head = headerEl();
    if (!head) { removeButton(); if (drawer) closeDrawer(); return; }
    var name = currentTitle();
    if (!name) { removeButton(); return; }
    if (drawer && drawerName && drawerName !== name) closeDrawer();
    var cached = cache[name];
    if (cached && (Date.now() - cached.ts) < CACHE_TTL) {
      current = cached.data;
      ensureButton();
      return;
    }
    if (busy) return;
    busy = true;
    fetchOrder(name, false).then(function (data) {
      busy = false;
      if (!data) return;
      if (currentTitle() !== name) return;
      current = data;
      ensureButton();
    });
  }

  var timer = null;
  function schedule() {
    if (timer) return;
    timer = setTimeout(function () { timer = null; tick(); }, 260);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
  else schedule();
  try {
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
  setInterval(tick, 1800);

  window.__dlImOrderPanelTick = tick;
})();
