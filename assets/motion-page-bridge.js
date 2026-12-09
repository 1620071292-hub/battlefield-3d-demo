(function(){
 'use strict';
 // Keep host switching and background-tab suspension consistent across both pages.
 let suspended=true;
 const previous=BattleDemo.suspend;
 function sync(){previous(suspended||document.hidden);}
 BattleDemo.suspend=value=>{suspended=Boolean(value);sync();};
 document.addEventListener('visibilitychange',sync);
 // A pointer gesture already commits on pointerup. Do not let its synthesized
 // click activate a newly revealed card underneath the released finger.
 const stage=document.getElementById('battle');let gesture=false;
 stage.addEventListener('pointerdown',e=>{gesture=Boolean(e.target.closest('#occupyTarget,#occupyPad,[data-occupy-command]'));},true);
 stage.addEventListener('click',e=>{if(gesture&&e.detail>0){gesture=false;e.preventDefault();e.stopImmediatePropagation();}},true);
 sync();
})();
