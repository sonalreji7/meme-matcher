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

## Next
- Batch 4: Step 10 (storage drivers + admin auth), Step 11 (admin dashboard),
  Step 12 (test-with-my-face + tuning sliders + debug overlay). Awaiting go-ahead.
