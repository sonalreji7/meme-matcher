import { StatusLine } from "./StatusLine";

interface ScreenLoadingProps {
  message: string;
}

/** Loading: friendly copy + determinate progress where possible (§10). */
export function ScreenLoading({ message }: ScreenLoadingProps) {
  return (
    <main className="screen screen-loading">
      <StatusLine text={message} />
      <div className="loading-bar" aria-hidden="true">
        <div className="loading-bar-fill" />
      </div>
    </main>
  );
}
