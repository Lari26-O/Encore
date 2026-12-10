// Audio engine: pitch detection (YIN), microphone input, a small guide synth,
// and offline melody extraction from uploaded/recorded audio.
import { freqToMidi, midiToFreq } from './music.js';

let ctx = null;
let bus = null;

const UA = navigator.userAgent || '';
export const IS_IOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const IS_SAFARI = IS_IOS || (/Safari/.test(UA) && !/Chrome|Chromium|CriOS|FxiOS|Edg|Android/.test(UA));
const IS_ANDROID = /Android/.test(UA);
const IN_APP = /Instagram|FBAN|FBAV|Snapchat|TikTok|musical_ly|Line\/|GSA\//.test(UA);

// Friendly, device-specific instructions for every way the mic can fail.
export function micErrorMessage(e) {
  const name = (e && e.name) || '';
  const howToAllow = IS_IOS
    ? 'On iPhone/iPad: tap <b>aA</b> (or the icon) in the address bar → <b>Website Settings</b> → <b>Microphone: Allow</b>. Also check <b>Settings → Apps → Safari → Microphone</b>.'
    : IS_ANDROID
      ? 'On Android: tap the icon left of the address → <b>Permissions</b> → <b>Microphone: Allow</b>. Also check that Chrome is allowed to use the mic in your phone\'s Settings.'
      : 'Click the lock or mic icon in the address bar and set <b>Microphone</b> to <b>Allow</b>, then reload the page. On a Mac, also check <b>System Settings → Privacy & Security → Microphone</b> for your browser.';
  if (name === 'NoSupport' || IN_APP) {
    return 'This browser can\'t use the microphone. Open Encore in <b>Safari</b> or <b>Chrome</b> instead (not inside Instagram, TikTok or another app).';
  }
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return `Encore isn't allowed to use the microphone. ${howToAllow}`;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was found. Plug in headphones with a mic or use a device with a built-in microphone.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return 'The microphone is busy. Close other apps or tabs using it (FaceTime, Zoom, voice memos...) and try again.';
  }
  return `The microphone couldn't start. ${howToAllow}`;
}

function makeCtx(opts) {
  const AC = window.AudioContext || window.webkitAudioContext;
  try { return opts ? new AC(opts) : new AC(); } catch (e) { return new AC(); }
}

export function getCtx() {
  if (!ctx) ctx = makeCtx();
  // Safari (iPhone/iPad) can leave the context 'suspended' or 'interrupted',
  // e.g. right after the microphone turns on. Anything but 'running' needs a resume.
  if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
  return ctx;
}

// On iPhone/iPad, web audio is muted when the device is in silent mode. Playing a
// (silent) sound through a normal <audio> element switches iOS into "playback"
// mode, which un-mutes web audio too. It loops quietly while the app is open.
let unlockEl = null;
let micStarting = false;
function stopUnlockLoop() { try { if (unlockEl && !unlockEl.paused) unlockEl.pause(); } catch (e) { /* ignore */ } }
function silentWavUrl() {
  const sr = 8000, n = 800; // 0.1 s of silence
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}
// Tell Safari (iOS 17+) what kind of audio the app does. 'play-and-record' keeps
// sound playing in silent mode AND lets the mic work at the same time.
export function setAudioSession(type) {
  try { if (navigator.audioSession && navigator.audioSession.type !== type) navigator.audioSession.type = type; } catch (e) { /* ignore */ }
}
const micLive = () => !!(mic && mic.stream && mic.stream.getAudioTracks().some((t) => t.readyState === 'live'));
function unlockIOSAudio() {
  if (!IS_IOS) return;
  // The silent-loop trick fights with the microphone on iOS (Safari cuts the mic off),
  // so never use it while the mic is on, and not at all where audioSession exists.
  if (navigator.audioSession) { if (!micLive() && navigator.audioSession.type === 'auto') setAudioSession('playback'); return; }
  if (micLive() || micStarting) return;
  try {
    if (!unlockEl) {
      unlockEl = document.createElement('audio');
      unlockEl.setAttribute('playsinline', '');
      unlockEl.setAttribute('x-webkit-airplay', 'deny');
      unlockEl.loop = true;
      unlockEl.preload = 'auto';
      unlockEl.src = silentWavUrl();
    }
    if (unlockEl.paused) { const p = unlockEl.play(); if (p && p.catch) p.catch(() => {}); }
  } catch (e) { /* ignore */ }
}

// iOS only lets audio start from a tap, so unlock/resume on every touch/click.
['pointerdown', 'touchend', 'click', 'keydown'].forEach((ev) => document.addEventListener(ev, () => {
  unlockIOSAudio();
  if (!ctx) ctx = makeCtx(); // create the audio engine during a tap, never later
  if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
}, { passive: true, capture: true }));


let guideVolume = 0.8;
export function setGuideVolume(v) { guideVolume = v; if (bus) bus.gain.value = v; }

function getBus() {
  const c = getCtx();
  if (!bus) {
    bus = c.createGain();
    bus.gain.value = guideVolume;
    bus.connect(c.destination);
  }
  return bus;
}

// Stop everything that is scheduled or playing.
export function stopAll() {
  if (bus) {
    const old = bus;
    bus = null;
    try { old.gain.setTargetAtTime(0, ctx.currentTime, 0.02); } catch (e) { /* ignore */ }
    setTimeout(() => old.disconnect(), 120);
  }
}

// ---------- YIN pitch detection ----------
export function yin(buf, sr, { minF = 70, maxF = 1100, threshold = 0.15, minRms = 0.008, fallback = 0 } = {}) {
  const n = buf.length;
  let rms = 0;
  for (let i = 0; i < n; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / n);
  if (rms < minRms) return { freq: null, rms, clarity: 0 };
  const W = Math.floor(n / 2);
  const tauMin = Math.max(2, Math.floor(sr / maxF));
  const tauMax = Math.min(W - 2, Math.floor(sr / minF));
  const d = new Float32Array(tauMax + 2);
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    let sum = 0;
    for (let i = 0; i < W; i++) {
      const diff = buf[i] - buf[i + tau];
      sum += diff * diff;
    }
    d[tau] = sum;
  }
  d[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    running += d[tau];
    d[tau] = running ? (d[tau] * tau) / running : 1;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (d[t] < threshold) {
      while (t + 1 <= tauMax && d[t + 1] < d[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0 && fallback) {
    // Real voices in real rooms are noisier than test tones: accept the deepest
    // dip if it's still clearly periodic.
    let best = tauMin;
    for (let t = tauMin + 1; t <= tauMax; t++) if (d[t] < d[best]) best = t;
    if (d[best] < fallback) tau = best;
  }
  if (tau < 0) return { freq: null, rms, clarity: 0 };
  const x0 = d[tau - 1], x1 = d[tau], x2 = d[tau + 1];
  const denom = x0 + x2 - 2 * x1;
  const better = denom ? tau + (x0 - x2) / (2 * denom) : tau;
  return { freq: sr / better, rms, clarity: 1 - x1 };
}

// ---------- Microphone ----------
export class Mic {
  constructor() { this.stream = null; this.history = []; }
  get active() { return !!this.stream; }

  get dead() { const f = this.silentFrames || 0; return f > 120 || (this.recoveries > 0 && f > 10) || !!this.needReset; }

  async start() {
    if (this.needReset) {
      // The mic stayed silent: get a fresh mic stream with the browser's default settings.
      this.needReset = null;
      this.stop();
    }
    if (this.stream && this.stream.getAudioTracks().some((t) => t.readyState === 'live')) {
      await this.resume();
      return;
    }
    this.stream = null;
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const err = new Error('Microphone not supported');
      err.name = 'NoSupport';
      throw err;
    }
    micStarting = true;
    stopUnlockLoop();
    setAudioSession('play-and-record');
    getCtx(); // unlock audio during the tap, before the permission prompt
    const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: this.plain ? true : raw });
    } catch (e) {
      // Some devices reject these settings; retry with the browser's defaults.
      if (e && (e.name === 'OverconstrainedError' || e.name === 'ConstraintNotSatisfiedError' || e.name === 'TypeError')) {
        this.plain = true;
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } else throw e;
    } finally {
      micStarting = false;
    }
    this.lastError = '';
    const track = this.stream.getAudioTracks()[0];
    if (track) track.onended = () => { this.ended = (this.ended || 0) + 1; };
    this.recoveries = 0;
    this.silentFrames = 0;
    this.buildGraph();
    await this.resume();
  }

  // Turning the mic on can pause audio on iOS, so make sure it's running again.
  async resume() {
    const c = getCtx();
    if (c.state !== 'running') { try { await c.resume(); } catch (e) { /* ignore */ } }
  }

  buildGraph() {
    const c = getCtx();
    try { this.src && this.src.disconnect(); } catch (e) { /* ignore */ }
    try { this.sink && this.sink.disconnect(); } catch (e) { /* ignore */ }
    this.src = c.createMediaStreamSource(this.stream);
    this.an = c.createAnalyser();
    this.an.fftSize = 2048;
    this.src.connect(this.an);
    // Safari only processes nodes that lead to the speakers, so connect the
    // analyser to a muted gain node (you won't hear yourself).
    this.sink = c.createGain();
    this.sink.gain.value = 0;
    this.an.connect(this.sink).connect(c.destination);
    this.raw = new Float32Array(this.an.fftSize);
    this.bytes = new Uint8Array(this.an.fftSize);
    this.dec = new Float32Array(this.an.fftSize / 2);
  }

  // If the mic delivers pure digital silence, rebuild the audio path. The second
  // attempt also matches the context's sample rate to the mic (fixes some Safari versions).
  recover() {
    this.recoveries = (this.recoveries || 0) + 1;
    this.silentFrames = 0;
    if (this.recoveries > 3) return;
    if (this.recoveries >= 2) {
      // Re-opening the mic mid-take would break timing, so do it on the next start.
      this.needReset = true;
      this.plain = true; // next time, let the browser pick its own mic settings
    }
    this.buildGraph();
    this.resume();
  }

  // Returns { midi (smoothed, or null), freq, rms }
  // Safari can cut the mic off (a call, Siri, another app, the screen locking...).
  // Quietly turn it back on: once allowed, the mic can be re-opened without a tap.
  heal() {
    if (this.healing || !this.stream) return;
    const now = performance.now();
    const tracks = this.stream.getAudioTracks();
    const live = tracks.some((t) => t.readyState === 'live');
    // A track that stays "muted" (interrupted) for 2+ seconds also gets re-opened.
    if (live && tracks.some((t) => t.muted)) { this.mutedSince ||= now; } else this.mutedSince = 0;
    if (live && !(this.mutedSince && now - this.mutedSince > 2000)) return;
    this.mutedSince = 0;
    if (now - (this.lastHeal || 0) < 1500) return;
    this.lastHeal = now;
    this.healing = true;
    this.heals = (this.heals || 0) + 1;
    const old = this.stream;
    this.stream = null;
    old.getTracks().forEach((t) => { try { t.stop(); } catch (e) { /* ignore */ } });
    this.start().catch((e) => { this.lastError = `${e && e.name} ${e && e.message}`; this.stream = old; })
      .finally(() => { this.healing = false; });
  }

  read() {
    if (!this.an) return { midi: null, rms: 0 };
    this.heal();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    if (this.an.getFloatTimeDomainData) this.an.getFloatTimeDomainData(this.raw);
    else {
      this.an.getByteTimeDomainData(this.bytes);
      for (let i = 0; i < this.raw.length; i++) this.raw[i] = (this.bytes[i] - 128) / 128;
    }
    // Detect a dead (all-zero) input, which is what a stalled Safari graph produces.
    let peak = 0;
    for (let i = 0; i < this.raw.length; i += 16) peak = Math.max(peak, Math.abs(this.raw[i]));
    if (peak === 0) { if (++this.silentFrames > 120) this.recover(); } else this.silentFrames = 0;
    for (let i = 0; i < this.dec.length; i++) this.dec[i] = (this.raw[2 * i] + this.raw[2 * i + 1]) * 0.5;
    const r = yin(this.dec, ctx.sampleRate / 2, { minRms: 0.003, threshold: 0.2, fallback: 0.4 });
    const midi = r.freq ? freqToMidi(r.freq) : null;
    this.history.push(midi);
    if (this.history.length > 3) this.history.shift();
    const voiced = this.history.filter((m) => m !== null);
    let smooth = null;
    if (midi !== null && voiced.length >= 1) {
      const sorted = [...voiced].sort((a, b) => a - b);
      smooth = sorted[Math.floor(sorted.length / 2)];
      // follow quick real changes instead of lagging behind a jump
      if (Math.abs(midi - smooth) > 1.5 && voiced.length < 3) smooth = midi;
    }
    return { midi: smooth, rawMidi: midi, freq: r.freq, rms: r.rms, dead: this.dead };
  }

  // Keep the mic open between screens: on iPhone/iPad, stopping and re-opening the
  // mic often results in a silent stream. Only the detector state is reset.
  pause() {
    this.history = [];
    this.silentFrames = 0;
  }

  stop() {
    if (!this.stream) return;
    this.stream.getTracks().forEach((t) => t.stop());
    try { this.src.disconnect(); } catch (e) { /* ignore */ }
    try { this.sink && this.sink.disconnect(); } catch (e) { /* ignore */ }
    this.stream = null;
    this.an = null;
    this.history = [];
    setAudioSession('auto');
  }
}

export const mic = new Mic();
// Release the microphone when the page is closed or the app is left.
window.addEventListener('pagehide', () => mic.stop());

export const audioRunning = () => !!ctx && ctx.state === 'running';

// Start the mic and make sure audio is really running. If the browser still has
// audio paused (Safari does this), ask for one tap, which is what unlocks it.
export async function startMic() {
  await mic.start();
  if (audioRunning()) return;
  try { await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 400))]); } catch (e) { /* ignore */ }
  if (audioRunning()) return;
  await new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'tap-overlay';
    el.innerHTML = '<button class="btn primary lg">Tap to start the mic</button><p>Your browser needs one more tap to turn on sound.</p>';
    el.addEventListener('click', async () => {
      try { await ctx.resume(); } catch (e) { /* ignore */ }
      mic.buildGraph();
      el.remove();
      resolve();
    });
    document.body.appendChild(el);
  });
}

export function audioInfo() {
  const track = mic.stream && mic.stream.getAudioTracks()[0];
  const set = track && track.getSettings ? track.getSettings() : {};
  return {
    browser: navigator.userAgent,
    contextState: ctx ? ctx.state : 'none',
    contextRate: ctx ? ctx.sampleRate : null,
    micRate: set.sampleRate ?? 'unknown',
    echoCancellation: set.echoCancellation ?? 'unknown',
    noiseSuppression: set.noiseSuppression ?? 'unknown',
    autoGainControl: set.autoGainControl ?? 'unknown',
    trackState: track ? `${track.readyState}${track.muted ? ' (muted)' : ''}` : 'none',
    defaultSettings: !!mic.plain,
    repairs: mic.recoveries || 0,
    micCutOff: mic.ended || 0,
    micRestarts: mic.heals || 0,
    audioSession: navigator.audioSession ? navigator.audioSession.type : 'n/a',
    lastError: mic.lastError || 'none',
  };
}

// ---------- Guide synth ----------
export function playNote(midi, when, dur, vol = 0.22) {
  const c = getCtx();
  const out = getBus();
  const t = Math.max(when ?? c.currentTime, c.currentTime);
  const f = midiToFreq(midi);
  const g = c.createGain();
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = Math.min(4000, f * 6);
  const o1 = c.createOscillator();
  o1.type = 'triangle';
  o1.frequency.value = f;
  const o2 = c.createOscillator();
  o2.type = 'sine';
  o2.frequency.value = f * 2;
  const g2 = c.createGain();
  g2.gain.value = 0.25;
  o1.connect(g);
  o2.connect(g2).connect(g);
  g.connect(lp).connect(out);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(vol * 0.55, t + 0.25);
  g.gain.setValueAtTime(vol * 0.55, t + Math.max(0.05, dur));
  g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.15);
  o1.start(t); o2.start(t);
  o1.stop(t + dur + 0.2); o2.stop(t + dur + 0.2);
}

export function playClick(when, accent = false) {
  const c = getCtx();
  const t = Math.max(when, c.currentTime);
  const o = c.createOscillator();
  const g = c.createGain();
  o.frequency.value = accent ? 1600 : 1100;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.25, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
  o.connect(g).connect(getBus());
  o.start(t); o.stop(t + 0.08);
}

export function playChord(midis, when, dur) {
  midis.forEach((m) => playNote(m, when, dur, 0.13));
}

export function playNotes(notes, t0) {
  for (const n of notes) playNote(n.midi, t0 + n.start, n.dur);
}

export function playBuffer(buffer, when, offset = 0, duration) {
  const c = getCtx();
  const src = c.createBufferSource();
  src.buffer = buffer;
  src.connect(getBus());
  if (duration) src.start(when, offset, duration); else src.start(when, offset);
  return src;
}

export async function decodeBlob(blob) {
  const c = getCtx();
  const ab = await blob.arrayBuffer();
  return await new Promise((res, rej) => {
    const p = c.decodeAudioData(ab, res, rej);
    if (p && p.then) p.then(res, rej);
  });
}

// ---------- Offline melody extraction ----------
const ANALYSIS_SR = 11025;

export async function extractContour(buffer, onProgress = () => {}) {
  const len = Math.ceil(buffer.duration * ANALYSIS_SR);
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const off = new OAC(1, len, ANALYSIS_SR);
  const s = off.createBufferSource();
  s.buffer = buffer;
  s.connect(off.destination);
  s.start();
  const rendered = await off.startRendering();
  const data = rendered.getChannelData(0);
  const win = 512, hop = 220;
  const frames = [];
  const frame = new Float32Array(win);
  const total = Math.max(1, Math.floor((data.length - win) / hop));
  for (let k = 0, i = 0; i + win < data.length; i += hop, k++) {
    frame.set(data.subarray(i, i + win));
    const r = yin(frame, ANALYSIS_SR, { minF: 75, maxF: 1000, threshold: 0.12, minRms: 0.01 });
    frames.push({ t: (i + win / 2) / ANALYSIS_SR, midi: r.freq ? freqToMidi(r.freq) : null, rms: r.rms });
    if (k % 400 === 0) {
      onProgress(k / total);
      await new Promise((r2) => setTimeout(r2, 0));
    }
  }
  // Drop quiet frames relative to the loudest part (background noise).
  const peak = Math.max(...frames.map((f) => f.rms), 0.0001);
  for (const f of frames) if (f.rms < peak * 0.08) f.midi = null;
  onProgress(1);
  return frames;
}

// Group a pitch contour into discrete notes [{midi, start, dur}].
export function contourToNotes(frames) {
  const voiced = frames.filter((f) => f.midi !== null);
  if (!voiced.length) return [];
  // Global tuning offset (circular mean of fractional semitones) so recordings
  // that are a bit sharp or flat overall still map onto clean notes.
  let sx = 0, sy = 0;
  for (const f of voiced) {
    const a = 2 * Math.PI * (f.midi - Math.round(f.midi));
    sx += Math.cos(a); sy += Math.sin(a);
  }
  const offset = Math.atan2(sy, sx) / (2 * Math.PI);
  // Median filter (5) on pitch
  const m = frames.map((f, i) => {
    if (f.midi === null) return null;
    const w = [];
    for (let j = i - 2; j <= i + 2; j++) if (frames[j] && frames[j].midi !== null) w.push(frames[j].midi);
    w.sort((a, b) => a - b);
    return w[Math.floor(w.length / 2)];
  });
  const q = m.map((x) => (x === null ? null : Math.round(x - offset)));
  // Runs of identical quantized pitch
  let runs = [];
  for (let i = 0; i < q.length; i++) {
    const last = runs[runs.length - 1];
    if (last && last.q === q[i]) last.end = i;
    else runs.push({ q: q[i], start: i, end: i });
  }
  // Absorb tiny runs (< 3 frames) into the previous voiced run
  const merged = [];
  for (const r of runs) {
    const len = r.end - r.start + 1;
    const prev = merged[merged.length - 1];
    if (prev && len < 3 && r.q !== null && prev.q !== null) { prev.end = r.end; continue; }
    if (prev && len < 3 && r.q === null && prev.q !== null) { prev.end = r.end; continue; }
    if (prev && prev.q === r.q) { prev.end = r.end; continue; }
    merged.push({ ...r });
  }
  const dt = frames.length > 1 ? frames[1].t - frames[0].t : 0.02;
  const notes = [];
  for (const r of merged) {
    if (r.q === null) continue;
    const start = frames[r.start].t - dt / 2;
    const dur = (r.end - r.start + 1) * dt;
    if (dur < 0.09) continue;
    const prev = notes[notes.length - 1];
    if (prev && Math.round(prev.midi - offset) === r.q && start - (prev.start + prev.dur) < 0.07) {
      prev.dur = start + dur - prev.start;
      continue;
    }
    notes.push({ midi: r.q + offset, start, dur });
  }
  return notes;
}

export function splitPhrases(notes, gap = 0.45, maxLen = 9) {
  const phrases = [];
  let cur = [];
  for (const n of notes) {
    const prev = cur[cur.length - 1];
    if (prev && (n.start - (prev.start + prev.dur) > gap || n.start + n.dur - cur[0].start > maxLen)) {
      phrases.push(cur);
      cur = [];
    }
    cur.push(n);
  }
  if (cur.length) phrases.push(cur);
  return phrases.map((p) => {
    const start = p[0].start;
    const end = p[p.length - 1].start + p[p.length - 1].dur;
    return { start, end, notes: p.map((n) => ({ ...n, start: n.start - start })) };
  });
}

// ---------- Recording ----------
export function pickMime() {
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
  for (const t of types) if (window.MediaRecorder && MediaRecorder.isTypeSupported(t)) return t;
  return '';
}

// Records the mic straight into a WAV file. This doesn't depend on the browser's
// MediaRecorder (missing or limited in some Safari versions), and WAV files play
// and decode everywhere.
export class Recorder {
  async start() {
    await startMic();
    const c = getCtx();
    this.rate = c.sampleRate;
    this.chunks = [];
    this.node = c.createScriptProcessor(4096, 1, 1);
    this.node.onaudioprocess = (e) => { this.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
    this.mute = c.createGain();
    this.mute.gain.value = 0;
    mic.src.connect(this.node);
    this.node.connect(this.mute).connect(c.destination);
  }

  stop() {
    if (!this.node) return Promise.resolve(null);
    try { mic.src.disconnect(this.node); } catch (e) { /* ignore */ }
    try { this.node.disconnect(); this.mute.disconnect(); } catch (e) { /* ignore */ }
    this.node.onaudioprocess = null;
    this.node = null;
    const total = this.chunks.reduce((a, c) => a + c.length, 0);
    const data = new Float32Array(total);
    let o = 0;
    for (const c of this.chunks) { data.set(c, o); o += c.length; }
    this.chunks = [];
    return Promise.resolve(encodeWav(data, this.rate));
  }
}

// Mono 16-bit WAV, downsampled by 2 when the rate is high (keeps files small).
export function encodeWav(samples, rate) {
  let s = samples, sr = rate;
  if (rate >= 44100) {
    s = new Float32Array(Math.floor(samples.length / 2));
    for (let i = 0; i < s.length; i++) s[i] = (samples[2 * i] + samples[2 * i + 1]) * 0.5;
    sr = Math.round(rate / 2);
  }
  // normalize quiet recordings so they're easy to hear and analyze
  let peak = 0;
  for (let i = 0; i < s.length; i++) peak = Math.max(peak, Math.abs(s[i]));
  const gain = peak > 0 && peak < 0.5 ? 0.9 / peak : 1;
  const buf = new ArrayBuffer(44 + s.length * 2);
  const v = new DataView(buf);
  const w = (off, str) => { for (let i = 0; i < str.length; i++) v.setUint8(off + i, str.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + s.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, s.length * 2, true);
  for (let i = 0; i < s.length; i++) {
    const x = Math.max(-1, Math.min(1, s[i] * gain));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}
