(function (root) {
  'use strict';
  const Entrance = root.DesignEntranceCore || require('./entrance.js');
  const Hud = root.BattleEngine || require('./hud-model.js').BattleEngine;
  const PHASES = ['idle', 'menu', 'formation', 'attacking', 'victory', 'capturing', 'occupied'];
  const FORMATION_CENTERS = [122.5, 292.5, 461.5, 630.5];
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const smooth = p => { p = clamp(p); return p * p * (3 - 2 * p); };
  const DEFAULT_FLOW = Object.freeze({ battleSeconds: 8, victorySeconds: .65, captureSeconds: 8, pointsPerSecond: 10, initialPoints: 12, killStarts: [.3, 4.1], killSeconds: .7 });
  function validateFlow(value = {}) {
    const config = { ...DEFAULT_FLOW, ...value, killStarts: [...(value.killStarts || DEFAULT_FLOW.killStarts)] };
    for (const key of ['battleSeconds', 'victorySeconds', 'captureSeconds', 'killSeconds'])
      if (!Number.isFinite(config[key]) || config[key] <= 0 || config[key] > 600) throw Error('Invalid duration: ' + key);
    for (const key of ['pointsPerSecond', 'initialPoints'])
      if (!Number.isFinite(config[key]) || config[key] < 0 || config[key] > 100000) throw Error('Invalid points setting');
    if (config.killStarts.length !== 2 || config.killStarts.some((v, i, a) => !Number.isFinite(v) || v < 0 || v + config.killSeconds > config.battleSeconds || (i && v < a[i - 1] + config.killSeconds))) throw Error('Exactly two non-overlapping kill bursts are required');
    return config;
  }
  function actionPose(index, seconds, reduced = false) {
    const center = { x: 354.5, y: 890.5 }, target = { x: index === 0 ? 273.5 : 433.5, y: 1076.5 };
    const dx = target.x - center.x, dy = target.y - center.y, radius = Math.hypot(dx, dy);
    const progress = reduced ? 1 : clamp((seconds - index * .035) / .24);
    const eased = 1 - (1 - progress) ** 3;
    const angle = Math.atan2(dy, dx) + 50.5 / radius * (1 - eased);
    return { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius, opacity: clamp(progress * 3), progress, distance: 50.5 * (1 - eased) };
  }
  class CombatModel {
    constructor(options = {}) {
      this.config = validateFlow(options.flow);
      this.entrance = new Entrance.EntranceTimeline(!!options.reducedMotion, options.entrance || Entrance.defaults());
      this.entrance.suspended = false;
      this.hud = new Hud();
      this.listeners = new Map(); this.events = [];
      this.ready = false; this.paused = false; this.suspended = false; this.speed = 1;
      this.relocateActive = false; this.relocateTime = 0; this.phaseSerial = 0;
      this.reset(false);
    }
    on(name, handler) { if (!this.listeners.has(name)) this.listeners.set(name, new Set()); this.listeners.get(name).add(handler); return () => this.listeners.get(name)?.delete(handler); }
    emit(type, payload = {}) { const event = { ...payload, type }; this.events.push(event); if (this.events.length > 100) this.events.shift(); for (const handler of this.listeners.get(type) || []) handler(event); for (const handler of this.listeners.get('*') || []) handler(event); }
    drain() { return this.events.splice(0); }
    get locked() { return !this.ready || this.paused || this.suspended || !this.entrance.snapshot().done || this.entrance.mode === 'preview'; }
    get points() { return this.phase === 'occupied' ? this.config.initialPoints + Math.floor((this.phaseTime + 1e-8) * this.config.pointsPerSecond) : 0; }
    get urgent() { return this.hud.duration - this.hud.elapsed <= 10; }
    setReady(value = true) { this.ready = value; this.entrance.ready = value; }
    reset(notify = true) {
      this.phase = 'idle'; this.phaseTime = 0; this.formation = 1; this.energy = 120;
      this.formationSwitchTime = 1; this.formationArrowFrom = FORMATION_CENTERS[1]; this.formationDirection = 0;
      this.killCount = 0; this.manualKill = null; this.suppressedKills = new Set(); this.playedKills = new Set();
      this.paused = false; this.liked = false; this.hud.reset(); this.entrance.restart(); this.phaseSerial++;
      if (notify) this.emit('reset');
    }
    transition(phase) { this.phase = phase; this.phaseTime = 0; this.phaseSerial++; this.emit('phasechange', { phase }); }
    openBuilding() { if (this.locked || !['idle', 'menu'].includes(this.phase)) return false; if (this.phase !== 'menu') this.transition('menu'); return true; }
    closeBuilding() { if (this.phase !== 'menu') return false; this.transition('idle'); return true; }
    command(name) {
      if (this.locked || this.phase !== 'menu' || !['battle', 'scout'].includes(name)) return false;
      this.emit('command', { command: name });
      if (name === 'battle') this.transition('formation');
      else this.emit('notice', { text: '侦察完成：科技中心，敌方战力 452,930,964。' });
      return true;
    }
    get formationMotion() {
      const p = clamp(this.formationSwitchTime / .22), ease = 1 - (1 - p) ** 3;
      return { arrowX: this.formationArrowFrom + (FORMATION_CENTERS[this.formation] - this.formationArrowFrom) * ease,
        progress: p, x: this.formationDirection * 12 * Math.sin(Math.PI * p), y: 5 * Math.sin(Math.PI * p), opacity: 1 - .18 * Math.sin(Math.PI * p) };
    }
    chooseFormation(index) {
      if (this.locked || this.phase !== 'formation' || !Number.isInteger(index) || index < 0 || index > 2) return false;
      if (index === this.formation) return true;
      this.formationArrowFrom = this.formationMotion.arrowX; this.formationDirection = Math.sign(index - this.formation);
      this.formation = index; this.formationSwitchTime = 0; this.emit('formationchange', { formation: index }); return true;
    }
    back() { if (this.locked || this.phase !== 'formation') return false; this.transition('menu'); return true; }
    march() {
      if (this.locked || this.phase !== 'formation' || this.formation > 2) return false;
      if (this.energy < 10) { this.emit('notice', { text: '能量不足，请先补充能量。' }); return false; }
      this.energy -= 10; this.killCount = 0; this.playedKills.clear(); this.suppressedKills.clear(); this.manualKill = null;
      this.transition('attacking'); this.emit('march', { formation: this.formation }); return true;
    }
    pause(value = !this.paused) { this.paused = !!value; this.emit('pausechange', { paused: this.paused }); }
    suspend(value) { this.suspended = !!value; }
    playRelocation() { if (this.locked || this.phase === 'formation' || this.relocateActive) return false; this.relocateActive = true; this.relocateTime = 0; this.emit('relocation', { active: true }); return true; }
    stopRelocation() { this.relocateActive = false; this.relocateTime = 0; this.emit('relocation', { active: false }); }
    playKill() {
      if (this.locked || this.phase === 'formation' || this.manualKill !== null) return false;
      this.manualKill = 0;
      if (this.phase === 'attacking') this.config.killStarts.forEach((start, i) => { if (start < this.phaseTime + this.config.killSeconds && start + this.config.killSeconds > this.phaseTime) this.suppressedKills.add(i); });
      this.emit('killpreview'); return true;
    }
    get kill() {
      if (this.manualKill !== null) return { visible: true, progress: this.manualKill / this.config.killSeconds, manual: true };
      if (this.phase === 'attacking') for (let i = 0; i < 2; i++) {
        const age = this.phaseTime - this.config.killStarts[i];
        if (!this.suppressedKills.has(i) && age >= 0 && age < this.config.killSeconds) return { visible: true, progress: age / this.config.killSeconds, index: i };
      }
      return { visible: false, progress: 0 };
    }
    replayEntrance() { this.entrance.restart(); this.emit('entrancechange'); }
    seekEntrance(seconds) { this.entrance.seek(seconds); this.emit('entrancechange'); }
    previewPhase(phase) {
      if (!PHASES.includes(phase)) return false;
      this.entrance.skip(); this.entrance.mode = 'auto'; this.paused = false;
      this.manualKill = null; this.killCount = ['capturing', 'occupied', 'victory'].includes(phase) ? 2 : 0;
      this.playedKills.clear(); this.suppressedKills.clear(); this.transition(phase); return true;
    }
    step(seconds) {
      if (!Number.isFinite(seconds) || seconds <= 0 || !this.ready || this.paused || this.suspended) return;
      const scaled = seconds * this.speed;
      const dt = this.entrance.step(scaled);
      if (dt <= 1e-10 || this.entrance.mode === 'preview') return;
      if (this.phase === 'formation') { this.phaseTime += dt; this.formationSwitchTime += dt; return; }
      this.hud.step(dt);
      for (const event of this.hud.drain()) this.emit('hud', {kind:event.type,text:event.text});
      if (this.relocateActive) this.relocateTime += dt;
      if (this.manualKill !== null) { this.manualKill += dt; if (this.manualKill >= this.config.killSeconds - 1e-9) this.manualKill = null; }
      let left = dt;
      while (left > 1e-9) {
        const duration = this.phase === 'attacking' ? this.config.battleSeconds : this.phase === 'victory' ? this.config.victorySeconds : this.phase === 'capturing' ? this.config.captureSeconds : Infinity;
        const used = Math.min(left, duration - this.phaseTime);
        if (this.phase === 'attacking') this.config.killStarts.forEach((start, i) => {
          if (!this.playedKills.has(i) && this.phaseTime + used >= start - 1e-9) {
            this.playedKills.add(i); this.killCount++;
            if (!this.suppressedKills.has(i)) this.emit('kill', { index: i + 1, count: this.killCount });
          }
        });
        this.phaseTime += used; left -= used;
        if (Number.isFinite(duration) && this.phaseTime >= duration - 1e-9) {
          if (this.phase === 'attacking') this.transition('victory');
          else if (this.phase === 'victory') this.transition('capturing');
          else { this.transition('occupied'); this.emit('occupied', { formation: this.formation, points: this.config.initialPoints }); }
        } else break;
      }
    }
    snapshot() {
      const timed = this.phase === 'attacking' ? this.config.battleSeconds : this.phase === 'capturing' ? this.config.captureSeconds : 0;
      return { phase: this.phase, phaseTime: this.phaseTime, phaseSerial: this.phaseSerial, formation: this.formation, formationMotion: this.formationMotion, energy: this.energy, killCount: this.killCount, kill: this.kill, points: this.points,
        remaining: timed ? Math.max(0, timed - this.phaseTime) : 0, progress: timed ? clamp(this.phaseTime / timed) : ['occupied', 'victory'].includes(this.phase) ? 1 : 0,
        ready: this.ready, paused: this.paused, suspended: this.suspended, locked: this.locked, urgent: this.urgent,
        relocateActive: this.relocateActive, relocateTime: this.relocateTime, entrance: this.entrance.snapshot(), hud: this.hud.snapshot() };
    }
    destroy() { this.listeners.clear(); this.events.length = 0; }
  }
  const api = { CombatModel, DEFAULT_FLOW, PHASES, validateFlow, actionPose, clamp, smooth };
  root.BattleWorkbenchCore = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
