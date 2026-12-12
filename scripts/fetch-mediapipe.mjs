#!/usr/bin/env node
/**
 * Fetch self-hosted MediaPipe assets (PROJECT §3, Step 5):
 *  - copies the wasm fileset from node_modules/@mediapipe/tasks-vision/wasm
 *    into public/mediapipe/wasm/
 *  - downloads face_landmarker.task into public/mediapipe/
 *
 * The model file is gitignored; run this once after `npm install`
 * (and once on the stall laptop before going offline). Wasm files are
 * also gitignored under public/mediapipe/ — they are build artifacts
 * copied from the installed package, pinned by package-lock.json.
 *
 * Usage: node scripts/fetch-mediapipe.mjs [--force]
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const force = process.argv.includes("--force");

const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const MODEL_DEST = join(root, "public", "mediapipe", "face_landmarker.task");
const WASM_SRC = join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const WASM_DEST = join(root, "public", "mediapipe", "wasm");

function copyDirRecursive(src, dest) {
  mkdirSync(dest, { recursive: true });
  let copied = 0;
  for (const entry of readdirSync(src)) {
    const s = join(src, entry);
    const d = join(dest, entry);
    if (statSync(s).isDirectory()) {
      copied += copyDirRecursive(s, d);
    } else {
      copyFileSync(s, d);
      copied++;
    }
  }
  return copied;
}

async function main() {
  if (!existsSync(WASM_SRC)) {
    console.error(
      "error: node_modules/@mediapipe/tasks-vision/wasm not found. Run `npm install` first.",
    );
    process.exit(1);
  }

  const n = copyDirRecursive(WASM_SRC, WASM_DEST);
  console.log(`wasm: copied ${n} file(s) -> public/mediapipe/wasm/`);

  if (existsSync(MODEL_DEST) && !force) {
    console.log(
      "model: already present -> public/mediapipe/face_landmarker.task (use --force to re-download)",
    );
    return;
  }

  console.log(`model: downloading ${MODEL_URL}`);
  const res = await fetch(MODEL_URL);
  if (!res.ok) {
    console.error(`error: download failed with HTTP ${res.status}`);
    process.exit(1);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1_000_000) {
    console.error(
      `error: downloaded file looks too small (${buf.length} bytes) — refusing to save.`,
    );
    process.exit(1);
  }
  mkdirSync(dirname(MODEL_DEST), { recursive: true });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(MODEL_DEST, buf);
  console.log(
    `model: saved ${(buf.length / 1_000_000).toFixed(1)} MB -> public/mediapipe/face_landmarker.task`,
  );
}

main().catch((err) => {
  console.error("error:", err?.message ?? err);
  process.exit(1);
});
