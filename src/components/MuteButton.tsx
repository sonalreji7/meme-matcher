interface MuteButtonProps {
  muted: boolean;
  onToggle: () => void;
  labels: { mute: string; unmute: string };
}

/** Always-visible mute control (PROJECT §10). Keyboard: M. */
export function MuteButton({ muted, onToggle, labels }: MuteButtonProps) {
  return (
    <button
      type="button"
      className="mute-button"
      aria-pressed={muted}
      aria-label={muted ? labels.unmute : labels.mute}
      onClick={onToggle}
    >
      {muted ? "🔇" : "🔊"} {muted ? labels.unmute : labels.mute}
    </button>
  );
}
