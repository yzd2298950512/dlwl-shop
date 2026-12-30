/* 订单流程状态修正 v6：同步隐藏，重绘不闪 */
(function () {
  if (window.__imFlowFix === 6) return;
  window.__imFlowFix = 6;

  var FINAL_TEXT = { '在售': 1, '已完成': 1, '已退款': 1, '已取消': 1 };
  var HIDE_FLAG = '__im_flow_hidden';

  var st = document.createElement('style');
  st.id = '__im_flow_style';
  st.textContent = '[class*="order-info"] ol li.is-complete>i{background:#2f9e44 !important;border-color:#2f9e44 !important}'
    + '[class*="order-info"] ol li.is-active>i{background:#e8590c !important;border-color:#e8590c !important}';
  document.head.appendChild(st);

  function statusText() {
    var strongs = document.querySelectorAll('[class*="order-info"] strong, [class*="order-status"] strong');
    for (var i = 0; i < strongs.length; i++) {
      var t = String(strongs[i].textContent || '').trim();
      if (t && t !== '订单状态') return t;
    }
    return '';
  }

  function flowBoxes() {
    var out = [];
    var titles = document.querySelectorAll('[class*="order-info-title"]');
    for (var i = 0; i < titles.length; i++) {
      if (String(titles[i].textContent || '').trim() !== '订单流程') continue;
      var box = titles[i].parentElement;
      if (box) out.push(box);
    }
    return out;
  }

  function paintDone() {
    var ols = document.querySelectorAll('[class*="order-info"] ol');
    Array.prototype.forEach.call(ols, function (ol) {
      Array.prototype.forEach.call(ol.querySelectorAll('li'), function (li) {
        li.classList.add('is-complete');
        li.classList.remove('is-active');
        var span = li.querySelector('span');
        var small = li.querySelector('small');
        if (span && small && String(span.textContent || '').indexOf('进行中') >= 0) {
          small.textContent = '订单已结束';
        }
      });
    });
  }

  /* 同步执行：Vue 重绘插入节点后，微任务里立刻隐藏，浏览器还没绘制，因此不会闪 */
  function apply() {
    var txt = statusText();
    if (!FINAL_TEXT[txt]) return;
    var onSale = (txt === '在售');
    var boxes = flowBoxes();
    for (var i = 0; i < boxes.length; i++) {
      var box = boxes[i];
      if (onSale) {
        if (box.style.display !== 'none') {
          box.style.display = 'none';
          box.setAttribute(HIDE_FLAG, '1');
        }
      } else if (box.getAttribute(HIDE_FLAG) === '1') {
        box.style.display = '';
        box.removeAttribute(HIDE_FLAG);
      }
    }
    if (!onSale) paintDone();
  }

  new MutationObserver(function () { apply(); }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', apply);
  window.addEventListener('load', apply);
  setTimeout(apply, 300);
  setTimeout(apply, 1200);
})();

