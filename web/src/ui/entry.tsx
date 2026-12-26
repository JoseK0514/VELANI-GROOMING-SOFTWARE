"use client";

import { type FormEvent, type ReactNode, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ClosedSalon, Invitation } from "@/core/account";
import { AccountModel } from "@/core/accountModel";
import { accountNotice, codeEndsText, withLostPin, plainDay, signInNotice, signInWorkLine } from "@/core/accountWords";
import { CreateSalonModel } from "@/core/createSalonModel";
import { rolesText } from "@/core/dayWords";
import { type Failure, failureOf } from "@/core/failure";
import { InvitationModel } from "@/core/invitationModel";
import type { Session } from "@/core/session";
import { SignInModel } from "@/core/signInModel";
import type { Notice } from "@/core/stepWords";
import { t } from "@/core/words";
import { CodeField, HiddenEmail, PasswordField, QuietCheck } from "./accessFields";
import { RecoverySheet } from "./accountParts";
import { ConfirmIdentity } from "./identity";
import { Arrow, NoAnswerIcon, NoConnectionIcon } from "./icons";
import { StartingLogo, Wordmark } from "./brand";
import { PlayedOnce } from "./motion";
import { PublicLinks } from "./publicLinks";
import { AmountStepper, Ask, Card, Fact, Field, LinkButton, NoteId, PrimaryButton, showNote, StatusNote, useModel, WorkingLine } from "./parts";

/** What went wrong, and under it what helps. Both come into view, also over a phone's keyboard. */
export function EntryNote({ notice, children }: { notice: Notice; children?: ReactNode }) {
  const place = useRef<HTMLDivElement>(null);
  const id = useContext(NoteId);
  useEffect(() => {
    showNote(place.current);
    // A phone's keyboard covers the page without making it shorter, so the part that is seen is asked for too.
    const seen = window.visualViewport;
    const at = place.current?.getBoundingClientRect();
    const hidden = seen && at ? Math.min(at.bottom + 8 - (seen.offsetTop + seen.height), at.top - seen.offsetTop) : 0;
    if (hidden > 1) window.scrollBy({ top: hidden });
  }, [notice.head, notice.detail]);
  return (
    <div ref={place}>
      <StatusNote id={id} kind="failed" notice={notice} />
      {children}
    </div>
  );
}

/**
 * The page a person sees before they are in a salon: the logo, a title, one short text, then the task.
 * On the first page after signing in, `welcomes` lets Velo trot onto the name, once for each person.
 */
export function EntryPage({ title, text, children, wordmark = true, welcomes }: { title: string; text?: ReactNode; children: ReactNode; wordmark?: boolean; welcomes?: Session }) {
  const noteId = useId();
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
        <NoteId.Provider value={noteId}>{children}</NoteId.Provider>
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

export function Unreachable({ session, failure, isLeaving = false }: { session: Session; failure: Failure; /** Whoever was here has left. */ isLeaving?: boolean }) {
  const offline = failure.kind === "offline";
  if (isLeaving) {
    return (
      <main className="center full branded">
        {offline ? <NoConnectionIcon /> : <NoAnswerIcon />}
        <h2>{offline ? t("No connection") : t("The server did not answer")}</h2>
        <p>{t("The last person has left this screen. The next one can sign in once there is a connection.")}</p>
        <PrimaryButton onClick={() => void session.start()}>{t("Try again")}</PrimaryButton>
      </main>
    );
  }
  return (
    <main className="center full branded">
      {offline ? <NoConnectionIcon /> : <NoAnswerIcon />}
      <h2>{offline ? t("No connection") : t("The server did not answer")}</h2>
      <p>{offline ? t("PomBop needs a connection to open your salon. You are still signed in.") : t("You are still signed in. Try again in a moment.")}</p>
      <PrimaryButton onClick={() => void session.start()}>{t("Try again")}</PrimaryButton>
    </main>
  );
}

/** The words over each way in. The first page needs few, because the fields say the rest. */
function signInHead(model: SignInModel, session: Session): { title: string; text?: string } {
  switch (model.step) {
    case "email":
      return { title: t("Sign in"), text: session.pinToMake ? t("After that you choose your PIN.") : undefined };
    case "code":
      return {
        title: t("Enter your code"),
        text: model.resent ? t("We sent a new code to %@. The earlier one no longer works.", model.address) : t("We sent eight digits to %@. The code works for 5 minutes.", model.address),
      };
    case "forgot":
      return { title: t("Forgot your password?"), text: t("We send a code to your email. With it you choose a new password.") };
    case "newPassword":
      return { title: t("Choose a new password"), text: t("If %@ has an account, a code is on its way. It works for 5 minutes.", model.address) };
    case "recovery":
      return { title: t("Use your emergency code"), text: t("The twenty letters and digits you saved when you made it. It works once.") };
  }
}

/** The page's main button, by what the person has come to do. */
function signInAction(model: SignInModel): { title: string; enabled: boolean; act: () => Promise<void> } {
  switch (model.step) {
    case "email":
      return { title: t("Sign in"), enabled: model.canUsePassword, act: () => model.signInWithPassword() };
    case "code":
      return { title: t("Sign in"), enabled: model.canSignIn, act: () => model.signIn() };
    case "forgot":
      return { title: t("Send code"), enabled: model.canSendCode, act: () => model.sendCode() };
    case "newPassword":
      return { title: t("Save and sign in"), enabled: model.canSaveNewPassword, act: () => model.saveNewPassword() };
    case "recovery":
      return { title: t("Sign in"), enabled: model.canUseRecovery, act: () => model.useRecoveryCode() };
  }
}

export function SignIn({ session, model: given }: { session: Session; model?: SignInModel }) {
  const model = useModel(useMemo(() => given ?? new SignInModel(session), [given, session]));
  const { step, problem } = model;
  const isBusy = model.work !== undefined;
  const head = signInHead(model, session);
  const main = signInAction(model);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (main.enabled) void main.act();
  };
  const notice = problem && !isBusy ? signInNotice(problem, model.failed) : undefined;
  const email = (
    <Field
      key="email"
      label={t("Email")}
      placeholder={t("name@salon.com")}
      value={model.email}
      onChange={(text) => model.typeEmail(text)}
      type="email"
      inputMode="email"
      autoComplete="username"
      focus
      refocus={problem?.kind === "emailMissing" || problem?.kind === "emailRefused" ? model.cleared : 0}
      isWrong={problem?.kind === "emailMissing" || problem?.kind === "emailRefused"}
    />
  );
  const code = <CodeField key="code" value={model.code} onChange={(text) => model.typeCode(text)} focus refocus={model.cleared} isWrong={problem?.kind === "wrongCode"} />;
  const codeHelp = (
    <div className="ways" key="help">
      <LinkButton onClick={() => void model.sendNewCode()} disabled={isBusy}>
        {t("Send a new code")}
      </LinkButton>
      <LinkButton onClick={() => model.useDifferentEmail()} disabled={isBusy}>
        {t("Use another email")}
      </LinkButton>
    </div>
  );
  const backToSignIn = (
    <LinkButton onClick={() => model.turnTo("email")} disabled={isBusy}>
      {t("Back to sign in")}
    </LinkButton>
  );
  const isCodeStep = step === "code" || step === "newPassword";
  const helpsFirst = isCodeStep && notice !== undefined;
  return (
    <EntryPage title={head.title} text={head.text}>
      {session.note && step === "email" ? <LeftNote session={session} /> : null}
      <form className="stack" onSubmit={submit} noValidate>
        {step === "email" || step === "forgot" || step === "recovery" ? email : null}
        {step === "email" ? (
          <PasswordField label={t("Password")} value={model.password} onChange={(text) => model.type("password", text)} refocus={problem?.kind === "wrongPassword" ? model.cleared : 0} isWrong={problem?.kind === "wrongPassword"} />
        ) : null}
        {step === "recovery" ? (
          <Field key="recovery" label={t("Emergency code")} value={model.recoveryCode} onChange={(text) => model.type("recoveryCode", text)} placeholder="K7QM2-9XTRB-4HWDN-P6VCA" maxLength={40} isWrong={problem?.kind === "wrongRecovery"} />
        ) : null}
        {isCodeStep ? code : null}
        {step === "newPassword" ? (
          <>
            <HiddenEmail email={model.address} />
            <PasswordField label={t("New password")} value={model.newPassword} onChange={(text) => model.type("newPassword", text)} isNew isWrong={problem?.kind === "tooCommon"} />
          </>
        ) : null}
        {notice ? <EntryNote notice={notice}>{helpsFirst ? codeHelp : null}</EntryNote> : null}
        {model.canStay && step !== "forgot" ? <QuietCheck title={t("Keep me signed in on this computer")} checked={model.stays} onToggle={() => model.setStays(!model.stays)} /> : null}
        {model.work ? (
          <WorkingLine>{signInWorkLine(model.work)}</WorkingLine>
        ) : (
          <PrimaryButton submit disabled={!main.enabled}>
            {main.title}
          </PrimaryButton>
        )}
        {isCodeStep && !helpsFirst ? codeHelp : null}
        {step === "email" ? (
          <>
            <button type="button" className="second" disabled={isBusy} onClick={() => void model.sendCode()}>
              {t("Email me a code")}
            </button>
            <p className="entry-hint">{t("First time here, or invited by a salon? Write your email and ask for a code.")}</p>
            <div className="ways">
              <LinkButton onClick={() => model.turnTo("forgot")} disabled={isBusy}>
                {t("Forgot password?")}
              </LinkButton>
              {session.isShared ? (
                <LinkButton onClick={() => void session.closeSignIn()} disabled={isBusy}>
                  {t("Back to the names")}
                </LinkButton>
              ) : null}
            </div>
          </>
        ) : null}
        {step === "code" || step === "forgot" ? (
          <div className="ways">
            <LinkButton onClick={() => model.turnTo("recovery")} disabled={isBusy}>
              {t("I cannot open my email")}
            </LinkButton>
            {step === "forgot" ? backToSignIn : null}
          </div>
        ) : null}
        {step === "recovery" ? <div className="ways">{backToSignIn}</div> : null}
      </form>
      <PublicLinks />
    </EntryPage>
  );
}

/** How the last person left, when that is not the whole story yet. */
function LeftNote({ session }: { session: Session }) {
  const notice: Notice =
    session.note === "notTold"
      ? { head: t("You signed out without a connection."), detail: t("This computer tells the server when it is back. If others use it, keep this page open until then.") }
      : { head: t("This device is no longer shared."), detail: t("Sign in with your email. An owner can share it again.") };
  return <StatusNote kind="review" notice={notice} />;
}

// ── Once, on the way in ─────────────────────────────────────────────────────

/** Offers a password to someone who came in with a code. Saying no is as easy as saying yes, and it is not asked again here. */
export function OfferPassword({ session, model: given }: { session: Session; model?: AccountModel }) {
  const model = useModel(useMemo(() => given ?? new AccountModel(session), [given, session]));
  useEffect(() => {
    if (!given) void model.load();
  }, [model, given]);
  const person = session.person;
  if (!person) return null;
  const notice = model.trouble && !model.working ? accountNotice(model.trouble) : undefined;
  return (
    <EntryPage welcomes={session} title={t("Want a password?")} text={codeEndsText(model.security)}>
      <form
        className="stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void model.savePassword().then((isSaved) => isSaved && !model.endedCode && session.arrived());
        }}
      >
        <HiddenEmail email={person.email} />
        <PasswordField label={t("New password")} value={model.password} onChange={(text) => model.type("password", text)} isNew isWrong={model.trouble?.failure.kind === "account"} />
        {notice ? <EntryNote notice={notice} /> : null}
        {model.working ? (
          <WorkingLine>{t("Saving the password")}</WorkingLine>
        ) : (
          <PrimaryButton submit disabled={!model.canSavePassword}>
            {t("Save password")}
          </PrimaryButton>
        )}
        <button type="button" className="second" disabled={model.isBusy} onClick={() => session.arrived()}>
          {t("Not now")}
        </button>
      </form>
      {model.endedCode || model.recoveryCode ? <RecoverySheet model={model} isAfterPassword onClose={() => session.arrived()} /> : <ConfirmIdentity gate={model.gate} />}
    </EntryPage>
  );
}

/** The new password works, and what it did to the person's other devices. */
export function PasswordChanged({ session, model: given }: { session: Session; model?: AccountModel }) {
  const model = useModel(useMemo(() => given ?? new AccountModel(session), [given, session]));
  const [isMaking, setMaking] = useState(false);
  return (
    <EntryPage title={t("Your new password works")} text={withLostPin(t("You are signed in here, and every other device was signed out. If you had an emergency code, it no longer works."), session.lostPin)}>
      <div className="stack">
        <PrimaryButton onClick={() => session.arrived()}>{t("Continue")}</PrimaryButton>
        {model.security?.recoveryCodeAt ? null : (
          <button type="button" className="second" onClick={() => setMaking(true)}>
            {t("Make an emergency code")}
          </button>
        )}
      </div>
      {isMaking ? (
        <RecoverySheet
          model={model}
          onClose={() => {
            setMaking(false);
            model.reset();
          }}
        />
      ) : null}
    </EntryPage>
  );
}

/** The account is gone. Nothing is left to do. */
export function Goodbye({ session }: { session: Session }) {
  return (
    <EntryPage title={t("Your account is deleted")} text={t("Nothing of it is left on this computer. If you come back one day, you start with a new account.")}>
      <PrimaryButton onClick={() => session.sayGoodbye()}>{t("Done")}</PrimaryButton>
    </EntryPage>
  );
}

export function InvitationPage({ session, invitation, model: given }: { session: Session; invitation: Invitation; model?: InvitationModel }) {
  const model = useModel(useMemo(() => given ?? new InvitationModel(session), [given, session]));
  const [asking, setAsking] = useState(false);
  const head = model.failed === "declining" ? t("Not declined.") : t("Not joined.");
  const waiting = model.isSlow ? t("Still waiting for the server") : model.work === "declining" ? t("Declining") : t("Joining");
  const notice: Notice | undefined =
    model.problem === "offline"
      ? { head, detail: t("Answering an invitation needs a connection.") }
      : model.problem === "noAnswer"
        ? { head: t("Not confirmed."), detail: t("The server did not answer. Trying again is safe.") }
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
        {model.work ? (
          <WorkingLine>{waiting}</WorkingLine>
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
          title={t("Decline %@?", invitation.businessName)}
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

export function NoSalon({ session, creating: startCreating = false, onAccount }: { session: Session; creating?: boolean; onAccount?: () => void }) {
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
  // Whoever just lost their salon reads that first, not that nobody ever invited them.
  const closed = session.closedName ?? (declined ? undefined : person.closedSalons.at(-1)?.businessName);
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
    <EntryPage welcomes={session} title={closed ? t("%@ is closed", closed) : t("No salon yet")} text={closed ? undefined : text}>
      <ClosedSalons session={session} />
      <div className="card">
        <button type="button" className="row" onClick={() => setCreating(true)}>
          <span className="row-main">
            <span>{t("Create a new salon")}</span>
          </span>
          <Arrow />
        </button>
        {onAccount ? (
          <button type="button" className="row" onClick={onAccount}>
            <span className="row-main">
              <span>{t("Your account")}</span>
            </span>
            <Arrow />
          </button>
        ) : null}
      </div>
      <div className="stack start">
        {checking ? <WorkingLine>{t("Checking")}</WorkingLine> : <LinkButton onClick={() => void look()}>{t("Check for an invitation")}</LinkButton>}
        {found === "none" ? (
          <p className="quiet" role="status">
            {t("No invitation for this email yet.")}
          </p>
        ) : null}
        {notice ? <EntryNote notice={notice} /> : null}
        <SignOut session={session} />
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
        ? { head: t("Not confirmed."), detail: t("The server did not answer. Trying again cannot make two salons.") }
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

export function SalonPicker({ session, onAccount }: { session: Session; onAccount?: () => void }) {
  const person = session.person;
  if (!person) return null;
  return (
    <EntryPage welcomes={session} title={t("Choose a salon")} text={session.closedName ? t("%@ is closed", session.closedName) : undefined}>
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
      <ClosedSalons session={session} />
      <div className="stack start">
        {onAccount ? <LinkButton onClick={onAccount}>{t("Your account")}</LinkButton> : null}
        <SignOut session={session} />
      </div>
    </EntryPage>
  );
}

/** The salons the person closed, for as long as each can be opened again. */
export function ClosedSalons({ session, model: given }: { session: Session; model?: AccountModel }) {
  const model = useModel(useMemo(() => given ?? new AccountModel(session), [given, session]));
  const [asked, setAsked] = useState<ClosedSalon>();
  const closed = session.person?.closedSalons ?? [];
  if (closed.length === 0) return null;
  const notice = model.trouble && !model.working ? accountNotice(model.trouble) : undefined;
  return (
    <div className="stack">
      <ul className="card">
        {closed.map((salon) => (
          <li key={salon.businessId}>
            <button
              type="button"
              className="row"
              disabled={model.isBusy}
              onClick={() => {
                setAsked(salon);
                void model.reopen(salon.businessId);
              }}
            >
              <span className="row-main">
                <strong>{t("Open %@ again", salon.businessName)}</strong>
                <span className="quiet">{t("Possible until %@. After that its records are erased.", plainDay(salon.erasedAfter, new Date()))}</span>
              </span>
              <Arrow />
            </button>
          </li>
        ))}
      </ul>
      {model.working ? <WorkingLine>{t("Opening %@", asked?.businessName ?? "")}</WorkingLine> : null}
      {notice ? <EntryNote notice={notice} /> : null}
      <ConfirmIdentity gate={model.gate} />
    </div>
  );
}

/** Signing out asks first, because coming back takes a password or a code. On a shared device the next person is one press away. */
export function SignOut({ session }: { session: Session }) {
  const [asking, setAsking] = useState(false);
  if (session.isShared) return <LinkButton onClick={() => void session.switchPerson()}>{t("Switch person")}</LinkButton>;
  return (
    <>
      <LinkButton destructive onClick={() => setAsking(true)}>
        {t("Sign out")}
      </LinkButton>
      {asking ? (
        <Ask title={t("Sign out?")} text={t("To come back you sign in again on this computer.")} action={t("Sign out")} onAct={() => void session.signOut()} onClose={() => setAsking(false)} />
      ) : null}
    </>
  );
}
