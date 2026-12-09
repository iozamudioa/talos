import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync('web/app-main.js','utf8');
const code=source.slice(source.indexOf('function recordingControl('),source.indexOf('function screenshotButton('));
function harness(options={}){
 const downloads=[],files=new Map(),reports=[],timers=new Set();let recorder;
 class Element {
  children=[];hidden=false;disabled=false;classList={toggle(){}};
  setAttribute(name,value){this[name]=value}
  append(...children){this.children.push(...children)}
  remove(){}
  click(){if(this.download)downloads.push({name:this.download,url:this.href});this.onclick?.({stopPropagation(){}})}
 }
 class Recorder {
  static isTypeSupported(type){return type==='video/webm'}
  constructor(stream,config){if(options.fail)throw Error('Recorder unavailable');recorder=this;this.stream=stream;this.mimeType=config?.mimeType||'video/webm';this.state='inactive'}
  start(slice){this.slice=slice;this.state='recording'}
  stop(){assert.equal(this.state,'recording');this.state='inactive';queueMicrotask(()=>{this.ondataavailable({data:new Blob(['final'],{type:this.mimeType})});this.onstop()})}
 }
 const context={document:{createElement:()=>new Element(),body:new Element()},
  sessionRevoked:false,MediaRecorder:options.unsupported?undefined:Recorder,File,Date,
  URL:{createObjectURL(file){const url='blob:'+files.size;files.set(url,file);return url},revokeObjectURL(url){files.delete(url)}},
  setInterval(fn){timers.add(fn);return fn},clearInterval(fn){timers.delete(fn)},
 };
 vm.createContext(context);
 const control=vm.runInContext(code+'\nrecordingControl',context)(()=> 'saloncito',message=>reports.push(message));
 const stream={getVideoTracks:()=>[{readyState:'live'}]},video={readyState:2,srcObject:stream};
 control.setVideo(video);
 return {control,button:control.element.children[0],reset:control.element.children[1],video,stream,context,downloads,files,reports,timers,get recorder(){return recorder}};
}
let h=harness();h.button.click();
assert.equal(h.recorder.stream,h.stream,'Record the existing WebRTC stream, without requesting a microphone/camera');
assert.equal(h.recorder.slice,1000);
assert.match(h.button.title,/Detener/);
h.recorder.ondataavailable({data:new Blob(['first'],{type:'video/webm'})});
h.button.click();assert.equal(h.button.disabled,true,'Do not start another clip while flushing');
await Promise.resolve();
assert.match(h.button.title,/Guardar/);
h.button.click();assert.equal(h.downloads.length,1);assert.match(h.downloads[0].name,/^talos-saloncito-.*\.webm$/);
assert.equal(await h.files.get(h.downloads[0].url).text(),'firstfinal','Include the final dataavailable event');
assert.equal(h.timers.size,0);
h.reset.click();assert.equal(h.files.size,0,'Release the old clip when explicitly starting a new one');
h.control.setVideo(null);await Promise.resolve();
assert.equal(h.button.hidden,false,'Keep the saved clip available after the live video stops');
assert.equal(h.reset.disabled,true);
h.button.click();assert.equal(h.downloads.length,2);
h.control.discard();assert.equal(h.files.size,0);

h=harness();h.button.click();h.context.sessionRevoked=true;h.control.discard();await Promise.resolve();
assert.equal(h.files.size,0,'Do not retain recordings after session revocation');
assert.equal(h.button.hidden,true);assert.equal(h.timers.size,0);
h=harness({unsupported:true});assert.equal(h.button.disabled,true);
h=harness({fail:true});h.button.click();assert.match(h.reports.at(-1),/unavailable/);assert.equal(h.timers.size,0);
h=harness();h.video.readyState=0;h.button.click();assert.match(h.reports.at(-1),/Espera/);
assert.ok(!/fetch\(|getUserMedia|\/api\//.test(code),'Recording must not upload to the server or request device sensors');
console.log('PASS: local stream recording, final chunk, download, retry, stream stop, session purge, unsupported browser and start failures');
