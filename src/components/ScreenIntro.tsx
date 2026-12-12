import type { Messages } from "@/services/i18n";
import type { Locale } from "@/services/i18n";

interface ScreenIntroProps {
  messages: Messages;
  locale: Locale;
  onStart: () => void;
  onLocaleChange: (locale: Locale) => void;
}

/** Intro: name, one-line instruction, big Start, privacy line, language toggle (§10). */
export function ScreenIntro({ messages, locale, onStart, onLocaleChange }: ScreenIntroProps) {
  return (
    <main className="screen screen-intro">
      <h1 className="app-title">{messages.appName}</h1>
      <p className="tagline">{messages.tagline}</p>
      <button type="button" className="start-button" onClick={onStart} autoFocus>
        {messages.start}
      </button>
      <p className="privacy-line">🔒 {messages.privacyLine}</p>
      <div className="locale-toggle" role="group" aria-label="Language">
        <button
          type="button"
          aria-pressed={locale === "en"}
          onClick={() => onLocaleChange("en")}
          className={locale === "en" ? "locale-active" : ""}
        >
          EN
        </button>
        <button
          type="button"
          aria-pressed={locale === "ml"}
          onClick={() => onLocaleChange("ml")}
          className={locale === "ml" ? "locale-active" : ""}
        >
          മലയാളം
        </button>
      </div>
    </main>
  );
}
