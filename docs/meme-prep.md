# Meme prep guide — how to prepare memes for Meme Matcher

You add memes through the **admin dashboard** (`/admin` → login → drop files).
This page tells you exactly what to prepare so uploads succeed the first time
and matching feels right at the stall.

## 1. The pair rule (most important)

Every meme is an **image + audio pair with the identical base filename**:

```
shocked.jpg   +   shocked.mp3
laughing.png  +   laughing.mp3
```

- Same base name (`shocked`), any extension.
- Drop both files together on the dashboard; they pair automatically.
- The **image** is what visitors see at reveal **and** what the face
  signature is extracted from.
- The **audio** is the meme's spoken line (plays during reveal).

## 2. Image requirements

| Rule                                 | Why                                                                                       |
| ------------------------------------ | ----------------------------------------------------------------------------------------- |
| Clear, front-facing face, well lit   | Signature extraction needs a detectable face — "No face found" means retake/crop closer   |
| One face only, fairly large in frame | The matcher reads the dominant expression                                                 |
| Exaggerated expression               | Visitors exaggerate less than actors; strong stills match better (gain helps, see tuning) |
| ≤ 150 KB                             | Hard limit (server rejects larger)                                                        |
| JPG / PNG / WebP ok                  | Resize/compress before upload if needed                                                   |

Good stills: the iconic frame itself, cropped to the face + a little context.
Avoid: tiny faces in wide shots, profile views, sunglasses/masks, text-heavy
frames (the face reader ignores text, but visitors read it at the stall —
keep captions to the subtitle line instead).

## 3. Audio requirements

| Rule                                   | Why                                                       |
| -------------------------------------- | --------------------------------------------------------- |
| The actual spoken line, loud and clear | It's the payoff sound; noisy-hall intelligibility matters |
| ≤ 150 KB and ≤ ~6 seconds (aim ≤ 5 s)  | Hard limits; short lines = snappy reveal                  |
| mp3 / wav / ogg / m4a ok               | mp3 at 64–96 kbps mono is plenty                          |
| Trim silence at both ends              | Dead air kills the comic timing                           |

Tip: record/extract the line, then trim to the words only.

## 4. Metadata you fill in per meme (dashboard form)

- **Meme ID (slug)** — lowercase letters/digits/hyphens, e.g. `shocked-1`.
  Auto-filled from the filename; duplicates prompt to replace.
- **Title** — short label shown at reveal.
- **Film (required)** — credit every meme's film. Include the year too.
- **Caption** — the spoken line, shown as subtitle. Keep it short.
- **Tags** — comma-separated families (`shocked`, `laughing`…). Aim for a
  spread: no single tag should cover >30% of the pack (the dashboard warns).

## 5. Workflow

1. Prepare pairs in one folder (identical base names).
2. `npm run dev` → open http://localhost:3000/admin → log in
   (`ADMIN_PASSWORD` from your `.env.local`).
3. Drag the whole folder (or a batch) onto the dropzone.
4. Fix any red chips: _No face found_ (better still), _Missing audio_ (rename
   to match), _Too large_ (compress).
5. Fill Title / Film / Caption / Tags → **Upload meme**.
6. Open http://localhost:3000 and play: pull the matching face and check the
   reveal + audio.

Repeat per meme. **15+ real memes** before trusting the default tuning.

## 6. Tuning after real memes (dashboard → Tuning / Test with my face)

- **Test with my face** shows the nearest 3 memes + distances live.
  Pull each target expression and check it's #1 (or in the top 3).
- **Gain ↑** if visitor faces feel "weaker" than stills (default 1.2).
- **Min expressiveness ↑** if neutral faces trigger matches (default 0.9).
- **Max distance ↓** if far-fetched matches appear (default 1.2).
- **Hold time** 500 ms default; raise if accidental triggers annoy queue play.
- Save → writes into `pack.json` settings; **no redeploy needed**, and the
  stall build picks it up on next page load.

## 7. Copyright & takedown

Stills/quotes stay credited to their film on every reveal. Release 2 adds a
public Credits/Takedown page with a contact address. Keep the film credit
accurate for every meme you add.
