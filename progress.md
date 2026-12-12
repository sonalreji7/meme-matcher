# Meme Matcher: agent prompt pack

How to use
1. Make an empty repo folder. Put PROJECT.md in it.
2. Paste Prompt 0. Wait for "ready".
3. Paste ONE step at a time. Test it yourself. Commit. Only then paste the next.
4. If the agent slows down or gets confused, start a fresh session and paste: "Read PROJECT.md and PROGRESS.md, then continue with Step N."

---------------------------------------------------------------
## Prompt 0 (paste once)
```
You are the lead engineer for "Meme Matcher". Read PROJECT.md in full now.
Follow section 15 (Working agreement) strictly: one step at a time, small diffs, tests with code, update PROGRESS.md, commit, tell me how to test, then STOP.
Do not write any code yet. Reply with: (1) a 6-line summary of the product, (2) any ambiguity or risk you see in PROJECT.md, (3) the word "ready".
```

---------------------------------------------------------------
# RELEASE 1: STALL

## Step 1: Scaffold and tooling
```
Step 1. Create the Next.js app (App Router, TypeScript strict, ESLint, src/ directory, no Tailwind) in this folder.
Add Prettier, Vitest, Playwright (install only, no tests yet), Zod.
Create the directory layout from PROJECT.md section 4 with placeholder files only.
Add npm scripts: dev, build, start, lint, typecheck, test, test:e2e, validate-pack (stub), format.
Add .editorconfig, .gitignore (ignore data/ except data/packs/sample), .env.example (ADMIN_PASSWORD, SESSION_SECRET, STORAGE_DRIVER=fs).
Add .github/workflows/ci.yml running lint, typecheck, test, validate-pack, build.
Create PROGRESS.md. The home page shows "Meme Matcher" only.
Done when: npm run lint, typecheck, test and build all pass. Stop.
```

## Step 2: Types, settings and pack schema
```
Step 2. In src/core implement settings.ts (Zod schema + defaults: smoothing 0.4, gain 1.2, minExpressiveness 0.9, stableTolerance 0.3, holdMs 500, topK 3, recentSkip 8, maxDistance 1.2, cooldownMs 800, idleResetMs 20000, per-feature weights all 1) and pack-schema.ts (PROJECT.md section 7) exporting inferred TS types.
Write unit tests: valid pack passes; each of these fails with a clear message: wrong signature length, value above 1, duplicate id, missing film, audio longer than 6000 ms, bad slug.
Do not touch UI. Stop.
```

## Step 3: Features and matcher (pure core)
```
Step 3. Implement src/core/features.ts: the 14 feature names, the left/right averaging map, and toVector(blendshapeCategories) which accepts MediaPipe's categories array ({categoryName, score}[]) and returns number[14] (missing names count as 0).
Implement src/core/matcher.ts: smooth(prev, next, alpha), applyGain(vec, gain), expressiveness(vec), distance(a, b, weights), pickMeme(vec, memes, opts) exactly as PROJECT.md section 6, with the scorer behind an interface and a seedable random function for tests.
Tests: nearest chosen when topK is 1; recent ids skipped; fallback when the pool is too small; null when beyond maxDistance; deterministic with a seeded random; neutral vector rejected by expressiveness.
No DOM, no React. Stop.
```

## Step 4: State machine
```
Step 4. Implement src/core/machine.ts: a pure reducer `reduce(state, event, ctx)` with the states and events in PROJECT.md section 5. Keep side effects out; export a table of allowed transitions.
Tests: the full happy path; each error state and its RETRY target; IDLE_TIMEOUT only works from ready in kiosk mode; events that make no sense in a state are ignored without throwing.
Also write docs/state-machine.md with a Mermaid diagram generated from the transition table. Stop.
```

## Step 5: Camera and face services plus debug page
```
Step 5. Implement src/services/camera.ts (getUserMedia with front camera, typed errors for denied / missing / in-use, a stop() that releases tracks, an 'ended' callback) and src/services/face.ts (dynamic import of @mediapipe/tasks-vision inside the function only, self-hosted wasm and model paths from /mediapipe, GPU delegate with CPU fallback, detectForVideo wrapper returning the 14-number vector or null).
Write scripts/fetch-mediapipe.mjs that copies the wasm folder from node_modules into public/mediapipe/wasm and downloads face_landmarker.task into public/mediapipe/. Document it in the README. Gitignore the model, keep the script.
Build /debug: Start button, mirrored camera, a live table of the 14 values and their sum, FPS counter.
Tell me what values I should see for a smile, open mouth, raised brows. Stop.
```

## Step 6: Pack tooling and sample pack
```
Step 6. Implement scripts/validate-pack.ts (PROJECT.md section 7 checks, human-readable output, non-zero exit on error, warnings for near-duplicates and tag imbalance) and scripts/make-placeholder-pack.ts which generates data/packs/sample with 4 placeholder memes (simple generated images, short beeps via a generated WAV) with hand-set signatures for: shocked, laughing, angry, sad.
Implement src/services/pack-client.ts: fetch pack.json, validate with Zod, resolve media through mediaUrl(), return typed errors.
Unit tests for the validator against good and bad packs in tests/fixtures. Stop.
```

## Step 7: Audio service
```
Step 7. Implement src/services/audio.ts: one persistent HTMLAudioElement reused for all playback, unlocked by the first user gesture (Start), play(src) returns a promise that resolves on ended or error, stop(), setMuted(), and prefetch(srcs) that warms the HTTP cache for the next likely clips without playing them.
Never allow two clips to overlap. Handle play() rejection (autoplay policy) by reporting a typed error.
Add a small test page section in /debug with buttons to play the sample clips, mute, and stop. Unit-test the pure parts with a mocked element. Stop.
```

## Step 8: Player UI v1 (the main experience)
```
Step 8. Build the player at / using the state machine, services and settings. Follow PROJECT.md section 10 and 11 for screens and design tokens.
Create components: ScreenIntro, ScreenLoading, VideoPanel (mirrored, face guide, HoldRing), RevealPanel (image, title, film, caption subtitle, match percentage), StatusLine (aria-live), MuteButton.
A controller hook owns timers and side effects and dispatches events; components stay presentational.
Use next/font for the Malayalam-capable pair. Respect prefers-reduced-motion. Landscape side by side, portrait stacked.
i18n: src/services/i18n.ts plus messages/en.json and messages/ml.json with a language toggle on the intro screen. Use clearly marked placeholder Malayalam strings and list them for me to review.
Done when the full happy path works with the sample pack. Stop and give test steps.
```

## Step 9: Error handling and resilience
```
Step 9. Implement every error screen from PROJECT.md section 5 and 10 (camera denied with browser-specific re-allow steps, no camera, model failed, pack failed, unsupported browser, offline) with icon, one-sentence cause, one fix step, Retry.
Add: camera stream 'ended' recovery, tab-hidden pause (stop frame loop, resume on visible), face-lost handling, and a global error boundary that shows a friendly screen instead of a blank page.
Write Playwright e2e tests: denied camera shows the denied screen; fake camera reaches ready. Stop.
```

## Step 10: Storage layer and admin auth
```
Step 10. Implement src/server/storage: types.ts (PackRepository), fs-driver.ts (atomic writes, updatedAt bump, copy sample pack to ./data on first run), index.ts (select by STORAGE_DRIVER). Implement GET /api/media/[...path] for the fs driver with path-traversal protection, correct content types, and caching headers.
Implement admin auth (PROJECT.md section 9): login/logout routes, signed httpOnly cookie, middleware or proxy check (verify the correct file convention in the installed Next.js docs), re-verification inside each admin route, in-memory rate limiting on login.
Change the player to read the pack through the repository. Unit-test auth helpers and path protection. Stop.
```

## Step 11: Admin dashboard
```
Step 11. Build /admin: login page and dashboard.
Dashboard: drag-and-drop zone for image + audio pairs (pair by filename), client-side signature extraction using the same face service in IMAGE mode, editable title/film/caption/tags, preview and play, enable/disable, remove, status chips (Ready, No face found, Missing audio, Too large).
POST /api/admin/upload: server-side validation (MIME sniffing, size limits, signature shape, slug collision) then write through PackRepository.
Show duplicate-signature and tag-coverage warnings using the validator logic. Stop and give me test steps.
```

## Step 12: Admin test-with-my-face and tuning
```
Step 12. Add to the dashboard: (a) "Test with my face": live camera + the real matcher against the current pack, showing the nearest 3 memes with distances; (b) tuning sliders for settings (gain, minExpressiveness, holdMs, topK, maxDistance, weights) with live preview, saved into pack.json settings via /api/admin/settings.
Add the debug overlay (key D) to the player when an admin session exists: live 14 values, sum, nearest 3 with distances, hold progress.
Do not change default values. Stop so I can tune with real memes.
```

## Step 13: Kiosk mode
```
Step 13. Implement src/services/kiosk.ts and the ?kiosk=1 behaviour from PROJECT.md section 10: fullscreen on Start, screen wake lock (with graceful fallback), hidden cursor, no selection, context menu disabled, idle timeout to the attract screen, face-in-frame wakes it, nightly-safe: if the page runs for hours, no memory growth.
Build the attract screen. Add a 30-minute soak test script (headless fake camera) that logs JS heap and fps every minute. Stop.
```

## Step 14: Offline and caching
```
Step 14. Make the app work fully offline after the first load: service worker that precaches the app shell, fonts, /mediapipe files, pack.json and meme media (stale-while-revalidate for the pack, cache-first for media). Implement without adding a dependency if reasonable; otherwise propose one and wait for my approval.
Bust caches using pack updatedAt and the build id. Add an "Offline ready" indicator in the debug page.
Playwright test: load online, go offline, hard reload, reach ready. Stop.
```

## Step 15: Security, performance, accessibility pass
```
Step 15. Add security headers and a strict CSP in next.config (test MediaPipe still runs; loosen only what is required and document why). Run Lighthouse on / and fix everything below 95 in accessibility and best practices. Check contrast for every token pair. Verify keyboard-only use of the whole flow. Check bundle size against the 200 KB budget and lazy-load anything heavy.
Write docs/quality-report.md with before/after numbers. Stop.
```

## Step 16: End-to-end tests and CI hardening
```
Step 16. Add Playwright e2e with Chromium fake-camera flags and a face video fixture where possible: happy path to reveal, denied camera, offline reload, admin login rejects wrong password, admin upload rejects an oversized file.
Make CI run unit, e2e (headless), validate-pack and build, and fail on lint warnings. Add a PR template with the quality-gate checklist from PROJECT.md section 13. Stop.
```

## Step 17: Stall rehearsal kit (Release 1 complete)
```
Step 17. Write docs/stall-runbook.md: hardware checklist (laptop, webcam placement, front lighting, speaker level), how to build and start (npm run build, npm start, kiosk URL), what to do when the camera freezes, how to add memes live, how to restore a backup of data/packs, a printed one-page troubleshooting card.
Add scripts/backup-pack.mjs and scripts/restore-pack.mjs. Tag release v1.0.0. Stop.
```

---------------------------------------------------------------
# RELEASE 2: PUBLIC ON VERCEL

## Step 18: Blob storage driver
```
Step 18. Implement src/server/storage/blob-driver.ts using Vercel Blob (check the current SDK docs) behind the same PackRepository interface, including mediaUrl(). Writes must be safe against concurrent admin saves (version check on pack.json). Add a migration script that uploads data/packs/<id> to Blob.
Tests with a mocked SDK. Do not deploy yet. Stop.
```

## Step 19: Deployment
```
Step 19. Prepare the Vercel deployment: environment variables documented, STORAGE_DRIVER=blob, admin protected, preview deployments use a separate Blob store, headers verified in production. Write docs/deploy.md with exact click-by-click steps, a rollback procedure, and a post-deploy smoke checklist. Stop.
```

## Step 20: Share card and QR
```
Step 20. Add a Capture button on the reveal screen that composes camera frame + meme + title into one PNG on a canvas, saved locally (nothing uploaded), plus a "Scan to play" QR for the public URL on the attract screen and the end of the reveal. Add a clear consent note on the capture button. Stop.
```

## Step 21: Anonymous play counts
```
Step 21. Add optional anonymous counters: on each reveal send ONLY {memeId, date bucket} to /api/event (no IP storage, no user agent, no face data). Show a ranking of most-played memes in the admin dashboard. Add a clear opt-out switch via env var. Document exactly what is and is not collected on the Credits page. Stop.
```

## Step 22: Credits, takedown and PWA
```
Step 22. Build /credits (every meme: title, film, year if known) and a takedown contact block; add a PWA manifest and install prompt handling; add Open Graph tags with a generated preview image. Stop.
```

## Step 23: Device matrix and release
```
Step 23. Produce docs/device-test-matrix.md as a table I fill in: stall laptop, Android mid-range, Android low-end, iPhone Safari, iPad. Columns: camera, model load time, fps, audio unlock, offline, kiosk. Fix any issue I report one by one. Tag v2.0.0 when all rows pass. Stop.
```

---------------------------------------------------------------
# Optional (Release 3), one prompt each
- Roast mode: opt-in button, sends one frame to a vision model for a short playful roast of the EXPRESSION (never appearance), shown as text and spoken. Needs explicit consent text and a server route; keep it off by default.
- Baseline calibration: capture 1 s of neutral face on Start and subtract it so resting expressions do not bias matches.
- Battle mode: two faces, two scores, funniest match wins.
- Expression-family hints: show a small hint like "try shocked" when a family has no recent plays.

# Tips for you
- Commit after every step. Roll back instead of debugging a broken step for long.
- The matching feel needs real memes. Do Step 12 with at least 15 real ones before trusting the defaults.
- Collect memes in parallel from day one: one friend per 10 memes, identical filenames for image and audio, audio under 5 seconds, a clear front-facing face in the image.
