import type { ClientContact } from "./clients";
import { phone as written } from "./dayWords";
import { t } from "./words";

/** A way to reach one contact, as a choice under the three dots of their row. */
export type ContactWay = { kind: "call" | "text" | "whatsApp" | "email"; title: string; href: string } | { kind: "copyNumber"; title: string; copies: string };

/** The ways that apply to this person, in the order they show. The iPhone lists the same ones. */
export function contactWays({ phone, email, channel }: ClientContact): ContactWay[] {
  const ways: ContactWay[] = [];
  if (phone) {
    ways.push({ kind: "call", title: t("Call %@", written(phone)), href: `tel:${phone}` });
    ways.push(
      channel === "whatsapp"
        ? // WhatsApp takes the number with its country code and no plus sign.
          { kind: "whatsApp", title: t("Send a WhatsApp message"), href: `https://wa.me/${phone.replace(/\D/g, "")}` }
        : { kind: "text", title: t("Send a text message"), href: `sms:${phone}` },
    );
  }
  if (email) ways.push({ kind: "email", title: t("Email %@", email), href: `mailto:${email}` });
  // A computer often has nothing to call with, and does not say so.
  if (phone) ways.push({ kind: "copyNumber", title: t("Copy the number"), copies: written(phone) });
  return ways;
}
