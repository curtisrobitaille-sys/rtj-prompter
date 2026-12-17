(()=>{
'use strict';
const $=id=>document.getElementById(id),wait=ms=>new Promise(r=>setTimeout(r,ms));
const params=new URLSearchParams(location.search),guest=!!$('join')&&location.pathname==='/guest';
const base=guest?location.origin:params.get('guestTest')==='1'?'http://127.0.0.1:19460':'https://rtj-prompter.onrender.com';
async function post(data){
 const r=await fetch(base+'/interview/signal',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 if(r.status===401&&data.op==='create'&&!data.code){const code=prompt('Enter the private Studio host code');if(code)return post({...data,code})}
 if(!r.ok)throw Error('Invite unavailable or already used. Request a new link.');
 return r;
}
async function connect(auth,local,remote,ready,fail){
 const r=await post({...auth,op:'listen'}),reader=r.body.pipeThrough(new TextDecoderStream()).getReader();
 let buf='',pc;
 const publish=async desc=>{
   await pc.setLocalDescription(desc);
   for(let i=0;i<120&&pc.iceGatheringState!=='complete';i++)await wait(100);
   await post({...auth,op:'send',description:pc.localDescription});
 };
 while(true){
   const {value,done}=await reader.read();
   if(done)throw Error('Invite expired. Create a new link.');
   buf+=value;const events=buf.split('\n\n');buf=events.pop();
   for(const line of events){
     if(!line.startsWith('data: '))continue;
     const msg=JSON.parse(line.slice(6));
     if(msg.iceServers){
       pc=new RTCPeerConnection(msg);
       const incoming=new MediaStream();
       pc.ontrack=e=>{incoming.addTrack(e.track);remote.srcObject=incoming;remote.play().catch(()=>{if(guest){$('hear').hidden=false;$('hear').style.display='inline-block'}else remote.controls=true})};
       for(const t of local.getTracks())pc.addTrack(t,local);
       const wire=ch=>{
         ch.binaryType='arraybuffer';
         ch.onopen=()=>ready(ch,incoming,pc);
         ch.onclose=()=>fail(Error('Guest connection closed. Check all recordings.'));
       };
       pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed'){fail(Error('Connection failed. Check TURN or try a new link.'));pc.close()}};
       if(guest)pc.ondatachannel=e=>wire(e.channel);
       else{wire(pc.createDataChannel('original'));await publish(await pc.createOffer())}
     }else{
       await pc.setRemoteDescription(msg.description);
       if(guest)await publish(await pc.createAnswer());
       await reader.cancel();return pc;
     }
   }
 }
}
const send=(ch,msg)=>ch.send(JSON.stringify(msg));
if(!guest){
 window.interviewGuest=function(hooks){
  const invite=$('ivInvite'),link=$('ivLink'),state=$('ivRemoteState'),audio=$('ivRemoteAudio');
  let pc,ch,stream,job,closing=false;
  const status=s=>state.textContent=s;
  function fail(e){
    status(e.message);hooks.warn(e.message);
    if(job){job.reject(e);finish(true);hooks.stop()}
  }
  function finish(partial){
    const j=job;if(!j||j.finishing)return;
    j.finishing=true;
    if(!j.u){if(ch?.readyState==='open')send(ch,{op:'stop',id:j.id});j.session.lock.finish('guest');job=null;return}
    status('Verifying guest recording…');
    j.u.onReceipt=result=>{
      const ok=result.integrity.status==='complete'&&!partial;
      if(ch?.readyState==='open')try{send(ch,{op:'receipt',id:j.id,ok})}catch{hooks.warn('Guest receipt undelivered. Preserve backup.')}
      status(ok?'Guest saved and verified':'Guest incomplete — preserve backup');
      if(!ok)hooks.warn('Guest incomplete. Keep the guest backup.');
      job=null;hooks.refresh();
    };
    j.u.finalize((j.stoppedAt||Date.now())-j.start,partial).then(result=>{if(result.empty){job=null;status('Guest missing · preserve backup');hooks.refresh()}if(!result.ok)hooks.warn('Guest not verified. Keep both pages open.')});
  }
  function receive({data}){
   try{
    const j=job;
    if(!j||j.finishing)return;
    j.activity=Date.now();
    if(typeof data!=='string'){
      if(!j.u||!data.byteLength||data.byteLength>16384||(j.size+=data.byteLength)>32000000)throw Error('Invalid guest fragment');
      j.parts.push(data);return;
    }
    const m=JSON.parse(data);
    if(m.id!==j.id)return;
    if(m.op==='started'&&!j.u){
      j.u=hooks.uploader({kind:'guest',role:'host',recId:j.id,takeNum:j.session.takeNum,res:'1080p',ext:'mp4',audio:1});
      j.start=Date.now();j.resolve();
    }else if(m.op==='chunk'&&m.seq===j.count&&j.size===m.bytes&&j.size){
      j.u.push(new Blob(j.parts,{type:'video/mp4'}));j.count++;j.parts=[];j.size=0;
    }else if(m.op==='end'&&j.stopping&&m.count===j.count&&j.count&&!j.size)finish(j.partial);
    else throw Error('Guest recording interrupted. Retain the guest backup.');
   }catch(e){fail(e)}
  }
  invite.onclick=async()=>{
   if(job||hooks.busy())return;
   if(pc){closing=true;pc.close();pc=null;stream=null;audio.srcObject=null;link.hidden=true;invite.textContent='Invite guest';status('Disconnected');return}
   const local=hooks.local();
   if(!local?.getAudioTracks().length||!local.getVideoTracks().length)return status('Connect MacBook camera and mic first.');
   invite.disabled=true;status('Connecting — give it a minute…');
   try{
     const a=await(await post({op:'create'})).json();
     link.value=base+'/guest?room='+a.room+'&token='+a.guest;link.hidden=false;link.select();
     try{await navigator.clipboard.writeText(link.value);status('Link copied · waiting for guest')}catch{status('Copy this private link')}
     closing=false;
     pc=await connect({room:a.room,token:a.host},local,audio,(channel,incoming,peer)=>{
       pc=peer;ch=channel;stream=incoming;ch.onmessage=receive;link.hidden=true;
       status('Guest connected · use headphones');hooks.connected();invite.textContent='Disconnect guest';invite.disabled=false;
     },e=>{if(!closing){stream=null;invite.disabled=false;invite.textContent='Invite guest';link.hidden=true;const old=pc;pc=null;old?.close();fail(e)}});
   }catch(e){status(e.message);invite.disabled=false}
  };
  link.onclick=()=>{link.select();navigator.clipboard?.writeText(link.value).catch(()=>{})};
  return {get stream(){return stream},get queuedBytes(){return job?.u?.queuedBytes||0},get pending(){return !!job},
   start(session){return new Promise((resolve,reject)=>{
    if(job||ch?.readyState!=='open')return reject(Error('Guest unavailable or still saving'));
    const id=session.takeId;
    job={id,session,resolve,reject,parts:[],size:0,count:0};
    session.lock.writers.add('guest');send(ch,{op:'start',id,tag:session.tag});
    setTimeout(()=>{if(job?.id===id&&!job.u)fail(Error('Guest did not start'))},12000);
   })},
   stop(partial=false){
    if(!job||job.stopping||job.finishing)return;
    job.stopping=true;job.partial=partial;job.stoppedAt=Date.now();
    job.activity=Date.now();
    const j=job;
    const watchdog=setInterval(()=>{
      if(job!==j||j.finishing)return clearInterval(watchdog);
      if(Date.now()-j.activity>60000){
        clearInterval(watchdog);
        fail(Error('Guest upload stalled. Keep the browser backup.'));
        pc?.close();
      }
    },5000);
    if(ch.readyState==='open')send(ch,{op:'stop',id:job.id});else finish(true);
   }};
 };
 return;
}

const state=s=>$('status').textContent=s,auth={room:params.get('room'),token:params.get('token')};
history.replaceState(null,'','/guest');
let db,take,local;
function transaction(action){
 return new Promise((resolve,reject)=>{
   const tx=db.transaction('takes','readwrite'),req=action(tx.objectStore('takes'));
   tx.oncomplete=()=>resolve(req.result);tx.onabort=()=>reject(tx.error);
 });
}
async function backups(){
 const keys=await transaction(s=>s.getAllKeys());
 $('copies').replaceChildren();
 for(const id of new Set(keys.map(k=>k.split(':')[0]))){
   const b=document.createElement('button');b.textContent='Download backup '+id.slice(-8);
   b.onclick=async()=>{
     const blobs=await transaction(s=>s.getAll(IDBKeyRange.bound(id+':',id+':~')));
     const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(blobs,{type:'video/mp4'}));a.download=id+'_guest.mp4';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
   };$('copies').append(b);
 }
}
const opened=new Promise((resolve,reject)=>{
 const req=indexedDB.open('ArchitectGuest',1);
 req.onupgradeneeded=()=>req.result.createObjectStore('takes');
 req.onsuccess=()=>{db=req.result;resolve()};req.onerror=()=>reject(req.error);
});
opened.then(backups).catch(()=>state('Storage unavailable. Enable browser storage before joining.'));
function fail(e){
 const j=take;
 if(j&&!j.failed){
   j.failed=true;if(j.r.state!=='inactive')j.r.stop();
   if(j.ch.readyState==='open')send(j.ch,{op:'error',id:j.id});
 }
 state(e.message+' Keep this page open and download any backup.');
 if(db)backups().catch(()=>{});
}
function record(ch,m){
 const mimeType=['video/mp4;codecs=avc1.640028,mp4a.40.2','video/mp4'].find(x=>MediaRecorder.isTypeSupported(x));
 if(!mimeType)throw Error('This browser cannot record MP4. Use current Safari or Chrome.');
 const r=new MediaRecorder(local,{mimeType,videoBitsPerSecond:6000000,videoKeyFrameIntervalDuration:50});
 const j=take={id:m.id,ch,r,n:0,tail:Promise.resolve()};
 const notify=o=>send(ch,{...o,id:m.id});
 r.onerror=()=>fail(Error('Recorder failed.'));
 r.ondataavailable=e=>{
   if(!e.data.size)return;
   const seq=j.n++,key=m.id+':'+String(seq).padStart(10,'0');
   const saved=transaction(s=>s.put(e.data,key)).catch(err=>{fail(err);return false});
   j.tail=j.tail.then(async()=>{
     if(!await saved||j.failed)return;
     const blob=await transaction(s=>s.get(key));
     const bytes=new Uint8Array(await blob.arrayBuffer());
     for(let i=0;i<bytes.length;i+=16384){
       while(ch.bufferedAmount>524288&&ch.readyState==='open')await wait(30);
       ch.send(bytes.subarray(i,i+16384));
     }
     notify({op:'chunk',seq,bytes:bytes.length});
   }).catch(fail);
 };
 r.onstop=async()=>{
   await j.tail;
   if(j.failed||!j.stopping){fail(Error('Recording interrupted.'));return}
   state('Saving to the host. Please stay on this page.');
   try{notify({op:'end',count:j.n})}catch(e){fail(e)}
 };
 r.start(100);notify({op:'started'});state('● Recording '+m.tag+' · keep this page open');
}
$('hear').onclick=()=>$('remote').play();
const camera=$('camera'),mic=$('mic'),preview=$('self'),prepare=$('prepare'),join=$('join');
let changing=false,joining=false;
function closePreview(){
 local?.getTracks().forEach(t=>t.stop());
 local=null;preview.srcObject=null;preview.hidden=true;join.disabled=true;
}
function readyToJoin(){
 const matches=(t,select)=>t?.readyState==='live'&&(!select.value||t.getSettings().deviceId===select.value);
 return matches(local?.getVideoTracks()[0],camera)&&matches(local?.getAudioTracks()[0],mic)&&preview.videoWidth>0;
}
function listInputs(select,devices,track,title){
 const choices=devices.filter(d=>d.kind===track.kind+'input'&&d.deviceId);
 const id=track.getSettings().deviceId;
 select.replaceChildren(...choices.map((d,i)=>new Option(d.label||title+' '+(i+1),d.deviceId)));
 if(!id||!choices.some(d=>d.deviceId===id))select.add(new Option(track.label||'Current '+title,id||''));
 select.value=id||'';
}
async function chooseInputs(){
 if(changing||joining)return;
 changing=true;join.disabled=prepare.disabled=camera.disabled=mic.disabled=true;
 const video={width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:30}};
 if(camera.value)video.deviceId={exact:camera.value};
 const audio=mic.value?{deviceId:{exact:mic.value}}:true;
 // Release the old camera first for exclusive capture devices, including Safari.
 closePreview();state('Opening your private preview…');
 try{
   local=await navigator.mediaDevices.getUserMedia({audio,video});
   const devices=await navigator.mediaDevices.enumerateDevices();
   const v=local.getVideoTracks()[0],a=local.getAudioTracks()[0];
   if((camera.value&&v.getSettings().deviceId!==camera.value)||(mic.value&&a.getSettings().deviceId!==mic.value))
     throw Error('The selected device did not open.');
   listInputs(camera,devices,v,'Camera');listInputs(mic,devices,a,'Microphone');
   for(const t of local.getTracks())t.onended=()=>{
     if(joining||!local?.getTracks().includes(t))return;
     closePreview();state('Input disconnected. Select another device or retry.');
   };
   preview.muted=true;preview.hidden=false;preview.srcObject=local;
   await preview.play();
   if(!readyToJoin())throw Error('Preview unavailable.');
   prepare.textContent='Refresh devices';
   join.disabled=false;state('Preview ready. Check your framing, then join.');
 }catch(e){
   closePreview();prepare.textContent='Retry access';
   state('Could not open camera and microphone. Check permissions or choose another input. '+e.message);
 }finally{
   changing=false;prepare.disabled=false;
   camera.disabled=!camera.options[0]?.value&&camera.options.length<2;
   mic.disabled=!mic.options[0]?.value&&mic.options.length<2;
 }
}
prepare.onclick=()=>{camera.selectedIndex=mic.selectedIndex=-1;chooseInputs()};
camera.onchange=mic.onchange=chooseInputs;
join.onclick=async()=>{
 if(changing||joining||!readyToJoin())return state('Open your camera preview before joining.');
 joining=true;join.disabled=camera.disabled=mic.disabled=true;
 state('Connecting — give it a minute…');
 try{
   await opened;
   // Send the very same tracks the guest previewed, without reopening defaults.
   $('inputs').hidden=prepare.hidden=join.hidden=true;
   $('remote').hidden=false;document.body.classList.add('joined');
   for(const t of local.getTracks())t.onended=()=>fail(Error('Camera or microphone stopped.'));
   await connect(auth,local,$('remote'),ch=>{
     state('Connected · waiting for the host');
     ch.onmessage=async({data})=>{
      try{
       const m=JSON.parse(data);
       if(m.op==='start'&&!take)record(ch,m);
       else if(take&&m.id===take.id){
         if(m.op==='stop'){take.stopping=true;take.r.stop()}
         if(m.op==='receipt'){
           const ok=m.ok&&!take.failed;take=null;
           if(ok)await transaction(s=>s.delete(IDBKeyRange.bound(m.id+':',m.id+':~')));
           state(ok?'Saved and verified on the host.':'Incomplete — download your backup below.');await backups();
         }
       }
      }catch(e){if(!take)send(ch,{op:'error',id:JSON.parse(data).id});fail(e)}
     };
   },e=>{fail(e);local.getTracks().forEach(t=>t.stop())});
 }catch(e){local?.getTracks().forEach(t=>t.stop());fail(e)}
};
addEventListener('beforeunload',e=>{if(take){e.preventDefault();e.returnValue=''}})
})();
