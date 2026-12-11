(function () {
  'use strict';
  const $ = id => document.getElementById(id), key = 'battle-workbench-entrance-v1';
  const defaults = JSON.parse(JSON.stringify(window.BattleWorkbenchDefaults)); let entrance = defaults, toastUntil = 0, dirty = false;
  function notice(text) { $('workbenchToast').textContent = text; $('workbenchToast').hidden = false; toastUntil = performance.now() + 3400; }
  try { const saved = localStorage.getItem(key); if (saved) entrance = DesignEntranceCore.validateConfig(JSON.parse(saved)); } catch (_) { notice('已使用工程默认入场参数。'); }
  const demo = BattleWorkbench.mount($('battleMount'), { entrance }); window.combatWorkbench = demo;
  const intro = BattleWorkbench.mount($('entranceMount'), { entrance, entranceOnly:true }); window.entranceWorkbench = intro;
  let view = 'combat'; intro.suspend(true);
  function configureBoth(config) { demo.configureEntrance(config); intro.configureEntrance(config); }
  function changeView(next) {
    view=next; const isIntro=next==='entrance'; demo.suspend(isIntro);intro.suspend(!isIntro);
    $('battleMount').hidden=isIntro;$('entranceMount').hidden=!isIntro;
    document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-selected',b.dataset.view===view));
    document.querySelector('[data-tab=flow]').hidden=isIntro;document.querySelector('[data-tab=entrance]').hidden=!isIntro;
    $('viewTitle').textContent=isIntro?'主界面入场动画':'战斗交互';changeTab(isIntro?'entrance':'flow');
    requestAnimationFrame(()=>{(isIntro?intro:demo).fit();});
  }
  document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>changeView(b.dataset.view));
  const names = { timer: '倒计时', blue: '蓝队', yellow: '黄队', green: '绿队', red: '红队', march: '行军队列', troops: '兵力', minimap: '小地图', chat: '聊天', base: '基地', defense: '城防', heal: '治疗', relocate: '迁城', mail: '邮件' };
  const descriptions = {
    idle: '点击中央建筑查看信息，或按住建筑拖向红色战斗按钮。',
    menu: '两个按钮沿半透明圆环快速滑入。点击红色战斗按钮选择编队。',
    formation: '主界面底部 UI 暂时隐藏。选择前三组编队之一，点击 MARCH OUT。第四组保持锁定。',
    attacking: '蓝色倒计时持续 8 秒，期间播放两次击杀特效。',
    victory: '战斗已结束，Victory 显现后向上渐隐。',
    capturing: '蓝队开始占领，半透明信息框亮起蓝色内发光，进度持续 8 秒。',
    occupied: '积分持续增长。蓝色粒子向上升起，小蓝旗落下后飘动并轻微上下晃动。'
  };
  function changeTab(tab) { document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tab)); document.querySelectorAll('[data-panel]').forEach(p => p.hidden = p.dataset.panel !== tab); }
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => changeTab(b.dataset.tab));
  document.querySelectorAll('[data-phase]').forEach(b => b.onclick = () => { demo.model.previewPhase(b.dataset.phase); });
  $('advance').onclick = () => { const m = demo.model; if (m.phase === 'idle') m.openBuilding(); else if (m.phase === 'menu') m.command('battle'); else if (m.phase === 'formation') m.march(); };
  $('pause').onclick = () => demo.pause(!demo.model.paused);
  $('reset').onclick = () => { demo.reset(); notice('已重播入场与战斗流程'); };
  $('speed').onchange = e => demo.model.speed = Number(e.target.value);
  $('urgent').onclick = () => { demo.model.entrance.skip(); demo.model.hud.elapsed = 38; demo.model.hud.ended = false; demo.model.paused = false; notice('已定位到剩余 10 秒，进度条和数字切换为红色'); };
  $('kill').onclick = () => { if (!demo.model.playKill()) notice('请先继续演示或退出编队界面'); };
  $('relocatePlay').onclick = () => { if (!demo.model.playRelocation()) notice(demo.model.relocateActive ? '迁城特效已在持续播放' : '请等待入场结束，并继续演示'); };
  $('relocateStop').onclick = () => demo.model.stopRelocation();
  $('step').onclick = () => { const was = demo.model.paused; demo.model.paused = false; demo.model.step(.1 / demo.model.speed); demo.model.paused = was; demo.render(); };
  $('fullscreen').onclick = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await $('previewPanel').requestFullscreen(); } catch (_) { notice('当前环境暂不支持全屏，可调整浏览器窗口查看。'); } };
  function populate(config) {
    $('parameterRows').replaceChildren();
    for (const [name, track] of Object.entries(config.tracks)) {
      const row = document.createElement('div'); row.className = 'parameter-row'; row.dataset.track = name;
      row.innerHTML = `<label>${names[name]}</label><input type="number" data-value="start" aria-label="${names[name]}起始帧" min="0" max="600" step="0.1"><input type="number" data-value="duration" aria-label="${names[name]}持续帧" min="1" max="600" step="0.1"><div class="easing-cell"><select data-value="easing" aria-label="${names[name]}缓动"><option value="back">back</option><option value="out">out</option><option value="linear">linear</option><option value="inOut">inOut</option><option value="bezier">bezier</option></select><input class="strength" type="number" data-value="strength" aria-label="${names[name]}回弹强度" min="0" max="3.5" step="0.05"></div><div class="curve" ${track.easing === 'bezier' ? '' : 'hidden'}>${track.curve.map((v, i) => `<input type="number" step="0.01" data-curve="${i}" value="${v}" aria-label="${names[name]}曲线控制点 ${i + 1}">`).join('')}</div>`;
      for (const field of ['start', 'duration', 'easing', 'strength']) row.querySelector(`[data-value=${field}]`).value = track[field];
      row.oninput = () => { dirty = true; $('saveState').textContent = '未保存'; $('saveState').classList.add('dirty'); row.querySelector('.curve').hidden = row.querySelector('[data-value=easing]').value !== 'bezier'; };
      $('parameterRows').append(row);
    }
  }
  function read() {
    const config = { version: 1, fps: 60, tracks: {} };
    document.querySelectorAll('[data-track]').forEach(row => { const t = {}; for (const field of ['start', 'duration', 'strength']) t[field] = Number(row.querySelector(`[data-value=${field}]`).value); t.easing = row.querySelector('[data-value=easing]').value; t.curve = [...row.querySelectorAll('[data-curve]')].map(i => Number(i.value)); config.tracks[row.dataset.track] = t; });
    return DesignEntranceCore.validateConfig(config);
  }
  function apply() { try { const config = read(); configureBoth(config); return config; } catch (error) { notice(error.message); return null; } }
  function saved() { dirty = false; $('saveState').textContent = '已保存'; $('saveState').classList.remove('dirty'); }
  populate(entrance);
  $('saveParameters').onclick = () => { const config = apply(); if (!config) return; try { localStorage.setItem(key, JSON.stringify(config)); saved(); notice('入场参数已保存，下次打开这个工作台仍会保留'); } catch (_) { notice('当前浏览器无法保存本地设置，请导出 JSON 留存。'); } };
  $('resetParameters').onclick = () => { entrance = JSON.parse(JSON.stringify(defaults)); configureBoth(entrance); populate(entrance); try { localStorage.removeItem(key); } catch (_) {} saved(); $('saveState').textContent = '工程默认'; notice('已恢复九个组件从第 35 帧入场的默认参数'); };
  $('introScrub').oninput = e => { if (dirty && !apply()) return; intro.model.seekEntrance(Number(e.target.value) / 1000 * intro.model.entrance.duration); };
  $('introPlay').onclick = () => { if (!apply()) return; intro.model.paused = false; intro.model.entrance.play(); };
  $('introPause').onclick = () => intro.model.entrance.pause();
  $('introReplay').onclick = () => { if (!apply()) return; intro.model.paused = false; intro.model.seekEntrance(0); intro.model.entrance.play(); };
  function download(name, value) { const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  $('exportParameters').onclick = () => { const config = apply(); if (config) download('战斗工作台-入场参数.json', config); };
  $('importParameters').onclick = () => $('parameterFile').click();
  $('parameterFile').onchange = async e => { const file = e.target.files[0]; if (!file) return; try { const config = DesignEntranceCore.validateConfig(JSON.parse(await file.text())); configureBoth(config); populate(config); dirty = true; $('saveState').textContent = '待保存'; $('saveState').classList.add('dirty'); notice('参数已导入，可预览后保存'); } catch (error) { notice(error.message || '参数文件无效'); } e.target.value = ''; };
  $('copyExample').onclick = async () => { try { await navigator.clipboard.writeText(document.querySelector('.integration-card code').textContent); notice('调用示例已复制'); } catch (_) { notice('可以直接选中示例文字复制。'); } };
  Promise.all([demo.ready,intro.ready]).then(() => { $('readyState').classList.add('ready'); $('readyState').lastChild.textContent = '已就绪'; }).catch(error => { $('readyState').textContent = '载入失败'; notice(error.message); });
  const phaseMap = { victory: 'attacking' }; let lastUI = 0;
  function sync(time) {
    if (time - lastUI > 80) {
      lastUI = time; const s = demo.snapshot(), m = demo.model, ready = s.ready && s.entrance.done;
      const title = !s.ready ? '准备战场' : !s.entrance.done ? '界面入场' : s.entrance.mode === 'preview' ? '入场动画预览' : BattleWorkbench.labels[s.phase];
      $('phaseTitle').textContent = title; $('previewState').textContent = s.paused ? '已暂停' : title; $('phaseDescription').textContent = descriptions[s.phase];
      $('pause').textContent = s.paused ? '继续' : '暂停'; $('pause').disabled = !ready; $('step').disabled = !s.paused;
      $('advance').textContent = { idle: '点击建筑', menu: '选择出征编队', formation: 'MARCH OUT · 出征', attacking: '战斗进行中', victory: '正在胜利结算', capturing: '正在建立占领', occupied: '已占领 · 持续累积积分' }[s.phase]; $('advance').disabled = s.locked || !['idle', 'menu', 'formation'].includes(s.phase);
      $('phaseProgress').style.width = (!s.entrance.done ? s.entrance.elapsed / s.entrance.duration : s.phase === 'victory' ? s.phaseTime / m.config.victorySeconds : s.progress) * 100 + '%';
      $('phaseTime').textContent = ['attacking', 'capturing'].includes(s.phase) ? s.remaining.toFixed(1) + ' 秒' : s.phase === 'occupied' ? s.points.toLocaleString('en-US') + ' 积分' : s.phase === 'formation' ? '编队 ' + (s.formation + 1) + ' / 3 · 第四组锁定' : s.phase === 'menu' ? '双按钮 · 0.24 秒滑入' : '750 × 1624';
      $('phaseDetail').textContent = ['attacking', 'victory'].includes(s.phase) ? `击杀 ${s.killCount} / 2` : s.phase === 'capturing' ? '进度走满后开始计分' : s.phase === 'occupied' ? '+10 / 秒' : '入场不消耗回合时间';
      document.querySelectorAll('.phase-list [data-phase]').forEach(b => { const active = b.dataset.phase === (phaseMap[s.phase] || s.phase); b.classList.toggle('current', active); b.setAttribute('aria-current', active ? 'step' : 'false'); });
      const e=intro.snapshot().entrance; $('introFrame').textContent = (e.elapsed * 60).toFixed(1) + ' 帧'; $('introDuration').textContent = '共 ' + (e.duration * 60).toFixed(1) + ' 帧'; if (document.activeElement !== $('introScrub')) $('introScrub').value = e.elapsed / e.duration * 1000; if(view==='entrance') $('previewState').textContent=e.playing?'正在播放入场':e.done?'入场末帧':'预览已停住';
      $('fxState').textContent = s.relocateActive ? '迁城持续播放' : '迁城未播放';
      if (time > toastUntil) $('workbenchToast').hidden = true;
    }
    requestAnimationFrame(sync);
  }
  requestAnimationFrame(sync);
})();
