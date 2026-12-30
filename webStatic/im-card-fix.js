/* IM 推送防连点补丁 v1：避免组件的 2 秒节流锁把连点误判成「推送失败」 */
(function () {
  if (window.__imCardFix === 1) return;
  window.__imCardFix = 1;
  var lastAt = 0;
  var LABELS = { '推送卡片': 1, '解人脸教程': 1, '推送状态卡片': 1 };
  document.addEventListener('click', function (e) {
    var el = e.target;
    for (var i = 0; el && i < 4; i++, el = el.parentElement) {
      var txt = String((el.textContent || '')).trim();
      if (!LABELS[txt]) continue;
      var now = Date.now();
      if (now - lastAt < 2600) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation && e.stopImmediatePropagation();
        return;
      }
      lastAt = now;
      return;
    }
  }, true);
})();

