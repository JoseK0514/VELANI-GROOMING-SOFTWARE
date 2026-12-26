import type { Language } from "@/contract/schemas";
import { env } from "@/server/env";
import { Refusal } from "@/server/http/problem";

function sender(): { key: string; from: string } {
  const { RESEND_API_KEY: key, SIGN_IN_EMAIL_FROM: from } = env();
  if (!key || !from) {
    throw new Refusal(503, "service_unavailable", { detail: "the email sender is not configured" });
  }
  return { key, from };
}

/** Refuses before anything is created or counted when no email could be sent. */
export function requireSender(): void {
  sender();
}

interface Email {
  to: string;
  subject: string;
  text: string;
  /** The parts between the margins, already escaped. */
  html: string;
}

const paragraph = { lead: "font-size:17px;margin:0 0 12px", quiet: "font-size:15px;color:#6b6b70;margin:0 0 6px" } as const;
const p = (style: keyof typeof paragraph, html: string) => `<p style="${paragraph[style]}">${html}</p>`;

/** Sends one email through Resend. `what` names it in the log, which never holds its text or who it is for. */
async function send(what: string, { to, subject, text, html }: Email, patience: number): Promise<void> {
  const { key, from } = sender();
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      from,
      to,
      subject,
      text,
      html: `<div style="font-family:-apple-system,'Helvetica Neue',Arial,sans-serif;color:#000;max-width:420px;margin:0 auto;padding:32px 24px">
${html}
</div>`,
    }),
    signal: AbortSignal.timeout(patience),
  }).catch((error: unknown) => {
    console.error(`${what} email could not be sent`, error instanceof Error ? error.name : "unknown");
    throw new Refusal(503, "service_unavailable");
  });
  if (!response.ok) {
    // The body names the reason and never the code.
    console.error(`${what} email was not accepted`, response.status, await response.text());
    throw new Refusal(503, "service_unavailable");
  }
}

// ── The sign-in code ────────────────────────────────────────────────────────

const codeCopy: Record<Language, { subject: (code: string) => string; lead: string; life: string; ignore: string }> = {
  en: {
    subject: (code) => `${code} is your VELANI sign-in code`,
    lead: "Your sign-in code",
    life: "It works for 5 minutes and only once.",
    ignore: "If you didn't ask for it, ignore this email. Nobody can sign in without the code.",
  },
  es: {
    subject: (code) => `${code} es su código para entrar a VELANI`,
    lead: "Su código para entrar",
    life: "Sirve por 5 minutos y una sola vez.",
    ignore: "Si usted no lo pidió, ignore este mensaje. Nadie puede entrar sin el código.",
  },
};

/** Emails a sign-in code in the language it was asked for in. */
export async function sendSignInCode(to: string, code: string, language: Language): Promise<void> {
  const words = codeCopy[language];
  await send(
    "sign-in",
    {
      to,
      subject: words.subject(code),
      text: `${words.lead}: ${code}\n\n${words.life}\n${words.ignore}\n`,
      html: [
        p("lead", words.lead),
        `<p style="font-size:34px;font-weight:700;letter-spacing:6px;margin:0 0 20px">${code}</p>`,
        p("quiet", words.life),
        p("quiet", words.ignore),
      ].join("\n"),
    },
    10_000,
  );
}

// ── An invitation to a salon ────────────────────────────────────────────────

export interface Invitation {
  salon: string;
  /** The owner who sends it, by the email they proved by signing in. */
  owner: { name: string; email: string };
  /** What the invited person uses in the app. Null when they have never used it. */
  language: Language | null;
}

const inviteCopy: Record<
  Language,
  {
    /** After the salon's name. */
    subject: string;
    lead: (owner: string, salon: string) => string;
    how: (email: string) => string;
    from: (owner: string, email: string) => string;
    ignore: string;
  }
> = {
  en: {
    subject: "invited you to PomBop",
    lead: (owner, salon) => `${owner} invited you to work at ${salon}`,
    how: (email) => `Open PomBop and sign in with this email, ${email}. You can accept or decline there.`,
    from: (owner, email) => `Sent by ${owner}, ${email}.`,
    ignore: "If you don't know this person, ignore this email. Nothing happens until you accept.",
  },
  es: {
    subject: "le invitó a PomBop",
    lead: (owner, salon) => `${owner} le invitó a trabajar en ${salon}`,
    how: (email) => `Abra PomBop y entre con este correo, ${email}. Ahí puede aceptar o rechazar.`,
    from: (owner, email) => `La envió ${owner}, ${email}.`,
    ignore: "Si no conoce a esta persona, ignore este mensaje. No pasa nada hasta que usted acepte.",
  },
};

/**
 * A name somebody else wrote, made safe to put in an email that carries our
 * name: one line, and nothing a mail app would turn into a link. A salon can
 * call itself anything, an address included.
 */
const written = (name: string) =>
  name
    .replace(/[\s\p{C}]+/gu, " ")
    .trim()
    .replace(/([.:/@])(?=\S)/gu, "$1\u2060");
const escaped = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** Tells an invited person that an invitation waits for them in the app. */
export async function sendInvitationEmail(to: string, { salon, owner, language }: Invitation): Promise<void> {
  const { WEB_APP_URL: address } = env();
  const [place, person] = [written(salon), written(owner.name)];
  const languages: Language[] = language ? [language] : ["en", "es"];
  const parts = languages.map((spoken) => {
    const words = inviteCopy[spoken];
    return { lead: words.lead(person, place), quiet: [words.how(to), words.from(person, owner.email), words.ignore] };
  });
  const link = address ? `<p style="font-size:17px;margin:0 0 20px"><a href="${escaped(address)}">${escaped(new URL(address).host)}</a></p>` : "";
  await send(
    "invitation",
    {
      to,
      subject: `${place} ${languages.map((spoken) => inviteCopy[spoken].subject).join(" / ")}`,
      text: [...parts.map(({ lead, quiet }) => `${lead}\n\n${quiet.join("\n")}\n`), ...(address ? [`${address}\n`] : [])].join("\n"),
      html: [
        ...parts.map(({ lead, quiet }) => [p("lead", escaped(lead)), ...quiet.map((line) => p("quiet", escaped(line)))].join("\n")),
        ...(link ? [link] : []),
      ].join('\n<div style="height:20px"></div>\n'),
    },
    // Shorter than for a code: an owner is waiting, and can send it again.
    5_000,
  );
}
