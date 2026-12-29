/* 多站点品牌修正：把「发布成功」等提示里硬编码的主站域名替换为当前站点域名（东来/极氪/天空） */
(function () {
  'use strict';
  var MAIN = 'dlwl.zlczg.com';
  var host = location.host;
  if (!host || host === MAIN) return;
  var RX = /dlwl\.zlczg\.com/g;
  function fixText(root) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = walker.nextNode())) {
      var t = n.nodeValue;
      if (!t || t.indexOf(MAIN) < 0) continue;
      var p = n.parentElement;
      var ctx = p ? (p.textContent || '') : t;
      if (ctx.indexOf('官方网站') < 0 && ctx.indexOf('官方网址') < 0) continue;
      n.nodeValue = t.replace(RX, host);
    }
    var as = root.querySelectorAll ? root.querySelectorAll('a[href*="' + MAIN + '"]') : [];
    for (var i = 0; i < as.length; i++) {
      var a = as[i];
      var box = a.parentElement ? (a.parentElement.textContent || '') : '';
      if (box.indexOf('官方网站') < 0 && box.indexOf('官方网址') < 0) continue;
      if (a.getAttribute('href')) a.setAttribute('href', a.getAttribute('href').replace(RX, host));
    }
  }
  function run() {
    try { fixText(document.body); } catch (e) {}
  }
  var timer = null;
  function schedule() {
    if (timer) return;
    timer = setTimeout(function () { timer = null; run(); }, 120);
  }
  document.addEventListener('DOMContentLoaded', run);
  window.addEventListener('load', run);
  try {
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  } catch (e) {}
  setInterval(run, 1500);
})();
