/* IM 投诉/反馈补丁 v1：接管「投诉客服」，自绘弹窗，提交走 ImBase/report */
(function () {
  if (window.__imComplaintFix === 1) return;
  window.__imComplaintFix = 1;

  var OrigWS = window.WebSocket;
  if (!OrigWS) return;
  var WSREF = null;

  function wsSend(c, a, data) {
    try {
      if (WSREF && WSREF.readyState === 1) { WSREF.send(JSON.stringify({ c: c, a: a, data: data || {} })); return true; }
    } catch (e) {}
    return false;
  }

  function toast(msg, ok) {
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;left:50%;top:18%;transform:translateX(-50%);background:' + (ok === false ? '#d9534f' : '#2f9e44') + ';color:#fff;padding:10px 16px;border-radius:8px;font-size:14px;z-index:2147483600;box-shadow:0 6px 18px rgba(0,0,0,.18)';
    document.body.appendChild(t);
    setTimeout(function () { try { document.body.removeChild(t); } catch (e) {} }, 2200);
  }

  function buildDialog() {
    var m = document.getElementById('__im_cp_modal');
    if (m) return m;
    m = document.createElement('div');
    m.id = '__im_cp_modal';
    m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.42);z-index:2147483500;display:none;align-items:center;justify-content:center;padding:16px';
    m.innerHTML = '<div style="background:#fff;border-radius:12px;width:min(460px,94vw);padding:18px 16px 14px;box-shadow:0 12px 32px rgba(0,0,0,.2)">'
      + '<div style="font-size:16px;font-weight:600;margin-bottom:12px">投诉客服</div>'
      + '<div style="font-size:13px;color:#666;margin-bottom:6px">投诉说明</div>'
      + '<textarea id="__im_cp_desc" placeholder="请描述遇到的问题，便于客服核实处理" style="width:100%;box-sizing:border-box;height:96px;border:1px solid #e3e7ee;border-radius:8px;padding:9px;font-size:14px;resize:vertical;outline:none"></textarea>'
      + '<div style="font-size:13px;color:#666;margin:10px 0 6px">联系方式</div>'
      + '<input id="__im_cp_mobile" placeholder="手机号 / QQ / 微信，方便客服回复" style="width:100%;box-sizing:border-box;border:1px solid #e3e7ee;border-radius:8px;padding:9px;font-size:14px;outline:none">'
      + '<div style="display:flex;gap:10px;margin-top:16px">'
      + '<button id="__im_cp_cancel" style="flex:1;border:1px solid #e3e7ee;background:#fff;color:#555;border-radius:8px;padding:9px;font-size:14px;cursor:pointer">取消</button>'
      + '<button id="__im_cp_submit" style="flex:1;border:0;background:#3b6ef6;color:#fff;border-radius:8px;padding:9px;font-size:14px;cursor:pointer">提交投诉</button>'
      + '</div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) m.style.display = 'none'; });
    document.getElementById('__im_cp_cancel').onclick = function () { m.style.display = 'none'; };
    document.getElementById('__im_cp_submit').onclick = function () {
      var desc = String(document.getElementById('__im_cp_desc').value || '').trim();
      var mobile = String(document.getElementById('__im_cp_mobile').value || '').trim();
      if (desc.length < 4) { toast('请填写投诉说明', false); return; }
      if (!mobile) { toast('请填写联系方式', false); return; }
      var ok = wsSend('ImBase', 'report', { method: 'post', type: 'user', describe: desc, mobile: mobile, session_id: 0, reportimage: '' });
      if (!ok) { toast('聊天连接未就绪，请稍后重试', false); return; }
      var btn = document.getElementById('__im_cp_submit');
      btn.disabled = true;
      btn.textContent = '提交中...';
      setTimeout(function () { btn.disabled = false; btn.textContent = '提交投诉'; }, 2500);
    };
    return m;
  }

  function openDialog() {
    var m = buildDialog();
    m.style.display = 'flex';
    setTimeout(function () { var d = document.getElementById('__im_cp_desc'); if (d) d.focus(); }, 60);
  }

  document.addEventListener('click', function (e) {
    var el = e.target;
    for (var i = 0; el && i < 4; i++, el = el.parentElement) {
      var txt = String(el.textContent || '').trim();
      if (txt !== '投诉客服') continue;
      e.preventDefault();
      e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      openDialog();
      return;
    }
  }, true);

  function hook(ws) {
    WSREF = ws;
    try {
      ws.addEventListener('message', function (ev) {
        var d = null;
        try { d = JSON.parse(ev.data); } catch (e) { return; }
        var a = d && (d.a || d.event);
        if (a !== 'report') return;
        var data = d.data || {};
        if (Number(data.ok) === 1) {
          var m = document.getElementById('__im_cp_modal');
          if (m) m.style.display = 'none';
          var dsc = document.getElementById('__im_cp_desc');
          var mob = document.getElementById('__im_cp_mobile');
          if (dsc) dsc.value = '';
          if (mob) mob.value = '';
          toast('投诉已提交，客服会尽快处理');
        } else {
          toast(String(data.msg || '提交失败，请稍后重试'), false);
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
})();

