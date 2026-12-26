"use client";

import { useEffect, useMemo, useState } from "react";
import type { Membership } from "@/core/account";
import type { SharedDevice, SignedInDevice } from "@/core/access";
import { AccountModel, DevicesModel, PinModel, SharingModel } from "@/core/accountModel";
import { accountNotice, accountWorkLine, endedNotice, lastUsed, plainDay, sharedPin } from "@/core/accountWords";
import { rolesText } from "@/core/dayWords";
import type { Session } from "@/core/session";
import { t } from "@/core/words";
import { CodeField, HiddenEmail, PasswordField, PinField } from "./accessFields";
import { AccountPage, OptionsRow, ErrandSheet } from "./accountParts";
import { ClosedSalons, EntryPage } from "./entry";
import { ConfirmIdentity } from "./identity";
import type { ScreenInfo } from "./info";
import { DeleteAccount, LeaveSalon } from "./leaving";
import { Ask, Field, GroupTitle, LinkButton, PrimaryButton, Sheet, StatusNote, useModel, WorkingLine } from "./parts";
import type { Router } from "./router";
import { SetupRow } from "./setupParts";

/** The person's own account and the devices their salon shares, on their own pages under More. */

const accountPages = ["account", "pin", "shared"];
export const isAccountPage = (rest: string[] | undefined): boolean => accountPages.includes(rest?.[0] ?? "");

/** The page an address after "more" names. Before a salon is open the same pages show the account alone. */
export function AccountPlace({ session, salon, router }: { session: Session; salon?: Membership; router: Router }) {
  const rest = router.route.place === "more" ? (router.route.rest ?? []) : [];
  const go = (...to: string[]) => router.go({ place: "more", rest: to.length > 0 ? to : undefined });
  const toAccount = () => go("account");
  const outOf = salon ? t("More") : t("Back");
  // A PIN opens one salon's day. The account stays with the person's own sign-in.
  if (session.person?.session.isStaff) return <NeedsOwnSignIn back={outOf} onBack={() => go()} session={session} />;
  if (salon && rest[0] === "pin") return <MyPin session={session} salon={salon} back={outOf} onBack={() => go()} />;
  if (salon && rest[0] === "shared") return salon.roles.owner ? <SharedDevices session={session} salon={salon} back={outOf} onBack={() => go()} /> : <Account session={session} back={outOf} onBack={() => go()} go={go} />;
  if (rest[1] === "devices") return <Devices session={session} back={t("Account")} onBack={toAccount} />;
  if (rest[1] === "leave" && rest[2]) return <LeaveSalon session={session} businessId={rest[2]} back={t("Account")} onBack={toAccount} />;
  if (rest[1] === "delete") return <DeleteAccount session={session} isLast={rest[2] === "last"} back={rest[2] === "last" ? t("Delete account") : t("Account")} onBack={() => (rest[2] === "last" ? go("account", "delete") : toAccount())} onLast={() => go("account", "delete", "last")} />;
  return <Account session={session} back={outOf} onBack={() => go()} go={go} />;
}

function NeedsOwnSignIn({ session, back, onBack }: { session: Session; back: string; onBack: () => void }) {
  return (
    <AccountPage title={t("Account")} back={back} onBack={onBack}>
      <p className="account-text">{t("Your account opens with your own sign-in, not with a PIN. Use your own phone or computer.")}</p>
      <LinkButton onClick={() => void session.switchPerson()}>{t("Switch person")}</LinkButton>
    </AccountPage>
  );
}

// ── The account ─────────────────────────────────────────────────────────────

export type AccountSheetName = "name" | "email" | "password" | "code";

export function Account({ session, back, onBack, go, model: given, opening }: { session: Session; back: string; onBack: () => void; go: (...to: string[]) => void; model?: AccountModel; opening?: AccountSheetName }) {
  const model = useModel(useMemo(() => given ?? new AccountModel(session), [given, session]));
  const [sheet, setSheet] = useState(opening);
  useEffect(() => {
    if (!given) void model.load();
  }, [model, given]);
  const person = session.person;
  if (!person) return null;
  const open = (next: AccountSheetName) => {
    model.reset();
    setSheet(next);
  };
  const close = () => {
    setSheet(undefined);
    model.reset();
  };
  return (
    <AccountPage title={t("Account")} back={back} onBack={onBack}>
      <ul className="card setup-links">
        <li>
          <SetupRow title={t("Name")} side={person.name || t("None yet")} onOpen={() => open("name")} />
        </li>
        <li>
          <SetupRow title={t("Email")} side={person.email} onOpen={() => open("email")} />
        </li>
      </ul>
      <section className="group">
        <GroupTitle title={t("Ways to sign in")} />
        <WaysIn model={model} open={open} />
        {model.failure && !model.security ? <StatusNote kind="failed" notice={{ head: t("Not read."), detail: t("The server did not answer. Try again.") }} actionTitle={t("Try again")} onAction={() => void model.load()} /> : null}
      </section>
      <ul className="card setup-links">
        <li>
          <SetupRow title={t("Your devices")} onOpen={() => go("account", "devices")} />
        </li>
      </ul>
      {person.salons.length > 0 ? (
        <section className="group">
          <GroupTitle title={person.salons.length === 1 ? t("Your salon") : t("Your salons")} />
          <ul className="card setup-links">
            {person.salons.map((salon) => (
              <OptionsRow
                key={salon.businessId}
                title={salon.businessName}
                lines={[rolesText(salon.roles)]}
                options={[
                  ...(session.place?.kind === "salon" && session.place.salon.businessId === salon.businessId ? [] : [{ id: "open", title: t("Open this salon"), onAct: () => session.choose(salon) }]),
                  { id: "leave", title: t("Leave the salon"), destructive: true, onAct: () => go("account", "leave", salon.businessId) },
                ]}
              />
            ))}
          </ul>
        </section>
      ) : null}
      <ClosedSalons session={session} />
      <div className="account-end">
        <LinkButton destructive onClick={() => go("account", "delete")}>
          {t("Delete account")}
        </LinkButton>
      </div>
      <AccountSheets model={model} email={person.email} sheet={sheet} onClose={close} />
    </AccountPage>
  );
}

/** The password and the emergency code, with how each stands now. */
function WaysIn({ model, open }: { model: AccountModel; open: (sheet: AccountSheetName) => void }) {
  const { security } = model;
  const made = security?.recoveryCodeAt;
  return (
    <ul className="card setup-links">
      <li>
        <SetupRow title={t("Password")} side={security ? (security.hasPassword ? t("Set") : t("Not set")) : ""} onOpen={() => open("password")} />
      </li>
      <li>
        <SetupRow title={t("Emergency code")} side={security ? (made ? t("Made on %@", plainDay(made, new Date())) : t("Not set")) : ""} onOpen={() => open("code")} />
      </li>
    </ul>
  );
}

function AccountSheets({ model, email, sheet, onClose }: { model: AccountModel; email: string; sheet: AccountSheetName | undefined; onClose: () => void }) {
  switch (sheet) {
    case "name":
      return (
        <ErrandSheet model={model} work={["savingName"]} title={t("Your name")} text={t("Your salon sees it on visits and in the team.")} action={t("Save")} canAct={model.canSaveName} done={{ head: t("Saved."), detail: "" }} onAct={() => void model.saveName()} onClose={onClose}>
          <Field label={t("Name")} value={model.name} onChange={(text) => model.type("name", text)} autoComplete="name" focus maxLength={80} />
        </ErrandSheet>
      );
    case "email":
      return <EmailSheet model={model} email={email} onClose={onClose} />;
    case "password": {
      const isChange = model.security?.hasPassword === true;
      return (
        <ErrandSheet
          model={model}
          work={["savingPassword"]}
          title={isChange ? t("Change password") : t("Make a password")}
          text={isChange ? t("Your other devices are signed out when it changes.") : t("It is quicker than waiting for a code. Codes keep working.")}
          action={t("Save password")}
          canAct={model.canSavePassword}
          done={{ head: t("Password saved."), detail: "" }}
          onAct={() => void model.savePassword()}
          onClose={onClose}
        >
          <HiddenEmail email={email} />
          <PasswordField label={t("New password")} value={model.password} onChange={(text) => model.type("password", text)} isNew focus isWrong={model.trouble?.failure.kind === "account"} />
        </ErrandSheet>
      );
    }
    case "code":
      return <RecoverySheet model={model} onClose={onClose} />;
    default:
      return null;
  }
}

function EmailSheet({ model, email, onClose }: { model: AccountModel; email: string; onClose: () => void }) {
  const kind = model.trouble?.failure.kind;
  return (
    <ErrandSheet
      model={model}
      work={["sendingEmailCode", "changingEmail"]}
      title={t("Change email")}
      text={model.isCodeSent ? t("We sent eight digits to %@. The code works for 5 minutes.", model.newAddress) : t("You sign in with %@ now. We send a code to the new one to make sure it is yours.", email)}
      action={model.isCodeSent ? t("Change email") : t("Send code")}
      canAct={model.isCodeSent ? model.canChangeEmail : model.canSendEmailCode}
      done={{ head: t("Email changed."), detail: t("Sign in with %@ from now on.", model.newAddress) }}
      onAct={() => void (model.isCodeSent ? model.changeEmail() : model.sendEmailCode())}
      onClose={onClose}
    >
      {model.isCodeSent ? (
        <>
          <CodeField value={model.code} onChange={(text) => model.typeCode(text)} focus refocus={model.cleared} isWrong={kind === "wrongCode"} />
          <div className="ways">
            <LinkButton onClick={() => void model.sendEmailCode()} disabled={model.isBusy}>
              {t("Send a new code")}
            </LinkButton>
            <LinkButton onClick={() => model.useAnotherEmail()} disabled={model.isBusy}>
              {t("Use another email")}
            </LinkButton>
          </div>
        </>
      ) : (
        <Field label={t("New email")} value={model.email} onChange={(text) => model.type("email", text)} type="email" inputMode="email" autoComplete="email" focus />
      )}
    </ErrandSheet>
  );
}

/** Makes the emergency code and shows it once. Closing is always possible, because another can be made. */
export function RecoverySheet({ model, onClose }: { model: AccountModel; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const code = model.recoveryCode;
  const has = model.security?.recoveryCodeAt !== undefined;
  if (!code) {
    const trouble = model.trouble?.work === "makingCode" && !model.working ? model.trouble : undefined;
    return (
      <>
        <Sheet
          title={t("Emergency code")}
          text={has ? t("It opens your account when you cannot open your email. A new one replaces the one you have.") : t("It opens your account when you cannot open your email. Keep it on paper or with your passwords.")}
          action={has ? t("Make a new code") : t("Make the code")}
          working={model.working ? accountWorkLine("makingCode") : undefined}
          notice={trouble ? accountNotice(trouble) : undefined}
          onAct={() => void model.makeRecoveryCode()}
          onClose={onClose}
        />
        <ConfirmIdentity gate={model.gate} />
      </>
    );
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      // The code stays on the screen to be written down.
    }
  };
  return (
    <Sheet title={t("Save this code now")} text={t("We show it only once. It works once, and it opens only your account.")} action={t("I saved it")} onAct={onClose} onClose={onClose} closeTitle={t("Close")}>
      <p className="recovery-code">
        {code.split("-").map((part) => (
          <span key={part}>{part}</span>
        ))}
      </p>
      <div className="ways" role="status">
        <LinkButton onClick={() => void copy()}>{copied ? t("Copied") : t("Copy")}</LinkButton>
        <a className="link" download="PomBop.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(`${t("PomBop emergency code")}\n${code}\n`)}`}>
          {t("Save as a file")}
        </a>
      </div>
    </Sheet>
  );
}

// ── After the emergency code ────────────────────────────────────────────────

/** The emergency code is used up and the email may be out of reach, so the three ways in are offered again on one page. */
export function Recovered({ session, model: given }: { session: Session; model?: AccountModel }) {
  const model = useModel(useMemo(() => given ?? new AccountModel(session), [given, session]));
  const [sheet, setSheet] = useState<AccountSheetName>();
  useEffect(() => {
    if (!given) void model.load();
  }, [model, given]);
  const person = session.person;
  if (!person) return null;
  const open = (next: AccountSheetName) => {
    model.reset();
    setSheet(next);
  };
  return (
    <EntryPage title={t("You are in")} text={t("Your other devices were signed out and that code is used up. Leave yourself a way back in.")}>
      <ul className="card setup-links">
        <li>
          <SetupRow title={t("Email")} side={person.email} onOpen={() => open("email")} />
        </li>
        <li>
          <SetupRow title={t("Password")} side={model.security ? (model.security.hasPassword ? t("Set") : t("Not set")) : ""} onOpen={() => open("password")} />
        </li>
        <li>
          <SetupRow title={t("Emergency code")} side={model.security ? (model.security.recoveryCodeAt ? t("Made on %@", plainDay(model.security.recoveryCodeAt, new Date())) : t("Not set")) : ""} onOpen={() => open("code")} />
        </li>
      </ul>
      <PrimaryButton onClick={() => session.arrived()}>{t("Continue")}</PrimaryButton>
      <AccountSheets
        model={model}
        email={person.email}
        sheet={sheet}
        onClose={() => {
          setSheet(undefined);
          model.reset();
        }}
      />
    </EntryPage>
  );
}

// ── Where the person is signed in ───────────────────────────────────────────

const deviceLines = (device: SignedInDevice, now: Date): string[] => [device.isCurrent ? t("This device") : lastUsed(device.lastUsedAt, now), sharedPin(device)].filter(Boolean);

export function Devices({ session, back, onBack, model: given }: { session: Session; back: string; onBack: () => void; model?: DevicesModel }) {
  const model = useModel(useMemo(() => given ?? new DevicesModel(session), [given, session]));
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!given) void model.load();
  }, [model, given]);
  const now = new Date();
  const trouble = model.working ? undefined : model.trouble;
  const isUnsure = trouble?.failure.kind === "noAnswer" || trouble?.failure.kind === "unexpected";
  return (
    <AccountPage title={t("Your devices")} back={back} onBack={onBack} failure={model.failure} isRead={model.devices !== undefined} onRetry={() => void model.load()}>
      <ul className="card setup-links">
        {model.devices?.map((device) => (
          <OptionsRow
            key={device.id}
            title={device.name}
            lines={deviceLines(device, now)}
            options={device.isCurrent ? [] : [{ id: "end", title: t("Sign out"), destructive: true, onAct: () => void model.signOut(device.id) }]}
            working={model.working === "endingOne" && model.endingId === device.id ? t("Signing out") : undefined}
            disabled={model.isBusy}
          />
        ))}
      </ul>
      {model.working === "endingOthers" ? <WorkingLine>{t("Signing out")}</WorkingLine> : null}
      {model.ended !== undefined && model.saved ? <StatusNote kind="done" notice={endedNotice(model.ended)} /> : null}
      {trouble ? <StatusNote kind={isUnsure ? "review" : "failed"} notice={accountNotice(trouble)} actionTitle={isUnsure ? (model.isLoading ? t("Checking") : t("Check the list")) : undefined} onAction={() => void model.load()} /> : null}
      {model.others.length > 0 && !model.isBusy ? (
        <LinkButton destructive onClick={() => setAsking(true)}>
          {t("Sign out everywhere else")}
        </LinkButton>
      ) : null}
      {asking ? (
        <Ask
          title={t("Sign out everywhere else?")}
          text={t("Every other phone and computer needs a new sign-in, and so do shared devices where your PIN is open. You stay in here.")}
          action={t("Sign out everywhere else")}
          onAct={() => {
            setAsking(false);
            void model.signOutOthers();
          }}
          onClose={() => setAsking(false)}
        />
      ) : null}
      <ConfirmIdentity gate={model.gate} />
    </AccountPage>
  );
}

// ── The PIN ─────────────────────────────────────────────────────────────────

/** The digits, and what is wrong with them before the server has to say it. */
export function PinForm({ model, focus = true, label = t("New PIN") }: { model: PinModel; focus?: boolean; label?: string }) {
  return (
    <div className="stack">
      <PinField label={label} value={model.pin} onChange={(text) => model.type(text)} focus={focus} isWrong={model.isEasy} />
      <p className="field-note" role="status">
        {model.isEasy ? t("Anybody would try that one first. Choose another.") : t("Four digits that nobody would guess.")}
      </p>
    </div>
  );
}

export function MyPin({ session, salon, back, onBack, model: given }: { session: Session; salon: Membership; back: string; onBack: () => void; model?: PinModel }) {
  const model = useModel(useMemo(() => given ?? new PinModel(session, salon.businessId), [given, session, salon]));
  useEffect(() => {
    if (!given) void model.load();
  }, [model, given]);
  const isSaved = model.saved === "savingPin";
  const notice = model.trouble && !model.working ? accountNotice(model.trouble) : undefined;
  return (
    <AccountPage title={t("My PIN")} back={back} onBack={onBack} failure={model.failure} isRead={model.hasPin !== undefined} onRetry={() => void model.load()}>
      <p className="account-text">
        {model.hasPin ? t("It opens %@ on the devices your salon shares. A new one replaces it.", salon.businessName) : t("It opens %@ on the devices your salon shares, and nothing else.", salon.businessName)}
      </p>
      {isSaved ? (
        <StatusNote kind="done" notice={{ head: t("PIN saved."), detail: t("Use it on any device your salon shares.") }} />
      ) : (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            void model.save();
          }}
        >
          <PinForm model={model} />
          {notice ? <StatusNote kind="failed" notice={notice} /> : null}
          {model.working ? (
            <WorkingLine>{t("Saving the PIN")}</WorkingLine>
          ) : (
            <PrimaryButton submit disabled={!model.canSave}>
              {t("Save PIN")}
            </PrimaryButton>
          )}
        </form>
      )}
      <ConfirmIdentity gate={model.gate} />
    </AccountPage>
  );
}

/** On a shared device, for whoever came in with their email to make a PIN. Saving it opens the salon with it. */
export function MakePin({ session, salon, model: given }: { session: Session; salon: Membership; model?: PinModel }) {
  const model = useModel(useMemo(() => given ?? new PinModel(session, salon.businessId), [given, session, salon]));
  const notice = model.trouble && !model.working ? accountNotice(model.trouble) : undefined;
  return (
    <EntryPage title={t("Choose your PIN")} text={t("From now on you open %@ on this device with your name and these four digits.", salon.businessName)}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          void model.save().then((isSaved) => (isSaved ? session.enterWithPin(salon.memberId, model.pin) : undefined));
        }}
      >
        <PinForm model={model} />
        {notice ? <StatusNote kind="failed" notice={notice} /> : null}
        {model.working ? (
          <WorkingLine>{t("Saving the PIN")}</WorkingLine>
        ) : (
          <PrimaryButton submit disabled={!model.canSave}>
            {t("Save and open")}
          </PrimaryButton>
        )}
        <div className="stack start">
          <LinkButton onClick={() => void session.switchPerson()} disabled={model.isBusy}>
            {t("Back to the names")}
          </LinkButton>
        </div>
      </form>
      <ConfirmIdentity gate={model.gate} />
    </EntryPage>
  );
}

// ── Shared devices ──────────────────────────────────────────────────────────

const sharedInfo = (): ScreenInfo => ({
  title: t("About shared devices"),
  items: [
    { text: t("A shared device stays at the salon. It shows the names of your staff, and each person opens it with their own PIN.") },
    { text: t("Each person sees what their role allows and nobody's account. After five minutes without a touch it goes back to the names.") },
    { text: t("Take a device off this list if it is lost. Whoever is in it is signed out at once.") },
  ],
});

const sharedLines = (device: SharedDevice, now: Date): string[] => [device.lastUsedAt ? lastUsed(device.lastUsedAt, now) : t("Not used yet"), t("Shared by %@", device.authorizedBy)];

export function SharedDevices({ session, salon, back, onBack, model: given, opening = false }: { session: Session; salon: Membership; back: string; onBack: () => void; model?: SharingModel; opening?: boolean }) {
  const model = useModel(useMemo(() => given ?? new SharingModel(session, salon), [given, session, salon]));
  const pin = useModel(model.pin);
  const [isSharing, setSharing] = useState(opening);
  const [removing, setRemoving] = useState<SharedDevice>();
  useEffect(() => {
    if (!given) void model.load();
  }, [model, given]);
  const now = new Date();
  const trouble = !model.working && model.trouble?.work === "removing" ? model.trouble : undefined;
  const devices = model.devices ?? [];
  return (
    <AccountPage title={t("Shared devices")} info={sharedInfo()} back={back} onBack={onBack} failure={model.failure} isRead={model.devices !== undefined} onRetry={() => void model.load()}>
      {devices.length > 0 ? (
        <ul className="card setup-links">
          {devices.map((device) => (
            <OptionsRow
              key={device.id}
              title={device.name}
              lines={sharedLines(device, now)}
              options={[{ id: "remove", title: t("Remove"), destructive: true, onAct: () => setRemoving(device) }]}
              working={model.working === "removing" && model.removingId === device.id ? t("Removing it") : undefined}
              disabled={model.isBusy}
            />
          ))}
        </ul>
      ) : (
        <p className="account-text">{t("No device is shared yet. Share the one at the front desk, and each person opens it with their own PIN.")}</p>
      )}
      {trouble ? <StatusNote kind="failed" notice={accountNotice(trouble)} actionTitle={t("Check the list")} onAction={() => void model.load()} /> : null}
      <PrimaryButton
        onClick={() => {
          model.settle();
          pin.reset();
          setSharing(true);
        }}
      >
        {t("Share this computer")}
      </PrimaryButton>
      {removing ? (
        <Ask
          title={t("Remove %@?", removing.name)}
          text={t("Whoever is in it is signed out at once, and it stops showing your staff's names.")}
          action={t("Remove")}
          onAct={() => {
            setRemoving(undefined);
            void model.remove(removing.id);
          }}
          onClose={() => setRemoving(undefined)}
        />
      ) : null}
      {isSharing ? (
        <Sheet
          title={t("Share this computer")}
          text={t("It goes to the names of your staff, and you are signed out of it. Each person opens it with their own PIN.")}
          action={t("Share this computer")}
          canAct={model.canShare}
          working={model.working === "sharing" ? accountWorkLine("sharing") : undefined}
          notice={!model.working && model.trouble?.work === "sharing" ? accountNotice(model.trouble) : undefined}
          onAct={() => void model.share()}
          onClose={() => setSharing(false)}
        >
          <Field label={t("Name of this device")} placeholder={t("Front desk")} value={model.name} onChange={(text) => model.typeName(text)} focus maxLength={60} />
          {model.needsPin ? <PinForm model={pin} focus={false} label={t("Your own PIN, to get back in")} /> : null}
        </Sheet>
      ) : null}
      <ConfirmIdentity gate={model.gate} />
    </AccountPage>
  );
}
