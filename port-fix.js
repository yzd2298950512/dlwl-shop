(function () {
  'use strict';
  function readPort() {
    var forced = window.__dlwlPort;
    if (forced && /^[A-E]{1,2}$/.test(String(forced).toUpperCase())) return String(forced).toUpperCase();
    var page = document.querySelector('.publish-idle-page') || document.body;
    var inputs = page.querySelectorAll('.cascader input, .el-cascader input');
    for (var i = 0; i < inputs.length; i++) {
      var v = String(inputs[i].value || '').trim().toUpperCase();
      if (/^[A-E]{1,2}$/.test(v)) return v;
    }
    return '';
  }
  function patchBody(body) {
    if (typeof body !== 'string' || !body) return body;
    try {
      var port = readPort();
      if (!port) return body;
      var p = JSON.parse(body);
      p.category_id = port;
      p.port = port;
      return JSON.stringify(p);
    } catch (e) { return body; }
  }
  var origOpen = XMLHttpRequest.prototype.open;
  var origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    try { this.__dlwlUrl = String(url || ''); } catch (e) {}
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    try {
      if (this.__dlwlUrl && this.__dlwlUrl.indexOf('/xilumarket.product/add') >= 0) {
        body = patchBody(body);
      }
    } catch (e) {}
    return origSend.call(this, body);
  };
  if (window.fetch) {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      try {
        var url = typeof input === 'string' ? input : ((input && input.url) || '');
        if (url && url.indexOf('/xilumarket.product/add') >= 0 && init && init.body) {
          init = Object.assign({}, init, { body: patchBody(init.body) });
        }
      } catch (e) {}
      return origFetch.call(this, input, init);
    };
  }
})();
