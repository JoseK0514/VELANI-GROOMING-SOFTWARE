import counted from "@/words/shared.en.json";
import shared from "@/words/shared.es.json";
import account from "@/words/web/account.es.json";
import base from "@/words/web/base.es.json";
import booking from "@/words/web/booking.es.json";
import clients from "@/words/web/clients.es.json";
import payments from "@/words/web/payments.es.json";
import setup from "@/words/web/setup.es.json";

/** The two languages the app and the server share. */
export type Language = "en" | "es";

type Entry = string | Record<string, string>;
const spanish: Record<string, Entry> = { ...(shared as Record<string, Entry>), ...account, ...base, ...booking, ...clients, ...payments, ...setup };

/** English is the key itself, except where a phrase changes with a count. */
const english = counted as Record<string, Record<string, string>>;

let language: Language = "en";

/** The language the browser shows pages in. */
export function browserLanguage(): Language {
  return typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("es") ? "es" : "en";
}

export function setLanguage(next: Language): void {
  language = next;
}

export function currentLanguage(): Language {
  return language;
}

/** The locale for dates, times and money. Both markets write US dollars the same way. */
export function currentLocale(): string {
  return language === "es" ? "es-PR" : "en-US";
}

/**
 * A phrase in the person's language. The key is the English, written the way
 * the iPhone's catalog writes it: `%@` for a word and `%lld` for a number.
 */
export function t(key: string, ...values: (string | number)[]): string {
  const entry = language === "es" ? spanish[key] : english[key];
  let template = key;
  if (typeof entry === "string") template = entry;
  else if (entry) template = entry[values[0] === 1 ? "one" : "other"] ?? entry.other ?? key;
  let next = 0;
  return template.replace(/%(?:(\d+)\$)?(?:@|lld)/g, (_match, position: string | undefined) => {
    const value = values[position ? Number(position) - 1 : next++];
    return value === undefined ? "" : String(value);
  });
}
