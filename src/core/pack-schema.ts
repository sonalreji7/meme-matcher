import { z } from "zod";
import { personAttributesSchema } from "./appearance";
import { settingsSchema, type PartialSettings } from "./settings";

/**
 * Pack format (PROJECT.md §7), schemaVersion 1.
 * `pack.json` is the single source of truth for a meme library.
 */

export const FEATURE_NAMES = [
  "browDown",
  "browInnerUp",
  "browOuterUp",
  "eyeBlink",
  "eyeSquint",
  "eyeWide",
  "jawOpen",
  "mouthSmile",
  "mouthFrown",
  "mouthPucker",
  "mouthFunnel",
  "cheekPuff",
  "noseSneer",
  "mouthPress",
] as const;

export type FeatureName = (typeof FEATURE_NAMES)[number];
export type FeatureVector = number[];

/** Slug: lowercase letters, digits and hyphens; must not start/end with a hyphen. */
export const slugSchema = z
  .string()
  .min(1)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "id must be a slug (lowercase letters, digits, hyphens)");

const unitInterval = z.number().finite().min(0).max(1);

export const signatureSchema = z
  .array(unitInterval)
  .length(FEATURE_NAMES.length, {
    message: `signature must have exactly ${FEATURE_NAMES.length} numbers (one per feature)`,
  })
  .refine((sig) => sig.every((v) => v >= 0 && v <= 1), {
    message: "signature values must be in 0..1",
  });

export const imageSchema = z.object({
  /** Path or URL; resolved through mediaUrl() (Step 6+). */
  src: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export const audioSchema = z.object({
  src: z.string().min(1),
  durationMs: z.number().finite().min(0).max(6000, {
    message: "audio must be at most 6000 ms (6 s)",
  }),
});

export const memeSchema = z.object({
  id: slugSchema,
  title: z.string().min(1),
  titleMl: z.string().optional(),
  /** Film credit — required on every meme (PROJECT §11 credits). */
  film: z.string().min(1, "film is required (credit every meme's film)"),
  year: z.number().int().min(1800).max(2100).optional(),
  /** The spoken line; also shown as the reveal subtitle. */
  caption: z.string().min(1),
  tags: z.array(z.string()).default([]),
  /**
   * Person-appearance tags for matching (skin tone, beard, mustache,
   * glasses, hairstyle) — see core/appearance.ts. OPTIONAL: memes
   * without it match on expression alone, exactly as before. When
   * present, mismatches only nudge the ranking (soft penalty scaled by
   * settings.attributeWeight), never veto a match.
   */
  attributes: personAttributesSchema.optional(),
  enabled: z.boolean().default(true),
  image: imageSchema,
  audio: audioSchema,
  signature: signatureSchema,
});

export type Meme = z.infer<typeof memeSchema>;
export type MemeInput = z.input<typeof memeSchema>;

export const packSchema = z
  .object({
    schemaVersion: z.literal(1),
    packId: slugSchema,
    name: z.string().min(1),
    updatedAt: z.string().datetime({ offset: true }),
    featureNames: z
      .tuple([
        z.literal("browDown"),
        z.literal("browInnerUp"),
        z.literal("browOuterUp"),
        z.literal("eyeBlink"),
        z.literal("eyeSquint"),
        z.literal("eyeWide"),
        z.literal("jawOpen"),
        z.literal("mouthSmile"),
        z.literal("mouthFrown"),
        z.literal("mouthPucker"),
        z.literal("mouthFunnel"),
        z.literal("cheekPuff"),
        z.literal("noseSneer"),
        z.literal("mouthPress"),
      ])
      .describe("Must match the canonical 14 feature names, in order."),
    /** Optional per-pack tuning overrides (PROJECT §6). */
    settings: settingsSchema.partial().optional(),
    memes: z.array(memeSchema),
  })
  .superRefine((pack, ctx) => {
    // Unique meme ids.
    const seen = new Set<string>();
    pack.memes.forEach((meme, i) => {
      if (seen.has(meme.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["memes", i, "id"],
          message: `duplicate meme id "${meme.id}"`,
        });
      }
      seen.add(meme.id);
    });
    // Feature names must match the canonical list exactly (the tuple above
    // already enforces spelling/order; this is a belt-and-braces check).
    const canonical: readonly string[] = FEATURE_NAMES;
    if (
      pack.featureNames.length !== canonical.length ||
      pack.featureNames.some((name, i) => name !== canonical[i])
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["featureNames"],
        message: `featureNames must be the canonical ${FEATURE_NAMES.length} names in order`,
      });
    }
  });

export type Pack = z.infer<typeof packSchema>;
export type PackInput = z.input<typeof packSchema>;

/** Runtime type guard / parser. Throws ZodError with field paths on failure. */
export function parsePack(data: unknown): Pack {
  return packSchema.parse(data);
}

/** Non-throwing parse. Returns issues formatted for humans. */
export function safeParsePack(
  data: unknown,
): { success: true; pack: Pack } | { success: false; errors: string[] } {
  const result = packSchema.safeParse(data);
  if (result.success) return { success: true, pack: result.data };
  return {
    success: false,
    errors: result.error.issues.map((issue) => {
      const path = issue.path.length ? issue.path.join(".") : "(root)";
      return `${path}: ${issue.message}`;
    }),
  };
}

/** Effective settings for a pack: its overrides resolved over the defaults. */
export function packSettings(
  pack: Pick<Pack, "settings">,
): ReturnType<typeof settingsSchema.parse> {
  const partial: PartialSettings | undefined = pack.settings;
  return settingsSchema.parse(partial ?? {});
}
