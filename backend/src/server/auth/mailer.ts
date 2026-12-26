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

// ── Codes ───────────────────────────────────────────────────────────────────

/** What a code is for. The subject and the first line say so, because a code of one kind does nothing for another. */
export type CodeEmail = "signIn" | "password" | "identity" | "email";

interface CodeCopy {
  subject: (code: string) => string;
  lead: string;
  ignore: string;
}
const codeLife: Record<Language, string> = {
  en: "It works for 5 minutes and only once.",
  es: "Sirve por 5 minutos y una sola vez.",
};
const codeCopy: Record<CodeEmail, Record<Language, CodeCopy>> = {
  signIn: {
    en: {
      subject: (code) => `${code} is your PomBop sign-in code`,
      lead: "Your sign-in code",
      ignore: "If you didn't ask for it, ignore this email. Nobody can sign in without the code.",
    },
    es: {
      subject: (code) => `${code} es su código para entrar a PomBop`,
      lead: "Su código para entrar",
      ignore: "Si usted no lo pidió, ignore este mensaje. Nadie puede entrar sin el código.",
    },
  },
  password: {
    en: {
      subject: (code) => `${code} is your code to choose a new PomBop password`,
      lead: "Your code to choose a new password",
      ignore: "If you didn't ask for it, ignore this email. Your password stays the same.",
    },
    es: {
      subject: (code) => `${code} es su código para elegir una contraseña nueva en PomBop`,
      lead: "Su código para elegir una contraseña nueva",
      ignore: "Si usted no lo pidió, ignore este mensaje. Su contraseña no cambia.",
    },
  },
  identity: {
    en: {
      subject: (code) => `${code} is your code to confirm it's you in PomBop`,
      lead: "Your code to confirm it's you",
      ignore: "If you didn't ask for it, someone may be using PomBop on a device where you are signed in. Sign in and end the sessions you don't recognize.",
    },
    es: {
      subject: (code) => `${code} es su código para confirmar que es usted en PomBop`,
      lead: "Su código para confirmar que es usted",
      ignore: "Si usted no lo pidió, alguien puede estar usando PomBop en un dispositivo donde usted entró. Entre y cierre las sesiones que no reconozca.",
    },
  },
  email: {
    en: {
      subject: (code) => `${code} is your code to use this email in PomBop`,
      lead: "Your code to use this email",
      ignore: "If you didn't ask for it, ignore this email. Nothing changes without the code.",
    },
    es: {
      subject: (code) => `${code} es su código para usar este correo en PomBop`,
      lead: "Su código para usar este correo",
      ignore: "Si usted no lo pidió, ignore este mensaje. Nada cambia sin el código.",
    },
  },
};

/** Emails a code in the language given. */
export async function sendCode(kind: CodeEmail, to: string, code: string, language: Language): Promise<void> {
  const words = codeCopy[kind][language];
  await send(
    `${kind} code`,
    {
      to,
      subject: words.subject(code),
      text: `${words.lead}: ${code}\n\n${codeLife[language]}\n${words.ignore}\n`,
      html: [
        p("lead", words.lead),
        `<p style="font-size:34px;font-weight:700;letter-spacing:6px;margin:0 0 20px">${code}</p>`,
        p("quiet", codeLife[language]),
        p("quiet", words.ignore),
      ].join("\n"),
    },
    10_000,
  );
}

/** Emails a sign-in code in the language it was asked for in. */
export const sendSignInCode = (to: string, code: string, language: Language): Promise<void> => sendCode("signIn", to, code, language);

// ── What happened to the person's account ───────────────────────────────────

/** A change the person hears about, in case it was not them who made it. */
export type Notice = "passwordChanged" | "recoveryMade" | "recoveryUsed" | "emailChanged";

const pinRemovedCopy: Record<Language, string> = {
  en: "Your PIN stopped working too: make a new one in PomBop.",
  es: "Su PIN también dejó de servir: cree uno nuevo en PomBop.",
};

const noticeCopy: Record<Notice, Record<Language, { subject: string; lead: string; more: string }>> = {
  passwordChanged: {
    en: {
      subject: "Your PomBop password was changed",
      lead: "Your password was changed",
      more: "If you had an emergency code, it no longer works: make a new one in PomBop. If it wasn't you who changed the password, open PomBop and choose a new one from the sign-in screen.",
    },
    es: {
      subject: "Su contraseña de PomBop cambió",
      lead: "Su contraseña cambió",
      more: "Si tenía un código de emergencia, ya no sirve: cree uno nuevo en PomBop. Si no fue usted quien cambió la contraseña, abra PomBop y elija una nueva desde la pantalla de entrada.",
    },
  },
  recoveryMade: {
    en: {
      subject: "A PomBop emergency code was made",
      lead: "An emergency code was made for your account",
      more: "It signs in without this email, and any earlier one stopped working. If it was you, there is nothing to do. If it wasn't, open PomBop and choose a new password from the sign-in screen. That ends the code and signs out every device.",
    },
    es: {
      subject: "Se creó un código de emergencia de PomBop",
      lead: "Se creó un código de emergencia para su cuenta",
      more: "Sirve para entrar sin este correo, y si había uno anterior, ya no sirve. Si fue usted, no tiene que hacer nada. Si no fue usted, abra PomBop y elija una contraseña nueva desde la pantalla de entrada. Eso anula el código y cierra la sesión en todos los dispositivos.",
    },
  },
  recoveryUsed: {
    en: {
      subject: "Your PomBop emergency code was used",
      lead: "Someone signed in with your emergency code",
      more: "That code no longer works. If it was you, make a new one in PomBop. If it wasn't, sign in with a code sent to this email, sign out your other devices and change your password.",
    },
    es: {
      subject: "Se usó su código de emergencia de PomBop",
      lead: "Alguien entró con su código de emergencia",
      more: "Ese código ya no sirve. Si fue usted, cree uno nuevo en PomBop. Si no fue usted, entre con un código enviado a este correo, cierre la sesión en sus otros dispositivos y cambie su contraseña.",
    },
  },
  emailChanged: {
    en: {
      subject: "Your PomBop email was changed",
      lead: "Your account now uses another email",
      more: "This address no longer signs in to PomBop. If it wasn't you, tell an owner of your salon.",
    },
    es: {
      subject: "Su correo de PomBop cambió",
      lead: "Su cuenta ahora usa otro correo",
      more: "Esta dirección ya no entra a PomBop. Si no fue usted, avise a un dueño de su salón.",
    },
  },
};

/** Tells a person what happened to their account, and that their PIN went with it when they had one. */
export async function sendNotice(kind: Notice, to: string, language: Language, { pinRemoved = false } = {}): Promise<void> {
  const { subject, lead, more: rest } = noticeCopy[kind][language];
  const more = pinRemoved ? `${pinRemovedCopy[language]} ${rest}` : rest;
  await send(`${kind} notice`, { to, subject, text: `${lead}\n\n${more}\n`, html: [p("lead", lead), p("quiet", more)].join("\n") }, 10_000);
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
