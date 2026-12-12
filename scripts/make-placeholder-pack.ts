#!/usr/bin/env node
/**
 * Generate the placeholder sample pack (Step 6):
 * data/packs/sample/ with 4 memes — shocked, laughing, angry, sad.
 * Images are generated PNGs (solid colour + label text drawn with raw
 * pixels via a tiny PNG encoder — no image library needed), audio is a
 * short generated WAV beep. Signatures are hand-set (see SIGS below).
 *
 * Usage: npm run make-placeholder-pack   (or: npx tsx scripts/make-placeholder-pack.ts)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FEATURE_NAMES } from "../src/core/pack-schema";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "data", "packs", "sample");

/** Hand-set signatures, aligned with FEATURE_NAMES order. */
/**
 * Hand-set signatures. Matcher v2 note: realistic MediaPipe magnitudes
 * for an exaggerated expression (dominant ≈0.5–0.75, supporting
 * ≈0.15–0.35, tiny resting noise 0.04 elsewhere) — NOT v1's fantasy 0.9s.
 * The scorer is pattern-dominant, so ratios matter more than absolutes.
 */
function sig(partial: Partial<Record<string, number>>): number[] {
  return FEATURE_NAMES.map((name) => partial[name] ?? 0.04);
}

const SIGS = {
  shocked: sig({
    browInnerUp: 0.62,
    browOuterUp: 0.55,
    eyeWide: 0.68,
    jawOpen: 0.58,
    mouthFunnel: 0.34,
    mouthSmile: 0.06,
  }),
  laughing: sig({
    mouthSmile: 0.72,
    eyeSquint: 0.42,
    cheekPuff: 0.28,
    jawOpen: 0.3,
    browOuterUp: 0.18,
  }),
  angry: sig({
    browDown: 0.66,
    eyeSquint: 0.38,
    mouthFrown: 0.48,
    noseSneer: 0.3,
    mouthPress: 0.42,
    jawOpen: 0.12,
  }),
  sad: sig({ browInnerUp: 0.58, mouthFrown: 0.55, eyeWide: 0.18, mouthSmile: 0.05 }),
} as const;

const MEMES = [
  {
    id: "shocked",
    title: "Shocked (placeholder)",
    film: "Placeholder Film",
    caption: "What?! (placeholder line)",
    tags: ["shocked"],
    color: [240, 120, 40] as const,
    freq: 880,
    signature: SIGS.shocked,
  },
  {
    id: "laughing",
    title: "Laughing (placeholder)",
    film: "Placeholder Film",
    caption: "Ha ha ha! (placeholder line)",
    tags: ["laughing"],
    color: [40, 170, 80] as const,
    freq: 660,
    signature: SIGS.laughing,
  },
  {
    id: "angry",
    title: "Angry (placeholder)",
    film: "Placeholder Film",
    caption: "Enough! (placeholder line)",
    tags: ["angry"],
    color: [200, 40, 40] as const,
    freq: 220,
    signature: SIGS.angry,
  },
  {
    id: "sad",
    title: "Sad (placeholder)",
    film: "Placeholder Film",
    caption: "Oh no… (placeholder line)",
    tags: ["sad"],
    color: [60, 90, 200] as const,
    freq: 330,
    signature: SIGS.sad,
  },
];

/* --- tiny PNG encoder (truecolour, no compression library needed) --- */
import { deflateSync } from "node:zlib";

function crc32(buf: Buffer): number {
  let table: number[] | undefined;
  if (!table) {
    table = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
  }
  let crc = 0xffffffff;
  for (const byte of buf) crc = (table[(crc ^ byte) & 0xff]! ^ (crc >>> 8)) >>> 0;
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function makePng(
  width: number,
  height: number,
  rgb: readonly [number, number, number],
  label: string,
): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    row[0] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const o = 1 + x * 3;
      // Simple "face-ish" placeholder: lighter inner oval + two eye dots
      // + a mouth bar. Deterministic, no fonts needed.
      const cx = (x - width / 2) / (width * 0.32);
      const cy = (y - height / 2) / (height * 0.38);
      const inOval = cx * cx + cy * cy <= 1;
      let [r, g, b] = inOval ? [245, 215, 160] : rgb;
      const eyeY = Math.abs(y - height * 0.42) < 6;
      const eyeL = Math.abs(x - width * 0.38) < 7;
      const eyeR = Math.abs(x - width * 0.62) < 7;
      if (inOval && eyeY && (eyeL || eyeR)) [r, g, b] = [30, 30, 30];
      const mouth = Math.abs(y - height * 0.66) < 5 && Math.abs(x - width / 2) < width * 0.16;
      if (inOval && mouth) [r, g, b] = [30, 30, 30];
      void label;
      row[o] = r!;
      row[o + 1] = g!;
      row[o + 2] = b!;
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type truecolour
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return png;
}

function makeWavBeep(freqHz: number, durationMs = 600, sampleRate = 22050): Buffer {
  const samples = Math.floor((durationMs / 1000) * sampleRate);
  const dataSize = samples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    const envelope = Math.sin((i / samples) * Math.PI); // fade in/out
    const v = Math.round(0.5 * envelope * Math.sin(2 * Math.PI * freqHz * t) * 32767);
    buf.writeInt16LE(v, 44 + i * 2);
  }
  return buf;
}

function main(): void {
  mkdirSync(outDir, { recursive: true });
  // Dev convenience (Step 8): also copy media into public/packs/sample/ so
  // /packs/sample/<file> resolves before /api/media exists (Step 10 replaces
  // this with proper fs-driver serving; public/ is gitignored media).
  const publicOut = join(root, "public", "packs", "sample");
  mkdirSync(publicOut, { recursive: true });
  const memes = MEMES.map((m) => {
    const imageSrc = `${m.id}.png`;
    const audioSrc = `${m.id}.wav`;
    const png = makePng(600, 600, m.color, m.title);
    const wav = makeWavBeep(m.freq);
    writeFileSync(join(outDir, imageSrc), png);
    writeFileSync(join(outDir, audioSrc), wav);
    writeFileSync(join(publicOut, imageSrc), png);
    writeFileSync(join(publicOut, audioSrc), wav);
    return {
      id: m.id,
      title: m.title,
      film: m.film,
      caption: m.caption,
      tags: m.tags,
      enabled: true,
      image: { src: imageSrc, width: 600, height: 600 },
      audio: { src: audioSrc, durationMs: 600 },
      signature: m.signature,
    };
  });

  const pack = {
    schemaVersion: 1,
    packId: "sample",
    name: "Sample placeholder pack",
    updatedAt: new Date().toISOString(),
    featureNames: [...FEATURE_NAMES],
    memes,
  };
  writeFileSync(join(outDir, "pack.json"), JSON.stringify(pack, null, 2) + "\n");
  console.log(`wrote ${memes.length} placeholder memes -> data/packs/sample/`);
  for (const m of memes) console.log(`  - ${m.id}: ${m.image.src}, ${m.audio.src}`);
}

main();
