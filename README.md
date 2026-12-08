# 🎤 Encore: sing better every day

A singing practice website for warm-ups, song practice and All-County / All-State audition prep.
Encore listens to your voice through the microphone, tracks your pitch live, scores every note,
and gives coaching tips.

Everything runs **inside the browser**: no server, no accounts, no API keys.
Pitch detection (the YIN algorithm) and the Coach run on the user's own device, and songs and
recordings are saved only on that device.

## Features

| Section | What it does |
|---|---|
| **Warm-ups** | 6 guided warm-ups that move up/down by half steps, **team warm-ups** you record and add to the repo, and **my recordings** anyone can record in the app |
| **Your Turn** | On every exercise: **Listen** first, then **Your Turn**. You see your pitch line against the target notes, then get a score and Coach tips |
| **Songs** | Upload an audio file. Encore finds the melody so you can practice **phrase by phrase** or sing the **whole song** with the track |
| **All-County & All-State** | Scales (major / minor / chromatic / arpeggio), **sight-singing** with a new melody on a staff every time, **tonal memory**, **mock audition** with a recording of your take, and an audition checklist |
| **Tuner & Range** | Live note and cents meter. The range finder suggests your voice part |
| **Progress** | Streaks, session history and personal bests |
| **Light & dark** | Colorful light mode by default, original dark mode with the moon/sun button or in Settings |

## Putting it online (GitHub Pages)

1. On GitHub: **Settings → Pages**.
2. Under *Build and deployment*, pick **Deploy from a branch**, choose the `main` branch and the `/ (root)` folder, then **Save**.
3. After a minute the app is live at `https://<username>.github.io/encore/`.

The microphone only works on `https://` pages (GitHub Pages is https) or `localhost`.

## Running it on your computer

Browsers don't run this kind of app (JavaScript modules) straight from a double-clicked file,
so start a tiny local server in this folder:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Adding team warm-ups

See [`warmups/README.md`](warmups/README.md).

## Files

```
encore/
  index.html          page shell + navigation
  css/style.css       all styling
  js/app.js           pages and navigation
  js/session.js       Listen / Your Turn engine, scoring, Coach
  js/audio.js         pitch detection, mic, guide synth, melody extraction
  js/lane.js          the pitch-lane canvas
  js/music.js         notes, warm-ups, scales, sight-singing generator, staff drawing
  js/store.js         settings, history, saved songs and recordings
  warmups/            team warm-up audio + manifest.json
```

## Good to know

- **Use headphones** when singing along with a track, so the mic only hears you.
- Melody finding from uploads works best on **one voice**: a cappella, vocal-only, or part-learning tracks.
  Full band mixes confuse it.
- **Octave-free scoring** (on by default) lets everyone sing in a comfortable octave.
