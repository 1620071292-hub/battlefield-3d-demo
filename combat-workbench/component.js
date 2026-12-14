(function (root) {
  'use strict';
  const baseURL = new URL('.', document.currentScript.src).href;
  const { CombatModel, actionPose, clamp, smooth } = root.BattleWorkbenchCore;
  const labels = { idle: '主界面', menu: '敌方城堡', formation: '选择出征编队', attacking: '建筑易主 · 击杀', victory: '胜利结算', capturing: '蓝队占领中', occupied: '蓝队持续占领' };
  const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let serial = 0;
  class CombatView {
    constructor(host, options = {}) {
      if (!(host instanceof HTMLElement)) throw Error('mount requires an HTML element');
      if (host.shadowRoot) throw Error('This host already contains a workbench');
      this.host = host; this.id = ++serial; this.options = options; this.assets = options.assets || root.BattleWorkbenchAssets;
      this.assetBase = new URL(options.assetBase || 'assets/', options.baseURL || baseURL).href;
      this.reduced = options.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.model = new CombatModel({ entrance: options.entrance || root.BattleWorkbenchDefaults, flow: options.flow, reducedMotion: this.reduced });
      this.shadow = host.attachShadow({ mode: 'open' }); this.abort = new AbortController(); this.images = new Map(); this.lastText = new Map(); this.lastKillFrame = -1;
      this.relocation = new root.RelocateCore.RelocateSequence(root.BattleRelocateMeta, this.reduced);
      this.queueExpanded = true; this.drag = null; this.hover = -1; this.externalSuspended = false; this.destroyed = false;
      this.shadow.innerHTML = `<link rel="stylesheet" href="${escape(new URL('component.css?v=' + (this.assets.revision || '1'), options.baseURL || baseURL).href)}"><div class="viewport"><div class="stage" role="region" aria-label="750 × 1624 战斗演示" data-phase="idle">${this.markup()}</div><div class="loading" role="status">正在准备战场…</div></div>`;
      this.nodes = Object.fromEntries([...this.shadow.querySelectorAll('[data-node]')].map(el => [el.dataset.node, el]));
      this.stage = this.shadow.querySelector('.stage'); this.stage.dataset.entranceOnly = String(!!options.entranceOnly); this.loading = this.shadow.querySelector('.loading');
      this.wire(); this.resize = new ResizeObserver(() => this.fit()); this.resize.observe(host); this.fit();
      this.offNotice = this.model.on('notice', event => this.toast(event.text));
      this.offHud = this.model.on('hud', event => { if (event.kind === 'finish') this.toast(event.text); });
      this.offPhase = this.model.on('phasechange', () => { this.cancelDrag(); this.closeModal(); });
      this.ready = this.load(); this.last = performance.now(); this.frame = requestAnimationFrame(t => this.loop(t));
    }
    record(key) { const r = this.assets.assets[key]; if (!r) throw Error('Unknown asset: ' + key); return r; }
    assetURL(file) { const url = new URL(file, this.assetBase); url.searchParams.set('v', this.assets.revision || '1'); return url.href; }
    rectStyle(rect) { return `left:${rect[0]}px;top:${rect[1]}px;width:${rect[2] - rect[0]}px;height:${rect[3] - rect[1]}px`; }
    art(key, attrs = '', rect = null) {
      const r = this.record(key), stack = this.assets.layered?.[key];
      if (stack) {
        const frame = r.rect, target = rect || frame, sx = (target[2]-target[0])/(frame[2]-frame[0]), sy = (target[3]-target[1])/(frame[3]-frame[1]);
        return `<span ${/\bclass=/.test(attrs) ? '' : 'class="art layer-stack"'} data-component="${key}" style="${this.rectStyle(target)}" ${attrs}>${stack.parts.map(part => {
          const a=this.record(part), b=a.rect, local=[(b[0]-frame[0])*sx,(b[1]-frame[1])*sy,(b[2]-frame[0])*sx,(b[3]-frame[1])*sy];
          const node=part==='team-yellow-progress'?' data-node="yellow-progress"':'';
          return this.art(part, `data-part="${escape(part)}" data-role="${a.role}"${node}`, local);
        }).join('')}</span>`;
      }
      return `<img ${/\bclass=/.test(attrs) ? '' : 'class="art"'} data-asset="${key}" src="${escape(this.assetURL(r.file))}" alt="" draggable="false" style="${this.rectStyle(rect || r.rect)}" ${attrs}>`;
    }
    sourceArt(key, attrs, origin) { const r=this.record(key).rect; return this.art(key,attrs,[r[0]-origin[0],r[1]-origin[1],r[2]-origin[0],r[3]-origin[1]]); }
    sourceText(key, node, origin=[0,0], attrs='') {
      const t=this.assets.dynamicText[key], st=t.styles.RunArray[0].StyleSheet.StyleSheetData;
      const family=t.fonts[st.Font || 0].Name.includes('Fine')?'BattleFine':'BattleBlack';
      const j=t.paragraphs.RunArray[0].ParagraphSheet.Properties.Justification || 0;
      const color=t.fill || st.FillColor.Values.slice(1).map(v=>Math.round(v*255));
      const tr=[...t.transform]; tr[0]*=st.HorizontalScale || 1;tr[3]*=st.VerticalScale || 1;tr[4]-=origin[0];tr[5]-=origin[1];
      const stroke=t.stroke ? `stroke="rgb(${t.stroke.color.join(',')})" stroke-width="${t.stroke.size*2}"` : 'stroke="none"';
      const fx=t.shadow, fid=`text-shadow-${this.id}-${node}`;
      const shadowFilter=fx?`<defs><filter id="${fid}" x="-30%" y="-50%" width="160%" height="220%" color-interpolation-filters="sRGB"><feMorphology in="SourceAlpha" operator="dilate" radius="${fx.size*fx.spread/Math.abs(tr[0])} ${fx.size*fx.spread/Math.abs(tr[3])}"/><feGaussianBlur stdDeviation="${fx.size*(1-fx.spread)/2}"/><feOffset result="offsetAlpha" dx="${-Math.cos(fx.angle*Math.PI/180)*fx.distance/tr[0]}" dy="${Math.sin(fx.angle*Math.PI/180)*fx.distance/tr[3]}"/><feFlood flood-color="rgb(${fx.color.join(',')})" flood-opacity="${fx.opacity}"/><feComposite operator="in" in2="offsetAlpha" result="shadow"/><feMerge><feMergeNode in="shadow"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`:'';
      return `<svg class="source-text" data-text="${key}" data-role="text" width="750" height="1624" aria-hidden="true" ${attrs}>${shadowFilter}<text data-node="${node}" transform="matrix(${tr.join(' ')})" font-family="${family}" font-size="${st.FontSize}" font-weight="400" text-anchor="${j===2?'middle':j===1?'end':'start'}" fill="rgb(${color.join(',')})" ${stroke} ${fx?`filter="url(#${fid})"`:''}>${escape(t.text.trim())}</text></svg>`;
    }
    hit(name, label, rect, extra = '') { return `<button class="hit" data-action="${name}" aria-label="${escape(label)}" style="${this.rectStyle(rect)}" ${extra}></button>`; }
    markup() {
      let teams = '';
      for (const [i, key] of ['green', 'blue', 'yellow', 'red'].entries()) {
        const r = this.record('team-' + key).rect, right = i > 1;
        const score=this.assets.dynamicText['score-'+key].bbox, blueScore=this.assets.dynamicText['score-blue'].bbox;
        const crownOrigin=[r[0]-score[0]+blueScore[0],r[1]-score[1]+blueScore[1]];
        const plateWidth=this.record('team-'+key+'-plate').size[0];
        teams += `<button class="team ${right ? 'right' : 'left'}" data-intro="${key}" data-node="team-${key}" data-action="team-${i}" aria-label="为${['绿', '蓝', '黄', '红'][i]}队增加积分" style="${this.rectStyle(r)};--lead-scale:${1+12/plateWidth}">${this.art('team-' + key, '', [0, 0, r[2] - r[0], r[3] - r[1]])}${this.sourceText('score-'+key,'score-'+key,r)}${this.sourceText('rate-'+key,'rate-'+key,r)}${this.sourceArt('crown','class="art crown"',crownOrigin)}${key === 'blue' ? this.sourceArt('my-team','',r) : ''}</button>`;
      }
      return `${this.art('background', 'class="art background"')}
        ${this.hit('building', '点击或按住拖动敌方城堡', [175, 686, 532, 1105], 'data-building')}
        <div class="hud">
          ${teams}
          <button class="timer" data-intro="timer" data-action="pause" aria-label="暂停或继续回合" style="left:293px;top:48px;width:165px;height:150px">
            ${this.art('timer-base', '', [0, 0, 165, 150])}
            ${this.sourceArt('timer-red-face', 'data-node="timer-face-red"', [293,48])}
            ${this.sourceArt('timer-gold-ring', 'data-node="timer-ring-gold"', [293,48])}${this.sourceArt('timer-red-ring', 'data-node="timer-ring-red"', [293,48])}
            ${this.sourceArt('timer-gold-label','data-node="timer-label-gold"',[293,48])}${this.sourceArt('timer-red-label','data-node="timer-label-red"',[293,48])}${this.sourceText('timer-gold','timer-digits',[293,48],'data-node="timer-text-gold"')}${this.sourceText('timer-red','timer-digits-red',[293,48],'data-node="timer-text-red"')}
          </button>
          <section class="march" data-intro="march" style="left:18px;top:202px;width:267px;height:275px">
            ${this.art('queue-header', '', [0, 0, 267, 49])}${this.hit('queue-toggle', '展开或收起行军队列', [0, 0, 267, 49])}${this.sourceText('queue-count','queue-count',[18,202])}
            <div data-node="queue-body" class="queue-body">${this.art('queue-body', '', [1, 49, 267, 221])}${this.sourceArt('queue-progress','class="art queue-fill" data-node="queue-fill"',[18,202])}${this.sourceText('queue-time','queue-time',[18,202])}${this.hit('recall', '召回第一支队伍', [219, 90, 260, 133])}${this.hit('queue-add', '添加行军队列', [1, 143, 267, 221])}</div>
            ${this.art('scout-row', '', [0, 226, 267, 275])}${this.hit('investigation', '打开侦察报告', [0, 226, 267, 275])}${this.sourceText('scout-count','scout-count',[18,202])}
          </section>
          <button class="troops" data-intro="troops" data-action="troops" aria-label="查看兵力" style="left:508px;top:199px;width:227px;height:55px">${this.art('troops', '', [0, 0, 227, 55])}${this.sourceText('troops-text','troops-text',[508,199])}</button>
          <button class="minimap" data-intro="minimap" data-action="map" aria-label="查看战场地图" style="left:542px;top:262px;width:193px;height:193px">${this.art('minimap', '', [0, 0, 193, 193])}</button>
          <div class="bottom-hud">
            ${['defense', 'heal', 'relocate', 'mail'].map((key, i) => { const r = this.record(key).rect; return `<button class="hud-icon ${key}" data-intro="${key}" data-action="${key}" aria-label="${['城防设置', '治疗伤兵', '迁城展示', '战场邮件'][i]}" style="${this.rectStyle(r)}">${this.art(key, '', [0, 0, r[2] - r[0], r[3] - r[1]])}${key === 'relocate' ? '<canvas data-node="relocate-canvas" class="relocate-canvas" width="144" height="144"></canvas>' : ''}${key === 'mail' ? '<b class="mail-badge" data-node="mail-badge">3</b>' : ''}</button>`; }).join('')}
            <button class="chat" data-intro="chat" data-action="chat" aria-label="打开联盟聊天" style="${this.rectStyle(this.record('chat').rect)}">${this.sourceArt('chat','',this.record('chat').rect)}<span class="chat-messages">${[0,1,2].map(i=>this.sourceText('chat-'+i,'chat-'+i,this.record('chat').rect)).join('')}</span></button>
            <button class="base" data-intro="base" data-action="base" aria-label="返回基地" style="${this.rectStyle(this.record('base').rect)}">${this.sourceArt('base','',this.record('base').rect)}</button>
          </div>
        </div>
        <div class="building-menu" data-node="building-menu" hidden>
          <button class="menu-backdrop" data-action="close-building" aria-label="关闭建筑信息"></button>
          ${this.art('building-orbit', 'data-node="building-orbit"')}
          <section class="building-popup" data-node="building-popup" role="dialog" aria-label="敌方城堡信息" style="left:136px;top:384px;width:472px;height:386px">${this.art('building-popup', '', [0, 0, 472, 386])}${this.hit('building-info', '查看建筑详细信息', [407, 153, 453, 203])}${this.hit('building-share', '标记建筑到联盟聊天', [399, 0, 462, 74])}</section>
          <button class="action-button" data-action="battle" data-node="action-battle" aria-label="战斗，选择出征编队">${this.art('action-battle', '', [0, 0, 117, 117])}</button>
          <button class="action-button" data-action="scout" data-node="action-scout" aria-label="侦察建筑">${this.art('action-scout', '', [0, 0, 117, 117])}</button>
          <svg class="drag-link" data-node="drag-link" viewBox="0 0 750 1624" aria-hidden="true"><path data-node="drag-path"/><circle data-node="drag-dot" r="15"/></svg>
        </div>
        <div class="actor" data-node="actor" hidden>${this.art('garrison')}${this.art('attack-avatar', 'data-node="attack-avatar"')}${this.art('occupation-avatar', 'data-node="occupation-avatar"')}
          <div class="capture-info" data-node="capture-info">${this.art('attack-plate', 'data-node="attack-plate"')}${this.art('occupation-plate', 'data-node="occupation-plate"')}<div class="capture-inner-glow" data-node="capture-glow"></div>${this.art('gain-icon')}${this.sourceText('gain-label','gain-label')}${this.art('capture-bar')}<div class="capture-fill" data-node="capture-fill"></div>${this.sourceText('capture-time','capture-time')}${this.sourceText('capture-name','capture-name')}</div>
          <div class="occupied-info" data-node="occupied-info">${this.art('score-plate')}<canvas class="score-particles" data-node="score-particles" width="256" height="170"></canvas>${this.art('score-flag')}${this.sourceText('score-total','score-total')}${this.sourceText('occupied-name','occupied-name')}</div>
          <canvas class="small-flag" data-node="small-flag" width="90" height="100"></canvas>
        </div>
        <canvas class="kill-canvas" data-node="kill-canvas" width="456" height="200" hidden></canvas>${this.art('kill-badge', 'data-node="kill-static" hidden')}${this.art('victory', 'data-node="victory" hidden')}
        <div class="formation" data-node="formation" hidden role="dialog" aria-modal="true" aria-label="选择出征编队">
          <button class="formation-back" data-action="back">‹ 返回建筑</button>${this.art('formation-backdrop')}<div class="formation-panel-motion" data-node="formation-panel-motion">${this.art('formation-panel')}${this.art('formation-arrow', 'data-node="formation-arrow"')}
          ${this.hit('march', 'MARCH OUT，派出选中的编队', [255, 1235, 498, 1340])}${this.hit('formation-settings', '查看当前编队设置', [568, 1248, 641, 1327])}
          </div>${[1, 2, 3, 4].map(n => { const key = 'formation-' + n, r = this.record(n === 4 ? key : key + '-base').rect, center = [122.5,292.5,461.5,630.5][n-1]; return `<button class="formation-choice" data-action="formation-${n - 1}" data-node="formation-${n - 1}" aria-label="${n === 4 ? '第 4 编队已锁定' : '选择第 ' + n + ' 编队'}" aria-pressed="false" ${n === 4 ? 'disabled aria-disabled="true"' : ''} style="${this.rectStyle(r)}">${n === 4 ? this.art(key, '', [0,0,r[2]-r[0],r[3]-r[1]]) : this.art(key + '-base', 'class="art formation-base"', [0,0,r[2]-r[0],r[3]-r[1]]) + this.art('formation-selection', 'class="art formation-selection"', [center-85.5-r[0],1416-r[1],center+90.5-r[0],1532-r[1]]) + this.art(key + '-front', 'class="art formation-front"', [0,0,r[2]-r[0],r[3]-r[1]])}</button>`; }).join('')}
          ${this.art('formation-energy')}${this.hit('energy', '补充编队能量', [571, 1536, 632, 1602])}${this.sourceText('energy','energy')}<span class="formation-caption" data-node="formation-caption">当前选择：编队 2</span>
        </div>
        <div class="modal-layer" data-node="modal" hidden><button class="modal-backdrop" data-action="modal-close" aria-label="关闭弹窗"></button><section class="aux-panel" role="dialog" aria-modal="true" aria-labelledby="aux-title-${this.id}"><button class="aux-close" data-action="modal-close" aria-label="关闭">×</button><h2 id="aux-title-${this.id}" data-node="modal-title"></h2><div class="aux-body" data-node="modal-body"></div><div class="aux-actions" data-node="modal-actions"></div></section></div>
        <div class="toast" data-node="toast" role="status" aria-live="polite" hidden></div>`;
    }
    async load() {
      try {
        const used = new Set([...this.shadow.querySelectorAll('[data-asset]')].map(node => node.dataset.asset));
        for (const key of ['small-flag','kill-atlas','relocate-atlas','minimap']) used.add(key);
        await Promise.all(Object.entries(this.assets.assets).filter(([key])=>used.has(key)).map(async ([key, value]) => {
          const img = new Image(); img.src = this.assetURL(value.file); await img.decode(); this.images.set(key, img);
        }));
        const link = this.shadow.querySelector('link');
        if (!link.sheet) await new Promise((resolve, reject) => { link.onload = resolve; link.onerror = () => reject(Error('样式载入失败')); });
        await Promise.all(['Black', 'Fine'].map(name => { const face = new FontFace('Battle' + name, `url("${new URL('fonts/' + name + '.ttf', this.assetBase).href}")`); return face.load().then(f => document.fonts.add(f)); }));
        if (this.destroyed) return this;
        this.model.setReady(); if (this.options.entranceOnly) this.model.entrance.play(); this.loading.hidden = true; this.render(); this.model.emit('ready'); return this;
      } catch (error) { this.loading.textContent = '素材载入失败，请刷新重试。'; this.model.emit('error', { message: error.message }); throw error; }
    }
    wire() {
      const signal = this.abort.signal;
      this.shadow.addEventListener('click', e => {
        const target = e.target.closest('[data-action]'); if (!target || target.disabled) return;
        if (this.options.entranceOnly) return; const action = target.dataset.action;
        if (action === 'close-building' && this.justDragged) { this.justDragged = false; return; }
        this.action(action);
      }, { signal });
      this.stage.addEventListener('pointerdown', e => this.pointerDown(e), { signal });
      this.stage.addEventListener('pointermove', e => this.pointerMove(e), { signal });
      this.stage.addEventListener('pointerup', e => this.pointerUp(e), { signal });
      this.stage.addEventListener('pointercancel', () => this.cancelDrag(), { signal });
      this.shadow.addEventListener('keydown', e => {
        if (e.key === 'Escape') { this.closeModal(); if (this.model.phase === 'formation') this.model.back(); else this.model.closeBuilding(); e.preventDefault(); }
        if (this.model.phase === 'formation' && ['ArrowLeft', 'ArrowRight'].includes(e.key)) { this.model.chooseFormation(clamp(this.model.formation + (e.key === 'ArrowLeft' ? -1 : 1), 0, 2)); e.preventDefault(); }
        if (e.key === 'Tab' && !this.nodes.modal.hidden) this.trapFocus(e, this.nodes.modal);
        else if (e.key === 'Tab' && this.model.phase === 'formation') this.trapFocus(e, this.nodes.formation);
      }, { signal });
      document.addEventListener('visibilitychange', () => { this.model.suspend(document.hidden || this.externalSuspended); this.last = performance.now(); this.cancelDrag(); }, { signal });
      window.addEventListener('blur', () => { this.model.suspend(true); this.cancelDrag(); }, { signal });
      window.addEventListener('focus', () => { this.model.suspend(document.hidden || this.externalSuspended); this.last = performance.now(); }, { signal });
    }
    trapFocus(e, container) { const focus = [...container.querySelectorAll('button,input,textarea')].filter(el => !el.disabled && el.offsetParent !== null); const i = focus.indexOf(this.shadow.activeElement); if (e.shiftKey && i <= 0) { focus.at(-1)?.focus(); e.preventDefault(); } else if (!e.shiftKey && i === focus.length - 1) { focus[0]?.focus(); e.preventDefault(); } }
    point(e) { const r = this.stage.getBoundingClientRect(); return { x: (e.clientX - r.left) * 750 / r.width, y: (e.clientY - r.top) * 1624 / r.height }; }
    pointerDown(e) {
      if (this.options.entranceOnly) return;
      if (e.button !== 0 || e.isPrimary === false || e.target.closest('button')?.disabled || this.model.locked || !this.nodes.modal.hidden) return;
      const p = this.point(e), action = e.target.closest('[data-action]')?.dataset.action;
      if ((action === 'building' || (action === 'close-building' && p.x > 175 && p.x < 532 && p.y > 686 && p.y < 1040)) && this.model.openBuilding()) {
        this.drag = { type: 'building', id: e.pointerId, start: p, point: p, moved: false }; this.stage.setPointerCapture(e.pointerId); e.preventDefault();
      } else if (this.model.phase === 'formation' && action?.startsWith('formation-') && action !== 'formation-settings') {
        this.drag = { type: 'formation', index: +action.at(-1), id: e.pointerId, start: p, point: p, moved: false }; this.stage.setPointerCapture(e.pointerId);
      }
    }
    pointerMove(e) {
      if (!this.drag || this.drag.id !== e.pointerId) return;
      const p = this.point(e); this.drag.point = p; this.drag.moved ||= Math.hypot(p.x - this.drag.start.x, p.y - this.drag.start.y) > 10;
      if (this.drag.type === 'building') { this.hover = -1; for (let i = 0; i < 2; i++) { const c = actionPose(i, this.model.phaseTime, this.reduced); if (Math.hypot(p.x - c.x, p.y - c.y) < 66) this.hover = i; } }
    }
    pointerUp(e) {
      if (!this.drag || this.drag.id !== e.pointerId) return;
      this.pointerMove(e); const drag = this.drag, hover = this.hover; this.justDragged = drag.moved; this.dragEnded = performance.now();
      this.cancelDrag();
      if (drag.type === 'building' && drag.moved && hover >= 0) this.model.command(hover === 0 ? 'battle' : 'scout');
      if (drag.type === 'formation' && !drag.moved) this.model.chooseFormation(drag.index);
      if (drag.type === 'formation' && drag.moved) { const delta = drag.point.x - drag.start.x; if (Math.abs(delta) > 45) this.model.chooseFormation(clamp(this.model.formation + (delta < 0 ? 1 : -1), 0, 2)); }
    }
    cancelDrag() { const id = this.drag?.id; this.drag = null; this.hover = -1; if (id != null && this.stage.hasPointerCapture(id)) this.stage.releasePointerCapture(id); }
    action(action) {
      const m = this.model;
      if (action === 'modal-close') { this.closeModal(); return; }
      if (action === 'pause') { if (m.ready && m.entrance.snapshot().done) m.pause(); return; }
      if (m.locked) return;
      if (action === 'building') { m.openBuilding(); return; }
      if (action === 'close-building') { m.closeBuilding(); return; }
      if (['battle', 'scout'].includes(action)) { if (m.command(action) && action === 'battle') requestAnimationFrame(() => this.nodes['formation-' + m.formation].focus()); return; }
      if (action.startsWith('team-')) { m.hud.assist(+action.slice(5)); return; }
      if (/^formation-[0-3]$/.test(action)) { if (this.justDragged && performance.now() - this.dragEnded < 80) this.justDragged = false; else m.chooseFormation(+action.at(-1)); return; }
      if (action === 'back') { m.back(); return; }
      if (action === 'march') { m.march(); return; }
      if (action === 'energy') { m.energy = Math.min(200, m.energy + 10); this.toast('已补充 10 点编队能量'); return; }
      if (action === 'queue-toggle') { this.queueExpanded = !this.queueExpanded; return; }
      if (action === 'queue-add') { m.hud.addQueue(); this.toast(m.hud.queues.length < 4 ? '已添加行军队列' : '行军队列 4/4'); return; }
      if (action === 'recall') { if (m.hud.queues[0]) m.hud.recall(m.hud.queues[0].id); this.toast('队伍已返回基地'); return; }
      if (action === 'heal') { m.hud.heal(); this.toast('开始治疗伤兵'); return; }
      if (action === 'relocate') { this.toast('迁城图标展示：可在工作台右侧播放或结束特效'); return; }
      if (action === 'base') { m.closeBuilding(); this.toast('已返回基地视野'); return; }
      if (action === 'building-share') { m.hud.message('Me', 'Tech Center [397] marked.'); this.toast('建筑位置已标记到联盟聊天'); return; }
      const info = {
        'building-info': ['敌方城堡', '#397 [IBB]WestBB\n战力：452,930,964\n击杀：32,674,022\n联盟：[IBB]BIG BOSS'],
        'investigation': ['侦察报告', '科技中心\n敌方战力：452,930,964\n点击建筑下方红色战斗按钮，选择编队出征。'],
        'troops': ['我的兵力', `${Math.floor(m.hud.troops).toLocaleString('en-US')} / 56,800\n点击左侧治疗按钮，兵力会逐渐恢复。`],
        'map': ['战场地图', '科技中心位于战场中央。'],
        'mail': ['战场邮件', '联盟：出征编队已准备就绪。\n侦察：发现敌方科技中心。\n系统：欢迎进入战场。'],
        'defense': ['城防设置', '选择驻防模式，设置将在本次演示中保留。'],
        'formation-settings': [`编队 ${m.formation + 1}`, '当前编队已准备出征。\n战斗时间：8 秒\n击杀特效：2 次\n占领进度：8 秒'],
        'chat': ['联盟聊天', m.hud.messages.slice(-7).map(v => v.name + ': ' + v.text).join('\n')]
      };
      if (info[action]) this.modal(action, ...info[action]);
    }
    modal(kind, title, text) {
      this.modalReturn = this.shadow.activeElement; this.nodes['modal-title'].textContent = title; this.nodes['modal-body'].textContent = text; this.nodes['modal-actions'].replaceChildren();
      if (kind === 'mail') this.model.hud.unread = 0;
      if (kind === 'map') { const img = document.createElement('img'); img.src = this.images.get('minimap').src; img.alt = '战场小地图'; img.className = 'modal-map'; this.nodes['modal-body'].append(img); }
      if (kind === 'defense') for (const [value, label] of [['counter', '反击'], ['guard', '驻守'], ['protect', '保护']]) {
        const b = document.createElement('button'); b.textContent = label; b.setAttribute('aria-pressed', this.model.hud.defense === value); b.onclick = () => { this.model.hud.defense = value; this.toast('城防已设为：' + label); this.closeModal(); }; this.nodes['modal-actions'].append(b);
      }
      if (kind === 'chat') { const input = document.createElement('input'), b = document.createElement('button'); input.placeholder = '输入联盟消息'; input.maxLength = 70; input.setAttribute('aria-label', '联盟消息'); b.textContent = '发送'; const send = () => { if (this.model.hud.message('Me', input.value)) { input.value = ''; this.closeModal(); this.toast('消息已发送到本地演示聊天'); } }; b.onclick = send; input.onkeydown = e => { if (e.key === 'Enter') send(); }; this.nodes['modal-actions'].append(input, b); }
      this.nodes.modal.hidden = false; this.nodes.modal.querySelector('.aux-close').focus();
    }
    closeModal() { if (this.nodes.modal.hidden) return; this.nodes.modal.hidden = true; this.modalReturn?.focus(); }
    toast(text) { this.nodes.toast.textContent = text; this.nodes.toast.hidden = false; this.toastTime = 2.6; }
    fit() { const r = this.host.getBoundingClientRect(); const scale = Math.max(.01, Math.min(r.width / 750, r.height / 1624)); this.stage.style.transform = `translate(-50%,-50%) scale(${scale})`; this.scale = scale; }
    setText(key, value) { if (this.lastText.get(key) === value) return; this.nodes[key].textContent = value; this.lastText.set(key, value); }
    show(key, value) { const node=this.nodes[key]; node.hidden = !value; node.toggleAttribute?.('hidden', !value); }
    loop(time) {
      if (this.destroyed) return;
      const delta = Math.min(.12, Math.max(0, (time - this.last) / 1000)); this.last = time; this.model.step(delta);
      if (this.toastTime > 0 && !this.model.paused && !this.model.suspended) { this.toastTime -= delta; if (this.toastTime <= 0) this.nodes.toast.hidden = true; }
      this.render(); this.frame = requestAnimationFrame(t => this.loop(t));
    }
    render() {
      const m = this.model, phase = m.phase, s = m.snapshot(); this.stage.dataset.phase = phase; this.stage.dataset.paused = String(m.paused || m.suspended); this.stage.dataset.ready = String(!m.locked); this.stage.dataset.urgent = String(m.urgent);
      const pose = root.DesignEntranceCore.stateAt(m.entrance.elapsed, this.reduced, m.entrance.config);
      this.shadow.querySelectorAll('[data-intro]').forEach(node => { const key = node.dataset.intro, p = key === 'timer' ? pose.timer : pose.items[key]; node.style.transform = `translate(${p.x || 0}px,${p.y || 0}px) scale(${p.scale})`; node.style.opacity = p.opacity; node.style.clipPath = p.clip ? `inset(0 0 ${p.clip}% 0)` : ''; });
      ['green', 'blue', 'yellow', 'red'].forEach((key, i) => {
        this.setText('score-' + key, Math.floor(m.hud.scores[i]).toLocaleString('en-US'));
        this.setText('rate-' + key, '+' + Math.floor(m.hud.rates[i]) + '/s');
        const team=this.nodes['team-'+key];
        team.classList.toggle('leader',m.hud.leader===i);
        team.classList.toggle('ahead',m.hud.leader===i && m.hud.scores.every((score,j)=>i===j || score<m.hud.scores[i]));
      });
      const remain = Math.max(0, m.hud.duration - m.hud.elapsed);
      this.nodes['yellow-progress'].style.clipPath = `inset(0 0 0 ${100 * (1 - clamp(m.hud.scores[2] / Math.max(1,...m.hud.scores)))}%)`;
      this.setText('timer-digits', '00:' + String(Math.ceil(remain)).padStart(2, '0')); this.setText('timer-digits-red', '00:' + String(Math.ceil(remain)).padStart(2, '0'));
      this.show('timer-face-red',m.urgent);
      for (const color of ['gold', 'red']) {
        const visible=(color==='red')===m.urgent;
        this.show('timer-label-'+color,visible); this.show('timer-text-'+color,visible); this.show('timer-ring-'+color,visible);
        const node=this.nodes['timer-ring-'+color], r=this.record('timer-'+color+'-ring').rect, angle=remain/m.hud.duration*360;
        const ringMask=`conic-gradient(from 0deg at ${375.5-r[0]}px ${123-r[1]}px,#000 0deg ${angle}deg,transparent ${angle}deg 360deg)`;
        node.style.maskImage=ringMask;node.style.webkitMaskImage=ringMask;
      }
      this.setText('queue-count', m.hud.queues.length + '/4'); const queue = m.hud.queues[0]; this.setText('queue-time', queue ? '00:00:' + String(Math.ceil(queue.remaining)).padStart(2, '0') : 'READY'); this.nodes['queue-fill'].style.clipPath = `inset(0 ${queue ? 100 * queue.remaining / queue.total : 100}% 0 0)`; this.show('queue-body', this.queueExpanded);
      this.setText('troops-text', (m.hud.troops / 1000).toFixed(1) + 'K/56.8K'); this.setText('mail-badge', m.hud.unread ? String(m.hud.unread) : '');
      const messages=m.hud.messages.slice(-3);
      for(let i=0;i<3;i++){
        const msg=messages[i], key='chat-'+i, id=msg?.id ?? -1;
        if(this.lastText.get(key)===id) continue;
        const nameColor=msg?.name==='MUMU'?'#ffc444':'white';
        this.nodes[key].innerHTML=msg?`<tspan fill="${nameColor}">${escape(msg.name)}</tspan><tspan fill="white" xml:space="preserve">${msg.name==='MUMU'?' : ':':  '}${escape(msg.text)}</tspan>`:'';
        this.lastText.set(key,id);
      }
      this.show('building-menu', phase === 'menu'); this.show('formation', phase === 'formation'); this.show('actor', ['attacking', 'victory', 'capturing', 'occupied'].includes(phase));
      const entered = 1 - (1 - clamp(m.phaseTime / .2)) ** 3;
      this.nodes['building-popup'].style.opacity = entered; this.nodes['building-popup'].style.transform = `translateY(${(1 - entered) * 14}px) scale(${.97 + .03 * entered})`;
      this.nodes['building-orbit'].style.opacity = entered;
      for (let i = 0; i < 2; i++) { const p = actionPose(i, m.phaseTime, this.reduced), node = this.nodes['action-' + (i === 0 ? 'battle' : 'scout')]; node.style.left = (p.x - 58.5) + 'px'; node.style.top = (p.y - 58.5) + 'px'; node.style.opacity = p.opacity; node.classList.toggle('hovered', this.hover === i); }
      this.show('drag-link', !!this.drag && this.drag.type === 'building' && this.drag.moved);
      if (this.drag?.type === 'building') { const p = this.drag.point; this.nodes['drag-path'].setAttribute('d', `M354 950 Q${354 + (p.x - 354) * .3} ${p.y} ${p.x} ${p.y}`); this.nodes['drag-dot'].setAttribute('cx', p.x); this.nodes['drag-dot'].setAttribute('cy', p.y); }
      for (let i = 0; i < 4; i++) this.nodes['formation-' + i].setAttribute('aria-pressed', String(m.formation === i)); this.setText('formation-caption', '当前选择：编队 ' + (m.formation + 1)); this.setText('energy', String(m.energy));
      this.nodes.formation.style.setProperty('--formation-entry', String(this.reduced ? 1 : entered));
      const motion = m.formationMotion, panel = this.nodes['formation-panel-motion'];
      panel.style.transform = `translate(${this.reduced ? 0 : motion.x}px,${this.reduced ? 0 : (1-entered)*16 + motion.y}px)`;
      panel.style.opacity = this.reduced ? 1 : entered * motion.opacity;
      this.nodes['formation-arrow'].style.left = ((this.reduced ? [122.5,292.5,461.5][m.formation] : motion.arrowX) - 22.5) + 'px';
      this.show('attack-avatar', ['attacking', 'victory'].includes(phase)); this.show('occupation-avatar', ['capturing', 'occupied'].includes(phase));
      this.show('capture-info', phase !== 'occupied'); this.show('occupied-info', phase === 'occupied'); this.show('attack-plate', phase !== 'capturing'); this.show('occupation-plate', phase === 'capturing'); this.show('capture-glow', phase === 'capturing');
      this.nodes['capture-glow'].style.opacity = phase === 'capturing' ? .7 + .3 * Math.sin(m.phaseTime * 2.8) ** 2 : 0;
      this.nodes['capture-fill'].style.width = 193 * s.progress + 'px'; this.setText('capture-time', '00:00:' + String(Math.ceil(s.remaining)).padStart(2, '0'));
      this.setText('score-total', m.points.toLocaleString('en-US'));
      this.show('small-flag', phase === 'occupied'); if (phase === 'occupied') { this.drawScore(m.phaseTime); this.drawFlag(m.phaseTime); }
      this.show('victory', phase === 'victory'); if (phase === 'victory') { const p = m.phaseTime / m.config.victorySeconds, enter = smooth(m.phaseTime / .1); this.nodes.victory.style.opacity = enter * (1 - smooth((p - .26) / .74)); this.nodes.victory.style.transform = `translateY(${20 * (1 - enter) -  60 * smooth(p)}px) scale(${.9 + .1 * enter})`; }
      this.drawKill(s.kill); this.drawRelocation(m.relocateTime, m.relocateActive);
      const formation = phase === 'formation'; this.shadow.querySelectorAll('.hud [data-action]').forEach(button => { button.disabled = this.options.entranceOnly || (button.dataset.action === 'pause' ? !m.ready || !s.entrance.done : m.locked || formation); });
      this.host.dataset.phase = phase; this.host.dataset.formation = m.formation; this.host.dataset.killCount = m.killCount; this.host.dataset.points = m.points; this.host.dataset.bottomUi = formation ? 'hidden' : 'visible';
    }
    drawKill(state) {
      this.show('kill-canvas', state.visible && !this.reduced); this.show('kill-static', state.visible && this.reduced);
      if (!state.visible) { this.lastKillFrame = -1; return; }
      const p = state.progress, canvas = this.nodes['kill-canvas'], frame = Math.min(25, Math.floor(p * 26));
      canvas.style.opacity = smooth(p / .1) * (1 - smooth((p - .72) / .25)); canvas.style.transform = `translateY(${-6 * p}px)`;
      if (frame !== this.lastKillFrame && this.images.has('kill-atlas')) { this.lastKillFrame = frame; const ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, 456, 200); ctx.drawImage(this.images.get('kill-atlas'), frame % 7 * 456, Math.floor(frame / 7) * 200, 456, 200, 0, 0, 456, 200); }
    }
    drawScore(time) {
      const canvas = this.nodes['score-particles'], ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, 256, 170); if (this.reduced) return;
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 26; i++) { const life = 1.4 + i % 5 * .16, p = ((time / life + i * .618) % 1), x = 26 + ((i * 47.13) % 204) + Math.sin(time * 1.4 + i) * 3, y = 132 - p * ( 70 + i % 4 * 13), alpha = Math.sin(Math.PI * p) * .8, radius = 1 + i % 3 * .6; ctx.globalAlpha = alpha; ctx.fillStyle = i % 3 ? '#35baff' : '#a1f8ff'; ctx.shadowColor = '#24b7ff'; ctx.shadowBlur = 7; ctx.fillRect(x, y, radius * 1.4, radius * 2.8); }
      ctx.globalAlpha = 1; ctx.shadowBlur = 0; ctx.globalCompositeOperation = 'source-over';
    }
    drawFlag(time) {
      const canvas = this.nodes['small-flag'], ctx = canvas.getContext('2d'), im = this.images.get('small-flag'); if (!im) return;
      ctx.clearRect(0, 0, 90, 100); const fall = 1 - (1 - clamp(time / .45)) ** 3;
      canvas.style.transform = `translateY(${-48 * (1 - fall) + (this.reduced ? 0 : Math.sin(time * 2.1) * 3)}px)`; canvas.style.opacity = clamp(time / .15); canvas.style.filter = `drop-shadow(0 0 ${7 + 3 * Math.sin(time * 2) ** 2}px #37caff)`;
      for (let x = 0; x < im.width; x += 2) { const offset = this.reduced ? 0 : Math.sin(time * 4 + x / im.width * 4) * 2.8 * x / im.width; ctx.drawImage(im, x, 0, Math.min(2, im.width - x), im.height, 10 + x, 12 + offset, Math.min(2, im.width - x), im.height); }
    }
    drawRelocation(time, active) {
      const canvas = this.nodes['relocate-canvas'], ctx = canvas.getContext('2d'), meta = root.BattleRelocateMeta, atlas = this.images.get('relocate-atlas');
      ctx.clearRect(0,0,144,144); canvas.hidden = !active;
      if (!active || !atlas) { this.relocation.cancel(); return; }
      // Read the single existing combat clock; no extra animation timer.
      this.relocation.active = true; this.relocation.cycles = Math.floor(time / meta.duration); this.relocation.elapsed = time - this.relocation.cycles * meta.duration;
      const s = this.relocation.snapshot();
      const draw = (frame,alpha) => { ctx.globalAlpha = alpha; ctx.drawImage(atlas,frame*144,0,144,144,0,0,144,144); };
      ctx.globalCompositeOperation = 'source-over'; draw(s.a,(1-s.mix)*(1-s.sustain));
      ctx.globalCompositeOperation = 'lighter'; draw(s.b,s.mix*(1-s.sustain));
      if (s.sustain > 0) {
        draw(meta.persistentFrame,s.sustain); ctx.globalCompositeOperation = 'source-over';
        const light = (x,y,radius,alpha) => { const halo = radius*2.5, g = ctx.createRadialGradient(x,y,0,x,y,halo); g.addColorStop(0,'#fff8ce'); g.addColorStop(.3,'#ffe692'); g.addColorStop(.55,'#ffbc4388'); g.addColorStop(1,'#ff8a0000'); ctx.globalAlpha = alpha; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x,y,halo,0,Math.PI*2); ctx.fill(); };
        for (const p of s.particles) light(p.x,p.y,p.radius,p.alpha*s.sustain);
        for (let i=0;i<12;i++) { const p=root.RelocateCore.borderPoint(s.total/1.6-i*.006); light(p.x,p.y,1.3,(1-i/12)*.55*s.sustain); }
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    on(type, handler) { return this.model.on(type, handler); }
    snapshot() { return this.model.snapshot(); }
    pause(value) { this.cancelDrag(); this.model.pause(value); }
    reset() { this.cancelDrag(); this.closeModal(); this.model.reset(); }
    suspend(value) { this.externalSuspended = !!value; this.model.suspend(value || document.hidden); this.last = performance.now(); this.cancelDrag(); }
    openBuilding() { return this.model.openBuilding(); }
    selectFormation(index) { return this.model.chooseFormation(index); }
    march() { return this.model.march(); }
    configureEntrance(config) { this.model.entrance.configure(config); }
    destroy() { if (this.destroyed) return; this.destroyed = true; cancelAnimationFrame(this.frame); this.abort.abort(); this.resize.disconnect(); this.offNotice(); this.offHud(); this.offPhase(); this.model.destroy(); this.shadow.replaceChildren(); this.images.clear(); }
  }
  root.BattleWorkbench = Object.freeze({ version: '1.1.0', width: 750, height: 1624, labels, mount: (host, options) => new CombatView(host, options) });
})(window);
