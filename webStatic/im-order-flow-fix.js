/* 订单流程状态修正 v5：在售时用常驻 CSS 隐藏流程，避免重绘插删导致闪烁 */
(function () {
  if (window.__imFlowFix === 5) return;
  window.__imFlowFix = 5;

  var DONE_TEXT = { '在售': 1, '已完成': 1, '已退款': 1, '已取消': 1 };

  var st = document.createElement('style');
  st.id = '__im_flow_style';
  st.textContent = ''
    + '.native-im__order-info ol li.is-complete>i{background:#2f9e44 !important;border-color:#2f9e44 !important}'
    + '.native-im__order-info ol li.is-active>i{background:#e8590c !important;border-color:#e8590c !important}'
    + 'body.__im_on_sale div:has(> .native-im__order-info-title){display:none !important}'
    + 'body.__im_on_sale [class*="order-info"] > div:has(> .native-im__order-info-title){display:none !important}';
  document.head.appendChild(st);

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
    if (!DONE_TEXT[txt]) {
      document.body.classList.remove('__im_on_sale');
      return;
    }
    var isOnSale = (txt === '在售');
    /* 用 body class 控制隐藏，重绘后 CSS 立即生效，不再插删节点 */
    if (isOnSale) document.body.classList.add('__im_on_sale');
    else document.body.classList.remove('__im_on_sale');

    if (isOnSale) return;

    var ols = document.querySelectorAll('.native-im__order-info ol, [class*="order-info"] ol');
    Array.prototype.forEach.call(ols, function (ol) {
      Array.prototype.forEach.call(ol.querySelectorAll('li'), function (li) {
        li.classList.add('is-complete');
        li.classList.remove('is-active');
        var small = li.querySelector('small');
        var span = li.querySelector('span');
        if (small && span && String(span.textContent || '').indexOf('进行中') >= 0 &&
            /正在进行中|进行中/.test(String(small.textContent || ''))) {
          small.textContent = '订单已结束';
        }
      });
    });
  }

  var timer = null;
  function schedule() {
    if (timer) return;
    timer = setTimeout(function () { timer = null; fix(); }, 180);
  }
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  setInterval(fix, 2000);
  schedule();
})();

