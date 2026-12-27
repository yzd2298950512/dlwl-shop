/* 按访问域名替换品牌名：tk.zlczg.com → 天空，jk.zlczg.com → 极氪；其余域名不做任何改动 */
(function () {
  'use strict';
  if (window.__DL_BRAND_RENAME__) return;
  var BRANDS = { 'tk.zlczg.com': '天空', 'jk.zlczg.com': '极氪' };
  var FROM = '东来';
  var host = String(location.hostname || '').toLowerCase();
  var brand = BRANDS[host];
  if (!brand) return;
  window.__DL_BRAND_RENAME__ = brand;

  var ATTRS = ['title', 'alt', 'placeholder', 'aria-label', 'content', 'src'];
  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TITLE: 1 };
  var LOGOS = {
    '天空': { logo: '/webStatic/brand-sky-logo.png', night: '/webStatic/brand-sky-logo-night.png' },
    '极氪': { logo: '/webStatic/brand-jk-logo-v2.png', night: '/webStatic/brand-jk-logo-night-v2.png' }
  };
  var brandLogo = LOGOS[brand];

  function fixText(value) {
    if (typeof value !== 'string' || value.indexOf(FROM) === -1) return value;
    return value.split(FROM).join(brand);
  }

  /* 后台设置里仍是东来的旧 Logo 图片，按域名换成对应品牌素材 */
  function fixImageSrc(el) {
    if (!brandLogo) return;
    var src = el.getAttribute('src') || '';
    if (src.indexOf('donglai-night') !== -1) el.setAttribute('src', brandLogo.night);
    else if (src.indexOf('img_1797822540184_4632') !== -1 || src.indexOf('donglai-brand') !== -1) el.setAttribute('src', brandLogo.logo);
  }

  function fixAttributes(el) {
    var attrs = el.attributes;
    if (!attrs || !attrs.length) return;
    for (var i = 0; i < attrs.length; i++) {
      var attr = attrs[i];
      if (ATTRS.indexOf(attr.name) === -1) continue;
      var next = fixText(attr.value);
      if (next !== attr.value) el.setAttribute(attr.name, next);
    }
  }

  function walk(node) {
    if (!node) return;
    var type = node.nodeType;
    if (type === 3) {
      var next = fixText(node.nodeValue);
      if (next !== node.nodeValue) node.nodeValue = next;
      return;
    }
    if (type !== 1 || SKIP[node.tagName]) return;
    fixAttributes(node);
    if (node.tagName === 'IMG') fixImageSrc(node);
    for (var child = node.firstChild; child; child = child.nextSibling) walk(child);
  }

  function fixIcons() {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
      '<circle cx="32" cy="32" r="32" fill="#0b2143"/>' +
      '<text x="32" y="46" text-anchor="middle" font-family="Microsoft YaHei,sans-serif" font-weight="bold" font-size="42" fill="white">' +
      brand.charAt(0) + '</text>' +
      '<circle cx="50" cy="15" r="5" fill="#ffb000"/></svg>';
    var href = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    var links = document.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]');
    for (var i = 0; i < links.length; i++) links[i].setAttribute('href', href);
  }

  var queue = [];
  var scheduled = false;

  function flush() {
    scheduled = false;
    var nodes = queue;
    queue = [];
    for (var i = 0; i < nodes.length; i++) walk(nodes[i]);
  }

  function schedule(node) {
    queue.push(node);
    if (scheduled) return;
    scheduled = true;
    if (window.requestAnimationFrame) window.requestAnimationFrame(flush);
    else setTimeout(flush, 16);
  }

  function start() {
    walk(document.documentElement);
    fixIcons();
    if (typeof MutationObserver !== 'function') return;
    var observer = new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (m.type === 'characterData') {
          if (m.target.nodeValue && m.target.nodeValue.indexOf(FROM) !== -1) schedule(m.target);
        } else if (m.type === 'attributes') {
          if (m.attributeName && ATTRS.indexOf(m.attributeName) !== -1) schedule(m.target);
        } else if (m.type === 'childList') {
          for (var j = 0; j < m.addedNodes.length; j++) {
            var n = m.addedNodes[j];
            if (n.nodeType === 1 || n.nodeType === 3) schedule(n);
          }
        }
      }
    });
    observer.observe(document.documentElement, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ATTRS
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
