/* 发布出租页 · 账号信息识别（按照《三角洲账号评估 0.2》模板与规则）
 * 在「01 选择端口」之前注入识别卡片，粘贴模板文本后自动提取并填入下方表单。
 */
(function () {
  'use strict';
  if (window.__DL_ACCOUNT_RECOGNIZE_INIT__) return;
  window.__DL_ACCOUNT_RECOGNIZE_INIT__ = true;

  var CARD_ID = 'dl-account-recognize';
  var TEMPLATE = "⭐选择端口：\n⭐流动资产总数：\n⭐纯币：\n⭐AWM：\n⭐6头：\n⭐6甲：\n⭐保险：\n⭐负重：\n⭐体力：\n⭐洗消舱等级：\n⭐潜水等级：\n⭐段位：\n⭐等级：\n⭐绝密KD：\n⭐近战武器：\n⭐干员皮肤：\n⭐武器皮肤：\n⭐上号方式：\n⭐可辅助上号时间：\n⭐实名情况：\n⭐游戏ID修改：";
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

  function toHalfWidth(s) {
    return String(s == null ? '' : s)
      .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/[\uff01-\uff5e]/g, function (ch) {
        return String.fromCharCode(ch.charCodeAt(0) - 0xfee0);
      })
      .replace(/\u3000/g, ' ');
  }
  function cleanText(s) {
    return toHalfWidth(s).replace(/\s+/g, '').trim();
  }
  function normalizeLabel(s) {
    return toHalfWidth(s)
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/[\s⭐★☆✦✧✅●○•·\-—_~`'"!?！？.,，。;；:：、/\\|｜♦◆▪▫▸►▷➤▶✔☑🔹🔸❤🔥💎🎮💰👑⚡]+/g, '')
      .toLowerCase();
  }
  function normalizeSkinToken(s) {
    return toHalfWidth(s)
      .replace(/[\s·•・\-—–_~`'"""''()（）[\]【】]+/g, '')
      .toLowerCase();
  }
  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function round2(n) { return Math.round(Number(n) * 100) / 100; }
  function levenshtein(a, b) {
    var s = String(a || ''), t = String(b || '');
    var n = s.length, m = t.length;
    if (!n) return m;
    if (!m) return n;
    var dp = [], i, j;
    for (i = 0; i <= n; i++) dp[i] = [i];
    for (j = 0; j <= m; j++) dp[0][j] = j;
    for (i = 1; i <= n; i++) {
      for (j = 1; j <= m; j++) {
        var cost = s.charAt(i - 1) === t.charAt(j - 1) ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
    }
    return dp[n][m];
  }
  function chineseNumToInt(s) {
    var str = String(s || '');
    var map = { '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
    if (/^十$/.test(str)) return 10;
    var m10 = str.match(/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/);
    if (m10) return (m10[1] ? map[m10[1]] : 1) * 10 + (m10[2] ? map[m10[2]] : 0);
    if (str.length === 1 && Object.prototype.hasOwnProperty.call(map, str)) return map[str];
    return null;
  }

  /* ---------------- 已知字段别名（用于无冒号识别与模糊纠错） ---------------- */
  var FIELD_SPECS = {
    order_port: ['选择端口', '订单端口', '端口', '选端口', '端口选择', '下单端口', '端日', '端囗', '择端口', '选泽端口', '选择段口', '订丹端口'],
    total_assets: ['流动资产总数', '流动资产', '流动资产合计', '总流动资产', '流动总数', '总资产', '仓库流动', '流东资产', '流动资严', '流动资金', '流动资産', '流动'],
    gold_coin: ['纯币', '纯净币', '纯b', '哈夫币', '蠢币', '存币', '纯比', '纯并', 'chunbi'],
    flow_type: ['出流动还是纯币', '流动还是纯币'],
    awm: ['AWM', 'AWM子弹', 'awm弹', 'amw', 'wam', 'anm', 'aem', '大狙', 'awm子蛋'],
    six_head: ['满耐6头', '6头', '满耐六头', '六头', '6头满耐', '满耐头'],
    six_armor: ['满耐6甲', '6甲', '满耐六甲', '六甲', '6甲满耐', '满耐甲'],
    other_red_egg: ['其他红蛋', '红蛋', '其它红蛋', '红弹'],
    coffee_bean: ['咖啡豆', '咖啡', '咖非豆'],
    turtle_pack: ['乌龟包', '龟包', '乌规包'],
    slot_9_trial_card: ['九格体验卡几天', '3*3体验卡', '九格体验卡', '3x3体验卡', '9格体验卡', '体验卡'],
    blt: ['巴雷特子弹', '巴雷特', '巴雷特弹'],
    insurance_slots: ['保险几格', '保险格数', '保险箱', '几格保险', '保险', '保显', '保鲜', '报险'],
    carry_weight: ['负重等级', '负重', '负重级', '副重', '付重', '复重', '负中'],
    stamina: ['体力等级', '体力', '体力级', '体利', '替力', '提力'],
    decontamination: ['洗消舱等级', '洗消舱', '洗消仓等级', '洗消仓', '洗消等级', '洗消', '洗销舱', '西消舱', '洗消场', '洗消厂', '洗消创等级'],
    diving_center: ['潜水等级', '潜水中心等级', '潜水中心', '潜水', '潜水级', '浅水等级', '浅水', '前水等级', '潜水平级'],
    rank: ['段位', '最高段位', '当前段位', '段味', '短位', '断位', '段未'],
    level: ['等级', '账号等级', '游戏等级', '等级数', '等极', '登级'],
    secret_kd: ['绝密KD', '绝密k/d', '绝密kda', '绝密战损', '绝密dk', '绝密', '决密kd', '绝秘kd', 'kd', 'k/d'],
    knife_skin: ['近战武器', '刀皮', '近战皮肤', '近战', '金战武器', '近战武气', '进战武器'],
    gold_skin: ['干员皮肤', '人物皮肤', '干员', '干元皮肤', '敢员皮肤', '肝员皮肤'],
    red_skin: ['武器皮肤', '枪皮', '枪械皮肤', '武气皮肤', '武器皮夫', '午气皮肤'],
    skin_all: ['皮肤', '皮夫'],
    login_method: ['上号方式', '登录方式', '登陆方式', '上号方法', '上好方式', '商号方式', '上号'],
    online_time: ['可辅助上号时间', '辅助上号时间', '可上号时间', '辅助时间', '上号时间', '在线时间', '可辅组上号时间', '可辅助上好时间', '可辅助时间'],
    game_region: ['区服', '游戏大区', '大区', '服务器'],
    realname_status: ['实名情况', '是否自己实名', '是否本人实名', '自己实名', '本人实名', '实名状态', '实名', '实明情况', '时名情况', '十名情况'],
    game_id_modify: ['游戏ID修改', 'id修改', '能否改名', '可否改名', '是否可改名', '改名卡', '改名', 'id可改', '游戏id'],
    province: ['登陆省市', '登录省市', '省市'],
    daily_online: ['日常在线时间'],
    big_red: ['大红包']
  };
  var KNOWN_KEYS_SORTED = (function () {
    var arr = [];
    Object.keys(FIELD_SPECS).forEach(function (k) {
      FIELD_SPECS[k].forEach(function (lbl) {
        var n = normalizeLabel(lbl);
        if (n && arr.indexOf(n) === -1) arr.push(n);
      });
    });
    arr.sort(function (a, b) { return b.length - a.length; });
    return arr;
  })();

  /* ---------------- 解析（与《三角洲账号评估 0.2》及新模板兼容） ---------------- */
  function stripLinePrefix(line) {
    return toHalfWidth(line)
      .replace(/^[\s⭐★☆✦✧✅●○•·\-—_♦◆▪▫▸►▷➤▶✔☑🔹🔸❤🔥💎]+/, '')
      .replace(/^\d{1,2}\s*[.、)）]\s*/, '')
      .trim();
  }
  function parseAccountMap(text) {
    var map = {};
    var origLabels = {};
    function setEntry(rawKey, rawVal) {
      var key = normalizeLabel(rawKey);
      var val = toHalfWidth(rawVal || '').trim().replace(/(?:\s*\{[^{}]*\})+\s*$/, '').trim();
      if (!key) return;
      if (!(key in map) || map[key] === '') {
        map[key] = val;
        origLabels[key] = String(rawKey || '').trim();
      }
    }
    var lines = toHalfWidth(text || '').split(/\r?\n/);
    lines.forEach(function (line) {
      var raw = stripLinePrefix(line).replace(/\\+\s*$/, '').trim();
      if (!raw) return;
      // 1) 标准分隔符: : / ： / = / ； / ;
      var m = raw.match(/^([^:=；;]{1,26})\s*[:=；;]\s*(.*)$/);
      if (m) {
        setEntry(m[1], m[2]);
        return;
      }
      // 2) 无冒号但以已知字段名开头（例如："纯币 100m" / "AWM 50" / "段位黑鹰"）
      var compact = raw;
      for (var i = 0; i < KNOWN_KEYS_SORTED.length; i++) {
        var kn = KNOWN_KEYS_SORTED[i];
        if (kn.length < 2) continue;
        var re = new RegExp('^(' + kn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')(?:[\\s\\t]+|(?=\\d|[a-zA-Z]))(.*)$', 'i');
        var km = compact.match(re);
        if (km) {
          setEntry(km[1], km[2]);
          return;
        }
      }
    });
    map.__orig__ = origLabels;
    return map;
  }
  function getMapMatch(map, labels, typoNotes) {
    var keys = Object.keys(map || {}).filter(function (k) { return k !== '__orig__'; });
    var orig = (map && map.__orig__) || {};
    var i, j, k, nk, dist, maxDist;
    // 1) 精确匹配
    for (i = 0; i < labels.length; i++) {
      k = normalizeLabel(labels[i]);
      if (k && Object.prototype.hasOwnProperty.call(map, k) && map[k] !== '') {
        return { key: k, value: map[k], fuzzy: false, rawLabel: orig[k] || labels[i] };
      }
    }
    // 2) 模糊纠错（编辑距离匹配，防止输错字漏识别）
    var best = null;
    for (i = 0; i < labels.length; i++) {
      k = normalizeLabel(labels[i]);
      if (!k || k.length < 2) continue;
      for (j = 0; j < keys.length; j++) {
        nk = keys[j];
        if (!nk || map[nk] === '') continue;
        // 避免太短的不同词误匹配（如 awm 和 体力）
        var minLen = Math.min(k.length, nk.length);
        var maxLen = Math.max(k.length, nk.length);
        if (Math.abs(k.length - nk.length) > 2) continue;
        if (/^[a-z0-9]+$/.test(k) !== /^[a-z0-9]+$/.test(nk) && minLen <= 3) continue;
        dist = levenshtein(k, nk);
        if (maxLen <= 2) maxDist = 0;
        else if (maxLen <= 4) maxDist = 1;
        else if (maxLen <= 7) maxDist = 2;
        else maxDist = 2;
        if (dist > 0 && dist <= maxDist) {
          // 英文短词（如 awm）允许 1 次换位或单字符误输，但必须长度>=3
          if (maxLen === 3 && dist > 1) continue;
          if (!best || dist < best.dist) {
            best = { key: nk, value: map[nk], fuzzy: true, dist: dist, rawLabel: orig[nk] || nk, canonical: labels[0] };
          }
        }
      }
    }
    if (best) {
      if (typoNotes && best.rawLabel && best.rawLabel !== best.canonical) {
        var note = best.rawLabel + '→' + best.canonical;
        if (typoNotes.indexOf(note) === -1) typoNotes.push(note);
      }
      return best;
    }
    return null;
  }
  function getMapVal(map, labels, typoNotes) {
    var m = getMapMatch(map, labels, typoNotes);
    return m ? m.value : '';
  }
  function parseCoinToM(v) {
    var s = toHalfWidth(v == null ? '' : v).replace(/[,\s]/g, '');
    if (!s || /^(无|没有|暂无|none|\/|-)$/i.test(s)) return 0;
    // 支持 "1亿2000万" / "1亿5" 复合写法
    var combo = s.match(/^(\d+(?:\.\d+)?)\s*亿\s*(\d+(?:\.\d+)?)\s*(万|w)?$/i);
    if (combo) {
      var yi = parseFloat(combo[1]);
      var rest = parseFloat(combo[2]);
      if (isFinite(yi) && isFinite(rest)) {
        var restUnit = String(combo[3] || '').toLowerCase();
        var restM = restUnit ? (rest / 100) : (rest < 10 ? rest * 10 : rest / 100);
        return round2(yi * 100 + restM);
      }
    }
    var m = s.match(/(\d+(?:\.\d+)?)\s*(亿|万|w|m|兆)?/i);
    if (!m) return 0;
    var n = parseFloat(m[1]);
    if (!isFinite(n) || n < 0) return 0;
    var unit = String(m[2] || '').toLowerCase();
    if (unit === '亿') return round2(n * 100);
    if (unit === '万' || unit === 'w') return round2(n / 100);
    return round2(n);
  }
  function pickInt(v) {
    var s = toHalfWidth(v == null ? '' : v).replace(/,/g, '');
    var m = s.match(/-?\d+/);
    if (m) {
      var n = parseInt(m[0], 10);
      return isFinite(n) ? n : null;
    }
    var cm = s.match(/[零〇一二两三四五六七八九十]+/);
    if (cm) return chineseNumToInt(cm[0]);
    return null;
  }
  function pickNumber(v) {
    var m = toHalfWidth(v == null ? '' : v).replace(/,/g, '').match(/\d+(?:\.\d+)?/);
    if (!m) return null;
    var n = parseFloat(m[0]);
    return isFinite(n) ? n : null;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function pickTimes(v) {
    var s = toHalfWidth(v == null ? '' : v).trim();
    if (!s) return [];
    if (/全天|24\s*小时|24h/i.test(s)) return ['00:00', '23:59'];
    var out = [];
    var re = /(\d{1,2})\s*[:.]\s*(\d{1,2})/g;
    var m;
    while ((m = re.exec(s)) !== null) {
      var hh = parseInt(m[1], 10), mm = parseInt(m[2], 10);
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        out.push(pad2(hh) + ':' + pad2(mm));
      }
    }
    if (out.length >= 2) return out;
    // 支持 "9点-22点" / "早上9点半到晚上10点" / "9-22" / "0900-2200"
    var compact4 = s.match(/(\d{2})(\d{2})\s*[-~到至—]+\s*(\d{2})(\d{2})/);
    if (compact4) {
      var h1 = parseInt(compact4[1], 10), m1 = parseInt(compact4[2], 10);
      var h2 = parseInt(compact4[3], 10), m2 = parseInt(compact4[4], 10);
      if (h1 <= 23 && m1 <= 59 && h2 <= 23 && m2 <= 59) return [pad2(h1) + ':' + pad2(m1), pad2(h2) + ':' + pad2(m2)];
    }
    var rangeRe = /(早上|上午|中午|下午|晚上|凌晨)?\s*(\d{1,2})\s*(?:点\s*(半|\d{1,2}分?)?)?\s*[-~到至—]+\s*(早上|上午|中午|下午|晚上|凌晨)?\s*(\d{1,2})\s*(?:点\s*(半|\d{1,2}分?)?)?/;
    var rm = s.match(rangeRe);
    if (rm) {
      function adj(period, hStr, mStr) {
        var h = parseInt(hStr, 10);
        var mi = 0;
        if (mStr === '半') mi = 30;
        else if (mStr) mi = parseInt(mStr, 10) || 0;
        if ((period === '下午' || period === '晚上') && h >= 1 && h <= 11) h += 12;
        if (period === '凌晨' && h === 12) h = 0;
        if (h === 24 && mi === 0) { h = 23; mi = 59; }
        if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) return pad2(h) + ':' + pad2(mi);
        return '';
      }
      var t1 = adj(rm[1], rm[2], rm[3]);
      var t2 = adj(rm[4], rm[5], rm[6]);
      if (t1 && t2) return [t1, t2];
    }
    return out;
  }
  function splitSkins(raw) {
    return toHalfWidth(raw == null ? '' : raw)
      .split(/[、,，\/／|｜;；\s+]+/)
      .map(function (s) { return String(s || '').trim(); })
      .filter(function (s) { return s && !/^(无|没有|暂无|none|-)$/.test(s) && !/^无[（(]/.test(s); });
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
      '<textarea id="dl-ar-input" class="dl-ar-textarea" spellcheck="false" aria-label="账号信息模板"></textarea>' +
      '<div class="dl-ar-actions">' +
        '<button type="button" id="dl-ar-parse" class="dl-ar-btn dl-ar-btn--primary"><span class="dl-ar-bolt">⚡</span>识别并填充</button>' +
        '<button type="button" id="dl-ar-clear" class="dl-ar-btn">清空</button>' +
      '</div>' +
      '<div id="dl-ar-result" class="dl-ar-result"></div>';

    var ta = card.querySelector('#dl-ar-input');
    ta.placeholder = TEMPLATE;
    var btnParse = card.querySelector('#dl-ar-parse');
    var btnClear = card.querySelector('#dl-ar-clear');
    var templateButton = document.createElement('button');
    templateButton.type = 'button';
    templateButton.textContent = '使用模板';
    templateButton.className = 'dl-ar-btn';
    templateButton.onclick = function () {
      if (ta.value.trim() && !window.confirm('用空白模板替换当前文本？')) return;
      ta.value = TEMPLATE;
      ta.focus();
    };
    btnParse.parentNode.insertBefore(templateButton, btnParse);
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
      if (match(t, chips)) { target = chips[i]; break; }
    }
    if (!target) return { ok: false, reason: 'no_option', options: chips.map(function (c) { return cleanText(c.textContent); }) };
    if (!isChipActive(target)) clickChip(target);
    touchKey(key, names, 'single');
    return { ok: true, shown: labelName + ' ' + valueText, value: cleanText(target.textContent) };
  }

  function matchRankChip(val) {
    var v = normalizeLabel(val).replace(/段位/g, '');
    if (!v) return function () { return false; };
    if (/黑影|黑英|黑鹰/.test(v)) v = '黑鹰';
    else if (/青同|晴铜/.test(v)) v = '青铜';
    else if (/白音|白营/.test(v)) v = '白银';
    else if (/黄今|皇金/.test(v)) v = '黄金';
    else if (/伯金|泊金|博金/.test(v)) v = '铂金';
    else if (/专石|钻时|撰石/.test(v)) v = '钻石';
    else if (/电峰|巅峰|顶峰|三角洲巅峰/.test(v)) v = '巅峰';
    return function (t) {
      var n = normalizeLabel(t);
      return n === v || n.indexOf(v) !== -1 || v.indexOf(n) !== -1;
    };
  }
  function matchLevelChip(n, prefix) {
    var raw = cleanText(n).toLowerCase();
    var isMax = /^(满|满级|max|顶级|最高)/.test(raw);
    if (isMax) {
      return function (t, allChips) {
        var maxNum = -Infinity;
        var chips = allChips || [];
        for (var i = 0; i < chips.length; i++) {
          var ct = cleanText(chips[i].textContent);
          var cn = pickInt(ct);
          if (cn !== null && (!prefix || ct.indexOf(prefix) !== -1) && cn > maxNum) maxNum = cn;
        }
        var x = pickInt(t);
        return x !== null && x === maxNum && (prefix ? cleanText(t).indexOf(prefix) !== -1 : true);
      };
    }
    var num = pickInt(n);
    if (num === null) return function () { return false; };
    return function (t) {
      var x = pickInt(t);
      return x !== null && Number(x) === num && (prefix ? cleanText(t).indexOf(prefix) !== -1 : true);
    };
  }
  function resolveLoginMethod(val) {
    var v = toHalfWidth(val || '').toLowerCase();
    if (!v) return '';
    if (/扫码|扫玛|扫马|扫一扫/.test(v)) {
      if (/qq|q区|扣扣|企鹅|\bq\b/.test(v)) return 'Q扫码';
      return 'V扫码';
    }
    if (/账密|帐密|密码|号密/.test(v)) {
      if (/vx|wx|微信|v区|\bv\b/.test(v)) return '微信账密';
      return 'QQ账密';
    }
    return '';
  }
  function matchLoginChip(val) {
    var v = toHalfWidth(val || '').toLowerCase();
    var needScan = /扫码|扫玛|扫马|扫一扫/.test(v);
    var needVx = /vx|wx|微信|v区|微/.test(v) || /^v/.test(v.replace(/\s+/g, ''));
    var needQq = /qq|q区|扣扣|企鹅/.test(v) || /^q/.test(v.replace(/\s+/g, ''));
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
    var isHardNo = /不可|不能|无法|不协助|没法|不行/.test(v);
    var isNo = /不是|非本人|未实名|别人|他人|朋友|家人|非自己/.test(v) || v === '否';
    if (isHardNo) return function (t) { return cleanText(t).indexOf('不可') !== -1; };
    if (isNo) return function (t) { var n = cleanText(t); return n.indexOf('可协助') !== -1 && n.indexOf('不可') === -1; };
    if (/可协助|协助|人脸/.test(v) && !/自己|本人|是/.test(v)) {
      return function (t) { var n = cleanText(t); return n.indexOf('可协助') !== -1 && n.indexOf('不可') === -1; };
    }
    return function (t) { var n = cleanText(t); return n.indexOf('是本人') !== -1 || n === '是' || n.indexOf('已实名') !== -1; };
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
  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
  function skinCore(s) {
    var n = normalizeSkinToken(s);
    var m = n.match(/[\u4e00-\u9fa5]+/g);
    return m ? m.join('') : n;
  }
  function skinOptionTexts(grp) {
    if (grp && grp.mobileOptions) return grp.mobileOptions.slice();
    var chips = getChips(grp && grp.box);
    return chips.map(function (c) { return cleanText(c.textContent); });
  }
  function computeSkinMatches(entries, groups) {
    var tokens = entries.map(function (e) { return e.tok; });
    var unmatched = [];
    var desiredByKey = {};
    var filledNames = [];
    var foundBox = false;
    var hasOptions = false;
    groups.forEach(function (g) {
      if (!g.box) return;
      foundBox = true;
      if (skinOptionTexts(g).length) hasOptions = true;
    });
    function addDesired(key, name) {
      desiredByKey[key] = desiredByKey[key] || [];
      if (desiredByKey[key].indexOf(name) === -1) desiredByKey[key].push(name);
      if (filledNames.indexOf(name) === -1) filledNames.push(name);
    }
    function orderedGroups(preferKey) {
      if (!preferKey) return groups;
      var out = [];
      groups.forEach(function (g) { if (g.key === preferKey) out.push(g); });
      groups.forEach(function (g) { if (g.key !== preferKey) out.push(g); });
      return out;
    }
    function cleanOptions(grp) {
      return skinOptionTexts(grp).filter(function (t) {
        return t && t !== '无' && !/^无[（(]/.test(t) && normalizeSkinToken(t).length > 0;
      });
    }
    for (var i = 0; i < entries.length; i++) {
      var tok = entries[i].tok;
      var tokNorm = normalizeSkinToken(tok);
      var tokCore = skinCore(tok);
      if (!tokNorm) continue;
      var grps = orderedGroups(entries[i].prefer);
      var matchedSome = false;
      // 第一轮：完全匹配（含去符号 / 只写核心中文名）
      for (var g = 0; g < grps.length && !matchedSome; g++) {
        if (!grps[g].box) continue;
        var opts = cleanOptions(grps[g]);
        for (var c = 0; c < opts.length; c++) {
          var t = opts[c];
          var tNorm = normalizeSkinToken(t);
          var tCore = skinCore(t);
          if (t === tok || tNorm === tokNorm || (tokCore && tCore && tCore === tokCore)) {
            addDesired(grps[g].key, t);
            matchedSome = true;
          }
        }
      }
      // 第二轮：包含匹配（支持少写字、连写多个皮肤、忽略 Vector/AS VAL 等前缀）
      if (!matchedSome) {
        for (var g2 = 0; g2 < grps.length; g2++) {
          if (!grps[g2].box) continue;
          var opts2 = cleanOptions(grps[g2]);
          for (var c2 = 0; c2 < opts2.length; c2++) {
            var t2 = opts2[c2];
            var t2Norm = normalizeSkinToken(t2);
            var t2Core = skinCore(t2);
            if (!t2Norm || t2Norm.length < 1) continue;
            var hit = false;
            if (tokNorm.indexOf(t2Norm) !== -1) hit = true;
            else if (t2Norm.indexOf(tokNorm) !== -1 && tokNorm.length >= 2) hit = true;
            else if (tokCore && t2Core && t2Core.length >= 2 && tokCore.indexOf(t2Core) !== -1) hit = true;
            else if (tokCore && t2Core && tokCore.length >= 2 && t2Core.indexOf(tokCore) !== -1) hit = true;
            else if (tokCore.length === 1 && t2Core.indexOf(tokCore) !== -1) hit = true;
            if (hit) {
              addDesired(grps[g2].key, t2);
              matchedSome = true;
            }
          }
        }
      }
      // 第三轮：近似字匹配（错别字 / 少字 / 多字 / 顺序相近）
      if (!matchedSome && tokCore.length >= 1) {
        var best = null;
        var singleHits = [];
        for (var g4 = 0; g4 < grps.length; g4++) {
          if (!grps[g4].box) continue;
          var opts4 = cleanOptions(grps[g4]);
          for (var c4 = 0; c4 < opts4.length; c4++) {
            var t4 = opts4[c4];
            var t4Core = skinCore(t4);
            if (!t4Core) continue;
            if (tokCore.length === 1) {
              if (t4Core.indexOf(tokCore) !== -1) singleHits.push({ key: grps[g4].key, name: t4 });
              continue;
            }
            var dist = levenshtein(tokCore, t4Core);
            var maxLen = Math.max(tokCore.length, t4Core.length);
            var allowed = maxLen <= 3 ? 1 : (maxLen <= 6 ? 1 : 2);
            if (dist > 0 && dist <= allowed && (!best || dist < best.dist)) {
              best = { key: grps[g4].key, name: t4, dist: dist };
            }
          }
        }
        if (best) {
          addDesired(best.key, best.name);
          matchedSome = true;
        } else if (singleHits.length) {
          var uniq = [];
          singleHits.forEach(function (x) { if (uniq.map(function (y) { return y.name; }).indexOf(x.name) === -1) uniq.push(x); });
          if (uniq.length === 1) {
            addDesired(uniq[0].key, uniq[0].name);
            matchedSome = true;
          }
        }
      }
      if (!matchedSome) unmatched.push(tok);
    }
    return { filled: filledNames, unmatched: unmatched, foundBox: foundBox, hasOptions: hasOptions, desiredByKey: desiredByKey };
  }
  function fillSkins(raw, preferredEntries) {
    var entries = preferredEntries && preferredEntries.length
      ? preferredEntries
      : splitSkins(raw).map(function (tok) { return { tok: tok, prefer: '' }; });
    var tokens = entries.map(function (e) { return e.tok; });
    if (!tokens.length) return { filled: [], unmatched: [], foundBox: false };
    var groups = getSkinBoxes();
    var res = computeSkinMatches(entries, groups);
    if (!res.foundBox) return { filled: [], unmatched: tokens, foundBox: false, noChipBox: false };
    if (!res.hasOptions) return { filled: [], unmatched: tokens, foundBox: true, noChipBox: true };
    for (var g3 = 0; g3 < groups.length; g3++) {
      var grp = groups[g3];
      if (!grp.box) continue;
      var chipsAll = getChips(grp.box);
      if (!chipsAll.length) continue;
      var desired = res.desiredByKey[grp.key] || [];
      var activeBefore = [];
      for (var p = 0; p < chipsAll.length; p++) {
        if (isChipActive(chipsAll[p])) activeBefore.push(cleanText(chipsAll[p].textContent));
      }
      for (var a = 0; a < chipsAll.length; a++) {
        var txt = cleanText(chipsAll[a].textContent);
        if (activeBefore.indexOf(txt) !== -1 && desired.indexOf(txt) === -1) clickChip(chipsAll[a]);
      }
      for (var d = 0; d < desired.length; d++) {
        if (activeBefore.indexOf(desired[d]) !== -1) continue;
        for (var b = 0; b < chipsAll.length; b++) {
          if (cleanText(chipsAll[b].textContent) === desired[d]) { clickChip(chipsAll[b]); break; }
        }
      }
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
    return { filled: res.filled, unmatched: res.unmatched, foundBox: true, noChipBox: false };
  }
  async function collectMobileSkinOptions(groups) {
    for (var i = 0; i < groups.length; i++) {
      var grp = groups[i];
      if (!grp.box) continue;
      var trig = grp.box.querySelector('.mobile-multi-trigger');
      if (!trig) continue;
      trig.click();
      await sleep(220);
      var sheet = document.querySelector('.mobile-picker-sheet--multi');
      if (!sheet) continue;
      var opts = Array.prototype.slice.call(sheet.querySelectorAll('.mobile-picker-option'));
      grp.mobileOptions = opts.map(function (o) {
        var lbl = o.querySelector('.mobile-picker-option__label');
        return cleanText((lbl || o).textContent);
      });
      grp.mobileSelected = opts.filter(function (o) { return /(^|\s)active(\s|$)/.test(String(o.className || '')); }).map(function (o) {
        var lbl = o.querySelector('.mobile-picker-option__label');
        return cleanText((lbl || o).textContent);
      });
      var cancel = sheet.querySelector('.mobile-picker-sheet__head button:not(.is-primary)');
      if (cancel) cancel.click(); else trig.click();
      await sleep(220);
    }
  }
  async function fillSkinsMobile(raw, preferredEntries, groups) {
    var entries = preferredEntries && preferredEntries.length
      ? preferredEntries
      : splitSkins(raw).map(function (tok) { return { tok: tok, prefer: '' }; });
    var tokens = entries.map(function (e) { return e.tok; });
    if (!tokens.length) return { filled: [], unmatched: [], foundBox: false };
    await collectMobileSkinOptions(groups);
    var res = computeSkinMatches(entries, groups);
    if (!res.foundBox) return { filled: [], unmatched: tokens, foundBox: false, noChipBox: false };
    if (!res.hasOptions) return { filled: [], unmatched: tokens, foundBox: true, noChipBox: true };
    for (var i = 0; i < groups.length; i++) {
      var grp = groups[i];
      if (!grp.box) continue;
      var trig = grp.box.querySelector('.mobile-multi-trigger');
      if (!trig) continue;
      trig.click();
      await sleep(220);
      var sheet = document.querySelector('.mobile-picker-sheet--multi');
      if (!sheet) continue;
      var opts = Array.prototype.slice.call(sheet.querySelectorAll('.mobile-picker-option'));
      var desired = res.desiredByKey[grp.key] || [];
      var wantNone = desired.length === 0;
      for (var k = 0; k < opts.length; k++) {
        var lbl = opts[k].querySelector('.mobile-picker-option__label');
        var label = cleanText((lbl || opts[k]).textContent);
        var active = /(^|\s)active(\s|$)/.test(String(opts[k].className || ''));
        var isNone = label === '无' || /^无[（(]/.test(label);
        var want = wantNone ? isNone : desired.indexOf(label) !== -1;
        if (active !== want) opts[k].click();
      }
      await sleep(80);
      var confirm = sheet.querySelector('.mobile-picker-sheet__head button.is-primary');
      if (confirm) confirm.click(); else trig.click();
      await sleep(220);
      touchKey(grp.key, grp.names, 'multi');
    }
    return { filled: res.filled, unmatched: res.unmatched, foundBox: true, noChipBox: false };
  }
  async function fillMobileOnlineTime(box, times) {
    if (!box) return false;
    if (!box.querySelector('.mobile-time-trigger')) return false;
    for (var i = 0; i < 2; i++) {
      var triggers = box.querySelectorAll('.mobile-time-trigger');
      if (triggers.length < 2) return false;
      triggers[i].click();
      await sleep(220);
      var sheet = document.querySelector('.mobile-picker-sheet.mobile-time-picker-sheet') || document.querySelector('.mobile-time-picker-sheet');
      if (!sheet) return false;
      var parts = String(times[i] || '').split(':');
      if (parts.length < 2) return false;
      var cols = sheet.querySelectorAll('.mobile-time-picker__options--wheel');
      if (cols.length < 2) return false;
      for (var c = 0; c < 2; c++) {
        var target = parts[c];
        var btns = Array.prototype.slice.call(cols[c].querySelectorAll('button'));
        var hit = btns.filter(function (b) { return String(b.textContent || '').trim() === target; })[0];
        if (hit) hit.click();
      }
      await sleep(80);
      var confirm = sheet.querySelector('.mobile-picker-sheet__head button.is-primary');
      if (!confirm) return false;
      confirm.click();
      await sleep(240);
    }
    return true;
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
  async function runRecognize(fromClick) {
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
    var parsedPort = getMapVal(parseAccountMap(text), FIELD_SPECS.order_port).toUpperCase();
    var cascader = getRoot().querySelector('.el-cascader.cascader');
    var portInput = cascader && cascader.querySelector('input');
    if (portInput && /^[A-E]{1,2}$/.test(parsedPort) && portInput.value !== parsedPort && state.selectingPort !== parsedPort) {
      state.selectingPort = parsedPort;
      if (portInput.getAttribute('aria-expanded') !== 'true') cascader.click();
      setTimeout(function () {
        var choices = document.querySelectorAll('.el-cascader-node');
        var choice = Array.from(choices).find(function (node) {
          return node.getClientRects().length && cleanText(node.textContent) === parsedPort;
        });
        if (choice) {
          choice.click();
          setTimeout(function () { state.selectingPort = ''; runRecognize(fromClick); }, 400);
        } else {
          state.selectingPort = '';
          renderResult('请选择端口后点击「识别并填充」。');
        }
      }, 150);
      return;
    }
    if (!fieldReady()) {
      state.pending = true;
      renderResult('<div class="dl-ar-warn">已读取模板内容。请先选择「01 选择端口」，表单加载后会自动为您填入；选择完成后也可再次点击「识别并填充」。</div>');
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
    var typoNotes = [];
    var unmatchedSkins = [];
    var skinManualOnly = false;
    var warn = '';

    // 订单端口 / 选择端口（用于发布后生成订单编号：端口A白天 A 开头，晚间 a 开头）
    var portRaw = getMapVal(map, FIELD_SPECS.order_port, typoNotes);
    var orderPort = '';
    if (portRaw !== '') {
      var portMatch = toHalfWidth(portRaw).match(/^[A-Za-z]{1,2}$/);
      if (portMatch) orderPort = portMatch[0].toUpperCase();
      window.__DL_ORDER_PORT__ = orderPort;
      if (orderPort) filled.push('选择端口 ' + orderPort);
      else extras.push(['选择端口', portRaw]);
    } else {
      window.__DL_ORDER_PORT__ = '';
    }
    state.orderPort = orderPort;

    // 纯币（独立字段）
    var coinRaw = getMapVal(map, FIELD_SPECS.gold_coin, typoNotes);
    if (coinRaw !== '') {
      var coinM = parseCoinToM(coinRaw);
      if (setInputByKey('gold_coin', ['纯币'], coinM)) {
        filled.push('纯币 ' + coinM + 'M');
        touchKey('gold_coin', ['纯币'], 'input');
      }
    }
    // 流动资产总数（独立字段，不同步纯币、不参与估价）
    var totalRaw = getMapVal(map, FIELD_SPECS.total_assets, typoNotes);
    if (totalRaw !== '') {
      var totalM = parseCoinToM(totalRaw);
      if (setInputByKey('total_assets', ['流动资产总数'], totalM)) {
        filled.push('流动资产总数 ' + totalM + 'M');
        touchKey('total_assets', ['流动资产总数'], 'input');
      } else {
        extras.push(['流动资产总数', totalRaw]);
      }
    }
    var flowRaw = getMapVal(map, FIELD_SPECS.flow_type, typoNotes);
    if (flowRaw !== '') extras.push(['出流动还是纯币', flowRaw]);

    // AWM / 满耐6头 / 满耐6甲 / 其他红蛋 / 咖啡豆 / 乌龟包 / 巴雷特 / 九格体验卡
    var numFields = [
      { labels: FIELD_SPECS.awm, key: 'awm', names: ['AWM'], title: 'AWM' },
      { labels: FIELD_SPECS.six_head, key: 'six_head', names: ['6头（满耐）', '6头'], title: '满耐6头' },
      { labels: FIELD_SPECS.six_armor, key: 'six_armor', names: ['6甲（满耐）', '6甲'], title: '满耐6甲' },
      { labels: FIELD_SPECS.other_red_egg, key: 'other_red_egg', names: ['红蛋（组）', '红蛋'], title: '其他红蛋' },
      { labels: FIELD_SPECS.coffee_bean, key: 'coffee_bean', names: ['咖啡豆'], title: '咖啡豆' },
      { labels: FIELD_SPECS.turtle_pack, key: 'turtle_pack', names: ['乌龟包'], title: '乌龟包' },
      { labels: FIELD_SPECS.slot_9_trial_card, key: 'slot_9_trial_card', names: ['3*3体验卡（赛季九格禁止填写）', '3*3体验卡'], title: '九格体验卡' },
      { labels: FIELD_SPECS.blt, key: 'blt', names: ['巴雷特子弹'], title: '巴雷特子弹' }
    ];
    numFields.forEach(function (item) {
      var raw = getMapVal(map, item.labels, typoNotes);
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
    var rankRaw = getMapVal(map, FIELD_SPECS.rank, typoNotes);
    if (rankRaw !== '') {
      var rr = setSingleChip('rank', ['段位'], '段位', matchRankChip(rankRaw), rankRaw);
      if (rr.ok) filled.push('段位 ' + rr.value); else extras.push(['段位', rankRaw]);
    }
    // 绝密KD
    var kdRaw = getMapVal(map, FIELD_SPECS.secret_kd, typoNotes);
    if (kdRaw !== '') {
      var kd = pickNumber(kdRaw);
      if (kd !== null && setInputByKey('secret_kd', ['绝密KD'], kd)) { filled.push('绝密KD ' + kd); touchKey('secret_kd', ['绝密KD'], 'input'); }
      else extras.push(['绝密KD', kdRaw]);
    }
    // 等级
    var lvRaw = getMapVal(map, FIELD_SPECS.level, typoNotes);
    if (lvRaw !== '') {
      var lv = pickInt(lvRaw);
      if (lv !== null && setInputByKey('level', ['等级'], lv)) { filled.push('等级 ' + lv); touchKey('level', ['等级'], 'input'); }
      else extras.push(['等级', lvRaw]);
    }
    // 保险几格 / 保险
    var insRaw = getMapVal(map, FIELD_SPECS.insurance_slots, typoNotes);
    if (insRaw !== '') {
      var ir = setSingleChip('insurance_slots', ['保险格数'], '保险格数', matchLevelChip(insRaw, '格'), insRaw);
      if (ir.ok) filled.push('保险 ' + ir.value); else extras.push(['保险', insRaw]);
    }
    // 体力 / 负重 / 洗消舱 / 潜水
    var chipIntFields = [
      { labels: FIELD_SPECS.stamina, key: 'stamina', names: ['体力'], title: '体力', suffix: '级' },
      { labels: FIELD_SPECS.carry_weight, key: 'carry_weight', names: ['负重'], title: '负重', suffix: '级' },
      { labels: FIELD_SPECS.decontamination, key: 'decontamination', names: ['洗消舱等级'], title: '洗消舱', suffix: '级' },
      { labels: FIELD_SPECS.diving_center, key: 'diving_center', names: ['潜水等级'], title: '潜水', suffix: '级' }
    ];
    chipIntFields.forEach(function (item) {
      var raw = getMapVal(map, item.labels, typoNotes);
      if (raw === '') return;
      var resChip = setSingleChip(item.key, item.names, item.title, matchLevelChip(raw, item.suffix), raw);
      if (resChip.ok) filled.push(item.title + ' ' + resChip.value); else extras.push([item.title, raw]);
    });
    // 上号方式
    var loginRaw = getMapVal(map, FIELD_SPECS.login_method, typoNotes);
    if (loginRaw !== '') {
      var lr = setSingleChip('login_method', ['上号方式'], '上号方式', matchLoginChip(loginRaw), loginRaw);
      if (lr.ok) filled.push('上号方式 ' + lr.value); else extras.push(['上号方式', loginRaw]);
    }
    // 可辅助上号时间
    var onlineRaw = getMapVal(map, FIELD_SPECS.online_time, typoNotes);
    if (onlineRaw !== '') {
      var onlineTimes = pickTimes(onlineRaw);
      var onlineBox = findField('online_time', ['可辅助上号时间']);
      var onlineInputs = onlineBox ? onlineBox.querySelectorAll('input') : [];
      var timeOk = false;
      if (onlineTimes.length >= 2) {
        if (onlineInputs.length >= 2) {
          setRawInput(onlineInputs[0], onlineTimes[0]);
          setRawInput(onlineInputs[1], onlineTimes[1]);
          timeOk = true;
        } else if (onlineBox && onlineBox.querySelector('.mobile-time-trigger')) {
          timeOk = await fillMobileOnlineTime(onlineBox, onlineTimes);
        }
      }
      if (timeOk) {
        filled.push('可辅助上号时间 ' + onlineTimes[0] + '-' + onlineTimes[1]);
        touchKey('online_time', ['可辅助上号时间'], 'time');
      } else {
        extras.push(['可辅助上号时间', onlineRaw]);
      }
    }
    // 区服 / 游戏大区
    var regionRaw = getMapVal(map, FIELD_SPECS.game_region, typoNotes);
    if (regionRaw !== '') {
      var regionMatcher = (function (v) {
        var vx = /vx|wx|微信|v区/i.test(v);
        var qq = /qq|q区|扣扣|企鹅/i.test(v);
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
    // 是否自己实名 / 实名情况
    var rnRaw = getMapVal(map, FIELD_SPECS.realname_status, typoNotes);
    if (rnRaw !== '') {
      var rn = setSingleChip('realname_status', ['实名情况'], '实名', matchRealnameChip(rnRaw), rnRaw);
      if (rn.ok) filled.push('实名 ' + rn.value); else extras.push(['实名情况', rnRaw]);
    }
    // 游戏ID修改
    var gidRaw = getMapVal(map, FIELD_SPECS.game_id_modify, typoNotes);
    if (gidRaw !== '') {
      var gidHardNo = /不可|不能|不行|无法|改不了|没法改|没有改名卡|cd|冷却|否/i.test(gidRaw);
      var gmr = setSingleChip('game_id_modify', ['游戏ID修改'], '游戏ID修改', function (t) {
        var n = cleanText(t);
        return gidHardNo ? n.indexOf('不可') !== -1 : n.indexOf('可修改') !== -1;
      }, gidRaw);
      if (gmr.ok) filled.push('游戏ID修改 ' + gmr.value); else extras.push(['游戏ID修改', gidRaw]);
    }

    // 皮肤 / 刀皮 / 近战武器 / 武器皮肤 / 干员皮肤（保留来源偏好，跨类也可兜底匹配）
    var skinEntries = [];
    var skinParts = [];
    [
      { labels: FIELD_SPECS.skin_all, prefer: '' },
      { labels: FIELD_SPECS.knife_skin, prefer: 'knife_skin' },
      { labels: FIELD_SPECS.red_skin, prefer: 'red_skin' },
      { labels: FIELD_SPECS.gold_skin, prefer: 'gold_skin' }
    ].forEach(function (src) {
      var sv = getMapVal(map, src.labels, typoNotes);
      if (sv !== '') {
        skinParts.push(sv);
        splitSkins(sv).forEach(function (tok) {
          skinEntries.push({ tok: tok, prefer: src.prefer });
        });
      }
    });
    var skinRaw = skinParts.join('、');
    if (skinRaw !== '') {
      var skinGroups = getSkinBoxes();
      var isMobileSkin = skinGroups.some(function (grp) { return grp.box && grp.box.querySelector('.mobile-multi-trigger'); });
      var sk = isMobileSkin ? await fillSkinsMobile(skinRaw, skinEntries, skinGroups) : fillSkins(skinRaw, skinEntries);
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
    [
      { title: '登陆省市', labels: FIELD_SPECS.province },
      { title: '日常在线时间', labels: FIELD_SPECS.daily_online },
      { title: '大红包', labels: FIELD_SPECS.big_red }
    ].forEach(function (item) {
      var v = getMapVal(map, item.labels, typoNotes);
      if (v !== '') extras.push([item.title, v]);
    });

    if (!filled.length && !extras.length) {
      renderResult('<div class="dl-ar-err">未识别到可填入的字段，请检查模板内容格式（例如：纯币：100m）。</div>');
      return;
    }
    var html = '<div class="dl-ar-result-title">识别结果</div>';
    if (filled.length) {
      html += '<div class="dl-ar-row"><span class="dl-ar-k">已自动填入</span><span class="dl-ar-v">' + escHtml(filled.join('；')) + '</span></div>';
    }
    if (typoNotes.length) {
      html += '<div class="dl-ar-row dl-ar-sub"><span class="dl-ar-k">智能纠错</span><span class="dl-ar-v">' + escHtml(typoNotes.join('；')) + '</span></div>';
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
