(function(root){
  'use strict';
  const TEAMS = [
    {key:'green',name:'Green Team',color:'#6fe084',logo:'Logo_Green'},
    {key:'blue',name:'Blue Team',color:'#5ba7f8',logo:'Logo_Blue'},
    {key:'yellow',name:'Yellow Team',color:'#ffbd58',logo:'Logo_Yellow'},
    {key:'red',name:'Red Team',color:'#ff595f',logo:'Logo_Red'}
  ];
  const CHAT = [
    ['MUMU','Rally complete. Ready to move!'],['Bkiaooy','Advance toward the armory.'],['Harrils','Roger that. Reinforcements on the way!'],
    ['MUMU','Outpost secured!'],['SnowWolf','Hold formation. Keep sending support.'],['Scout','Enemy spotted. Defend the base.'],
    ['Commander','Scores are rising. Keep pushing!'],['Ally','Wounded troops have returned to base.']
  ];
  class BattleEngine {
    constructor(){this.reset();}
    reset(){
      this.elapsed=0;this.duration=48;this.speed=1;this.paused=false;this.ended=false;this.demo=true;
      this.scores=[38000,38600,37800,37600];this.rates=[1040,140,140,140];this.bonuses=[0,0,0,0];
      this.leader=1;this.winner=null;this.queues=[{id:1,remaining:18,total:18}];this.queueSerial=1;
      this.troops=39800;this.maxTroops=56800;this.healing=false;this.defense='counter';
      this.messages=CHAT.slice(0,3).map((m,i)=>({id:i,name:m[0],text:m[1]}));this.chatSerial=3;this.chatIndex=3;this.chatClock=0;
      this.unread=3;this.destination=null;this.events=[];
    }
    emit(type,text){this.events.push({type,text});}
    drain(){return this.events.splice(0);}
    selectLeader(){
      let next=this.leader;
      for(let i=0;i<4;i++)if(this.scores[i]>this.scores[next])next=i;
      if(next!==this.leader){this.leader=next;this.emit('leader',TEAMS[next].name+' takes the lead!');}
    }
    step(seconds){
      if(!Number.isFinite(seconds)||seconds<=0||this.paused)return;
      const dt=seconds*this.speed;
      if(!this.ended){
        const tick=Math.min(dt,Math.max(0,this.duration-this.elapsed));
        if(this.demo){
          // Split at boost boundaries so animation frame rates cannot alter the winner.
          let remaining=tick;
          while(remaining>1e-8){
            const boundary=[12,24,36,this.duration].find(x=>x>this.elapsed+1e-8)??this.duration;
            const segment=Math.min(remaining,Math.max(1e-8,boundary-this.elapsed));
            const mid=this.elapsed+segment/2;
            const rateBase=140+mid*3;
            this.rates=[rateBase+900,rateBase+(mid>=36?13500:0),rateBase+(mid>=12?2700:0),rateBase+(mid>=24?6000:0)].map((r,i)=>r+this.bonuses[i]);
            this.scores=this.scores.map((s,i)=>s+this.rates[i]*segment);
            this.elapsed+=segment;remaining-=segment;
          }
        }
        this.selectLeader();
        this.queues.forEach(q=>q.remaining=Math.max(0,q.remaining-dt));
        if(this.demo&&this.elapsed>=this.duration-1e-7)this.finish();
      }
      if(this.healing){this.troops=Math.min(this.maxTroops,this.troops+this.maxTroops/20*dt);if(this.troops>=this.maxTroops){this.healing=false;this.emit('toast','Healing complete. Troops restored.');}}
      this.chatClock+=dt;
      if(this.chatClock>=4){this.chatClock%=4;this.nextChat();}
    }
    assist(index){
      if(this.ended){this.emit('toast','Round complete. Select Replay to start again.');return false;}
      if(!this.demo)return false;
      if(!Number.isInteger(index)||index<0||index>3)return false;
      this.scores[index]=Math.max(Math.max(...this.scores)+1800,this.scores[index]+5000);
      this.bonuses[index]+=200;this.selectLeader();this.emit('toast',TEAMS[index].name+' boosted!');return true;
    }
    finish(){if(this.ended)return;this.selectLeader();this.ended=true;this.winner=this.leader;if(this.demo)this.rates=[0,0,0,0];this.emit('finish',TEAMS[this.winner].name+' wins the round!');}
    nextChat(){const m=CHAT[this.chatIndex++%CHAT.length];this.message(m[0],m[1]);}
    message(name,text){text=String(text).trim().slice(0,70);if(!text)return false;this.messages.push({id:this.chatSerial++,name,text});this.messages=this.messages.slice(-40);this.emit('chat','');return true;}
    addQueue(){if(this.queues.length>=4){this.emit('toast','Marches full. Maximum 4 troops at a time.');return false;}this.queues.push({id:++this.queueSerial,remaining:18,total:18});this.emit('toast','Troops deployed toward the armory.');return true;}
    recall(id){this.queues=this.queues.filter(q=>q.id!==id);this.emit('toast','Troops have returned to base.');}
    heal(){if(this.troops>=this.maxTroops){this.emit('toast','No wounded troops to heal.');return false;}this.healing=true;this.emit('toast','Healing started. Troop strength is recovering.');return true;}
    setLive(data){
      this.demo=false;
      for(const [i,t] of TEAMS.entries()){
        if(Number.isFinite(data[t.key+'Score']))this.scores[i]=Math.max(0,data[t.key+'Score']);
        if(Number.isFinite(data[t.key+'Rate']))this.rates[i]=Math.max(0,data[t.key+'Rate']);
      }
      if(Number.isFinite(data.elapsed))this.elapsed=Math.max(0,data.elapsed);
      if(Number.isFinite(data.duration))this.duration=Math.max(1,data.duration);
      this.selectLeader();if(data.ended===true)this.finish();
    }
    snapshot(){return JSON.parse(JSON.stringify({elapsed:this.elapsed,ended:this.ended,leader:this.leader,winner:this.winner,scores:this.scores,rates:this.rates,queues:this.queues,troops:this.troops,healing:this.healing,defense:this.defense,unread:this.unread,messages:this.messages,destination:this.destination}));}
  }
  root.BattleEngine=BattleEngine;root.BATTLE_TEAMS=TEAMS;
  if(typeof module!=='undefined')module.exports={BattleEngine,TEAMS};
})(typeof window!=='undefined'?window:globalThis);
