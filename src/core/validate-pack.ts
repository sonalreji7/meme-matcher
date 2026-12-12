import { safeParsePack, type Pack } from "./pack-schema";

/**
 * Pack validation (PROJECT.md §7), shared by scripts/validate-pack.ts,
 * the unit tests, and (later) the admin dashboard warnings.
 * Pure + injectable file checks so it is unit-testable without a disk:
 * the CLI passes a real `fileExists`/`fileSizeBytes`; tests pass fakes.
 */

export interface FileCheckInput {
  /** Pack-relative media path (image.src / audio.src). */
  src: string;
}

export interface ValidateOptions {
  /** Resolve & stat a pack-relative path. Return null when missing. */
  statFile?: (src: string) => { sizeBytes: number } | null;
  /** Near-duplicate signature distance threshold (warning). Default 0.1. */
  nearDuplicateDistance?: number;
  /** Tag-family share above which we warn. Default 0.3 (30%). */
  tagShareWarnThreshold?: number;
  /** Size limits. Defaults per spec: image ≤150 KB, audio ≤150 KB. */
  maxImageBytes?: number;
  maxAudioBytes?: number;
}

export interface PackValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  memeCount: number;
}

const DEFAULT_MAX_IMAGE_BYTES = 150 * 1024;
const DEFAULT_MAX_AUDIO_BYTES = 150 * 1024;
const DEFAULT_NEAR_DUPLICATE = 0.1;
const DEFAULT_TAG_SHARE = 0.3;

function signatureDistance(a: readonly number[], b: readonly number[]): number {
  let sum = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    sum += d * d;
  }
  return Math.sqrt(sum);
}

export function validatePackData(data: unknown, opts: ValidateOptions = {}): PackValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const parsed = safeParsePack(data);
  if (!parsed.success) {
    return { ok: false, errors: parsed.errors, warnings, memeCount: 0 };
  }
  const pack: Pack = parsed.pack;

  const maxImage = opts.maxImageBytes ?? DEFAULT_MAX_IMAGE_BYTES;
  const maxAudio = opts.maxAudioBytes ?? DEFAULT_MAX_AUDIO_BYTES;
  const nearDup = opts.nearDuplicateDistance ?? DEFAULT_NEAR_DUPLICATE;
  const tagShare = opts.tagShareWarnThreshold ?? DEFAULT_TAG_SHARE;

  // Per-meme file checks (existence + size) when a stat function is given.
  for (const meme of pack.memes) {
    if (opts.statFile) {
      const img = opts.statFile(meme.image.src);
      if (!img) {
        errors.push(`${meme.id}: image file missing (${meme.image.src})`);
      } else if (img.sizeBytes > maxImage) {
        errors.push(
          `${meme.id}: image ${(img.sizeBytes / 1024).toFixed(0)} KB exceeds ${(maxImage / 1024).toFixed(0)} KB limit`,
        );
      }
      const aud = opts.statFile(meme.audio.src);
      if (!aud) {
        errors.push(`${meme.id}: audio file missing (${meme.audio.src})`);
      } else if (aud.sizeBytes > maxAudio) {
        errors.push(
          `${meme.id}: audio ${(aud.sizeBytes / 1024).toFixed(0)} KB exceeds ${(maxAudio / 1024).toFixed(0)} KB limit`,
        );
      }
    }
  }

  // Near-duplicate signatures (warning): two memes that look the same face.
  const enabled = pack.memes;
  for (let i = 0; i < enabled.length; i++) {
    for (let j = i + 1; j < enabled.length; j++) {
      const a = enabled[i]!;
      const b = enabled[j]!;
      const d = signatureDistance(a.signature, b.signature);
      if (d < nearDup) {
        warnings.push(
          `Near-duplicate signatures: "${a.id}" and "${b.id}" are ${d.toFixed(3)} apart (< ${nearDup}) — matching may confuse them.`,
        );
      }
    }
  }

  // Tag-family imbalance (warning): one tag on >threshold share of memes.
  if (enabled.length > 0) {
    const counts = new Map<string, number>();
    for (const m of enabled) {
      for (const t of m.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    for (const [tag, count] of counts) {
      const share = count / enabled.length;
      if (share > tagShare) {
        warnings.push(
          `Tag "${tag}" covers ${(share * 100).toFixed(0)}% of memes (> ${(tagShare * 100).toFixed(0)}%) — the library may feel repetitive.`,
        );
      }
    }
  }

  return { ok: errors.length === 0, errors, warnings, memeCount: pack.memes.length };
}

/** Human-readable report for the CLI. */
export function formatReport(result: PackValidationResult, packPath: string): string {
  const lines: string[] = [];
  lines.push(`Pack: ${packPath}`);
  lines.push(`Memes: ${result.memeCount}`);
  if (result.errors.length > 0) {
    lines.push("");
    lines.push("ERRORS:");
    for (const e of result.errors) lines.push(`  ✗ ${e}`);
  }
  if (result.warnings.length > 0) {
    lines.push("");
    lines.push("WARNINGS:");
    for (const w of result.warnings) lines.push(`  ! ${w}`);
  }
  lines.push("");
  lines.push(result.ok ? "✓ pack is valid" : "✗ pack has errors — fix the items above");
  return lines.join("\n");
}
