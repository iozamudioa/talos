import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync('web/app-main.js','utf8');
const rtcCode=source.slice(source.indexOf('function waitForLiveIce('),source.indexOf('for(const camera of cfg.cameras)'));
function harness(){
 let pc,request,stopped=0,remoteCount=0;
 const timers=new Map();let next=0;
 class FakePC extends EventTarget {
  constructor(config){super();pc=this;this.config=config;this.iceGatheringState='complete';this.connectionState='new';this.transceivers=[]}
  addTransceiver(kind,options){this.transceivers.push([kind,options])}
  async createOffer(){return {type:'offer',sdp:'offer-sdp'}}
  async setLocalDescription(value){this.localDescription=value}
  async setRemoteDescription(value){this.answer=value;remoteCount++;this.connectionState='connected';this.onconnectionstatechange?.()}
  close(){this.closed=true}
 }
 const classes=new Set();
 const c={request:1,card:{classList:{remove(name){classes.delete(name)},toggle(name,on){on?classes.add(name):classes.delete(name)}}},img:{hidden:true},button:{setAttribute(){}},name:'Camera'};
 const video={srcObject:null,pause(){},removeAttribute(){},load(){},remove(){},play:async()=>{}};
 c.video=video;
 const ctx={RTCPeerConnection:FakePC,AbortController,document:{hidden:false},sessionRevoked:false,
  enc:encodeURIComponent,kingdomFetch:async(path,signal,options)=>{request={path,signal,options};return {json:async()=>({type:'answer',sdp:'answer-sdp'})}},
  setTimeout:fn=>{timers.set(++next,fn);return next},clearTimeout:id=>timers.delete(id),
  setInterval:fn=>{timers.set(++next,fn);return next},clearInterval:id=>timers.delete(id),
  setStatus(){},scheduleMiniPlayers(){},MediaStream:class{},
 };
 vm.createContext(ctx);
 const api=vm.runInContext(rtcCode+'\n({startLiveRTC,waitForLiveIce,stop,bindLiveIndicator})',ctx);
 return {api,c,video,ctx,classes,get pc(){return pc},get request(){return request},get remoteCount(){return remoteCount},timers};
}
let h=harness();
await h.api.startLiveRTC(h.c,h.video,{stream:'saloncito'},1);
assert.equal(h.request.path,'/api/live/webrtc?src=saloncito');
assert.equal(h.request.options.method,'POST');
assert.equal(JSON.parse(h.request.options.body).type,'offer');
assert.equal(h.pc.config.iceServers.length,0,'LAN/VPN must not require external STUN');
assert.equal(h.pc.transceivers[0][1].direction,'recvonly');
assert.equal(h.pc.answer.sdp,'answer-sdp');
assert.equal(h.timers.size,0,'connection timeout cleared');
let stopped=0;h.video.srcObject={getTracks:()=>[{stop(){stopped++}}]};
h.api.bindLiveIndicator(h.c,h.video);
assert.equal(h.classes.has('is-live'),false,'Do not mark a connecting camera live');
h.video.onplaying();assert.equal(h.classes.has('is-live'),true);
h.video.onwaiting();assert.equal(h.classes.has('is-live'),false);
h.video.onplaying();h.video.onstalled();assert.equal(h.classes.has('is-live'),false);
h.video.onplaying();
let overlayRemoved=false;h.c.timestampTimer=h.ctx.setInterval(()=>{});h.c.timestampOverlay={remove(){overlayRemoved=true}};
h.api.stop(h.c);assert.equal(h.timers.size,0,'timestamp timer cleared');assert.equal(overlayRemoved,true);assert.equal(h.c.timestampOverlay,null);assert.equal(h.pc.closed,true);assert.equal(h.video.srcObject,null);assert.equal(stopped,1);assert.equal(h.c.video,null);
assert.equal(h.classes.has('is-live'),false,'Clear the green indicator when stopped');
h=harness();let release;h.ctx.kingdomFetch=async()=>new Promise(resolve=>release=()=>resolve({json:async()=>({type:'answer',sdp:'late'})}));
const pending=h.api.startLiveRTC(h.c,h.video,{stream:'saloncito'},1);
for(let i=0;i<10&&!release;i++)await Promise.resolve();
assert.ok(release);h.api.stop(h.c);release();await pending;assert.equal(h.remoteCount,0,'late answer cannot restart a stopped camera');
h=harness();h.ctx.kingdomFetch=async()=>({json:async()=>({type:'offer',sdp:'bad'})});await assert.rejects(h.api.startLiveRTC(h.c,h.video,{stream:'saloncito'},1),/no válida/);h.api.stop(h.c);
const config=fs.readFileSync('default.conf.template','utf8');
assert.ok(config.includes('location = /api/live/webrtc'));
assert.ok(config.includes('limit_except POST'));
assert.ok(config.includes('proxy_pass \${GO2RTC_UPSTREAM}/api/webrtc'));
console.log('PASS: authenticated SDP endpoint, receive-only media, no external STUN, cleanup, late answer ignored, invalid answer, proxy route');
