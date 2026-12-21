import {k as h,b as component,r as resolve,w as slot,a0 as phone,a1 as chat} from './index-uh5BNshL.v009.js';
import {f as originalLogo} from './footer-logo-B4SidMCz.v009.js';
const cfg=await fetch('/api/xilumarket.offline/site_meta',{cache:'no-store'}).then(r=>r.json()).then(j=>j.data.footer).catch(()=>null)||{"brand":"东来网络","logo":"/admin-uploads/img_1797822540184_4632.png","desc":"专业、安全、低价的游戏账号租赁平台。","guide":"平台指南","links":"首页|/\n租号大厅|/list\n常见问题|/common-problem\n平台公告|/platform-notice","business":"商务合作","partners":"关于东来网络|/about","contact":"联系我们","hotline":"客服热线","tel":"","wechat":"客服微信","wx":"","company":"","companyUrl":"/problem/4","copy":"© 2026 东来网络 版权所有","icp":"","icpUrl":"https://beian.miit.gov.cn/","terms":"用户协议","termsUrl":"/agreement/user","privacy":"隐私政策","privacyUrl":"/agreement/privacy"};
const box=(cls,children)=>h('div',{class:cls},children);
function link(label,url){
  if(!label)return null;
  if(!url)return h('span',null,label);
  return h('a',{href:url,...(/^https?:/i.test(url)?{target:'_blank',rel:'noopener noreferrer'}:{})},label);
}
function column(title,items){
  return box('footer-links',[h('h4',null,title),h('ul',null,items.split('\n').filter(Boolean).map(row=>{
    const [name,...rest]=row.split('|');
    return h('li',null,[link(name.trim(),rest.join('|').trim())]);
  }))]);
}
const separated=nodes=>nodes.filter(Boolean).flatMap((item,i)=>i?[h('span',{class:'divider'},'|'),item]:[item]);
export default function renderFooter(){
  const c=cfg,icon=resolve('el-icon');
  function contact(symbol,label,value,call){
    return box('contact-item',[component(icon,null,{default:slot(()=>[component(symbol)])}),box('item-text',[
      h('span',{class:'label'},label),h(call?'a':'span',{class:'value',href:call&&value?'tel:'+value:undefined},value||'-')
    ])]);
  }
  return h('footer',{class:'app-footer',style:{overflowWrap:'anywhere'}},[box('container',[
    box('footer-grid',[
      box('footer-brand',[box('brand-logo',[h('img',{class:'brand-logo__icon',style:{background:'#f5f8ff',padding:'6px 10px',borderRadius:'8px',boxSizing:'content-box',maxWidth:'calc(100% - 20px)',objectFit:'contain'},src:c.logo||originalLogo,alt:c.brand})]),h('p',{class:'brand-desc',style:{whiteSpace:'pre-line'}},c.desc)]),
      column(c.guide,c.links),column(c.business,c.partners),
      box('footer-contact',[h('h4',null,c.contact),box('contact-card',[contact(phone,c.hotline,c.tel,true),contact(chat,c.wechat,c.wx,false)])])
    ]),
    box('footer-bottom',[box('bottom-inner',[
      h('p',{class:'copyright',style:{flexWrap:'wrap'}},separated([link(c.company,c.companyUrl),c.copy&&h('span',null,c.copy),link(c.icp,c.icpUrl)])),
      box('bottom-links',separated([link(c.terms,c.termsUrl),link(c.privacy,c.privacyUrl)]))
    ])])
  ])]);
}