# Team warm-ups

Warm-ups you and your friends record show up for everyone under **Warm-ups → Team warm-ups**.

## Add a warm-up

1. Open Encore and go to **Warm-ups → Record a warm-up**. Sing it clearly, one note at a time, in a quiet room.
2. Save it, then click **⬇ Download** to get the audio file (`.webm`, `.m4a`, ...).
   You can also use any `.mp3` / `.m4a` / `.wav` recorded on your phone.
3. On GitHub, open the `warmups/` folder, click **Add file → Upload files**, and upload the audio file.
4. Edit `manifest.json` and add an entry for it:

```json
{
  "warmups": [
    {
      "title": "Sirens on 'oo'",
      "file": "sirens-oo.m4a",
      "description": "Slide from low to high and back, light and easy.",
      "by": "Your name"
    }
  ]
}
```

Separate entries with commas. `file` must match the uploaded file name exactly.

When someone opens the warm-up, Encore finds the notes automatically. They press **Listen** to hear your recording, then **Your Turn** to sing it back and get scored.

**Tip:** Single, clear sung notes work best. Pitch scoring can't follow sirens and slides very well, but they're still useful for people to listen to and copy.
