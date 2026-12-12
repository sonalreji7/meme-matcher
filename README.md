# Meme Matcher

A camera game. A visitor shows an expression; the app reads it **on-device** with
MediaPipe Face Landmarker, finds the closest meme in a library (first pack: famous
Malayalam memes), and shows it beside the live camera feed while its audio line plays.

**No camera frame, image or face data ever leaves the device.** Works fully offline
on the stall laptop after one online build. See [`project.md`](./project.md) for the
full product spec and [`PROGRESS.md`](./PROGRESS.md) for build progress.

## Stack

Next.js (App Router) + TypeScript strict · React · CSS Modules + CSS variables ·
Zod · `@mediapipe/tasks-vision` (self-hosted) · Vitest · Playwright · GitHub Actions CI.

## Getting started

```bash
npm install
cp .env.example .env.local   # set ADMIN_PASSWORD + SESSION_SECRET
npm run dev                  # http://localhost:3000
```

Quality gates (all must pass):

```bash
npm run lint && npm run typecheck && npm test && npm run validate-pack && npm run build
```

## Credits / takedown

Every meme in the pack is credited with its film in `pack.json`. A public
credits + takedown page arrives with Release 2 (see `project.md` §14).

## License

TBD — private repo for now.
