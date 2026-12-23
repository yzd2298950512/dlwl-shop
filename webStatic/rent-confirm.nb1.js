window.dlwlConfirmRent = async function(api,router,product){
  if(document.getElementById('dl-rent'))return;
  const ids=Number(product.id), d=document.createElement('dialog');
  d.id='dl-rent';
  d.setAttribute('aria-labelledby','dr-title');
  d.innerHTML=`<style>
    html:has(#dl-rent[open]){overflow:hidden}
    #dl-rent{position:fixed;inset:0;margin:auto;width:min(400px,calc(100vw - 28px));padding:24px;box-sizing:border-box;max-height:92dvh;overflow:auto;background:white;color:#20242b;border:none;border-radius:17px;box-shadow:0 24px 72px #0003;font:16px/1.5 system-ui,sans-serif}
    #dl-rent::backdrop{background:rgba(0,0,0,.46)}
    #dl-rent h2{font-size:20px;font-weight:700;margin:0 0 20px}
    #dl-rent .line{display:flex;align-items:center;justify-content:space-between;color:#60697a;margin:12px 0;font-size:17px}
    #dl-rent output{color:#20242b;font-variant-numeric:tabular-nums}
    #dl-rent .total{border-block:1px solid #e9eef4;border-bottom-style:dashed;padding:13px 0;margin:16px 0}
    #dl-rent .total output{font-size:26px;font-weight:700;color:#ef454b}
    #dl-rent label{display:block;font-size:14px;color:#657280;margin-bottom:7px}
    #dl-rent .row{display:flex;gap:10px}
    #dl-rent input[type=text]{box-sizing:border-box;min-width:0;flex:1;border:1px solid #dae4ec;border-radius:10px;padding:0 12px;color:#18283b;background:white;font:inherit}
    #dl-rent button{cursor:pointer;border:0;border-radius:10px;padding:0 16px;min-height:43px;background:#20b997;color:white;font-weight:700;font-size:16px}
    #dl-rent .actions button{flex:1;min-height:47px;background:#19a888;font-size:17px}
    #dl-rent .actions button:first-child{color:#60697a;background:#f1f3f5;font-weight:400}
    #dl-rent button:disabled{opacity:.5;cursor:default}
    #dl-rent button:enabled:hover{filter:brightness(.95)}
    #dl-rent .agree{margin:15px 0;font-size:13px;cursor:pointer}
    #dl-rent .agree input{vertical-align:middle;accent-color:#16a486}
    #dl-rent .error{color:#c03636;font-size:14px;margin:10px 0}
    #dl-rent article{white-space:pre-wrap;max-height:52dvh;overflow:auto;font-size:14px;line-height:1.85;margin-bottom:16px}
    @media(max-width:400px){#dl-rent{padding:18px}#dl-rent label{font-size:13px}}
  </style>
  <h2 id="dr-title">确认租用</h2>
  <section>
    <div class="line"><span>租金<span id="dr-days"></span></span><output>—</output></div>
    <div class="line">押金<output>—</output></div>
    <div class="line total">合计<output>—</output></div>
    <div style="display:none"><input id="dr-code" type="text" maxlength="48" autocomplete="off"><button disabled id="dr-redeem">兑换</button></div>
    <label class="agree"><input type="checkbox" disabled> 阅读并同意《交易协议》和《用户服务协议》</label>
    <div role="status" class="error"></div>
    <div class="row actions"><button>取消</button><button disabled>立即租赁</button></div>
  </section>
  <section hidden><article tabindex="0"></article><div class="row actions"><button>返回</button><button disabled>同意并继续</button></div></section>`;
  const $=s=>d.querySelector(s), [main,terms]=d.querySelectorAll('section'),
    [redeem,cancel,buy,back,agree]=d.querySelectorAll('button'),check=$('[type=checkbox]'),
    field=$('#dr-code'),error=$('.error'),title=$('h2'),article=$('article');
  let busy=false,ready=false;
  const update=()=>{check.disabled=redeem.disabled=buy.disabled=!ready||busy;cancel.disabled=field.disabled=busy};
  const unhook=router.afterEach?.(()=>{if(!busy)d.close()});
  d.onclose=()=>{unhook?.();d.remove()};
  d.oncancel=e=>{if(busy)e.preventDefault()};
  cancel.onclick=()=>d.close();
  document.body.append(d);d.showModal();title.tabIndex=-1;title.focus();
  function showTerms(i){
    busy=true;update();error.textContent='';
    api.get('/xilumarket.singlepage/config_page',{field:['buyer_transaction','user_service'][i]},{silentError:true}).then(r=>{
      if(!r?.data?.content)throw Error();
      const doc=new DOMParser().parseFromString(r.data.content,'text/html');
      doc.querySelectorAll('p,br,h2,h3,li').forEach(el=>el.after('\n'));
      article.textContent=doc.body.textContent.trim();
      title.textContent=r.data.name;main.hidden=true;terms.hidden=false;
      article.scrollTop=0;article.focus();
      article.onscroll=()=>agree.disabled=article.scrollTop+article.clientHeight<article.scrollHeight-3;
      article.onscroll();
      agree.onclick=()=>{agree.disabled=true;if(!i)showTerms(1);else{back.click();check.checked=true}};
    }).catch(()=>{back.click();error.textContent='协议加载失败，请重试'}).finally(()=>{busy=false;update()});
  }
  back.onclick=()=>{terms.hidden=true;main.hidden=false;title.textContent='确认租用'};
  check.onchange=()=>{if(check.checked){check.checked=false;showTerms(0)}};
  async function submit(useCode){
    if(!ready||busy)return;
    const code=field.value.trim();
    if(useCode&&!code){error.textContent='请输入兑换码';field.focus();return}
    if(!useCode&&code){error.textContent='已填写兑换码，请点击「兑换」。普通下单请先清空兑换码。';return}
    if(!check.checked){showTerms(0);return}
    busy=true;update();error.textContent='';
    try{
      const r=useCode?await api.post('/xilumarket.order/voucher',{action:'redeem',code,ids,agreed:true}):
        await api.post('/xilumarket.order/create_order',{ids,platform:'pc'});
      if(Number(r?.code)!==1||!Number(r.data?.id))throw Error(r?.msg||'提交失败，请重试');
      d.close();
      if(useCode){
        try{
          const chat=await import('./fastim-BtwGRXQP.v013.js');
          if(await chat.o({id:Number(r.data.session_id),type:'group'}))return;
        }catch{}
      }
      router.push('/profile/buy-order/'+Number(r.data.id));
    }catch(e){error.textContent=e?.msg||e?.message||'请先查看购买记录，确认订单状态'}
    finally{busy=false;update()}
  }
  buy.onclick=()=>submit(false);redeem.onclick=()=>submit(true);
  function prices(p){
    const h=Number(p.rental_period),rent=Number(p.account_price),deposit=Number(p.deposit_price);
    $('#dr-days').textContent=h>0?'（'+(h%24?h+' 小时':h/24+' 天')+'）':'';
    const values=[rent,deposit,Number(p.pay_price??(rent+deposit))];
    d.querySelectorAll('output').forEach((el,i)=>el.textContent=Number.isFinite(values[i])?'¥'+values[i].toFixed(2):'—');
  }
  prices(product);
  try{
    const r=await api.post('/xilumarket.order/sure',{ids},{silentError:true});
    if(Number(r?.code)!==1)throw Error(r?.msg||'当前无法租用');
    prices(r.data);ready=true;update();
  }catch(e){error.textContent=e?.msg||e?.message||'无法获取租金，请稍后重试'}
};
