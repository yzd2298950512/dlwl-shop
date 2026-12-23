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

  var cachedUser = null;
  function getUser(cb) {
    if (cachedUser) return cb(cachedUser);
    fetch('/api/xilumarket.user/info', { headers: { token: readToken() } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var d = (j && j.data) || {};
        cachedUser = d.userinfo || d.user || d;
        cb(cachedUser);
      })
      .catch(function () { cb({}); });
  }

  function isAdmin(u) {
    return Number(u && u.is_admin) === 1 || String((u && u.role) || '').indexOf('超级管理员') >= 0;
  }

  /* 发布页：非管理员隐藏端口选择，默认 S 端 */
  function handlePublish() {
    var card = document.querySelector('.card--category');
    if (!card || card.getAttribute('data-dl-port-done')) return;
    card.setAttribute('data-dl-port-done', '1');
    getUser(function (u) {
      if (isAdmin(u)) return;
      card.style.display = 'none';
    });
  }

  function placeBadge(badge, name) {
    var host = null;
    if (name) {
      var nodes = document.querySelectorAll('h1,h2,h3,div,span,p');
      for (var i = 0; i < nodes.length; i++) {
        var t = (nodes[i].textContent || '').trim();
        if (t === name && nodes[i].children.length === 0 && t.length <= 80) { host = nodes[i]; break; }
      }
    }
    if (!host) host = document.querySelector('[class*="detail-title"], [class*="detail-tool-row"], h1, [class*="product-title"]');
    if (host && host.parentNode) {
      host.parentNode.insertBefore(badge, host);
      return true;
    }
    var main = document.querySelector('[class*="detail"]') || document.body;
    if (main) { main.insertBefore(badge, main.firstChild); return true; }
    return false;
  }

  /* 详情页：显示订单端口 */
  function handleDetail() {
    var m = String(location.pathname).match(/\/detail\/(\d+)/);
    if (!m) return;
    if (document.querySelector('[data-dl-port-badge]')) return;
    fetch('/api/xilumarket.product/detail?id=' + m[1])
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var d = (j && j.data) || {};
        var p = d.product || d;
        var port = String((p && p.port) || '').trim();
        if (!port) return;
        if (document.querySelector('[data-dl-port-badge]')) return;
        var badge = document.createElement('div');
        badge.setAttribute('data-dl-port-badge', '1');
        badge.textContent = '订单端口：' + port;
        badge.style.cssText = 'display:inline-block;margin:0 0 8px;padding:3px 10px;border-radius:20px;font-size:12px;line-height:18px;color:#2f7df6;background:#eaf1ff;border:1px solid #cfe0ff';
        placeBadge(badge, String((p && p.name) || '').trim());
      })
      .catch(function () {});
  }

  /* 列表卡片：按订单编号前缀显示端口标识 */
  function handleCards() {
    var cards = document.querySelectorAll('article[class*="product-card"], .accounts-grid > article');
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      if (card.querySelector('[data-dl-port-chip]')) continue;
      var text = card.textContent || '';
      var m = text.match(/([A-Ea-e]{1,2})\d{5,6}/);
      if (!m) continue;
      var port = m[1].toUpperCase();
      var chip = document.createElement('span');
      chip.setAttribute('data-dl-port-chip', '1');
      chip.textContent = port + '端';
      chip.style.cssText = 'position:absolute;left:8px;top:8px;z-index:3;padding:2px 8px;border-radius:12px;font-size:11px;font-weight:600;line-height:16px;color:#fff;background:rgba(47,125,246,.92);box-shadow:0 2px 6px rgba(15,23,42,.18)';
      var thumb = card.querySelector('.product-card__thumb') || card.querySelector('.product-card__media') || card;
      if (thumb && getComputedStyle(thumb).position === 'static') thumb.style.position = 'relative';
      (thumb || card).appendChild(chip);
    }
  }

  function tick() {
    handlePublish();
    handleDetail();
    handleCards();
  }

  var timer = null;
  function schedule() {
    if (timer) return;
    timer = setTimeout(function () { timer = null; tick(); }, 300);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(tick, 2500);
})();
