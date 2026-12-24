import type { Language } from "@/contract/schemas";
import { env } from "@/server/env";
import { Refusal } from "@/server/http/problem";

const copy: Record<Language, { subject: (code: string) => string; lead: string; life: string; ignore: string }> = {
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

function sender(): { key: string; from: string } {
  const { RESEND_API_KEY: key, SIGN_IN_EMAIL_FROM: from } = env();
  if (!key || !from) {
    throw new Refusal(503, "service_unavailable", { detail: "the sign-in email sender is not configured" });
  }
  return { key, from };
}

/** Refuses before a code is created or counted when no email could be sent. */
export function requireSender(): void {
  sender();
}

/** Emails a sign-in code through Resend, in the language it was asked for in. */
export async function sendSignInCode(to: string, code: string, language: Language): Promise<void> {
  const { key, from } = sender();
  const words = copy[language];
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      from,
      to,
      subject: words.subject(code),
      text: `${words.lead}: ${code}\n\n${words.life}\n${words.ignore}\n`,
      html: `<div style="font-family:-apple-system,'Helvetica Neue',Arial,sans-serif;color:#000;max-width:420px;margin:0 auto;padding:32px 24px">
<p style="font-size:17px;margin:0 0 12px">${words.lead}</p>
<p style="font-size:34px;font-weight:700;letter-spacing:6px;margin:0 0 20px">${code}</p>
<p style="font-size:15px;color:#6b6b70;margin:0 0 6px">${words.life}</p>
<p style="font-size:15px;color:#6b6b70;margin:0">${words.ignore}</p>
</div>`,
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch((error: unknown) => {
    console.error("sign-in email could not be sent", error instanceof Error ? error.name : "unknown");
    throw new Refusal(503, "service_unavailable");
  });
  if (!response.ok) {
    // The body names the reason and never the code.
    console.error("sign-in email was not accepted", response.status, await response.text());
    throw new Refusal(503, "service_unavailable");
  }
}
