/* 东来网络离线版：本地接口重写与直接打开提示 */
(function () {
    'use strict';

    // 隐藏登录/注册/找回密码页底部的公司备案信息页脚
    (function () {
        var style = document.createElement('style');
        style.id = 'dlwl-hide-auth-footer';
        style.textContent = '.auth-footer,.auth-page-footer{display:none!important}';
        (document.head || document.documentElement).appendChild(style);
    })();

    // 直接双击 index.html（file://）时，浏览器无法加载 ES Module，给出明确提示
    if (window.location.protocol === 'file:') {
        window.addEventListener('DOMContentLoaded', function () {
            var box = document.createElement('div');
            box.setAttribute('style', [
                'position:fixed', 'inset:0', 'z-index:2147483647', 'display:flex',
                'align-items:center', 'justify-content:center', 'padding:24px',
                'background:linear-gradient(135deg,#0b1a33 0%,#12305c 55%,#0a2440 100%)',
                'font-family:"Microsoft YaHei",system-ui,sans-serif', 'color:#fff'
            ].join(';'));
            box.innerHTML = [
                '<div style="max-width:620px;width:100%;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.18);border-radius:20px;padding:40px 44px;box-shadow:0 24px 60px rgba(0,0,0,.35);backdrop-filter:blur(8px)">',
                '<div style="font-size:13px;letter-spacing:3px;color:#8fc4ff;margin-bottom:10px">DONGLAI · OFFLINE</div>',
                '<h1 style="margin:0 0 14px;font-size:30px;font-weight:700">东来网络离线版</h1>',
                '<p style="margin:0 0 22px;line-height:1.9;color:#d7e6ff;font-size:15px">不能直接双击 <b>index.html</b> 打开。请回到离线版文件夹，双击运行：</p>',
                '<div style="background:#0a1c36;border:1px dashed #4f9dff;border-radius:12px;padding:16px 20px;font-size:20px;font-weight:700;color:#7cc4ff;margin-bottom:22px">启动离线版.bat</div>',
                '<p style="margin:0;line-height:1.9;color:#a9c3e6;font-size:14px">启动后会自动打开浏览器并加载本地离线服务，无需联网。<br>请保持弹出的黑色命令行窗口开启；关闭该窗口即停止离线服务。</p>',
                '</div>'
            ].join('');
            document.body.appendChild(box);
        });
        return;
    }

    var API_HOST = 'trans.mddjclub.com';

    function rewriteUrl(input) {
        var raw = String(input || '');
        var u;
        try { u = new URL(raw, window.location.href); } catch (e) { return input; }
        if (u.hostname === API_HOST && u.pathname.indexOf('/api') === 0) {
            return u.pathname + u.search + u.hash;
        }
        if (u.hostname === 'www.mddjclub.com') {
            return u.pathname + u.search + u.hash;
        }
        if (u.hostname === 'trans.mddjclub.com' && u.pathname.indexOf('/assets/') === 0) {
            return u.pathname + u.search + u.hash;
        }
        if (u.hostname === 'trans.mddjclub.com') {
            return '/offline-mock' + u.pathname + u.search + u.hash;
        }
        if (u.hostname === 'oss.mddjclub.com') {
            return '/oss' + u.pathname + u.search + u.hash;
        }
        if (u.hostname === 'lease123.oss-cn-beijing.aliyuncs.com') {
            return '/oss_lease123' + u.pathname + u.search + u.hash;
        }
        return input;
    }

    // XMLHttpRequest 重写（axios 默认使用 XHR）
    var XHR = window.XMLHttpRequest;
    if (XHR && XHR.prototype) {
        var origOpen = XHR.prototype.open;
        XHR.prototype.open = function (method, url) {
            var args = Array.prototype.slice.call(arguments);
            args[1] = rewriteUrl(url);
            return origOpen.apply(this, args);
        };
    }

    // fetch 重写
    if (window.fetch) {
        var origFetch = window.fetch.bind(window);
        window.fetch = function (input, init) {
            try {
                if (typeof input === 'string' || input instanceof URL) {
                    input = rewriteUrl(String(input));
                } else if (input && input.url) {
                    var rewritten = rewriteUrl(input.url);
                    if (rewritten !== input.url) {
                        input = new Request(rewritten, input);
                    }
                }
            } catch (e) {}
            return origFetch(input, init);
        };
    }

    // WebSocket 重写（站内原生聊天连接到本站 /ws-im）
    var OrigWebSocket = window.WebSocket;
    if (OrigWebSocket) {
        var PatchedWebSocket = function (url, protocols) {
            var raw = String(url || '');
            try {
                var wu = new URL(raw, window.location.href);
                if (wu.hostname === 'trans.mddjclub.com' || wu.hostname === 'www.mddjclub.com') {
                    var wproto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
                    var wport = window.location.port ? ':' + window.location.port : '';
                    raw = wproto + '//' + window.location.hostname + wport + '/ws-im' + wu.search;
                }
            } catch (e) {}
            return protocols ? new OrigWebSocket(raw, protocols) : new OrigWebSocket(raw);
        };
        PatchedWebSocket.prototype = OrigWebSocket.prototype;
        PatchedWebSocket.CONNECTING = 0;
        PatchedWebSocket.OPEN = 1;
        PatchedWebSocket.CLOSING = 2;
        PatchedWebSocket.CLOSED = 3;
        window.WebSocket = PatchedWebSocket;
    }

    // 禁用 sendBeacon 等统计上报
    try {
        navigator.sendBeacon = function () { return true; };
    } catch (e) {}

    // 顶部栏：仅超级管理员可见的“管理后台”入口（独立浮层定位，避免干扰 Vue DOM）
    function isOfflineSuperAdmin() {
        try {
            var rawToken = localStorage.getItem('token') || '';
            var token = rawToken.replace(/^"|"$/g, '');
            if (token === 'mddj-offline-super-admin-2026') return true;
            var info = JSON.parse(localStorage.getItem('userinfo') || 'null');
            if (info) {
                if (Number(info.is_super_admin) === 1 || Number(info.is_admin) === 1) return true;
                if (info.role === 'super_admin' || info.role === '超级管理员') return true;
            }
        } catch (e) {}
        return false;
    }

    function syncAdminEntry() {
        var link = document.getElementById('admin-entry-link');
        if (!isOfflineSuperAdmin()) {
            if (link) link.style.display = 'none';
            return;
        }
        var anchor = document.querySelector('.top-bar .auth-links');
        if (!anchor) {
            if (link) link.style.display = 'none';
            return;
        }
        if (!link) {
            link = document.createElement('a');
            link.id = 'admin-entry-link';
            link.href = '/admin';
            link.target = '_blank';
            link.rel = 'noopener';
            link.title = '进入本地管理后台（仅超级管理员可见）';
            link.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:13px;height:13px;flex:0 0 13px"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.54 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.54a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.1 4.7a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.46 9c.13.61.66 1.03 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03Z"/></svg><span>管理后台</span>';
            link.setAttribute('style', [
                'position:absolute', 'z-index:9998', 'display:none', 'align-items:center', 'gap:5px',
                'padding:4px 12px', 'border-radius:999px', 'text-decoration:none', 'cursor:pointer',
                'font-family:"Microsoft YaHei",system-ui,sans-serif', 'font-size:12px', 'font-weight:700',
                'line-height:1.6', 'letter-spacing:.3px', 'color:#fff', 'white-space:nowrap',
                'background:linear-gradient(135deg,#12305c 0%,#1e5aa8 62%,#c9951b 100%)',
                'box-shadow:0 5px 14px rgba(18,48,92,.28)', 'border:1px solid rgba(255,255,255,.28)',
                'transition:filter .15s ease, transform .15s ease'
            ].join(';'));
            link.addEventListener('mouseenter', function () { link.style.filter = 'brightness(1.08)'; link.style.transform = 'translateY(-1px)'; });
            link.addEventListener('mouseleave', function () { link.style.filter = ''; link.style.transform = ''; });
            document.body.appendChild(link);
        }
        var rect = anchor.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) { link.style.display = 'none'; return; }
        link.style.display = 'inline-flex';
        link.style.visibility = 'hidden';
        var w = link.offsetWidth;
        var h = link.offsetHeight;
        var left = rect.right + 12 + window.pageXOffset;
        var top = rect.top + (rect.height - h) / 2 + window.pageYOffset;
        link.style.left = Math.round(left) + 'px';
        link.style.top = Math.round(top) + 'px';
        link.style.visibility = 'visible';
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', syncAdminEntry);
    else syncAdminEntry();
    window.setInterval(syncAdminEntry, 500);
    window.addEventListener('resize', syncAdminEntry);
    window.addEventListener('scroll', syncAdminEntry, { passive: true });

    // 同步后台站点设置里的站点标题与描述（SPA 路由会改写 title，这里持续校正）
    (function syncSiteMeta() {
        function applyMeta(meta) {
            if (!meta) return;
            var title = meta.site_title;
            var desc = meta.site_description;
            function applyTitle() {
                if (title && document.title !== title) document.title = title;
            }
            if (title) {
                applyTitle();
                var titleEl = document.querySelector('title');
                if (titleEl && window.MutationObserver) {
                    new MutationObserver(applyTitle).observe(titleEl, { childList: true, characterData: true, subtree: true });
                }
                window.setInterval(applyTitle, 1000);
            }
            if (desc) {
                var m = document.querySelector('meta[name="description"]');
                if (m) m.setAttribute('content', desc);
            }
        }
        fetch('/api/xilumarket.offline/site_meta').then(function (r) { return r.json(); }).then(function (j) {
            if (j && j.data) applyMeta(j.data);
        }).catch(function () {});
    })();

    // 离线版：在线客服（IM）不可用时的提示卡片与客服联系方式
    (function offlineImNotice() {
        var noticeId = 'offline-im-notice';
        var info = null;
        var dismissed = false;
        var lastPath = window.location.pathname;
        function escHtml(v) {
            return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        }
        fetch('/api/xilumarket.common/init_config').then(function (r) { return r.json(); }).then(function (j) {
            var c = j && j.data && j.data.config;
            if (c) info = c;
        }).catch(function () {});
        function ensure() {
            if (window.location.pathname !== lastPath) { lastPath = window.location.pathname; dismissed = false; }
            var host = document.querySelector('[class^="native-im"], [class*=" native-im"]');
            var existing = document.getElementById(noticeId);
            if (!host) { if (existing) existing.remove(); return; }
            if (existing || dismissed) return;
            var cs = (info && info.customer_service) || '';
            var wx = (info && info.customer_service_wechat) || '';
            var hours = (info && info.service_hours) || '';
            var qr = (info && info.service_qrcode) || (info && info.fighter_group_qrcode) || '';
            var box = document.createElement('div');
            box.id = noticeId;
            box.setAttribute('style', 'position:fixed;inset:0;z-index:99990;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(8,22,46,.55);-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);font-family:"Microsoft YaHei",system-ui,sans-serif');
            box.innerHTML =
                '<div style="max-width:460px;width:100%;background:#fff;border-radius:20px;padding:30px 28px;box-shadow:0 24px 60px rgba(8,22,46,.35);text-align:center">' +
                '<div style="font-size:12px;letter-spacing:2px;color:#7a8aa5;margin-bottom:8px">DONGLAI · OFFLINE</div>' +
                '<div style="font-size:22px;font-weight:800;color:#12264a;margin-bottom:10px">在线客服（离线版）</div>' +
                '<p style="margin:0 0 16px;line-height:1.8;color:#4a5a75;font-size:14px">当前离线版是本地缓存快照，实时在线客服需要连接服务器，暂不可用。<br>如需帮助，请通过以下方式联系客服：</p>' +
                (cs ? '<div style="background:#f4f8ff;border:1px solid #dbe7fb;border-radius:12px;padding:12px 16px;margin-bottom:10px;font-size:15px;font-weight:700;color:#1c4b8f">客服：' + escHtml(cs) + '</div>' : '') +
                (wx ? '<div style="background:#f4f8ff;border:1px solid #dbe7fb;border-radius:12px;padding:12px 16px;margin-bottom:10px;font-size:15px;font-weight:700;color:#1c4b8f">微信：' + escHtml(wx) + '</div>' : '') +
                (hours ? '<div style="font-size:13px;color:#7a8aa5;margin-bottom:12px">服务时间：' + escHtml(hours) + '</div>' : '') +
                (qr ? '<img src="' + escHtml(qr) + '" style="max-width:180px;max-height:180px;border-radius:10px;border:1px solid #e3ebf7;margin:6px auto 14px;display:block" alt="客服二维码"/>' : '') +
                '<div style="display:flex;gap:10px;justify-content:center">' +
                '<button id="offline-im-back" style="padding:10px 22px;border-radius:999px;border:none;background:linear-gradient(135deg,#1a4ea6,#2f7be0);color:#fff;font-size:14px;font-weight:700;cursor:pointer">返回首页</button>' +
                '<button id="offline-im-close" style="padding:10px 22px;border-radius:999px;border:1px solid #d3deee;background:#fff;color:#44536b;font-size:14px;font-weight:700;cursor:pointer">关闭提示</button>' +
                '</div></div>';
            document.body.appendChild(box);
            var back = document.getElementById('offline-im-back');
            if (back) back.onclick = function () { window.location.href = '/'; };
            var close = document.getElementById('offline-im-close');
            if (close) close.onclick = function () { dismissed = true; box.remove(); };
        }
        window.setInterval(ensure, 500);
    })();

    // 订单卡片操作区：普通用户可见的「上号对接」按钮（管理员/客服账号不显示）
    (function handoverEntry() {
        var STYLE_ID = 'dl-handover-style';
        function ensureStyle() {
            if (document.getElementById(STYLE_ID)) return;
            var st = document.createElement('style');
            st.id = STYLE_ID;
            st.textContent =
                '.dl-handover-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:32px;padding:0 15px;border-radius:999px;' +
                'border:1px solid #2f7be0;background:linear-gradient(135deg,#1a4ea6,#2f7be0);color:#fff;font-size:13px;font-weight:600;line-height:1;' +
                'cursor:pointer;font-family:inherit;white-space:nowrap;box-shadow:0 2px 8px rgba(26,78,166,.2);transition:filter .15s ease,transform .15s ease}' +
                '.dl-handover-btn:hover{filter:brightness(1.06);transform:translateY(-1px)}' +
                '.dl-handover-btn[data-loading="1"]{opacity:.72;cursor:wait;transform:none}' +
                '.dl-handover-toast{position:fixed;left:50%;top:26px;transform:translateX(-50%);z-index:2147483000;max-width:86vw;padding:10px 20px;border-radius:10px;' +
                'background:#14284d;color:#fff;font-size:13px;line-height:1.6;font-family:"Microsoft YaHei",system-ui,sans-serif;box-shadow:0 10px 30px rgba(8,22,46,.3)}' +
                '.dl-handover-toast.is-err{background:#b42318}';
            (document.head || document.documentElement).appendChild(st);
        }
        function toast(msg, isErr) {
            var box = document.createElement('div');
            box.className = 'dl-handover-toast' + (isErr ? ' is-err' : '');
            box.textContent = String(msg || '');
            document.body.appendChild(box);
            window.setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 2800);
        }
        function getToken() {
            try { return String(localStorage.getItem('token') || '').replace(/^"|"$/g, ''); } catch (e) { return ''; }
        }
        function isAdmin() {
            return isOfflineSuperAdmin();
        }
        function removeButtons() {
            var list = document.querySelectorAll('[data-dl-handover]');
            for (var i = 0; i < list.length; i++) {
                if (list[i].parentNode) list[i].parentNode.removeChild(list[i]);
            }
        }
        var pending = {};
        function openSession(sid) {
            try {
                var useStore = window.__dlImUiStore;
                if (typeof useStore === 'function') {
                    var ui = useStore();
                    if (ui && typeof ui.openContactDialog === 'function') {
                        var opened = ui.openContactDialog({ kind: 'session', scene: 'session', sessionId: Number(sid), sessionType: 'group', chatId: 0 });
                        if (opened !== false) return true;
                    }
                }
            } catch (e) {}
            return false;
        }
        function handleClick(btn) {
            var key = btn.getAttribute('data-order-id') ? 'id:' + btn.getAttribute('data-order-id') : 'no:' + btn.getAttribute('data-order-no');
            if (pending[key]) return;
            pending[key] = 1;
            btn.setAttribute('data-loading', '1');
            btn.disabled = true;
            var oldText = btn.textContent;
            btn.textContent = '对接中...';
            var payload = {};
            if (btn.getAttribute('data-order-id')) payload.order_id = Number(btn.getAttribute('data-order-id'));
            else payload.order_no = btn.getAttribute('data-order-no') || '';
            fetch('/api/xilumarket.order/handover', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'token': getToken() },
                body: JSON.stringify(payload)
            }).then(function (r) { return r.json(); }).then(function (res) {
                if (res && Number(res.code) === 1 && res.data && Number(res.data.session_id) > 0) {
                    var data = res.data;
                    toast('已创建上号对接群聊：' + (data.title || ''));
                    var sid = Number(data.session_id);
                    var opened = openSession(sid);
                    pending[key] = 0;
                    btn.disabled = false;
                    btn.removeAttribute('data-loading');
                    btn.textContent = oldText;
                    if (!opened) {
                        setTimeout(function () {
                            window.location.href = '/profile/messages?session_id=' + sid + '&session_type=group&chat_id=0';
                        }, 500);
                    }
                    return;
                }
                toast((res && res.msg) || '创建群聊失败', true);
                pending[key] = 0;
                btn.disabled = false;
                btn.removeAttribute('data-loading');
                btn.textContent = oldText;
            }).catch(function () {
                toast('网络异常，请稍后重试', true);
                pending[key] = 0;
                btn.disabled = false;
                btn.removeAttribute('data-loading');
                btn.textContent = oldText;
            });
        }
        function makeButton(attrs) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'dl-handover-btn';
            btn.setAttribute('data-dl-handover', '1');
            if (attrs.orderId) btn.setAttribute('data-order-id', String(attrs.orderId));
            if (attrs.orderNo) btn.setAttribute('data-order-no', String(attrs.orderNo));
            btn.textContent = '上号对接';
            btn.addEventListener('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                handleClick(btn);
            });
            return btn;
        }
        function scan() {
            ensureStyle();
            if (isAdmin() || !getToken()) { removeButtons(); return; }
            var path = String(window.location.pathname || '');
            if (/^\/profile\/(my-buy|my-sale)\/?$/.test(path)) {
                var cards = document.querySelectorAll('.order-card');
                for (var i = 0; i < cards.length; i++) {
                    var card = cards[i];
                    var actions = card.querySelector('.actions');
                    if (!actions) continue;
                    var existing = actions.querySelector('[data-dl-handover]');
                    if (existing) continue;
                    var noEl = card.querySelector('.order-no');
                    var text = noEl ? String(noEl.textContent || '').replace(/^\s*订单号\s*/, '').trim() : '';
                    if (!/^[A-Za-z0-9_-]{3,}$/.test(text)) continue;
                    actions.appendChild(makeButton({ orderNo: text }));
                }
                return;
            }
            var m = path.match(/^\/profile\/(?:buy-order|sale-order)\/(\d+)\/?$/);
            if (m) {
                var oid = Number(m[1]) || 0;
                var host = document.querySelector('.status-card .status-actions') || document.querySelector('.status-actions');
                if (host && oid > 0 && !host.querySelector('[data-dl-handover]')) {
                    host.appendChild(makeButton({ orderId: oid }));
                }
                return;
            }
            removeButtons();
        }
        var timer = 0;
        function schedule() {
            if (timer) return;
            timer = window.setTimeout(function () { timer = 0; try { scan(); } catch (e) {} }, 120);
        }
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
        else schedule();
        window.setInterval(function () { try { scan(); } catch (e) {} }, 700);
        if (window.MutationObserver && document.documentElement) {
            try { new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
        }
        window.addEventListener('resize', schedule);
    })();

    // 离线版标记
    window.__MDDJ_OFFLINE__ = true;
})();
