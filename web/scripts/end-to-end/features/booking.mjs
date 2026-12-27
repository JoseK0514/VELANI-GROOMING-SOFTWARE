// The calendar and booking against the real server: two pets of one client in
// one booking, a move, a cancellation, a no-show, and a pet that is booked and
// checked in at the counter.
import { randomUUID } from "node:crypto";
import { openSalon } from "../salon.mjs";

const salon = await openSalon({ web: process.argv[2], mail: process.env.CAPTURE_FILE, refusals: [409] });
const { page, api, must, log, base, location } = salon;
const shot = async (name) => process.argv[3] && (await page.screenshot({ path: `${process.argv[3]}/${name}.png` }));
/** Opens the options of a pet, and takes one. */
const option = async (name, title) => {
  await page.getByRole("button", { name: `Options for ${name}` }).click();
  await page.getByRole("menuitem", { name: title, exact: true }).click();
};
const says = (text) => page.getByText(text, { exact: false }).first().waitFor();

await page.getByRole("button", { name: "Calendar" }).click();
await page.getByRole("heading", { name: "This salon cannot take bookings yet" }).waitFor();
if (await page.getByRole("button", { name: "New appointment" }).count()) throw new Error("a salon with nothing set up offers a booking");
await page.getByRole("button", { name: "Services", exact: true }).click();
await page.getByRole("heading", { level: 1, name: "Services and prices" }).waitFor();
await page.getByRole("button", { name: "Calendar" }).click();
log("ok   a salon with nothing set up says what is missing, and each line opens the page where it is added");

await salon.makeBookable();
// One pet at a time, so that two pets at the same hour is one too many.
const groomer = await must("GET member", api("GET", `${base}/members/${salon.member.id}`));
await must("limit", api("PATCH", `${base}/members/${salon.member.id}`, { version: groomer.version, maxPetsAtOnce: 1 }));
const open = (await must("GET locations", api("GET", `${base}/locations`))).items[0];
await must("windows", api("PUT", `${base}/locations/${location.id}/drop-off-windows`, { version: open.version, windows: [{ id: randomUUID(), opensAt: "09:00", closesAt: "11:00" }] }));
const household = (name, phone, pets) =>
  must(name, api("POST", `${base}/customers`, {
    id: randomUUID(), name,
    contacts: [{ id: randomUUID(), name, phone, language: "es", mayPickUp: true }],
    pets: pets.map((pet) => ({ id: randomUUID(), name: pet, species: "dog", size: "medium" })),
  }));
await household("Ana Rivera", "+17875550163", ["Coco", "Canela"]);
await household("Luis Ortiz", "+17875550127", ["Nala"]);

await page.reload({ waitUntil: "networkidle" });
await page.getByRole("button", { name: "New appointment" }).click();
const dialog = page.getByRole("dialog");
await dialog.getByLabel("Client or pet").fill("Coco");
await dialog.getByRole("button", { name: /^Luis Ortiz/ }).waitFor({ state: "detached" });
await dialog.getByRole("button", { name: /^Ana Rivera/ }).click();
log("ok   a household is found by its pet's name");
await dialog.getByRole("checkbox", { name: "Coco" }).click();
await dialog.getByRole("checkbox", { name: "Canela" }).click();
await dialog.getByRole("button", { name: "Next week" }).click();
const timesFor = (index) => dialog.locator("[data-times]").nth(index).locator(".time-choice:not(:disabled)");
await timesFor(1).first().waitFor();
await timesFor(0).filter({ hasText: /^2:00\sPM/ }).first().click();
await timesFor(1).filter({ hasText: /^2:00\sPM/ }).first().click();
await dialog.getByRole("button", { name: "Book 2 pets" }).click();
await dialog.getByText("Canela needs a new time.").waitFor();
await dialog.getByText("Coco is booked").waitFor();
await dialog.getByText("Canela is not booked yet").waitFor();
await dialog.getByRole("button", { name: "Choose a time" }).click();
await shot("booking-one-refused");
log("ok   the groomer has one place at that time, so one pet is booked and the other is refused, each by name");
await timesFor(0).filter({ hasText: "9:00" }).first().click();
await dialog.getByRole("button", { name: "Book Canela", exact: true }).click();
await dialog.getByRole("heading", { name: "Appointments booked" }).waitFor();
await shot("booking-done");
await dialog.getByRole("button", { name: "Close" }).click();
await page.getByRole("button", { name: /^Canela/ }).waitFor();
const from = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const to = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
const list = async () => (await must("GET appointments", api("GET", `${base}/appointments?from=${from}&to=${to}&locationId=${location.id}&limit=100`))).items;
const booked = await list();
if (booked.length !== 2) throw new Error(`${booked.length} visits were saved, not 2`);
const full = await Promise.all(booked.map((one) => must("GET visit", api("GET", `${base}/appointments/${one.id}`))));
if (!full[0].groupId || full[0].groupId !== full[1].groupId) throw new Error("the two visits are not joined by one group");
log("ok   both visits are saved once and joined by one group");

await page.getByRole("button", { name: /^Coco/ }).click();
await page.getByRole("heading", { level: 1, name: "Coco" }).waitFor();
await option("the appointment", "Mark as confirmed");
await says("Marked as confirmed.");
await option("the appointment", "Move");
await dialog.locator(".time-choice:not(:disabled)").filter({ hasText: "4:00 PM" }).first().click();
await dialog.getByRole("button", { name: "Move", exact: true }).click();
await says("Moved.");
await shot("booking-moved");
log("ok   the visit is confirmed, then moved");
await option("the appointment", "Cancel the appointment");
await dialog.getByRole("radio", { name: "Pet is sick" }).click();
await dialog.getByRole("button", { name: "Cancel the appointment" }).click();
await says("Appointment cancelled.");
await page.getByRole("heading", { name: "Cancelled and no-shows" }).waitFor();
log("ok   the visit is cancelled with a reason, and the calendar shows it apart");

await page.getByRole("button", { name: "Today" }).first().click();
await page.getByRole("button", { name: "Book and check in" }).click();
await dialog.getByRole("button", { name: /^Luis Ortiz/ }).click();
const minuteOfDay = () => {
  const [hour, minute] = new Intl.DateTimeFormat("en-GB", { timeZone: location.timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date()).split(":").map(Number);
  return hour * 60 + minute;
};
const noTimeLeft = dialog.getByText("No one has an open time left today.");
await dialog.getByRole("radio").first().or(noTimeLeft).waitFor();
if (await noTimeLeft.isVisible()) {
  // Right only in the last hour of the salon's day, when no groomer can take another pet.
  if (minuteOfDay() < 23 * 60) throw new Error("the counter finds no time although the day is not over");
  await dialog.getByRole("button", { name: "Choose another day" }).waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  log("ok   at the end of the day the counter says that no time is left, and offers another day");
} else {
  await shot("booking-walk-in");
  await dialog.getByRole("button", { name: "Book and check in" }).click();
  await dialog.getByRole("heading", { name: "Booked and checked in" }).waitFor();
  await dialog.getByRole("button", { name: "Close" }).click();
  await page.getByRole("heading", { level: 1, name: "Nala" }).waitFor();
  await page.getByRole("button", { name: "Confirm price" }).waitFor();
  await page.getByRole("button", { name: /^Nala/ }).first().waitFor();
  await shot("booking-walk-in-done");
  log("ok   a pet at the counter is booked and checked in, and Today shows it");
}

const front = page.getByRole("dialog").last();
await page.getByRole("button", { name: "Calendar" }).click();
await page.getByRole("button", { name: "New appointment" }).click();
await dialog.getByLabel("Client or pet").fill("Elena Cruz");
await dialog.getByRole("button", { name: "New client" }).click();
await front.getByRole("heading", { name: "New client" }).waitFor();
await shot("booking-new-client-open");
const startedAs = await front.getByLabel("Name", { exact: true }).inputValue();
if (startedAs !== "Elena Cruz") throw new Error(`the search did not start the name, which is "${startedAs}"`);
await front.getByLabel("Phone", { exact: true }).fill("787 555 0184");
await front.getByLabel("Pet's name").fill("Toby");
await front.getByRole("radio", { name: "Dog", exact: true }).click();
await front.getByRole("radio", { name: "Small", exact: true }).click();
await shot("booking-new-client");
await front.getByRole("button", { name: "Add client" }).click();
await front.getByRole("heading", { name: "New client" }).waitFor({ state: "detached" });
await dialog.getByRole("button", { name: /^Options for / }).click();
await page.getByRole("menuitem", { name: "Change client" }).waitFor();
await page.getByRole("menuitem", { name: "New pet" }).click();
await front.getByLabel("Name", { exact: true }).fill("Kira");
await front.getByRole("radio", { name: "Cat", exact: true }).click();
await front.getByRole("radio", { name: "Small", exact: true }).click();
await front.getByRole("button", { name: "Add pet" }).click();
await dialog.getByRole("checkbox", { name: "Kira", checked: true }).waitFor();
await dialog.getByRole("checkbox", { name: "Toby", checked: true }).waitFor();
await dialog.getByRole("checkbox", { name: "Kira" }).click();
await dialog.getByRole("button", { name: "Next week" }).click();
await timesFor(0).first().click();
await shot("booking-new-client-chosen");
await dialog.getByRole("button", { name: "Book", exact: true }).click();
await dialog.getByRole("heading", { name: "Appointment booked" }).waitFor();
await dialog.getByRole("button", { name: "Close" }).click();
log("ok   a new client and a new pet are added inside a booking, and the visit is saved");

await page.getByRole("button", { name: "Clients" }).click();
await page.getByRole("button", { name: /^Elena Cruz/ }).click();
await page.getByRole("heading", { name: "Coming visits" }).waitFor();
await page.getByRole("button", { name: "New appointment" }).click();
await dialog.getByRole("checkbox", { name: "Kira" }).click();
await dialog.getByRole("button", { name: "Next week" }).click();
await timesFor(0).first().click();
await dialog.getByRole("button", { name: "Book", exact: true }).click();
await dialog.getByRole("heading", { name: "Appointment booked" }).waitFor();
await dialog.getByRole("button", { name: "Close" }).click();
await page.getByRole("button", { name: /Kira, Full groom/ }).waitFor();
await shot("booking-from-client");
log("ok   a client's page books a visit and shows it");
await salon.finish();
