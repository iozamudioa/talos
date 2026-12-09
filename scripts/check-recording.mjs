import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync('web/app-main.js','utf8');
const code=source.slice(source.indexOf('function recordingControl('),source.indexOf('function screenshotButton('));
function harness(options={}){
 const downloads=[],files=new Map(),reports=[],timers=new Set(),cleanup=[];let recorder,now=Date.now();
 class Clock extends Date { static now(){return now} }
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
  sessionRevoked:false,MediaRecorder:options.unsupported?undefined:Recorder,File,Date:Clock,
  URL:{createObjectURL(file){const url='blob:'+files.size;files.set(url,file);return url},revokeObjectURL(url){files.delete(url)}},
  setInterval(fn){timers.add(fn);return fn},clearInterval(fn){timers.delete(fn)},
  setTimeout(fn){cleanup.push(fn)},
 };
 vm.createContext(context);
 const control=vm.runInContext(code+'\nrecordingControl',context)(()=> 'saloncito',message=>reports.push(message));
 const stream={getVideoTracks:()=>[{readyState:'live'}]},video={readyState:2,srcObject:stream};
 control.setVideo(video);
 return {control,button:control.element.children[0],video,stream,context,downloads,files,reports,timers,cleanup,advance(ms){now+=ms;for(const tick of timers)tick()},get recorder(){return recorder}};
}
let h=harness();h.button.click();
assert.equal(h.recorder.stream,h.stream,'Record the existing WebRTC stream, without requesting a microphone/camera');
assert.equal(h.recorder.slice,1000);
assert.match(h.button.title,/Detener/);
assert.match(h.button.innerHTML,/recording-time[^>]*>00:00</);
h.advance(65000);assert.match(h.button.innerHTML,/recording-time[^>]*>01:05</,'Show elapsed recording time');
h.recorder.ondataavailable({data:new Blob(['first'],{type:'video/webm'})});
h.button.click();assert.equal(h.button.disabled,true,'Do not start another clip while flushing');
await Promise.resolve();
assert.match(h.button.title,/Grabar/);
assert.equal(h.button['aria-pressed'],'false');
assert.ok(!h.button.innerHTML.includes('recording-time'),'Hide the timer after recording stops');
assert.equal(h.control.element.children.length,1,'Only one recording control');
assert.equal(h.downloads.length,1,'Download starts automatically on stop');assert.match(h.downloads[0].name,/^talos-saloncito-.*\.webm$/);
assert.equal(await h.files.get(h.downloads[0].url).text(),'firstfinal','Include the final dataavailable event');
assert.equal(h.timers.size,0);
h.cleanup.forEach(fn=>fn());assert.equal(h.files.size,0,'Release downloaded clip URLs after allowing the download to start');
h.button.click();assert.equal(h.recorder.state,'recording','The same button immediately starts another recording');
h.control.setVideo(null);await Promise.resolve();
assert.equal(h.button.hidden,true,'Hide the control when the live video is gone');
assert.equal(h.downloads.length,2,'Stopping the live video also downloads the clip');
h.control.discard();assert.equal(h.files.size,0);

h=harness();h.button.click();h.context.sessionRevoked=true;h.control.discard();await Promise.resolve();
assert.equal(h.files.size,0,'Do not retain recordings after session revocation');
assert.equal(h.downloads.length,0,'Do not download a recording after session revocation');
assert.equal(h.button.hidden,true);assert.equal(h.timers.size,0);
h=harness({unsupported:true});assert.equal(h.button.disabled,true);
h=harness({fail:true});h.button.click();assert.match(h.reports.at(-1),/unavailable/);assert.equal(h.timers.size,0);
h=harness();h.video.readyState=0;h.button.click();assert.match(h.reports.at(-1),/Espera/);
assert.ok(!/fetch\(|getUserMedia|\/api\//.test(code),'Recording must not upload to the server or request device sensors');
assert.ok(!/Nueva grabación|camera-record-new|icons\[/.test(code));
console.log('PASS: single record button, automatic download including final chunk, repeat recording, stream stop, URL cleanup, session purge and browser failures');
