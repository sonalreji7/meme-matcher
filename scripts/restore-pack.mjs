// Restore a pack backup into data/packs/<id> (Step 17 stall kit).
//
// Usage: node scripts/restore-pack.mjs <backup-dir> [--force]
// The backup dir must contain pack.json. By default an existing live pack
// is moved aside to data/packs/<id>.pre-restore-<timestamp> first, so a
// bad restore is itself reversible. --force skips the safety copy.

import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const args = process.argv.slice(2);
const force = args.includes("--force");
const backupDirArg = args.find((a) => !a.startsWith("--"));
if (!backupDirArg) {
  console.error("Usage: node scripts/restore-pack.mjs <backup-dir> [--force]");
  process.exit(1);
}

const backupDir = resolve(backupDirArg);
if (!existsSync(join(backupDir, "pack.json"))) {
  console.error(`No pack.json in ${backupDir} — not a pack backup.`);
  process.exit(1);
}

// Pack id: the backup folder name before the timestamp suffix
// ("sample-2026-…"), falling back to $PACK_ID / "sample".
const derived = basename(backupDir).replace(/-\d{4}-\d{2}-\d{2}.*$/, "");
const packId = derived || process.env.PACK_ID || "sample";

const destRoot = join(process.cwd(), "data", "packs");
const dest = join(destRoot, packId);
mkdirSync(destRoot, { recursive: true });

if (existsSync(dest) && !force) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const aside = join(destRoot, `${packId}.pre-restore-${stamp}`);
  renameSync(dest, aside);
  console.log(`Existing pack moved aside → ${aside}`);
} else if (existsSync(dest)) {
  rmSync(dest, { recursive: true, force: true });
}

cpSync(backupDir, dest, { recursive: true });
console.log(`✓ Restored pack "${packId}" from ${backupDir} → ${dest}`);
console.log("  Restart the server (or just reload the player) to pick it up.");
