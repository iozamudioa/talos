import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync('web/app.js','utf8');
const index=fs.readFileSync('web/index.html','utf8');
const definition=JSON.parse(fs.readFileSync('kingdom/tavern-definition.json','utf8'));
assert.ok(!index.includes('id="cameras"')&&!index.includes('id="events"'));
assert.ok(!index.includes('style.css')&&!index.includes('manifest.json')&&!index.includes('app-main.js'));
assert.ok(!definition.publicPaths.includes('/app.html'));
assert.ok(!definition.publicPaths.includes('/app-main.js'));

async function run(status, failure){
 const elements=new Map(),requests=[],navigations=[];
 const context={AbortController,URL,setTimeout,clearTimeout,
  window:{TALOS:{audienceLoginUrl:'https://bastion.ioza.dev/audience',returnParameter:'returnTo'}},
  document:{getElementById:id=>{if(!elements.has(id))elements.set(id,{hidden:false,textContent:'',addEventListener(){}});return elements.get(id)}},
  location:{origin:'https://talos.ioza.dev',search:'?camera=saloncito',hash:'#events',replace:url=>navigations.push(url)},
  fetch:async(path,options)=>{requests.push({path,options});if(failure)throw Error('Sin conexión');return {status}}
 };
 vm.createContext(context);
 await vm.runInContext(source,context);
 assert.deepEqual(requests.map(r=>r.path),['/api/session'],'only the session endpoint may be requested');
 assert.equal(requests[0].options.credentials,'same-origin');
 assert.equal(requests[0].options.redirect,'error');
 return {elements,navigations,context};
}
let result=await run(204);
assert.deepEqual(result.navigations,['/app.html?camera=saloncito#events']);
result=await run(401);
assert.ok(result.navigations[0].startsWith('https://bastion.ioza.dev/audience?'));
assert.equal(new URL(result.navigations[0]).searchParams.get('returnTo'),'https://talos.ioza.dev/?camera=saloncito#events');
result=await run(403);
assert.equal(result.navigations.length,0);
assert.equal(result.elements.get('boot-retry').hidden,false);
assert.match(result.elements.get('boot-status').textContent,/permiso/);
result=await run(200);
assert.equal(result.navigations.length,0,'unexpected HTML/200 is not a valid session');
result=await run(0,true);
assert.equal(result.navigations.length,0);
assert.equal(result.elements.get('boot-spinner').hidden,true);
assert.equal(result.elements.get('boot-retry').hidden,false);
console.log('PASS: no private UI/assets in entry, private routes, session-first request, success, Audience redirect, forbidden, unexpected response, network failure');
