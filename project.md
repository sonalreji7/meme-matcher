# Meme Matcher: PROJECT.md

Read this file and PROGRESS.md at the start of every session. They are the source of truth, not chat history.

## 1. Product
Meme Matcher is a camera game. A visitor shows an expression; the app reads it on-device with MediaPipe Face Landmarker, finds the closest meme in a library (first pack: famous Malayalam memes), and shows it beside the live camera feed while its audio line plays.
Two audiences: (a) visitors at a college tech-fest exhibition stall (kiosk, big screen, noisy hall, queue, 30-second attention span); (b) anyone opening the public link later on a phone.
Only organizers can add memes (password-protected admin). Visitors never upload anything.

## 2. Non-negotiables
- No camera frame, image or face data ever leaves the device. No face analytics.
- Must work fully offline on the stall laptop after one online build.
- Every failure has a plain-language screen with a next step. No blank screens, no alerts.
- Core logic is pure TypeScript with unit tests; React/Next is only the shell.
- Accessible: keyboard operable, visible focus, reduced-motion respected, contrast AA, live-region status.
- Credit every meme's film. Keep a takedown contact on the public site.

## 3. Stack
Next.js (latest stable, App Router) + TypeScript strict. React. CSS Modules + CSS variables (no UI framework). Zod for schemas. @mediapipe/tasks-vision (self-hosted wasm and model in /public/mediapipe). Vitest for unit tests, Playwright for e2e (Chromium fake camera). ESLint + Prettier. GitHub Actions CI. Deploy target Vercel; storage driver "fs" locally, "blob" (Vercel Blob) on Vercel.
Rule: before using any Next.js API (middleware/proxy, route handlers, fonts, headers) check the docs for the INSTALLED version. Do not assume names from memory. Pin exact versions via the lockfile.
MediaPipe runs only in the browser: load it with a dynamic import inside a client component or service, never at module top level, never on the server.

## 4. Directory layout
```
src/
  core/        pure TS, no DOM, no React, no Node APIs
    features.ts      blendshapes -> 14-number vector
    matcher.ts       scoring, top-K weighted pick, recent-skip
    pack-schema.ts   Zod schemas + types for pack.json
    settings.ts      Zod schema + defaults for tuning values
    machine.ts       player state machine (reducer, typed events)
  services/    browser-only, small, each with an interface
    camera.ts  face.ts  audio.ts  pack-client.ts  kiosk.ts  i18n.ts
  server/      server-only
    storage/ (types.ts, fs-driver.ts, blob-driver.ts, index.ts)
    auth.ts  validate-upload.ts
  app/
    layout.tsx  page.tsx (player)  debug/page.tsx
    admin/ (login, dashboard)
    api/admin/(login|logout|upload|pack|settings)/route.ts
    api/media/[...path]/route.ts   (fs driver only: serves uploaded media)
  components/  Screen*.tsx, HoldRing, RevealCard, StatusLine, ErrorScreen, ...
  messages/    en.json  ml.json
scripts/  fetch-mediapipe.mjs  validate-pack.ts  make-placeholder-pack.ts
tests/    unit/  e2e/  fixtures/
data/     packs/ (fs driver storage, gitignored except the sample)
```

## 5. Player state machine (src/core/machine.ts)
States: `boot, intro, requestingCamera, loadingModel, ready, holding, revealing, cooldown, attract` and errors `errCameraDenied, errCameraMissing, errModel, errPack, errUnsupported, errOffline`.
Events: START, CAMERA_OK, CAMERA_DENIED, CAMERA_MISSING, MODEL_OK, MODEL_FAIL, PACK_OK, PACK_FAIL, FRAME(vector|null), HOLD_DONE, MATCHED(meme), AUDIO_ENDED, COOLDOWN_DONE, IDLE_TIMEOUT, RETRY.
Rules: the reducer is pure and fully unit-tested; timers and side effects live in a controller hook, not in the reducer. Every error state has a Retry that returns to the right earlier state.
Flow: intro -> requestingCamera -> loadingModel (pack loads in parallel) -> ready -> holding -> revealing -> cooldown -> ready. In kiosk mode ready -> attract after idle timeout.

## 6. Matching (src/core/matcher.ts)
- Feature vector (14, each 0..1): browDown, browInnerUp, browOuterUp, eyeBlink, eyeSquint, eyeWide, jawOpen, mouthSmile, mouthFrown, mouthPucker, mouthFunnel, cheekPuff, noseSneer, mouthPress. Left/right pairs are averaged. The SAME function builds live vectors and meme signatures.
- Live vector: exponential smoothing (settings.smoothing), then multiplied by settings.gain (visitors are less exaggerated than memes), clamped to 0..1.
- Ignore the frame when sum(vector) < settings.minExpressiveness (neutral face).
- Hold: the vector must stay within settings.stableTolerance of an anchor vector for settings.holdMs.
- Score: weighted Euclidean (per-feature weights in settings). Pick among the settings.topK nearest, weighted by 1/(d+0.05); skip the last settings.recentSkip played ids unless the pool would drop below topK; return null if nearest distance > settings.maxDistance.
- The scoring function sits behind an interface so cosine or blended scoring can be swapped in during tuning.
- All numbers live in `settings` (Zod-validated, defaults in code, overridable per pack in pack.json so tuning needs no redeploy).

## 7. Pack format (pack.json, schemaVersion 1)
```
{ schemaVersion: 1, packId, name, updatedAt, featureNames: [14 names],
  settings?: Partial<Settings>,
  memes: [{ id (slug), title, titleMl?, film, year?, caption (the spoken line, shown as subtitle),
            tags: string[], enabled: boolean,
            image: { src, width, height }, audio: { src, durationMs },
            signature: number[14] }] }
```
Validation (Zod + scripts/validate-pack.ts, also run in CI): unique ids; signature length equals featureNames length and values in 0..1; image <= 150 KB, audio <= 150 KB and <= 6 s; files exist; film present; warn when two signatures are closer than 0.1 or when one tag family has more than 30 percent of memes.
Media URLs are resolved through one helper `mediaUrl(src)` so the storage driver can change without touching UI.

## 8. Storage drivers (src/server/storage)
Interface `PackRepository`: `getPack()`, `putMeme()`, `removeMeme()`, `updateSettings()`, `mediaUrl(src)`.
- `fs` driver (local stall): reads and writes under ./data/packs/<packId>; writes are atomic (temp file then rename) and bump updatedAt; media served by /api/media/[...path] (files added after `next build` are NOT served from /public in production, so do not rely on /public for uploads).
- `blob` driver (Vercel): Vercel Blob for media and pack.json; mediaUrl returns Blob URLs.
- Select with env STORAGE_DRIVER=fs|blob. The default sample pack in the repo is copied to ./data on first run.

## 9. Admin (password protected, server verified)
- ADMIN_PASSWORD and SESSION_SECRET from env. Login route sets a signed httpOnly, sameSite=strict, secure (in production) cookie. Route-level and middleware/proxy checks both enforce it; every /api/admin route re-verifies the session itself.
- Login attempts rate-limited (in-memory is fine for v1).
- Dashboard: drag-and-drop image + audio pairs (pair by filename), client-side signature extraction (Face Landmarker IMAGE mode), editable title/film/caption/tags, preview + play, enable/disable, remove, "test with my face" panel using the live matcher, duplicate and coverage warnings, tuning sliders for settings with live preview.
- Server re-validates every upload: MIME sniffing, size limits, signature shape, slug collision, then writes through PackRepository.

## 10. UX spec
Principle: the visitor never wonders what to do next.
- Intro: product name, one-line instruction, big Start button, privacy line ("Your camera stays on this device."), language toggle EN / മലയാളം.
- Loading: determinate progress where possible (model, pack), friendly copy.
- Ready: mirrored camera with a soft face guide, status line ("Pull a face!"), subtle hint text rotates every 6 s.
- Holding: ring around the video fills over holdMs; status "Hold it...".
- Reveal: meme zooms in (respecting reduced motion) beside the camera, title + film + caption subtitle, match percentage, audio plays; a Mute button is always visible.
- Cooldown: "Go again" prompt; the next face resets the flow.
- Attract (kiosk): looping demo state with big text inviting people; any face in frame wakes it.
- Errors: icon + one sentence on what happened + one step to fix + Retry. Camera denied explains how to re-allow it in the browser.
- Kiosk mode (`?kiosk=1`): fullscreen on Start, screen wake lock, hidden cursor, no text selection, context menu off, idle reset 20 s, auto-recover when the camera stream ends.
- Keyboard: Space/Enter start, M mute, F fullscreen, D debug overlay (dev + admin only).
- Landscape: camera left, meme right. Portrait phones: stacked.

## 11. Design tokens
Direction: Kerala festival, not generic tech. Kasavu gold border as the one memorable element (double gold line around the two main panels).
Colors: leaf #0e3b2e (base), leaf-2 #164d3c (panels), kasavu gold #e0b44c (accents, borders), chilli #d6402f (primary button), coconut #fff7e0 (text). Check AA contrast for every pair used.
Type: a Malayalam-capable pair via next/font (self-hosted at build, works offline), e.g. Anek Malayalam for headings and Noto Sans Malayalam for body. Fluid sizes with clamp. Heavy weight for the status line; readable from 3 m at the stall.
Motion: one orchestrated moment only (the reveal). No scattered hover or entrance effects.

## 12. Security and privacy
Security headers in next.config: Permissions-Policy (camera=(self), microphone=(), geolocation=()), X-Content-Type-Options, Referrer-Policy, a strict CSP (allow 'wasm-unsafe-eval' and worker blob: only if MediaPipe needs them; verify by testing). No third-party scripts. No cookies on the public player. Admin cookie only after login.
Public site includes a Credits and Takedown page listing every film credit and a contact address.

## 13. Quality gates (definition of done)
- `npm run lint && npm run typecheck && npm test && npm run validate-pack && npm run build` all pass in CI.
- Unit coverage: features, matcher, schema, machine.
- e2e (Playwright, Chromium fake camera): intro -> ready; denied-camera screen; offline reload works.
- Performance: frame loop >= 24 fps on a mid-range phone and 30 fps on the stall laptop; initial JS (excluding MediaPipe, lazy loaded) under 200 KB gzipped; 30-minute soak with no growth in memory or dropped audio.
- Lighthouse accessibility >= 95, best practices >= 95.
- Manual device matrix: stall laptop, one Android phone, one iPhone (Safari), one low-end phone.
- Offline test: disable network, hard reload, game still works.

## 14. Releases
R1 Stall (local `next start`, fs driver, 30-50 memes, kiosk, offline).
R2 Public (Vercel, blob driver, share card + QR, anonymous play counts by meme id only, credits/takedown page, PWA install).
R3 Extras (opt-in "Roast me" with a vision model, per-visitor baseline calibration, two-player battle mode, expression-family hints).

## 15. Working agreement for the coding agent
1. One step at a time. Never start the next step without my go-ahead.
2. Small diffs. Files under about 200 lines. Do not rewrite whole files unless asked.
3. Read only the files you need. If you lose context, re-read PROJECT.md and PROGRESS.md.
4. Write tests with the code. Run lint, typecheck and tests before saying a step is done.
5. After each step: append 3 to 6 lines to PROGRESS.md (done, how to test, known issues, next), commit with a conventional message, give me exact test instructions, then STOP.
6. Ask before adding any dependency not listed here. Explain why.
7. Never hide a failure. If something cannot be verified in your environment (camera, device), say so plainly.
