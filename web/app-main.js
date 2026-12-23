if(location.pathname==='/app.html')history.replaceState(history.state,'','/'+location.search+location.hash);
const cfg=window.TALOS, $=id=>document.getElementById(id), enc=encodeURIComponent;
let generation=0, pages=new Map(), totals=new Map(), hourlyEvents=new Map(), events=[], urls=new Set(), cards=new Map();
function setStatus(message,quiet=false){$('status').textContent=message;$('status').classList.toggle('status-quiet',quiet)}
let sessionRevoked=false,authenticationRedirectStarted=false;
function login(){if(authenticationRedirectStarted||logoutStarted)return;authenticationRedirectStarted=true;const u=cfg.audienceLoginUrl;if(u){const target=new URL(u);if(target.protocol!=='https:')throw Error('Audience debe usar HTTPS');if(cfg.returnParameter)target.searchParams.set(cfg.returnParameter,location.href);location.assign(target)}else setStatus('Sesión vencida. Configura Audience o vuelve a entrar por Bastion.');}
function revokeSession(){
 if(sessionRevoked)return;sessionRevoked=true;generation++;
 for(const c of cards.values()){stop(c);c.recording?.discard();c.img.removeAttribute('src')}
 if($('talos-about').open)$('talos-about').close();if($('photo').open)$('photo').close();
 if($('timelapse').open)$('timelapse').close();$('timelapse-jobs').replaceChildren();events=[];pages.clear();totals.clear();hourlyEvents.clear();dailyCache.clear();resetEventImages();
 for(const u of urls)URL.revokeObjectURL(u);urls.clear();$('event-total').textContent='';$('events').textContent='Sesión no disponible.';
 try{for(const key of Object.keys(localStorage))if(key.startsWith(DAILY_CACHE_PREFIX))localStorage.removeItem(key)}catch{}
}
async function kingdomFetch(path,signal,options={}){
 if(sessionRevoked)throw Error('Sesión no disponible');
 const r=await fetch(path,{...options,credentials:'same-origin',cache:'no-store',signal,headers:{Accept:path==='/api/session'?'application/json':'*/*',...options.headers}});
 if(r.status===401){revokeSession();login();throw Error('Sesión vencida')}
 if(r.status===403){revokeSession();throw Error('Acceso denegado')}
 if(sessionRevoked)throw Error('Sesión no disponible');
 if(!r.ok)throw Error(`HTTP ${r.status}`);return r;
}
// Match BANK's credentialed Kingdom logout; Bastion owns the HttpOnly passport.
let logoutStarted=false;
let sessionCheck=null;
function checkSession(){
 if(sessionCheck)return sessionCheck;
 const request=kingdomFetch('/api/session').then(r=>{if(r.status!==204)throw Error('Respuesta de sesión inesperada')});
 sessionCheck=request;const clear=()=>{if(sessionCheck===request)sessionCheck=null};request.then(clear,clear);return request;
}
const photoRequests=new WeakMap(),imageCache=new Map(),eventRows=new Map();
const logoutButton=document.createElement('button');
logoutButton.type='button';logoutButton.title='Cerrar sesión';logoutButton.setAttribute('aria-label','Cerrar sesión de Kingdom');
logoutButton.style.cssText='display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;flex:0 0 auto;margin-left:auto;padding:10px;background:transparent';
logoutButton.innerHTML='<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 17l5-5-5-5m5 5H3m9-9h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/></svg>';
document.querySelector('header').append(logoutButton);
logoutButton.onclick=async()=>{
 if(logoutStarted)return;logoutStarted=true;logoutButton.disabled=true;
 try{
  const response=await fetch('https://bastion.ioza.dev/audience/destroy',{method:'POST',credentials:'include',cache:'no-store'});
  if(!response.ok)throw Error('Kingdom logout failed');
  revokeSession();
  const target=new URL(cfg.audienceLoginUrl);target.searchParams.set(cfg.returnParameter||'returnTo',location.origin+location.pathname+location.search);
  location.replace(target.href);
 }catch(error){logoutStarted=false;logoutButton.disabled=false;console.error('No se pudo cerrar la sesión de Kingdom',error);window.alert('No se pudo cerrar la sesión de Kingdom. Inténtalo de nuevo.')}
};
function resetEventImages(){for(const entry of imageCache.values())if(entry.url){URL.revokeObjectURL(entry.url);urls.delete(entry.url)}imageCache.clear();eventRows.clear();$('events').replaceChildren()}
function eventImage(path){
 let entry=imageCache.get(path);
 if(!entry){
  entry={url:null,promise:null};imageCache.set(path,entry);
  entry.promise=(async()=>{try{const r=await kingdomFetch(path);if(!r.headers.get('content-type')?.startsWith('image/'))throw Error('Respuesta no es imagen');entry.blob=await r.blob();const url=URL.createObjectURL(entry.blob);if(sessionRevoked||imageCache.get(path)!==entry){URL.revokeObjectURL(url);throw Error('Imagen descartada')}entry.url=url;urls.add(url);return url}catch(e){if(imageCache.get(path)===entry)imageCache.delete(path);throw e}})();
 }
 return entry.promise;
}
async function photo(path,img){
 const request={};photoRequests.set(img,request);
 try{
  const cached=path.startsWith('/api/images/');
  let url;
  if(cached)url=await eventImage(path);
  else{const r=await kingdomFetch(path);if(!r.headers.get('content-type')?.startsWith('image/'))throw Error('Respuesta no es imagen');url=URL.createObjectURL(await r.blob())}
  if(sessionRevoked||!img.isConnected||photoRequests.get(img)!==request){if(!cached)URL.revokeObjectURL(url);return}
  if(img.src.startsWith('blob:')&&img.dataset.eventImage!=='true'){URL.revokeObjectURL(img.src);urls.delete(img.src)}
  img.dataset.eventImage=String(cached);urls.add(url);img.src=url;
 }catch{if(photoRequests.get(img)===request)img.alt='Captura no disponible'}
}
const ACTIVE_CAMERA_KEY='talos.activeCamera';
let miniFrame=0,activeCamera=cfg.cameras[0]?.code;
try{const saved=localStorage.getItem(ACTIVE_CAMERA_KEY);if(cfg.cameras.some(c=>c.code===saved))activeCamera=saved}catch{}
function syncMiniPlayers(){
 miniFrame=0;let occupied=false;
 for(const c of cards.values()){
  const rect=c.card.getBoundingClientRect();if(rect.bottom>0)c.miniDismissed=false;
  const floating=!mobileLayout.matches&&!panoramic&&c===cards.get(activeCamera)&&!occupied&&!c.miniDismissed&&rect.bottom<=0&&!document.hidden&&!document.fullscreenElement;
  c.card.classList.toggle('is-mini',floating);if(floating)occupied=true;
 }
}
function scheduleMiniPlayers(){if(!miniFrame)miniFrame=requestAnimationFrame(syncMiniPlayers)}
window.addEventListener('scroll',scheduleMiniPlayers,{passive:true});window.addEventListener('resize',scheduleMiniPlayers);
document.addEventListener('fullscreenchange',scheduleMiniPlayers);

function waitForLiveIce(pc,signal){
 return new Promise((resolve,reject)=>{
  let timer;
  const finish=error=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',changed);signal.removeEventListener('abort',aborted);error?reject(error):resolve()};
  const changed=()=>{if(pc.iceGatheringState==='complete')finish()};
  const aborted=()=>finish(new Error('Conexión cancelada.'));
  pc.addEventListener('icegatheringstatechange',changed);signal.addEventListener('abort',aborted,{once:true});
  timer=setTimeout(()=>finish(new Error('WebRTC no pudo reunir los datos de conexión.')),8000);
  if(signal.aborted)aborted();else changed();
 });
}
async function startLiveRTC(c,video,camera,request){
 if(typeof RTCPeerConnection==='undefined')throw Error('Este navegador no admite WebRTC.');
 const controller=new AbortController(),pc=new RTCPeerConnection({bundlePolicy:'max-bundle',iceServers:[]});
 c.liveAbort=controller;c.rtc=pc;
 const current=()=>c.rtc===pc&&request===c.request&&!sessionRevoked&&!document.hidden;
 const fail=message=>{if(current())retryCamera(c,message)};
 c.liveTimer=setTimeout(()=>fail('WebRTC no conectó. Revisa el puerto 8555 de go2rtc en tu LAN o VPN.'),c.liveTimeout);
 pc.ontrack=event=>{
  if(!current())return;
  if(event.streams?.[0])video.srcObject=event.streams[0];
  else{if(!video.srcObject)video.srcObject=new MediaStream();if(!video.srcObject.getTracks().includes(event.track))video.srcObject.addTrack(event.track)}
  video.play().catch(()=>{/* Native video controls remain available if autoplay is blocked. */});
 };
 pc.onconnectionstatechange=()=>{
  if(!current())return;
  if(pc.connectionState==='connected'){if(video.readyState>=2&&!video.paused){clearTimeout(c.liveTimer);c.liveTimer=null}}
  else if(pc.connectionState==='failed'||pc.connectionState==='disconnected')fail('La conexión WebRTC se interrumpió. Pulsa play para reintentar.');
 };
 pc.addTransceiver('video',{direction:'recvonly'});pc.addTransceiver('audio',{direction:'recvonly'});
 await pc.setLocalDescription(await pc.createOffer());
 await waitForLiveIce(pc,controller.signal);
 if(!current())return;
 const response=await kingdomFetch('/api/live/webrtc?src='+enc(camera.stream),controller.signal,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({type:'offer',sdp:pc.localDescription.sdp})});
 const answer=await response.json();
 if(!current())return;
 if(answer.type!=='answer'||typeof answer.sdp!=='string')throw Error('Respuesta WebRTC de go2rtc no válida.');
 await pc.setRemoteDescription(answer);
}

function setCameraLive(c,live){
 c.card.classList.toggle('is-live',live);
 c.label?.setAttribute('aria-label',c.name+(live?' · En vivo':''));
}
function bindCameraZoom(media,video){
 let scale=1,x=0,y=0,gesture=null,lastTap=null,blocked=false,drag=null;
 media.style.touchAction='pan-y';
 const badge=document.createElement('span');
 badge.style.cssText='position:absolute;bottom:4px;right:5px;z-index:5;color:white;font:bold 10px monospace;text-shadow:0 1px 2px black,0 -1px 2px black;pointer-events:none';
 badge.hidden=true;media.append(badge);
 const render=()=>{
  const w=media.clientWidth,h=media.clientHeight;
  x=Math.max(-w*(scale-1)/2,Math.min(w*(scale-1)/2,x));
  y=Math.max(-h*(scale-1)/2,Math.min(h*(scale-1)/2,y));
  video.style.transform=scale===1?'':`translate(${x}px,${y}px) scale(${scale})`;
  media.style.touchAction=scale>1?'none':'pan-y';badge.hidden=scale===1;badge.textContent=scale.toFixed(1)+'×';
 };
 const point=e=>{const a=e.touches[0],b=e.touches[1],r=media.getBoundingClientRect();return {d:Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)),x:(a.clientX+b.clientX)/2-r.left-r.width/2,y:(a.clientY+b.clientY)/2-r.top-r.height/2}};
 const start=e=>{if(e.touches.length===2){if(e.cancelable)e.preventDefault();const p=point(e);gesture={...p,scale,tx:x,ty:y};blocked=true;drag=null;lastTap=null}else if(e.touches.length===1&&!blocked){gesture=null;const t=e.touches[0];drag={x:t.clientX,y:t.clientY,tx:x,ty:y,moved:false}}};
 const move=e=>{if(e.touches.length===1&&drag&&!blocked&&scale>1){const t=e.touches[0],dx=t.clientX-drag.x,dy=t.clientY-drag.y;if(Math.hypot(dx,dy)>5)drag.moved=true;if(drag.moved){if(e.cancelable)e.preventDefault();x=drag.tx+dx;y=drag.ty+dy;render()}return}if(e.touches.length!==2||!gesture)return;if(e.cancelable)e.preventDefault();const p=point(e);scale=Math.max(1,Math.min(16,gesture.scale*p.d/gesture.d));const ratio=scale/gesture.scale;x=p.x-(gesture.x-gesture.tx)*ratio;y=p.y-(gesture.y-gesture.ty)*ratio;render()};
 const end=e=>{gesture=null;const moved=drag?.moved;drag=null;if(moved){lastTap=null;if(e.cancelable)e.preventDefault();return}if(blocked){if(e.cancelable)e.preventDefault();if(!e.touches.length)blocked=false;return}if(e.touches.length||e.target.closest('button'))return;const t=e.changedTouches[0],now=Date.now();if(lastTap&&now-lastTap.time<300&&Math.hypot(t.clientX-lastTap.x,t.clientY-lastTap.y)<24){scale=1;x=y=0;render();lastTap=null;if(e.cancelable)e.preventDefault()}else lastTap={time:now,x:t.clientX,y:t.clientY}};
 const cancel=()=>{gesture=null;drag=null;blocked=false;lastTap=null};
 media.addEventListener('touchstart',start,{passive:false});media.addEventListener('touchmove',move,{passive:false});media.addEventListener('touchend',end,{passive:false});media.addEventListener('touchcancel',cancel);
 return ()=>{media.removeEventListener('touchstart',start);media.removeEventListener('touchmove',move);media.removeEventListener('touchend',end);media.removeEventListener('touchcancel',cancel);media.style.touchAction='';badge.remove()};
}
function bindLiveIndicator(c,video){
 video.onplaying=()=>{if(c.video===video){clearTimeout(c.liveTimer);c.liveTimer=null;c.retries=0;setCameraLive(c,true);scheduleMiniPlayers()}};
 video.onwaiting=video.onstalled=()=>{if(c.video===video){setCameraLive(c,false);if(!c.liveTimer)c.liveTimer=setTimeout(()=>{if(c.video===video)retryCamera(c,'La transmisión dejó de responder.')},c.liveTimeout)}};
}
function recordingControl(camera,report){
 const button=document.createElement('button');button.type='button';button.className='camera-record';button.hidden=true;
 let video=null,recorder=null,chunks=[],bytes=0,timer=null,started=0,stopping=false;
 const downloads=new Set();
 const supported=()=>typeof MediaRecorder!=='undefined';
 function update(){
  const recording=!!recorder,seconds=Math.floor((Date.now()-started)/1000),elapsed=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
  const label=recording?(stopping?'Preparando descarga…':'Detener y descargar grabación · '+elapsed):supported()?'Grabar video en el dispositivo':'Este navegador no permite grabar video';
  button.title=label;button.setAttribute('aria-label',label);button.setAttribute('aria-pressed',String(recording));button.classList.toggle('is-recording',recording);button.disabled=stopping||!supported();button.hidden=!video&&!recording;
  button.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor"><circle cx="12" cy="12" r="7"/></svg>'+(recording?'<span class="recording-time" aria-hidden="true">'+elapsed+'</span>':'');
 }
 function clearChunks(){chunks=[];bytes=0}
 function finish(){if(recorder&&recorder.state!=='inactive'&&!stopping){stopping=true;recorder.stop();update()}}
 button.onclick=e=>{
  e.stopPropagation();if(sessionRevoked)return;
  if(recorder){finish();return}
  try{
   if(!supported())throw Error('Este navegador no permite grabar video.');
   const stream=video?.srcObject;
   if(video?.readyState<2||!stream?.getVideoTracks().some(track=>track.readyState==='live'))throw Error('Espera a que la transmisión esté lista.');
   const mime=['video/mp4','video/webm;codecs=vp8,opus','video/webm'].find(type=>MediaRecorder.isTypeSupported(type));
   const next=new MediaRecorder(stream,mime?{mimeType:mime}:{});clearChunks();recorder=next;stopping=false;started=Date.now();
   const stamp=new Date(started).toISOString().replace(/[:.]/g,'-'),name='talos-'+String(camera()).replace(/[^a-zA-Z0-9_-]/g,'-')+'-'+stamp;
   next.ondataavailable=event=>{if(!sessionRevoked&&event.data.size){chunks.push(event.data);bytes+=event.data.size;if(bytes>=128*1024*1024){report('Descargando grabación al alcanzar 128 MB.');finish()}}};
   next.onerror=()=>{report('La grabación se interrumpió. Se conservará el video recibido.');finish()};
   next.onstop=()=>{
    clearInterval(timer);timer=null;recorder=null;stopping=false;
    try{
     if(!sessionRevoked&&chunks.length){
      const type=next.mimeType||chunks[0].type||'video/webm',file=new File(chunks,name+(type.includes('mp4')?'.mp4':'.webm'),{type});
      const url=URL.createObjectURL(file),a=document.createElement('a');downloads.add(url);a.href=url;a.download=file.name;document.body.append(a);
      try{a.click();report('Descarga de la grabación iniciada.')}finally{a.remove();setTimeout(()=>{URL.revokeObjectURL(url);downloads.delete(url)},30000)}
     }
    }catch(error){report('No se pudo iniciar la descarga: '+error.message)}
    finally{clearChunks();update()}
   };
   next.start(1000);timer=setInterval(update,1000);update();report('Grabando en este dispositivo…');
  }catch(error){recorder=null;stopping=false;clearInterval(timer);timer=null;clearChunks();update();report(error.message)}
 };
 const element=document.createElement('div');element.className='camera-record-controls';element.append(button);
 return {element,setVideo(value){if(!value)finish();video=value;update()},discard(){finish();clearChunks();for(const url of downloads)URL.revokeObjectURL(url);downloads.clear();video=null;update()}};
}
function cameraTimestamp(){
 const parts=new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return p.day+'/'+p.month+'/'+p.year+' '+p.hour+':'+p.minute+':'+p.second;
}
function timestampPosition(value){return ['BL','BC','BR','UL','UC','UR'].includes(value)?value:'BL'}
function screenshotButton(video,camera,report,timestamp=false,position='BL'){
 const button=document.createElement('button');button.type='button';button.title='Capturar y compartir imagen';button.setAttribute('aria-label',button.title);
 button.style.cssText='position:absolute;top:8px;right:8px;z-index:5;width:38px;height:38px;padding:7px;display:grid;place-items:center;border-radius:8px;background:#10151cdd;color:white;border:1px solid #64748b';
 button.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/></svg>';
 let pending=null;
 button.onclick=async e=>{
  e.stopPropagation();
  try{
   if(sessionRevoked)return;
   let file=pending;pending=null;
   if(!file){
    if(video.readyState<2||!video.videoWidth)throw Error('Espera a que el video esté listo.');
    const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;
    const ctx=canvas.getContext('2d');ctx.drawImage(video,0,0);
    if(timestamp){const size=Math.max(12,Math.round(canvas.width*.022));ctx.font='bold '+size+'px monospace';const pos=timestampPosition(position),side=pos[1],bottom=pos[0]==='B';ctx.textAlign=side==='L'?'left':side==='C'?'center':'right';ctx.textBaseline=bottom?'bottom':'top';ctx.lineWidth=Math.max(2,size*.13);ctx.strokeStyle='#000';ctx.fillStyle='#fff';const stamp=cameraTimestamp();const x=side==='L'?size*.6:side==='C'?canvas.width/2:canvas.width-size*.6,y=bottom?canvas.height-size*.6:size*.6;ctx.strokeText(stamp,x,y);ctx.fillText(stamp,x,y)}
    const data=canvas.toDataURL('image/jpeg',0.95),raw=atob(data.split(',')[1]),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
    const now=new Date(),pad=n=>String(n).padStart(2,'0'),stamp=now.getFullYear()+pad(now.getMonth()+1)+pad(now.getDate())+'-'+pad(now.getHours())+pad(now.getMinutes())+pad(now.getSeconds());
    file=new File([bytes],'talos-'+String(camera()).replace(/[^a-zA-Z0-9_-]/g,'-')+'-'+stamp+'.jpg',{type:'image/jpeg'});
    const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
   }
   if(navigator.share&&navigator.canShare?.({files:[file]})){
    try{await navigator.share({files:[file],title:'Talos'});}
    catch(err){if(err.name==='NotAllowedError'){pending=file;report('Imagen descargada. Pulsa otra vez la cámara para compartir.');}else if(err.name!=='AbortError')throw err;}
   }else report('Imagen descargada. Compartir archivos no está disponible en este navegador.');
  }catch(err){report(err.message);}
 };
 return button;
}
function retryCamera(c,message){
 const attempt=(c.retries||0)+1;stop(c);
 if(sessionRevoked||document.hidden)return;
 if(attempt>3){setStatus(c.name+': '+message);return}
 c.retries=attempt;c.button.disabled=true;c.button.textContent='…';c.button.setAttribute('aria-label',`Reconectando ${c.name} (${attempt}/3)`);setStatus(`${c.name}: reconectando (${attempt}/3)…`);c.onPlaybackChange?.();
 c.retryTimer=setTimeout(()=>{c.retryTimer=null;if(sessionRevoked||document.hidden){stop(c);return}c.button.disabled=false;c.start(true)},c.retryDelay);
}
function stop(c){clearTimeout(c.retryTimer);c.retryTimer=null;c.retries=0;c.disposeZoom?.();c.disposeZoom=null;setCameraLive(c,false);c.recording?.setVideo(null);c.screenshot?.remove();c.screenshot=null;clearInterval(c.timestampTimer);c.timestampTimer=null;c.timestampOverlay?.remove();c.timestampOverlay=null;clearTimeout(c.liveTimer);c.liveTimer=null;if(c.liveAbort){c.liveAbort.abort();c.liveAbort=null}if(c.rtc){c.rtc.ontrack=c.rtc.onconnectionstatechange=null;c.rtc.close();c.rtc=null}c.card.classList.remove('is-mini');c.request++;if(c.video){const v=c.video;c.video=null;v.onpause=v.onerror=v.onplaying=v.onwaiting=v.onstalled=null;v.pause();if(v.srcObject){for(const track of v.srcObject.getTracks())track.stop();v.srcObject=null}v.removeAttribute('src');v.load();v.remove()}c.img.hidden=false;c.button.hidden=false;c.button.disabled=false;c.button.textContent='▶';c.button.setAttribute('aria-label',`Ver en vivo: ${c.name}`);c.onPlaybackChange?.();scheduleMiniPlayers()}
for(const camera of cfg.cameras){
 if(camera.history!==false){const opt=new Option(camera.name,camera.code);$('filter').add(opt);}
 const card=document.createElement('article');card.className='card';
 const media=document.createElement('div');media.className='media';
 const img=document.createElement('img');img.alt=camera.history===false?'':`Última captura de ${camera.name}`;
 const name=document.createElement('strong');name.className='camera-name';name.textContent=camera.name;
 const button=document.createElement('button');button.className='camera-play';button.type='button';button.textContent='▶';button.setAttribute('aria-label',`Ver en vivo: ${camera.name}`);
 const miniClose=document.createElement('button');miniClose.className='camera-mini-close';miniClose.type='button';miniClose.textContent='×';miniClose.setAttribute('aria-label',`Cerrar cámara flotante: ${camera.name}`);media.append(img,name,button,miniClose);card.append(media);$('cameras').append(card);
 const c={img,button,card,media,label:name,name:camera.name,video:null,request:0,miniDismissed:false,retries:0,liveTimeout:camera.name.toLowerCase()==='london'?60000:30000,retryDelay:camera.name.toLowerCase()==='london'?3000:2000};c.onPlaybackChange=()=>updateAllToggle();cards.set(camera.code,c);miniClose.onclick=()=>{c.miniDismissed=true;stop(c)};
 button.onclick=()=>c.start(false);
 c.start=async(retrying=false)=>{
  if(c.video||button.disabled||sessionRevoked||document.hidden)return;
  if(!retrying)c.retries=0;
  const request=++c.request;button.disabled=true;button.textContent='…';updateAllToggle();button.setAttribute('aria-label','Iniciando transmisión');
  try{
   await checkSession();
   if(request!==c.request||document.hidden)return;
   const v=document.createElement('video');v.controls=true;v.autoplay=true;v.muted=true;v.playsInline=true;v.setAttribute('aria-label',`En vivo: ${camera.name}`);
   c.video=v;img.hidden=true;button.hidden=true;media.append(v);c.disposeZoom=bindCameraZoom(media,v);c.screenshot=screenshotButton(v,()=>camera.code,setStatus,camera.timestamp===true,camera.timestampPosition);media.append(c.screenshot);
   if(camera.timestamp===true){const stamp=document.createElement('span');stamp.className='camera-timestamp';stamp.style.cssText='position:absolute;z-index:4;color:white;font:bold clamp(10px,1.4vw,16px) monospace;text-shadow:1px 1px 2px black,-1px -1px 2px black;pointer-events:none;white-space:nowrap';const pos=timestampPosition(camera.timestampPosition);stamp.style[pos[0]==='B'?'bottom':'top']=pos[0]==='B'?'10px':'52px';if(pos[1]==='C'){stamp.style.left='50%';stamp.style.transform='translateX(-50%)'}else stamp.style[pos[1]==='L'?'left':'right']='10px';const refresh=()=>{stamp.textContent=cameraTimestamp()};refresh();media.append(stamp);c.timestampOverlay=stamp;c.timestampTimer=setInterval(refresh,1000)}
   if(!c.recording){c.recording=recordingControl(()=>camera.code,setStatus);media.append(c.recording.element)}c.recording.setVideo(v);
   bindLiveIndicator(c,v);
   v.onpause=()=>{if(c.video===v){if(c.card.classList.contains('carousel-hidden')&&!document.hidden){v.play().catch(()=>{});return}stop(c);button.focus()}};
   v.onerror=()=>{if(c.video===v){retryCamera(c,'No se pudo iniciar la transmisión.')}};
   await startLiveRTC(c,v,camera,request);
  }catch(e){if(request===c.request){retryCamera(c,e.message)}}
 };
}
const cameraNav=document.createElement('div');cameraNav.setAttribute('aria-label','Seleccionar cámara');cameraNav.style.cssText='display:flex;justify-content:center;gap:12px;margin:8px 0';$('cameras').after(cameraNav);
const cameraTabs=new Map();
const mobileLayout=matchMedia('(max-width: 767px)');
let mobileTab='cameras',mobilePlayback='all';
const MOBILE_GRID_KEY='talos.mobileGrid';
let mobileGrid=false;try{mobileGrid=localStorage.getItem(MOBILE_GRID_KEY)==='true'}catch{}
const mobileGridToggle=document.createElement('button');
mobileGridToggle.type='button';
mobileGridToggle.style.cssText='align-items:center;justify-content:center;width:44px;height:44px;flex:0 0 auto;margin-left:auto;padding:10px;background:transparent';
logoutButton.before(mobileGridToggle);
function updateMobileGridToggle(){
 const visible=mobileLayout.matches&&mobileTab==='cameras';
 mobileGridToggle.style.display=visible?'inline-flex':'none';
 logoutButton.style.marginLeft=visible?'0':'auto';
 const label=mobileGrid?'Ver cámaras en lista':'Ver cámaras en cuadrícula';
 mobileGridToggle.title=label;mobileGridToggle.setAttribute('aria-label',label);
 mobileGridToggle.setAttribute('aria-pressed',String(mobileGrid));
 mobileGridToggle.innerHTML='<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+(mobileGrid?'M4 4h16v6H4z M4 14h16v6H4z':'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z')+'"/></svg>';
}
mobileGridToggle.onclick=()=>{mobileGrid=!mobileGrid;try{localStorage.setItem(MOBILE_GRID_KEY,String(mobileGrid))}catch{}applyCameraVisibility()};

// Always open the mobile surveillance dashboard on Cameras.
const mobileNav=document.createElement('nav');mobileNav.className='mobile-bottom-nav';mobileNav.setAttribute('aria-label','Navegación móvil');
const mobileButtons=new Map();
for(const [key,label,path] of [['cameras','Cámaras','M3 5h12v14H3z M15 10l6-4v12l-6-4'],['events','Eventos','M3 12a9 9 0 1 0 3-7 M3 3v6h6 M12 7v5l3 2']]){
 const b=document.createElement('button');b.type='button';b.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg><span>'+label+'</span>';b.onclick=()=>switchMobileTab(key);mobileButtons.set(key,b);mobileNav.append(b);
}
const captureGridButton=document.createElement('button');
captureGridButton.type='button';captureGridButton.title='Descargar captura de las cuatro cámaras';captureGridButton.setAttribute('aria-label',captureGridButton.title);
captureGridButton.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h4l2-3h6l2 3h4v13H3z"/><path d="M8 10h8v8H8z M12 10v8 M8 14h8"/></svg><span>Captura</span>';
mobileNav.insertBefore(captureGridButton,mobileButtons.get('events'));
captureGridButton.onclick=async()=>{
 if(sessionRevoked||captureGridButton.disabled)return;
 captureGridButton.disabled=true;
 try{
  const cameras=[...cards.values()];
  if(cameras.length!==4)throw Error('Se necesitan cuatro cámaras.');
  const animations=[];
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
   for(const c of cameras){
    const flash=document.createElement('div');flash.style.cssText='position:absolute;inset:0;background:white;opacity:0;pointer-events:none;z-index:9';c.media.append(flash);
    const effect=flash.animate([{opacity:0},{opacity:.8,offset:.16},{opacity:0}],{duration:320,easing:'ease-out'});animations.push(effect.finished.catch(()=>{}).finally(()=>flash.remove()));
   }
   animations.push(captureGridButton.animate([{transform:'scale(1)'},{transform:'scale(.86)',offset:.35},{transform:'scale(1)'}],{duration:260,easing:'ease-out'}).finished.catch(()=>{}));
  }
  const canvas=document.createElement('canvas'),w=1280,h=720;canvas.width=w*2;canvas.height=h*2;
  const ctx=canvas.getContext('2d'),stamp=cameraTimestamp();
  ctx.fillStyle='#10151c';ctx.fillRect(0,0,canvas.width,canvas.height);
  cameras.forEach((c,i)=>{
   const x=(i%2)*w,y=Math.floor(i/2)*h,v=c.video,live=v&&v.readyState>=2&&v.videoWidth&&v.videoHeight&&!v.paused;
   ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();ctx.fillStyle='#000';ctx.fillRect(x,y,w,h);if(live){const ratio=Math.min(w/v.videoWidth,h/v.videoHeight),vw=v.videoWidth*ratio,vh=v.videoHeight*ratio;ctx.drawImage(v,x+(w-vw)/2,y+(h-vh)/2,vw,vh)}
   ctx.font='bold 30px sans-serif';ctx.textBaseline='top';ctx.textAlign='left';ctx.lineWidth=4;ctx.strokeStyle='#000';ctx.fillStyle='#fff';ctx.strokeText(c.name,x+20,y+18);ctx.fillText(c.name,x+20,y+18);
   ctx.font='bold 22px monospace';ctx.textAlign='right';ctx.textBaseline='bottom';ctx.strokeText(stamp,x+w-16,y+h-14);ctx.fillText(stamp,x+w-16,y+h-14);ctx.restore();
  });
  const now=new Date(),pad=n=>String(n).padStart(2,'0'),name='talos-2x2-'+now.getFullYear()+pad(now.getMonth()+1)+pad(now.getDate())+'-'+pad(now.getHours())+pad(now.getMinutes())+pad(now.getSeconds())+'.jpg';
  const [blob]=await Promise.all([new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.95)),Promise.all(animations)]);if(sessionRevoked)return;if(!blob)throw Error('No se pudo generar la captura.');const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);setStatus('Captura de las cuatro cámaras descargada.'); 
 }catch(err){setStatus(err.message)}finally{captureGridButton.disabled=false}
};
document.body.append(mobileNav);
const allToggle=document.createElement('button');allToggle.type='button';allToggle.className='mobile-play-all';
cameraNav.classList.add('camera-selector');
function updateAllToggle(){const active=[...cards.values()].some(c=>c.video||c.button.disabled);allToggle.textContent=active?'■ Detener todas':'▶ Reproducir todas';}
function resumeMobile(){if(document.hidden||sessionRevoked||mobileTab!=='cameras')return;if(mobilePlayback==='all'){for(const c of cards.values())if(!c.video&&!c.button.disabled)c.button.click()}else if(mobilePlayback==='single'){const c=cards.get(activeCamera);if(c&&!c.video&&!c.button.disabled)c.button.click()}updateAllToggle()}
allToggle.onclick=()=>{if([...cards.values()].some(c=>c.video||c.button.disabled)){mobilePlayback='none';for(const c of cards.values())stop(c)}else{mobilePlayback='all';resumeMobile()}updateAllToggle()};
function applyMobileLayout(){captureGridButton.hidden=mobileTab!=='cameras';captureGridButton.style.display=mobileTab==='cameras'?'':'none';document.body.classList.toggle('talos-mobile',mobileLayout.matches);document.body.classList.toggle('talos-mobile-events',mobileLayout.matches&&mobileTab==='events');for(const [key,b] of mobileButtons)b.setAttribute('aria-pressed',String(key===mobileTab));applyCameraVisibility();updateAllToggle()}
function switchMobileTab(key){if(key===mobileTab)return;mobileTab=key;try{localStorage.setItem('talos.mobileTab',key)}catch{}applyMobileLayout();window.scrollTo(0,0);if(key==='cameras')checkSession().then(resumeMobile).catch(e=>setStatus(e.message))}
mobileLayout.addEventListener('change',()=>{applyMobileLayout();checkSession().then(playActiveCamera).catch(e=>setStatus(e.message))});

function playActiveCamera(){if(mobileLayout.matches){resumeMobile();return}if(document.hidden||sessionRevoked)return;for(const c of cards.values())if(!c.video&&!c.button.disabled)c.button.click()}
function selectCamera(code,autoplay=true){if(!cards.has(code))return;activeCamera=code;try{localStorage.setItem(ACTIVE_CAMERA_KEY,code)}catch{}for(const [key,c] of cards){c.card.classList.remove('is-mini');c.card.classList.toggle('is-mini',false);cameraTabs.get(key)?.setAttribute('aria-pressed',String(key===code));if(cameraTabs.has(key))cameraTabs.get(key).style.opacity=key===code?'1':'.55'}applyCameraVisibility();scheduleMiniPlayers();if(autoplay)playActiveCamera()}
for(const camera of cfg.cameras){const tab=document.createElement('button');tab.type='button';tab.textContent=camera.name;tab.onclick=()=>selectCamera(camera.code);cameraTabs.set(camera.code,tab);cameraNav.append(tab)}
const layoutToggle=document.createElement('button');
layoutToggle.type='button';layoutToggle.className='camera-layout-toggle';
const PANORAMIC_KEY='talos.panoramic';
let panoramic=false;try{panoramic=localStorage.getItem(PANORAMIC_KEY)==='true'}catch{}
const carouselControls=document.createElement('div');carouselControls.style.cssText='display:flex;align-items:center;justify-content:center;gap:16px;margin:8px 0';const carouselLabel=document.createElement('span');carouselLabel.setAttribute('aria-live','polite');for(const [step,label] of [[-1,'‹'],[1,'›']]){const b=document.createElement('button');b.type='button';b.textContent=label;b.setAttribute('aria-label',step<0?'Cámara anterior':'Cámara siguiente');b.onclick=()=>{const keys=[...cards.keys()];if(keys.length)selectCamera(keys[(keys.indexOf(activeCamera)+step+keys.length)%keys.length],false)};if(step<0)carouselControls.append(b,carouselLabel);else carouselControls.append(b)}cameraNav.before(carouselControls);
function applyCameraVisibility(){const carousel=panoramic&&!mobileLayout.matches;carouselControls.style.display=carousel?'flex':'none';carouselLabel.textContent=cards.get(activeCamera)?.name||'';for(const [key,c] of cards){const hidden=carousel&&key!==activeCamera;c.card.classList.toggle('carousel-hidden',hidden);c.card.style.cssText=hidden?'position:absolute;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;clip-path:inset(50%)':'';c.card.inert=hidden;if(!hidden&&c.video?.paused)c.video.play().catch(()=>{})}for(const tab of cameraTabs.values())tab.style.display='none';$('cameras').style.gridTemplateColumns=mobileLayout.matches&&mobileGrid?'repeat(2,minmax(0,1fr))':'minmax(0,1fr)';updateMobileGridToggle();$('cameras').classList.toggle('mobile-grid',mobileLayout.matches&&mobileGrid)}
function applyPanoramic(){document.body.classList.toggle('talos-panoramic',panoramic);layoutToggle.textContent=panoramic?'↙ Modo normal':'↗ Modo panorámico';layoutToggle.setAttribute('aria-pressed',String(panoramic));applyCameraVisibility();scheduleMiniPlayers()}
layoutToggle.onclick=()=>{panoramic=!panoramic;try{localStorage.setItem(PANORAMIC_KEY,String(panoramic))}catch{}applyPanoramic()};
cameraNav.append(layoutToggle);applyPanoramic();
let cameraTouch=null;const cameraArea=$('cameras');cameraArea.addEventListener('touchstart',e=>{if(mobileLayout.matches||e.touches.length!==1||e.target.closest('button,video')||e.target.closest('.is-mini')){cameraTouch=null;return}cameraTouch={x:e.touches[0].clientX,y:e.touches[0].clientY}},{passive:true});cameraArea.addEventListener('touchcancel',()=>{cameraTouch=null},{passive:true});cameraArea.addEventListener('touchend',e=>{const start=cameraTouch;cameraTouch=null;if(!start||!e.changedTouches.length)return;const dx=e.changedTouches[0].clientX-start.x,dy=e.changedTouches[0].clientY-start.y;if(Math.abs(dx)<45||Math.abs(dx)<Math.abs(dy)*1.5)return;const i=cfg.cameras.findIndex(c=>c.code===activeCamera),next=cfg.cameras[i+(dx<0?1:-1)];if(next)selectCamera(next.code)},{passive:true});cameraArea.style.touchAction='pan-y';selectCamera(activeCamera,false);applyMobileLayout();
let gallery=[],photoIndex=0,photoFocus=null,touchStart=null,gallerySession=0,galleryLoading=false,loading=null;
for(let hour=0;hour<24;hour++){const label=String(hour).padStart(2,'0');$('hour').add(new Option(`${label}:00–${label}:59`,String(hour)))}
const dailyCache=new Map(),DAILY_CACHE_PREFIX='talos:event-pages:v1:',DAILY_CACHE_LIMIT=7;
function validEventPage(data){return !!data&&Array.isArray(data.content)&&Number.isSafeInteger(data.totalElements)&&data.totalElements>=0&&typeof data.hasNext==='boolean'&&data.content.every(e=>e&&typeof e.imageId==='string'&&Number.isFinite(Date.parse(e.createdAt)))}
function localDate(){const now=new Date();return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`}
function dayCacheEntry(camera,date){
 const key=DAILY_CACHE_PREFIX+JSON.stringify([camera.code,date,cfg.pageSize]),now=Date.now(),ttl=date>=localDate()?5*60*1000:Infinity;
 let entry=dailyCache.get(key);
 if(!entry){try{const saved=JSON.parse(localStorage.getItem(key));if(saved&&Number.isFinite(saved.savedAt)&&saved.savedAt<=now&&saved.pages&&typeof saved.pages==='object'&&Object.entries(saved.pages).every(([page,data])=>/^\d+$/.test(page)&&validEventPage(data)))entry={...saved,pending:new Map()}}catch{}}
 if(!entry||now-entry.savedAt>=ttl)entry={savedAt:now,pages:{},pending:new Map()};
 dailyCache.delete(key);dailyCache.set(key,entry);while(dailyCache.size>DAILY_CACHE_LIMIT)dailyCache.delete(dailyCache.keys().next().value);
 return {key,entry};
}
function saveDayCache(key,entry){
 if(dailyCache.get(key)!==entry)return;
 try{
  const stored=[];for(let i=0;i<localStorage.length;i++){const name=localStorage.key(i);if(name?.startsWith(DAILY_CACHE_PREFIX)&&name!==key){let savedAt=0;try{savedAt=JSON.parse(localStorage.getItem(name))?.savedAt||0}catch{}stored.push({name,savedAt})}}
  stored.sort((a,b)=>a.savedAt-b.savedAt);
  while(stored.length>DAILY_CACHE_LIMIT-1)localStorage.removeItem(stored.shift().name);
  const value=JSON.stringify({savedAt:entry.savedAt,pages:entry.pages});
  for(;;){try{localStorage.setItem(key,value);break}catch{if(!stored.length)break;localStorage.removeItem(stored.shift().name)}}
 }catch{}
}
async function apiEventPage(camera,page,date){
 const q=new URLSearchParams({page,size:cfg.pageSize});if(date)q.set('date',date);
 const r=await kingdomFetch(`/api/cameras/${enc(camera.code)}/events?${q}`),data=await r.json();
 if(sessionRevoked)throw Error('Sesión no disponible');if(!validEventPage(data))throw Error('Contrato de eventos inesperado');
 return data;
}
async function dailyEventPage(camera,page,date){
 if(!date||date>=localDate()){
  if(date){const key=DAILY_CACHE_PREFIX+JSON.stringify([camera.code,date,cfg.pageSize]);dailyCache.delete(key);try{localStorage.removeItem(key)}catch{}}
  return apiEventPage(camera,page,date);
 }
 const {key,entry}=dayCacheEntry(camera,date);
 if(Object.hasOwn(entry.pages,page))return entry.pages[page];
 if(entry.pending.has(page))return entry.pending.get(page);
 const request=(async()=>{try{const data=await apiEventPage(camera,page,date);entry.pages[page]=data;saveDayCache(key,entry);return data}finally{entry.pending.delete(page)}})();
 entry.pending.set(page,request);return request;
}
function matchesHour(event,hour){return new Date(event.createdAt).getHours()===Number(hour)}
async function eventPage(camera,page,g,date,hour){
 const request=async page=>{const data=await dailyEventPage(camera,page,date);if(g!==generation)throw Error('Consulta reemplazada');return data};
 if(hour==='')return request(page);
 const cacheable=!!date&&date<localDate();
 let filtered=cacheable?hourlyEvents.get(camera.code):null;
 if(!filtered){
  filtered=[];const ids=new Set();let next=0,data;
  do{data=await request(next++);for(const event of data.content)if(matchesHour(event,hour)&&!ids.has(event.imageId)){ids.add(event.imageId);filtered.push(event)}}while(data.hasNext);
  filtered.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));if(cacheable)hourlyEvents.set(camera.code,filtered);
 }
 const start=page*cfg.pageSize;return {content:filtered.slice(start,start+cfg.pageSize),totalElements:filtered.length,hasNext:start+cfg.pageSize<filtered.length};
}
function selectedCameras(){return cfg.cameras.filter(c=>c.history!==false&&(!$('filter').value||c.code===$('filter').value))}
function hasMoreEvents(){return selectedCameras().some(c=>!pages.get(c.code)?.done)}
function updateEventTotal(){const selected=selectedCameras();$('event-total').textContent=selected.every(c=>totals.has(c.code))?`· ${selected.reduce((sum,c)=>sum+totals.get(c.code),0).toLocaleString('es-MX')} eventos`:'· Consultando…'}
function galleryControls(message=''){const more=hasMoreEvents(),selected=selectedCameras(),total=selected.every(c=>totals.has(c.code))?selected.reduce((sum,c)=>sum+totals.get(c.code),0):null;$('previous').disabled=galleryLoading||photoIndex===0;$('next').disabled=galleryLoading||(photoIndex===gallery.length-1&&!more);$('photo-count').textContent=message||`${photoIndex+1} / ${total===null?'…':total.toLocaleString('es-MX')} eventos${!more?' · Fin de eventos':''}`}
let preparedPhoto=null,photoActionToken=0;
function photoFilename(e,type){const ext=type==='image/png'?'png':type==='image/webp'?'webp':'jpg';return `talos-${String(e.camera.code).replace(/[^a-zA-Z0-9_-]/g,'_')}-${e.createdAt.replace(/[^0-9TZ]/g,'-')}.${ext}`}
async function preparePhotoActions(e){
 const token=++photoActionToken;preparedPhoto=null;$('share-photo').disabled=$('save-photo').disabled=true;$('photo-action-status').textContent='';
 try{
  const path=`/api/images/${enc(e.imageId)}`,url=await eventImage(path);if(token!==photoActionToken)return;
  const blob=imageCache.get(path)?.blob;if(!blob)return;
  const file=new File([blob],photoFilename(e,blob.type),{type:blob.type});
  preparedPhoto={file,url,title:`${e.camera.name} · ${new Date(e.createdAt).toLocaleString('es-MX')}`};
  $('save-photo').disabled=false;$('share-photo').disabled=false;
 }catch{if(token===photoActionToken)$('photo-action-status').textContent='No se pudo preparar la imagen.'}
}
function savePhoto(){if(!preparedPhoto)return;const link=document.createElement('a');link.href=preparedPhoto.url;link.download=preparedPhoto.file.name;document.body.append(link);link.click();link.remove()}
$('save-photo').onclick=()=>savePhoto();
$('share-photo').onclick=async()=>{
 const current=preparedPhoto;if(!current)return;
 if(!navigator.share||!navigator.canShare?.({files:[current.file]})){$('photo-action-status').textContent='Tu navegador no permite compartir archivos. Usa Guardar.';return}
 const token=photoActionToken;
 try{await navigator.share({files:[current.file],title:current.title})}catch(e){if(e.name!=='AbortError'&&token===photoActionToken)$('photo-action-status').textContent='No se pudo compartir. Puedes usar Guardar.'}
};
function clearPhoto(){photoActionToken++;preparedPhoto=null;$('share-photo').disabled=$('save-photo').disabled=true;const img=$('photo-image');photoRequests.delete(img);if(img.src.startsWith('blob:')&&img.dataset.eventImage!=='true'){URL.revokeObjectURL(img.src);urls.delete(img.src)}img.removeAttribute('src')}
function showPhoto(){clearPhoto();const e=gallery[photoIndex];if(!e)return;const date=new Date(e.createdAt);$('photo-title').textContent=e.camera.name;$('photo-time').textContent=date.toLocaleString('es-MX');$('photo-time').dateTime=date.toISOString();galleryControls();$('photo-image').alt=`Captura de ${e.camera.name} · ${date.toLocaleString('es-MX')}`;photo(`/api/images/${enc(e.imageId)}`,$('photo-image'));preparePhotoActions(e)}
let photoHistoryId=null,photoBackPending=false,photoHistorySequence=0,backdropPointer=null;
function outsidePhoto(e){const r=$('photo').getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom}
$('photo').addEventListener('pointerdown',e=>{backdropPointer=e.target===$('photo')&&outsidePhoto(e)?e.pointerId:null});
$('photo').addEventListener('pointercancel',()=>backdropPointer=null);
$('photo').addEventListener('click',e=>{const dismiss=backdropPointer!==null&&e.target===$('photo')&&outsidePhoto(e);backdropPointer=null;if(dismiss)$('photo').close()});
window.addEventListener('popstate',e=>{
 photoBackPending=false;
 if($('photo').open&&e.state?.talosPhoto!==photoHistoryId)$('photo').close();
});
function registerPhotoHistory(){
 const id=`talos-photo-${Date.now()}-${++photoHistorySequence}`;
 try{history.pushState({...history.state,talosPhoto:id},'',location.href);photoHistoryId=id}catch{photoHistoryId=null}
}
function openPhoto(event){if(photoBackPending||$('photo').open)return;gallerySession++;galleryLoading=false;gallery=[...events];photoIndex=gallery.indexOf(event);photoFocus=document.activeElement;showPhoto();$('photo').showModal();registerPhotoHistory()}
async function movePhoto(step){
 if(galleryLoading)return;
 let next=photoIndex+step;
 if(next>=0&&next<gallery.length){photoIndex=next;showPhoto();return}
 if(step!==1||!hasMoreEvents())return;
 const session=gallerySession,g=generation,current=gallery[photoIndex];
 galleryLoading=true;galleryControls('Cargando más eventos…');
 let failed=false;
 try{
  while(hasMoreEvents()){
   const ok=await load();
   if(session!==gallerySession||g!==generation||!$('photo').open)return;
   gallery=[...events];photoIndex=gallery.findIndex(e=>e.camera.code===current.camera.code&&e.imageId===current.imageId);
   if(!ok){failed=true;break}
   if(photoIndex+1<gallery.length){photoIndex++;showPhoto();break}
  }
 }catch{failed=true}
 finally{if(session===gallerySession&&g===generation&&$('photo').open){galleryLoading=false;galleryControls(failed?'No se pudieron cargar más eventos. Pulsa siguiente para reintentar.':'')}}
}
$('previous').onclick=()=>movePhoto(-1);$('next').onclick=()=>movePhoto(1);
$('photo').addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();movePhoto(e.key==='ArrowLeft'?-1:1)}});
$('photo').addEventListener('close',()=>{const id=photoHistoryId;photoHistoryId=null;if(id&&history.state?.talosPhoto===id){photoBackPending=true;history.back()}gallerySession++;galleryLoading=false;clearPhoto();gallery=[];if(photoFocus?.isConnected)photoFocus.focus()});
$('photo-stage').addEventListener('touchstart',e=>{touchStart=e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null},{passive:true});
$('photo-stage').addEventListener('touchend',e=>{if(!touchStart)return;const dx=e.changedTouches[0].clientX-touchStart.x,dy=e.changedTouches[0].clientY-touchStart.y;touchStart=null;if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.5)movePhoto(dx<0?1:-1)},{passive:true});
$('photo-stage').addEventListener('touchcancel',()=>touchStart=null);
let gridPage=0,gridMoving=false,gridFetching=false,gridTouch=null,suppressGridClickUntil=0;
function gridControls(){
 const busy=gridMoving||gridFetching,total=selectedCameras().every(c=>totals.has(c.code))?selectedCameras().reduce((sum,c)=>sum+totals.get(c.code),0):null;
 $('grid-previous').disabled=busy||gridPage===0;
 $('grid-next').disabled=busy||((gridPage+1)*cfg.pageSize>=events.length&&!hasMoreEvents());
 $('events').setAttribute('aria-busy',String(busy));
 $('grid-page').textContent=busy?'Cargando…':!events.length?'Sin eventos':`Página ${gridPage+1}${total===null?'':` de ${Math.max(1,Math.ceil(total/cfg.pageSize))}`}`;
}
function render(){
 events.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
 $('events').replaceChildren();
 if(!events.length){$('events').textContent='Sin capturas disponibles.';gridControls();return}
 for(const e of events.slice(gridPage*cfg.pageSize,(gridPage+1)*cfg.pageSize)){
  const key=JSON.stringify([e.camera.code,e.imageId]);let row=eventRows.get(key);
  if(!row){
   row=document.createElement('article');row.className='event';
   const button=document.createElement('button'),img=document.createElement('img');img.alt='Captura';
   button.append(img);
   const info=document.createElement('div'),title=document.createElement('strong'),time=document.createElement('time');
   title.textContent=e.camera.name;time.textContent=new Date(e.createdAt).toLocaleString('es-MX');info.append(title,time);row.append(button,info);
   eventRows.set(key,row);button.onclick=()=>openPhoto(e);
  }
  $('events').append(row);
  const img=row.querySelector('img');if(!img.getAttribute('src'))photo(`/api/images/${enc(e.imageId)}`,img);
 }
 gridControls();
}
async function moveGrid(step){
 if(gridMoving||gridFetching)return;
 const target=gridPage+step;if(target<0)return;
 const g=generation;gridMoving=true;gridControls();
 try{
  while(target*cfg.pageSize>=events.length&&hasMoreEvents()){
   if(!await load())return;
   if(g!==generation)return;
  }
  if(g===generation&&target*cfg.pageSize<events.length){gridPage=target;render()}
 }finally{if(g===generation){gridMoving=false;gridControls()}}
}
$('grid-previous').onclick=()=>moveGrid(-1);$('grid-next').onclick=()=>moveGrid(1);
$('events').addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();moveGrid(e.key==='ArrowLeft'?-1:1)}});
$('events').addEventListener('touchstart',e=>{gridTouch=e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null},{passive:true});
$('events').addEventListener('touchmove',e=>{if(e.touches.length!==1)gridTouch=null},{passive:true});
$('events').addEventListener('touchcancel',()=>gridTouch=null);
$('events').addEventListener('touchend',e=>{if(!gridTouch||!e.changedTouches.length)return;const dx=e.changedTouches[0].clientX-gridTouch.x,dy=e.changedTouches[0].clientY-gridTouch.y;gridTouch=null;if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.5){suppressGridClickUntil=Date.now()+500;moveGrid(dx<0?1:-1)}},{passive:true});
$('events').addEventListener('click',e=>{if(Date.now()<suppressGridClickUntil){e.preventDefault();e.stopPropagation()}},true);
function load(reset=false){updateDayNavigation();if(!reset&&loading)return loading;const request=loadPage(reset);loading=request;const clear=()=>{if(loading===request){loading=null;gridFetching=false;gridControls()}};request.then(clear,clear);return request}
function eventDate(value){const d=new Date(value);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
async function latestEventDate(cameras,g){
 const results=await Promise.all(cameras.map(camera=>apiEventPage(camera,0,'')));
 if(g!==generation)return null;
 const latest=results.flatMap(data=>data.content).reduce((current,e)=>!current||Date.parse(e.createdAt)>Date.parse(current.createdAt)?e:current,null);
 return latest?eventDate(latest.createdAt):null;
}
async function loadPage(reset=false,allowFallback=true){const g=reset?++generation:generation;gridFetching=true;if(reset){gridPage=0;gridMoving=false;if($('photo').open)$('photo').close();pages.clear();totals.clear();hourlyEvents.clear();events=[];resetEventImages();for(const camera of cfg.cameras.filter(c=>c.history!==false))photo(`/api/cameras/${enc(camera.code)}/latest`,cards.get(camera.code).img)}updateEventTotal();gridControls();const selected=selectedCameras(),date=$('date').value,hour=$('hour').value;if(hour!=='')setStatus('Buscando eventos de esta hora…');const results=await Promise.allSettled(selected.map(async camera=>{const p=pages.get(camera.code)||{page:0,done:false};if(p.done)return null;const data=await eventPage(camera,p.page,g,date,hour);return {camera,p,data}}));if(g!==generation)return false;for(const r of results)if(r.status==='fulfilled'&&r.value){const {camera,p,data}=r.value;totals.set(camera.code,data.totalElements);pages.set(camera.code,{page:p.page+1,done:!data.hasNext});for(const e of data.content)if(!events.some(x=>x.camera.code===camera.code&&x.imageId===e.imageId))events.push({...e,camera})}const errors=results.filter(r=>r.status==='rejected');
if(reset&&allowFallback&&date&&hour===''&&!errors.length&&selected.length&&selected.every(c=>totals.get(c.code)===0)){
 try{
  setStatus('Sin eventos en este día. Buscando el último evento…');
  const latest=await latestEventDate(selected,g);if(g!==generation)return false;
  if(latest&&latest!==date&&latest<=localDate()){
   $('date').value=latest;updateDayNavigation();
   const nextGeneration=generation+1,ok=await loadPage(true,false);
   if(ok&&generation===nextGeneration)setStatus(`Sin eventos el ${date}. Mostrando el último día con actividad: ${latest}.`);
   return ok;
  }
 }catch(e){if(g!==generation)return false;updateEventTotal();render();setStatus(e.message);gridControls();return false}
}
updateEventTotal();render();setStatus(errors.length?errors.map(r=>r.reason.message).join(' · '):'Actividad actualizada · '+new Date().toLocaleTimeString('es-MX'),errors.length===0);gridControls();return errors.length===0;}
function shiftDay(value,step){const [year,month,day]=value.split('-').map(Number),date=new Date(0);date.setUTCHours(12,0,0,0);date.setUTCFullYear(year,month-1,day+step);return `${String(date.getUTCFullYear()).padStart(4,'0')}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`}
function updateDayNavigation(){const today=localDate();$('date').max=today;if($('date').value>today)$('date').value=today;$('next-day').disabled=($('date').value||today)>=today}
function moveDay(step){updateDayNavigation();const next=shiftDay($('date').value||localDate(),step);if(next>localDate())return;$('date').value=next;load(true)}
$('previous-day').onclick=()=>moveDay(-1);$('next-day').onclick=()=>moveDay(1);
$('filter').onchange=()=>load(true);$('date').onchange=()=>{if(!$('date').value)$('hour').value='';load(true)};$('hour').onchange=()=>{if($('hour').value!==''&&!$('date').value){const now=new Date();$('date').value=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`}load(true)};$('close').onclick=()=>$('photo').close();document.addEventListener('visibilitychange',()=>{if(document.hidden)for(const c of cards.values())stop(c)});window.addEventListener('pagehide',()=>{for(const c of cards.values())stop(c);for(const u of urls)URL.revokeObjectURL(u)});if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});

let timelapseSharedFile=null,timelapseShareBusy=false,timelapseShareToken=0;
function timelapseIcon(element,label,kind){
 const paths={delete:'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',play:'M8 5v14l11-7z',download:'M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z',share:'M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92z'};
 element.className='timelapse-icon';element.setAttribute('aria-label',label);element.title=label;
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS('http://www.w3.org/2000/svg','path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');path.setAttribute('d',paths[kind]);svg.append(path);element.append(svg);return element;
}
async function shareTimelapse(job){
 if(timelapseShareBusy)return;
 if(!navigator.share||!navigator.canShare){$('timelapse-status').textContent='Tu navegador no permite compartir archivos. Usa el icono de descarga.';return}
 const token=timelapseShareToken;timelapseShareBusy=true;
 try{
  if(timelapseSharedFile?.id!==job.id){
   $('timelapse-status').textContent='Preparando video para compartir…';
   const response=await kingdomFetch('/api/timelapses/'+job.id+'/video');
   if(Number(response.headers.get('content-length'))>100000000)throw Error('El video es grande. Descárgalo para compartirlo desde tu dispositivo.');
   const blob=await response.blob();
   if(token!==timelapseShareToken||sessionRevoked)return;
   if(blob.size>100000000)throw Error('El video es grande. Usa el icono de descarga.');
   timelapseSharedFile={id:job.id,file:new File([blob],'talos-'+job.camera+'-'+job.id.slice(0,8)+'.mp4',{type:'video/mp4'})};
  }
  const file=timelapseSharedFile.file;
  if(!navigator.canShare({files:[file]}))throw Error('Este navegador no permite compartir videos. Usa el icono de descarga.');
  try{await navigator.share({files:[file],title:'Timelapse · '+job.camera});if(token===timelapseShareToken)$('timelapse-status').textContent=''}
  catch(e){if(e.name==='NotAllowedError'){$('timelapse-status').textContent='Video listo. Pulsa otra vez el icono Compartir.';return}throw e}
 }catch(e){if(token===timelapseShareToken&&e.name!=='AbortError')$('timelapse-status').textContent=e.message}
 finally{if(token===timelapseShareToken)timelapseShareBusy=false}
}

let timelapseDeletePending=false;
let timelapseTimer=null,timelapseListVersion=0;
for(const camera of cfg.cameras.filter(c=>c.history!==false))$('timelapse-camera').add(new Option(camera.name,camera.code));
function timelapseCreationSpeed(fps){const label={6:'Baja',12:'Media',24:'Alta'}[fps];return label?`${label} · ${fps} fotos/s`:`${fps} fotos/s`}
function timelapseLocalValue(date){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}T${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}`}

const timelapseVideo=$('timelapse-preview');
$('timelapse-player').style.position='relative';$('timelapse-player').append(screenshotButton(timelapseVideo,()=>$('timelapse-camera').value,message=>$('timelapse-status').textContent=message));
let speedHoldTimer=null,speedHoldActive=false,speedBeforeHold=1,speedTouchStart=null,speedSuppressClickUntil=0;
function updateTimelapseSpeed(){const speed=timelapseVideo.playbackRate;$('timelapse-speed').textContent=speed+'×';$('timelapse-speed').setAttribute('aria-pressed',String(speed===2));$('timelapse-speed').setAttribute('aria-label',speed===2?'Velocidad 2×. Cambiar a 1×':'Cambiar a velocidad 2×')}
function endSpeedHold(){clearTimeout(speedHoldTimer);speedHoldTimer=null;speedTouchStart=null;if(speedHoldActive){speedHoldActive=false;timelapseVideo.playbackRate=speedBeforeHold;$('timelapse-player').classList.remove('speed-hold');updateTimelapseSpeed()}}
$('timelapse-speed').onclick=()=>{endSpeedHold();timelapseVideo.playbackRate=timelapseVideo.playbackRate===2?1:2;updateTimelapseSpeed()};
timelapseVideo.addEventListener('ratechange',updateTimelapseSpeed);
timelapseVideo.addEventListener('touchstart',e=>{
 endSpeedHold();
 if(e.touches.length!==1||timelapseVideo.paused||timelapseVideo.ended)return;
 const touch=e.touches[0],rect=timelapseVideo.getBoundingClientRect();
 if(touch.clientY>=rect.bottom-48)return;
 speedTouchStart={x:touch.clientX,y:touch.clientY};
 speedHoldTimer=setTimeout(()=>{
  if(!speedTouchStart||timelapseVideo.paused||timelapseVideo.ended)return;
  speedBeforeHold=timelapseVideo.playbackRate;speedHoldActive=true;timelapseVideo.playbackRate=2;
  $('timelapse-player').classList.add('speed-hold');updateTimelapseSpeed();
 },350);
},{passive:true});
timelapseVideo.addEventListener('touchmove',e=>{if(!speedTouchStart)return;if(e.touches.length!==1||Math.hypot(e.touches[0].clientX-speedTouchStart.x,e.touches[0].clientY-speedTouchStart.y)>12)endSpeedHold()},{passive:true});
timelapseVideo.addEventListener('touchend',e=>{if(speedHoldActive){e.preventDefault();speedSuppressClickUntil=Date.now()+500}endSpeedHold()},{passive:false});
timelapseVideo.addEventListener('touchcancel',endSpeedHold,{passive:true});
document.addEventListener('touchend',endSpeedHold,{passive:true});
document.addEventListener('touchcancel',endSpeedHold,{passive:true});
timelapseVideo.addEventListener('contextmenu',e=>{if(speedHoldActive||speedHoldTimer!==null)e.preventDefault()});
function toggleTimelapsePlayback(e){
 if(Date.now()<speedSuppressClickUntil){e.preventDefault();e.stopPropagation();return}
 const rect=timelapseVideo.getBoundingClientRect();
 if(e.detail===0||e.clientY>=rect.bottom-48)return;
 e.preventDefault();
 if(timelapseVideo.paused||timelapseVideo.ended)timelapseVideo.play().catch(error=>{$('timelapse-status').textContent=error.message});
 else timelapseVideo.pause();
}
timelapseVideo.addEventListener('click',toggleTimelapsePlayback,true);
timelapseVideo.addEventListener('pause',endSpeedHold);timelapseVideo.addEventListener('ended',endSpeedHold);
window.addEventListener('pagehide',endSpeedHold);
document.addEventListener('visibilitychange',()=>{if(document.hidden)endSpeedHold()});

function stopTimelapsePreview(){endSpeedHold();$('timelapse-player').hidden=true;timelapseVideo.playbackRate=1;updateTimelapseSpeed();const video=$('timelapse-preview');video.pause();video.removeAttribute('src');video.load();video.hidden=true}
function timelapseError(e){return e.message==='HTTP 502'?'El generador todavía no está disponible. Revisa el despliegue.':e.message}
async function refreshTimelapses(){
 if(timelapseDeletePending)return;
 const version=++timelapseListVersion;clearTimeout(timelapseTimer);
 try{
  const response=await kingdomFetch('/api/timelapses?camera='+enc($('timelapse-camera').value)),data=await response.json();
  if(version!==timelapseListVersion||!$('timelapse').open||sessionRevoked)return;
  const rows=[];
  for(const job of data.jobs||[]){
   if(!/^[a-f0-9]{32}$/.test(job.id))continue;
   const row=document.createElement('article');row.className='timelapse-job';
   const title=document.createElement('strong');title.textContent=new Date(job.start).toLocaleString('es-MX')+' → '+new Date(job.cutoff).toLocaleString('es-MX');
   const status=document.createElement('p');status.textContent=job.message+(job.frames?' · '+job.frames+' capturas':'')+' · Velocidad de generación: '+timelapseCreationSpeed(job.fps);
   row.append(title,status);
   if(job.state==='ready'){
    const actions=document.createElement('div');actions.className='timelapse-job-actions';
    const view=document.createElement('button');view.type='button';timelapseIcon(view,'Ver video','play');
    view.onclick=()=>{$('timelapse-options').open=false;const video=$('timelapse-preview');video.src='/api/timelapses/'+job.id+'/video';video.hidden=false;$('timelapse-player').hidden=false;video.play().catch(()=>{})};
    const download=document.createElement('a');timelapseIcon(download,'Descargar video','download');download.href='/api/timelapses/'+job.id+'/video?download=1';download.download='';
    const share=document.createElement('button');share.type='button';timelapseIcon(share,'Compartir video','share');share.onclick=()=>shareTimelapse(job);actions.append(view,download,share);row.append(actions);
   }else if(job.state==='failed'){
    const retry=document.createElement('button');retry.type='button';retry.textContent='Reintentar';
    retry.onclick=async()=>{retry.disabled=true;try{await kingdomFetch('/api/timelapses/'+job.id+'/retry',undefined,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});await refreshTimelapses()}catch(e){$('timelapse-status').textContent=timelapseError(e);retry.disabled=false}};
    row.append(retry);
   }

   if(job.state!=='running'){
    const remove=document.createElement('button');remove.type='button';timelapseIcon(remove,'Eliminar timelapse','delete');
    remove.onclick=()=>{
     if(timelapseDeletePending)return;
     timelapseDeletePending=true;timelapseListVersion++;clearTimeout(timelapseTimer);remove.disabled=true;
     const panel=document.createElement('div');panel.className='timelapse-delete-confirm';panel.setAttribute('role','group');panel.setAttribute('aria-label','Confirmar eliminación');
     const message=document.createElement('p');message.textContent='¿Eliminar este timelapse? Se borrará también el archivo de video.';
     const buttons=document.createElement('div'),confirm=document.createElement('button'),cancel=document.createElement('button');
     confirm.type=cancel.type='button';confirm.textContent='Eliminar';confirm.className='delete-confirm-button';cancel.textContent='Cancelar';
     const dismiss=()=>{timelapseDeletePending=false;panel.remove();remove.disabled=false;remove.focus();timelapseTimer=setTimeout(refreshTimelapses,4000)};
     cancel.onclick=dismiss;
     panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(!cancel.disabled)dismiss()}});
     confirm.onclick=async()=>{
      confirm.disabled=cancel.disabled=true;confirm.textContent='Eliminando…';
      try{
       await kingdomFetch('/api/timelapses/'+job.id+'/delete',undefined,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
       if($('timelapse-preview').getAttribute('src')==='/api/timelapses/'+job.id+'/video')stopTimelapsePreview();
       if(timelapseSharedFile?.id===job.id){timelapseShareToken++;timelapseSharedFile=null;timelapseShareBusy=false}
       timelapseDeletePending=false;$('timelapse-status').textContent='Timelapse eliminado.';await refreshTimelapses();
      }catch(e){message.textContent=e.message==='HTTP 409'?'La generación ya está en curso. Espera a que termine para eliminar.':timelapseError(e);confirm.disabled=cancel.disabled=false;confirm.textContent='Eliminar'}
     };
     buttons.append(cancel,confirm);panel.append(message,buttons);row.append(panel);cancel.focus();
    };
    let actions=row.querySelector('.timelapse-job-actions');
    if(!actions){actions=document.createElement('div');actions.className='timelapse-job-actions';row.append(actions)}
    actions.append(remove);
   }
   rows.push(row);
  }
  $('timelapse-jobs').replaceChildren(...rows);if(!rows.length){$('timelapse-jobs').textContent='Todavía no hay videos para esta cámara.';$('timelapse-options').open=true}
 }catch(e){if(version===timelapseListVersion&&$('timelapse').open)$('timelapse-status').textContent=timelapseError(e)}
 if(version===timelapseListVersion&&$('timelapse').open&&!sessionRevoked)timelapseTimer=setTimeout(refreshTimelapses,4000);
}
$('open-timelapse').onclick=async()=>{
 if(sessionRevoked||$('timelapse').open)return;
 $('timelapse-camera').value=$('filter').value||cfg.cameras[0]?.code||'';
 const day=$('date').value||localDate(),hour=$('hour').value;
 const start=new Date(day+'T'+(hour===''?'00':String(hour).padStart(2,'0'))+':00:00'),end=new Date(start);
 if(hour==='')end.setDate(end.getDate()+1);else end.setHours(end.getHours()+1);
 $('timelapse-start').value=timelapseLocalValue(start);$('timelapse-end').value=timelapseLocalValue(end);
 $('timelapse-status').textContent='Los videos de hoy incluyen las capturas disponibles al solicitarlos.';
 $('generate-timelapse').disabled=true;$('timelapse').showModal();refreshTimelapses();
 try{const r=await kingdomFetch('/api/timelapses/capabilities'),gpu=await r.json();if($('timelapse').open){$('generate-timelapse').disabled=!gpu.available;if(!gpu.available)$('timelapse-status').textContent=gpu.message}}catch(e){if($('timelapse').open)$('timelapse-status').textContent=timelapseError(e)}
};
$('close-timelapse').onclick=()=>$('timelapse').close();
$('timelapse-camera').onchange=()=>{timelapseDeletePending=false;stopTimelapsePreview();refreshTimelapses()};
$('timelapse-form').onsubmit=async e=>{
 e.preventDefault();const button=$('generate-timelapse');button.disabled=true;
 try{
  const start=new Date($('timelapse-start').value),end=new Date($('timelapse-end').value);
  if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||start>=end)throw Error('Revisa el inicio y fin del rango.');
  const response=await kingdomFetch('/api/timelapses',undefined,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({camera:$('timelapse-camera').value,start:start.toISOString(),end:end.toISOString(),fps:Number($('timelapse-fps').value)})});
  const job=await response.json();$('timelapse-status').textContent=job.state==='ready'?'Ese video ya existe. Puedes verlo o descargarlo.':'Trabajo guardado. Puedes cerrar esta ventana mientras se genera.';
  await refreshTimelapses();
 }catch(e){$('timelapse-status').textContent=timelapseError(e)}finally{button.disabled=false}
};
$('timelapse').addEventListener('close',()=>{timelapseDeletePending=false;timelapseShareToken++;timelapseSharedFile=null;timelapseShareBusy=false;clearTimeout(timelapseTimer);timelapseListVersion++;stopTimelapsePreview()});
$('timelapse').addEventListener('click',e=>{if(e.target===$('timelapse')){const r=$('timelapse').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('timelapse').close()}});


let talosSecretTaps=[],talosAboutHistory=null,talosAboutBackPending=false;
function openTalosStory(){
 if(sessionRevoked||talosAboutBackPending||$('talos-about').open)return;
 $('talos-about').showModal();
 const id='talos-about-'+Date.now();
 try{history.pushState({...history.state,talosAbout:id},'',location.href);talosAboutHistory=id}catch{talosAboutHistory=null}
}
$('talos-secret').onclick=()=>{
 const now=Date.now();talosSecretTaps=talosSecretTaps.filter(time=>now-time<=1000);talosSecretTaps.push(now);
 if(talosSecretTaps.length===3){talosSecretTaps=[];openTalosStory()}
};
$('close-talos-about').onclick=()=>$('talos-about').close();
$('talos-about').addEventListener('click',e=>{if(e.target!==$('talos-about'))return;const r=$('talos-about').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('talos-about').close()});
$('talos-about').addEventListener('close',()=>{const id=talosAboutHistory;talosAboutHistory=null;talosSecretTaps=[];if(id&&history.state?.talosAbout===id){talosAboutBackPending=true;history.back()}if($('talos-secret').isConnected)$('talos-secret').focus()});
window.addEventListener('popstate',e=>{talosAboutBackPending=false;if($('talos-about').open&&e.state?.talosAbout!==talosAboutHistory)$('talos-about').close()});

if(!$('date').value)$('date').value=localDate();
checkSession().then(()=>{playActiveCamera();return load(true)}).catch(e=>setStatus(e.message));
setInterval(()=>{if(!document.hidden)checkSession().catch(e=>setStatus(e.message))},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkSession().then(playActiveCamera).catch(e=>setStatus(e.message))});
window.addEventListener('pageshow',e=>{if(e.persisted)playActiveCamera()});

