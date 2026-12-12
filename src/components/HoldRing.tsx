interface HoldRingProps {
  /** 0..1 progress through the hold. */
  progress: number;
}

/**
 * Ring around the video that fills over holdMs (PROJECT §10).
 * Purely presentational: the controller owns the timer and passes progress.
 */
export function HoldRing({ progress }: HoldRingProps) {
  const clamped = Math.max(0, Math.min(1, progress));
  const pct = Math.round(clamped * 100);
  return (
    <div className="hold-ring" aria-hidden="true">
      <svg viewBox="0 0 100 100" className="hold-ring-svg">
        <circle cx="50" cy="50" r="45" className="hold-ring-track" />
        <circle
          cx="50"
          cy="50"
          r="45"
          className="hold-ring-fill"
          strokeDasharray={`${(clamped * 283).toFixed(1)} 283`}
          transform="rotate(-90 50 50)"
        />
      </svg>
      <span className="hold-ring-label">{pct}%</span>
    </div>
  );
}
