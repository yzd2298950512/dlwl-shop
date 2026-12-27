'use strict';
const crypto=require('node:crypto');
const http=require('node:http');
function dispatchLocal(mobile,event,code) {
  const data=JSON.stringify({mobile,event,code});
  return new Promise((resolve,reject)=>{
    const req=http.request({socketPath:'/run/dlwl-sms.sock',method:'POST',path:'/send',agent:false,
      headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(data)}},res=>{
        res.resume();
        if(res.statusCode===204)resolve();else reject(Error('短信发送失败'));
      });
    req.setTimeout(23000,()=>req.destroy(Error('短信超时')));
    req.on('error',reject);
    req.end(data);
  });
}
module.exports = function createSms(store, sender) {
  const {get,run,tx}=store.raw;
  const key=crypto.randomBytes(32);
  const digest=s=>crypto.createHmac('sha256',key).update(s).digest();
  const rateKey=s=>crypto.createHash('sha256').update(s).digest('hex');
  store.db.exec(`CREATE TABLE IF NOT EXISTS sms_limits(phone TEXT,ip TEXT,sent INTEGER);
    CREATE INDEX IF NOT EXISTS sms_time ON sms_limits(sent);
    CREATE TABLE IF NOT EXISTS sms_otp(phone TEXT,purpose TEXT,mac BLOB,expires INTEGER,attempts INTEGER,PRIMARY KEY(phone,purpose))`);
  function reserve(phone,ip) {
    const now=Date.now();
    return tx(()=>{
      run('DELETE FROM sms_limits WHERE sent<=?',now-86400000);
      run('DELETE FROM sms_otp WHERE expires<=?',now);
      if(get('SELECT 1 FROM sms_limits WHERE phone=? AND sent>?',phone,now-60000))return '请在上次发送 60 秒后重试';
      const n=get('SELECT COUNT(*) total,SUM(phone=?) daily,SUM(phone=? AND sent>?) hourly,SUM(ip=? AND sent>?) origin FROM sms_limits',phone,phone,now-3600000,ip,now-3600000);
      if(n.daily>=10 || n.hourly>=5 || n.origin>=20 || n.total>=500)return '发送次数已达上限，请稍后再试';
      run('INSERT INTO sms_limits VALUES(?,?,?)',phone,ip,now);
      return '';
    });
  }
  async function send(mobile,event,ip) {
    if(!/^1[3-9]\d{9}$/.test(mobile))return '请输入正确的手机号';
    if(!['register','mobilelogin','resetpwd','scanbuy'].includes(event))return '暂不支持该短信用途';
    if(store.isBlacklisted({mobile,ip}))return '当前账号或网络暂不可发送短信';
    const user=store.findUserByMobile(mobile);
    if(event==='register' && user)return '该手机号已注册，请直接登录';
    if(event==='scanbuy'){ if(user && user.status==='禁用')return '该号码无法使用此功能'; }
    else if(event==='mobilelogin'){ if(user && user.status==='禁用')return '该号码无法使用此功能'; }
    else if(event!=='register' && (!user || user.status==='禁用'))return '该号码无法使用此功能';
    try {
      const dispatch=sender || dispatchLocal;
      const phone=rateKey(mobile);
      const reason=reserve(phone,rateKey(ip));
      if(reason)return reason;
      const code=String(crypto.randomInt(100000,1000000));
      await dispatch(mobile,event,code);
      run('INSERT OR REPLACE INTO sms_otp VALUES(?,?,?,?,0)',phone,event,digest(mobile+event+code),Date.now()+300000);
      return '';
    } catch(e) {
      const safe=value=>/^[a-zA-Z._][a-zA-Z0-9._-]{0,60}$/.test(value||'')?value:'-';
      console.warn('SMS_SEND_FAILED',safe(e?.name),safe(e?.code),safe(e?.data?.Code),safe(e?.cause?.code),Number(e?.statusCode)||0,String(e.stack||'').split('\n').filter(line=>line.includes('sms-service.js:')).map(line=>line.match(/sms-service.js:\d+/)?.[0]).join(','));

      return '短信发送失败，请稍后重试或联系客服';
    }
  }
  function consume(mobile,event,code) {
    if(!/^1[3-9]\d{9}$/.test(mobile) || !/^\d{6}$/.test(code))return false;
    const phone=rateKey(mobile);
    return tx(()=>{
      const row=get('SELECT * FROM sms_otp WHERE phone=? AND purpose=?',phone,event);
      if(!row || row.expires<=Date.now() || row.attempts>=5)return false;
      if(!crypto.timingSafeEqual(row.mac,digest(mobile+event+code))){
        run('UPDATE sms_otp SET attempts=attempts+1 WHERE phone=? AND purpose=?',phone,event);
        return false;
      }
      run('DELETE FROM sms_otp WHERE phone=? AND purpose=?',phone,event);
      return true;
    });
  }
  return {send,consume};
};
