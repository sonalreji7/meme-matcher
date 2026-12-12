import { StatusLine } from "./StatusLine";

interface ScreenLoadingProps {
  message: string;
  /** Optional escape hatch back to the intro (e.g. unanswered camera prompt). */
  onCancel?: () => void;
  cancelLabel?: string;
}

/** Loading: friendly copy + determinate progress where possible (§10). */
export function ScreenLoading({ message, onCancel, cancelLabel }: ScreenLoadingProps) {
  return (
    <main className="screen screen-loading">
      <StatusLine text={message} />
      <div className="loading-bar" aria-hidden="true">
        <div className="loading-bar-fill" />
      </div>
      {onCancel ? (
        <button type="button" className="start-button" onClick={onCancel}>
          {cancelLabel ?? "Cancel"}
        </button>
      ) : null}
    </main>
  );
}
