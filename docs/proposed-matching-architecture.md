# Proposed matching architecture — feasibility assessment

## Decision

**Adopt, with safeguards.** The proposal matches MediaPipe's native outputs
and this project's privacy/offline constraints:

1. The visitor's current face is converted to numeric features on-device.
2. A visitor-specific resting-face baseline can be learned from calm frames.
3. Each uploaded meme image is analysed once, on-device, and its measured
   features are stored as its signature in `pack.json`.
4. The live vector is compared with every enabled signature and the nearest
   appropriate meme is returned.
5. If no uploaded/measured meme is close enough, a small curated synthetic
   fallback set can be used—not as a substitute for real meme signatures.

There is no need to hard-code expression labels (for example, "this meme is
happy") for real memes. MediaPipe blendshapes already provide continuous
measurements such as jaw opening, brow movement, eye widening/squinting,
mouth smiling/frowning/puckering, cheek puffing and nose wrinkling.

## What already exists

- `src/core/features.ts` maps MediaPipe categories to the canonical
  14-feature vector, averaging left/right pairs.
- `detectForImage()` extracts a vector from an uploaded still.
- Admin upload stores that vector as `meme.signature`.
- `rankMemes()` / `pickMeme()` compare the live vector with enabled memes.
- Matcher v2 uses pattern-dominant blended scoring plus resting-face
  baseline calibration, addressing the main reason absolute vectors failed:
  visitors are normally less exaggerated than actors in film stills.

## Important correction: baseline handling for meme stills

The live visitor baseline must **not** be subtracted from a meme signature
when the signature was extracted from an image. Those are two different
people/contexts. The correct interpretation is:

- live prepared vector = visitor expression relative to visitor neutral;
- meme signature = still expression as measured, ideally kept raw;
- optionally, a future still-image neutral estimate could be stored beside
  the signature, but that is risky because a meme still normally shows the
  peak expression, not that actor's neutral face.

Therefore the current design—baseline-subtract only the live side—is the
right default. It should not be changed to subtract the visitor baseline from
stored meme signatures.

## Crowded-stall face selection

The current player configures `numFaces: 1`, so MediaPipe may switch between
people or choose an unintended face in a crowd. For the stall, the robust
approach is:

- configure the live landmarker for a small maximum (for example 3 faces;
  tune for performance);
- compute a bounding box from each returned face's normalized landmarks;
- prefer a previously tracked face by centre proximity and sufficient box
  overlap/size, giving hysteresis so the box does not jump between people;
- otherwise choose the largest/central well-visible face near the guide;
- draw that selected face's box in gold, with a "TRACKING YOU" label;
- do not expose boxes or identities for other detected faces;
- keep all processing local—boxes are calculated from landmarks already
  returned in the same browser frame and are never transmitted.

This is a selection aid, not recognition: no identity, enrolment, face print,
or cross-session tracking is stored.

### Implementation status at assessment time

Face extraction currently returns only blendshapes, discarding landmarks.
The proposed implementation therefore needs a small extension:

1. extend the structural MediaPipe result with `faceLandmarks`;
2. return detected faces as `{ vector, bounds }` internally;
3. add a pure tracked-face selector in `src/core` (unit-tested);
4. render the selected normalized bounds as an overlay in `VideoPanel`,
   converting x for the CSS-mirrored video;
5. configure `numFaces` for live mode only; image extraction can remain 1.

## Synthetic fallback expressions

Synthetic signatures are acceptable for:

- an empty/demo pack;
- testing the UI before real memes are collected;
- an optional "surprise me" fallback after a genuine near match fails.

They must be clearly marked as placeholders. Real uploaded memes should
always use measured signatures. A reasonable fallback rule is:

- if at least one real meme is within `maxDistance`, never use synthetic;
- if no real meme qualifies and synthetic fallback is enabled, show the
  nearest synthetic card labelled as a demo expression;
- in production stall mode, prefer "try a bigger expression" over silently
  presenting a synthetic meme as if it were from the library.

## Hand-set values: where they remain

Hand-set signatures remain only in:

- `scripts/make-placeholder-pack.ts` (demo/test fixtures);
- unit tests, where deterministic vectors are necessary.

Production admin uploads must not require an organizer to type expression
values. The measured vector is shown for transparency and diagnostics, but
upload remains one action after metadata entry.

## Vercel feasibility

### Public player

Yes. The player, pack JSON, static MediaPipe assets and service worker can
be deployed to Vercel. Camera inference remains in each visitor's browser;
Vercel never receives frames.

### Admin and media storage

The current filesystem driver is suitable for the stall laptop but is not a
durable production Vercel storage strategy. Before public admin use:

- implement the Blob driver behind the existing `PackRepository` interface;
- store pack JSON and media in Vercel Blob (or equivalent object storage);
- keep admin authentication server-side and protect every admin route;
- avoid relying on local `/public` uploads or writable ephemeral disk;
- verify CSP allows self-hosted Wasm/workers without opening arbitrary
  third-party scripts.

### Offline boundary

Vercel is the distribution/update channel, not the runtime dependency after
first load. The service worker precaches the shell, model, Wasm and pack
media so the stall/public build can continue offline. Storage-driver choice
must not force live visitors to contact a database for matching: matching is
entirely client-side against the downloaded pack.

## Recommendation

Proceed with the proposal as an evolution of the existing architecture:

- measured signatures for every real meme;
- live visitor calibration;
- pattern-dominant scoring;
- tracked-face selection + visible box for crowded stalls;
- synthetic fallbacks only when explicitly demo/fallback mode is intended;
- Blob-backed admin storage before relying on Vercel for uploads.

No expression classifier or server-side face analysis is needed.
