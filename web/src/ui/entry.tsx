"use client";

import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { Invitation } from "@/core/account";
import { CreateSalonModel } from "@/core/createSalonModel";
import { rolesText } from "@/core/dayWords";
import { type Failure, failureOf } from "@/core/failure";
import { InvitationModel } from "@/core/invitationModel";
import type { Session } from "@/core/session";
import { SignInModel } from "@/core/signInModel";
import type { Notice } from "@/core/stepWords";
import { t } from "@/core/words";
import { Arrow, NoAnswerIcon, NoConnectionIcon } from "./icons";
import { StartingLogo, Wordmark } from "./brand";
import { PlayedOnce } from "./motion";
import { PublicLinks } from "./publicLinks";
import { AmountStepper, Ask, Card, Fact, Field, LinkButton, PrimaryButton, showNote, StatusNote, useModel, WorkingLine } from "./parts";

/** What went wrong. It comes into view, also when the largest text had it out of sight. */
function EntryNote({ notice }: { notice: Notice }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    showNote(place.current);
  }, [notice.head, notice.detail]);
  return (
    <div ref={place}>
      <StatusNote kind="failed" notice={notice} />
    </div>
  );
}

/**
 * The page a person sees before they are in a salon: the logo, a title, one short text, then the task.
 * On the first page after signing in, `welcomes` lets Velo trot onto the name, once for each person.
 */
export function EntryPage({ title, text, children, wordmark = true, welcomes }: { title: string; text?: ReactNode; children: ReactNode; wordmark?: boolean; welcomes?: Session }) {
  const logo = welcomes?.person ? (
    <PlayedOnce memory={welcomes.memory} moment="welcome" whose={welcomes.person.id}>
      {(plays) => <Wordmark arrives={plays} />}
    </PlayedOnce>
  ) : (
    <Wordmark />
  );
  return (
    <main className="entry branded">
      <div className="entry-column">
        {wordmark ? logo : null}
        <div className="entry-head">
          <h1>{title}</h1>
          {text ? <p>{text}</p> : null}
        </div>
        {children}
      </div>
    </main>
  );
}

/**
 * The app is asking the server who is signed in. It is the picture the iPhone opens with:
 * the logo and nothing else. Only when that takes long do words say what is happening.
 */
export function Starting() {
  return (
    <main className="starting branded" role="status" aria-label={t("Opening PomBop")}>
      <StartingLogo />
      <p aria-hidden="true">{t("Opening PomBop")}</p>
    </main>
  );
}

export function Unreachable({ session, failure }: { session: Session; failure: Failure }) {
  const offline = failure.kind === "offline";
  return (
    <main className="center full branded">
      {offline ? <NoConnectionIcon /> : <NoAnswerIcon />}
      <h2>{offline ? t("No connection") : t("The server did not answer")}</h2>
      <p>{offline ? t("PomBop needs a connection to open your salon. You are still signed in.") : t("You are still signed in. Try again in a moment.")}</p>
      <PrimaryButton onClick={() => void session.start()}>{t("Try again")}</PrimaryButton>
    </main>
  );
}

export function SignIn({ session, model: given }: { session: Session; model?: SignInModel }) {
  const model = useModel(useMemo(() => given ?? new SignInModel(session), [given, session]));
  const onCode = model.step === "code";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void (onCode ? model.signIn() : model.sendCode());
  };
  const text = !onCode
    ? t("Enter your email. We send you an eight-digit code, so there is no password.")
    : model.resent
      ? t("We sent a new code to %@. The earlier one no longer works.", model.address)
      : t("We sent eight digits to %@. The code works for 5 minutes.", model.address);
  const notice = signInNotice(model);
  return (
    <EntryPage title={onCode ? t("Enter your code") : t("Sign in")} text={text}>
      <form className="stack" onSubmit={submit} noValidate>
        {onCode ? (
          <Field
            key="code"
            label={t("Code")}
            placeholder={t("8 digits")}
            value={model.code}
            onChange={(text) => model.typeCode(text)}
            inputMode="numeric"
            autoComplete="one-time-code"
            spaced
            focus
          />
        ) : (
          <Field
            key="email"
            label={t("Email")}
            placeholder={t("name@salon.com")}
            value={model.email}
            onChange={(text) => model.typeEmail(text)}
            type="email"
            inputMode="email"
            autoComplete="email"
            focus
          />
        )}
        {notice && !model.work ? <EntryNote notice={notice} /> : null}
        {model.work === "sendingCode" ? (
          <WorkingLine>{t("Sending the code")}</WorkingLine>
        ) : model.work === "checkingCode" ? (
          <WorkingLine>{t("Checking the code")}</WorkingLine>
        ) : onCode ? (
          <PrimaryButton submit disabled={!model.canSignIn}>
            {t("Sign in")}
          </PrimaryButton>
        ) : (
          <PrimaryButton submit disabled={!model.canSendCode}>
            {t("Send code")}
          </PrimaryButton>
        )}
        {onCode ? (
          <div className="stack start">
            <LinkButton onClick={() => void model.sendNewCode()} disabled={model.work !== undefined}>
              {t("Send a new code")}
            </LinkButton>
            <LinkButton onClick={() => model.useDifferentEmail()} disabled={model.work !== undefined}>
              {t("Use a different email")}
            </LinkButton>
          </div>
        ) : null}
      </form>
      <PublicLinks />
    </EntryPage>
  );
}

function signInNotice(model: SignInModel): Notice | undefined {
  const problem = model.problem;
  if (!problem) return undefined;
  const head = model.failed === "sendingCode" ? t("Not sent.") : t("Not signed in.");
  switch (problem.kind) {
    case "offline":
      return { head, detail: t("Signing in needs a connection.") };
    case "noAnswer":
      return { head, detail: t("The server did not answer. Try again.") };
    case "emailRefused":
      return { head: t("That email does not look right."), detail: t("Check it and send again.") };
    case "wrongCode":
      return { head: t("That code is not right."), detail: t("Check the email and try again. A code stops working after three wrong tries.") };
    case "tooManyTries":
      return { head: t("Too many tries."), detail: t("Send a new code to keep going.") };
    case "wait":
      return {
        head: t("Too many requests."),
        detail: problem.minutes === undefined ? t("Wait a few minutes and try again.") : t("Try again in %lld minutes.", problem.minutes),
      };
  }
}

export function InvitationPage({ session, invitation, model: given }: { session: Session; invitation: Invitation; model?: InvitationModel }) {
  const model = useModel(useMemo(() => given ?? new InvitationModel(session), [given, session]));
  const [asking, setAsking] = useState(false);
  const head = model.failed === "declining" ? t("Not declined.") : t("Not joined.");
  const notice: Notice | undefined =
    model.problem === "offline"
      ? { head, detail: t("Answering an invitation needs a connection.") }
      : model.problem === "noAnswer"
        ? { head, detail: t("The server did not answer. Try again.") }
        : model.problem === "closed"
          ? { head, detail: t("That invitation is no longer open.") }
          : undefined;
  return (
    <EntryPage welcomes={session} title={t("Join %@?", invitation.businessName)} text={t("%@ invited you. Accept only if you work there.", invitation.inviterName)}>
      <Card list>
        <Fact label={t("Salon")} value={invitation.businessName} />
        <Fact label={t("Your role")} value={rolesText(invitation.roles)} />
        <Fact label={t("Invited by")} value={invitation.inviterName} note={invitation.inviterEmail} />
      </Card>
      <div className="stack">
        {notice && !model.work ? <EntryNote notice={notice} /> : null}
        {model.work === "joining" ? (
          <WorkingLine>{t("Joining")}</WorkingLine>
        ) : model.work === "declining" ? (
          <WorkingLine>{t("Declining")}</WorkingLine>
        ) : (
          <PrimaryButton onClick={() => void model.accept(invitation)}>{t("Join %@", invitation.businessName)}</PrimaryButton>
        )}
        <div className="stack start">
          <LinkButton destructive onClick={() => setAsking(true)} disabled={model.work !== undefined}>
            {t("Decline")}
          </LinkButton>
        </div>
      </div>
      {asking ? (
        <Ask
          title={t("Decline the invitation?")}
          text={t("To join later, %@ would have to invite you again.", invitation.inviterName)}
          action={t("Decline")}
          onAct={() => {
            setAsking(false);
            void model.decline(invitation);
          }}
          onClose={() => setAsking(false)}
        />
      ) : null}
    </EntryPage>
  );
}

export function NoSalon({ session, creating: startCreating = false }: { session: Session; creating?: boolean }) {
  const [creating, setCreating] = useState(startCreating);
  const [checking, setChecking] = useState(false);
  const [found, setFound] = useState<"none" | Failure | undefined>();
  const person = session.person;
  if (!person) return null;
  if (creating) return <CreateSalon session={session} onBack={() => setCreating(false)} />;

  const look = async () => {
    setChecking(true);
    setFound(undefined);
    try {
      const fresh = await session.account.me();
      if (fresh.invitations.length === 0 && fresh.salons.length === 0) setFound("none");
      session.update(fresh);
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") session.expire();
      else setFound(failure);
    }
    setChecking(false);
  };
  const declined = session.declined;
  const text = declined
    ? t("You declined the invitation from %@. If that was a mistake, ask %@ to invite you again.", declined.businessName, declined.inviterName)
    : t("No salon has invited %@. If your salon already uses PomBop, ask its owner to invite this email.", person.email);
  const notice: Notice | undefined =
    found === undefined || found === "none"
      ? undefined
      : {
          head: t("Not checked."),
          detail: found.kind === "offline" ? t("Checking needs a connection.") : t("The server did not answer. Try again."),
        };
  return (
    <EntryPage welcomes={session} title={t("No salon yet")} text={text}>
      <div className="card">
        <button type="button" className="row" onClick={() => setCreating(true)}>
          <span className="row-main">
            <span>{t("Create a new salon")}</span>
          </span>
          <Arrow />
        </button>
      </div>
      <div className="stack start">
        {checking ? <WorkingLine>{t("Checking")}</WorkingLine> : <LinkButton onClick={() => void look()}>{t("Check for an invitation")}</LinkButton>}
        {found === "none" ? (
          <p className="quiet" role="status">
            {t("No invitation for this email yet.")}
          </p>
        ) : null}
        {notice ? <EntryNote notice={notice} /> : null}
        <LinkButton onClick={() => void session.signOut()}>{t("Sign out")}</LinkButton>
      </div>
    </EntryPage>
  );
}

export function CreateSalon({ session, onBack, model: given }: { session: Session; onBack?: () => void; model?: CreateSalonModel }) {
  const model = useModel(useMemo(() => given ?? new CreateSalonModel(session), [given, session]));
  const head = t("Not created.");
  const notice: Notice | undefined =
    model.problem === "offline"
      ? { head, detail: t("Creating a salon needs a connection.") }
      : model.problem === "noAnswer"
        ? { head, detail: t("The server did not answer. Try again.") }
        : model.problem === "refused"
          ? { head, detail: t("The server did not accept those names. Check them and try again.") }
          : undefined;
  return (
    <EntryPage
      title={t("Create a new salon")}
      text={t("You become its owner. If your salon already uses PomBop, ask its owner to invite you, so you do not end up with two salons.")}
    >
      <form
        className="stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void model.create();
        }}
      >
        {model.needsName ? (
          <Field
            label={t("Your name")}
            placeholder={t("First and last name")}
            value={model.yourName}
            onChange={(text) => model.set("yourName", text)}
            autoComplete="name"
            focus
          />
        ) : null}
        <Field label={t("Salon name")} value={model.salonName} onChange={(text) => model.set("salonName", text)} autoComplete="organization" focus={!model.needsName} />
        <div className="card">
          <AmountStepper
            title={t("Pets at one time")}
            value={String(model.places)}
            canLower={model.places > CreateSalonModel.minPlaces}
            canRaise={model.places < CreateSalonModel.maxPlaces}
            onLower={() => model.setPlaces(model.places - 1)}
            onRaise={() => model.setPlaces(model.places + 1)}
          />
        </div>
        {notice && !model.isWorking ? <EntryNote notice={notice} /> : null}
        {model.isWorking ? (
          <WorkingLine>{t("Creating the salon")}</WorkingLine>
        ) : (
          <PrimaryButton submit disabled={!model.canCreate}>
            {t("Create salon")}
          </PrimaryButton>
        )}
        {onBack ? (
          <div className="stack start">
            <LinkButton onClick={onBack} disabled={model.isWorking}>
              {t("Back")}
            </LinkButton>
          </div>
        ) : null}
      </form>
    </EntryPage>
  );
}

export function SalonPicker({ session }: { session: Session }) {
  const person = session.person;
  if (!person) return null;
  return (
    <EntryPage welcomes={session} title={t("Choose a salon")}>
      <ul className="card">
        {person.salons.map((salon) => (
          <li key={salon.businessId}>
            <button type="button" className="row" onClick={() => session.choose(salon)}>
              <span className="row-main">
                <strong>{salon.businessName}</strong>
                <span className="quiet">{rolesText(salon.roles)}</span>
              </span>
              <Arrow />
            </button>
          </li>
        ))}
      </ul>
      <div className="stack start">
        <SignOut session={session} />
      </div>
    </EntryPage>
  );
}

/** Signing out asks first, because coming back takes a new code. */
export function SignOut({ session, label }: { session: Session; label?: string }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <LinkButton destructive={!label} onClick={() => setAsking(true)}>
        {label ?? t("Sign out")}
      </LinkButton>
      {asking ? (
        <Ask
          title={t("Sign out?")}
          text={t("You need a new code to sign in again.")}
          action={t("Sign out")}
          onAct={() => void session.signOut()}
          onClose={() => setAsking(false)}
        />
      ) : null}
    </>
  );
}
