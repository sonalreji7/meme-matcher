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

## How to test
- `npm test` — all unit tests green (settings, pack schema, features, matcher).
- `npm run lint && npm run typecheck && npm run validate-pack && npm run build` — green.
- `npm run dev` → http://localhost:3000 shows "Meme Matcher" only (Step 1 placeholder).

## Known issues
- MediaPipe assets not fetched yet (Step 5: `scripts/fetch-mediapipe.mjs`).
- Playwright installed but no e2e tests yet (Step 9).

## Next
- Batch 2: Step 4 (state machine), Step 5 (camera/face services + /debug),
  Step 6 (pack tooling + sample pack). Awaiting go-ahead.
