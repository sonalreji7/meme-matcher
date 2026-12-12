import { describe, expect, it } from "vitest";
import { isInsideDir } from "@/app/api/media/[...path]/route";
import {
  readImageDimensions,
  sniffAudioType,
  sniffImageType,
} from "@/server/validate-upload";

describe("media path protection (Step 10)", () => {
  const root = "/srv/app/data/packs/sample";

  it("allows files inside the pack dir", () => {
    expect(isInsideDir(root, "/srv/app/data/packs/sample/shocked.jpg")).toBe(true);
    expect(isInsideDir(root, "/srv/app/data/packs/sample/sub/clip.mp3")).toBe(true);
  });

  it("rejects traversal outside the pack dir", () => {
    expect(isInsideDir(root, "/srv/app/data/packs/sample/../secret.txt")).toBe(false);
    expect(isInsideDir(root, "/srv/app/data/packs/other/pack.json")).toBe(false);
    expect(isInsideDir(root, "/etc/passwd")).toBe(false);
  });
});

describe("MIME sniffing (Step 10)", () => {
  it("detects png/jpeg/webp/gif by magic bytes", () => {
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]))).toBe("png");
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
    expect(
      sniffImageType(new Uint8Array([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP")])),
    ).toBe("webp");
    expect(sniffImageType(Buffer.from("GIF89a", "ascii"))).toBe("gif");
    expect(sniffImageType(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it("reads real pixel dimensions from image headers", () => {
    // PNG: 8-byte signature, then IHDR length+type (8), width@16, height@20.
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    new DataView(png.buffer).setUint32(16, 640, false);
    new DataView(png.buffer).setUint32(20, 480, false);
    expect(readImageDimensions(png)).toEqual({ width: 640, height: 480 });

    // GIF: "GIF89a" + LE width@6, height@8.
    const gif = new Uint8Array(10);
    gif.set(Buffer.from("GIF89a", "ascii"), 0);
    new DataView(gif.buffer).setUint16(6, 320, true);
    new DataView(gif.buffer).setUint16(8, 200, true);
    expect(readImageDimensions(gif)).toEqual({ width: 320, height: 200 });

    // JPEG: SOI, APP0 segment, then SOF0 (FFC0) with height@+5, width@+7.
    const j = new Uint8Array(2 + 18 + 2 + 17);
    j.set([0xff, 0xd8], 0);
    j.set([0xff, 0xe0, 0x00, 0x10], 2); // APP0, len 16
    const sof = 2 + 2 + 16;
    j.set([0xff, 0xc0, 0x00, 0x11, 8], sof);
    new DataView(j.buffer).setUint16(sof + 5, 720, false);
    new DataView(j.buffer).setUint16(sof + 7, 1280, false);
    expect(readImageDimensions(j)).toEqual({ width: 1280, height: 720 });

    // Truncated / unknown → null.
    expect(readImageDimensions(new Uint8Array([0x89, 0x50]))).toBeNull();
    expect(readImageDimensions(new Uint8Array([9, 9, 9, 9, 9, 9, 9, 9]))).toBeNull();
  });

  it("detects wav/mp3/ogg/m4a by magic bytes", () => {
    expect(
      sniffAudioType(new Uint8Array([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WAVE")])),
    ).toBe("wav");
    expect(sniffAudioType(Buffer.from("ID3\x03\x00", "binary"))).toBe("mp3");
    expect(sniffAudioType(Buffer.from("OggSxxxx", "ascii"))).toBe("ogg");
    // m4a/mp4 box: [size:4]["ftyp"][brand:4 "M4A "] — 12 bytes minimum.
    expect(
      sniffAudioType(new Uint8Array([0, 0, 0, 24, ...Buffer.from("ftyp"), ...Buffer.from("M4A ")])),
    ).toBe("m4a");
    expect(sniffAudioType(new Uint8Array([9, 9, 9]))).toBeNull();
  });
});
