import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync('web/app-main.js','utf8');
const sessionCode=source.slice(source.indexOf('let sessionRevoked='),source.indexOf('const photoRequests='));
function harness(){
 const elements=new Map(),storage={'talos:event-pages:v1:old':'saved',unrelated:'keep'};
 Object.defineProperty(storage,'removeItem',{value:key=>delete storage[key]});
 let redirects=0,stopped=0,requests=0,cleared=0,status=204,pending=null;
 const context={
  cfg:{audienceLoginUrl:'https://bastion.ioza.dev/audience',returnParameter:'returnTo'},
  $:id=>{if(!elements.has(id))elements.set(id,{open:false,textContent:'',replaceChildren(){},removeAttribute(){},close(){this.open=false}});return elements.get(id)},
  setStatus(){},cards:new Map([['a',{img:{removeAttribute(){}},video:{}}]]),
  stop:()=>stopped++,generation:0,events:[{}],pages:new Map(),totals:new Map(),hourlyEvents:new Map(),dailyCache:new Map(),
  resetEventImages:()=>cleared++,urls:new Set(['blob:test']),URL:class extends URL{static revokeObjectURL(){}},
  localStorage:storage,DAILY_CACHE_PREFIX:'talos:event-pages:v1:',
  location:{href:'https://talos.ioza.dev/',assign:()=>redirects++},
  fetch:async()=>{requests++;if(pending)await pending;return {status,ok:status<400}}
 };
 vm.createContext(context);
 const api=vm.runInContext(sessionCode+'\n({kingdomFetch,checkSession,get revoked(){return sessionRevoked}})',context);
 return {api,storage,setStatus:s=>status=s,setPending:p=>pending=p,stats:()=>({redirects,stopped,requests,cleared})};
}
let h=harness();await h.api.checkSession();assert.equal(h.stats().requests,1);
h=harness();let release;h.setPending(new Promise(r=>release=r));const a=h.api.checkSession(),b=h.api.checkSession();release();await Promise.all([a,b]);assert.equal(h.stats().requests,1,'session requests are deduplicated');
h=harness();h.setStatus(401);await assert.rejects(h.api.checkSession());assert.equal(h.stats().redirects,1);assert.equal(h.stats().stopped,1);assert.equal(h.storage.unrelated,'keep');assert.equal(h.storage['talos:event-pages:v1:old'],undefined);await assert.rejects(h.api.kingdomFetch('/api/images/1'));assert.equal(h.stats().requests,1,'blocked session cannot fetch again');
h=harness();h.setStatus(403);await assert.rejects(h.api.checkSession());assert.equal(h.stats().redirects,0,'forbidden is not a login redirect');assert.equal(h.stats().stopped,1);
h=harness();h.setStatus(200);await assert.rejects(h.api.checkSession(),/Respuesta de sesión inesperada/);
const definition=JSON.parse(fs.readFileSync('kingdom/tavern-definition.json','utf8'));assert.deepEqual(definition.allowedAccess,['KNIGHT']);assert.deepEqual(definition.publicPaths,["/app.js","/config.js","/style.css","/manifest.json","/sw.js","/icon.svg","/icon-192.png","/icon-512.png"]);for(const path of ['/api/session','/api/images/1','/api/cameras/saloncito/events','/live'])assert.ok(!definition.publicPaths.includes(path));assert.equal(definition.domainPath,'/**');
console.log('PASS: session check, deduplication, 401 purge/redirect, 403 purge, blocked requests, unexpected response, private catalog definition');
