"use client";

import type { IdentityGate } from "@/core/accountErrands";
import { typedNotice } from "@/core/accountWords";
import { t } from "@/core/words";
import { CodeField, HiddenEmail, PasswordField } from "./accessFields";
import { LinkButton, Sheet, useModel } from "./parts";

/** "Confirm it's you", over whatever asked for it. When it closes, what was being done carries on. */
export function ConfirmIdentity({ gate: given }: { gate: IdentityGate }) {
  const gate = useModel(given);
  if (!gate.isOpen) return null;
  const byCode = gate.way === "code";
  const isBusy = gate.work !== undefined;
  const text = !byCode ? undefined : gate.isSent ? t("We sent eight digits to %@. The code works for 5 minutes.", gate.address) : t("We send a code to %@.", gate.address);
  return (
    <Sheet
      title={t("Confirm it is you")}
      text={text}
      action={byCode && !gate.isSent ? t("Email me a code") : t("Confirm")}
      canAct={gate.canAct}
      working={gate.work === "sendingCode" ? t("Sending the code") : gate.work === "checking" ? t("Checking") : undefined}
      notice={gate.problem && !isBusy ? (gate.problem.kind === "wrongPassword" ? { head: t("That password is not right."), detail: t("Try again, or get a code by email.") } : typedNotice(gate.problem)) : undefined}
      onAct={() => void gate.act()}
      onClose={() => gate.cancel()}
    >
      {byCode ? (
        gate.isSent ? (
          <CodeField value={gate.code} onChange={(text) => gate.typeCode(text)} focus refocus={gate.cleared} isWrong={gate.problem?.kind === "wrongCode"} />
        ) : null
      ) : (
        <>
          <HiddenEmail email={gate.address} />
          <PasswordField label={t("Password")} value={gate.password} onChange={(text) => gate.typePassword(text)} focus refocus={gate.cleared} isWrong={gate.problem?.kind === "wrongPassword"} />
        </>
      )}
      <div className="stack start">
        {byCode && gate.isSent ? (
          <LinkButton onClick={() => void gate.sendCode()} disabled={isBusy}>
            {t("Send a new code")}
          </LinkButton>
        ) : null}
        {gate.hasPassword ? (
          <LinkButton onClick={() => gate.turnTo(byCode ? "password" : "code")} disabled={isBusy}>
            {byCode ? t("Use my password") : t("Email me a code instead")}
          </LinkButton>
        ) : null}
      </div>
    </Sheet>
  );
}
