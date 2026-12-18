# Footage recorder and the YouTube cut

Records game footage for the YouTube video, and puts the video together. It runs inside the
game page, in a browser, and saves everything into `media/footage/`. (That folder holds
several GB of video: keep it out of git.)

## How it works

- **Frame by frame.** The recorder draws each video frame itself with the game's own
  renderer, one battle step (1/60 s) per frame at 1×, at 1920 × 1080 and 60 fps. It encodes
  each frame (H.264, 12 Mbit/s) before drawing the next. Nothing is dropped however busy the
  computer is, and the browser panel can be hidden. It runs at about 1.5–2× real time.
- **Sound, offline.** While a clip is drawn, every call the renderer makes to the sound code
  (shots, hits, explosions, engines, ambience, weather) is logged with its time instead of
  played. Afterwards the same calls are replayed into an offline audio context
  (`SS.audio.build`), so the clip's sound is the game's own, in sync to the frame. Nothing
  plays through the speakers. The music is the game's own tracks (`assets/music/`).
- **The same battles.** Clips are replays: the 18 highlight files, your two clips, and bot
  battles from a seed. Every replay plays exactly as it was recorded or found; each clip's
  note (`<clip>.json`) says how it ended, and whether that matches.
- **Off-screen canvas.** The renderer draws into an `OffscreenCanvas` while recording.
  Taking frames from the page's own canvas waits for the screen to refresh, about 17 ms a
  frame.

## Running it

1. Start the server: `node tools/footage/server.js` (port 8765, this computer only).
2. Open `http://localhost:8765/record` in Chrome (the Claude app's browser works: your two
   old clips only play exactly there, see the README's "Your older replays").
3. In the page's console:
   - `REC.run(SHOTS.all())`: every raw clip (about 70 minutes of footage).
   - `REC.run(SHOTS.montage)`: the three extra montage clips.
   - `EDIT.render()`: the YouTube cut, `media/footage/youtube-cut.mp4`, about 11 minutes.
   - `EDIT.render('test', ['Cold open', 'Bad luck'])`: only some parts.
4. Progress goes to the server's output and `media/footage/progress.log`.

`node tools/footage/mp4info.js media/footage/<file>.mp4` lists what's in a file (tracks,
length, frame sizes) without a video player.

## Files

| File | What it is |
| --- | --- |
| `server.js` | Serves the game, adds the recorder to `/record`, saves what the page sends |
| `takeover.js` | Loaded first on `/record`: stops the game's own frame loop, fixes the size at 1080p |
| `recorder.js` | `REC`: drawing a battle into an MP4, the sound log and offline mix |
| `shots.js` | `SHOTS`: the list of raw clips, and what each one follows |
| `edit.js` | `EDIT`: the YouTube cut (cards, charts, placeholders, music) and its script |
| `find_shots.js` | Searches bot battles for the extra shots (`harvest`, `hurricane`, `night`) |
| `mp4info.js` | Reads an MP4's tracks and frame sizes |

## What the cut gives you

- `youtube-cut.mp4`: the video, with game sound and music, and a magenta **PLACEHOLDER**
  slate wherever you add something (your face, the chat, an old screenshot). Each slate
  says what goes there and lasts as long as the line you say over it.
- `youtube-cut-voiceover.srt`: your lines, timed. Load it as subtitles in your editor (or
  VLC) and read along while you record the voice-over.
- `youtube-cut-guide.srt`: the placeholders and the lines together.
- `youtube-cut-timeline.md`: every piece in order, with its time, what it shows and what to
  add.
- `youtube-cut-script.md`: the whole script by part, to read from while recording.
- `youtube-cut-description.md`: what to paste into YouTube: titles, the description with
  chapters (from the cut's own times), tags, a comment to pin, and checks before publishing.

`EDIT.thumbnails()` writes `thumbnail-1.png` and `thumbnail-2.png` (1280 × 720): a close frame
of a big moment with the words on the left and space on the right for your face.

`PLAY_LINK` at the top of `edit.js`: set it to `true` once the game is online somewhere people
can play it. The outro and the description then say "link in the description"; until then they
ask viewers whether they'd play it.

`youtube-cut-review.md` (2 Dec 2026) says what was changed in the cut after a review, and why.
