// Music theory helpers: note names, voice parts, keys, exercise patterns,
// sight-singing melody generator and a small SVG staff renderer.

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const SOLFEGE = ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Ti'];
export const MAJOR = [0, 2, 4, 5, 7, 9, 11];

export const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const freqToMidi = (f) => 69 + 12 * Math.log2(f / 440);

export function midiName(m) {
  const r = Math.round(m);
  return NOTE_NAMES[((r % 12) + 12) % 12] + (Math.floor(r / 12) - 1);
}

// Wrap a semitone difference into [-6, 6): used for octave-free scoring.
export function wrapSemis(d) {
  return ((((d % 12) + 18) % 12) + 12) % 12 - 6;
}

export const VOICES = {
  soprano: { label: 'Soprano', low: 60, high: 79, start: 60, clef: 'treble' },
  alto: { label: 'Alto', low: 53, high: 72, start: 55, clef: 'treble' },
  tenor: { label: 'Tenor', low: 48, high: 67, start: 50, clef: 'bass' },
  bass: { label: 'Bass / Baritone', low: 41, high: 62, start: 45, clef: 'bass' },
};

// Typical full ranges for each part (used to classify a measured range).
export const FULL_RANGES = {
  soprano: { low: 60, high: 81, blurb: 'The highest voice. You shine on bright, soaring melodies.' },
  alto: { low: 53, high: 74, blurb: 'A warm, rich lower voice. Altos hold the harmony together.' },
  tenor: { low: 48, high: 69, blurb: 'The higher men\'s voice. Tenors carry exciting, ringing high notes.' },
  bass: { low: 40, high: 62, blurb: 'The deepest voice. You\'re the foundation the whole choir stands on.' },
};

export function suggestVoice(low, high) {
  let best = 'alto', bestD = Infinity;
  for (const [k, v] of Object.entries(FULL_RANGES)) {
    // Compare both ends, but the low end tells the most about voice type.
    const d = 1.3 * Math.abs(v.low - low) + Math.abs(v.high - high);
    if (d < bestD) { bestD = d; best = k; }
  }
  return best;
}

// SVG piano keyboard from `from` to `to` (MIDI). Highlights a range and/or a live note.
export function renderKeyboard({ from = 36, to = 84, lo = null, hi = null, current = null } = {}) {
  const isBlack = (m) => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
  const whites = [];
  for (let m = from; m <= to; m++) if (!isBlack(m)) whites.push(m);
  const ww = 20, wh = 96, bw = 12, bh = 60;
  const W = whites.length * ww;
  const inRange = (m) => lo !== null && hi !== null && m >= lo && m <= hi;
  const cur = current === null ? null : Math.round(current);
  let s = `<svg class="keyboard" viewBox="0 0 ${W} ${wh + 18}" role="img" aria-label="Piano keyboard">`;
  s += '<defs><linearGradient id="kg" x1="0" x2="1"><stop offset="0" stop-color="var(--brand)"/><stop offset="1" stop-color="var(--brand2)"/></linearGradient></defs>';
  whites.forEach((m, i) => {
    const cls = m === cur ? 'k-white cur' : inRange(m) ? 'k-white on' : 'k-white';
    s += `<rect x="${i * ww}" y="0" width="${ww - 1}" height="${wh}" rx="3" class="${cls}"/>`;
    if (m % 12 === 0) s += `<text x="${i * ww + ww / 2 - 0.5}" y="${wh + 14}" class="k-label">C${m / 12 - 1}</text>`;
  });
  whites.forEach((m, i) => {
    const b = m + 1;
    if (b <= to && isBlack(b)) {
      const cls = b === cur ? 'k-black cur' : inRange(b) ? 'k-black on' : 'k-black';
      s += `<rect x="${(i + 1) * ww - bw / 2 - 0.5}" y="0" width="${bw}" height="${bh}" rx="2" class="${cls}"/>`;
    }
  });
  return s + '</svg>';
}

// Turn [{midi, beats}] into timed notes [{midi, start, dur}] at a tempo.
export function timeline(seq, bpm, legato = 0.9) {
  const spb = 60 / bpm;
  let t = 0;
  return seq.map((n) => {
    const note = { midi: n.midi, start: t, dur: n.beats * spb * legato, label: n.label };
    t += n.beats * spb;
    return note;
  });
}

// ---------- Built-in warm-ups ----------
export const WARMUPS = [
  {
    id: 'five-note', title: '5-Note Scale', tag: 'Lip trill or "ah"',
    tip: 'Do it on a lip trill (motorboat lips) first, then on "ah". Keep the air steady and the jaw loose.',
    pattern: [0, 2, 4, 5, 7, 5, 4, 2, 0], beats: [1, 1, 1, 1, 1, 1, 1, 1, 2], bpm: 120,
  },
  {
    id: 'hum-135', title: 'Hum 1-3-5-3-1', tag: 'Hum "mm"',
    tip: 'Hum with lips gently closed and feel the buzz in your face. Great first warm-up of the day.',
    pattern: [0, 4, 7, 4, 0], beats: [1, 1, 1, 1, 2], bpm: 96,
  },
  {
    id: 'ma-me-mi', title: 'Ma-Me-Mi-Mo-Mu', tag: 'Vowels on 5-4-3-2-1',
    tip: 'Sing one vowel per note: Ma, Me, Mi, Mo, Mu. Keep every vowel tall and round.',
    pattern: [7, 5, 4, 2, 0], beats: [1, 1, 1, 1, 2], bpm: 100, labels: ['Ma', 'Me', 'Mi', 'Mo', 'Mu'],
  },
  {
    id: 'arpeggio', title: 'Major Arpeggio', tag: '"Ah" 1-3-5-8-5-3-1',
    tip: 'Hear the top note in your head before you jump to it. Don\'t reach up with your chin.',
    pattern: [0, 4, 7, 12, 7, 4, 0], beats: [1, 1, 1, 2, 1, 1, 2], bpm: 100,
  },
  {
    id: 'thirds', title: 'Scale in Thirds', tag: '1-3-2-4-3-5-4-2-1',
    tip: 'This one trains your ear for intervals. Go slowly and land each note right in the center.',
    pattern: [0, 4, 2, 5, 4, 7, 5, 2, 0], beats: [1, 1, 1, 1, 1, 1, 1, 1, 2], bpm: 100,
  },
  {
    id: 'octave', title: 'Octave Leap & Scale Down', tag: '1-8-7-6-5-4-3-2-1',
    tip: 'Jump to the octave lightly, then glide down the scale. Keep the top note soft and free.',
    pattern: [0, 12, 11, 9, 7, 5, 4, 2, 0], beats: [2, 2, 1, 1, 1, 1, 1, 1, 2], bpm: 120,
  },
];

export function warmupNotes(w, startMidi) {
  return timeline(
    w.pattern.map((p, i) => ({ midi: startMidi + p, beats: w.beats[i], label: w.labels ? w.labels[i] : null })),
    w.bpm,
  );
}

// ---------- Audition scales ----------
export const SCALES = {
  major: { label: 'Major scale (1 octave)', semis: [0, 2, 4, 5, 7, 9, 11, 12, 11, 9, 7, 5, 4, 2, 0], solfege: true },
  minor: { label: 'Natural minor (1 octave)', semis: [0, 2, 3, 5, 7, 8, 10, 12, 10, 8, 7, 5, 3, 2, 0] },
  chromatic: { label: 'Chromatic (1 octave)', semis: [...Array(13).keys(), ...[...Array(12).keys()].reverse()] },
  arpeggio: { label: 'Major arpeggio', semis: [0, 4, 7, 12, 7, 4, 0] },
};

export function scaleNotes(type, startMidi, bpm) {
  const s = SCALES[type].semis;
  return timeline(s.map((x, i) => ({ midi: startMidi + x, beats: i === s.length - 1 ? 2 : 1 })), bpm);
}

// ---------- Keys & sight-singing ----------
const LETTERS = 'CDEFGAB';
export const KEYS = {
  C: { pc: 0, acc: 0 }, G: { pc: 7, acc: 1 }, D: { pc: 2, acc: 2 }, A: { pc: 9, acc: 3 },
  F: { pc: 5, acc: -1 }, Bb: { pc: 10, acc: -2 }, Eb: { pc: 3, acc: -3 },
};

const LEVELS = {
  easy: { len: 7, min: 0, max: 4, leaps: [2] },
  medium: { len: 11, min: -3, max: 5, leaps: [2, 4] },
  hard: { len: 15, min: -3, max: 7, leaps: [2, 3, 4] },
};

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// Generates scale degrees (0 = do). Mostly stepwise, leaps land on the tonic triad.
export function genDegrees(level) {
  const L = LEVELS[level];
  const triad = (d) => [0, 2, 4].includes(((d % 7) + 7) % 7);
  const degs = [pick(level === 'easy' ? [0, 2] : [0, 2, 4])];
  while (degs.length < L.len - 2) {
    const cur = degs[degs.length - 1];
    const opts = [];
    for (const s of [1, -1]) {
      const n = cur + s;
      if (n >= L.min && n <= L.max) opts.push(n, n, n); // weight stepwise motion
    }
    for (const lp of L.leaps) {
      for (const s of [1, -1]) {
        const n = cur + s * lp;
        if (n >= L.min && n <= L.max && triad(n) && triad(cur)) opts.push(n);
      }
    }
    // Avoid see-sawing (A-B-A-B) and long runs of the same direction feel natural.
    const back = degs[degs.length - 2];
    const varied = opts.filter((n) => n !== back);
    degs.push(pick(varied.length && Math.random() < 0.8 ? varied : opts.length ? opts : [0]));
  }
  // Cadence: approach do by step.
  const last = degs[degs.length - 1];
  const target = Math.abs(last - 7) < Math.abs(last) && L.max >= 7 ? 7 : 0;
  degs.push(last > target ? target + 1 : target - 1 >= L.min ? target - 1 : target + 1);
  degs.push(target);
  return degs;
}

// Pick a tonic octave so the melody sits in the middle of the voice range.
export function buildSightMelody(level, keyName, voiceKey) {
  const key = KEYS[keyName];
  const voice = VOICES[voiceKey];
  const degs = genDegrees(level);
  const semi = (d) => 12 * Math.floor(d / 7) + MAJOR[((d % 7) + 7) % 7];
  const lo = Math.min(...degs.map(semi)), hi = Math.max(...degs.map(semi));
  const center = (voice.low + voice.high) / 2;
  let tonic = key.pc, best = 0, bestD = Infinity;
  for (let oct = 1; oct < 8; oct++) {
    const t = key.pc + 12 * oct;
    const d = Math.abs(t + (lo + hi) / 2 - center);
    if (d < bestD) { bestD = d; best = t; }
  }
  tonic = best;
  const tonicLetter = LETTERS.indexOf(keyName[0]);
  const tonicOct = Math.floor(tonic / 12) - 1;
  return {
    key: keyName, clef: voice.clef, tonic,
    notes: degs.map((d, i) => ({
      midi: tonic + semi(d),
      step: 7 * tonicOct + tonicLetter + d,
      degree: d,
      solfege: SOLFEGE[((d % 7) + 7) % 7],
      beats: i === degs.length - 1 ? 2 : 1,
    })),
  };
}

// ---------- SVG staff ----------
const SHARP_POS = { treble: [38, 35, 39, 36, 33, 37, 34], bass: [24, 21, 25, 22, 19, 23, 20] };
const FLAT_POS = { treble: [34, 37, 33, 36, 32, 35, 31], bass: [20, 23, 19, 22, 18, 21, 17] };

export function renderStaff(mel, results = null, activeIndex = -1) {
  const bottomStep = mel.clef === 'treble' ? 30 : 18;
  const hs = 6; // half space
  const bottomY = 90;
  const y = (s) => bottomY - (s - bottomStep) * hs;
  const acc = KEYS[mel.key].acc;
  const nAcc = Math.abs(acc);
  const startX = 70 + nAcc * 12 + 34;
  const gap = 46;
  let beats = 0;
  const items = [];
  mel.notes.forEach((n, i) => {
    items.push({ n, i, x: startX + i * gap + Math.floor(beats / 4) * 14 });
    beats += n.beats;
    if (beats % 4 === 0 && i < mel.notes.length - 1) items.push({ bar: true, x: startX + i * gap + gap / 2 + Math.floor((beats - 1) / 4) * 14 + 7 });
  });
  const width = items[items.length - 1].x + 50;
  let s = `<svg viewBox="0 0 ${width} 150" class="staff" role="img" aria-label="Sight-singing melody">`;
  for (let k = 0; k < 5; k++) s += `<line x1="10" x2="${width - 10}" y1="${y(bottomStep + 2 * k)}" y2="${y(bottomStep + 2 * k)}" class="sl"/>`;
  s += `<line x1="10" x2="10" y1="${y(bottomStep + 8)}" y2="${y(bottomStep)}" class="sl"/>`;
  // Clef
  s += mel.clef === 'treble'
    ? `<text x="14" y="${y(bottomStep) + 13}" class="clef">𝄞</text>`
    : `<text x="16" y="${y(bottomStep + 6) + 23}" class="clef bassclef">𝄢</text>`;
  // Key signature
  const pos = (acc > 0 ? SHARP_POS : FLAT_POS)[mel.clef];
  for (let k = 0; k < nAcc; k++) {
    s += `<text x="${62 + k * 12}" y="${y(pos[k]) + (acc > 0 ? 6 : 4)}" class="acc">${acc > 0 ? '♯' : '♭'}</text>`;
  }
  // Time signature
  const tx = 66 + nAcc * 12 + 6;
  s += `<text x="${tx}" y="${y(bottomStep + 4) - 2}" class="ts">4</text><text x="${tx}" y="${y(bottomStep) - 2}" class="ts">4</text>`;
  for (const it of items) {
    if (it.bar) { s += `<line x1="${it.x}" x2="${it.x}" y1="${y(bottomStep + 8)}" y2="${y(bottomStep)}" class="sl"/>`; continue; }
    const { n, i, x } = it;
    const ny = y(n.step);
    // ledger lines
    for (let st = bottomStep - 2; st >= n.step; st -= 2) s += `<line x1="${x - 11}" x2="${x + 11}" y1="${y(st)}" y2="${y(st)}" class="sl"/>`;
    for (let st = bottomStep + 10; st <= n.step; st += 2) s += `<line x1="${x - 11}" x2="${x + 11}" y1="${y(st)}" y2="${y(st)}" class="sl"/>`;
    let cls = 'nh';
    if (results && results[i]) cls += results[i].score >= 0.7 ? ' good' : results[i].score >= 0.4 ? ' ok' : ' bad';
    if (i === activeIndex) cls += ' active';
    const hollow = n.beats >= 2;
    s += `<ellipse cx="${x}" cy="${ny}" rx="7.5" ry="5.4" transform="rotate(-20 ${x} ${ny})" class="${cls}${hollow ? ' hollow' : ''}"/>`;
    const up = n.step < bottomStep + 4;
    s += up
      ? `<line x1="${x + 6.8}" x2="${x + 6.8}" y1="${ny - 2}" y2="${ny - 40}" class="stem ${cls}"/>`
      : `<line x1="${x - 6.8}" x2="${x - 6.8}" y1="${ny + 2}" y2="${ny + 40}" class="stem ${cls}"/>`;
    s += `<text x="${x}" y="146" class="sol">${n.solfege}</text>`;
  }
  s += `<line x1="${width - 16}" x2="${width - 16}" y1="${y(bottomStep + 8)}" y2="${y(bottomStep)}" class="sl"/>`;
  s += `<line x1="${width - 11}" x2="${width - 11}" y1="${y(bottomStep + 8)}" y2="${y(bottomStep)}" class="sl thick"/>`;
  return s + '</svg>';
}
