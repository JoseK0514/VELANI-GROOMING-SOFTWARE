"use client";

import { type ReactNode, useEffect, useState } from "react";
import { rolesText } from "@/core/dayWords";
import { nameIn } from "@/core/salon";
import type { TeamMember } from "@/core/setup";
import { chargeIdeas, chargeIdeasLeft, groomersOf, hasWindows, ideasLeft, isLastOwner, isOffered, rulesAreReady, salonForm, salonFormIsReady, salonFormPlan, servicesInUse, settingsPlan } from "@/core/setupDrafts";
import { type SetupModel, type SetupStart, setupOf } from "@/core/setupModel";
import { type SetupGap, setupProgress, type SetupStep } from "@/core/setupProgress";
import * as words from "@/core/setupWords";
import { currentLanguage, t } from "@/core/words";
import { ChosenIcon, NotChosenIcon } from "./icons";
import type { ScreenInfo } from "./info";
import { AmountStepper, Arrow, Ask, Card, Fact, Field, GroupTitle, LinkButton, Paw, PrimaryButton, StatusNote, useModel } from "./parts";
import type { PlaceProps } from "./place";
import { agreementInfo, invitedInfo, rulesInfo } from "./setupInfo";
import { LocationPicker, Missing, SaveBar, SavedLine, saveOnPage, SetupPage, SetupRow, showMissing, SwitchRow } from "./setupParts";
import { OpenSheet, type SetupSheetName } from "./setupSheets";

/** The salon's setup: its rows in More, its pages, and the short list on Today for a new salon. */

const setupPages = ["salon", "hours", "services", "charges", "team", "agreements", "rules"] as const;
type PageName = (typeof setupPages)[number];

/** Reads the setup when a screen that shows it opens. What was read before shows at once. */
function useSetup({ session, salon }: Pick<PlaceProps, "session" | "salon">, start?: SetupStart): SetupModel {
  const model = useModel(setupOf(session, salon, start));
  useEffect(() => {
    void model.load();
  }, [model]);
  return model;
}

function pageTitle(page: PageName): string {
  switch (page) {
    case "salon":
      return t("Salon");
    case "hours":
      return t("Hours");
    case "services":
      return t("Services and prices");
    case "charges":
      return t("Extra charges");
    case "team":
      return t("Team");
    case "agreements":
      return t("Agreements");
    case "rules":
      return t("Rules");
  }
}

/** What stands on the right of a row in More: how many there are, or that there is nothing yet. */
function pageSide(page: PageName, model: SetupModel): string {
  const book = model.book;
  if (!book) return "";
  const count = (all: unknown[]): string => (all.length === 0 ? t("None yet") : String(all.length));
  switch (page) {
    case "hours":
      return model.locations.some((location) => location.hours.length > 0) ? "" : t("Not set");
    case "services":
      return count(servicesInUse(book));
    case "charges":
      return count(book.charges.filter((charge) => !charge.isRetired));
    case "team":
      return count(model.team);
    case "agreements":
      return count(book.agreements.filter((agreement) => !agreement.isRetired));
    default:
      return "";
  }
}

/** The salon's setup inside More, grouped in plain words. A groomer sees only their own work. */
export function SetupSections(props: PlaceProps) {
  const { salon, router } = props;
  const model = useSetup(props);
  const isOffice = salon.roles.owner || salon.roles.frontDesk;
  const pages: readonly PageName[] = isOffice ? setupPages : [];
  return (
    <section className="group">
      <GroupTitle title={isOffice ? t("Your salon") : t("Your work")} />
      <ul className="card setup-links">
        {pages.map((page) => (
          <li key={page}>
            <SetupRow title={pageTitle(page)} side={pageSide(page, model)} onOpen={() => router.go({ place: "more", rest: [page] })} />
          </li>
        ))}
        {isOffice ? null : (
          <li>
            <SetupRow title={t("Shifts, services and days off")} onOpen={() => router.go({ place: "more", rest: ["team", salon.memberId] })} />
          </li>
        )}
      </ul>
    </section>
  );
}

// ── The first steps, on Today ───────────────────────────────────────────────

/** What a new salon still needs before its first booking. It goes away once the server has all of it. */
export function SetupSteps({ session, salon, router }: Omit<PlaceProps, "memory">) {
  const model = useModel(setupOf(session, salon));
  const isDone = model.progress?.isDone === true;
  useEffect(() => {
    if (salon.roles.owner && !isDone) void model.load();
  }, [model, salon, isDone]);
  const progress = model.progress;
  if (!progress || progress.isDone) return null;
  const place: Record<SetupStep, string> = { hours: "hours", services: "services", team: "team" };
  return (
    <div className="opens">
      <section className="group">
        <GroupTitle title={t("Before your first booking")} />
        <ul className="card">
          {progress.gaps.map(({ step, gap }) => (
            <li key={step}>
              <button type="button" className="row step-row" onClick={() => router.go({ place: "more", rest: [place[step]] })}>
                {gap ? <NotChosenIcon /> : <ChosenIcon />}
                <span className="row-main">
                  <strong>{words.stepTitle(step)}</strong>
                  {gap ? <StepGap gap={gap} /> : <span className="hidden-words">{t("Done")}</span>}
                </span>
                <Arrow />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** What a step still lacks after part of it is done. A step nobody started needs no line: its title says it. */
function StepGap({ gap }: { gap: SetupGap }) {
  const text = words.gapText(gap);
  return text ? <span className="quiet">{text}</span> : null;
}

// ── The pages ───────────────────────────────────────────────────────────────

interface PageProps extends PlaceProps {
  model: SetupModel;
  open: (sheet: SetupSheetName) => void;
  isSheetOpen: boolean;
  back: () => void;
  locationId: string | undefined;
  onLocation: (id: string) => void;
}

/** One page of the setup, from the address after "more". */
export function Setup({ start, opening, ...props }: PlaceProps & { /** For scenes. */ start?: SetupStart; opening?: SetupSheetName }) {
  const { router } = props;
  const model = useSetup(props, start);
  const [locationId, setLocation] = useState<string>();
  const [page, detail] = router.route.place === "more" ? (router.route.rest ?? []) : [];
  const address = `${page}/${detail ?? ""}`;
  // A form belongs to the page it was opened on, so the browser's back button closes it too.
  const [opened, setOpened] = useState<{ sheet: SetupSheetName; on: string } | undefined>(opening && { sheet: opening, on: address });
  const sheet = opened?.on === address ? opened.sheet : undefined;
  useEffect(() => () => model.settle(), [model, address]);
  const location = model.locations.find((one) => one.id === locationId) ?? model.locations[0];
  const shared: PageProps = {
    ...props,
    model,
    open: (next) => {
      model.settle();
      setOpened({ sheet: next, on: address });
    },
    isSheetOpen: sheet !== undefined,
    back: () => router.go({ place: "more" }),
    locationId: location?.id,
    onLocation: setLocation,
  };
  return (
    <>
      <div className="turns" key={address}>
        <PageBody page={page} detail={detail} {...shared} />
      </div>
      {sheet && model.book && location ? <OpenSheet sheet={sheet} model={model} location={location} onLocation={setLocation} onClose={() => setOpened(undefined)} /> : null}
    </>
  );
}

function PageBody({ page, detail, ...props }: PageProps & { page: string | undefined; detail: string | undefined }) {
  const isOffice = props.salon.roles.owner || props.salon.roles.frontDesk;
  if (page === "team" && detail && (isOffice || detail === props.salon.memberId)) return <MemberPage {...props} memberId={detail} />;
  if (!isOffice) return <NotHere {...props} />;
  switch (page) {
    case "salon":
      return <SalonPage {...props} />;
    case "hours":
      return <HoursPage {...props} />;
    case "services":
      return <ServicesPage {...props} />;
    case "charges":
      return <ChargesPage {...props} />;
    case "team":
      return <TeamPage {...props} />;
    case "agreements":
      return <AgreementsPage {...props} />;
    case "rules":
      return <RulesPage {...props} />;
    default:
      return <NotHere {...props} />;
  }
}

/** An address that leads nowhere, or to something this person's role does not include. */
const NotHere = ({ back }: PageProps) => (
  <div className="center">
    <h2>{t("This page is not here")}</h2>
    <PrimaryButton onClick={back}>{t("Go to More")}</PrimaryButton>
  </div>
);

const Page = ({ title, info, props, foot, children }: { title: string; info?: ScreenInfo; props: PageProps; foot?: ReactNode; children: ReactNode }) => (
  <SetupPage title={title} info={info} back={t("More")} onBack={props.back} model={props.model} isSheetOpen={props.isSheetOpen} foot={foot}>
    {children}
  </SetupPage>
);

function SalonPage(props: PageProps) {
  const { model } = props;
  const title = pageTitle("salon");
  const location = model.locations.find((one) => one.id === props.locationId);
  if (!model.book || !location) return <Page title={title} props={props}>{null}</Page>;
  // A new version on the server starts the form over, so it never shows what someone else replaced.
  return <SalonForm key={`${location.id} ${location.version} ${model.book.salon.version}`} {...props} title={title} />;
}

function SalonForm({ title, ...props }: PageProps & { title: string }) {
  const { model } = props;
  const book = model.book!;
  const location = model.locations.find((one) => one.id === props.locationId)!;
  const [form, setForm] = useState(() => salonForm(book, location));
  const [tried, setTried] = useState(false);
  const zone = <Fact label={t("Time zone")} value={words.zoneText(location.timeZone)} />;
  if (!model.canEdit) {
    return (
      <Page title={title} props={props}>
        <LocationPicker locations={model.locations} chosen={location} onChoose={props.onLocation} />
        <Card list>
          <Fact label={t("Name")} value={location.name} />
          {location.address ? <Fact label={t("Address")} value={location.address} /> : null}
          {location.phone ? <Fact label={t("Phone")} value={location.phone} /> : null}
          <Fact label={t("Pets at one time")} value={String(location.places)} />
          {zone}
        </Card>
      </Page>
    );
  }
  const isChanged = salonFormPlan(form, book).length > 0;
  const phoneIsOff = form.phone.trim() !== "" && !salonFormIsReady({ ...form, salonName: "x", namesFollow: true });
  return (
    <Page
      title={title}
      props={props}
      foot={
        <SaveBar
          title={t("Save")}
          model={model}
          work="salon"
          enabled={isChanged || !salonFormIsReady(form)}
          onAct={() => {
            if (salonFormIsReady(form)) return void saveOnPage(model, () => model.save(salonFormPlan(form, model.book ?? book), "salon"));
            setTried(true);
            showMissing();
          }}
        />
      }
    >
      <LocationPicker locations={model.locations} chosen={location} onChoose={props.onLocation} />
      <Field label={t("Salon name")} value={form.salonName} onChange={(salonName) => setForm({ ...form, salonName })} maxLength={120} />
      {tried && form.salonName.trim() === "" ? <Missing>{t("Write the salon's name.")}</Missing> : null}
      {form.namesFollow ? null : <Field label={t("Location name")} value={form.locationName} onChange={(locationName) => setForm({ ...form, locationName })} maxLength={120} />}
      {tried && !form.namesFollow && form.locationName.trim() === "" ? <Missing>{t("Write the location's name.")}</Missing> : null}
      <Field label={t("Address")} value={form.address} onChange={(address) => setForm({ ...form, address })} autoComplete="street-address" maxLength={500} />
      <Field label={t("Phone")} value={form.phone} onChange={(phone) => setForm({ ...form, phone })} autoComplete="tel" maxLength={24} />
      {tried && phoneIsOff ? <Missing>{t("Write a phone number with its area code.")}</Missing> : null}
      <Card>
        <AmountStepper
          title={t("Pets at one time")}
          value={String(form.places)}
          canLower={form.places > 1}
          canRaise={form.places < 1000}
          onLower={() => setForm({ ...form, places: form.places - 1 })}
          onRaise={() => setForm({ ...form, places: form.places + 1 })}
        />
      </Card>
      <Card list>{zone}</Card>
    </Page>
  );
}

function HoursPage(props: PageProps) {
  const { model, open } = props;
  const location = model.locations.find((one) => one.id === props.locationId);
  const title = pageTitle("hours");
  if (!model.book || !location) return <Page title={title} props={props}>{null}</Page>;
  const { offersWindows, offersExactTimes } = model.book.salon;
  const picker = <LocationPicker locations={model.locations} chosen={location} onChoose={props.onLocation} />;
  if (location.hours.length === 0) {
    return (
      <Page title={title} props={props}>
        {picker}
        <div className="group">
          <p className="group-note">{t("No hours yet")}</p>
          {model.canEdit ? <PrimaryButton onClick={() => open({ kind: "opening" })}>{t("Set your hours")}</PrimaryButton> : null}
        </div>
      </Page>
    );
  }
  return (
    <Page title={title} props={props}>
      {picker}
      <section className="group">
        <GroupTitle title={t("Opening hours")} />
        <Card list>
          {words.hoursLines(location.hours).map((line) => (
            <Fact key={line.days} label={line.days} value={line.times} />
          ))}
        </Card>
        {model.canEdit ? <LinkButton onClick={() => open({ kind: "hours" })}>{t("Change hours")}</LinkButton> : null}
      </section>
      <section className="group">
        <GroupTitle title={t("How clients arrive")} attention={offersWindows && !hasWindows(location)} />
        <ul className="card">
          {offersWindows && location.windows.length === 0 ? <li className="fact">{t("Drop-off windows, but none are set")}</li> : null}
          {(offersWindows ? location.windows : []).map((window) => {
            const note = words.windowNote(window, location.hours);
            return (
              <li className="row" key={window.id}>
                <span className="row-main">
                  <span className="plain-name numbers">{words.timesText(window.opensAt, window.closesAt)}</span>
                  {note ? <span className={isOffered(window, location.hours) ? "quiet" : "warning"}>{note}</span> : null}
                </span>
              </li>
            );
          })}
          {offersExactTimes ? <li className="fact">{t("Exact times")}</li> : null}
        </ul>
        {model.canEdit ? <LinkButton onClick={() => open({ kind: "arrival" })}>{t("Change how clients arrive")}</LinkButton> : null}
      </section>
    </Page>
  );
}

function ServicesPage(props: PageProps) {
  const { model, open } = props;
  const book = model.book;
  if (!book) return <Page title={pageTitle("services")} props={props}>{null}</Page>;
  const groups = [
    { title: t("Services"), services: book.services.filter((one) => !one.isRetired && one.kind === "main") },
    { title: t("Add-ons"), services: book.services.filter((one) => !one.isRetired && one.kind === "add_on") },
    { title: t("Not offered now"), services: book.services.filter((one) => one.isRetired) },
  ].filter((group) => group.services.length > 0);
  const ideas = ideasLeft(book);
  const language = currentLanguage();
  return (
    <Page title={pageTitle("services")} props={props}>
      {groups.map((group) => (
        <section className="group" key={group.title}>
          <GroupTitle title={group.title} />
          <ul className="card">
            {group.services.map((service) => (
              <li className="arrives" key={service.id}>
                <SetupRow
                  title={nameIn(service.name, language)}
                  lines={[words.minutesText(service)]}
                  side={words.priceRange(service)}
                  onOpen={model.canEdit ? () => open({ kind: "service", id: service.id }) : undefined}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {model.canEdit ? (
        <section className="group">
          <GroupTitle title={groups.length === 0 ? t("What do you offer?") : t("Add another")} />
          <ul className="card">
            {ideas.map((idea) => (
              <li key={idea.name.en}>
                <SetupRow title={nameIn(idea.name, language)} side={idea.kind === "add_on" ? t("Add-on") : undefined} onOpen={() => open({ kind: "service", idea })} />
              </li>
            ))}
            <li>
              <SetupRow title={t("Write your own")} onOpen={() => open({ kind: "service" })} />
            </li>
          </ul>
        </section>
      ) : groups.length === 0 ? (
        <p className="group-note">{t("The salon has no services yet.")}</p>
      ) : null}
    </Page>
  );
}

function ChargesPage(props: PageProps) {
  const { model, open } = props;
  const book = model.book;
  if (!book) return <Page title={pageTitle("charges")} props={props}>{null}</Page>;
  const language = currentLanguage();
  const groups = [
    { title: "", charges: book.charges.filter((one) => !one.isRetired) },
    { title: t("Not offered now"), charges: book.charges.filter((one) => one.isRetired) },
  ].filter((group) => group.charges.length > 0);
  return (
    <Page title={pageTitle("charges")} props={props}>
      {groups.map((group) => (
        <section className="group" key={group.title}>
          {group.title ? <GroupTitle title={group.title} /> : null}
          <ul className="card">
            {group.charges.map((charge) => (
              <li className="arrives" key={charge.id}>
                <SetupRow title={nameIn(charge.name, language)} side={words.centsText(charge.amountCents)} onOpen={model.canEdit ? () => open({ kind: "charge", id: charge.id }) : undefined} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {model.canEdit ? (
        <section className="group">
          <GroupTitle title={t("Add one")} />
          <ul className="card">
            {chargeIdeasLeft(book).map((idea) => (
              <li key={idea.en}>
                <SetupRow title={nameIn(idea, language)} onOpen={() => open({ kind: "charge", idea: chargeIdeas.indexOf(idea) })} />
              </li>
            ))}
            <li>
              <SetupRow title={t("Write your own")} onOpen={() => open({ kind: "charge" })} />
            </li>
          </ul>
        </section>
      ) : groups.length === 0 ? (
        <p className="group-note">{t("The salon has no extra charges.")}</p>
      ) : null}
    </Page>
  );
}

/** What keeps a groomer from being booked, for the line under their name. */
function memberGap(member: TeamMember): string | undefined {
  if (!member.roles.groomer) return undefined;
  if (member.shifts.length === 0) return t("No shifts yet");
  if (member.serviceIds.length === 0) return t("No services yet");
  return undefined;
}

function TeamPage(props: PageProps) {
  const { model, open, router } = props;
  const book = model.book;
  if (!book) return <Page title={pageTitle("team")} props={props}>{null}</Page>;
  const me = model.me;
  const teamGap = setupProgress(book).gaps.find((one) => one.step === "team")?.gap;
  // Someone who works alone answers one question here, and that is the whole step.
  const asksWhoGrooms = model.canEdit && me !== undefined && (groomersOf(book).length === 0 || (teamGap !== undefined && teamGap !== "waitsForServices" && groomersOf(book).every((one) => one.id === me.id)));
  return (
    <Page title={pageTitle("team")} props={props}>
      {asksWhoGrooms ? (
        <section className="group">
          <GroupTitle title={t("Who grooms here?")} />
          <PrimaryButton onClick={() => open({ kind: "groomer", memberId: me.id })}>{t("I groom")}</PrimaryButton>
        </section>
      ) : null}
      <section className="group">
        <ul className="card">
          {model.team.map((member) => {
            const gap = memberGap(member);
            return (
              <li className="arrives" key={member.id}>
                <button type="button" className="row" onClick={() => router.go({ place: "more", rest: ["team", member.id] })}>
                  <span className="row-main">
                    <strong>{member.name}</strong>
                    <span className="quiet">{rolesText(member.roles)}</span>
                    {gap ? <span className="warning">{gap}</span> : null}
                  </span>
                  {member.status === "invited" ? (
                    <span className="row-side">
                      <span className="quiet">{t("Invited")}</span>
                    </span>
                  ) : null}
                  <Arrow />
                </button>
              </li>
            );
          })}
        </ul>
        {model.canEdit ? <LinkButton onClick={() => open({ kind: "invite" })}>{t("Invite someone")}</LinkButton> : null}
      </section>
    </Page>
  );
}

function MemberPage({ memberId, ...props }: PageProps & { memberId: string }) {
  const { model, open, router, salon } = props;
  const [isAsking, setAsking] = useState(false);
  const book = model.book;
  const isOffice = salon.roles.owner || salon.roles.frontDesk;
  const back = () => router.go(isOffice ? { place: "more", rest: ["team"] } : { place: "more" });
  const member = book?.members.find((one) => one.id === memberId);
  const frame = (title: string, children: ReactNode, info?: ScreenInfo) => (
    <SetupPage title={title} info={info} back={isOffice ? t("Team") : t("More")} onBack={back} model={model} isSheetOpen={props.isSheetOpen}>
      {children}
    </SetupPage>
  );
  if (!book || !member) return frame(isOffice ? t("Team") : t("Your work"), book ? <p className="group-note">{t("This person is not on the team.")}</p> : null);
  const isGone = member.status === "removed";
  if (isGone) {
    return frame(
      member.name,
      model.saved?.work === "removal" ? (
        <SavedLine model={model} start />
      ) : (
        <p className="group-note">{t("This person is not on the team.")}</p>
      ),
    );
  }
  const edit = (sheet: SetupSheetName) => (model.canEdit ? () => open(sheet) : undefined);
  const services = words.servicesText(member, servicesInUse(book));
  const pay = [
    member.commissionBps === undefined ? t("No commission") : t("%@ commission", words.shareText(member.commissionBps)),
    ...(member.maxPetsPerDay === undefined ? [] : [t("Most pets in a day: %lld", member.maxPetsPerDay)]),
    ...(member.maxPetsAtOnce === undefined ? [] : [t("Most pets at one time: %lld", member.maxPetsAtOnce)]),
  ];
  const daysOff = book.timeOff.filter((one) => one.memberId === member.id);
  return frame(
    member.name,
    <>
      {member.status === "invited" ? <Invitation model={model} member={member} isSheetOpen={props.isSheetOpen} /> : null}
      <ul className="card">
        <li>
          <SetupRow title={t("Name and roles")} lines={[rolesText(member.roles), member.email]} onOpen={edit({ kind: "roles", memberId })} />
        </li>
        {member.roles.groomer ? (
          <>
            <li>
              <SetupRow
                title={t("Shifts")}
                tone={member.shifts.length === 0 ? "warning" : undefined}
                lines={member.shifts.length === 0 ? [t("No shifts yet")] : shiftLines(member, model)}
                onOpen={edit({ kind: member.shifts.length === 0 && member.serviceIds.length === 0 ? "groomer" : "shifts", memberId })}
              />
            </li>
            <li>
              <SetupRow title={t("Services")} tone={services ? undefined : "warning"} lines={[services || t("No services yet")]} onOpen={edit({ kind: "performs", memberId })} />
            </li>
          </>
        ) : null}
        <li>
          <SetupRow title={t("Commission and limits")} lines={pay} onOpen={edit({ kind: "pay", memberId })} />
        </li>
      </ul>
      <section className="group">
        <GroupTitle title={t("Days off")} />
        {daysOff.length === 0 ? <p className="group-note">{t("None planned.")}</p> : <DaysOff model={model} member={member} />}
        {model.saved?.work === "timeOffEnded" ? <SavedLine model={model} start /> : null}
        {model.canPlanDaysOff ? <LinkButton onClick={() => open({ kind: "timeOff", memberId })}>{t("Add days off")}</LinkButton> : null}
      </section>
      {model.canEdit ? (
        <section className="group">
          {isLastOwner(member, book) ? null : model.working === "removal" ? (
            <p className="save-state working-in start" role="status">
              <Paw />
              <span>{words.setupWorkLine("removal", member.name)}</span>
            </p>
          ) : (
            <LinkButton destructive disabled={model.working !== undefined} onClick={() => setAsking(true)}>
              {t("Remove from the team")}
            </LinkButton>
          )}
          {model.trouble?.work === "removal" && !props.isSheetOpen ? (
            <div className="stale enters clears-bar" ref={(element) => element?.scrollIntoView({ block: "nearest" })}>
              <StatusNote kind={model.trouble.visits ? "review" : "failed"} notice={words.setupNotice(model.trouble)} />
            </div>
          ) : null}
        </section>
      ) : null}
      {isAsking ? (
        <Ask
          title={t("Remove %@?", member.name)}
          text={t("They can no longer open this salon or be booked. Past visits keep their name.")}
          action={t("Remove")}
          onAct={() => {
            setAsking(false);
            // Once it is confirmed and read, there is nothing left to do here.
            void saveOnPage(model, () => model.remove(member), () => router.go({ place: "more", rest: ["team"] }, true));
          }}
          onClose={() => setAsking(false)}
        />
      ) : null}
    </>,
    member.status === "invited" ? invitedInfo(member.name, member.email) : undefined,
  );
}

/** Where an invited person stands, and the email about it, which an owner can send again. */
function Invitation({ model, member, isSheetOpen }: { model: SetupModel; member: TeamMember; isSheetOpen: boolean }) {
  const trouble = model.trouble?.work === "invitation" && !isSheetOpen ? model.trouble : undefined;
  return (
    <section className="group">
      <p className="group-note">{words.invitationText(member, model.zone)}</p>
      {model.working === "invitation" ? (
        <p className="save-state working-in start" role="status">
          <Paw />
          <span>{words.setupWorkLine("invitation", member.name)}</span>
        </p>
      ) : model.saved?.work === "invitation" ? (
        <SavedLine model={model} start />
      ) : model.canEdit ? (
        <LinkButton
          disabled={model.working !== undefined}
          onClick={() => void saveOnPage(model, () => model.save([{ kind: "invitation", memberId: member.id }], "invitation", member.name))}
        >
          {member.invitationSentAt ? t("Send the email again") : t("Send the email")}
        </LinkButton>
      ) : null}
      {trouble && !words.isSetupOvertaken(trouble) ? (
        <div className="stale enters">
          <StatusNote kind="failed" notice={words.setupNotice(trouble)} />
        </div>
      ) : null}
    </section>
  );
}

/** The person's week, under the name of each location when there are several. */
function shiftLines(member: TeamMember, model: SetupModel): string[] {
  return model.locations.flatMap((location) => {
    const shifts = member.shifts.filter((shift) => shift.locationId === location.id);
    if (shifts.length === 0) return [];
    const lines = words
      .weekLines(shifts.map((shift) => ({ weekday: shift.weekday, from: shift.startsAt, to: shift.endsAt })))
      .filter((line) => line.times !== t("Closed"))
      .map((line) => `${line.days}, ${line.times}`);
    return model.locations.length > 1 ? [location.name, ...lines] : lines;
  });
}

function DaysOff({ model, member }: { model: SetupModel; member: TeamMember }) {
  const daysOff = model.book?.timeOff.filter((one) => one.memberId === member.id) ?? [];
  const [endingId, setEnding] = useState<string>();
  const isEnding = model.working === "timeOffEnded";
  const trouble = model.trouble?.work === "timeOffEnded" ? model.trouble : undefined;
  return (
    <>
      <ul className="card">
        {daysOff.map((one) => (
          <li className="row" key={one.id}>
            <span className="row-main">
              <strong>{words.daysOffText(one.firstDay, one.lastDay)}</strong>
              {one.note ? <span className="quiet">{one.note}</span> : null}
            </span>
            {model.canPlanDaysOff ? (
              <LinkButton
                disabled={isEnding}
                className="row-act"
                onClick={() => {
                  setEnding(one.id);
                  void saveOnPage(model, () => model.save([{ kind: "endTimeOff", id: one.id }], "timeOffEnded", member.name));
                }}
              >
                <span className="hidden-words">{words.daysOffText(one.firstDay, one.lastDay)}: </span>
                <span className={isEnding && endingId === one.id ? "is-busy" : undefined}>{t("Remove")}</span>
                {isEnding && endingId === one.id ? <Paw /> : null}
              </LinkButton>
            ) : null}
          </li>
        ))}
      </ul>
      {trouble && !words.isSetupOvertaken(trouble) ? (
        <div className="stale enters">
          <StatusNote kind="failed" notice={words.setupNotice(trouble)} />
        </div>
      ) : null}
    </>
  );
}

function AgreementsPage(props: PageProps) {
  const { model, open } = props;
  const book = model.book;
  if (!book) return <Page title={pageTitle("agreements")} props={props}>{null}</Page>;
  const groups = [
    { title: "", agreements: book.agreements.filter((one) => !one.isRetired) },
    { title: t("Not in use"), agreements: book.agreements.filter((one) => one.isRetired) },
  ].filter((group) => group.agreements.length > 0);
  return (
    <Page title={pageTitle("agreements")} info={agreementInfo()} props={props}>
      {groups.length === 0 ? <p className="group-note">{t("No agreements yet. VELANI supplies no legal text.")}</p> : null}
      {groups.map((group) => (
        <section className="group" key={group.title}>
          {group.title ? <GroupTitle title={group.title} /> : null}
          <ul className="card">
            {group.agreements.map((agreement) => (
              <li className="arrives" key={agreement.id}>
                <SetupRow
                  title={nameIn(agreement.name, currentLanguage())}
                  lines={[agreement.isRequired ? t("Required before grooming starts") : t("Not required")]}
                  side={t("Version %lld", agreement.number)}
                  onOpen={model.canEdit ? () => open({ kind: "agreement", id: agreement.id }) : undefined}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {model.canEdit ? <PrimaryButton onClick={() => open({ kind: "agreement" })}>{t("Add agreement")}</PrimaryButton> : null}
    </Page>
  );
}

function RulesPage(props: PageProps) {
  const { model } = props;
  if (!model.book) return <Page title={pageTitle("rules")} props={props}>{null}</Page>;
  return <RulesForm key={model.book.salon.version} {...props} />;
}

function RulesForm(props: PageProps) {
  const { model } = props;
  const book = model.book!;
  const [salon, setSalon] = useState(book.salon);
  const off = !model.canEdit;
  const needsWindows = salon.offersWindows && !model.locations.some(hasWindows);
  const ready = rulesAreReady(salon);
  const [tried, setTried] = useState(false);
  return (
    <Page
      title={pageTitle("rules")}
      info={rulesInfo(model.canEdit)}
      props={props}
      foot={
        off ? undefined : (
          <SaveBar
            title={t("Save rules")}
            model={model}
            work="rules"
            enabled={settingsPlan(salon, book).length > 0}
            onAct={() => {
              if (ready) return void saveOnPage(model, () => model.save(settingsPlan(salon, model.book ?? book), "rules"));
              setTried(true);
              showMissing();
            }}
          />
        )
      }
    >
      <section className="group">
        <GroupTitle title={t("Bookings")} />
        <Card>
          <SwitchRow title={t("Drop-off windows")} disabled={off} isOn={salon.offersWindows} onToggle={() => setSalon({ ...salon, offersWindows: !salon.offersWindows })} />
          <SwitchRow title={t("Exact times")} disabled={off} isOn={salon.offersExactTimes} onToggle={() => setSalon({ ...salon, offersExactTimes: !salon.offersExactTimes })} />
          <SwitchRow title={t("Large dogs count double")} disabled={off} isOn={salon.largeDogsCountDouble} onToggle={() => setSalon({ ...salon, largeDogsCountDouble: !salon.largeDogsCountDouble })} />
        </Card>
        {tried && !ready ? <Missing>{t("Keep windows, exact times or both.")}</Missing> : null}
        {needsWindows ? <p className="group-note warning">{t("The salon has no windows to offer. Set them in Hours.")}</p> : null}
      </section>
      <section className="group">
        <GroupTitle title={t("Missed visits")} />
        <Card>
          <SwitchRow
            title={t("Limit after missed visits")}
            disabled={off}
            isOn={salon.noShowLimit !== undefined}
            onToggle={() => setSalon({ ...salon, noShowLimit: salon.noShowLimit === undefined ? (book.salon.noShowLimit ?? 2) : undefined })}
          />
          {salon.noShowLimit !== undefined && !off ? (
            <AmountStepper
              title={t("Missed visits allowed")}
              value={String(salon.noShowLimit)}
              canLower={salon.noShowLimit > 1}
              canRaise={salon.noShowLimit < 1000}
              onLower={() => setSalon({ ...salon, noShowLimit: (salon.noShowLimit ?? 2) - 1 })}
              onRaise={() => setSalon({ ...salon, noShowLimit: (salon.noShowLimit ?? 0) + 1 })}
            />
          ) : null}
        </Card>
      </section>
      <section className="group">
        <GroupTitle title={t("Before grooming")} />
        <Card>
          <SwitchRow title={t("Vaccination record required")} disabled={off} isOn={salon.requiresVaccinationRecord} onToggle={() => setSalon({ ...salon, requiresVaccinationRecord: !salon.requiresVaccinationRecord })} />
        </Card>
      </section>
      <section className="group">
        <GroupTitle title={t("Commission")} />
        <Card>
          <SwitchRow title={t("Commission after discounts")} disabled={off} isOn={salon.commissionAfterDiscounts} onToggle={() => setSalon({ ...salon, commissionAfterDiscounts: !salon.commissionAfterDiscounts })} />
        </Card>
      </section>
    </Page>
  );
}
