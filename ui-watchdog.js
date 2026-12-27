/* 兜底：清理卡住的加载遮罩（页面内容已渲染但 loading 一直不关闭时自动移除） */
(function () {
  'use strict';
  var HOLD_MS = 1500;
  var seen = typeof WeakMap === 'function' ? new WeakMap() : null;

  var style = document.createElement('style');
  style.textContent = '[data-dl-mask-cleared]>.el-loading-mask{opacity:0!important;pointer-events:none!important}';
  (document.head || document.documentElement).appendChild(style);

  function contentReady(host) {
    if (!host) return false;
    return (host.innerText || '').replace(/\s+/g, '').length > 40;
  }

  function sweep() {
    var masks = document.querySelectorAll('.el-loading-mask');
    var now = Date.now();
    for (var i = 0; i < masks.length; i++) {
      var mask = masks[i];
      var host = mask.parentElement;
      if (!host || host.hasAttribute('data-dl-mask-cleared')) continue;
      var first;
      if (seen) {
        first = seen.get(mask) || 0;
        if (!first) { seen.set(mask, now); continue; }
      } else {
        first = Number(mask.getAttribute('data-dl-mask-first') || 0);
        if (!first) { mask.setAttribute('data-dl-mask-first', String(now)); continue; }
      }
      if (now - first < HOLD_MS) continue;
      if (!contentReady(host)) continue;
      host.setAttribute('data-dl-mask-cleared', '1');
      if (host.classList) host.classList.remove('el-loading-parent--relative');
      if (mask.parentElement) mask.parentElement.removeChild(mask);
    }
  }

  setInterval(sweep, 1000);
})();
