"use client";

import { useEffect, useMemo, useState } from "react";
import type { DeletionSalon } from "@/core/access";
import { accountNotice, accountWorkLine, closureLines, namedVisits, plainDay } from "@/core/accountWords";
import { LeavingModel } from "@/core/leavingModel";
import type { Session } from "@/core/session";
import { t } from "@/core/words";
import { AccountPage, ErrandSheet } from "./accountParts";
import { ConfirmIdentity } from "./identity";
import { Field, PickGroup, PrimaryButton, StatusNote, useModel, WorkingLine } from "./parts";
import { SetupRow, Waiting } from "./setupParts";

/** Leaving a salon, handing it over, closing it, and deleting the account. Each has its own name and says what it ends. */

interface LeavingProps {
  session: Session;
  back: string;
  onBack: () => void;
  model?: LeavingModel;
  /** For scenes. */
  opening?: Decision;
}

/** What the only owner of a salon can do with it. */
export type Decision = { kind: "handOver" | "close"; salon: DeletionSalon };

function useLeaving(session: Session, given: LeavingModel | undefined): LeavingModel {
  const model = useModel(useMemo(() => given ?? new LeavingModel(session), [given, session]));
  useEffect(() => {
    if (!given) void model.load();
  }, [model, given]);
  return model;
}

/** The two ways out for the only owner, in place, so nobody is sent elsewhere to look for them. */
function Decisions({ salon, onDecide }: { salon: DeletionSalon; onDecide: (decision: Decision) => void }) {
  return (
    <>
      {salon.otherMembers > 0 ? <SetupRow title={t("Make someone else an owner")} onOpen={() => onDecide({ kind: "handOver", salon })} /> : null}
      <SetupRow title={t("Close the salon")} onOpen={() => onDecide({ kind: "close", salon })} />
    </>
  );
}

function DecisionSheet({ model, decision, onClose }: { model: LeavingModel; decision: Decision; onClose: () => void }) {
  const { salon } = decision;
  useEffect(() => {
    if (decision.kind === "handOver" && !model.people) void model.readPeople(salon.businessId);
    if (decision.kind === "close" && !model.closure) void model.readClosure(salon.businessId);
    // Read once, as the dialog opens. A retry is the dialog's own button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decision]);
  if (decision.kind === "handOver") {
    const { people } = model;
    const chosen = people?.find((person) => person.id === model.personId);
    return (
      <ErrandSheet
        model={model}
        work={["readingPeople", "makingOwner"]}
        title={t("Make someone else an owner")}
        text={t("They can do everything you can in %@, also after you leave.", salon.businessName)}
        action={people ? t("Make owner") : t("Try again")}
        canAct={people ? chosen !== undefined : true}
        done={{ head: t("%@ is an owner now.", chosen?.name ?? ""), detail: "" }}
        onAct={() => void (people ? model.makeOwner(salon.businessId) : model.readPeople(salon.businessId))}
        onClose={onClose}
      >
        {people && people.length > 0 ? (
          <PickGroup label={t("Who")} hidesLabel options={people.map((person) => ({ id: person.id, title: person.name }))} chosen={model.personId} onChoose={(id) => model.choosePerson(id)} />
        ) : people ? (
          <p className="account-text">{t("Nobody else has joined yet. Someone has to accept an invitation first.")}</p>
        ) : model.working ? (
          <Waiting rows={2} />
        ) : null}
      </ErrandSheet>
    );
  }
  const { closure } = model;
  return (
    <ErrandSheet
      model={model}
      work={["readingClosure", "closing"]}
      title={t("Close %@", salon.businessName)}
      text={t("Everybody loses access at once. You can open it again for 30 days. After that its clients, pets, photos and records are erased.")}
      action={closure ? t("Close the salon") : t("Try again")}
      destructive={closure !== undefined}
      canAct={closure ? model.matches(salon.businessName) : true}
      done={{ head: t("%@ is closed", salon.businessName), detail: model.closed ? t("You can open it again until %@.", plainDay(model.closed.until, new Date())) : "" }}
      onAct={() => void (closure ? model.close(salon.businessId, salon.businessName) : model.readClosure(salon.businessId))}
      onClose={onClose}
    >
      {closure ? (
        <>
          {closureLines(closure, new Date()).map((line) => (
            <p className="account-text" key={line}>
              {line}
            </p>
          ))}
          <Field label={t("Write %@ to close it", salon.businessName)} value={model.typedName} onChange={(text) => model.typeName(text)} focus />
        </>
      ) : model.working ? (
        <Waiting rows={2} />
      ) : null}
    </ErrandSheet>
  );
}

/** One salon and what leaving it means. */
function SalonCard({ salon, onDecide }: { salon: DeletionSalon; onDecide: (decision: Decision) => void }) {
  const visits = namedVisits(salon, new Date());
  return (
    <section className="card leaving">
      <div className="leaving-text">
        <h2>{salon.businessName}</h2>
        {salon.isOnlyOwner ? <p className="warning">{t("You are its only owner. Choose what happens to it first.")}</p> : <p className="quiet">{t("You leave it. The salon carries on.")}</p>}
        {visits ? <p className="quiet">{visits}</p> : null}
      </div>
      {salon.isOnlyOwner ? <Decisions salon={salon} onDecide={onDecide} /> : null}
    </section>
  );
}

export function LeaveSalon({ session, businessId, back, onBack, model: given, opening }: LeavingProps & { businessId: string }) {
  const model = useLeaving(session, given);
  const [decision, setDecision] = useState(opening);
  // Its name stays on the page while it goes.
  const [name] = useState(() => session.person?.salons.find((salon) => salon.businessId === businessId)?.businessName ?? "");
  const salon = model.salons?.find((one) => one.businessId === businessId);
  const trouble = !model.working && model.trouble?.work === "leaving" ? model.trouble : undefined;
  const isGone = model.salons !== undefined && !salon;
  useEffect(() => {
    // The salon is not this person's any more, such as after it closed in the dialog here.
    if (isGone && !decision && !model.isBusy) {
      onBack();
      void model.refreshPerson();
    }
  }, [isGone, decision, model, onBack, model.isBusy]);
  return (
    <AccountPage title={t("Leave %@", name)} back={back} onBack={onBack} failure={model.failure} isRead={model.salons !== undefined} onRetry={() => void model.load()}>
      {salon?.isOnlyOwner ? (
        <SalonCard salon={salon} onDecide={setDecision} />
      ) : salon ? (
        <>
          <p className="account-text">{t("You lose access to this salon. Your account and your other salons stay. To come back, an owner has to invite you.")}</p>
          {namedVisits(salon, new Date()) ? <p className="account-text">{namedVisits(salon, new Date())}</p> : null}
          {trouble ? <StatusNote kind="failed" notice={accountNotice(trouble)} /> : null}
          {model.working === "leaving" ? (
            <WorkingLine>{accountWorkLine("leaving")}</WorkingLine>
          ) : (
            <PrimaryButton destructive onClick={() => void model.leave(businessId).then((hasLeft) => hasLeft && onBack())}>
              {t("Leave the salon")}
            </PrimaryButton>
          )}
        </>
      ) : null}
      {decision ? (
        <DecisionSheet
          model={model}
          decision={decision}
          onClose={() => {
            setDecision(undefined);
            model.reset();
          }}
        />
      ) : (
        <ConfirmIdentity gate={model.gate} />
      )}
    </AccountPage>
  );
}

export function DeleteAccount({ session, back, onBack, onLast, isLast, model: given, opening }: LeavingProps & { isLast: boolean; onLast: () => void }) {
  const model = useLeaving(session, given);
  const [decision, setDecision] = useState(opening);
  const person = session.person;
  if (!person) return null;
  const trouble = !model.working && model.trouble?.work === "deleting" ? model.trouble : undefined;
  const page = { back, onBack, failure: model.failure, isRead: model.salons !== undefined, onRetry: () => void model.load() };
  if (isLast && model.canDelete) {
    return (
      <AccountPage title={t("Delete your account?")} {...page}>
        <section className="card leaving-text">
          <h2>{t("Erased now")}</h2>
          <p>{t("Your sign-in with %@, your password, codes and PINs, and every device you are signed in on.", person.email)}</p>
          {person.salons.length > 0 ? <p>{t("Your place in %@.", new Intl.ListFormat(undefined, { type: "conjunction" }).format(person.salons.map((salon) => salon.businessName)))}</p> : null}
          {person.closedSalons.map((salon) => (
            <p className="warning" key={salon.businessId}>
              {t("%@ stays closed. Nobody can open it again.", salon.businessName)}
            </p>
          ))}
        </section>
        <section className="card leaving-text">
          <h2>{t("Kept by the salon")}</h2>
          <p>{t("The visits, payments and signatures you recorded, with the name the salon wrote for you. They belong to the salon.")}</p>
        </section>
        {trouble ? <StatusNote kind="failed" notice={accountNotice(trouble)} /> : null}
        {model.working === "deleting" ? (
          <WorkingLine>{accountWorkLine("deleting")}</WorkingLine>
        ) : (
          <PrimaryButton destructive onClick={() => void model.deleteAccount()}>
            {t("Delete my account")}
          </PrimaryButton>
        )}
        <ConfirmIdentity gate={model.gate} />
      </AccountPage>
    );
  }
  return (
    <AccountPage title={t("Delete account")} {...page}>
      <p className="account-text">{t("This is for good. To stop working at one salon, leave that salon and keep your account.")}</p>
      {model.salons?.map((salon) => (
        <SalonCard key={salon.businessId} salon={salon} onDecide={setDecision} />
      ))}
      <PrimaryButton disabled={!model.canDelete} onClick={onLast}>
        {t("Continue")}
      </PrimaryButton>
      {decision ? (
        <DecisionSheet
          model={model}
          decision={decision}
          onClose={() => {
            const hasClosed = model.closed !== undefined;
            setDecision(undefined);
            model.reset();
            if (hasClosed) void model.refreshPerson();
          }}
        />
      ) : null}
    </AccountPage>
  );
}
