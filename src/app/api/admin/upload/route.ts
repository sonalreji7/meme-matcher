import { NextResponse } from "next/server";
import { memeSchema, slugSchema } from "@/core/pack-schema";
import { isAuthenticatedRequest } from "@/server/auth";
import { getPackRepository } from "@/server/storage";
import {
  UploadValidationError,
  readImageDimensions,
  validateUpload,
} from "@/server/validate-upload";

/**
 * POST /api/admin/upload (multipart/form-data) — add/replace a meme.
 * Fields: image (file), audio (file), meme (JSON string: id, title,
 * film, year?, caption, tags[], signature), replace ("1" to overwrite
 * an existing slug). Server re-validates everything (§9): MIME sniffing,
 * size limits, signature shape, slug collision — then writes through
 * the PackRepository. Runtime is nodejs (default in Next 16 route handlers).
 */

export const maxDuration = 30;

function unauthorized() {
  return NextResponse.json({ error: "unauthorized" }, { status: 401 });
}

export async function POST(request: Request) {
  if (!isAuthenticatedRequest(request)) return unauthorized();

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "bad_request", message: "Expected multipart form data." },
      { status: 400 },
    );
  }

  const imageFile = form.get("image");
  const audioFile = form.get("audio");
  const memeJson = form.get("meme");
  const replace = form.get("replace") === "1";

  if (
    !(imageFile instanceof File) ||
    !(audioFile instanceof File) ||
    typeof memeJson !== "string"
  ) {
    return NextResponse.json(
      { error: "missing_fields", message: "Provide image, audio and meme JSON." },
      { status: 400 },
    );
  }

  let memeInput: unknown;
  try {
    memeInput = JSON.parse(memeJson) as unknown;
  } catch {
    return NextResponse.json({ error: "bad_meme_json" }, { status: 400 });
  }

  // The server derives image dimensions from the actual bytes; client-sent
  // width/height are placeholders (the dashboard historically sent 0/0) and
  // must neither be trusted nor allowed to fail an otherwise valid upload.
  if (imageFile instanceof File) {
    const header = new Uint8Array(await imageFile.slice(0, 64 * 1024).arrayBuffer());
    const dims = readImageDimensions(header);
    if (dims && typeof memeInput === "object" && memeInput !== null) {
      (memeInput as { image?: { width?: unknown; height?: unknown } }).image = {
        ...(memeInput as { image?: object }).image,
        width: dims.width,
        height: dims.height,
      };
    }
  }

  const parsed = memeSchema.safeParse(memeInput);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "invalid_meme",
        message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      },
      { status: 400 },
    );
  }
  const meme = parsed.data;

  const slug = slugSchema.safeParse(meme.id);
  if (!slug.success) {
    return NextResponse.json({ error: "bad_slug" }, { status: 400 });
  }

  const repo = getPackRepository();
  const pack = await repo.getPack();
  const existing = pack?.memes ?? [];
  const collision = existing.some((m) => m.id === meme.id) && !replace;

  const imageBytes = new Uint8Array(await imageFile.arrayBuffer());
  const audioBytes = new Uint8Array(await audioFile.arrayBuffer());
  const audioDurationMs =
    typeof (memeInput as { audioDurationMs?: unknown }).audioDurationMs === "number"
      ? (memeInput as { audioDurationMs: number }).audioDurationMs
      : meme.audio.durationMs;

  try {
    validateUpload({
      imageBytes,
      audioBytes,
      audioDurationMs,
      signature: meme.signature,
      memeId: meme.id,
      existingMemes: collision ? [] : existing.filter((m) => m.id !== meme.id),
    });
    if (collision) {
      throw new UploadValidationError(
        ["slug_collision"],
        `A meme with id "${meme.id}" already exists.`,
      );
    }
  } catch (err) {
    if (err instanceof UploadValidationError) {
      return NextResponse.json(
        { error: "validation_failed", issues: err.issues, message: err.message },
        { status: 400 },
      );
    }
    throw err;
  }

  const extOf = (name: string, fallback: string) => {
    const dot = name.lastIndexOf(".");
    return dot >= 0 ? name.slice(dot + 1).toLowerCase() : fallback;
  };
  const imageFilename = `${meme.id}.${extOf(imageFile.name, "jpg")}`;
  const audioFilename = `${meme.id}.${extOf(audioFile.name, "mp3")}`;

  const storedMeme = {
    ...meme,
    image: { ...meme.image, src: imageFilename },
    audio: { ...meme.audio, src: audioFilename },
  };

  const updated = await repo.putMeme({
    meme: storedMeme,
    image: { bytes: imageBytes, filename: imageFilename },
    audio: { bytes: audioBytes, filename: audioFilename },
  });

  return NextResponse.json({ ok: true, pack: updated, meme: storedMeme });
}
