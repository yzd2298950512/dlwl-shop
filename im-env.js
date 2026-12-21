// 由 pc_web/scripts/sync-im-config.mjs 根据 .env 自动生成
window.__IM_ENV__ = window.__IM_ENV__ || {
  VITE_IM_BASE_URL: 'trans.mddjclub.com',
  VITE_API_BASE: 'https://trans.mddjclub.com/api',
};

// The deployed legacy IM bundle opens order links in a new window. When it is
// embedded by the legacy /im route, hand only order-detail links back to the
// host app and let its Vue router preserve the surrounding chrome.
(() => {
  if (window.parent === window) return;
  const nativeOpen = window.open;
  window.open = function (url) {
    try {
      const target = new URL(String(url || ''), window.location.href);
      const isMobile = window.matchMedia('(max-width: 768px)').matches;
      if (isMobile && /^\/profile\/(?:buy-order|sale-order)\/\d+(?:\/|$)/.test(target.pathname)) {
        window.parent.postMessage({
          type: 'fastim-site-redirect',
          path: `${target.pathname}${target.search}${target.hash}`,
        }, '*');
        return null;
      }
    } catch (error) {
      // Keep the legacy open behavior when the supplied URL cannot be parsed.
    }
    return nativeOpen.apply(window, arguments);
  };
})();
