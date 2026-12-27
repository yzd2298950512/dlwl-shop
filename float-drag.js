/* 抽奖悬浮图标：支持全站自由拖动（指针 / 鼠标 / 触屏，含微信内置浏览器），位置按站点本地记忆 */
(function () {
  'use strict';
  var KEY = 'dl_lottery_float_pos_v1';
  var SEL = '.lottery-float-entry';
  var TOL = 6;

  function loadPos() {
    try {
      var p = JSON.parse(localStorage.getItem(KEY) || '{"x":0,"y":0}');
      return { x: Number(p.x) || 0, y: Number(p.y) || 0 };
    } catch (e) { return { x: 0, y: 0 }; }
  }
  function savePos(p) {
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) {}
  }

  var pos = loadPos();
  var boundSet = typeof WeakSet === 'function' ? new WeakSet() : null;
  var isBound = function (el) { return boundSet ? boundSet.has(el) : el.__dlDragBound === true; };
  var markBound = function (el) { if (boundSet) boundSet.add(el); else el.__dlDragBound = true; };

  function clamp(el, p) {
    var r = el.getBoundingClientRect();
    var baseLeft = r.left - pos.x;
    var baseTop = r.top - pos.y;
    var minX = -baseLeft + 4, maxX = window.innerWidth - baseLeft - r.width - 4;
    var minY = -baseTop + 4, maxY = window.innerHeight - baseTop - r.height - 4;
    return {
      x: Math.min(Math.max(p.x, minX), Math.max(minX, maxX)),
      y: Math.min(Math.max(p.y, minY), Math.max(minY, maxY))
    };
  }

  function apply(el, p) {
    el.style.setProperty('transform', 'translate(' + p.x + 'px, ' + p.y + 'px)', 'important');
    el.style.setProperty('transition', 'none', 'important');
    el.style.setProperty('touch-action', 'none', 'important');
    el.style.setProperty('-ms-touch-action', 'none', 'important');
    el.style.setProperty('user-select', 'none', 'important');
    el.style.setProperty('-webkit-user-select', 'none', 'important');
  }

  function bind(el) {
    if (!el || isBound(el)) return;
    markBound(el);
    el.style.cursor = 'grab';
    pos = clamp(el, loadPos());
    apply(el, pos);

    var active = null;

    function start(x, y, src) {
      active = { sx: x, sy: y, bx: pos.x, by: pos.y, moved: false, src: src };
    }
    function moveTo(x, y, ev) {
      if (!active) return;
      var dx = x - active.sx, dy = y - active.sy;
      if (!active.moved && Math.abs(dx) + Math.abs(dy) > TOL) {
        active.moved = true;
        el.style.cursor = 'grabbing';
      }
      if (!active.moved) return;
      if (ev && ev.cancelable) ev.preventDefault();
      pos = clamp(el, { x: active.bx + dx, y: active.by + dy });
      apply(el, pos);
    }
    function end() {
      if (!active) return;
      var moved = active.moved;
      active = null;
      el.style.cursor = 'grab';
      if (moved) {
        savePos(pos);
        var stop = function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          el.removeEventListener('click', stop, true);
        };
        el.addEventListener('click', stop, true);
      }
    }

    /* 触屏优先：微信 / 手机浏览器里滚动会打断 pointer 事件，直接接管 touch */
    el.addEventListener('touchstart', function (e) {
      var t = e.touches[0];
      if (!t) return;
      start(t.clientX, t.clientY, 'touch');
    }, { passive: true });
    el.addEventListener('touchmove', function (e) {
      if (!active || active.src !== 'touch') return;
      var t = e.touches[0];
      if (!t) return;
      if (e.cancelable) e.preventDefault();
      moveTo(t.clientX, t.clientY, e);
    }, { passive: false });
    el.addEventListener('touchend', function () { if (active && active.src === 'touch') end(); });
    el.addEventListener('touchcancel', function () { if (active && active.src === 'touch') end(); });

    if (window.PointerEvent) {
      el.addEventListener('pointerdown', function (e) {
        if (active) return;
        if (e.pointerType === 'touch') return;
        if (e.button && e.button !== 0) return;
        start(e.clientX, e.clientY, 'pointer');
        try { el.setPointerCapture(e.pointerId); } catch (err) {}
      });
      el.addEventListener('pointermove', function (e) {
        if (!active || active.src !== 'pointer') return;
        moveTo(e.clientX, e.clientY, e);
      });
      el.addEventListener('pointerup', function () { if (active && active.src === 'pointer') end(); });
      el.addEventListener('pointercancel', function () { if (active && active.src === 'pointer') end(); });
    }

    if (!window.PointerEvent) {
      el.addEventListener('mousedown', function (e) {
        if (e.button !== 0) return;
        start(e.clientX, e.clientY, 'mouse');
      });
      document.addEventListener('mousemove', function (e) {
        if (active && active.src === 'mouse') moveTo(e.clientX, e.clientY, e);
      });
      document.addEventListener('mouseup', function () { if (active && active.src === 'mouse') end(); });
    }
  }

  function scan(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.matches && root.matches(SEL)) bind(root);
    if (root.querySelectorAll) {
      var list = root.querySelectorAll(SEL);
      for (var i = 0; i < list.length; i++) bind(list[i]);
    }
  }

  function start() {
    scan(document.body);
    if (typeof MutationObserver === 'function') {
      new MutationObserver(function (list) {
        for (var i = 0; i < list.length; i++) {
          var added = list[i].addedNodes;
          for (var j = 0; j < added.length; j++) scan(added[j]);
        }
      }).observe(document.body, { childList: true, subtree: true });
    }
    window.addEventListener('resize', function () {
      var el = document.querySelector(SEL);
      if (!el) return;
      pos = clamp(el, pos);
      apply(el, pos);
      savePos(pos);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
