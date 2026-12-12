# Meme Matcher — Stall Runbook (Release 1, Step 17)

Everything a stall volunteer needs. Keep this open on the stall laptop.

## 1. Hardware checklist (before doors open)

- [ ] **Laptop** plugged into mains (ignore battery warnings), brightness max.
- [ ] **Webcam** at eye level, ~0.8–1.2 m from the visitor spot, angled
      slightly down at the face. Tape a floor mark: "stand here".
- [ ] **Lighting:** light on the visitor's *face*, not behind them. A window
      behind the visitor = black silhouette. A desk lamp aimed at the face
      from the front-side works.
- [ ] **Speaker** loud enough for a noisy hall; test one reveal clip at
      arm's length. Volume/mute: the player has an on-screen Mute button
      and the **M** key.
- [ ] **Network:** the stall build is fully offline after the first load
      (service worker caches the shell, model and pack — Step 14). Still,
      do one online load at setup so the cache is warm.

## 2. Build and start

```bash
npm ci            # once, when the code changes
npm run build     # production build
npm run start     # serves http://localhost:3000
```

Then open the **kiosk URL** in Chrome:

```
http://localhost:3000/?kiosk=1
```

Kiosk mode (`?kiosk=1`): fullscreen on Start, screen stays awake, cursor
hides after 3 s idle, idle visitors fall back to the attract screen after
20 s. Press **F** for fullscreen anytime, **M** to mute, **Space**/Enter to
start.

## 3. During the event

- **Crowded?** The player locks onto one face (gold "TRACKING YOU" box).
  Visitors who aren't framed should step into the box.
- **Face too weak?** "Pull a face!" needs an exaggerated expression held
  ~0.5 s. Coach: "bigger — like you're shouting at a cricket umpire".
- **Debug overlay (staff only):** sign in at `/admin` once, then press
  **D** on the player to see live values + nearest memes.

## 4. When things break

| Symptom | Fix |
|---|---|
| Camera frozen / black video | Reload the page (`Ctrl+R`). If it persists, unplug/replug the webcam, reload again. The app detects a dead stream and shows the camera-error screen with Retry. |
| Camera blocked screen | Click the camera icon in the address bar → Allow → Retry. (Chrome: `chrome://settings/content/camera`.) |
| "Loading model…" forever | You are probably offline before the first cache. Connect once, reload, then offline is fine. Cancel button returns to intro. |
| No sound | Press **M**/Mute button (unmute). Check OS volume. Autoplay unlock happens on the Start click — don't restart mid-flow without clicking Start again. |
| Confused visitor, wrong state | Press **Esc**? No — use the on-screen Cancel/Retry, or reload. State always recovers to intro. |
| Page running for hours gets slow | Every ~2 hours, reload the tab (kiosk auto-recovers). Optional: `npm run soak-test -- --minutes=30` before the fest to prove heap stays flat. |

## 5. Adding memes live

1. On the stall laptop browser, go to `http://localhost:3000/admin` and
   sign in (`ADMIN_PASSWORD` from `.env.local`).
2. Drag an image + audio **pair with the same filename stem**
   (`name.jpg` + `name.mp3`, each ≤150 KB, audio ≤6 s, clear front face).
   The face signature is measured automatically from the still.
3. The chip must read **"✓ Ready"** — fix "No face" with a clearer photo.
4. Fill Film + Caption, click Upload. Reload the player tab; the new meme
   is live immediately (no rebuild).

See `docs/meme-prep.md` for the full prep guide.

## 6. Backup and restore

```bash
node scripts/backup-pack.mjs          # → backups/sample-<timestamp>/
node scripts/backup-pack.mjs sample   # explicit pack id
node scripts/restore-pack.mjs backups/sample-<timestamp>
```

- Back up **before** a big admin session (adding/removing many memes).
- Restore moves the current pack aside to
  `data/packs/sample.pre-restore-<timestamp>` first, so a bad restore is
  reversible. Add `--force` to skip the safety copy.
- `backups/` is not committed to git — copy it to the organiser's drive.

## 7. One-page troubleshooting card (print me)

```
MEME MATCHER — STAFF CARD
──────────────────────────────
Black camera?    Reload page. Still black → replug webcam, reload.
Camera blocked?  Address-bar camera icon → Allow → Retry.
Stuck loading?   Press Cancel, then Start again.
No sound?        M key / Mute button. Check speaker volume.
Wrong meme?      Exaggerate more, hold 1 second. Staff: press D.
Face not found?  Face the camera, front light, no backlight.
Everything dead? Reload ?kiosk=1 page. Check server: npm run start.
Admin:           /admin — pairs must share a filename stem.
```

## 8. Before the fest (15-minute rehearsal)

1. `npm run build && npm run start`, open `/?kiosk=1`, play 3 rounds.
2. Pull **M** (mute) mid-reveal; press **F** twice.
3. Block the camera permission → denied screen reads clearly → Retry.
4. Admin: add one test meme pair → chip "✓ Ready" → playable after reload.
5. `node scripts/backup-pack.mjs` → delete a meme → restore → meme back.
6. DevTools (F12) → Network → Offline → hard reload → intro still works.
7. Leave it running 10 minutes; heap (§ debug page) should not climb.
