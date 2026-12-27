/* 超级管理员免实名兜底：本地登录态若缓存了旧实名标记，自动纠正为已实名 */
(function () {
  'use strict';
  var KEY = 'userinfo';
  try {
    var raw = localStorage.getItem(KEY);
    if (!raw) return;
    var u = JSON.parse(raw);
    if (!u || typeof u !== 'object') return;
    if (Number(u.is_admin) !== 1) return;
    var changed = false;
    ['realname_status', 'auth_status', 'user_identity', 'idcard_status'].forEach(function (k) {
      if (Number(u[k]) !== 1) { u[k] = 1; changed = true; }
    });
    if (changed) localStorage.setItem(KEY, JSON.stringify(u));
  } catch (e) {}
})();
