import type { Messages } from "@/services/i18n";

interface ScreenAttractProps {
  messages: Messages;
  onStart: () => void;
}

/** Kiosk attract loop: big inviting text; any face (or tap) wakes it (§10). */
export function ScreenAttract({ messages, onStart }: ScreenAttractProps) {
  return (
    <main className="screen screen-attract" onClick={onStart}>
      <h1 className="attract-title">{messages.attractTitle}</h1>
      <p className="attract-subtitle">{messages.attractSubtitle}</p>
      <span className="attract-pulse" aria-hidden="true">
        🎭
      </span>
    </main>
  );
}
