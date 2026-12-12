// Backup the live pack (data/packs/<id>) into backups/<id>-<timestamp>.zip
// or a plain folder copy when zip is unavailable (Step 17 stall kit).
//
// Usage: node scripts/backup-pack.mjs [packId] [--out <dir>]
// Default pack: $PACK_ID or "sample". Env: BACKUP_DIR overrides ./backups.
//
// The backup is a directory copy: pack.json + every meme media file.
// Restore with scripts/restore-pack.mjs — see docs/stall-runbook.md.

import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const packId =
  args.find((a) => !a.startsWith("--")) ?? process.env.PACK_ID ?? "sample";
const outIdx = args.indexOf("--out");
const backupsRoot = resolve(
  outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : process.env.BACKUP_DIR ?? "backups",
);

const src = join(process.cwd(), "data", "packs", packId);
if (!existsSync(join(src, "pack.json"))) {
  console.error(`No pack.json under ${src} — nothing to back up.`);
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const dest = join(backupsRoot, `${packId}-${stamp}`);
mkdirSync(backupsRoot, { recursive: true });
cpSync(src, dest, { recursive: true });

const files = readdirSync(dest, { recursive: true }).filter((p) =>
  statSync(join(dest, p)).isFile(),
);
console.log(`✓ Backed up pack "${packId}" → ${dest}`);
console.log(`  ${files.length} files (${files.join(", ")})`);
console.log("  Restore with: node scripts/restore-pack.mjs " + dest);
