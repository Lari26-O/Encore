// The pitch lane: a piano-roll canvas that shows target notes as bars and the
// singer's live pitch as a colored line.
import { midiName, wrapSemis } from './music.js';

export class Lane {
  constructor(canvas) {
    this.cv = canvas;
    this.g = canvas.getContext('2d');
    this.notes = [];
    this.trail = [];
    this.results = null;
    this.t = 0;
    this.hideTargets = false;
    this.octaveFree = true;
    this.tolerance = 50;
    this.live = null;
    this.ro = new ResizeObserver(() => this.draw());
    this.ro.observe(canvas);
    this.onTheme = () => this.draw();
    window.addEventListener('encore-theme', this.onTheme);
  }

  dispose() {
    this.ro.disconnect();
    window.removeEventListener('encore-theme', this.onTheme);
  }

  // Colors come from CSS variables so the lane follows light/dark theme.
  colors() {
    const cs = getComputedStyle(this.cv);
    const v = (n) => cs.getPropertyValue(n).trim();
    return {
      row: v('--lane-row'), rowAlt: v('--lane-row-alt'), label: v('--lane-label'), labelC: v('--lane-label-c'),
      note: v('--lane-note'), noteActive: v('--lane-note-active'), noteText: v('--lane-note-text'),
      good: v('--good'), warn: v('--warn'), bad: v('--bad'), neutral: v('--lane-neutral'), playhead: v('--lane-playhead'),
    };
  }

  setNotes(notes) {
    this.notes = notes;
    this.trail = [];
    this.results = null;
    this.t = 0;
    const ms = notes.map((n) => n.midi);
    let lo = ms.length ? Math.min(...ms) : 57, hi = ms.length ? Math.max(...ms) : 69;
    lo = Math.floor(lo) - 3; hi = Math.ceil(hi) + 3;
    while (hi - lo < 14) { lo--; hi++; }
    this.lo = lo; this.hi = hi;
    this.duration = notes.length ? Math.max(...notes.map((n) => n.start + n.dur)) : 4;
    this.draw();
  }

  targetAt(t) {
    for (const n of this.notes) if (t >= n.start - 0.05 && t <= n.start + n.dur + 0.05) return n;
    return null;
  }

  // Map a sung pitch to the octave nearest the target so the line sits on the bars.
  displayMidi(m, t) {
    if (!this.octaveFree) return m;
    const tgt = this.targetAt(t);
    const ref = tgt ? tgt.midi : (this.lastDisplay ?? (this.lo + this.hi) / 2);
    return ref + wrapSemis(m - ref);
  }

  errColor(m, t) {
    const tgt = this.targetAt(t);
    const C = this.c || this.colors();
    if (!tgt || this.hideTargets) return C.neutral;
    const d = Math.abs((this.octaveFree ? wrapSemis(m - tgt.midi) : m - tgt.midi) * 100);
    return d <= this.tolerance ? C.good : d <= this.tolerance * 2 ? C.warn : C.bad;
  }

  draw() {
    const cv = this.cv, g = this.g;
    const dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const C = (this.c = this.colors());
    const left = 44, top = 10, bottom = 10;
    const rowH = (H - top - bottom) / (this.hi - this.lo);
    const y = (m) => top + (this.hi - m) * rowH;
    // static view for short exercises, scrolling for long songs
    const scrolling = this.duration > 14;
    let x;
    if (scrolling) {
      const win = 8, pps = (W - left) / win, playX = left + (W - left) * 0.3;
      x = (t) => playX + (t - this.t) * pps;
    } else {
      const pps = (W - left - 24) / (this.duration + 0.4);
      x = (t) => left + 12 + t * pps;
    }
    // rows
    for (let m = this.lo; m < this.hi; m++) {
      const pc = ((m % 12) + 12) % 12;
      const black = [1, 3, 6, 8, 10].includes(pc);
      g.fillStyle = black ? C.rowAlt : C.row;
      g.fillRect(left, y(m + 0.5), W - left, rowH - 1);
      if (pc === 0 || (rowH > 13 && !black)) {
        g.fillStyle = pc === 0 ? C.labelC : C.label;
        g.font = `500 ${Math.min(12, rowH * 0.8)}px system-ui, sans-serif`;
        g.textBaseline = 'middle';
        g.fillText(midiName(m), 6, y(m));
      }
    }
    // target notes
    if (!this.hideTargets) {
      this.notes.forEach((n, i) => {
        const x1 = x(n.start), x2 = x(n.start + n.dur);
        if (x2 < left || x1 > W) return;
        const active = this.t >= n.start && this.t <= n.start + n.dur;
        let col = active ? C.noteActive : C.note;
        if (this.results && this.results[i]) {
          const s = this.results[i].score;
          col = s >= 0.7 ? C.good : s >= 0.4 ? C.warn : C.bad;
        }
        g.fillStyle = col;
        g.globalAlpha = active || this.results ? 1 : 0.85;
        roundRect(g, Math.max(left, x1), y(n.midi) - rowH * 0.42, Math.max(4, x2 - Math.max(left, x1)), rowH * 0.84, Math.min(8, rowH * 0.42));
        g.fill();
        g.globalAlpha = 1;
        if (n.label && x2 - x1 > 22) {
          g.fillStyle = C.noteText;
          g.font = '600 11px system-ui, sans-serif';
          g.textBaseline = 'middle';
          g.fillText(n.label, x1 + 5, y(n.midi));
        }
      });
    }
    // sung pitch trail
    g.lineWidth = 3.5;
    g.lineCap = 'round';
    let prev = null;
    this.lastDisplay = null;
    for (const p of this.trail) {
      if (p.midi === null) { prev = null; continue; }
      const dm = this.displayMidi(p.midi, p.t);
      this.lastDisplay = dm;
      const px = x(p.t), py = y(dm);
      if (prev && px - prev.x < 30 && Math.abs(py - prev.y) < rowH * 4) {
        g.strokeStyle = this.errColor(p.midi, p.t);
        g.beginPath(); g.moveTo(prev.x, prev.y); g.lineTo(px, py); g.stroke();
      }
      prev = { x: px, y: py };
    }
    // playhead
    const phx = x(this.t);
    if (phx >= left && phx <= W) {
      g.strokeStyle = C.playhead;
      g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(phx, top); g.lineTo(phx, H - bottom); g.stroke();
    }
    if (this.live !== null && this.live !== undefined) {
      const dm = this.displayMidi(this.live, this.t);
      g.fillStyle = this.errColor(this.live, this.t);
      g.beginPath(); g.arc(phx, y(dm), 7, 0, Math.PI * 2); g.fill();
    }
  }
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
