import type { RefObject } from "react";
import type { NormalizedBounds } from "@/core/face-selection";
import { HoldRing } from "./HoldRing";

interface VideoPanelProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  /** 0..1 hold progress, or null to hide the ring. */
  holdProgress: number | null;
  /** Face-in-guide indicator (soft guide always drawn). */
  facePresent: boolean;
  /**
   * Bounds of the ONE face being tracked (normalized, pre-mirror).
   * Drawn as a gold box so the active visitor at a crowded stall can
   * see "that's me". Null hides the box (entering/exiting, attract).
   */
  trackedBounds?: NormalizedBounds | null;
  /** Label inside/above the box. */
  trackedLabel?: string;
}

/**
 * Mirrored camera with a soft face guide and the hold ring (PROJECT §10).
 * Mirroring is CSS-only — MediaPipe always sees the true frame.
 */
export function VideoPanel({
  videoRef,
  holdProgress,
  facePresent,
  trackedBounds,
  trackedLabel = "TRACKING YOU",
}: VideoPanelProps) {
  // MediaPipe bounds are in the unmirrored frame; the video is CSS-mirrored,
  // so mirror x: displayX = 1 - (x + width).
  const boxStyle = trackedBounds
    ? {
        left: `${(1 - (trackedBounds.x + trackedBounds.width)) * 100}%`,
        top: `${trackedBounds.y * 100}%`,
        width: `${trackedBounds.width * 100}%`,
        height: `${trackedBounds.height * 100}%`,
      }
    : null;

  return (
    <section className="panel video-panel" aria-label="Camera">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="camera-video"
        aria-hidden="true"
      />
      <div className={`face-guide${facePresent ? " face-guide--active" : ""}`} aria-hidden="true" />
      {boxStyle ? (
        <div className="tracked-face-box" style={boxStyle} aria-hidden="true">
          <span className="tracked-face-label">{trackedLabel}</span>
        </div>
      ) : null}
      {holdProgress !== null ? <HoldRing progress={holdProgress} /> : null}
    </section>
  );
}
