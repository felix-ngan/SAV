import { fr } from "./fr";
import { en } from "./en";
import type { Locale } from "../format";

export type Dictionary = typeof fr | typeof en;

export function getDictionary(locale: Locale = "fr"): Dictionary {
  return locale === "en" ? en : fr;
}

export function normalizeLocale(value: string | null | undefined): Locale {
  return value === "en" ? "en" : "fr";
}
