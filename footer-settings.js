const defaults={
  "logo": "",
  "desc": "专业、安全、低价的游戏账号租赁平台。",
  "guide": "平台指南",
  "links": "首页|/\n租号大厅|/list\n常见问题|/common-problem\n平台公告|/platform-notice",
  "business": "商务合作",
  "partners": "关于{品牌}|/about",
  "contact": "联系我们",
  "hotline": "客服热线",
  "tel": "",
  "wechat": "客服微信",
  "wx": "",
  "company": "",
  "companyImage": "",
  "companyUrl": "/problem/4",
  "copy": "© 2026 {品牌} 版权所有",
  "icp": "",
  "icpUrl": "https://beian.miit.gov.cn/",
  "terms": "用户协议",
  "termsUrl": "/agreement/user",
  "privacy": "隐私政策",
  "privacyUrl": "/agreement/privacy"
};

const keys=Object.keys(defaults).map(k=>'footer_'+k);
function cleanUrl(s){
  return !s||/^(?:\/(?!\/)|https?:\/\/)[^\s\\<>"']*$/i.test(s);
}
function check(b){
  for(const key of keys){
    if(b[key]==null)continue;
    const value=String(b[key]).trim();
    if(key==='footer_companyImage'&&value&&!/^\/admin-uploads\/[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp|gif)$/i.test(value))return '公司资质图片请使用上传按钮上传';
    if((key.endsWith('Url')||key==='footer_logo')&&!cleanUrl(value))return '请检查页脚图片或链接地址';
    if(['footer_links','footer_partners'].includes(key)&&value.split('\n').some(row=>row.trim()&&(!row.split('|')[0].trim()||!cleanUrl(row.split('|').slice(1).join('|').trim()))))return '页脚导航请按 名称|地址 填写，地址以 / 或 http(s) 开头';
  }
}
function settings(s){
  const out={...s};
  for(const [k,v] of Object.entries(defaults))out['footer_'+k]??=v.replace('{品牌}',()=>s.brand_name||'东来网络');
  return out;
}
function view(s){
  const data=settings(s),o={brand:s.brand_name};
  for(const k of Object.keys(defaults))o[k]=data['footer_'+k];
  o.logo ||= s.logo;o.tel ||= s.customer_service;o.wx ||= s.customer_service_wechat;
  return o;
}
module.exports={keys,check,settings,view};
