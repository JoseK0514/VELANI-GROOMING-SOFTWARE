"use client";

import { useEffect, useMemo } from "react";
import type { SharedPlace } from "@/core/access";
import { pinNotice } from "@/core/accountWords";
import { ChooserModel } from "@/core/chooserModel";
import { idleSeconds, type Session } from "@/core/session";
import { t } from "@/core/words";
import { PinField } from "./accessFields";
import { EntryPage } from "./entry";
import { Arrow, LinkButton, StatusNote, useModel, WorkingLine } from "./parts";

/** A device the staff share, with nobody in it: the salon, its people, and then the PIN of whoever was pressed. */
export function Chooser({ session, place, model: given }: { session: Session; place: SharedPlace; model?: ChooserModel }) {
  const model = useModel(useMemo(() => given ?? new ChooserModel(session, place), [given, session, place]));
  const person = model.chosen;
  if (person) return <EnterPin model={model} />;
  return (
    <EntryPage title={t("Who is working?")} text={place.businessName}>
      <ul className="card names">
        {place.staff.map((one) => (
          <li key={one.memberId}>
            <button type="button" className="row" onClick={() => model.choose(one)}>
              <span className="row-main">
                <strong>{one.name}</strong>
                {model.isLocked(one) ? <span className="quiet">{t("Locked for now")}</span> : null}
              </span>
              <Arrow />
            </button>
          </li>
        ))}
      </ul>
      <div className="stack start">
        <LinkButton onClick={() => session.openSignIn(false)}>{t("Sign in with email")}</LinkButton>
      </div>
    </EntryPage>
  );
}

function EnterPin({ model }: { model: ChooserModel }) {
  const person = model.chosen;
  if (!person) return null;
  const back = <LinkButton onClick={() => model.back()}>{t("Someone else")}</LinkButton>;
  if (!person.hasPin) {
    return (
      <EntryPage title={person.name} text={t("You have no PIN yet. Sign in once with your own email, and then choose it.")}>
        <button type="button" className="primary" onClick={() => model.makePin()}>
          {t("Make my PIN")}
        </button>
        <div className="stack start">{back}</div>
      </EntryPage>
    );
  }
  const isLocked = model.problem?.kind === "locked";
  return (
    <EntryPage title={person.name}>
      <form className="stack" onSubmit={(event) => (event.preventDefault(), void model.enter())}>
        <PinField label={t("PIN")} value={model.pin} onChange={(text) => model.type(text)} focus refocus={model.cleared} isHidden isWrong={model.problem?.kind === "wrongPin"} disabled={isLocked || model.isChecking} />
        {model.problem && !model.isChecking ? <StatusNote kind="failed" notice={pinNotice(model.problem, new Date())} /> : null}
        {model.isChecking ? <WorkingLine>{t("Opening the salon")}</WorkingLine> : null}
      </form>
      <div className="stack start">
        {back}
        <LinkButton onClick={() => model.makePin()} disabled={model.isChecking}>
          {t("I forgot my PIN")}
        </LinkButton>
      </div>
    </EntryPage>
  );
}

const touches = ["pointerdown", "keydown", "wheel", "touchmove"] as const;

/** On a shared device, goes back to the names after five minutes without a touch, also when the computer slept meanwhile. */
export function useLeavesWhenIdle(session: Session): void {
  const isWatched = session.isShared && session.person !== undefined;
  useEffect(() => {
    if (!isWatched) return;
    let noted = 0;
    const touched = () => {
      // The first touch after a long absence belongs to whoever is next.
      if (session.isLeftAlone) return void session.switchPerson();
      if (Date.now() - noted < 5_000) return;
      noted = Date.now();
      session.touched();
    };
    const look = () => {
      if (session.isLeftAlone) void session.switchPerson();
    };
    const timer = window.setInterval(look, Math.min(10_000, (idleSeconds * 1000) / 4));
    const seen = () => document.visibilityState === "visible" && look();
    for (const name of touches) window.addEventListener(name, touched, { passive: true, capture: true });
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("pageshow", look);
    return () => {
      window.clearInterval(timer);
      for (const name of touches) window.removeEventListener(name, touched, { capture: true });
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("pageshow", look);
    };
  }, [session, isWatched]);
}
