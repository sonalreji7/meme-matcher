import en from "@/messages/en.json";
import ml from "@/messages/ml.json";

/**
 * Tiny i18n (PROJECT.md §5 Step 8). Two locales: English + Malayalam.
 * Malayalam strings are placeholders pending native-speaker review
 * (listed in PROGRESS.md) — clearly marked in ml.json with "_note".
 */

export type Locale = "en" | "ml";

export interface Messages {
  appName: string;
  tagline: string;
  start: string;
  privacyLine: string;
  language: string;
  loadingCamera: string;
  loadingModel: string;
  loadingPack: string;
  readyStatus: string;
  holdStatus: string;
  revealedStatus: string;
  cooldownStatus: string;
  attractTitle: string;
  attractSubtitle: string;
  mute: string;
  unmute: string;
  cancel: string;
  retry: string;
  goAgain: string;
  matchLabel: string;
  hintRotate: string[];
  holdHint: string;
}

const catalogs: Record<Locale, Messages> = {
  en: en as Messages,
  // ml.json marks itself with placeholder strings; cast through Messages.
  ml: ml as unknown as Messages,
};

export function isLocale(value: string | null | undefined): value is Locale {
  return value === "en" || value === "ml";
}

export function getMessages(locale: Locale): Messages {
  return catalogs[locale] ?? catalogs.en;
}

export function detectLocale(): Locale {
  if (typeof navigator === "undefined") return "en";
  const lang = (navigator.language ?? "").toLowerCase();
  return lang.startsWith("ml") ? "ml" : "en";
}
