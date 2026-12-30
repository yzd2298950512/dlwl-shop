/* 订单流程状态修正 v1：订单已结束（在售/已完成）时，流程节点全部置为完成并统一配色 */
(function () {
  if (window.__imFlowFix === 4) return;
  window.__imFlowFix = 4;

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
    var isOnSale = (txt === '在售');
    Array.prototype.forEach.call(ols, function (ol) {
      Array.prototype.forEach.call(ol.querySelectorAll('li'), function (li) {
        if (isOnSale) {
          li.classList.remove('is-complete');
          li.classList.remove('is-active');
        } else {
          li.classList.add('is-complete');
          li.classList.remove('is-active');
        }
        var small = li.querySelector('small');
        if (small && /正在进行中|进行中/.test(String(small.textContent || '')) && li.querySelector('span') && String(li.querySelector('span').textContent || '').indexOf('进行中') >= 0) {
          small.textContent = isOnSale ? '等待订单开始' : '订单已结束';
        }
      });
    });
    /* 在售：该订单已结束，历史流程与当前状态冲突，直接从 DOM 移除 */
    var titles = document.querySelectorAll('.native-im__order-info-title, [class*="order-info-title"]');
    Array.prototype.forEach.call(titles, function (t) {
      if (String(t.textContent || '').trim() !== '订单流程') return;
      var box = t.parentElement;
      if (!box) return;
      if (isOnSale) {
        if (box.parentElement) {
          window.__imFlowSaved = { html: box.outerHTML, parent: box.parentElement, next: box.nextSibling || null };
          if (box.parentElement) box.parentElement.removeChild(box);
        }
      }
    });
    /* 非在售状态且此前被移除过，则还原流程区块 */
    if (!isOnSale && window.__imFlowSaved && !document.querySelector('.native-im__order-info ol, [class*="order-info"] ol')) {
      var sv = window.__imFlowSaved;
      try {
        var wrap = document.createElement('div');
        wrap.innerHTML = sv.html;
        var node = wrap.firstElementChild;
        if (node && sv.parent && document.body.contains(sv.parent)) {
          if (sv.next && sv.next.parentNode === sv.parent) sv.parent.insertBefore(node, sv.next);
          else sv.parent.appendChild(node);
          window.__imFlowSaved = null;
        }
      } catch (e) {}
    }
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

