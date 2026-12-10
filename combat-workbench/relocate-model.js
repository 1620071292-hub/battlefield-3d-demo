(function(root){
 'use strict';
 const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
 // Clockwise perimeter of the 69px rounded button, in atlas-cell coordinates.
 function borderPoint(progress){
  const radius=18,straight=33,arc=Math.PI*radius/2,side=straight+arc;
  const distance=((progress%1+1)%1)*side*4,index=Math.floor(distance/side),part=distance-index*side;
  let x,y,nx,ny;
  if(part<straight){x=-16.5+part;y=-34.5;nx=0;ny=-1;}
  else{const angle=-Math.PI/2+(part-straight)/radius;nx=Math.cos(angle);ny=Math.sin(angle);x=16.5+radius*nx;y=-16.5+radius*ny;}
  for(let i=0;i<index;i++){[x,y]=[-y,x];[nx,ny]=[-ny,nx];}
  return {x:73.5+x,y:70.5+y,nx,ny};
 }
 function particlesAt(time){
  return Array.from({length:14},(_,i)=>{
   const life=1.05+(i%4)*.12,phase=((time/life+i/14)%1+1)%1;
   const origin=borderPoint(i*.61803398875),distance=3+25*phase;
   return {x:origin.x+origin.nx*distance,y:origin.y+origin.ny*distance,
    radius:1.2+(i%4)*.4,alpha:smooth(phase/.12)*Math.pow(1-phase,1.3),phase};
  });
 }
 class RelocateSequence{
  constructor(meta,reduced=false){this.meta=meta;this.reduced=reduced;this.duration=meta.duration;this.cancel();}
  start(){this.elapsed=0;this.cycles=0;this.active=true;}
  cancel(){this.elapsed=0;this.cycles=0;this.active=false;}
  step(seconds,paused=false){
   if(!this.active||paused||!Number.isFinite(seconds)||seconds<=0)return;
   const total=this.elapsed+seconds,cycles=Math.floor((total+1e-9)/this.duration);
   this.elapsed=Math.max(0,total-cycles*this.duration);this.cycles+=cycles;
  }
  snapshot(){
   const total=this.cycles*this.duration+this.elapsed;
   const state={active:this.active,elapsed:this.elapsed,duration:this.duration,cycles:this.cycles,total,a:0,b:0,mix:0,sustain:0,particles:[]};
   if(!this.active)return state;
   if(this.reduced)return {...state,a:1,b:1};
   const keys=this.meta.keyframes;
   const sustain=smooth((total-.22)/.24),particles=particlesAt(total);
   if(total>=keys.at(-1)[0])return {...state,a:3,b:3,sustain:1,particles};
   let next=1;while(next<keys.length-1&&total>keys[next][0])next++;
   const from=keys[next-1],to=keys[next];
   return {...state,a:from[1],b:to[1],mix:smooth((total-from[0])/(to[0]-from[0])),sustain,particles};
  }
 }
 const api={RelocateSequence,borderPoint};if(typeof module==='object'&&module.exports)module.exports=api;root.RelocateCore=api;
})(typeof window==='object'?window:globalThis);
