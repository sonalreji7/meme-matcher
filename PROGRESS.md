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

## How to test
- `npm run make-placeholder-pack && npm run validate-pack` — expect "✓ pack is valid" (4 memes).
- `npm test` — 54 tests green (settings, pack schema, features, matcher, machine, validator).
- `npm run lint && npm run typecheck && npm run build` — green.
- `npm run fetch-mediapipe` (once) then `npm run dev` → http://localhost:3000/debug
  → Start (allow camera) → mirrored video + live 14 values. Smile → mouthSmile↑,
  open mouth → jawOpen↑, raised brows → browInnerUp/browOuterUp↑. Sum spikes on
  any strong expression; a neutral face sits near 0.

## Known issues
- `/api/pack` reads `data/packs/sample/pack.json` directly with node:fs; the build
  prints a Turbopack dynamic-fs warning (expected — storage driver + `/api/media`
  replace this properly in Step 10).
- FACE debug note: MediaPipe sees the un-mirrored frame; values are correct, the
  video is only CSS-mirrored for the visitor.
- Playwright installed but no e2e tests yet (Step 9).

## Next
- Batch 3: Step 7 (audio service + debug controls), Step 8 (player UI v1 — the
  full game), Step 9 (error screens + resilience + first e2e). Awaiting go-ahead.
