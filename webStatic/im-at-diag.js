/* IM 诊断（临时）：记录 IM 搜索/@ 的请求与回包，上报 flow_probe.log */
(function () {
  if (window.__imAtDiag) return;
  window.__imAtDiag = 1;
  function report(tag, payload) {
    try {
      fetch('/api/xilumarket.order/flow_probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag: tag, ua: location.host, t: Date.now(), p: payload })
      });
    } catch (e) {}
  }
  var OrigWS = window.WebSocket;
  if (!OrigWS) return;
  function hook(ws) {
    try {
      ws.addEventListener('message', function (ev) {
        var d = null;
        try { d = JSON.parse(ev.data); } catch (e) { return; }
        var a = d && (d.a || d.event);
        if (a === 'user_search' || a === 'search_new_contact' || a === 'create_new_contact' || a === 'new_friends_option') {
          var n = 0;
          if (a === 'user_search') n = (d.lately_session || []).length;
          else if (a === 'search_new_contact') n = (d.res || []).length;
          report('recv_' + a, { dataType: (d.data && d.data.type) || '', n: n, keys: Object.keys(d).slice(0, 6) });
        }
      });
    } catch (e) {}
  }
  function Wrapped(url, protocols) {
    var ws = protocols === undefined ? new OrigWS(url) : new OrigWS(url, protocols);
    hook(ws);
    return ws;
  }
  Wrapped.prototype = OrigWS.prototype;
  ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(function (k) { try { Wrapped[k] = OrigWS[k]; } catch (e) {} });
  window.WebSocket = Wrapped;
  var origSend = OrigWS.prototype.send;
  OrigWS.prototype.send = function (data) {
    try {
      var m = JSON.parse(data);
      if (m && (m.a === 'search' || m.a === 'searchNewContact' || m.a === 'createNewContact' || m.a === 'groupChatAt')) {
        report('send_' + m.a, { d: m.data });
      }
    } catch (e) {}
    return origSend.apply(this, arguments);
  };
  window.addEventListener('error', function (e) { report('js_error', { msg: String(e.message || '') }); });
})();
