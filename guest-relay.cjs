'use strict';
// Mount before body parsers. Single-process, short-lived signalling only.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const rooms=new Map(),random=()=>crypto.randomBytes(24).toString('base64url');
const loop=/^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
const publicOrigin=process.env.INTERVIEW_ORIGIN||'https://rtj-prompter.onrender.com';
function prune(){
  for(const [id,r] of rooms)if(Date.now()>r.until){
    r.host.stream?.end();r.guest.stream?.end();rooms.delete(id);
  }
}
setInterval(prune,30000).unref();
async function relay(req,res,next){
 const url=new URL(req.url,'http://localhost'),p=url.pathname;
 if(!['/guest','/guest-link.js','/interview/signal'].includes(p))return next?next():res.writeHead(404).end();
 const origin=req.headers.origin;
 res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('X-Frame-Options','DENY');
 const reply=(code,data)=>res.writeHead(code,{'Content-Type':'application/json'}).end(JSON.stringify(data));
 if(p!=='/interview/signal'){
   if(req.method!=='GET')return reply(405,{});
   const page=p==='/guest';
   res.setHeader('Content-Type',page?'text/html; charset=utf-8':'text/javascript');
   return res.end(fs.readFileSync(path.join(__dirname,page?'guest.html':'guest-link.js')));
 }
 if(origin!==publicOrigin&&!loop.test(origin))return reply(403,{});
 res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');
 res.setHeader('Access-Control-Allow-Headers','Content-Type');
 res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
 if(req.method==='OPTIONS')return res.writeHead(204).end();
 if(req.method!=='POST'||!req.headers['content-type']?.startsWith('application/json'))return reply(405,{});
 try{
   let raw='';req.setEncoding('utf8');
   for await(const s of req){raw+=s;if(raw.length>65536)return reply(413,{})}
   const {op,room,token,description,code}=JSON.parse(raw);
   if(op==='create'){
     if(!loop.test(origin)||rooms.size>=100)return reply(403,{});
     const secret=process.env.INTERVIEW_HOST_CODE;
     if(process.env.INTERVIEW_TURN_JSON&&!secret)return reply(503,{error:'Configure the private host code'});
     if(secret&&code!==secret)return reply(401,{});
     const id=random(),host=random(),guest=random();
     rooms.set(id,{until:Date.now()+1800000,host:{token:host},guest:{token:guest}});
     return reply(200,{room:id,host,guest});
   }
   const r=rooms.get(room);
   if(!r||Date.now()>r.until||!token)return reply(403,{});
   const host=r.host.token===token;
   if(!host&&token!==r.guest.token)return reply(403,{});
   const me=host?r.host:r.guest,other=host?r.guest:r.host;
   if(op==='listen'&&!me.stream&&!me.used){
     me.used=true;
     const iceServers=[{urls:'stun:stun.l.google.com:19302'}];
     if(process.env.INTERVIEW_TURN_JSON){
       const t=JSON.parse(process.env.INTERVIEW_TURN_JSON);
       if(!t.username||!t.credential||![t.urls].flat().every(u=>/^turns?:/.test(u)))throw Error();
       iceServers.push(t);
     }
     res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
     me.stream=res;res.write('data: '+JSON.stringify({iceServers})+'\n\n');
     if(me.pending)res.write(me.pending);
     const timer=setInterval(()=>res.write(': ping\n\n'),12000);
     res.on('close',()=>{clearInterval(timer);me.stream=null});return;
   }
   if(op==='send'&&!me.sent&&description?.type===(host?'offer':'answer')&&typeof description.sdp==='string'&&description.sdp.startsWith('v=0')){
     me.sent=true;
     other.pending='data: '+JSON.stringify({description:{type:description.type,sdp:description.sdp}})+'\n\n';
     other.stream?.write(other.pending);
     if(!host)r.until=Date.now()+60000;
     return reply(200,{ok:true});
   }
   reply(409,{});
 }catch{reply(400,{error:'Check invite or ICE configuration'})}
}
module.exports=relay;
if(require.main===module)require('http').createServer(relay).listen(Number(process.env.PORT||19460),process.env.PORT?'0.0.0.0':'127.0.0.1');

