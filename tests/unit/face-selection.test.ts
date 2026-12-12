import { describe, expect, it } from "vitest";
import {
  boundsFromLandmarks,
  boundsIou,
  centreDistance,
  selectTrackedFace,
  type NormalizedBounds,
} from "@/core/face-selection";

const box = (x: number, y: number, w: number, h: number): NormalizedBounds => ({
  x,
  y,
  width: h ? w : w,
  height: h,
});

describe("face-selection (crowded stall tracking)", () => {
  it("computes IoU and centre distance", () => {
    const a = box(0.1, 0.1, 0.4, 0.4);
    const b = box(0.3, 0.1, 0.4, 0.4);
    expect(boundsIou(a, b)).toBeCloseTo(1 / 3);
    expect(boundsIou(a, a)).toBeCloseTo(1);
    expect(boundsIou(a, box(0.8, 0.8, 0.1, 0.1))).toBe(0);
    expect(centreDistance(a, b)).toBeCloseTo(0.2);
  });

  it("with no previous face picks the prominent central face", () => {
    const smallEdge = { bounds: box(0.02, 0.02, 0.12, 0.12), payload: "edge" };
    const bigCentre = { bounds: box(0.35, 0.2, 0.35, 0.45), payload: "centre" };
    const picked = selectTrackedFace([smallEdge, bigCentre], null);
    expect(picked?.payload).toBe("centre");
  });

  it("locks onto the previous face instead of jumping to a bigger bystander", () => {
    const previous = box(0.1, 0.2, 0.3, 0.4);
    const meNext = { bounds: box(0.14, 0.22, 0.3, 0.4), payload: "me" };
    const biggerOther = { bounds: box(0.55, 0.1, 0.4, 0.55), payload: "other" };
    const picked = selectTrackedFace([biggerOther, meNext], previous);
    expect(picked?.payload).toBe("me");
  });

  it("falls back to best candidate when the tracked face leaves", () => {
    const previous = box(0.05, 0.1, 0.25, 0.35);
    const other = { bounds: box(0.5, 0.2, 0.35, 0.45), payload: "other" };
    const picked = selectTrackedFace([other], previous);
    expect(picked?.payload).toBe("other");
  });

  it("ignores tiny detections and invalid boxes", () => {
    const tiny = { bounds: box(0.4, 0.4, 0.03, 0.03), payload: "tiny" };
    const bad = { bounds: { x: Number.NaN, y: 0, width: 0.3, height: 0.3 }, payload: "bad" };
    expect(selectTrackedFace([tiny, bad], null)).toBeNull();
  });

  it("boundsFromLandmarks pads, clamps and rejects empties", () => {
    const pts = [
      { x: 0.4, y: 0.3 },
      { x: 0.6, y: 0.5 },
      { x: 0.5, y: 0.7 },
    ];
    const b = boundsFromLandmarks(pts, 0.1);
    expect(b).not.toBeNull();
    expect(b!.x).toBeCloseTo(0.38);
    expect(b!.width).toBeCloseTo(0.24);
    expect(boundsFromLandmarks([], 0.1)).toBeNull();
    expect(
      boundsFromLandmarks(
        [
          { x: 0.01, y: 0.01 },
          { x: 0.03, y: 0.03 },
        ],
        1,
      ),
    ).toMatchObject({
      x: 0,
      y: 0,
    });
  });

  it("quality breaks ties between similar faces", () => {
    const a = { bounds: box(0.2, 0.2, 0.3, 0.4), payload: "a", quality: 0.9 };
    const b = { bounds: box(0.2, 0.2, 0.3, 0.4), payload: "b", quality: 0.2 };
    expect(selectTrackedFace([b, a], null)?.payload).toBe("a");
  });
});
