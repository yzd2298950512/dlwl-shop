/* IM 群聊 @ 成员选择（复用页面 WS 拿群成员，自绘面板） */
(function () {
  if (window.__imAtFix) return;
  window.__imAtFix = 1;
  var panel = null;
  var items = [];
  var activeIdx = -1;
  var cached = { sid: 0, list: [], ts: 0 };
  var lastVals = typeof WeakMap === 'function' ? new WeakMap() : null;
  var prevValue = null;
  window.__imSid = window.__imSid || 0;

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function mapList(arr) {
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      out.push({ id: Number(arr[i].id) || 0, nickname: String(arr[i].nickname || ''), avatar: String(arr[i].avatar || '') });
    }
    return out;
  }
  function setItems(arr) {
    items = mapList(arr || []);
    if (panel) draw();
  }

  (function hookWs() {
    var Orig = window.WebSocket;
    if (!Orig || Orig.__imAtHooked) return;
    function Wrapped(url, protocols) {
      var ws = protocols === undefined ? new Orig(url) : new Orig(url, protocols);
      try { window.__imWs = ws; } catch (e) {}
      try {
        ws.addEventListener('message', function (ev) {
          var d = null;
          try { d = JSON.parse(ev.data); } catch (e) { return; }
          var a = d && (d.a || d.event);
          if (a === 'open_session' && d.data && d.data.sessionInfo && d.data.sessionInfo.id) {
            window.__imSid = Number(d.data.sessionInfo.id) || window.__imSid;
          } else if (a === 'load_session') {
            var s1 = Number(d.data && d.data.session_id) || 0;
            var s2 = Number(d.data && d.data.data && d.data.data.session_id) || 0;
            if (s1 || s2) window.__imSid = s1 || s2;
          } else if (a === 'group_chat_at') {
            cached = { sid: Number(d.data && d.data.session_id) || window.__imSid, list: (d.group_member || []).slice(), ts: Date.now() };
            setItems(cached.list);
          }
        });
      } catch (e) {}
      return ws;
    }
    Wrapped.prototype = Orig.prototype;
    ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(function (k) { try { Wrapped[k] = Orig[k]; } catch (e) {} });
    try { Orig.__imAtHooked = 1; } catch (e) {}
    window.WebSocket = Wrapped;
  })();

  function injectStyle() {
    if (document.getElementById('imAtFixStyle')) return;
    var st = document.createElement('style');
    st.id = 'imAtFixStyle';
    st.textContent = '.imatf-panel{position:fixed;z-index:2147483000;background:#fff;border:1px solid #e8e8e8;border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.18);width:270px;max-height:300px;overflow:auto;padding:6px;font-size:13px;color:#333}' +
      '.imatf-head{display:flex;justify-content:space-between;align-items:center;padding:4px 8px;color:#888;font-size:12px}' +
      '.imatf-close{border:0;background:none;color:#9aa0a6;cursor:pointer;font-size:12px}' +
      '.imatf-item{display:flex;align-items:center;padding:7px 8px;border-radius:8px;cursor:pointer}' +
      '.imatf-item:hover,.imatf-item.on{background:#eef4ff}' +
      '.imatf-avatar{width:26px;height:26px;border-radius:50%;object-fit:cover;background:#eee;margin-right:8px}' +
      '.imatf-name{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}' +
      '.imatf-empty{padding:16px;text-align:center;color:#aaa;font-size:12px}';
    document.head.appendChild(st);
  }
  function findTa() {
    var t = document.querySelector('.native-im__composer textarea');
    if (t) return t;
    var all = document.querySelectorAll('textarea');
    for (var i = 0; i < all.length; i++) { if (all[i].offsetParent) return all[i]; }
    return all.length ? all[0] : null;
  }
  function closePanel() {
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    panel = null;
    activeIdx = -1;
  }
  function draw() {
    var ta = findTa();
    if (!ta) return;
    injectStyle();
    if (!panel) { panel = document.createElement('div'); panel.className = 'imatf-panel'; document.body.appendChild(panel); }
    var html = '<div class="imatf-head"><span>选择要 @ 的成员</span><button type="button" class="imatf-close">关闭</button></div>';
    if (!items.length) {
      html += '<div class="imatf-empty">暂无成员</div>';
    } else {
      for (var i = 0; i < items.length; i++) {
        html += '<div class="imatf-item' + (i === activeIdx ? ' on' : '') + '" data-i="' + i + '">' +
          '<img class="imatf-avatar" src="' + esc(items[i].avatar || '') + '">' +
          '<span class="imatf-name">' + esc(items[i].nickname || '') + '</span></div>';
      }
    }
    panel.innerHTML = html;
    var r = ta.getBoundingClientRect();
    var h = panel.offsetHeight || 240;
    var top = r.top - h - 8;
    if (top < 8) top = Math.min(window.innerHeight - h - 8, r.bottom + 8);
    panel.style.left = Math.max(8, r.left) + 'px';
    panel.style.top = Math.max(8, top) + 'px';
    panel.querySelector('.imatf-close').onclick = closePanel;
    var list = panel.querySelectorAll('.imatf-item');
    for (var k = 0; k < list.length; k++) {
      list[k].onclick = (function (el) {
        return function () { pick(items[Number(el.getAttribute('data-i'))]); };
      })(list[k]);
    }
  }
  function httpFallback() {
    try {
      fetch('/api/xilumarket.order/im_group_members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: Number(window.__imSid) || cached.sid || 0 })
      }).then(function (r) { return r.json(); }).then(function (j) {
        var d = (j && j.data) || j || {};
        var arr = d.list || d.members || [];
        if (arr.length) setItems(arr);
      })['catch'](function () {});
    } catch (e) {}
  }
  function requestAt() {
    var ws = window.__imWs;
    var sid = Number(window.__imSid) || cached.sid || 0;
    if (ws && ws.readyState === 1 && sid) {
      try {
        ws.send(JSON.stringify({ c: 'Message', a: 'groupChatAt', data: { session_id: sid, method: 'get-all', keywords: '' } }));
        setTimeout(function () { if (panel && !items.length) httpFallback(); }, 1500);
        return;
      } catch (e) {}
    }
    httpFallback();
  }
  function openPanel() {
    var oc = document.querySelector('.native-im__at-close');
    if (oc) { try { oc.click(); } catch (e) {} }
    activeIdx = -1;
    if (cached.list.length && Date.now() - cached.ts < 60000) items = mapList(cached.list);
    else items = [];
    draw();
    requestAt();
  }
  function setVal(ta, val) {
    var d = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
    if (d && d.set) d.set.call(ta, val); else ta.value = val;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function pick(it) {
    if (!it) { closePanel(); return; }
    var ta = findTa();
    if (!ta) { closePanel(); return; }
    var v = ta.value || '';
    var pos = typeof ta.selectionStart === 'number' ? ta.selectionStart : v.length;
    var idx = v.lastIndexOf('@', Math.max(0, pos - 1));
    var ins = '@' + it.nickname + ' ';
    var nv = idx >= 0 ? (v.slice(0, idx) + ins + v.slice(pos)) : (v.slice(0, pos) + ins + v.slice(pos));
    setVal(ta, nv);
    closePanel();
    var np = idx >= 0 ? idx + ins.length : pos + ins.length;
    try { ta.focus(); ta.setSelectionRange(np, np); } catch (e) {}
  }
  setInterval(function () {
    var ta = findTa();
    if (!ta) return;
    var v = ta.value || '';
    var prev = lastVals ? lastVals.get(ta) : prevValue;
    if (lastVals) lastVals.set(ta, v); else prevValue = v;
    if (prev === null || prev === undefined) return;
    if (v === prev) return;
    if (panel) return;
    var pos = typeof ta.selectionStart === 'number' ? ta.selectionStart : v.length;
    var ch = v.charAt(pos - 1);
    if (ch === '@' || ch === '\uFF20') openPanel();
  }, 250);
  document.addEventListener('mousedown', function (e) {
    if (!panel) return;
    if (panel.contains(e.target)) return;
    closePanel();
  }, true);
  document.addEventListener('keydown', function (e) {
    if (!panel) return;
    if (e.key === 'Escape') { closePanel(); return; }
    if (e.key === 'ArrowDown') { activeIdx = Math.min(items.length - 1, activeIdx + 1); draw(); e.preventDefault(); return; }
    if (e.key === 'ArrowUp') { activeIdx = Math.max(0, activeIdx - 1); draw(); e.preventDefault(); return; }
    if (e.key === 'Enter' && activeIdx >= 0) { pick(items[activeIdx]); e.preventDefault(); }
  }, true);
})();
