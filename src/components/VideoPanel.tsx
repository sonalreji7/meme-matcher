import type { RefObject } from "react";
import { HoldRing } from "./HoldRing";

interface VideoPanelProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  /** 0..1 hold progress, or null to hide the ring. */
  holdProgress: number | null;
  /** Face-in-guide indicator (soft guide always drawn). */
  facePresent: boolean;
}

/**
 * Mirrored camera with a soft face guide and the hold ring (PROJECT §10).
 * Mirroring is CSS-only — MediaPipe always sees the true frame.
 */
export function VideoPanel({ videoRef, holdProgress, facePresent }: VideoPanelProps) {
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
      {holdProgress !== null ? <HoldRing progress={holdProgress} /> : null}
    </section>
  );
}
