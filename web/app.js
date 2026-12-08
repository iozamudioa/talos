// Public entry point: never request the private UI before validating the session.
let bootRunning=false;
const bootStatus=document.getElementById('boot-status'),bootSpinner=document.getElementById('boot-spinner'),bootRetry=document.getElementById('boot-retry');
async function startTalos(){
 if(bootRunning)return;bootRunning=true;bootRetry.hidden=true;bootSpinner.hidden=false;bootStatus.textContent='Verificando sesión…';
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
 try{
  const response=await fetch('/api/session',{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json'},signal:controller.signal});
  clearTimeout(timeout);
  if(response.status===401){
   bootStatus.textContent='Abriendo inicio de sesión…';
   if(!window.TALOS)await import('/config.js');
   const cfg=window.TALOS,target=new URL(cfg.audienceLoginUrl);
   if(target.protocol!=='https:')throw Error('Audience debe usar HTTPS.');
   if(cfg.returnParameter)target.searchParams.set(cfg.returnParameter,location.origin+'/'+location.search+location.hash);
   location.replace(target.href);return;
  }
  if(response.status===403)throw Error('No tienes permiso para entrar a Talos.');
  if(response.status!==204)throw Error('No se pudo verificar la sesión.');
  location.replace('/app.html'+location.search+location.hash);
 }catch(error){
  bootRunning=false;bootSpinner.hidden=true;bootRetry.hidden=false;
  bootStatus.textContent=error.name==='AbortError'?'La comprobación tardó demasiado. Inténtalo de nuevo.':error.message;
 }finally{clearTimeout(timeout)}
}
bootRetry.addEventListener('click',startTalos);
startTalos();
