(function(root){
 'use strict';
 const FPS=60,DURATION=1.34,clamp=t=>Math.max(0,Math.min(1,t));
 const tracks={blue:[.24,.34],yellow:[.24,.34],green:[.28,.34],red:[.28,.34],march:[.80,.32],troops:[.84,.26],minimap:[.91,.30],chat:[.98,.32],base:[1.01,.32],defense:[.91,.27],heal:[.96,.27],relocate:[1.01,.27],mail:[1.02,.28]};
 const labels={timer:'倒计时圆环',blue:'蓝队 · 左上',yellow:'黄队 · 右上',green:'绿队 · 左下',red:'红队 · 右下',march:'行军队列',troops:'我的兵力',minimap:'小地图',chat:'聊天面板',base:'返回基地',defense:'配置城防',heal:'治疗伤兵',relocate:'迁城',mail:'邮件'};
 const defaults={version:1,fps:FPS,tracks:{timer:{start:0,duration:25.2,easing:'back',strength:1.1,curve:[.22,1,.36,1]}}};
 for(const [key,[start,duration]] of Object.entries(tracks))defaults.tracks[key]={start:+(start*FPS).toFixed(3),duration:+(duration*FPS).toFixed(3),easing:['march','troops','minimap'].includes(key)?'out':'back',strength:['blue','green','yellow','red'].includes(key)?.9:1.55,curve:[.22,1,.36,1]};
 const clone=value=>JSON.parse(JSON.stringify(value));
 function validateConfig(value){
  if(!value||value.version!==1||value.fps!==FPS||!value.tracks)throw new Error('参数格式不正确，请使用本面板导出的文件。');
  const result={version:1,fps:FPS,tracks:{}};
  const finite=(n,lo,hi)=>typeof n==='number'&&Number.isFinite(n)&&n>=lo&&n<=hi;
  for(const key of Object.keys(labels)){
   const t=value.tracks[key];
   if(!t||!finite(t.start,0,600)||!finite(t.duration,1,600)||!finite(t.strength,0,3.5)||!['linear','out','inOut','back','bezier'].includes(t.easing)||!Array.isArray(t.curve)||t.curve.length!==4||!t.curve.every((v,i)=>finite(v,i%2?-.5:0,i%2?2.5:1)))throw new Error(labels[key]+'的参数超出范围。');
   result.tracks[key]={start:t.start,duration:t.duration,easing:t.easing,strength:t.strength,curve:[...t.curve]};
  }
  return result;
 }
 const durationOf=config=>Math.max(...Object.values(config.tracks).map(t=>(t.start+t.duration)/FPS))+.01;
 const cubic=(t,a,b)=>3*(1-t)*(1-t)*t*a+3*(1-t)*t*t*b+t*t*t;
 function bezier(progress,points){
  const p=clamp(progress);if(p===0||p===1)return p;
  let lo=0,hi=1,u=p;
  // Invert x so handles describe elapsed time, rather than the curve parameter.
  for(let i=0;i<30;i++){u=(lo+hi)/2;if(cubic(u,points[0],points[2])<p)lo=u;else hi=u;}
  return cubic(u,points[1],points[3]);
 }
 function curveFor(track){
  switch(track.easing){
   case 'linear':return [1/3,1/3,2/3,2/3];
   case 'out':return [1/3,1,2/3,1];
   case 'back':return [1/3,1+track.strength/3,2/3,1];
   case 'inOut':return [.42,0,.58,1];
   default:return [...track.curve];
  }
 }
 function ease(progress,track){
  const p=clamp(progress);
  if(track.easing==='linear')return p;
  if(track.easing==='out')return 1-Math.pow(1-p,3);
  if(track.easing==='back'){const t=p-1,s=track.strength;return 1+(s+1)*t*t*t+s*t*t;}
  return bezier(p,curveFor(track));
 }
 function stateAt(time,reduced=false,config=defaults){
  const t=Math.max(0,time),done=t>=(reduced?.16:durationOf(config));
  if(reduced){const a=clamp(t/.16);return {timer:{y:0,rotation:0,scale:1,opacity:a},items:Object.fromEntries(Object.keys(tracks).map(k=>[k,{x:0,y:0,scale:1,opacity:a,clip:0}])),done};}
  const progress=track=>clamp((t*FPS-track.start)/track.duration),tt=config.tracks.timer,tp=progress(tt);
  const timer={y:0,rotation:0,scale:Math.max(.01,.12+.88*ease(tp,tt)),opacity:clamp(tp*(.42/.045))};
  const items={};
  for(const key of Object.keys(tracks)){
   const track=config.tracks[key],p=progress(track),e=ease(p,track),v={x:0,y:0,scale:1,opacity:clamp(p*5),clip:0};
   if(['blue','green','yellow','red'].includes(key))v.x=(key==='blue'||key==='green'?278:-278)*(1-e);
   else if(['march','troops','minimap'].includes(key)){v.y=-22*(1-e);v.clip=100*(1-clamp(e));}
   else if(key==='chat'||key==='base'){v.y=155*(1-e);v.scale=Math.max(.01,.94+.06*e);}
   else v.x=(key==='mail'?115:-115)*(1-e);
   items[key]=v;
  }
  return {timer,items,done};
 }
 class EntranceTimeline{
  constructor(reduced=false,config=defaults){this.reduced=reduced;this.config=validateConfig(config);this.duration=reduced?.16:durationOf(this.config);this.ready=false;this.suspended=true;this.elapsed=0;this.mode='auto';this.playing=true;this.rate=1;}
  configure(config){this.config=validateConfig(config);this.duration=this.reduced?.16:durationOf(this.config);this.elapsed=Math.min(this.elapsed,this.duration);}
  restart(){this.elapsed=0;this.mode='auto';this.playing=true;}
  skip(){if(this.ready){this.elapsed=this.duration;this.mode='auto';this.playing=true;}}
  preview(){this.reduced=false;this.duration=durationOf(this.config);this.mode='preview';this.playing=false;}
  seek(seconds){if(!Number.isFinite(seconds))return;this.preview();this.elapsed=Math.min(this.duration,Math.max(0,seconds));}
  play(){this.preview();if(this.elapsed>=this.duration)this.elapsed=0;this.playing=true;}
  pause(){this.preview();}
  step(seconds){
   if(!this.ready||this.suspended||!this.playing||!Number.isFinite(seconds)||seconds<=0)return 0;
   const delta=this.mode==='preview'?seconds*this.rate:seconds;
   const used=Math.min(delta,Math.max(0,this.duration-this.elapsed));this.elapsed+=used;
   if(this.elapsed>=this.duration-1e-9){this.elapsed=this.duration;if(this.mode==='preview')this.playing=false;}
   return this.mode==='preview'?0:Math.max(0,seconds-used);
  }
  snapshot(){return {ready:this.ready,suspended:this.suspended,elapsed:this.elapsed,duration:this.duration,done:this.elapsed>=this.duration,mode:this.mode,playing:this.playing,rate:this.rate};}
 }
 const api={EntranceTimeline,stateAt,DURATION,FPS,tracks,labels,defaults:()=>clone(defaults),validateConfig,durationOf,ease,curveFor,bezier};root.DesignEntranceCore=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
