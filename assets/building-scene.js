(function(){
 'use strict';
 const $=id=>document.getElementById(id),stage=$('battle'),original=$('occupyTarget'),menu=$('occupyMenu');
 const bases=[{id:1,x:0,y:-31},{id:2,x:-22,y:22},{id:3,x:16,y:68}];
 let selected=1,opened=false;
 const overlay=document.createElement('div');overlay.id='occupyOverlay';overlay.className='occupy-overlay';
 stage.append(overlay);overlay.append(menu,$('occupyResult'));
 const targets=bases.map((base,i)=>{const el=i?original.cloneNode(true):original;el.id=i?'occupyTarget'+base.id:'occupyTarget';el.dataset.building=base.id;el.setAttribute('aria-label','基地 '+String(base.id).padStart(2,'0')+'：展开建筑功能');el.querySelector('span').textContent='基地 '+String(base.id).padStart(2,'0')+' · 点击操作';el.hidden=true;if(i){stage.append(el);el.addEventListener('click',e=>{if(e.detail===0){select(base.id);BuildingInteraction.show();}});}return el;});
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 750 1624');svg.classList.add('building-ground');svg.setAttribute('aria-hidden','true');
 const paths=['glow','edge'].map(name=>{const p=document.createElementNS(svg.namespaceURI,'path');p.classList.add('occupy-ground-'+name);svg.append(p);return p;});stage.append(svg);
 function layout(){
  if(!window.BattleScene)return;
  bases.forEach((base,i)=>{
   const points=[];for(const x of [-8,8])for(const y of [-8,8])for(const z of [0,15]){const p=BattleScene.project([base.x+x,base.y+y,z]);if(p)points.push(p);}
   const el=targets[i];if(points.length!==8){el.hidden=true;return;}
   const left=Math.min(...points.map(p=>p.x)),right=Math.max(...points.map(p=>p.x)),top=Math.min(...points.map(p=>p.y)),bottom=Math.max(...points.map(p=>p.y));
   el.hidden=right<0||left>750||bottom<350||top>1500;Object.assign(el.style,{left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px',zIndex:String(3-i)});
   el.setAttribute('aria-expanded',String(opened&&selected===base.id));
  });
  const base=bases[selected-1],p=BattleScene.project([base.x,base.y,11]);if(!p)return;
  overlay.style.transform=`translate(${p.x-423}px,${p.y-1022}px)`;
  const points=Array.from({length:65},(_,i)=>{const angle=i/64*Math.PI*2;return BattleScene.project([base.x+14*Math.cos(angle),base.y+14*Math.sin(angle),.25]);});
  if(points.every(Boolean)){const d=points.map((p,i)=>(i?'L':'M')+p.x.toFixed(2)+' '+p.y.toFixed(2)).join(' ')+' Z';paths.forEach(path=>path.setAttribute('d',d));}
 }
 function select(id=selected){
  if(!bases[id-1])return;selected=id;const base=bases[id-1];BattleScene.stop();let p=BattleScene.project([base.x,base.y,11]);
  // Keep the supplied information card and gesture targets inside the portrait viewport.
  if(p&&(p.x<280||p.x>490||p.y<960||p.y>1140))BattleScene.composeBuilding(base.x,base.y);
  $('occupyInfo').setAttribute('aria-label','查看基地 '+id+' 信息');layout();
 }
 function open(value){if(opened===value)return;opened=value;svg.style.display=value?'block':'none';layout();}
 svg.style.display='none';$('sceneCanvas').addEventListener('sceneviewchange',layout);
 $('sceneCanvas').addEventListener('wheel',()=>BuildingInteraction.close(),{passive:true});
 document.querySelectorAll('.scene-panel button').forEach(b=>b.addEventListener('click',()=>BuildingInteraction.close()));
 window.BuildingSceneLink={select,open,layout,selected:()=>selected};layout();
})();
