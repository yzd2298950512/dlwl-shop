(function () {
  'use strict';
  var PORTS = ['A', 'B', 'C', 'D', 'E', 'AB', 'AC', 'AD', 'AE', 'BA', 'BC', 'BD', 'BE', 'CA', 'CB', 'CD', 'CE', 'DA', 'DB', 'DC', 'DE', 'EA', 'EB', 'EC', 'ED'];
  var manual = false;
  var picker = null;
  function page() { return document.querySelector('.publish-idle-page'); }
  function box() {
    var pg = page();
    if (!pg) return null;
    var els = pg.querySelectorAll('.cascader');
    for (var i = 0; i < els.length; i++) {
      if (String(els[i].textContent || '').indexOf('选择端口') >= 0 || true) return els[i];
    }
    return els[0] || null;
  }
  function inputOf(bx) {
    if (!bx) return null;
    return bx.querySelector('input') || null;
  }
  function setPort(p, fromUser) {
    p = String(p || '').toUpperCase();
    if (!/^[A-E]{1,2}$/.test(p)) return;
    if (fromUser) manual = true;
    window.__dlwlPort = p;
    var bx = box();
    var inp = inputOf(bx);
    if (inp) {
      inp.value = p;
      try { inp.setAttribute('readonly', 'readonly'); } catch (e) {}
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (bx) {
      var tip = bx.querySelector('.dlwl-port-tip');
      if (!tip) {
        tip = document.createElement('span');
        tip.className = 'dlwl-port-tip';
        tip.style.cssText = 'position:absolute;right:38px;top:50%;transform:translateY(-50%);background:#eef4ff;color:#1d4ed8;border-radius:10px;padding:2px 8px;font-size:12px';
        bx.style.position = 'relative';
        bx.appendChild(tip);
      }
      tip.textContent = '已选 ' + p + ' 端';
    }
  }
  function closePicker() {
    if (picker && picker.parentNode) picker.parentNode.removeChild(picker);
    picker = null;
  }
  function openPicker(bx) {
    closePicker();
    picker = document.createElement('div');
    picker.style.cssText = 'position:absolute;z-index:100003;background:#fff;border:1px solid #e2e8f0;border-radius:12px;box-shadow:0 12px 32px rgba(15,23,42,.18);padding:10px;display:grid;grid-template-columns:repeat(5,1fr);gap:6px;min-width:260px';
    PORTS.forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = p;
      b.style.cssText = 'border:1px solid #e2e8f0;background:#f8fafc;color:#334155;border-radius:8px;padding:6px 0;font-size:13px;cursor:pointer';
      b.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        setPort(p, true);
        closePicker();
      });
      picker.appendChild(b);
    });
    var rect = bx.getBoundingClientRect();
    picker.style.left = (rect.left + window.scrollX) + 'px';
    picker.style.top = (rect.bottom + window.scrollY + 6) + 'px';
    document.body.appendChild(picker);
  }
  document.addEventListener('click', function (ev) {
    var bx = box();
    if (!bx) return;
    if (picker && picker.contains(ev.target)) return;
    if (bx.contains(ev.target)) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      openPicker(bx);
      return;
    }
    if (picker) closePicker();
  }, true);
  function scanRecognized() {
    if (manual) return;
    var pg = page();
    if (!pg) return;
    var tas = pg.querySelectorAll('textarea');
    for (var i = 0; i < tas.length; i++) {
      var v = String(tas[i].value || '');
      var m = v.match(/选择端口\s*[:：]?\s*([A-E]{1,2})(?![A-Z])/i);
      if (m) { setPort(m[1], false); return; }
    }
  }
  setInterval(scanRecognized, 1200);
})();
