/* 发布出租页 · 账号信息识别（按照《三角洲账号评估 0.2》模板与规则）
 * 在「01 选择分类」之前注入识别卡片，粘贴模板文本后自动提取并填入下方表单。
 */
(function () {
  'use strict';
  if (window.__DL_ACCOUNT_RECOGNIZE_INIT__) return;
  window.__DL_ACCOUNT_RECOGNIZE_INIT__ = true;

  var CARD_ID = 'dl-account-recognize';
  var STYLE_ID = 'dl-account-recognize-style';
  var FILL_SEQ = [
    { key: 'gold_coin', names: ['纯币'], type: 'input' },
    { key: 'awm', names: ['AWM', 'AWM子弹'], type: 'input' },
    { key: 'six_head', names: ['6头（满耐）', '6头'], type: 'input' },
    { key: 'six_armor', names: ['6甲（满耐）', '6甲'], type: 'input' },
    { key: 'other_red_egg', names: ['红蛋（组）', '红蛋'], type: 'input' },
    { key: 'coffee_bean', names: ['咖啡豆'], type: 'input' },
    { key: 'knife_skin', names: ['近战武器'], type: 'multi' },
    { key: 'red_skin', names: ['武器皮肤'], type: 'multi' },
    { key: 'gold_skin', names: ['干员皮肤'], type: 'multi' }
  ];

  var state = {
    pending: false,
    lastText: '',
    touched: [],
    retryTimer: null,
    syncing: false,
    orderPort: ''
  };

  function cleanText(s) {
    return String(s == null ? '' : s).replace(/\s+/g, '').trim();
  }
  function normalizeLabel(s) {
    return String(s == null ? '' : s)
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/[\s\u3000⭐★☆✦✧✅●○•·\-—]/g, '')
      .toLowerCase();
  }
  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function round2(n) { return Math.round(Number(n) * 100) / 100; }

  /* ---------------- 解析（与《三角洲账号评估 0.2》一致） ---------------- */
  function parseAccountMap(text) {
    var map = {};
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var raw = String(line || '').replace(/^[\s\u3000⭐★☆✦✧✅●○•·\-—]+/, '').replace(/^\d{1,2}\s*[.、)）]\s*/, '').trim();
      if (!raw) return;
      var m = raw.match(/^([^:：]{1,26})\s*[:：]\s*(.*)$/);
      if (!m) return;
      var key = normalizeLabel(m[1]);
      var val = String(m[2] || '').trim().replace(/(?:\s*\{[^{}]*\})+\s*$/, '').trim();
      if (!key) return;
      if (!(key in map) || map[key] === '') map[key] = val;
    });
    return map;
  }
  function getMapVal(map, labels) {
    for (var i = 0; i < labels.length; i++) {
      var k = normalizeLabel(labels[i]);
      if (Object.prototype.hasOwnProperty.call(map, k) && map[k] !== '') return map[k];
    }
    return '';
  }
  function parseCoinToM(v) {
    var s = String(v == null ? '' : v).replace(/[,\s，]/g, '');
    if (!s || /^(无|没有|暂无)$/.test(s)) return 0;
    var m = s.match(/(\d+(?:\.\d+)?)\s*(亿|万|w|m)?/i);
    if (!m) return 0;
    var n = parseFloat(m[1]);
    if (!isFinite(n) || n < 0) return 0;
    var unit = String(m[2] || '').toLowerCase();
    if (unit === '亿') return round2(n * 100);
    if (unit === '万' || unit === 'w') return round2(n / 100);
    return round2(n);
  }
  function pickInt(v) {
    var m = String(v == null ? '' : v).replace(/,/g, '').match(/-?\d+/);
    if (!m) return null;
    var n = parseInt(m[0], 10);
    return isFinite(n) ? n : null;
  }
  function pickNumber(v) {
    var m = String(v == null ? '' : v).replace(/,/g, '').match(/\d+(?:\.\d+)?/);
    if (!m) return null;
    var n = parseFloat(m[0]);
    return isFinite(n) ? n : null;
  }
  function pickTimes(v) {
    var out = [];
    var re = /(\d{1,2})\s*[:：]\s*(\d{1,2})/g;
    var m;
    while ((m = re.exec(String(v == null ? '' : v))) !== null) {
      var hh = parseInt(m[1], 10), mm = parseInt(m[2], 10);
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        out.push((hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm);
      }
    }
    return out;
  }
  function splitSkins(raw) {
    return String(raw == null ? '' : raw)
      .split(/[、,，\/／|｜;；\s]+/)
      .map(function (s) { return String(s || '').trim(); })
      .filter(function (s) { return s && s !== '无' && !/^无[（(]/.test(s); });
  }

  /* ---------------- DOM 注入 ---------------- */
  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#' + CARD_ID + '.dl-ar-card{background:#fff;border:1px solid #f2e3ec;border-radius:18px;padding:22px 24px 20px;margin:0 0 20px;box-shadow:0 8px 26px rgba(92,41,74,.06);font-family:inherit;box-sizing:border-box;width:100%;}',
      '#' + CARD_ID + ' .dl-ar-head{display:flex;align-items:center;gap:10px;margin:0 0 13px;}',
      '#' + CARD_ID + ' .dl-ar-icon{width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;flex:none;}',
      '#' + CARD_ID + ' .dl-ar-title{margin:0;font-size:20px;font-weight:800;color:#e4589b;letter-spacing:.4px;line-height:1.25;}',
      '#' + CARD_ID + ' .dl-ar-divider{height:1px;background:linear-gradient(90deg,#f4dbe8,#f8eef4 65%,rgba(248,238,244,0));margin:0 0 16px;}',
      '#' + CARD_ID + ' .dl-ar-textarea{display:block;width:100%;box-sizing:border-box;min-height:112px;resize:vertical;border:1.5px solid #eadfe5;border-radius:12px;background:#fbf8fa;color:#4a3a45;font-size:14px;line-height:1.75;padding:12px 14px;outline:none;transition:border-color .2s,box-shadow .2s,background .2s;font-family:inherit;}',
      '#' + CARD_ID + ' .dl-ar-textarea::placeholder{color:#b9a7b5;}',
      '#' + CARD_ID + ' .dl-ar-textarea:focus{border-color:#e9a8c8;background:#fff;box-shadow:0 0 0 3px rgba(228,88,155,.08);}',
      '#' + CARD_ID + ' .dl-ar-actions{display:flex;gap:14px;margin-top:14px;}',
      '#' + CARD_ID + ' .dl-ar-btn{flex:1 1 0;height:44px;border-radius:12px;border:1.5px solid #edd5e2;background:#fff;color:#856d7e;font-size:15px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:all .2s;font-family:inherit;outline:none;}',
      '#' + CARD_ID + ' .dl-ar-btn:hover{border-color:#e9a8c8;color:#d94f92;background:#fffafd;}',
      '#' + CARD_ID + ' .dl-ar-btn:active{transform:scale(.985);}',
      '#' + CARD_ID + ' .dl-ar-btn--primary{color:#d94f92;background:#fff6fb;border-color:#f0c3da;}',
      '#' + CARD_ID + ' .dl-ar-bolt{font-size:16px;line-height:1;}',
      '#' + CARD_ID + ' .dl-ar-result{margin-top:14px;display:none;background:#fff8fc;border:1px dashed #efc7dc;border-radius:12px;padding:12px 14px;color:#6b5463;font-size:13px;line-height:1.9;}',
      '#' + CARD_ID + ' .dl-ar-result.is-show{display:block;}',
      '#' + CARD_ID + ' .dl-ar-result-title{font-weight:800;color:#d94f92;margin-bottom:4px;font-size:14px;}',
      '#' + CARD_ID + ' .dl-ar-row{display:flex;gap:8px;align-items:flex-start;}',
      '#' + CARD_ID + ' .dl-ar-k{color:#a58b9a;flex:none;min-width:82px;}',
      '#' + CARD_ID + ' .dl-ar-v{color:#4f3b49;font-weight:600;word-break:break-all;}',
      '#' + CARD_ID + ' .dl-ar-warn{color:#c9782f;}',
      '#' + CARD_ID + ' .dl-ar-err{color:#d9534f;font-weight:600;}',
      '#' + CARD_ID + ' .dl-ar-sub{margin-top:6px;padding-top:6px;border-top:1px dashed #f0d5e3;color:#8d7483;font-weight:500;}',
      '@media (min-width:769px){.publish-idle-page .form-grid--account>.field.dl-total-assets-field{grid-column:span 6;}}',
      '.dl-total-assets-tip{margin-top:10px;padding:9px 11px;border:1px solid #f8e3c4;border-radius:10px;background:#fff9ec;color:#8a6d3b;font-size:12px;line-height:1.65;box-sizing:border-box;}',
      '.dl-total-assets-tip-title{font-weight:700;color:#d48806;margin-bottom:2px;}',
      '@media (max-width:768px){#' + CARD_ID + '.dl-ar-card{padding:15px 14px 14px;border-radius:14px;margin-bottom:14px;}#' + CARD_ID + ' .dl-ar-title{font-size:17px;}#' + CARD_ID + ' .dl-ar-icon{width:22px;height:22px;}#' + CARD_ID + ' .dl-ar-textarea{min-height:96px;font-size:13px;padding:10px 12px;}#' + CARD_ID + ' .dl-ar-btn{height:42px;font-size:14px;}#' + CARD_ID + ' .dl-ar-actions{gap:10px;}}'
    ].join('\n');
    document.head.appendChild(st);
  }

  var ICON_SVG = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><defs><linearGradient id="dlArGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#59a6ff"/><stop offset="1" stop-color="#e4589b"/></linearGradient></defs><rect x="2.2" y="4.5" width="19.6" height="15" rx="3.2" fill="url(#dlArGrad)"/><circle cx="8.3" cy="10.2" r="2.1" fill="#fff"/><path d="M4.9 15.8c.4-1.7 1.7-2.6 3.4-2.6s3 .9 3.4 2.6" fill="#fff"/><rect x="13.3" y="9" width="6" height="1.6" rx=".8" fill="#fff" opacity=".95"/><rect x="13.3" y="12.1" width="4.5" height="1.6" rx=".8" fill="#fff" opacity=".82"/></svg>';

  function buildCard() {
    injectStyle();
    var card = document.createElement('div');
    card.id = CARD_ID;
    card.className = 'dl-ar-card';
    card.innerHTML =
      '<div class="dl-ar-head">' +
        '<span class="dl-ar-icon">' + ICON_SVG + '</span>' +
        '<h3 class="dl-ar-title">账号信息识别</h3>' +
      '</div>' +
      '<div class="dl-ar-divider"></div>' +
      '<textarea id="dl-ar-input" class="dl-ar-textarea" spellcheck="false" placeholder="粘贴 ⭐流动资产 / ⭐纯币 / ⭐AWM / ⭐满耐6头 / ⭐满耐6甲 / ⭐皮肤 等模板内容，粘贴后自动提取并填入左侧"></textarea>' +
      '<div class="dl-ar-actions">' +
        '<button type="button" id="dl-ar-parse" class="dl-ar-btn dl-ar-btn--primary"><span class="dl-ar-bolt">⚡</span>识别并填充</button>' +
        '<button type="button" id="dl-ar-clear" class="dl-ar-btn">清空</button>' +
      '</div>' +
      '<div id="dl-ar-result" class="dl-ar-result"></div>';

    var ta = card.querySelector('#dl-ar-input');
    var btnParse = card.querySelector('#dl-ar-parse');
    var btnClear = card.querySelector('#dl-ar-clear');
    var timer = null;

    ta.addEventListener('input', function () {
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () { runRecognize(false); }, 550);
    });
    ta.addEventListener('paste', function () {
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () { runRecognize(false); }, 120);
    });
    btnParse.addEventListener('click', function () { runRecognize(true); });
    btnClear.addEventListener('click', clearAll);
    return card;
  }

  function getRoot() {
    return document.querySelector('.publish-idle-page');
  }
  function getCard() {
    var c = document.getElementById(CARD_ID);
    if (c && getRoot() && getRoot().contains(c)) return c;
    return null;
  }
  function markTotalAssetsField() {
    var root = getRoot();
    if (!root) return;
    var el = root.querySelector('[data-publish-field="total_assets"]');
    if (!el) return;
    var wrap = el.closest ? el.closest('.field') : null;
    if (wrap && !wrap.classList.contains('dl-total-assets-field')) wrap.classList.add('dl-total-assets-field');
    if (!el.querySelector('.dl-total-assets-tip')) {
      var tip = document.createElement('div');
      tip.className = 'dl-total-assets-tip';
      tip.innerHTML = '<div class="dl-total-assets-tip-title">流动资产总数说明</div><div>填写仓库全部流动资产总数（单位 M，1M=100万，1亿=100M），仅独立填写，不影响纯币和估价。</div>';
      el.appendChild(tip);
    }
  }
  function tryInject() {
    var root = getRoot();
    if (!root) return;
    if (getCard()) {
      markTotalAssetsField();
      return;
    }
    var old = document.getElementById(CARD_ID);
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var anchor = root.querySelector('.card--category');
    if (!anchor) {
      var heads = root.querySelectorAll('.section-head');
      for (var i = 0; i < heads.length; i++) {
        if (cleanText(heads[i].textContent).indexOf('选择分类') !== -1) {
          anchor = heads[i].closest ? (heads[i].closest('.card') || heads[i].parentElement) : heads[i].parentElement;
          break;
        }
      }
    }
    if (!anchor || !anchor.parentNode) return;
    var card = buildCard();
    anchor.parentNode.insertBefore(card, anchor);
    markTotalAssetsField();
  }

  /* ---------------- 字段定位与写入 ---------------- */
  function findField(key, names) {
    var root = getRoot();
    if (!root) return null;
    var el = root.querySelector('[data-publish-field="' + key + '"]');
    if (el) return el;
    var labels = root.querySelectorAll('.label, .consumable-name, label');
    var firstExact = null, firstLoose = null;
    for (var i = 0; i < labels.length; i++) {
      var lab = labels[i];
      if (lab.closest && lab.closest('#' + CARD_ID)) continue;
      var txt = normalizeLabel(lab.textContent);
      if (!txt) continue;
      for (var j = 0; j < names.length; j++) {
        var n = normalizeLabel(names[j]);
        if (!n) continue;
        if (txt === n) {
          if (!firstExact) firstExact = lab;
        } else if (txt.indexOf(n) !== -1 || n.indexOf(txt) !== -1) {
          if (!firstLoose) firstLoose = lab;
        }
      }
    }
    var target = firstExact || firstLoose;
    if (!target) return null;
    return (target.closest && (target.closest('.field') || target.closest('.consumable-card'))) || target.parentElement;
  }

  function setRawInput(input, value) {
    if (!input) return false;
    var str = String(value == null ? '' : value);
    try {
      var proto = input.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      var desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) desc.set.call(input, str); else input.value = str;
    } catch (e) { input.value = str; }
    try {
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (e) {}
    return true;
  }
  function setInputValue(box, value) {
    if (!box) return false;
    var input = box.querySelector('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), textarea');
    if (!input) return false;
    return setRawInput(input, value);
  }
  function setInputByKey(key, names, value) {
    var box = findField(key, names);
    if (!box) return false;
    if (!box.querySelector('input, textarea')) return false;
    return setInputValue(box, value);
  }
  function fieldReady() {
    var root = getRoot();
    if (!root) return false;
    if (root.querySelector('[data-publish-field="gold_coin"]')) return true;
    var labels = root.querySelectorAll('.label');
    for (var i = 0; i < labels.length; i++) {
      if (normalizeLabel(labels[i].textContent) === '纯币') return true;
    }
    return false;
  }
  function getChips(box) {
    if (!box) return [];
    return Array.prototype.slice.call(box.querySelectorAll('button.chip, button.radio-item'));
  }
  function isChipActive(btn) {
    return /(^|\s)active(\s|$)/.test(String(btn.className || '')) || btn.getAttribute('aria-pressed') === 'true';
  }
  function clickChip(btn) {
    try { btn.click(); } catch (e) {}
  }
  function touchKey(key, names, kind) {
    for (var i = 0; i < state.touched.length; i++) {
      if (state.touched[i].key === key) return;
    }
    state.touched.push({ key: key, names: names, kind: kind });
  }

  function setSingleChip(key, names, labelName, match, valueText) {
    var box = findField(key, names);
    if (!box) return { ok: false, reason: 'no_field' };
    var chips = getChips(box);
    if (!chips.length) return { ok: false, reason: 'no_option' };
    var target = null;
    for (var i = 0; i < chips.length; i++) {
      var t = cleanText(chips[i].textContent);
      if (match(t)) { target = chips[i]; break; }
    }
    if (!target) return { ok: false, reason: 'no_option', options: chips.map(function (c) { return cleanText(c.textContent); }) };
    if (!isChipActive(target)) clickChip(target);
    touchKey(key, names, 'single');
    return { ok: true, shown: labelName + ' ' + valueText, value: cleanText(target.textContent) };
  }

  function matchRankChip(val) {
    var v = normalizeLabel(val).replace(/段位/g, '');
    if (!v) return function () { return false; };
    return function (t) {
      var n = normalizeLabel(t);
      return n === v || n.indexOf(v) !== -1 || v.indexOf(n) !== -1;
    };
  }
  function matchLevelChip(n, prefix) {
    var num = pickInt(n);
    if (num === null) return function () { return false; };
    return function (t) {
      var x = pickInt(t);
      return x !== null && Number(x) === num && (prefix ? cleanText(t).indexOf(prefix) !== -1 : true);
    };
  }
  function resolveLoginMethod(val) {
    var v = String(val || '').toLowerCase();
    if (!v) return '';
    if (v.indexOf('扫码') !== -1) {
      if (v.indexOf('qq') !== -1) return 'Q扫码';
      return 'V扫码';
    }
    if (v.indexOf('账密') !== -1 || v.indexOf('密码') !== -1) {
      if (v.indexOf('vx') !== -1 || v.indexOf('微信') !== -1) return '微信账密';
      return 'QQ账密';
    }
    return '';
  }
  function matchLoginChip(val) {
    var v = String(val || '').toLowerCase();
    var needScan = v.indexOf('扫码') !== -1;
    var needVx = v.indexOf('vx') !== -1 || v.indexOf('微信') !== -1 || v.indexOf('v区') !== -1;
    var needQq = v.indexOf('qq') !== -1 || v.indexOf('q区') !== -1;
    return function (t) {
      var n = String(t || '').toLowerCase();
      var scan = n.indexOf('扫码') !== -1;
      if (needScan !== scan) return false;
      if (needVx) return n.indexOf('vx') !== -1 || n.indexOf('微信') !== -1;
      if (needQq) return n.indexOf('qq') !== -1;
      return n.indexOf('账密') !== -1 || n.indexOf('密码') !== -1;
    };
  }
  function matchRealnameChip(val) {
    var v = cleanText(val);
    if (!v) return function () { return false; };
    var isNo = v.indexOf('不是') !== -1 || v === '否' || v.indexOf('非本人') !== -1 || v.indexOf('未实名') !== -1;
    var isHardNo = v.indexOf('不可') !== -1 || v.indexOf('不能') !== -1;
    if (!isNo) return function (t) { var n = cleanText(t); return n.indexOf('是本人') !== -1 || n === '是' || n.indexOf('已实名') !== -1; };
    if (isHardNo) return function (t) { return cleanText(t).indexOf('不可') !== -1; };
    return function (t) { var n = cleanText(t); return n.indexOf('可协助') !== -1 && n.indexOf('不可') === -1; };
  }

  function getSkinBoxes() {
    return [
      { key: 'knife_skin', names: ['近战武器'] },
      { key: 'red_skin', names: ['武器皮肤'] },
      { key: 'gold_skin', names: ['干员皮肤'] }
    ].map(function (x) {
      return { key: x.key, names: x.names, box: findField(x.key, x.names) };
    });
  }
  function fillSkins(raw) {
    var tokens = splitSkins(raw);
    if (!tokens.length) return { filled: [], unmatched: [], foundBox: false };
    var groups = getSkinBoxes();
    var foundBox = false;
    var desiredByKey = {};
    var unmatched = [];
    var filledNames = [];
    function addDesired(key, name) {
      desiredByKey[key] = desiredByKey[key] || [];
      if (desiredByKey[key].indexOf(name) === -1) desiredByKey[key].push(name);
      if (filledNames.indexOf(name) === -1) filledNames.push(name);
    }
    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      var matchedSome = false;
      // 第一轮：完全匹配
      for (var g = 0; g < groups.length; g++) {
        if (!groups[g].box) continue;
        foundBox = true;
        var chips = getChips(groups[g].box);
        for (var c = 0; c < chips.length; c++) {
          var t = cleanText(chips[c].textContent);
          if (!t || t === '无' || /^无[（(]/.test(t)) continue;
          if (t === tok) { addDesired(groups[g].key, t); matchedSome = true; }
        }
      }
      // 第二轮：包含匹配（如“红狼-电锯惊魂”等）
      if (!matchedSome) {
        for (var g2 = 0; g2 < groups.length; g2++) {
          if (!groups[g2].box) continue;
          var chips2 = getChips(groups[g2].box);
          for (var c2 = 0; c2 < chips2.length; c2++) {
            var t2 = cleanText(chips2[c2].textContent);
            if (!t2 || t2.length < 2 || t2 === '无' || /^无[（(]/.test(t2)) continue;
            if (tok.indexOf(t2) !== -1 || (t2.indexOf(tok) !== -1 && tok.length >= 2)) {
              addDesired(groups[g2].key, t2);
              matchedSome = true;
            }
          }
        }
      }
      if (!matchedSome) unmatched.push(tok);
    }
    if (!foundBox) return { filled: [], unmatched: tokens, foundBox: false, noChipBox: false };
    var hasChipBox = false;
    for (var chk = 0; chk < groups.length; chk++) {
      if (groups[chk].box && getChips(groups[chk].box).length > 0) { hasChipBox = true; break; }
    }
    if (!hasChipBox) return { filled: [], unmatched: tokens, foundBox: true, noChipBox: true };
    for (var g3 = 0; g3 < groups.length; g3++) {
      var grp = groups[g3];
      if (!grp.box) continue;
      var chipsAll = getChips(grp.box);
      if (!chipsAll.length) continue;
      var desired = desiredByKey[grp.key] || [];
      var activeBefore = [];
      for (var p = 0; p < chipsAll.length; p++) {
        if (isChipActive(chipsAll[p])) activeBefore.push(cleanText(chipsAll[p].textContent));
      }
      // 先取消不在目标集合中的已选项
      for (var a = 0; a < chipsAll.length; a++) {
        var txt = cleanText(chipsAll[a].textContent);
        if (activeBefore.indexOf(txt) !== -1 && desired.indexOf(txt) === -1) clickChip(chipsAll[a]);
      }
      // 再选中目标项（只点击此前未选中的）
      for (var d = 0; d < desired.length; d++) {
        if (activeBefore.indexOf(desired[d]) !== -1) continue;
        for (var b = 0; b < chipsAll.length; b++) {
          if (cleanText(chipsAll[b].textContent) === desired[d]) { clickChip(chipsAll[b]); break; }
        }
      }
      // 没有目标皮肤时选择「无」，确保必填项已填
      if (!desired.length) {
        var onlyNone = activeBefore.length === 1 && (activeBefore[0] === '无' || /^无[（(]/.test(activeBefore[0]));
        if (!onlyNone) {
          for (var f = 0; f < chipsAll.length; f++) {
            var ft = cleanText(chipsAll[f].textContent);
            if (ft === '无' || /^无[（(]/.test(ft)) { clickChip(chipsAll[f]); break; }
          }
        }
      }
      touchKey(grp.key, grp.names, 'multi');
    }
    return { filled: filledNames, unmatched: unmatched, foundBox: true, noChipBox: false };
  }

  /* ---------------- 02 账号信息：流动资产总数 ---------------- */
  var LIQ_CLASS = 'dl-liq-field';
  function getGoldFieldBox() {
    var root = getRoot();
    if (!root) return null;
    return root.querySelector('[data-publish-field="gold_coin"]');
  }
  function getLiquidField() {
    var root = getRoot();
    if (!root) return null;
    var el = root.querySelector('.' + LIQ_CLASS);
    return el && el.parentNode ? el : null;
  }
  function getLiquidInput() {
    var lf = getLiquidField();
    return lf ? lf.querySelector('input') : null;
  }
  function setLiquidValue(v) {
    var lf = getLiquidField();
    if (!lf) lf = ensureLiquidField();
    var inp = lf ? lf.querySelector('input') : null;
    if (inp) inp.value = (v == null || v === '') ? '' : String(v);
  }
  function syncLiquidFromGold() {
    var inp = getLiquidInput();
    if (!inp) return;
    if (document.activeElement === inp) return;
    var gold = getGoldFieldBox();
    var gi = gold ? gold.querySelector('input') : null;
    var val = gi ? String(gi.value || '') : '';
    if (inp.value !== val) inp.value = val;
  }
  function ensureLiquidField() {
    var root = getRoot();
    if (!root) return null;
    var gold = getGoldFieldBox();
    if (!gold) return null;
    var existing = getLiquidField();
    if (existing) {
      syncLiquidFromGold();
      return existing;
    }
    var goldWrap = gold.closest ? (gold.closest('.field') || gold.parentElement) : gold.parentElement;
    if (!goldWrap || !goldWrap.parentNode) return null;
    var clone = goldWrap.cloneNode(true);
    clone.classList.add(LIQ_CLASS);
    clone.removeAttribute('id');
    var inner = clone.querySelector('[data-publish-field]');
    if (inner) {
      inner.removeAttribute('data-publish-field');
      inner.setAttribute('data-dl-liquid-total', '1');
    }
    var label = clone.querySelector('.label');
    if (label) {
      label.classList.remove('required');
      var spans = label.querySelectorAll('span');
      var renamed = false;
      for (var i = 0; i < spans.length; i++) {
        if (cleanText(spans[i].textContent) === '纯币') {
          spans[i].textContent = '流动资产总数';
          renamed = true;
          break;
        }
      }
      if (!renamed) {
        var sp = document.createElement('span');
        sp.textContent = '流动资产总数';
        label.appendChild(sp);
      }
    }
    var qmarks = clone.querySelectorAll('.qmark');
    for (var q = 0; q < qmarks.length; q++) {
      if (qmarks[q].parentNode) qmarks[q].parentNode.removeChild(qmarks[q]);
    }
    var clearIcons = clone.querySelectorAll('.el-input__clear');
    for (var c = 0; c < clearIcons.length; c++) clearIcons[c].style.display = 'none';
    var inp = clone.querySelector('input');
    if (inp) {
      inp.removeAttribute('id');
      inp.removeAttribute('aria-describedby');
      inp.removeAttribute('aria-valuenow');
      inp.setAttribute('type', 'text');
      inp.setAttribute('inputmode', 'decimal');
      inp.setAttribute('autocomplete', 'off');
      inp.setAttribute('maxlength', '12');
      inp.setAttribute('placeholder', '请输入');
      inp.removeAttribute('min');
      inp.removeAttribute('max');
      inp.removeAttribute('step');
      inp.classList.add('dl-liq-input');
      inp.value = '';
    }
    if (inner) {
      var kids = Array.prototype.slice.call(inner.children);
      for (var k = 0; k < kids.length; k++) {
        var ch = kids[k];
        if (ch.classList.contains('row-head') || ch.classList.contains('account-input-panel')) continue;
        if (ch.parentNode) ch.parentNode.removeChild(ch);
      }
      var tip = document.createElement('div');
      tip.className = 'dl-liq-tip';
      tip.innerHTML = '<div class="dl-liq-tip-title">流动资产总数说明</div><div class="dl-liq-tip-text">填写仓库全部流动资产总数（单位 M，1M=100万，1亿=100M），填写后自动同步到「纯币」。</div>';
      inner.appendChild(tip);
    }
    goldWrap.parentNode.insertBefore(clone, goldWrap);
    var goldInput = gold.querySelector('input');
    if (inp) {
      inp.value = goldInput ? String(goldInput.value || '') : '';
      var timer = null;
      inp.addEventListener('input', function () {
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () {
          var raw = String(inp.value || '').trim();
          if (!raw) {
            state.syncing = true;
            if (setInputByKey('gold_coin', ['纯币'], '')) touchKey('gold_coin', ['纯币'], 'input');
            state.syncing = false;
            renderResult('');
            return;
          }
          if (!/\d/.test(raw)) {
            renderResult('<div class="dl-ar-err">请输入有效的流动资产总数（单位 M），例如：100 或 1.5亿。</div>');
            return;
          }
          var m = parseCoinToM(raw);
          state.syncing = true;
          if (setInputByKey('gold_coin', ['纯币'], m)) {
            touchKey('gold_coin', ['纯币'], 'input');
            renderResult('<div class="dl-ar-result-title">流动资产总数已同步</div><div class="dl-ar-row"><span class="dl-ar-k">已自动填入</span><span class="dl-ar-v">纯币 ' + escHtml(m) + 'M</span></div>');
          }
          state.syncing = false;
        }, 300);
      });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (timer) clearTimeout(timer);
          inp.dispatchEvent(new Event('input', { bubbles: true }));
        }
      });
    }
    if (!root.__dlLiqGoldBound) {
      root.__dlLiqGoldBound = true;
      root.addEventListener('input', function (e) {
        if (state.syncing) return;
        var t = e.target;
        if (t && t.matches && t.matches('[data-publish-field="gold_coin"] input')) syncLiquidFromGold();
      }, true);
    }
    return clone;
  }

  /* ---------------- 识别并填充 ---------------- */
  function runRecognize(fromClick) {
    var card = document.getElementById(CARD_ID);
    if (!card) return;
    var ta = card.querySelector('#dl-ar-input');
    var res = card.querySelector('#dl-ar-result');
    var text = ta ? ta.value : '';
    state.lastText = text;
    if (!String(text || '').trim()) {
      renderResult('<div class="dl-ar-warn">请先粘贴账号信息模板内容，再点击「识别并填充」。</div>');
      state.pending = false;
      return;
    }
    if (!fieldReady()) {
      state.pending = true;
      renderResult('<div class="dl-ar-warn">已读取模板内容。请先选择「01 选择分类」，表单加载后会自动为您填入；选择完成后也可再次点击「识别并填充」。</div>');
      startRetry();
      return;
    }
    state.pending = false;
    stopRetry();
    var map = parseAccountMap(text);
    if (!Object.keys(map).length) {
      renderResult('<div class="dl-ar-err">未识别到有效信息，请按照模板格式粘贴（例如：纯币：100m）。</div>');
      return;
    }
    var filled = [];
    var extras = [];
    var unmatchedSkins = [];
    var skinManualOnly = false;
    var warn = '';

    // 订单端口（用于发布后生成订单编号：端口A白天 A 开头，晚间 a 开头）
    var portRaw = getMapVal(map, ['订单端口', '端口']);
    var orderPort = '';
    if (portRaw !== '') {
      var portMatch = String(portRaw).match(/[A-Za-z]/);
      if (portMatch) orderPort = portMatch[0].toUpperCase();
      window.__DL_ORDER_PORT__ = orderPort;
      if (orderPort) filled.push('订单端口 ' + orderPort);
      else extras.push(['订单端口', portRaw]);
    } else {
      window.__DL_ORDER_PORT__ = '';
    }
    state.orderPort = orderPort;

    // 纯币（独立字段）
    var coinRaw = getMapVal(map, ['纯币']);
    if (coinRaw !== '') {
      var coinM = parseCoinToM(coinRaw);
      if (setInputByKey('gold_coin', ['纯币'], coinM)) {
        filled.push('纯币 ' + coinM + 'M');
        touchKey('gold_coin', ['纯币'], 'input');
      }
    }
    // 流动资产总数（独立字段，不同步纯币、不参与估价）
    var totalRaw = getMapVal(map, ['流动资产总数', '流动资产', '流动资产合计', '总流动资产']);
    if (totalRaw !== '') {
      var totalM = parseCoinToM(totalRaw);
      if (setInputByKey('total_assets', ['流动资产总数'], totalM)) {
        filled.push('流动资产总数 ' + totalM + 'M');
        touchKey('total_assets', ['流动资产总数'], 'input');
      } else {
        extras.push(['流动资产总数', totalRaw]);
      }
    }
    var flowRaw = getMapVal(map, ['出流动还是纯币']);
    if (flowRaw !== '') extras.push(['出流动还是纯币', flowRaw]);

    // AWM / 满耐6头 / 满耐6甲 / 其他红蛋 / 咖啡豆 / 乌龟包 / 巴雷特 / 九格体验卡
    var numFields = [
      { labels: ['AWM', 'AWM子弹'], key: 'awm', names: ['AWM'], title: 'AWM' },
      { labels: ['满耐6头', '6头'], key: 'six_head', names: ['6头（满耐）', '6头'], title: '满耐6头' },
      { labels: ['满耐6甲', '6甲'], key: 'six_armor', names: ['6甲（满耐）', '6甲'], title: '满耐6甲' },
      { labels: ['其他红蛋'], key: 'other_red_egg', names: ['红蛋（组）', '红蛋'], title: '其他红蛋' },
      { labels: ['咖啡豆'], key: 'coffee_bean', names: ['咖啡豆'], title: '咖啡豆' },
      { labels: ['乌龟包'], key: 'turtle_pack', names: ['乌龟包'], title: '乌龟包' },
      { labels: ['九格体验卡几天', '3*3体验卡', '九格体验卡'], key: 'slot_9_trial_card', names: ['3*3体验卡（赛季九格禁止填写）', '3*3体验卡'], title: '九格体验卡' },
      { labels: ['巴雷特子弹', '巴雷特'], key: 'blt', names: ['巴雷特子弹'], title: '巴雷特子弹' }
    ];
    numFields.forEach(function (item) {
      var raw = getMapVal(map, item.labels);
      if (raw === '') return;
      var n = pickInt(raw);
      if (n === null) return;
      if (setInputByKey(item.key, item.names, n)) {
        filled.push(item.title + ' ' + n);
        touchKey(item.key, item.names, 'input');
      } else {
        extras.push([item.title, raw]);
      }
    });

    // 段位
    var rankRaw = getMapVal(map, ['段位']);
    if (rankRaw !== '') {
      var rr = setSingleChip('rank', ['段位'], '段位', matchRankChip(rankRaw), rankRaw);
      if (rr.ok) filled.push('段位 ' + rr.value); else extras.push(['段位', rankRaw]);
    }
    // 绝密KD
    var kdRaw = getMapVal(map, ['绝密kd']);
    if (kdRaw !== '') {
      var kd = pickNumber(kdRaw);
      if (kd !== null && setInputByKey('secret_kd', ['绝密KD'], kd)) { filled.push('绝密KD ' + kd); touchKey('secret_kd', ['绝密KD'], 'input'); }
      else extras.push(['绝密KD', kdRaw]);
    }
    // 等级
    var lvRaw = getMapVal(map, ['等级']);
    if (lvRaw !== '') {
      var lv = pickInt(lvRaw);
      if (lv !== null && setInputByKey('level', ['等级'], lv)) { filled.push('等级 ' + lv); touchKey('level', ['等级'], 'input'); }
      else extras.push(['等级', lvRaw]);
    }
    // 保险几格 / 保险
    var insRaw = getMapVal(map, ['保险几格', '保险格数', '保险']);
    if (insRaw !== '') {
      var ir = setSingleChip('insurance_slots', ['保险格数'], '保险格数', matchLevelChip(insRaw, '格'), insRaw);
      if (ir.ok) filled.push('保险 ' + ir.value); else extras.push(['保险', insRaw]);
    }
    // 体力 / 负重 / 洗消舱 / 潜水
    var chipIntFields = [
      { labels: ['体力'], key: 'stamina', names: ['体力'], title: '体力', suffix: '级' },
      { labels: ['负重'], key: 'carry_weight', names: ['负重'], title: '负重', suffix: '级' },
      { labels: ['洗消舱等级'], key: 'decontamination', names: ['洗消舱等级'], title: '洗消舱', suffix: '级' },
      { labels: ['潜水等级'], key: 'diving_center', names: ['潜水等级'], title: '潜水', suffix: '级' }
    ];
    chipIntFields.forEach(function (item) {
      var raw = getMapVal(map, item.labels);
      if (raw === '') return;
      var resChip = setSingleChip(item.key, item.names, item.title, matchLevelChip(raw, item.suffix), raw);
      if (resChip.ok) filled.push(item.title + ' ' + resChip.value); else extras.push([item.title, raw]);
    });
    // 上号方式
    var loginRaw = getMapVal(map, ['上号方式']);
    if (loginRaw !== '') {
      var lr = setSingleChip('login_method', ['上号方式'], '上号方式', matchLoginChip(loginRaw), loginRaw);
      if (lr.ok) filled.push('上号方式 ' + lr.value); else extras.push(['上号方式', loginRaw]);
    }
    // 可辅助上号时间
    var onlineRaw = getMapVal(map, ['可辅助上号时间', '辅助上号时间', '在线时间', '上号时间']);
    if (onlineRaw !== '') {
      var onlineTimes = pickTimes(onlineRaw);
      var onlineBox = findField('online_time', ['可辅助上号时间']);
      var onlineInputs = onlineBox ? onlineBox.querySelectorAll('input') : [];
      if (onlineTimes.length >= 2 && onlineInputs.length >= 2) {
        setRawInput(onlineInputs[0], onlineTimes[0]);
        setRawInput(onlineInputs[1], onlineTimes[1]);
        filled.push('可辅助上号时间 ' + onlineTimes[0] + '-' + onlineTimes[1]);
        touchKey('online_time', ['可辅助上号时间'], 'time');
      } else {
        extras.push(['可辅助上号时间', onlineRaw]);
      }
    }
    // 区服 / 游戏大区
    var regionRaw = getMapVal(map, ['区服', '游戏大区']);
    if (regionRaw !== '') {
      var regionMatcher = (function (v) {
        var vx = /vx|微信|v区/i.test(v);
        var qq = /qq|q区/i.test(v);
        return function (t) {
          var n = String(t || '').toLowerCase();
          if (vx && (n.indexOf('vx') !== -1 || n.indexOf('微信') !== -1)) return true;
          if (qq && n.indexOf('qq') !== -1) return true;
          return false;
        };
      })(regionRaw);
      var gr = setSingleChip('game_region', ['游戏大区'], '区服', regionMatcher, regionRaw);
      if (gr.ok) filled.push('区服 ' + gr.value); else extras.push(['区服', regionRaw]);
    }
    // 是否自己实名
    var rnRaw = getMapVal(map, ['是否自己实名', '实名情况']);
    if (rnRaw !== '') {
      var rn = setSingleChip('realname_status', ['实名情况'], '实名', matchRealnameChip(rnRaw), rnRaw);
      if (rn.ok) filled.push('实名 ' + rn.value); else extras.push(['是否自己实名', rnRaw]);
    }
    // 游戏ID修改
    var gidRaw = getMapVal(map, ['游戏ID修改', '游戏id修改']);
    if (gidRaw !== '') {
      var gidHardNo = gidRaw.indexOf('不可') !== -1;
      var gmr = setSingleChip('game_id_modify', ['游戏ID修改'], '游戏ID修改', function (t) {
        var n = cleanText(t);
        return gidHardNo ? n.indexOf('不可') !== -1 : n.indexOf('可修改') !== -1;
      }, gidRaw);
      if (gmr.ok) filled.push('游戏ID修改 ' + gmr.value); else extras.push(['游戏ID修改', gidRaw]);
    }

    // 皮肤 / 刀皮 / 近战武器 / 武器皮肤 / 干员皮肤
    var skinParts = [];
    ['皮肤', '刀皮', '近战武器', '武器皮肤', '干员皮肤'].forEach(function (lab) {
      var sv = getMapVal(map, [lab]);
      if (sv !== '') skinParts.push(sv);
    });
    var skinRaw = skinParts.join('、');
    if (skinRaw !== '') {
      var sk = fillSkins(skinRaw);
      if (sk.foundBox) {
        if (sk.filled && sk.filled.length) filled.push('皮肤 ' + sk.filled.join(' / '));
        if (sk.noChipBox) {
          skinManualOnly = true;
          unmatchedSkins = splitSkins(skinRaw);
        } else if (sk.unmatched && sk.unmatched.length) {
          unmatchedSkins = sk.unmatched;
        }
      } else {
        extras.push(['皮肤', skinRaw]);
      }
    }
    // 其余模板行作为补充信息展示
    ['登陆省市', '日常在线时间'].forEach(function (lab) {
      var v = getMapVal(map, [lab]);
      if (v !== '') extras.push([lab, v]);
    });
    var bigRed = getMapVal(map, ['大红包']);
    if (bigRed !== '') extras.push(['大红包', bigRed]);

    if (!filled.length && !extras.length) {
      renderResult('<div class="dl-ar-err">未识别到可填入的字段，请检查模板内容格式（例如：纯币：100m）。</div>');
      return;
    }
    var html = '<div class="dl-ar-result-title">识别结果</div>';
    if (filled.length) {
      html += '<div class="dl-ar-row"><span class="dl-ar-k">已自动填入</span><span class="dl-ar-v">' + escHtml(filled.join('；')) + '</span></div>';
    }
    if (extras.length) {
      html += '<div class="dl-ar-row dl-ar-sub"><span class="dl-ar-k">其他识别信息</span><span class="dl-ar-v">' + escHtml(extras.map(function (x) { return x[0] + '：' + x[1]; }).join('；')) + '</span></div>';
    }
    if (unmatchedSkins.length) {
      html += '<div class="dl-ar-row dl-ar-sub"><span class="dl-ar-k">' + (skinManualOnly ? '请手动选择皮肤' : '未匹配皮肤') + '</span><span class="dl-ar-v dl-ar-warn">' + escHtml(unmatchedSkins.join('、')) + (skinManualOnly ? '（请在下方皮肤选项中手动选择）' : '（当前表单无对应选项）') + '</span></div>';
    }
    if (fromClick && !filled.length) {
      html += '<div class="dl-ar-row dl-ar-sub"><span class="dl-ar-v dl-ar-warn">识别到信息，但当前分类表单暂无可填入字段，请确认已选择分类。</span></div>';
    }
    renderResult(html);
  }

  function renderResult(html) {
    var res = document.getElementById('dl-ar-result');
    if (!res) return;
    res.innerHTML = html || '';
    if (html) res.classList.add('is-show'); else res.classList.remove('is-show');
  }

  function clearAll() {
    state.pending = false;
    stopRetry();
    var card = document.getElementById(CARD_ID);
    if (card) {
      var ta = card.querySelector('#dl-ar-input');
      if (ta) ta.value = '';
      renderResult('');
    }
    // 清空上次识别自动填入的字段
    var touched = state.touched.slice();
    state.touched = [];
    touched.forEach(function (item) {
      var box = findField(item.key, item.names);
      if (!box) return;
      if (item.kind === 'input') {
        setInputValue(box, '');
      } else if (item.kind === 'multi') {
        var chips = getChips(box);
        for (var i = 0; i < chips.length; i++) {
          if (isChipActive(chips[i])) clickChip(chips[i]);
        }
      } else if (item.kind === 'single') {
        var chips2 = getChips(box);
        for (var j = 0; j < chips2.length; j++) {
          // radio 选项支持再次点击取消；普通 chip 为单选覆盖，无法点击清空则跳过
          if (isChipActive(chips2[j]) && /(^|\s)radio-item(\s|$)/.test(String(chips2[j].className || ''))) {
            clickChip(chips2[j]);
            break;
          }
        }
      } else if (item.kind === 'time') {
        var timeInputs = box.querySelectorAll('input');
        for (var t = 0; t < timeInputs.length; t++) setRawInput(timeInputs[t], '');
      }
    });
    window.__DL_ORDER_PORT__ = '';
    state.orderPort = '';
  }

  function startRetry() {
    if (state.retryTimer) return;
    state.retryTimer = setInterval(function () {
      if (!state.pending) { stopRetry(); return; }
      var card = document.getElementById(CARD_ID);
      if (!card) { stopRetry(); return; }
      var ta = card.querySelector('#dl-ar-input');
      if (!ta || !String(ta.value || '').trim()) { state.pending = false; stopRetry(); return; }
      if (fieldReady()) {
        runRecognize(false);
      }
    }, 600);
  }
  function stopRetry() {
    if (state.retryTimer) { clearInterval(state.retryTimer); state.retryTimer = null; }
  }

  // 监听路由/表单 DOM 变化，注入卡片
  var injectTimer = null;
  function scheduleInject() {
    if (injectTimer) return;
    injectTimer = setTimeout(function () {
      injectTimer = null;
      tryInject();
    }, 120);
  }
  try {
    var mo = new MutationObserver(scheduleInject);
    mo.observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
  setInterval(tryInject, 800);
  scheduleInject();
})();
