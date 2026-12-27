/* 站内聊天(fastim) 请求地址修复
   前端打包时把接口基址写死成 https://trans.mddjclub.com/api（已下线），导致聊天里的
   图片上传、初始化、表情等 HTTP 请求全部打到外部域名而失败。这里在页面加载最早阶段
   把这些请求统一改写到当前站点，图片即可正常发送。 */
(function () {
  'use strict';
  var REMOTE = 'trans.mddjclub.com';

  function toLocal(u, ws) {
    try {
      var s = String(u == null ? '' : u);
      if (s.indexOf(REMOTE) === -1) return '';
      var abs = new URL(s, location.href);
      var path = abs.pathname.replace(/^\/offline-mock/, '');
      if (ws) {
        return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + path + abs.search + abs.hash;
      }
      return location.origin + path + abs.search + abs.hash;
    } catch (e) { return ''; }
  }

  try {
    window.__IM_ENV__ = Object.assign({}, window.__IM_ENV__ || {}, {
      VITE_IM_BASE_URL: location.host,
      VITE_API_BASE: location.origin + '/api'
    });
  } catch (e) {}

  var _fetch = window.fetch;
  if (_fetch) {
    window.fetch = function (input, init) {
      try {
        if (typeof input === 'string') {
          var a = toLocal(input);
          if (a) input = a;
        } else if (input && input.url) {
          var b = toLocal(input.url);
          if (b && typeof Request === 'function') input = new Request(b, input);
        }
      } catch (e) {}
      return _fetch.call(this, input, init);
    };
  }

  var _open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    var args = Array.prototype.slice.call(arguments);
    var a = toLocal(url);
    if (a) args[1] = a;
    return _open.apply(this, args);
  };

  if (window.WebSocket) {
    var _WS = window.WebSocket;
    var Patched = function (url, protocols) {
      var target = toLocal(url, true) || url;
      return protocols === undefined ? new _WS(target) : new _WS(target, protocols);
    };
    Patched.prototype = _WS.prototype;
    ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(function (k) {
      try { Patched[k] = _WS[k]; } catch (e) {}
    });
    window.WebSocket = Patched;
  }
})();
