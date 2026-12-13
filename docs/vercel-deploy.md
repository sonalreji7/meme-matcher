# Meme Matcher — Vercel Deploy (Release 2, Steps 18–19)

The stall laptop keeps running the fs driver (`STORAGE_DRIVER=fs`, local disk)
with **zero changes** — flag `v1.1.0` is the safe localhost snapshot. Vercel
serves the same code with `STORAGE_DRIVER=blob` (Vercel Blob storage), because
Vercel functions have an ephemeral, read-only filesystem: uploads to local disk
would vanish between requests.

No Render (or any always-on server) is needed: the app is a static shell +
tiny JSON/media API routes; all face inference runs in the visitor's browser.

The Blob pack document is private operational data: only public media objects
are browser-addressable. Blob-driver `getPack()` uses the SDK's authenticated
pathname lookup (`head`) and then fetches the returned URL on the server;
`pack.json` is never exposed as a public Blob URL. Meme media itself is public
by design because visitors' browsers must load images/audio directly.

## One-time setup

1. **Import the repo in Vercel** (dashboard → Add New Project → import this Git
   repo). Framework preset: **Next.js** (auto-detected; `vercel.json` pins
   function durations for the upload/pack routes).
2. **Enable Blob storage**: project → Storage → Blob → Create store. Vercel
   injects `BLOB_READ_WRITE_TOKEN` automatically. (Equivalent CLI:
   `vercel blob create-store` / `vercel env add BLOB_READ_WRITE_TOKEN`.)
3. **Set environment variables** (Project → Settings → Environment Variables,
   Production + Preview):
   | Variable | Value |
   |---|---|
   | `ADMIN_PASSWORD` | strong password (never commit a real one) |
   | `SESSION_SECRET` | long random string (`openssl rand -hex 32`) |
   | `STORAGE_DRIVER` | `blob` |
   | `BLOB_READ_WRITE_TOKEN` | injected by Blob storage (step 2) |
   | `PACK_ID` | `sample` (optional; default) |
4. **Migrate the pack** (23 memes: media + pack.json → Blob, srcs rewritten to
   absolute URLs). Idempotent; `--dry-run` previews without a token:
   ```bash
   npx tsx scripts/migrate-pack-to-blob.ts --dry-run
   BLOB_READ_WRITE_TOKEN=... npx tsx scripts/migrate-pack-to-blob.ts
   ```
5. **Deploy** (push to `main`, or `vercel --prod`).

## Verify after deploy

- [ ] Open the site → Start → camera prompt → ready → pull a face → reveal
      **plays audio and stays on screen** (lock-in fix) — media loads from
      `*.public.blob.vercel-storage.com` (check DevTools Network: no CSP
      violations, no 404s).
- [ ] `/admin` → log in → dashboard lists the migrated memes with previews;
      tag one meme's appearance inline; upload a test pair → it appears in
      the player immediately. (This proves `putMeme` → Blob → public URL.)
- [ ] Offline: DevTools → Network → Offline → hard reload → intro still
      renders (service worker cached the shell on first load).
- [ ] `?kiosk=1` fullscreen + wake lock still work on the deployed build.

## Rollback

Vercel rollback is one click (Deployments → previous). Storage rollback:
migration only *adds* Blob copies — the local `data/packs/` is untouched, and
`STORAGE_DRIVER=fs` on the stall laptop continues to serve it unchanged.

## Notes

- `public/mediapipe/` (33 MB wasm + model) deploys as static assets; the
  service worker precaches them cache-first. First-load time on slow networks
  is the model download (~3.6 MB) + wasm — acceptable, cached afterwards.
- `.vercelignore` excludes `data/`, `backups/`, `.env.local` from uploads.
- Anonymous play counts (Step 21), credits page (Step 22), share/QR
  (Step 20 — parked as a last optional on/off extra) come after this deploy.
