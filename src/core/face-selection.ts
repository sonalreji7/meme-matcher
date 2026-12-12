/**
 * Tracked-face selection for crowded stalls (Step 13+).
 * Pure geometry: given detected normalized face bounds and the previously
 * tracked face, choose which face the player should follow. This is NOT
 * recognition — no identity is computed or stored; selection is only
 * "keep following the same physical face in the frame".
 */

export interface NormalizedBounds {
  /** 0..1 relative to frame width (pre-mirror, as MediaPipe returns). */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Bounds box derived from normalized landmarks. Pure; unit-tested. */
export function boundsFromLandmarks(
  points: readonly { x: number; y: number }[],
  padding = 0.12,
): NormalizedBounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let seen = false;
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    seen = true;
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!seen || maxX <= minX || maxY <= minY) return null;
  const padX = (maxX - minX) * padding;
  const padY = (maxY - minY) * padding;
  const x = Math.max(0, minX - padX);
  const y = Math.max(0, minY - padY);
  return {
    x,
    y,
    width: Math.min(1 - x, maxX - minX + padX * 2),
    height: Math.min(1 - y, maxY - minY + padY * 2),
  };
}

export interface DetectedFaceCandidate<T = unknown> {
  bounds: NormalizedBounds;
  /** Opaque payload carried through selection (usually the feature vector). */
  payload: T;
  /** Optional detector confidence/visibility 0..1. Higher is better. */
  quality?: number;
}

export interface FaceSelectionOptions {
  /** Minimum box area (w*h) to consider a face "prominent enough". */
  minArea?: number;
  /** Centre-distance (frame units) within which a prior face is a lock candidate. */
  lockCentreDistance?: number;
  /** Guide centre (normalized). Defaults to frame centre. */
  guideCentre?: { x: number; y: number };
}

const DEFAULTS: Required<FaceSelectionOptions> = {
  minArea: 0.01,
  lockCentreDistance: 0.22,
  guideCentre: { x: 0.5, y: 0.5 },
};

export function boundsArea(b: NormalizedBounds): number {
  return Math.max(0, b.width) * Math.max(0, b.height);
}

export function boundsCentre(b: NormalizedBounds): { x: number; y: number } {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

export function centreDistance(a: NormalizedBounds, b: NormalizedBounds): number {
  const ca = boundsCentre(a);
  const cb = boundsCentre(b);
  return Math.hypot(ca.x - cb.x, ca.y - cb.y);
}

/** Intersection-over-union of two normalized boxes (0..1). */
export function boundsIou(a: NormalizedBounds, b: NormalizedBounds): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = boundsArea(a) + boundsArea(b) - inter;
  return union <= 0 ? 0 : inter / union;
}

/**
 * Select the face to track.
 *
 * 1. Drop implausibly small detections.
 * 2. If a previous face exists, keep the nearest overlapping/nearby one
 *    (lock hysteresis) — in a crowd this prevents box/identity flicker
 *    between bystanders.
 * 3. Otherwise pick the best-scoring prominent face: mostly area, some
 *    centrality, plus detector quality when provided.
 *
 * Returns null when no candidate qualifies.
 */
export function selectTrackedFace<T>(
  candidates: readonly DetectedFaceCandidate<T>[],
  previous: NormalizedBounds | null,
  options: FaceSelectionOptions = {},
): DetectedFaceCandidate<T> | null {
  const opts = { ...DEFAULTS, ...options };
  const usable = candidates.filter(
    (c) =>
      Number.isFinite(c.bounds.x) &&
      Number.isFinite(c.bounds.y) &&
      Number.isFinite(c.bounds.width) &&
      Number.isFinite(c.bounds.height) &&
      c.bounds.width > 0 &&
      c.bounds.height > 0 &&
      boundsArea(c.bounds) >= opts.minArea,
  );
  if (usable.length === 0) return null;

  if (previous) {
    let best: DetectedFaceCandidate<T> | null = null;
    let bestScore = -Infinity;
    for (const c of usable) {
      const d = centreDistance(c.bounds, previous);
      const locked = boundsIou(c.bounds, previous) >= 0.2 || d <= opts.lockCentreDistance;
      if (!locked) continue;
      // Prefer locked candidates by combined proximity + overlap + size.
      const score = boundsIou(c.bounds, previous) * 2 - d + boundsArea(c.bounds);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best) return best;
  }

  let best: DetectedFaceCandidate<T> | null = null;
  let bestScore = -Infinity;
  for (const c of usable) {
    const centre = boundsCentre(c.bounds);
    const guideDist = Math.hypot(centre.x - opts.guideCentre.x, centre.y - opts.guideCentre.y);
    const quality = c.quality !== undefined && Number.isFinite(c.quality) ? c.quality : 0.5;
    const score = boundsArea(c.bounds) * 2 + quality * 0.25 - guideDist * 0.35;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}
