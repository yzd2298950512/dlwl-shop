/* 订单流程状态修正 v1：订单已结束（在售/已完成）时，流程节点全部置为完成并统一配色 */
(function () {
  if (window.__imFlowFix === 1) return;
  window.__imFlowFix = 1;

  var st = document.createElement('style');
  st.textContent = '.native-im__order-info ol li.is-complete>i,.native-im__order-info ol li.is-complete>i::after{background:#2f9e44 !important;border-color:#2f9e44 !important}.native-im__order-info ol li.is-active>i{background:#e8590c !important;border-color:#e8590c !important}';
  document.head.appendChild(st);

  var DONE_TEXT = { '在售': 1, '已完成': 1, '已退款': 1, '已取消': 1 };

  function currentStatus() {
    var els = document.querySelectorAll('.native-im__order-info, [class*="order-info"]');
    for (var i = 0; i < els.length; i++) {
      var b = els[i].querySelector('strong');
      if (b) {
        var t = String(b.textContent || '').trim();
        if (t) return t;
      }
    }
    return '';
  }

  function fix() {
    var txt = currentStatus();
    if (!DONE_TEXT[txt]) return;
    var ols = document.querySelectorAll('.native-im__order-info ol, [class*="order-info"] ol');
    Array.prototype.forEach.call(ols, function (ol) {
      Array.prototype.forEach.call(ol.querySelectorAll('li'), function (li) {
        li.classList.add('is-complete');
        li.classList.remove('is-active');
        var small = li.querySelector('small');
        if (small && /正在进行中|进行中/.test(String(small.textContent || '')) && li.querySelector('span') && String(li.querySelector('span').textContent || '').indexOf('进行中') >= 0) {
          small.textContent = '订单已结束';
        }
      });
    });
  }

  var timer = null;
  function schedule() {
    if (timer) return;
    timer = setTimeout(function () { timer = null; fix(); }, 220);
  }

  var ob = new MutationObserver(schedule);
  ob.observe(document.body, { childList: true, subtree: true });
  setInterval(fix, 2500);
  schedule();
})();

