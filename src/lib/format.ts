export type Locale = "fr" | "en";

export function formatMoney(
  amount: string | number | null | undefined,
  currency = "EUR",
  locale: Locale = "fr"
): string {
  if (amount === null || amount === undefined || amount === "") {
    return "—";
  }
  const numeric = typeof amount === "number" ? amount : Number.parseFloat(amount);
  if (!Number.isFinite(numeric)) {
    return `${amount} ${currency}`;
  }
  try {
    return new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(numeric);
  } catch {
    return `${numeric.toFixed(2)} ${currency}`;
  }
}

export function formatDateTimeWithTz(
  value: string | Date | null | undefined,
  timeZone = "Europe/Paris",
  locale: Locale = "fr"
): string {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-US", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone,
      timeZoneName: "short",
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function formatDateOnly(
  value: string | Date | null | undefined,
  timeZone = "Europe/Paris",
  locale: Locale = "fr"
): string {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-US", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone,
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function formatBytes(bytes: number, locale: Locale = "fr"): string {
  if (bytes < 1024) return `${bytes} ${locale === "fr" ? "o" : "B"}`;
  if (bytes < 1024 * 1024) {
    const kb = (bytes / 1024).toFixed(0);
    return `${kb} ${locale === "fr" ? "Ko" : "KB"}`;
  }
  const mb = (bytes / (1024 * 1024)).toFixed(1).replace(".", locale === "fr" ? "," : ".");
  return `${mb} ${locale === "fr" ? "Mo" : "MB"}`;
}
