# Meme Matcher: PROGRESS

Source of truth with `project.md`. Append 3–6 lines after each step (PROJECT §15).

## Done
- Step 1 (scaffold): Next.js 16.5.1 App Router + TS strict + ESLint, `src/` layout,
  Vitest + Playwright (config only) + Zod + Prettier wired, npm scripts, CI workflow,
  `.env.example`, sample (empty) pack. Private GitHub repo created, first commit.
- Step 2 (schema): `src/core/settings.ts` + `pack-schema.ts` with defaults from the
  spec; unit tests for valid pack + 6 failure modes (signature length, value > 1,
  duplicate id, missing film, audio > 6000 ms, bad slug).
- Step 3 (matcher core): `src/core/features.ts` (14 features, L/R averaging map,
  `toVector` from MediaPipe categories) and `src/core/matcher.ts` (smooth, gain,
  expressiveness, weighted distance, top-K weighted pick with recent-skip, seedable
  RNG, scorer behind an interface). No DOM/React/Node in `src/core`.
- Step 4 (state machine): `src/core/machine.ts` pure reducer with all §5 states/
  events, RETRY table, kiosk idle; unit tests (happy path, errors, inapplicable
  events never throw) + `docs/state-machine.md` Mermaid diagram.
- Step 5 (camera/face): `src/services/camera.ts` (typed errors denied/missing/
  in-use, stop() releases tracks, ended callback) + `face.ts` (dynamic import
  only, self-hosted `/mediapipe` wasm+model, GPU→CPU fallback, detectForVideo /
  detectForImage). `scripts/fetch-mediapipe.mjs` copies wasm + downloads the
  3.6 MB model (both gitignored). `/debug` shows mirrored camera, live 14 values,
  sum, FPS.
- Step 6 (pack tooling): `src/core/validate-pack.ts` shared validator (schema +
  file existence/size + near-duplicate & tag-share warnings), CLI
  `scripts/validate-pack.ts`, `scripts/make-placeholder-pack.ts` (4 memes:
  shocked/laughing/angry/sad, generated PNGs + WAV beeps, hand-set signatures),
  `src/services/pack-client.ts` (fetch `/api/pack`, Zod-validate, mediaUrl()),
  `GET /api/pack` route. Sample pack validates clean.
- Step 7 (audio): `src/services/audio.ts` — one persistent element, gesture
  unlock, play() resolves on ended / settles quietly on stop or replay (no
  leaks, no overlaps), typed autoplay/load errors, mute, prefetch. Debug page
  gained play/mute/stop controls. Mocked-element unit tests.
- Step 8 (player UI v1): full game at `/` — intro (EN/മലയാളം toggle), loading,
  mirrored camera with face guide + hold ring, reveal panel (image, title, film,
  caption, match %), rotating hints, aria-live status, always-visible mute,
  keyboard (Space/Enter start, M mute, F fullscreen), landscape/portrait layout,
  Kerala-festival tokens + Anek/Noto Malayalam via next/font. Malayalam strings
  are placeholders pending native review (listed in ml.json `_note`).
- Step 9 (errors + resilience): every error state has icon + cause + one fix
  step + Retry (camera-denied explains re-allow in Chrome/Safari); camera
  `ended` → denied screen; tab-hidden pauses the frame loop; global error
  boundary. Playwright e2e written (fake-camera ready, denied screen, Space
  start) — browser binary not yet installed in this environment (see below).

## How to test
- `npm run dev` → http://localhost:3000 — the actual game. Start → allow camera
  → pull a face (big smile / shocked / angry / sad), hold ~0.5 s → meme reveal
  with beep + match %. Try: block camera permission (denied screen + Retry),
  press M (mute), F (fullscreen), Space on intro, EN/മലയാളം toggle, portrait
  (narrow window = stacked).
- `npm test` — 59 tests green. `npm run validate-pack` — ✓ valid (4 memes).
- `npm run lint && npm run typecheck && npm run build` — green.
- E2E (needs one-time browser download): `npx playwright install chromium`
  then `npm run test:e2e`.

## Known issues
- E2E not yet run green: Chromium binary missing here (`npx playwright install
  chromium` was blocked by the sandbox classifier). Tests themselves are
  written; run the two commands above to verify.
- `/api/pack` reads `data/packs/sample/pack.json` with node:fs (Turbopack
  tracing warning during build). Step 10 replaces with the storage driver +
  `/api/media`. Placeholder media is also copied to `public/packs/sample/`
  for dev serving until then.
- Kiosk extras (wake lock, cursor/selection/context-menu, soak test) land in
  Step 13; `?kiosk=1` currently only enables idle→attract + basic styling.
- Malayalam copy is machine placeholder text — needs a native-speaker pass.

- Step 10 (storage + auth): `PackRepository` + fs driver (atomic writes,
  updatedAt bump, sample seeded on first run) behind `STORAGE_DRIVER`;
  `GET /api/media/[...path]` with traversal protection; admin auth
  (`src/server/auth.ts`: env password, HMAC-signed httpOnly/sameSite=strict
  cookie, in-memory 10/min login rate limit); `src/proxy.ts` (Next 16
  renamed middleware → proxy, verified in installed docs) as optimistic
  gate with per-route re-verification; `/api/pack` now reads via repository.
- Step 11 (admin dashboard): `/admin/login` + `/admin/dashboard` —
  drag-and-drop image+audio pairing by filename, client-side IMAGE-mode
  signature extraction, editable title/film/caption/tags, preview/play,
  enable/disable/remove, status chips (Ready / No face / Missing audio /
  Too large), duplicate + coverage warnings. Server re-validates uploads
  (magic-byte MIME sniffing, 150 KB / 6 s limits, signature shape, slug
  collision) in `src/server/validate-upload.ts`.
- Step 12 (test + tuning): dashboard "Test with my face" (live camera,
  nearest 3 + distances) and tuning sliders persisted via
  `/api/admin/settings`; player debug overlay on key D (admin session
  only) showing 14 values, sum, nearest 3, hold progress.
- Bugfix (reported): black video after granting camera permission —
  getUserMedia resolved while no `<video>` was mounted (loading screens),
  dropping the stream. Stream is now kept in a ref and attached whenever
  the stage mounts.

## How to test (Batch 4)
- `cp .env.example .env.local` → set a real `ADMIN_PASSWORD` + random
  `SESSION_SECRET` → `npm run dev` → http://localhost:3000 play once to
  confirm the black-video fix (camera visible in ready).
- http://localhost:3000/admin → redirected to login → sign in → dashboard.
- Prepare one pair (`name.jpg` + `name.mp3`, identical base names, clear
  front face, ≤150 KB each, audio ≤5 s — see docs/meme-prep.md), drag both
  onto the dropzone → chip should read "✓ Ready" → fill Film/Caption →
  Upload → playable at http://localhost:3000.
- Dashboard "Test with my face": pull a face, nearest-3 updates live.
  Tuning sliders → Save → reload the player (settings apply, no rebuild).
- Player: press D (only works while logged in as admin) → debug overlay.

- Matcher v2 (reported "0% / terrible matching"): pattern+magnitude
  blended scorer (scale-invariant, strongest-vector-scaled magnitude),
  per-visitor resting-face baseline subtraction, identity-weighted
  features, calibrated `matchPercentFor`, realistic placeholder sigs.
- Tracked-face box (crowded stall): live mode detects up to 3 faces,
  `src/core/face-selection.ts` locks onto one (hysteresis, pure+tested),
  `VideoPanel` draws a gold "TRACKING YOU" box; only that face is matched.
- Proposed architecture assessment in `docs/proposed-matching-architecture.md`:
  measured stills (no hand-set values for real memes), baseline on live
  side only, synthetic fallbacks demo-only, Blob storage before Vercel admin.
- Step 13 (kiosk): `src/services/kiosk.ts` (fullscreen on Start, wake lock
  with visibility refresh, cursor-hide/selection/context-menu suppression),
  attract loop wired; `scripts/soak-test.mjs` (fake-camera heap/FPS logger).
- Step 14 (offline/PWA): hand-written `public/sw.js` (precache shell+model+
  wasm, SWR for /api/pack, cache-first media, build-id cache versioning),
  `src/app/manifest.ts` + generated icons, `/debug` "Offline ready" indicator.
- Step 15 (security/perf/a11y): strict headers/CSP in `next.config.ts`
  (Permissions-Policy camera=(self), nosniff, HSTS, frame-ancestors none;
  wasm-unsafe-eval + worker blob: only, documented), e2e extended
  (offline reload, admin wrong-password), `docs/quality-report.md`.

## How to test (Batch 5)
- `npm run dev` → `/` play: camera visible; a gold TRACKING YOU box frames
  your face (add a second person/photo — box stays on the first locked face).
- Pull the same expression soft vs exaggerated: match % should now be
  nonzero and sensible (was pinned at 0); check nearest via admin D overlay.
- Kiosk: `/?kiosk=1` → Start goes fullscreen, cursor hides after 3 s idle,
  screen stays awake; right-click menu suppressed in the stage.
- Offline: load once online, then DevTools → Network → Offline → hard reload
  → intro still renders; `/debug` shows "Offline ready: yes".
- Soak (needs browser install): `npx playwright install chromium` then
  `npm run build && npm run start` + `npm run soak-test -- --minutes=5`.

## Known issues (Batch 5)
- E2E still not run green here (no Chromium binary available in this
  environment); tests are written — run the install command above.
- CSP uses `style-src 'unsafe-inline'` (Next/font + inline styles) and no
  script nonce; if a future hardening pass needs it, move to proxy nonces.
- Lighthouse scores not measured in this environment (no browser); a11y
  features (focus-visible, aria-live, reduced-motion, AA tokens) are in code.

- Bugfix (reported "click Start, nothing happens"): the Step 15 static
  CSP (`script-src 'self'`) blocked Next's inline hydration scripts, so
  the page rendered but never became interactive — the button was dead.
  CSP now uses a per-request nonce from the proxy (`'strict-dynamic'` +
  `'wasm-unsafe-eval'`; dev adds `'unsafe-eval'`), layout opts into
  dynamic rendering via `connection()`. Also hardened Start: boot now
  STARTs straight to `requestingCamera` (single dispatch), camera/model/
  pack loaders have timeouts (15 s/30 s/20 s → matching error screens),
  loading screens gained a Cancel button, a generation guard stops late
  loader results dispatching after cancel, `PACK_FAIL` in ready/holding
  surfaces `errPack`, and the dashboard test panel now uses the real
  matcher v2 pipeline instead of legacy Euclidean.

## How to test (Start fix)
- Hard reload (Ctrl+Shift+R) http://localhost:3000, click Start → camera
  prompt → loading → ready with TRACKING YOU box. DevTools console should
  show no CSP violations.
- Leave the camera prompt unanswered ~15 s → camera error screen + Retry
  (previously: endless spinner). Cancel button on loading screens works.
- `/admin/login` and the dashboard test panel still work (gate intact).

## Next
- Finish Step 16 (run e2e green, CI e2e + lint-warnings-are-errors, PR
  template), then Step 17 stall rehearsal kit, then Release 2: Step 18
  Blob driver, 19 deploy docs, 20 share/QR, 21 play counts, 22 credits,
  23 device matrix.

## Batch 6 — Steps 16–17 (2026-12-12)
- Step 16: e2e suite green 6/6 locally (happy path to ready, denied camera,
  offline reload via SW, wrong-password login, oversized-upload rejection,
  Space-to-start). Fixed the wrong-password selector (scoped to
  `p[role='alert']` — Next's route announcer is also role=alert). CI now
  installs Chromium, runs e2e headless with the e2e env injected, and fails
  on lint warnings (`--max-warnings=0`). Added `.github/pull_request_template.md`
  with the PROJECT.md §13 quality-gate checklist.
- Step 17: `docs/stall-runbook.md` (hardware checklist, kiosk start,
  symptom→fix table, live meme-adding, printable troubleshooting card,
  15-min pre-fest rehearsal). `scripts/backup-pack.mjs` +
  `scripts/restore-pack.mjs` written and smoke-tested round-trip (9 files,
  pack validates after restore). `backups/` + pre-restore dirs gitignored.
  Tagged v1.0.0 — Release 1 (stall laptop) complete.

## How to test (Batch 6)
- `npm run test:e2e` → 6 passed (Playwright builds+starts its own server;
  make sure port 3000 is free first — a stale dev server makes it attach
  with the wrong ADMIN_PASSWORD and the upload test fails at login).
- `node scripts/backup-pack.mjs` then `node scripts/restore-pack.mjs <dir>`
  → pack validates; rehearse this in the 15-min pre-fest checklist.

## Next
- Release 2: Step 18 Blob driver (+ migration, mocked-SDK tests, no deploy),
  19 deploy docs, 20 share/QR, 21 play counts, 22 credits, 23 device matrix.

## Post-v1.0.0 fixes + appearance matching (flagged as v1.1.0, localhost-safe)
- Reveal lock-in: MATCHED now stops frame detection (`stopFrames`) and the
  reveal holds until the clip has played AND `minRevealMs` (default 2000) has
  elapsed (cap 10 s); cooldown no longer strobes back to holding on a pulled
  face. Fixes "match flashes, audio never plays."
- Media URLs: pack client resolves against `/api/media/<packId>/` (fs driver
  route) instead of static `/packs/` — dashboard uploads were 404ing.
- Service worker v3: app JS is network-first (cache = offline fallback only),
  so fixes can't be masked by a stale cache-first bundle.
- Appearance attributes (skinTone fair/medium/tan/deep, beard, mustache,
  glasses, hairStyle bald/short/long/bun/curly/straight): pixel heuristics at
  MediaPipe landmarks (`src/core/appearance.ts`), majority-smoothed live;
  memes carry optional tags, matcher adds a soft penalty
  (`attributeWeight`, default 0.06, 0 = expression-only). Untagged memes
  behave exactly as before. Admin: auto-detected tags on upload + inline
  tagging of existing memes via `PATCH /api/admin/pack {id, attributes}`.
- Step 20 (share card + QR) PARKED as the last optional on/off extra — after
  the public-Vercel release ships and only if wanted.

## How to test (v1.1.0)
- `npm run typecheck && npm run lint && npm test` — 103 tests green.
- Player: pull a face → hold → reveal stays until the clip finishes playing,
  then cooldown → ready (no strobing). Press D (admin) to see detected
  appearance + nearest 3.
- `/admin/dashboard`: tag a meme's appearance inline; test panel shows
  "Detected: …" live.

## Next (Release 2)
- Step 18 Blob driver implemented (`STORAGE_DRIVER=blob`, fs driver untouched
  for the stall laptop), then Step 19 Vercel deploy. Step 20 parked (above).

## Release 2 prep — Vercel Blob driver (Step 18) + deploy config (Step 19)
- Added `BlobPackRepository` behind the existing `PackRepository` interface:
  deterministic `packs/<id>/pack.json` + `packs/<id>/media/<file>` pathnames,
  absolute public media URLs stored in pack.json, stale-media cleanup on
  replace/remove, and injected-store unit tests. `STORAGE_DRIVER=blob`
  selects it; default remains `fs`, so localhost/stall behaviour is unchanged.
- CSP now allows only `https://*.public.blob.vercel-storage.com` for meme
  `img-src`/`media-src`; service worker v4 caches Blob media cache-first for
  offline replay after first load.
- Added `vercel.json`, `.vercelignore`, env documentation, and an idempotent
  fs→Blob migration script (`scripts/migrate-pack-to-blob.ts`, with
  `--dry-run`) plus `docs/vercel-deploy.md`. Actual Vercel project/Blob store
  creation and pack migration still require the owner's Vercel account/token.
- Step 20 (share card + QR) remains parked as the last optional on/off extra.

### 2026-12-13 — batch verified and committed (10e2f8a)

- Installed `@vercel/blob@0.27.0`; fixed SDK mismatches in blob-driver:
  `put()` body wrapped in `Blob`, `access: "public"` only (pack.json has
  no secrets), dropped unsupported `allowOverwrite`.
- Fixed `csp.test.ts` bare-wildcard assertion (matched the scoped host).
- Gates green: typecheck, lint, 111 unit tests, validate-pack (23 memes,
  1 near-duplicate warning "23"/"26"), build. E2E not re-run this pass.
- `process_mp4s.py` left uncommitted (one-off media prep helper).
- Next: owner creates Vercel project + Blob store, sets env, runs
  `npx tsx scripts/migrate-pack-to-blob.ts --dry-run` then real migration.

### 2026-12-13 — Release 2 live on Vercel (Step 19 complete)

- Vercel project imported; first Blob store was created **private** (media
  `put()` rejected) — deleted, replaced with **public** store
  `meme-matcher-media` (sin1, `*.public.blob.vercel-storage.com`).
- Pack migrated: all 23 memes + `pack.json` in Blob with absolute public
  URLs; `STORAGE_DRIVER=blob` set for Production + Preview;
  `ADMIN_PASSWORD`/`SESSION_SECRET` set. Deployed `3e40477` via push to main.
- `@vercel/blob` upgraded 0.27.0 → 2.9.0 (OIDC-capable); 111 tests green.
- Verified live: https://meme-matcher-pink.vercel.app — `/api/pack` returns
  23 memes from Blob, media loads. Camera flow to be spot-checked on a phone.
- Next (optional): credits/takedown page (Step 22), device matrix (Step 23),
  share/QR (Step 20, still parked). `process_mp4s.py` still uncommitted.

### 2026-12-13 (later) — fix: MediaPipe assets 404 on Vercel

- `public/mediapipe/` was gitignored (local fetch artifact), so Git deploys
  shipped without wasm/model → "Face reader didn't load" on the live site.
- Force-committed the 5 assets (33 MB, pinned by @mediapipe/tasks-vision
  1.4.0 in lockfile); deployed `b15a481`; all 5 URLs now return 200.
- Note: `scripts/fetch-mediapipe.mjs` header still says gitignored — stale
  comment only; assets are now tracked on purpose for Vercel deploys.

### 2026-12-13 (later) — fix: phone UI layout (0c2a8ef, live)

- Landscape phones overflowed ~129px (scroll mid-game, mute off-screen);
  portrait panels had dead space. Player screen now height-locked
  (100dvh, overflow hidden): portrait panels flex-share stage height;
  short-landscape caps panel height, footer becomes one compact row.
- Verified headless at 390x844 / 360x740 / 844x390: zero overflow both
  axes. Live CSS confirmed serving the new rules. 111 tests still green.
