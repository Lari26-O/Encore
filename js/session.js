// Practice engine: "Listen" then "Your Turn". Handles count-in, live pitch
// tracking, scoring and the Coach's feedback. Every practice screen uses this.
import { getCtx, mic, stopAll, playNotes, playNote, playClick, playBuffer, Recorder, micErrorMessage, startMic } from './audio.js';
import { Lane } from './lane.js';
import { midiName, wrapSemis } from './music.js';
import { loadSettings, addHistory } from './store.js';
import { icon } from './icons.js';

const LATENCY = 0.06; // rough mic latency compensation (seconds)

// Takes are timed with the device clock, not the audio clock: if a browser keeps
// audio paused (Safari can), the take still runs and the mic still scores.
const wall = () => performance.now() / 1000;
// Convert a device-clock time into audio-clock time for scheduling sounds.
const toAudio = (c, w) => c.currentTime + (w - wall());

// ---------- Scoring ----------
export function scoreTake(notes, trail, { octaveFree = true, tolerance = 50, slack = 0.15 } = {}) {
  const err = (m, tgt) => (octaveFree ? wrapSemis(m - tgt) : m - tgt) * 100;
  const per = notes.map(() => ({ errs: [], weight: 0, voicedIn: 0, framesIn: 0 }));
  const dt = trail.length > 1 ? (trail[trail.length - 1].t - trail[0].t) / (trail.length - 1) : 1 / 60;
  let octaveShift = [];
  for (const p of trail) {
    notes.forEach((n, i) => {
      if (p.t >= n.start && p.t <= n.start + n.dur) {
        per[i].framesIn++;
        if (p.midi !== null) per[i].voicedIn++;
      }
    });
    if (p.midi === null) continue;
    let best = -1, bestE = Infinity;
    notes.forEach((n, i) => {
      if (p.t >= n.start - slack && p.t <= n.start + n.dur + slack) {
        const e = err(p.midi, n.midi);
        if (Math.abs(e) < Math.abs(bestE)) { bestE = e; best = i; }
      }
    });
    if (best < 0) continue;
    per[best].errs.push(bestE);
    const a = Math.abs(bestE);
    per[best].weight += a <= tolerance ? 1 : a <= tolerance * 2 ? 0.5 : 0;
    if (octaveFree) octaveShift.push(Math.round((p.midi - notes[best].midi - bestE / 100) / 12));
  }
  let total = 0, totalDur = 0;
  const perNote = notes.map((n, i) => {
    const P = per[i];
    const expected = Math.max(1, Math.round(n.dur / dt));
    const score = Math.min(1, (P.weight / expected) * 1.2);
    const sorted = [...P.errs].sort((a, b) => a - b);
    const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
    const close = P.errs.filter((e) => Math.abs(e) < 150);
    const mean = close.length ? close.reduce((a, b) => a + b, 0) / close.length : 0;
    const sd = close.length > 2 ? Math.sqrt(close.reduce((a, b) => a + (b - mean) ** 2, 0) / close.length) : 0;
    total += score * n.dur;
    totalDur += n.dur;
    return { midi: n.midi, score, median, sd, voiced: P.framesIn ? P.voicedIn / P.framesIn : 0, n: P.errs.length };
  });
  octaveShift.sort((a, b) => a - b);
  return {
    score: Math.round((100 * total) / Math.max(totalDur, 0.001)),
    perNote,
    octave: octaveShift.length ? octaveShift[Math.floor(octaveShift.length / 2)] : 0,
  };
}

// ---------- Coach ----------
// Rule-based vocal coach that turns the pitch analysis into practical tips.
export function coach(result, notes) {
  const tips = [];
  const pn = result.perNote;
  const sung = pn.filter((p) => p.n > 3 && p.median !== null && Math.abs(p.median) < 150);
  const s = result.score;
  if (!pn.some((p) => p.n > 3)) {
    return [{ kind: 'info', text: 'I couldn\'t hear you. Check that the mic is allowed, move closer, and sing a little louder. Still stuck? Open the <a href="#/miccheck">Mic Check</a>.' }];
  }
  if (s >= 90) tips.push({ kind: 'good', text: 'Excellent! Your pitch was right on. Try the next key up or a harder level.' });
  else if (s >= 75) tips.push({ kind: 'good', text: 'Really solid. A few notes to polish and this will be performance-ready.' });
  else if (s >= 50) tips.push({ kind: 'tip', text: 'Good start! Listen once more and focus on landing each note in the center.' });
  else tips.push({ kind: 'tip', text: 'Tricky one! Press Listen again, hum along quietly, then try Your Turn.' });

  if (sung.length >= 2) {
    const mean = sung.reduce((a, p) => a + p.median, 0) / sung.length;
    if (mean > 18) tips.push({ kind: 'tip', text: `You tend to sing a bit sharp (about ${Math.round(mean)} cents high). Relax your throat and don't push too much air.` });
    else if (mean < -18) tips.push({ kind: 'tip', text: `You tend to sing a bit flat (about ${Math.round(-mean)} cents low). Use more breath support and think "up" as you sing each note.` });
    const avgSd = sung.reduce((a, p) => a + p.sd, 0) / sung.length;
    if (avgSd > 28) tips.push({ kind: 'tip', text: 'Your pitch wobbles while you hold notes. Keep the air steady, like a long straight line, and keep your posture tall.' });

    const sorted = [...sung].sort((a, b) => a.midi - b.midi);
    const third = Math.max(1, Math.floor(sorted.length / 3));
    const high = sorted.slice(-third), rest = sorted.slice(0, -third);
    if (rest.length) {
      const hm = high.reduce((a, p) => a + p.median, 0) / high.length;
      const rm = rest.reduce((a, p) => a + p.median, 0) / rest.length;
      if (hm - rm < -25) tips.push({ kind: 'tip', text: `Your high notes (like ${midiName(high[high.length - 1].midi)}) go flat. Take a fuller breath first, keep your jaw loose, and don't lift your chin.` });
    }
  }
  // Leaps
  const leapErr = [], stepErr = [];
  for (let i = 1; i < notes.length; i++) {
    const p = pn[i];
    if (p.median === null) continue;
    (Math.abs(notes[i].midi - notes[i - 1].midi) >= 4 ? leapErr : stepErr).push(Math.abs(p.median));
  }
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  if (leapErr.length && avg(leapErr) > avg(stepErr) + 25) {
    tips.push({ kind: 'tip', text: 'The big jumps are the hardest part for you. Before each leap, "hear" the next note in your head, then sing it.' });
  }
  const missed = pn.filter((p) => p.voiced < 0.3).length;
  if (missed) tips.push({ kind: 'tip', text: `${missed} note${missed > 1 ? 's were' : ' was'} mostly silent. Come in right on the beat and hold each note for its full length.` });
  if (result.octave) tips.push({ kind: 'info', text: `You sang ${Math.abs(result.octave) === 1 ? 'an octave' : Math.abs(result.octave) + ' octaves'} ${result.octave < 0 ? 'lower' : 'higher'} than the guide. That's fine; octave-free scoring is on.` });
  return tips.slice(0, 5);
}

// ---------- Practice panel ----------
export function mountPractice(el, opts) {
  el.innerHTML = `
    <div class="practice">
      <div class="lane-wrap"><canvas class="lane"></canvas><div class="countdown" hidden></div></div>
      <div class="live">
        <div class="live-note"><span class="ln">--</span><div class="level" title="Mic level"><div class="level-bar"></div></div></div>
        <div class="meter"><div class="meter-mid"></div><div class="meter-dot"></div></div>
        <div class="live-msg">Press <b>Listen</b>, then <b>Your Turn</b>.</div>
      </div>
      <div class="controls">
        <button class="btn listen">${icon('volume')} ${opts.listenLabel || 'Listen'}</button>
        <button class="btn primary turn">${icon('mic')} Your Turn</button>
        <button class="btn ghost stop" disabled>${icon('stop')} Stop</button>
      </div>
      <div class="result"></div>
    </div>`;
  const $ = (s) => el.querySelector(s);
  const lane = new Lane($('canvas'));
  const settings = loadSettings();
  lane.octaveFree = settings.octaveFree;
  lane.tolerance = settings.tolerance;
  let notes = opts.notes || [];
  let state = 'idle';
  let raf = 0;
  let recorder = null;
  let playing = null;
  lane.hideTargets = !!opts.hideTargets;
  lane.setNotes(notes);

  const duration = () => (opts.duration ? opts.duration() : notes.length ? Math.max(...notes.map((n) => n.start + n.dur)) : 0);
  const setState = (s) => {
    state = s;
    $('.stop').disabled = s === 'idle';
    $('.listen').disabled = s !== 'idle';
    $('.turn').disabled = s !== 'idle';
    el.classList.toggle('is-singing', s === 'singing');
  };

  function stop() {
    cancelAnimationFrame(raf);
    stopAll();
    if (playing) { try { playing.stop(); } catch (e) { /* ignore */ } playing = null; }
    $('.countdown').hidden = true;
    lane.live = null;
    lane.draw();
    if (recorder) { recorder.stop(); recorder = null; }
    setState('idle');
  }

  async function listen() {
    stop();
    const c = getCtx();
    const w0 = wall() + 0.15;
    const t0 = toAudio(c, w0);
    let dur;
    if (opts.listen) dur = await opts.listen(t0);
    else { playNotes(notes, t0); dur = duration(); }
    setState('listening');
    $('.live-msg').textContent = 'Listen closely...';
    const tick = () => {
      const t = wall() - w0;
      lane.t = Math.max(0, t);
      lane.draw();
      if (opts.onTick) opts.onTick(t, notes);
      if (t > dur + 0.3) { setState('idle'); $('.live-msg').innerHTML = 'Now it\'s <b>your turn</b>!'; return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  async function yourTurn() {
    stop();
    $('.result').innerHTML = '';
    try { await startMic(); } catch (e) {
      $('.live-msg').innerHTML = `<span class="warn">${micErrorMessage(e)}</span>`;
      return;
    }
    const c = getCtx();
    const now = c.currentTime;
    const bpm = opts.bpm || 0;
    const spb = bpm ? 60 / bpm : 0.5;
    const beats = 4;
    const w0 = wall() + 0.25 + beats * spb;
    const t0 = toAudio(c, w0);
    if (opts.cue !== false && notes.length && !opts.playAlong) playNote(notes[0].midi, now + 0.1, Math.min(1.2, beats * spb * 0.6), 0.2);
    if (opts.beforeSing) opts.beforeSing(now + 0.1);
    for (let k = beats; k >= 1; k--) playClick(t0 - k * spb, k === beats);
    if (opts.playAlong) playing = playBuffer(opts.playAlong.buffer, t0, opts.playAlong.offset || 0, opts.playAlong.duration);
    if (opts.record) { recorder = new Recorder(); try { await recorder.start(); } catch (e) { recorder = null; } }
    lane.trail = [];
    lane.results = null;
    lane.hideTargets = !!opts.hideTargets;
    setState('singing');
    const cd = $('.countdown');
    cd.hidden = false;
    const tick = () => {
      const tnow = wall();
      const t = tnow - w0 - LATENCY;
      const r = mic.read();
      if (t < 0) {
        const left = Math.ceil((w0 - tnow) / spb);
        cd.textContent = left > 0 ? left : '';
        $('.live-msg').textContent = 'Get ready...';
      } else {
        cd.hidden = true;
        lane.trail.push({ t, midi: r.midi });
        if (opts.onTick) opts.onTick(t, notes);
      }
      lane.t = Math.max(0, t);
      lane.live = r.midi;
      updateLive(r, Math.max(0, t));
      lane.draw();
      if (t > duration() + 0.6) { finish(); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  function updateLive(r, t) {
    const noteEl = $('.live-note .ln'), dot = $('.meter-dot'), msg = $('.live-msg');
    $('.level-bar').style.width = `${Math.min(100, Math.sqrt(r.rms || 0) * 260)}%`;
    if (r.midi === null) {
      noteEl.textContent = '--';
      dot.style.opacity = 0.2;
      if (r.dead) msg.innerHTML = '<span class="warn">No sound is coming from the mic. Press <b>Stop</b>, then <b>Your Turn</b> again.</span>';
      else if (t > 0) msg.textContent = r.rms < 0.01 ? 'Sing louder or move closer to the mic' : 'Listening...';
      return;
    }
    noteEl.textContent = midiName(r.midi);
    const tgt = lane.targetAt(t);
    let cents;
    if (tgt && !lane.hideTargets) {
      cents = (settings.octaveFree ? wrapSemis(r.midi - tgt.midi) : r.midi - tgt.midi) * 100;
      msg.textContent = Math.abs(cents) <= settings.tolerance ? 'On pitch!' : cents > 0 ? 'A little high ↓' : 'A little low ↑';
    } else {
      cents = (r.midi - Math.round(r.midi)) * 100;
      if (t > 0) msg.textContent = 'Singing...';
    }
    const c = Math.max(-100, Math.min(100, cents));
    dot.style.opacity = 1;
    dot.style.left = `${50 + c / 2}%`;
    dot.style.background = Math.abs(cents) <= settings.tolerance ? 'var(--good)' : Math.abs(cents) <= 2 * settings.tolerance ? 'var(--warn)' : 'var(--bad)';
  }

  async function finish() {
    const take = recorder ? await recorder.stop() : null;
    recorder = null;
    stop();
    const result = scoreTake(notes, lane.trail, settings);
    result.tips = coach(result, notes);
    lane.results = result.perNote;
    lane.hideTargets = false;
    lane.t = 0;
    lane.draw();
    const stars = result.score >= 90 ? 3 : result.score >= 70 ? 2 : result.score >= 40 ? 1 : 0;
    $('.result').innerHTML = `
      <div class="score-card">
        <div class="score-num">${result.score}<span>%</span></div>
        <div class="stars">${'★'.repeat(stars)}<span>${'★'.repeat(3 - stars)}</span></div>
        <div class="score-label">pitch accuracy</div>
      </div>
      <div class="coach">
        <h4>Coach says</h4>
        <ul>${result.tips.map((t) => `<li><span class="dot k-${t.kind}"></span><span>${t.text}</span></li>`).join('')}</ul>
        <div class="chips">${result.perNote.map((p) => `<span class="chip ${p.score >= 0.7 ? 'good' : p.score >= 0.4 ? 'ok' : 'bad'}" title="${p.median === null ? 'not sung' : Math.round(p.median) + ' cents'}">${midiName(p.midi)}</span>`).join('')}</div>
        ${take ? '<div class="take"><b>Your take:</b> <audio controls></audio></div>' : ''}
      </div>`;
    if (take) {
      const a = $('.take audio');
      a.src = URL.createObjectURL(take);
    }
    $('.live-msg').innerHTML = 'Green notes were on pitch. Try again to beat your score!';
    if (opts.title) addHistory({ mode: opts.mode || 'practice', title: opts.title, score: result.score });
    if (opts.onResult) opts.onResult(result, take);
  }

  $('.listen').onclick = listen;
  $('.turn').onclick = yourTurn;
  $('.stop').onclick = stop;

  return {
    lane,
    setNotes(n) { stop(); notes = n; $('.result').innerHTML = ''; lane.hideTargets = !!opts.hideTargets; lane.setNotes(n); },
    setOption(k, v) { opts[k] = v; if (k === 'hideTargets') { lane.hideTargets = v; lane.draw(); } },
    get notes() { return notes; },
    stop,
    destroy() { stop(); lane.dispose(); },
  };
}
