import { describe, expect, it } from "vitest";
import { isInsideDir } from "@/app/api/media/[...path]/route";
import { sniffAudioType, sniffImageType } from "@/server/validate-upload";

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
