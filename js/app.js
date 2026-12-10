// Encore: app shell, router and pages.
import {
  VOICES, WARMUPS, warmupNotes, SCALES, scaleNotes, KEYS, buildSightMelody, renderStaff,
  timeline, midiName, suggestVoice, MAJOR, FULL_RANGES, renderKeyboard,
} from './music.js';
import {
  getCtx, mic, stopAll, playNote, playChord, playBuffer, decodeBlob, extractContour,
  contourToNotes, splitPhrases, Recorder, setGuideVolume, micErrorMessage, startMic, audioInfo,
} from './audio.js';
import { mountPractice } from './session.js';
import { icon } from './icons.js';
import { loadSettings, saveSettings, loadHistory, clearHistory, streak, idb, uid } from './store.js';

const view = document.getElementById('view');
let cleanup = [];
let settings = loadSettings();
setGuideVolume(settings.guideVolume);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = (html) => { view.innerHTML = html; return (s) => view.querySelector(s); };
const voice = () => VOICES[settings.voice];

function noteOptions(lo, hi, sel) {
  let o = '';
  for (let m = lo; m <= hi; m++) o += `<option value="${m}" ${m === sel ? 'selected' : ''}>${midiName(m)}</option>`;
  return o;
}

function track(ctrl) { cleanup.push(() => ctrl.destroy()); return ctrl; }

// ---------- Router ----------
const routes = [
  [/^welcome$/, welcome],
  [/^$/, home],
  [/^warmups$/, warmups],
  [/^warmup\/(.+)$/, warmupPractice],
  [/^team\/(\d+)$/, teamPractice],
  [/^rec\/(.+)$/, recordingPractice],
  [/^songs$/, songs],
  [/^song\/(.+)$/, songPractice],
  [/^auditions$/, auditions],
  [/^audition\/scales$/, scalesPage],
  [/^audition\/sight$/, sightPage],
  [/^audition\/memory$/, memoryPage],
  [/^audition\/mock$/, mockPage],
  [/^audition\/tips$/, tipsPage],
  [/^tuner$/, tuner],
  [/^miccheck$/, micCheck],
  [/^progress$/, progress],
];

async function route() {
  cleanup.forEach((f) => f());
  cleanup = [];
  stopAll();
  mic.pause();
  settings = loadSettings(); // pick up changes saved by other pages (e.g. Range Finder)
  const path = location.hash.replace(/^#\/?/, '');
  // First visit: start with the welcome / find-your-range flow.
  if (!settings.onboarded && path !== 'welcome') { location.replace('#/welcome'); return; }
  document.body.classList.toggle('onboarding', path === 'welcome');
  const section = path.split('/')[0] || 'home';
  document.querySelectorAll('.nav a').forEach((a) => {
    const target = a.getAttribute('href').replace('#/', '') || 'home';
    const map = { warmup: 'warmups', team: 'warmups', rec: 'warmups', song: 'songs', audition: 'auditions' };
    a.classList.toggle('active', target === (map[section] || section));
  });
  for (const [re, fn] of routes) {
    const m = path.match(re);
    if (m) { window.scrollTo(0, 0); await fn(...m.slice(1)); return; }
  }
  home();
}
window.addEventListener('hashchange', route);

// ---------- Home ----------
function home() {
  const hist = loadHistory();
  const avg = hist.length ? Math.round(hist.slice(-20).reduce((a, b) => a + b.score, 0) / Math.min(20, hist.length)) : null;
  h(`
    <section class="hero">
      <div>
        <p class="eyebrow">Your pocket voice coach</p>
        <h1>Sing better,<br><span class="grad">every single day.</span></h1>
        <p class="lead">Warm up, practice songs you upload, and get ready for All-County and All-State auditions. Encore listens to your pitch live and coaches you as you sing.</p>
        <div class="hero-cta">
          <a class="btn primary lg" href="#/warmup/five-note">${icon('mic')} Start today's warm-up</a>
          <a class="btn lg" href="#/auditions">Audition prep</a>
        </div>
      </div>
      <div class="hero-stats">
        <div class="stat"><b>${streak(hist)}</b><span>day streak</span></div>
        <div class="stat"><b>${hist.length}</b><span>sessions</span></div>
        <div class="stat"><b>${avg ?? '-'}${avg !== null ? '%' : ''}</b><span>avg. accuracy</span></div>
        <div class="stat voice-pill"><span>Voice part</span><b>${voice().label}</b>${settings.range ? `<span>Range ${midiName(settings.range.low)}–${midiName(settings.range.high)}</span>` : ''}<div class="pill-links"><a class="link" href="#/welcome">find my range</a><button class="link" data-open-settings>change</button></div></div>
      </div>
    </section>
    <h2 class="section-title">Today's plan</h2>
    <div class="plan">
      <a class="plan-step" href="#/warmup/hum-135"><span class="num">1</span><div><b>Hum 1-3-5-3-1</b><small>2 min · wake up your voice</small></div></a>
      <a class="plan-step" href="#/warmup/five-note"><span class="num">2</span><div><b>5-Note Scale</b><small>3 min · go up by half steps</small></div></a>
      <a class="plan-step" href="#/audition/sight"><span class="num">3</span><div><b>Sight-singing</b><small>5 min · read a new melody</small></div></a>
      <a class="plan-step" href="#/songs"><span class="num">4</span><div><b>Your song</b><small>10 min · phrase by phrase</small></div></a>
    </div>
    <h2 class="section-title">Explore</h2>
    <div class="grid">
      ${card('#/warmups', 'flame', 'Warm-ups', 'Guided vocal warm-ups plus ones recorded by your team.')}
      ${card('#/songs', 'music', 'Songs', 'Upload a song, see the melody, and sing it phrase by phrase.')}
      ${card('#/auditions', 'award', 'All-County & All-State', 'Scales, sight-singing, tonal memory and mock auditions.')}
      ${card('#/tuner', 'gauge', 'Tuner & Range', 'See your exact pitch and find your vocal range.')}
      ${card('#/progress', 'chart', 'Progress', 'Track scores, streaks and personal bests.')}
    </div>`);
}

function card(href, ic, title, text) {
  return `<a class="card" href="${href}"><div class="card-icon">${icon(ic)}</div><h3>${title}</h3><p>${text}</p></a>`;
}

// ---------- Warm-ups ----------
async function warmups() {
  const $ = h(`
    <div class="page-head"><h1>Warm-ups</h1><p>Hear it, then it's <b>your turn</b>. Each warm-up moves up by half steps, just like in choir.</p></div>
    <h2 class="section-title">Guided warm-ups</h2>
    <div class="grid">${WARMUPS.map((w) => `<a class="card" href="#/warmup/${w.id}"><div class="card-icon">${icon('wave')}</div><h3>${w.title}</h3><p>${w.tag}</p></a>`).join('')}</div>
    <h2 class="section-title">Team warm-ups <small>recorded by the Encore team</small></h2>
    <div id="team" class="grid"><p class="muted">Loading...</p></div>
    <h2 class="section-title">My recordings</h2>
    <p class="muted">Record your own warm-up (or one from your choir director). Encore figures out the notes so you can practice it with <b>Your Turn</b>.</p>
    <div class="row"><button class="btn primary" id="rec-btn">${icon('record')} Record a warm-up</button></div>
    <div id="mine" class="list"></div>
    <div id="rec-panel"></div>`);

  // Team warm-ups from warmups/manifest.json
  try {
    const res = await fetch('warmups/manifest.json', { cache: 'no-cache' });
    const list = (await res.json()).warmups || [];
    $('#team').innerHTML = list.length
      ? list.map((w, i) => `<a class="card" href="#/team/${i}"><div class="card-icon">${icon('mic')}</div><h3>${esc(w.title)}</h3><p>${esc(w.description || '')}${w.by ? `<br><small>by ${esc(w.by)}</small>` : ''}</p></a>`).join('')
      : '<p class="muted">No team warm-ups yet. Record one below, download it, and add it to the <code>warmups/</code> folder on GitHub (instructions in <code>warmups/README.md</code>).</p>';
  } catch (e) {
    $('#team').innerHTML = '<p class="muted">Couldn\'t load team warm-ups.</p>';
  }

  const renderMine = async () => {
    const recs = (await idb.all('recordings')).sort((a, b) => b.created - a.created);
    $('#mine').innerHTML = recs.length ? recs.map((r) => `
      <div class="list-item">
        <div><b>${esc(r.title)}</b><small>${r.notes.length} notes · ${new Date(r.created).toLocaleDateString()}</small></div>
        <div class="row">
          <a class="btn sm primary" href="#/rec/${r.id}">${icon('mic')} Practice</a>
          <button class="btn sm" data-dl="${r.id}">${icon('download')} Download</button>
          <button class="btn sm ghost" data-del="${r.id}" aria-label="Delete">${icon('trash')}</button>
        </div>
      </div>`).join('') : '<p class="muted">No recordings yet.</p>';
    $('#mine').querySelectorAll('[data-dl]').forEach((b) => b.onclick = async () => {
      const r = await idb.get('recordings', b.dataset.dl);
      download(r.blob, `${r.title.replace(/[^\w-]+/g, '_')}.${extFor(r.blob.type)}`);
    });
    $('#mine').querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
      if (confirm('Delete this recording?')) { await idb.del('recordings', b.dataset.del); renderMine(); }
    });
  };
  renderMine();

  $('#rec-btn').onclick = () => openRecorder($('#rec-panel'), async (title, blob) => {
    const buf = await decodeBlob(blob);
    const notes = contourToNotes(await extractContour(buf));
    await idb.put('recordings', { id: uid(), title, blob, notes, created: Date.now() });
    renderMine();
  });
}

function openRecorder(panel, onSave) {
  panel.innerHTML = `
    <div class="modal-card inline">
      <h3>Record a warm-up</h3>
      <p class="muted">Sing clearly, one note at a time, ideally in a quiet room. Keep it under 30 seconds.</p>
      <input class="input" id="rt" placeholder="Name it, e.g. 'Sirens on oo'" maxlength="60">
      <div class="row"><button class="btn primary" id="rgo">${icon('record')} Start recording</button><span id="rtime" class="muted"></span></div>
      <audio id="rprev" controls hidden></audio>
      <div class="row"><button class="btn primary" id="rsave" hidden>Save</button><button class="btn ghost" id="rcancel">Cancel</button></div>
    </div>`;
  const q = (s) => panel.querySelector(s);
  let rec = null, blob = null, timer = 0;
  q('#rgo').onclick = async () => {
    if (!rec) {
      rec = new Recorder();
      try { await rec.start(); } catch (e) { q('#rtime').innerHTML = `<span class="warn">${micErrorMessage(e)}</span>`; rec = null; return; }
      const t0 = Date.now();
      timer = setInterval(() => { q('#rtime').textContent = `${((Date.now() - t0) / 1000).toFixed(0)}s`; }, 250);
      q('#rgo').innerHTML = `${icon('stop')} Stop`;
    } else {
      clearInterval(timer);
      blob = await rec.stop();
      rec = null;
      mic.pause();
      q('#rgo').innerHTML = `${icon('record')} Record again`;
      q('#rprev').src = URL.createObjectURL(blob);
      q('#rprev').hidden = false;
      q('#rsave').hidden = false;
    }
  };
  q('#rsave').onclick = async () => {
    q('#rsave').disabled = true;
    q('#rsave').textContent = 'Analyzing notes...';
    try { await onSave(q('#rt').value.trim() || 'My warm-up', blob); panel.innerHTML = ''; }
    catch (e) { alert('Could not analyze that recording.'); q('#rsave').disabled = false; q('#rsave').textContent = 'Save'; }
  };
  q('#rcancel').onclick = () => { clearInterval(timer); if (rec) rec.stop(); mic.pause(); panel.innerHTML = ''; };
  cleanup.push(() => clearInterval(timer));
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
}
const extFor = (t) => (t.includes('wav') ? 'wav' : t.includes('mp4') ? 'm4a' : t.includes('ogg') ? 'ogg' : t.includes('mpeg') ? 'mp3' : 'webm');

function warmupPractice(id) {
  const w = WARMUPS.find((x) => x.id === id);
  if (!w) return warmups();
  const v = voice();
  let start = v.start;
  const $ = h(`
    <a class="back" href="#/warmups">← Warm-ups</a>
    <div class="page-head"><h1>${w.title}</h1><p>${w.tag}</p></div>
    <div class="tip">${icon('bulb')}<span>${w.tip}</span></div>
    <div class="row key-row">
      <button class="btn sm" id="down">↓ Half step</button>
      <span class="key-label">Starting on <b id="startn"></b></span>
      <button class="btn sm" id="up">↑ Half step</button>
    </div>
    <div id="pp"></div>`);
  const ctrl = track(mountPractice($('#pp'), { notes: warmupNotes(w, start), bpm: w.bpm, title: w.title, mode: 'warmup' }));
  const update = () => { $('#startn').textContent = midiName(start); ctrl.setNotes(warmupNotes(w, start)); };
  $('#startn').textContent = midiName(start);
  $('#up').onclick = () => { if (start < v.high - Math.max(...w.pattern)) { start++; update(); } };
  $('#down').onclick = () => { if (start > v.low - 2) { start--; update(); } };
}

const teamCache = new Map();
async function practiceFromAudio(backHref, backLabel, title, desc, getBuffer, presetNotes, mode) {
  const $ = h(`
    <a class="back" href="${backHref}">← ${backLabel}</a>
    <div class="page-head"><h1>${esc(title)}</h1><p>${esc(desc || '')}</p></div>
    <div id="pp"><div class="loading">Loading and finding the notes...</div></div>`);
  let buffer, notes;
  try {
    buffer = await getBuffer();
    notes = presetNotes || contourToNotes(await extractContour(buffer));
  } catch (e) {
    $('#pp').innerHTML = '<p class="warn">Couldn\'t load this audio.</p>';
    return;
  }
  if (!notes.length) { $('#pp').innerHTML = '<p class="warn">I couldn\'t find clear notes in this recording. Try a cleaner recording of a single voice.</p>'; return; }
  const offset = Math.max(0, notes[0].start - 0.1);
  const rel = notes.map((n) => ({ ...n, start: n.start - offset }));
  track(mountPractice($('#pp'), {
    notes: rel, title, mode,
    listen: async (t0) => { playBuffer(buffer, t0, offset); return buffer.duration - offset; },
  }));
}

async function teamPractice(i) {
  const res = await fetch('warmups/manifest.json', { cache: 'no-cache' });
  const w = ((await res.json()).warmups || [])[+i];
  if (!w) return warmups();
  await practiceFromAudio('#/warmups', 'Warm-ups', w.title, w.description, async () => {
    if (!teamCache.has(w.file)) {
      const r = await fetch(`warmups/${w.file}`);
      teamCache.set(w.file, await decodeBlob(await r.blob()));
    }
    return teamCache.get(w.file);
  }, null, 'warmup');
}

async function recordingPractice(id) {
  const r = await idb.get('recordings', id);
  if (!r) return warmups();
  await practiceFromAudio('#/warmups', 'Warm-ups', r.title, 'Your recording', () => decodeBlob(r.blob), r.notes, 'warmup');
}

// ---------- Songs ----------
async function songs() {
  const $ = h(`
    <div class="page-head"><h1>Songs</h1><p>Upload a song and Encore maps out the melody so you can learn it phrase by phrase.</p></div>
    <label class="upload">
      <input type="file" accept="audio/*" id="file" hidden>
      <div class="upload-icon">${icon('upload')}</div>
      <b>Upload a song</b>
      <span>MP3, M4A, WAV... Works best with an <b>a cappella</b> or <b>vocal-only</b> recording, like a part-learning track from your choir director.</span>
    </label>
    <div id="prog"></div>
    <div id="list" class="list"></div>`);
  const render = async () => {
    const all = (await idb.all('songs')).sort((a, b) => b.created - a.created);
    $('#list').innerHTML = all.length ? all.map((s) => `
      <div class="list-item">
        <div><b>${esc(s.title)}</b><small>${fmtTime(s.duration)} · ${s.notes.length} notes</small></div>
        <div class="row"><a class="btn sm primary" href="#/song/${s.id}">${icon('mic')} Practice</a><button class="btn sm ghost" data-del="${s.id}" aria-label="Delete">${icon('trash')}</button></div>
      </div>`).join('') : '<p class="muted">No songs yet. Upload your audition piece or a choir part to get started.</p>';
    $('#list').querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
      if (confirm('Delete this song?')) { await idb.del('songs', b.dataset.del); render(); }
    });
  };
  render();
  $('#file').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const prog = $('#prog');
    prog.innerHTML = `<div class="progress"><div class="bar"></div></div><p class="muted">Finding the melody in <b>${esc(file.name)}</b>...</p>`;
    try {
      const buf = await decodeBlob(file);
      if (buf.duration > 600) throw new Error('Song is longer than 10 minutes.');
      const contour = await extractContour(buf, (p) => { const b = prog.querySelector('.bar'); if (b) b.style.width = `${Math.round(p * 100)}%`; });
      const notes = contourToNotes(contour);
      if (!notes.length) throw new Error('No clear melody found.');
      const id = uid();
      await idb.put('songs', { id, title: file.name.replace(/\.[^.]+$/, ''), blob: file, notes, duration: buf.duration, created: Date.now() });
      prog.innerHTML = '';
      location.hash = `#/song/${id}`;
    } catch (err) {
      prog.innerHTML = `<p class="warn">Couldn't use that file: ${esc(err.message || 'unsupported format')}</p>`;
    }
  };
}

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function songPractice(id) {
  const song = await idb.get('songs', id);
  if (!song) return songs();
  const $ = h(`
    <a class="back" href="#/songs">← Songs</a>
    <div class="page-head"><h1>${esc(song.title)}</h1><p>${fmtTime(song.duration)} · ${song.notes.length} notes found</p></div>
    <div class="tabs"><button class="tab active" data-m="phrase">Phrase by phrase</button><button class="tab" data-m="full">Whole song</button></div>
    <div id="opts"></div>
    <div id="pp"><div class="loading">Loading...</div></div>`);
  const buffer = await decodeBlob(song.blob);
  const phrases = splitPhrases(song.notes);
  let mode = 'phrase', idx = 0, ctrl = null;
  const mount = () => {
    if (ctrl) ctrl.destroy();
    if (mode === 'phrase') {
      const p = phrases[idx];
      $('#opts').innerHTML = `
        <div class="row key-row">
          <button class="btn sm" id="prev" ${idx === 0 ? 'disabled' : ''}>← Prev</button>
          <span class="key-label">Phrase <b>${idx + 1}</b> of ${phrases.length} · ${fmtTime(p.start)}</span>
          <button class="btn sm" id="next" ${idx === phrases.length - 1 ? 'disabled' : ''}>Next →</button>
        </div>`;
      $('#prev').onclick = () => { idx--; mount(); };
      $('#next').onclick = () => { idx++; mount(); };
      ctrl = mountPractice($('#pp'), {
        notes: p.notes, title: `${song.title} (phrase ${idx + 1})`, mode: 'song',
        listen: async (t0) => { playBuffer(buffer, t0, Math.max(0, p.start - 0.05), p.end - p.start + 0.3); return p.end - p.start; },
      });
    } else {
      $('#opts').innerHTML = `
        <div class="row"><label class="check"><input type="checkbox" id="along" checked> Play the track while I sing</label>
        <span class="muted hint">${icon('headphones')} Use headphones so the mic only hears you.</span></div>`;
      const opts = {
        notes: song.notes, title: song.title, mode: 'song', cue: false,
        listen: async (t0) => { playBuffer(buffer, t0, 0); return buffer.duration; },
        playAlong: { buffer, offset: 0 },
        duration: () => buffer.duration,
      };
      ctrl = mountPractice($('#pp'), opts);
      $('#along').onchange = (e) => ctrl.setOption('playAlong', e.target.checked ? { buffer, offset: 0 } : null);
    }
  };
  $('.tabs').querySelectorAll('.tab').forEach((t) => t.onclick = () => {
    $('.tabs').querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
    mode = t.dataset.m;
    mount();
  });
  mount();
  cleanup.push(() => ctrl && ctrl.destroy());
}

// ---------- Auditions ----------
function auditions() {
  h(`
    <div class="page-head"><h1>All-County & All-State Prep</h1>
    <p>Most choral auditions test the same core skills: <b>scales</b>, <b>sight-singing</b>, <b>tonal memory</b>, and a <b>prepared piece</b>. Practice each one here.</p></div>
    <div class="grid">
      ${card('#/audition/scales', 'stairs', 'Scales', 'Major, minor, chromatic and arpeggios at audition tempo, scored note by note.')}
      ${card('#/audition/sight', 'eye', 'Sight-Singing', 'A brand-new melody every time. You only get the key and starting pitch, like the real thing.')}
      ${card('#/audition/memory', 'ear', 'Tonal Memory', 'Hear a short pattern once and sing it back.')}
      ${card('#/audition/mock', 'star', 'Mock Audition', 'Sing your prepared piece start to finish. Get a score, coach notes and a recording.')}
      ${card('#/audition/tips', 'list', 'Audition Checklist', 'What to expect, how to prepare, and audition-day tips.')}
    </div>`);
}

function scalesPage() {
  const v = voice();
  let type = 'major', start = v.start, bpm = 80;
  const $ = h(`
    <a class="back" href="#/auditions">← Audition prep</a>
    <div class="page-head"><h1>Scales</h1><p>Sing up and down on solfège, a neutral vowel, or numbers. Steady tempo matters as much as pitch.</p></div>
    <div class="form-row">
      <label>Scale<select id="type">${Object.entries(SCALES).map(([k, s]) => `<option value="${k}">${s.label}</option>`).join('')}</select></label>
      <label>Start on<select id="start">${noteOptions(v.low - 3, v.high - 12, start)}</select></label>
      <label>Tempo <span id="bpmv">${bpm}</span> BPM<input type="range" id="bpm" min="50" max="140" step="2" value="${bpm}"></label>
    </div>
    <div id="pp"></div>`);
  const make = () => scaleNotes(type, start, bpm).map((n, i) => ({ ...n, label: SCALES[type].solfege ? ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Ti', 'Do', 'Ti', 'La', 'Sol', 'Fa', 'Mi', 'Re', 'Do'][i] : null }));
  const opts = { notes: make(), bpm, title: 'Scales', mode: 'audition' };
  const ctrl = track(mountPractice($('#pp'), opts));
  const update = () => { opts.bpm = bpm; opts.title = SCALES[type].label; ctrl.setNotes(make()); };
  $('#type').onchange = (e) => { type = e.target.value; update(); };
  $('#start').onchange = (e) => { start = +e.target.value; update(); };
  $('#bpm').oninput = (e) => { bpm = +e.target.value; $('#bpmv').textContent = bpm; };
  $('#bpm').onchange = update;
}

function sightPage() {
  let level = 'easy', keyName = 'random', mel = null, prepTimer = 0;
  const $ = h(`
    <a class="back" href="#/auditions">← Audition prep</a>
    <div class="page-head"><h1>Sight-Singing</h1><p>Study the melody, hear the tonic chord and starting pitch, then sing. The pitch guide stays hidden until you finish, just like a real audition.</p></div>
    <div class="form-row">
      <label>Level<select id="level"><option value="easy">Easy (steps, 2 bars)</option><option value="medium">Medium (skips, 3 bars)</option><option value="hard">Hard (leaps, 4 bars)</option></select></label>
      <label>Key<select id="key"><option value="random">Random</option>${Object.keys(KEYS).map((k) => `<option>${k}</option>`).join('')}</select></label>
      <label>Tempo<select id="bpm"><option>60</option><option selected>72</option><option>90</option></select></label>
      <button class="btn" id="new">${icon('shuffle')} New melody</button>
    </div>
    <div class="staff-card"><div class="staff-head"><span id="keyinfo"></span><button class="btn sm" id="prep">${icon('timer')} 30s study timer</button></div><div id="staff"></div></div>
    <label class="check"><input type="checkbox" id="guide"> Show pitch guide while singing (easier)</label>
    <div id="pp"></div>
    <div class="row"><button class="btn ghost" id="hear">${icon('repeat')} Hear the correct melody</button></div>`);
  let ctrl;
  const bpm = () => +$('#bpm').value;
  const draw = (results = null, active = -1) => { $('#staff').innerHTML = renderStaff(mel, results, active); };
  const gen = () => {
    const k = keyName === 'random' ? Object.keys(KEYS)[Math.floor(Math.random() * Object.keys(KEYS).length)] : keyName;
    mel = buildSightMelody(level, k, settings.voice);
    $('#keyinfo').innerHTML = `Key of <b>${k} major</b> · starts on <b>${mel.notes[0].solfege}</b> (${midiName(mel.notes[0].midi)})`;
    draw();
    const notes = timeline(mel.notes.map((n) => ({ midi: n.midi, beats: n.beats })), bpm());
    if (!ctrl) {
      ctrl = track(mountPractice($('#pp'), {
        notes, bpm: bpm(), hideTargets: !$('#guide').checked, listenLabel: 'Tonic chord + start note', title: 'Sight-singing', mode: 'audition',
        listen: async (t0) => {
          const t = mel.tonic;
          playChord([t, t + 4, t + 7], t0, 1.2);
          playNote(t, t0 + 1.5, 0.8);
          playNote(mel.notes[0].midi, t0 + 2.5, 1.2);
          return 3.7;
        },
        onTick: (t, ns) => { const i = ns.findIndex((n) => t >= n.start && t <= n.start + n.dur); if (i !== lastActive) { lastActive = i; draw(null, i); } },
        onResult: (r) => draw(r.perNote),
      }));
    } else {
      ctrl.setOption('bpm', bpm());
      ctrl.setNotes(notes);
    }
  };
  let lastActive = -1;
  $('#level').onchange = (e) => { level = e.target.value; gen(); };
  $('#key').onchange = (e) => { keyName = e.target.value; gen(); };
  $('#bpm').onchange = gen;
  $('#new').onclick = gen;
  $('#guide').onchange = (e) => ctrl.setOption('hideTargets', !e.target.checked);
  $('#hear').onclick = () => {
    stopAll();
    const c = getCtx();
    ctrl.notes.forEach((n) => playNote(n.midi, c.currentTime + 0.1 + n.start, n.dur));
  };
  $('#prep').onclick = () => {
    clearInterval(prepTimer);
    let s = 30;
    $('#prep').innerHTML = `${icon('timer')} ${s}s`;
    prepTimer = setInterval(() => {
      s--;
      $('#prep').innerHTML = s > 0 ? `${icon('timer')} ${s}s` : `${icon('check')} Time to sing!`;
      if (s <= 0) clearInterval(prepTimer);
    }, 1000);
  };
  cleanup.push(() => clearInterval(prepTimer));
  gen();
}

function memoryPage() {
  let len = 4;
  const $ = h(`
    <a class="back" href="#/auditions">← Audition prep</a>
    <div class="page-head"><h1>Tonal Memory</h1><p>Listen to the pattern once, then sing it back. Notes stay hidden until you finish. Score 80% or more and the pattern gets longer.</p></div>
    <div class="row key-row"><span class="key-label">Pattern length: <b id="len">${len}</b> notes</span><button class="btn sm" id="new">${icon('shuffle')} New pattern</button></div>
    <div id="pp"></div>`);
  const make = () => {
    const v = voice();
    const tonic = v.start + 2;
    const degs = [0];
    while (degs.length < len) {
      const cur = degs[degs.length - 1];
      const opts = [-2, -1, 1, 2, 3, -3].map((s) => cur + s).filter((d) => d >= -1 && d <= 5);
      degs.push(opts[Math.floor(Math.random() * opts.length)]);
    }
    const semi = (d) => 12 * Math.floor(d / 7) + MAJOR[((d % 7) + 7) % 7];
    return timeline(degs.map((d) => ({ midi: tonic + semi(d), beats: 1 })), 84);
  };
  const ctrl = track(mountPractice($('#pp'), {
    notes: make(), bpm: 84, hideTargets: true, title: 'Tonal memory', mode: 'audition', cue: false,
    onResult: (r) => {
      if (r.score >= 80 && len < 9) { len++; $('#len').textContent = len; }
    },
  }));
  $('#new').onclick = () => { ctrl.setNotes(make()); $('#len').textContent = len; };
}

async function mockPage() {
  const all = (await idb.all('songs')).sort((a, b) => b.created - a.created);
  const $ = h(`
    <a class="back" href="#/auditions">← Audition prep</a>
    <div class="page-head"><h1>Mock Audition</h1><p>Sing your prepared piece all the way through, like you would in the audition room. You'll get a score, coach notes and a recording of your take.</p></div>
    ${all.length ? `
      <div class="form-row">
        <label>Piece<select id="song">${all.map((s) => `<option value="${s.id}">${esc(s.title)}</option>`).join('')}</select></label>
        <label class="check"><input type="checkbox" id="along"> Play the track (practice mode)</label>
      </div>
      <p class="muted">Real auditions are usually a cappella or with piano. Leave the track off to simulate that. If the track is on, wear headphones.</p>
      <div id="pp"></div>`
    : '<div class="empty"><p>Upload your audition piece in <a href="#/songs">Songs</a> first. A vocal-only or a cappella recording works best.</p></div>'}`);
  if (!all.length) return;
  let ctrl = null;
  const load = async () => {
    if (ctrl) ctrl.destroy();
    const song = all.find((s) => s.id === $('#song').value);
    const buffer = await decodeBlob(song.blob);
    const offset = Math.max(0, song.notes[0].start - 0.2);
    const notes = song.notes.map((n) => ({ ...n, start: n.start - offset }));
    ctrl = mountPractice($('#pp'), {
      notes, title: `Mock audition: ${song.title}`, mode: 'audition', record: true, cue: true,
      listen: async (t0) => { playBuffer(buffer, t0, offset); return buffer.duration - offset; },
      playAlong: $('#along').checked ? { buffer, offset } : null,
    });
    $('#along').onchange = (e) => ctrl.setOption('playAlong', e.target.checked ? { buffer, offset } : null);
  };
  $('#song').onchange = load;
  cleanup.push(() => ctrl && ctrl.destroy());
  load();
}

function tipsPage() {
  h(`
    <a class="back" href="#/auditions">← Audition prep</a>
    <div class="page-head"><h1>Audition Checklist</h1><p>Requirements differ by state, county and year. Always check the official requirements from your music teacher or your state's music education association.</p></div>
    <div class="prose">
      <h3>What's usually on the audition</h3>
      <ul>
        <li><b>Scales:</b> often a major scale, sometimes chromatic or minor, sung on solfège, numbers or a neutral vowel.</li>
        <li><b>Sight-singing:</b> a short melody you've never seen. You usually get the tonic chord and starting pitch, plus some time to study it.</li>
        <li><b>Tonal memory:</b> the judge plays a short pattern and you sing it back.</li>
        <li><b>Prepared piece:</b> an assigned piece or excerpt, sung with piano or a cappella.</li>
      </ul>
      <h3>4 weeks out</h3>
      <ul>
        <li>Upload your piece in <a href="#/songs">Songs</a> and learn it phrase by phrase until every phrase scores 80% or higher.</li>
        <li>Do <a href="#/audition/sight">sight-singing</a> every day. Small daily reps beat one long session.</li>
      </ul>
      <h3>1 week out</h3>
      <ul>
        <li>Run a <a href="#/audition/mock">mock audition</a> with the track <b>off</b>. Listen back to your recording.</li>
        <li>Practice scales at different starting pitches, since the judge might give you any key.</li>
      </ul>
      <h3>Audition day</h3>
      <ul>
        <li>Warm up gently: <a href="#/warmup/hum-135">humming</a>, then <a href="#/warmup/five-note">5-note scales</a>.</li>
        <li>Drink water, stand tall, breathe low, and smile at the judges. Confidence counts.</li>
        <li>Made a mistake? Keep going. Judges care about recovery.</li>
      </ul>
    </div>`);
}


// ---------- Welcome: find your vocal range ----------
function welcome() {
  const st = { low: null, high: null };
  let raf = 0;
  const stopLoop = () => cancelAnimationFrame(raf);
  cleanup.push(stopLoop);
  const $ = h('<div class="welcome"><div id="wz"></div></div>');
  const wz = $('#wz');
  const steps = (n) => `<div class="steps" aria-label="Step ${n} of 3">${[1, 2, 3].map((i) => `<span class="${i <= n ? 'on' : ''}"></span>`).join('')}</div>`;

  function intro() {
    stopLoop();
    mic.pause();
    wz.innerHTML = `
      <div class="welcome-card">
        <div class="welcome-mark">${icon('mic')}</div>
        <p class="eyebrow">Welcome to Encore</p>
        <h1>Hey! Let's find <span class="grad">your vocal range.</span></h1>
        <p class="lead">It takes about a minute. Sing your lowest note and your highest note, and Encore will show you your range and the voice part that fits you best. After that, every warm-up and exercise is set up for your voice.</p>
        <div class="kb-wrap">${renderKeyboard({ from: 41, to: 79 })}</div>
        <ul class="welcome-list">
          <li><span>1</span>Find a quiet spot</li>
          <li><span>2</span>Allow the microphone when asked</li>
          <li><span>3</span>Sing on a relaxed "ah", no straining</li>
        </ul>
        <div class="row center"><button class="btn primary lg" id="go">${icon('mic')} Find my range</button></div>
        <button class="link subtle" id="skip">I already know my voice part</button>
      </div>`;
    wz.querySelector('#go').onclick = () => capture('low');
    wz.querySelector('#skip').onclick = pickPart;
  }

  function pickPart() {
    stopLoop();
    mic.pause();
    wz.innerHTML = `
      <div class="welcome-card">
        <p class="eyebrow">Choose your voice part</p>
        <h1>What do you sing?</h1>
        <p class="lead">You can change this any time in Settings.</p>
        <div class="part-grid">${Object.entries(VOICES).map(([k, v]) => `
          <button class="part-option" data-p="${k}"><b>${v.label}</b><span>${midiName(FULL_RANGES[k].low)}–${midiName(FULL_RANGES[k].high)}</span></button>`).join('')}
        </div>
        <button class="link subtle" id="back">← Find my range instead</button>
      </div>`;
    wz.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => finish(b.dataset.p));
    wz.querySelector('#back').onclick = intro;
  }

  async function capture(which) {
    stopLoop();
    const low = which === 'low';
    wz.innerHTML = `
      <div class="welcome-card">
        ${steps(low ? 1 : 2)}
        <p class="eyebrow">${low ? 'Step 1 · Low notes' : 'Step 2 · High notes'}</p>
        <h1>${low ? 'Sing your <span class="grad">lowest</span> comfortable note' : 'Now your <span class="grad">highest</span> comfortable note'}</h1>
        <p class="lead">${low
          ? 'Sing "ah" and slowly slide down. When it starts to feel hard, come back up a little and hold the lowest note that still feels easy.'
          : 'Sing "ah" and slowly slide up. Stop before it hurts or cracks, and hold the highest note that still feels free. Head voice and falsetto count!'}</p>
        <div class="capture">
          <div class="cap-note" id="note">--</div>
          <div class="hold"><div class="hold-bar" id="hold"></div></div>
          <div class="cap-sub" id="sub">Start singing...</div>
          <div class="mic-level"><span>Mic</span><div class="level static"><div class="level-bar" id="lvl"></div></div></div>
        </div>
        <div class="kb-wrap" id="kb">${renderKeyboard({ from: 36, to: 84 })}</div>
        <div class="cap-best">Your ${low ? 'lowest' : 'highest'} note: <b id="best">--</b></div>
        <div class="row center">
          <button class="btn ghost" id="back">← Back</button>
          <button class="btn" id="reset">Start over</button>
          <button class="btn primary lg" id="next" disabled>That's my ${low ? 'lowest' : 'highest'} →</button>
        </div>
      </div>`;
    const q = (sel) => wz.querySelector(sel);
    q('#back').onclick = () => (low ? intro() : capture('low'));
    let best = null;
    let hold = { ref: null, since: 0 };
    let lastKey;
    q('#reset').onclick = () => { best = null; q('#best').textContent = '--'; q('#next').disabled = true; lastKey = undefined; };
    q('#next').onclick = () => {
      if (low) { st.low = best; capture('high'); } else { st.high = best; results(); }
    };
    try { await startMic(); } catch (e) {
      q('#sub').innerHTML = `<span class="warn">${micErrorMessage(e)} Then press Back and try again, or pick your voice part yourself:</span>`;
      const b = document.createElement('button');
      b.className = 'btn'; b.textContent = 'Choose my voice part';
      b.onclick = pickPart;
      q('#sub').after(b);
      return;
    }
    const HOLD_MS = 450;
    const loop = () => {
      const r = mic.read();
      const now = performance.now();
      let progress = 0;
      q('#lvl').style.width = `${Math.min(100, Math.sqrt(r.rms || 0) * 260)}%`;
      if (r.dead) q('#sub').innerHTML = '<span class="warn">No sound is coming from the mic. Press Back, then try again.</span>';
      if (r.midi !== null && r.midi > 28 && r.midi < 98) {
        const n = Math.round(r.midi);
        q('#note').textContent = midiName(n);
        if (hold.ref === null || Math.abs(r.midi - hold.ref) > 0.6) hold = { ref: r.midi, since: now };
        progress = Math.min(1, (now - hold.since) / HOLD_MS);
        if (progress >= 1) {
          const cand = Math.round(hold.ref);
          const valid = low || st.low === null || cand > st.low;
          if (valid && (best === null || (low ? cand < best : cand > best))) {
            best = cand;
            q('#best').textContent = midiName(best);
            q('#next').disabled = false;
          }
          q('#sub').textContent = best === cand ? `Got it! Can you go ${low ? 'lower' : 'higher'}? Only if it feels easy.` : 'Nice. Keep going, or press the button when you\'re done.';
        } else {
          q('#sub').textContent = 'Hold it steady...';
        }
        if (n !== lastKey) {
          lastKey = n;
          const range = best === null ? {} : low ? { lo: best, hi: best } : { lo: st.low, hi: best };
          q('#kb').innerHTML = renderKeyboard({ from: 36, to: 84, current: n, ...range });
        }
      } else {
        q('#note').textContent = '--';
        hold = { ref: null, since: 0 };
        if (lastKey !== null) {
          lastKey = null;
          const range = best === null ? {} : low ? { lo: best, hi: best } : { lo: st.low, hi: best };
          q('#kb').innerHTML = renderKeyboard({ from: 36, to: 84, ...range });
        }
      }
      q('#hold').style.width = `${progress * 100}%`;
      raf = requestAnimationFrame(loop);
    };
    loop();
  }

  function results() {
    stopLoop();
    mic.pause();
    const { low, high } = st;
    const semis = high - low;
    const part = suggestVoice(low, high);
    const comment = semis < 7
      ? 'That seems a bit small. It\'s easy to stop too early, so try again and slide a little further each way.'
      : semis >= 24 ? 'That\'s a big range. Amazing!'
      : semis >= 15 ? 'That\'s a really healthy range, and it grows as you practice.'
      : 'A great starting point. Your range will grow as you practice!';
    wz.innerHTML = `
      <div class="welcome-card">
        ${steps(3)}
        <p class="eyebrow">Your results</p>
        <h1>Your range is <span class="grad">${midiName(low)} – ${midiName(high)}</span></h1>
        <p class="lead">That's ${semis + 1} notes, about ${(semis / 12).toFixed(1)} octaves. ${comment}</p>
        <div class="kb-wrap">${renderKeyboard({ from: 36, to: 84, lo: low, hi: high })}</div>
        <div class="part-result">
          <small>You're probably a</small>
          <b id="pname">${VOICES[part].label}</b>
          <p id="pblurb">${FULL_RANGES[part].blurb}</p>
        </div>
        <p class="muted small center-text">Not quite right? Pick another part:</p>
        <div class="part-chips">${Object.entries(VOICES).map(([k, v]) => `<button class="pchip ${k === part ? 'on' : ''}" data-p="${k}">${v.label}</button>`).join('')}</div>
        <div class="row center">
          <button class="btn ghost" id="redo">Try again</button>
          <button class="btn primary lg" id="done">Start singing →</button>
        </div>
      </div>`;
    let chosen = part;
    wz.querySelectorAll('.pchip').forEach((b) => b.onclick = () => {
      chosen = b.dataset.p;
      wz.querySelectorAll('.pchip').forEach((x) => x.classList.toggle('on', x === b));
      wz.querySelector('#pname').textContent = VOICES[chosen].label;
      wz.querySelector('#pblurb').textContent = FULL_RANGES[chosen].blurb;
    });
    wz.querySelector('#redo').onclick = () => { st.low = st.high = null; capture('low'); };
    wz.querySelector('#done').onclick = () => finish(chosen, { low, high });
  }

  function finish(part, range = null) {
    settings = { ...loadSettings(), voice: part, onboarded: true };
    if (range) settings.range = range;
    saveSettings(settings);
    location.hash = '#/';
  }

  intro();
}

// ---------- Tuner ----------
async function tuner() {
  const $ = h(`
    <div class="page-head"><h1>Tuner & Range Finder</h1><p>Sing any note to see exactly where you are. Slide from your lowest to your highest comfortable note to find your range.</p></div>
    <div class="tuner">
      <div class="tuner-note" id="tn">--</div>
      <div class="tuner-cents" id="tc">Press start and sing</div>
      <div class="meter big"><div class="meter-mid"></div><div class="meter-dot" id="td"></div></div>
      <div class="mic-level"><span>Mic</span><div class="level static"><div class="level-bar" id="tl"></div></div></div>
      <div class="row center"><button class="btn primary lg" id="go">${icon('mic')} Start</button></div>
    </div>
    <div class="range-card">
      <h3>Your range</h3>
      <div class="range-vals"><div><small>Lowest</small><b id="lo">--</b></div><div><small>Highest</small><b id="hi">--</b></div><div><small>Suggested part</small><b id="part">--</b></div></div>
      <div class="row"><button class="btn sm" id="reset">Reset range</button><button class="btn sm primary" id="use" disabled>Use this voice part</button></div>
      <p class="muted">Hold each note for about half a second to count it. Only use notes that feel comfortable, not strained. Want step-by-step help? Try the <a href="#/welcome">guided range test</a>. Mic acting up? Open the <a href="#/miccheck">Mic Check</a>.</p>
    </div>`);
  let running = false, raf = 0, lo = null, hi = null, hold = { n: null, since: 0 };
  const loop = () => {
    const r = mic.read();
    $('#tl').style.width = `${Math.min(100, Math.sqrt(r.rms || 0) * 260)}%`;
    if (r.midi !== null) {
      const n = Math.round(r.midi);
      const cents = Math.round((r.midi - n) * 100);
      $('#tn').textContent = midiName(n);
      $('#tc').textContent = `${cents > 0 ? '+' : ''}${cents} cents · ${r.freq.toFixed(1)} Hz`;
      const d = $('#td');
      d.style.opacity = 1;
      d.style.left = `${50 + cents / 2}%`;
      d.style.background = Math.abs(cents) <= 10 ? 'var(--good)' : Math.abs(cents) <= 25 ? 'var(--warn)' : 'var(--bad)';
      const now = performance.now();
      if (hold.n !== n) hold = { n, since: now };
      else if (now - hold.since > 500) {
        if (lo === null || n < lo) lo = n;
        if (hi === null || n > hi) hi = n;
        $('#lo').textContent = midiName(lo);
        $('#hi').textContent = midiName(hi);
        if (hi - lo >= 7) { $('#part').textContent = VOICES[suggestVoice(lo, hi)].label; $('#use').disabled = false; }
      }
    } else {
      $('#td').style.opacity = 0.2;
      if (r.dead) $('#tc').textContent = 'No sound is coming from the mic. Press Stop, then Start again.';
    }
    raf = requestAnimationFrame(loop);
  };
  $('#go').onclick = async () => {
    if (running) { running = false; cancelAnimationFrame(raf); mic.pause(); $('#go').innerHTML = `${icon('mic')} Start`; return; }
    try { await startMic(); } catch (e) { $('#tc').innerHTML = `<span class="warn">${micErrorMessage(e)}</span>`; return; }
    running = true;
    $('#go').innerHTML = `${icon('stop')} Stop`;
    loop();
  };
  $('#reset').onclick = () => { lo = hi = null; $('#lo').textContent = $('#hi').textContent = $('#part').textContent = '--'; $('#use').disabled = true; };
  $('#use').onclick = () => {
    settings.voice = suggestVoice(lo, hi);
    settings.range = { low: lo, high: hi };
    saveSettings(settings);
    $('#use').textContent = `Set to ${VOICES[settings.voice].label}`;
  };
  cleanup.push(() => cancelAnimationFrame(raf));
}


// ---------- Mic Check (diagnostics) ----------
function micCheck() {
  const $ = h(`
    <div class="page-head"><h1>Mic Check</h1><p>Make sure Encore can hear you. Press Start and sing or hum for a few seconds. If something isn't working, take a screenshot of this page and send it to the Encore team.</p></div>
    <div class="tuner">
      <div class="tuner-note" id="mn">--</div>
      <div class="tuner-cents" id="ms">Press Start, then sing a steady "ah"</div>
      <div class="mic-level big-level"><span>Level</span><div class="level static"><div class="level-bar" id="ml"></div></div><b id="mdb">-- dB</b></div>
      <div class="check-grid">
        <div><small>Hearing sound</small><b id="c-sound">--</b></div>
        <div><small>Pitch detected</small><b id="c-pitch">--</b></div>
        <div><small>Audio engine</small><b id="c-engine">--</b></div>
      </div>
      <div class="row center">
        <button class="btn primary lg" id="go">${icon('mic')} Start</button>
        <button class="btn" id="tone">${icon('volume')} Test speaker</button>
      </div>
      <p class="muted small" id="verdict"></p>
    </div>
    <div class="range-card">
      <h3>Technical details</h3>
      <pre class="diag" id="diag">Press Start to collect details.</pre>
      <div class="row"><button class="btn sm" id="copy">Copy details</button></div>
    </div>`);
  let raf = 0, running = false, frames = 0, sound = 0, pitched = 0;
  const show = () => {
    const info = { ...audioInfo(), framesChecked: frames, soundPct: frames ? Math.round((100 * sound) / frames) : 0, pitchPct: frames ? Math.round((100 * pitched) / frames) : 0 };
    $('#diag').textContent = Object.entries(info).map(([k, v]) => `${k}: ${v}`).join('\n');
    return info;
  };
  const loop = () => {
    const r = mic.read();
    frames++;
    const db = r.rms > 0 ? 20 * Math.log10(r.rms) : -100;
    if (r.rms > 0.003) sound++;
    if (r.midi !== null) pitched++;
    $('#ml').style.width = `${Math.min(100, Math.sqrt(r.rms || 0) * 260)}%`;
    $('#mdb').textContent = `${Math.max(-99, Math.round(db))} dB`;
    $('#mn').textContent = r.midi !== null ? midiName(r.midi) : '--';
    const recent = frames > 60;
    $('#c-sound').innerHTML = r.rms > 0.003 ? '<span class="ok-t">Yes</span>' : r.dead ? '<span class="bad-t">No sound</span>' : '<span class="muted">Quiet</span>';
    $('#c-pitch').innerHTML = r.midi !== null ? `<span class="ok-t">${midiName(r.midi)}</span>` : '<span class="muted">--</span>';
    const info = audioInfo();
    $('#c-engine').innerHTML = info.contextState === 'running' ? '<span class="ok-t">Running</span>' : `<span class="bad-t">${info.contextState}</span>`;
    if (recent && frames % 30 === 0) {
      const s = show();
      $('#verdict').innerHTML = s.contextState !== 'running'
        ? 'Audio is paused. Tap the screen once.'
        : s.soundPct < 5 ? 'Encore isn\'t hearing anything. Check that the mic is allowed and nothing is covering it.'
        : s.pitchPct < 10 ? 'Encore hears sound but can\'t find a pitch yet. Sing a steady, clear "ah" a little closer to the mic.'
        : '<span class="ok-t">Your mic is working!</span>';
    }
    raf = requestAnimationFrame(loop);
  };
  $('#go').onclick = async () => {
    if (running) { running = false; cancelAnimationFrame(raf); mic.pause(); $('#go').innerHTML = `${icon('mic')} Start`; show(); return; }
    try { await startMic(); } catch (e) {
      $('#ms').innerHTML = `<span class="warn">${micErrorMessage(e)}</span>`;
      $('#diag').textContent = `error: ${e && e.name} ${e && e.message}\n` + Object.entries(audioInfo()).map(([k, v]) => `${k}: ${v}`).join('\n');
      return;
    }
    running = true; frames = sound = pitched = 0;
    $('#ms').textContent = 'Sing a steady "ah"...';
    $('#go').innerHTML = `${icon('stop')} Stop`;
    loop();
  };
  $('#tone').onclick = () => { const c = getCtx(); playNote(69, c.currentTime + 0.05, 0.8); };
  $('#copy').onclick = async () => {
    try { await navigator.clipboard.writeText($('#diag').textContent); $('#copy').textContent = 'Copied!'; } catch (e) { $('#copy').textContent = 'Select the text and copy it'; }
  };
  cleanup.push(() => cancelAnimationFrame(raf));
}

// ---------- Progress ----------
function progress() {
  const hist = loadHistory();
  const byMode = {};
  for (const e of hist) {
    const m = (byMode[e.mode] ||= { n: 0, best: 0, sum: 0 });
    m.n++; m.sum += e.score; m.best = Math.max(m.best, e.score);
  }
  const names = { warmup: 'Warm-ups', song: 'Songs', audition: 'Audition prep', practice: 'Practice' };
  const $ = h(`
    <div class="page-head"><h1>Progress</h1><p>Saved on this device only.</p></div>
    <div class="hero-stats wide">
      <div class="stat"><b>${streak(hist)}</b><span>day streak</span></div>
      <div class="stat"><b>${hist.length}</b><span>total sessions</span></div>
      <div class="stat"><b>${new Set(hist.map((e) => e.date.slice(0, 10))).size}</b><span>days practiced</span></div>
    </div>
    <h2 class="section-title">By activity</h2>
    <div class="grid">${Object.entries(byMode).map(([k, m]) => `<div class="card static"><h3>${names[k] || k}</h3><p>${m.n} sessions · avg ${Math.round(m.sum / m.n)}% · best ${m.best}%</p></div>`).join('') || '<p class="muted">Nothing yet. Go sing something!</p>'}</div>
    <h2 class="section-title">Recent sessions</h2>
    <div class="list">${hist.slice(-25).reverse().map((e) => `
      <div class="list-item"><div><b>${esc(e.title)}</b><small>${new Date(e.date).toLocaleString()}</small></div>
      <div class="score-pill ${e.score >= 70 ? 'good' : e.score >= 40 ? 'ok' : 'bad'}">${e.score}%</div></div>`).join('')}</div>
    ${hist.length ? '<div class="row"><button class="btn ghost sm" id="clear">Clear history</button></div>' : ''}`);
  const c = $('#clear');
  if (c) c.onclick = () => { if (confirm('Clear all practice history?')) { clearHistory(); progress(); } };
}

// ---------- Settings ----------
function openSettings() {
  const m = document.getElementById('settings');
  m.innerHTML = `
    <div class="modal-card">
      <h3>Settings</h3>
      <label>Appearance<select id="s-theme">
        <option value="light" ${settings.theme === 'light' ? 'selected' : ''}>Light</option>
        <option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>Dark</option>
        <option value="auto" ${settings.theme === 'auto' ? 'selected' : ''}>Match my device</option>
      </select></label>
      <label>Voice part<select id="s-voice">${Object.entries(VOICES).map(([k, v]) => `<option value="${k}" ${k === settings.voice ? 'selected' : ''}>${v.label} (${midiName(v.low)}–${midiName(v.high)})</option>`).join('')}</select></label>
      <p class="muted small">Not sure? Use the <a href="#/welcome" data-close>range test</a>. Mic not working? Try the <a href="#/miccheck" data-close>Mic Check</a>.</p>
      <label>Scoring strictness<select id="s-tol">
        <option value="75" ${settings.tolerance === 75 ? 'selected' : ''}>Relaxed (beginner)</option>
        <option value="50" ${settings.tolerance === 50 ? 'selected' : ''}>Normal</option>
        <option value="30" ${settings.tolerance === 30 ? 'selected' : ''}>Strict (audition-ready)</option>
      </select></label>
      <label class="check"><input type="checkbox" id="s-oct" ${settings.octaveFree ? 'checked' : ''}> Octave-free scoring (sing in whatever octave is comfortable)</label>
      <label>Guide volume<input type="range" id="s-vol" min="0" max="1" step="0.05" value="${settings.guideVolume}"></label>
      <div class="row"><button class="btn primary" id="s-save">Save</button><button class="btn ghost" data-close>Cancel</button></div>
    </div>`;
  m.hidden = false;
  m.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => { m.hidden = true; }));
  m.querySelector('#s-save').onclick = () => {
    settings = {
      ...settings,
      voice: m.querySelector('#s-voice').value,
      tolerance: +m.querySelector('#s-tol').value,
      octaveFree: m.querySelector('#s-oct').checked,
      guideVolume: +m.querySelector('#s-vol').value,
      theme: m.querySelector('#s-theme').value,
      onboarded: true,
    };
    applyTheme();
    saveSettings(settings);
    setGuideVolume(settings.guideVolume);
    m.hidden = true;
    route();
  };
}

document.addEventListener('click', (e) => {
  if (e.target.closest('[data-open-settings]')) { e.preventDefault(); openSettings(); }
  if (e.target.id === 'settings') e.target.hidden = true;
});


// ---------- Theme ----------
function resolvedTheme() {
  if (settings.theme === 'auto') return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  return settings.theme === 'dark' ? 'dark' : 'light';
}
function applyTheme() {
  const t = resolvedTheme();
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name=theme-color]').content = t === 'dark' ? '#0d0b1e' : '#f7f5ff';
  const btn = document.getElementById('theme-toggle');
  btn.innerHTML = icon(t === 'dark' ? 'sun' : 'moon');
  btn.title = t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  window.dispatchEvent(new Event('encore-theme'));
}
document.getElementById('theme-toggle').onclick = () => {
  settings.theme = resolvedTheme() === 'dark' ? 'light' : 'dark';
  saveSettings(settings);
  applyTheme();
};
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (settings.theme === 'auto') applyTheme(); });
document.querySelectorAll('[data-icon]').forEach((el) => { el.outerHTML = icon(el.dataset.icon); });
applyTheme();

route();
