/* 线下收款人工确认页（微信 / 支付宝转账后由商户确认） */
const { yuan, STATE_TEXT } = require('./shop-store.js');

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderPayManual(order, settings) {
  const s = settings || {};
  if (!order) {
    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>订单不存在</title></head><body style="font-family:Microsoft YaHei,system-ui,sans-serif;background:#0b1a33;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center"><h2>订单不存在</h2><p style="color:#9fb6d9">请返回订单页面重新发起支付</p></div></body></html>';
  }
  const paid = Number(order.pay_status) > 0;
  const payLabel = Number(order.pay_type) === 2 ? '支付宝' : (Number(order.pay_type) === 3 ? '余额支付' : '微信');
  const cs = s.customer_service || s.customer_service_wechat || '';
  const wx = s.customer_service_wechat || '';
  const qr = s.service_qrcode || s.fighter_group_qrcode || '';
  const hours = s.service_hours || '9:00-24:00';
  const brand = s.brand_name || '东来网络';
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(brand)} · 扫码/转账支付</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;font-family:"Microsoft YaHei",system-ui,-apple-system,sans-serif;background:linear-gradient(135deg,#081a36 0%,#12305c 55%,#0a2440 100%);color:#fff;display:flex;align-items:center;justify-content:center;padding:20px}
.card{width:100%;max-width:520px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.16);border-radius:22px;padding:30px 28px;box-shadow:0 24px 60px rgba(0,0,0,.35)}
.brand{font-size:12px;letter-spacing:3px;color:#8fc4ff;margin-bottom:8px}.title{font-size:24px;font-weight:800;margin:0 0 16px}
.amt{font-size:38px;font-weight:800;color:#ffd166;margin:6px 0 2px}.amt small{font-size:16px;font-weight:600;margin-right:4px}
.row{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px dashed rgba(255,255,255,.14);font-size:14px;color:#d7e6ff}
.row b{color:#fff;word-break:break-all;text-align:right}.tip{margin:16px 0 0;font-size:13px;line-height:1.9;color:#a9c3e6}
.qr{width:180px;height:180px;object-fit:contain;background:#fff;border-radius:14px;padding:8px;display:block;margin:16px auto 4px}
.status{margin-top:18px;padding:14px 16px;border-radius:14px;font-size:14px;font-weight:700;text-align:center;background:rgba(47,125,246,.18);border:1px solid rgba(120,180,255,.35);color:#cfe4ff}
.status.ok{background:rgba(40,180,110,.22);border-color:rgba(80,230,160,.5);color:#a6f5cc}
.btns{display:flex;gap:10px;margin-top:16px}.btn{flex:1;text-align:center;padding:12px 10px;border-radius:12px;text-decoration:none;font-size:14px;font-weight:700;border:none;cursor:pointer}
.btn-primary{background:linear-gradient(135deg,#1a4ea6,#2f7be0);color:#fff}.btn-ghost{background:rgba(255,255,255,.1);color:#dbe9ff}
.cs{background:rgba(255,255,255,.06);border-radius:14px;padding:12px 16px;margin-top:16px;font-size:13px;color:#d7e6ff;line-height:1.9}
</style></head>
<body>
<div class="card">
  <div class="brand">${esc(brand)} · 收银台</div>
  <h1 class="title">${paid ? '支付成功' : (payLabel === '支付宝' ? '支付宝转账支付' : '微信转账支付')}</h1>
  <div class="amt"><small>¥</small>${esc(yuan(order.pay_cents))}</div>
  <div class="row"><span>订单号</span><b>${esc(order.order_no)}</b></div>
  <div class="row"><span>商品</span><b>${esc(order.product_name)}</b></div>
  <div class="row"><span>支付方式</span><b>${esc(payLabel)}（商户人工确认）</b></div>
  <div class="row"><span>当前状态</span><b id="stText">${esc(STATE_TEXT[String(order.state)] || order.state_text || '')}${paid ? '（已支付）' : '（等待商户确认收款）'}</b></div>
  ${paid ? '' : `<p class="tip">请使用${esc(payLabel)}向平台商户转账 <b>¥${esc(yuan(order.pay_cents))}</b>，转账时备注订单号 <b>${esc(order.order_no)}</b>；转账完成后请联系客服并提供订单号，商户确认收款后本页面会自动更新为已支付，订单账号信息随即可在订单详情查看。</p>`}
  ${qr && !paid ? `<img class="qr" src="${esc(qr)}" alt="客服二维码"/>` : ''}
  <div class="cs">
    ${cs ? `<div>客服电话：<b>${esc(cs)}</b></div>` : ''}
    ${wx ? `<div>客服微信：<b>${esc(wx)}</b></div>` : ''}
    <div>服务时间：${esc(hours)}</div>
    ${paid ? '' : '<div>也可以由管理员在后台「订单管理」中点击「确认收款」完成入账。</div>'}
  </div>
  <div class="status ${paid ? 'ok' : ''}" id="statusBox">${paid ? '已收到款项，订单已生效，可返回订单详情查看账号信息。' : '等待商户确认收款中，请保持本页面打开…'}</div>
  <div class="btns">
    <a class="btn btn-ghost" href="/profile/buy-order/${Number(order.id)}">查看订单详情</a>
    <button class="btn btn-primary" onclick="check(true)">我已完成转账，刷新状态</button>
  </div>
</div>
<script>
var orderNo=${JSON.stringify(order.order_no)}, orderId=${Number(order.id)}, paid=${paid ? 'true' : 'false'};
var box=document.getElementById('statusBox'), stText=document.getElementById('stText');
function setPaid(){
  paid=true; box.className='status ok'; box.textContent='已收到款项，订单已生效，可返回订单详情查看账号信息。';
  stText.textContent='租赁中（已支付）';
  var btn=document.querySelector('.btn-primary'); if(btn){btn.textContent='支付成功'; btn.disabled=true;}
  setTimeout(function(){ try{ window.location.href='/profile/buy-order/'+orderId; }catch(e){} }, 2200);
}
function check(manual){
  fetch('/api/xilumarket.pay/pay_status?order_no='+encodeURIComponent(orderNo)+'&order_id='+orderId,{cache:'no-store'}).then(function(r){return r.json();}).then(function(j){
    if(j && j.code===1 && j.data && j.data.paid){ if(!paid) setPaid(); else box.textContent='已收到款项，订单已生效。'; }
    else if(manual && !paid){ box.textContent='暂未收到商户确认，请稍候片刻再试，或联系客服加急确认。'; }
    if(j && j.code===1 && j.data && j.data.state===-1){ box.textContent='订单已取消或已关闭，请返回重新下单。'; }
  }).catch(function(){});
}
if(!paid){ setInterval(function(){ if(!paid) check(false); }, 3000); }
</script>
</body></html>`;
}

function renderRealnameVerify(record, settings) {
  const s = settings || {};
  if (!record) {
    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>验证链接已失效</title></head><body style="font-family:Microsoft YaHei,system-ui,sans-serif;background:#0b1a33;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center"><h2>验证链接无效或已过期</h2><p style="color:#9fb6d9">请返回原页面重新获取实名验证链接</p></div></body></html>';
  }
  const brand = s.brand_name || '东来网络';
  const verified = !!record.verified;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(brand)} · 实名认证</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;font-family:"Microsoft YaHei",system-ui,-apple-system,sans-serif;background:linear-gradient(135deg,#081a36 0%,#12305c 55%,#0a2440 100%);color:#fff;display:flex;align-items:center;justify-content:center;padding:20px}
.card{width:100%;max-width:480px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.16);border-radius:22px;padding:30px 28px;box-shadow:0 24px 60px rgba(0,0,0,.35)}
.brand{font-size:12px;letter-spacing:3px;color:#8fc4ff;margin-bottom:8px}.title{font-size:24px;font-weight:800;margin:0 0 14px}
.row{display:flex;justify-content:space-between;gap:12px;padding:11px 0;border-bottom:1px dashed rgba(255,255,255,.14);font-size:14px;color:#d7e6ff}.row b{color:#fff}
.tip{margin:16px 0 0;font-size:13px;line-height:1.9;color:#a9c3e6}
.status{margin-top:16px;padding:14px 16px;border-radius:14px;font-size:14px;font-weight:700;text-align:center;background:rgba(47,125,246,.18);border:1px solid rgba(120,180,255,.35);color:#cfe4ff}
.status.ok{background:rgba(40,180,110,.22);border-color:rgba(80,230,160,.5);color:#a6f5cc}
.btn{display:block;width:100%;margin-top:16px;padding:13px 10px;border-radius:12px;font-size:15px;font-weight:700;border:none;cursor:pointer;background:linear-gradient(135deg,#1a4ea6,#2f7be0);color:#fff}
.btn:disabled{opacity:.6;cursor:default}.btn.ghost{background:rgba(255,255,255,.1);color:#dbe9ff}
</style></head>
<body>
<div class="card">
  <div class="brand">${esc(brand)} · 实名认证</div>
  <h1 class="title">${verified ? '实名验证已完成' : '身份证实名验证'}</h1>
  <div class="row"><span>真实姓名</span><b>${esc(record.username || '')}</b></div>
  <div class="row"><span>证件号码</span><b>${esc(record.idcardNo || '')}</b></div>
  <p class="tip">${verified ? '您的实名信息已通过验证，请返回原页面继续操作。' : '请确认以上实名信息与本人证件一致，点击下方按钮完成验证。验证通过后请返回原页面继续操作。'}</p>
  <div class="status ${verified ? 'ok' : ''}" id="box">${verified ? '已验证通过' : '等待验证'}</div>
  ${verified ? '<button class="btn ghost" onclick="window.close()">关闭本页面</button>' : '<button class="btn" id="okBtn" onclick="confirmRealname()">点击完成实名验证</button>'}
</div>
<script>
var token=${JSON.stringify(String(record.token || ''))};
if(!token){ token = new URLSearchParams(location.search).get('token') || ''; }
function confirmRealname(){
  var btn=document.getElementById('okBtn'), box=document.getElementById('box');
  if(btn){ btn.disabled=true; btn.textContent='验证中…'; }
  fetch('/api/xilumarket.realname/confirm',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:token})}).then(function(r){return r.json();}).then(function(j){
    if(j && Number(j.code)===1){
      box.className='status ok'; box.textContent='实名验证完成，请返回原页面继续操作';
      if(btn){ btn.textContent='已验证完成'; }
    } else {
      box.textContent=(j && j.msg) || '验证失败，请返回原页面重试';
      if(btn){ btn.disabled=false; btn.textContent='重新验证'; }
    }
  }).catch(function(){
    box.textContent='网络异常，请稍后重试';
    if(btn){ btn.disabled=false; btn.textContent='重新验证'; }
  });
}
</script>
</body></html>`;
}

module.exports = { renderPayManual, renderRealnameVerify };
