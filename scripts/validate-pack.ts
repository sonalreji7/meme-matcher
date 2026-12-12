#!/usr/bin/env node
/**
 * Validate a pack.json (PROJECT.md §7). Human-readable output.
 * Exit code 0 = valid, 1 = errors found.
 *
 * Usage:
 *   npm run validate-pack                        # validates data/packs/sample (or $PACK_DIR)
 *   npm run validate-pack -- path/to/pack.json  # explicit file
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { formatReport, validatePackData } from "../src/core/validate-pack";

function resolvePackPath(arg?: string): string {
  if (arg) return resolve(arg);
  const envDir = process.env.PACK_DIR;
  if (envDir) return join(resolve(envDir), "pack.json");
  return join(process.cwd(), "data", "packs", "sample", "pack.json");
}

function main(): void {
  const packPath = resolvePackPath(process.argv[2]);
  const packDir = dirname(packPath);

  if (!existsSync(packPath)) {
    console.error(`error: pack file not found: ${packPath}`);
    console.error("Run `npm run make-placeholder-pack` to generate the sample pack (Step 6).");
    process.exit(1);
  }

  let data: unknown;
  try {
    data = JSON.parse(readFileSync(packPath, "utf8"));
  } catch (err) {
    console.error(`error: could not parse ${packPath} as JSON: ${(err as Error).message}`);
    process.exit(1);
  }

  const result = validatePackData(data, {
    statFile: (src) => {
      const abs = join(packDir, src);
      if (!existsSync(abs)) return null;
      return { sizeBytes: statSync(abs).size };
    },
  });

  console.log(formatReport(result, packPath));
  process.exit(result.ok ? 0 : 1);
}

main();
