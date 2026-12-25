import { t } from "@/core/words";
import type { ScreenInfo } from "./info";

/** What each setup screen's one (i) explains. The screens themselves show only what a person fills in. */

const booked = (): ScreenInfo["items"][number] => ({ text: t("Appointments that are booked stay as they are.") });

const windows = () => `${t("Clients come at any time inside a window.")} ${t("A window is offered on the days you are open for all of it.")}`;
const exact = () => t("Clients come at one time, on the hour or half hour.");
const both = () => t("Each client takes a window or a time. A pet can walk in at any hour you are open.");

export const hoursInfo = (): ScreenInfo => ({ title: t("About hours"), items: [booked()] });

export const shiftsInfo = (): ScreenInfo => ({ title: t("About shifts"), items: [booked()] });

export const arrivalInfo = (): ScreenInfo => ({
  title: t("About arrivals"),
  items: [{ head: t("Drop-off windows"), text: windows() }, { head: t("Exact times"), text: exact() }, { head: t("Both"), text: both() }, booked()],
});

export const serviceInfo = (isNew: boolean): ScreenInfo => ({
  title: t("About services"),
  items: [
    { head: t("Prices"), text: t("Leave a size empty when you do not offer it. Write a second price when it depends on the coat.") },
    {
      head: t("Minutes"),
      text: isNew ? t("These minutes are a start. Change them to how long you take.") : t("The calendar uses these to plan the day."),
    },
    ...(isNew ? [] : [{ head: t("Stop offering it"), text: t("Past and booked visits keep it. You can bring it back.") }]),
  ],
});

export const chargeInfo = (isNew: boolean): ScreenInfo => ({
  title: t("About extra charges"),
  items: [
    { text: t("You add it to a visit's price when it is needed. It is never added by itself.") },
    ...(isNew ? [] : [{ head: t("Stop offering it"), text: t("Past and booked visits keep it. You can bring it back.") }]),
  ],
});

export const agreementInfo = (): ScreenInfo => ({
  title: t("About agreements"),
  items: [
    { text: t("What clients sign, in your own words and in both languages. PomBop supplies no legal text. If you need advice, ask a lawyer.") },
    { head: t("Required before grooming starts"), text: t("Grooming cannot start until the client signs it.") },
    { head: t("A new text"), text: t("Clients sign the new text from now on. Signed copies keep theirs.") },
  ],
});

const roles = (): ScreenInfo["items"] => [
  { head: t("Groomer"), text: t("Can be booked. Sees and works on their own visits.") },
  { head: t("Front desk"), text: t("Books, checks in and charges for everyone.") },
  { head: t("Owner"), text: t("Can do everything, including these settings.") },
];

export const rolesInfo = (): ScreenInfo => ({ title: t("About roles"), items: roles() });

export const inviteInfo = (): ScreenInfo => ({
  title: t("About inviting"),
  items: [
    { text: t("They get an email. They join after signing in with the same address and accepting.") },
    { head: t("To book them right away"), text: t("They can be booked before they sign in.") },
    ...roles(),
  ],
});

export const timeOffInfo = (name: string): ScreenInfo => ({
  title: t("About days off"),
  items: [{ text: t("No new bookings with %@ on these days. Appointments already booked are not moved.", name) }],
});

export const invitedInfo = (name: string, email: string): ScreenInfo => ({
  title: t("About inviting"),
  items: [{ text: t("%@ joins after signing in with %@ and accepting.", name, email) }],
});

/** Each rule in one line that says what it changes. */
export const rulesInfo = (canEdit: boolean): ScreenInfo => ({
  title: t("About the rules"),
  items: [
    ...(canEdit ? [] : [{ text: t("An owner can change this.") }]),
    { head: t("Drop-off windows"), text: windows() },
    { head: t("Exact times"), text: exact() },
    { head: t("Large dogs count double"), text: t("Each dog over 50 lb takes two places in the salon.") },
    { head: t("Limit after missed visits"), text: t("Past the limit, the front desk takes a deposit before booking the client again.") },
    { head: t("Vaccination record required"), text: t("Grooming cannot start until the pet has a current record.") },
    { head: t("Commission after discounts"), text: t("Commission is a share of what the client pays, after any discount.") },
  ],
});
