(function(){
 'use strict';const $=id=>document.getElementById(id);let scene=null,started=false,suspended=true,ready=false;
 const buttons=[...document.querySelectorAll('.scene-panel button')];buttons.forEach(b=>b.disabled=true);
 function fail(message){$('sceneStatus').textContent='载入失败';const cover=$('sceneLoading');cover.hidden=false;cover.classList.add('error');cover.replaceChildren();const text=document.createElement('span');text.textContent=message;const retry=document.createElement('button');retry.textContent='重新载入';retry.onclick=()=>parent.location.reload();cover.append(text,retry);buttons.forEach(b=>b.disabled=true);}
 function mode(value){if(!ready)return;scene.mode(value);$('scenePan').setAttribute('aria-pressed',String(!value));$('sceneRotate').setAttribute('aria-pressed',String(Boolean(value)));$('sceneHelp').innerHTML=value?'在地图空白处拖动旋转方向与俯仰；滚轮缩放。<br>手机：单指旋转，双指缩放或转动。':'在地图空白处拖动平移；滚轮缩放。<br>手机：单指拖动，双指缩放或转动。';}
 async function start(){if(started)return;started=true;try{const mesh=await parent.BattleResources.mesh();scene=new BattleSceneEngine($('sceneCanvas'),mesh,fail);ready=true;buttons.forEach(b=>b.disabled=false);$('sceneLoading').hidden=true;$('sceneStatus').textContent='轻量版 · 已就绪';scene.suspend(suspended||document.hidden);window.sceneReady=true;}catch(e){console.error(e);fail(e.message||'场景无法载入，请重新打开页面。');}}
 function suspend(v){suspended=Boolean(v);if(!suspended)start();if(scene)scene.suspend(suspended||document.hidden);}
 $('scenePan').onclick=()=>mode(false);$('sceneRotate').onclick=()=>mode(true);$('sceneMinus').onclick=()=>scene?.zoom(-1);$('scenePlus').onclick=()=>scene?.zoom(1);document.querySelectorAll('[data-scene-preset]').forEach(b=>b.onclick=()=>scene?.preset(Number(b.dataset.scenePreset)));
 const observer=new ResizeObserver(()=>scene?.resize());observer.observe($('stageWrap'));addEventListener('resize',()=>scene?.resize());document.addEventListener('visibilitychange',()=>scene?.suspend(suspended||document.hidden));
 setInterval(()=>{if(ready&&!suspended){const percent=Math.round(145/scene.state().cameraDistance*100)+'%';if($('sceneZoom').textContent!==percent)$('sceneZoom').textContent=percent;}},250);
 window.BattleScene={state:()=>scene?.state()||null,mode,preset:p=>scene?.preset(p),zoom:s=>scene?.zoom(s),project:p=>scene?.project(p),stop:()=>scene?.stop(),composeBuilding:(x,y)=>scene?.composeBuilding(x,y),suspend,isSuspended:()=>suspended};
 const previous=BattleDemo.suspend;BattleDemo.suspend=value=>{previous(value);suspend(value);};
})();
