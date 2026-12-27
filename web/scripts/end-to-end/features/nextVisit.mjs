// The next visit after the last one, against the real server: both pets of a
// client come back six weeks after their grooms, one of them at a time that
// was taken meanwhile, and a booking whose answer got lost on the way back.
import { randomUUID } from "node:crypto";
import { openSalon } from "../salon.mjs";

const { page, api, must, log, base, location, member, makeBookable, finish } = await openSalon({ web: process.argv[2], mail: process.env.CAPTURE_FILE, refusals: [409, 504] });
const shot = async (name) => process.argv[3] && (await page.screenshot({ path: `${process.argv[3]}/${name}.png` }));
const { serviceId } = await makeBookable();
const groomer = await must("GET member", api("GET", `${base}/members/${member.id}`));
await must("limit", api("PATCH", `${base}/members/${member.id}`, { version: groomer.version, maxPetsAtOnce: 1 }));

const dayIn = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: location.timeZone }).format(new Date(Date.now() + days * 86_400_000));
const today = dayIn(0);
const contactId = randomUUID();
const pets = ["Coco", "Canela"].map((name) => ({ id: randomUUID(), name, species: "dog", size: "medium" }));
await must("client", api("POST", `${base}/customers`, {
  id: randomUUID(), name: "Ana Rivera",
  contacts: [{ id: contactId, name: "Ana Rivera", phone: "+17875550163", language: "es", mayPickUp: true }],
  pets,
}));

/** One pet, from its drop-off to the moment it leaves, with a note and a price of that day only. */
const groomed = async (pet, minutes) => {
  const id = randomUUID();
  const soon = new Date(Math.ceil(Date.now() / 60_000) * 60_000 + minutes * 60_000).toISOString();
  const visit = `${base}/appointments/${id}`;
  const now = () => new Date().toISOString();
  await must("visit", api("POST", `${base}/appointments`, { id, locationId: location.id, petId: pet.id, serviceIds: [serviceId], groomerId: member.id, serviceDate: today, dropOff: { exactTime: soon } }));
  await must("check in", api("POST", `${visit}/check-in`, { occurredAt: now() }));
  await must("price", api("POST", `${visit}/price-acceptances`, {
    id: randomUUID(),
    lines: [{ kind: "service", serviceId, amountCents: 5000 }, { kind: "adjustment", reason: "Matted coat", amountCents: 1500 }],
    acceptedByContactId: contactId, acceptedByName: "Ana Rivera", method: "in_person", acceptedAt: now(),
  }));
  await must("start", api("POST", `${visit}/start`, { occurredAt: now(), exceptionReason: "Client will bring the record at pickup" }));
  await must("ready", api("POST", `${visit}/ready`, { occurredAt: now(), outcome: "complete", notifyCustomer: false }));
  await must("payment", api("POST", `${visit}/payments`, { id: randomUUID(), kind: "payment", amountCents: 6500, method: "cash", receivedAt: now() }));
  await must("pickup", api("POST", `${visit}/pickup`, { occurredAt: now(), releasedToContactId: contactId, releasedToName: "Ana Rivera" }));
  return visit;
};
const last = await groomed(pets[0], 5);
await groomed(pets[1], 125);
const before = JSON.stringify(await must("GET visit", api("GET", last)));
const coming = async () => {
  const { items } = await must("GET appointments", api("GET", `${base}/appointments?from=${dayIn(1)}&to=${dayIn(80)}&locationId=${location.id}&limit=100`));
  return Promise.all(items.map((one) => must("GET visit", api("GET", `${base}/appointments/${one.id}`))));
};

const dialog = page.getByRole("dialog");
const openAgain = async () => {
  await page.goto(process.argv[2] + "/clients", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Ana Rivera/ }).first().click();
  await page.locator("main").getByRole("button", { name: /^Coco/ }).first().click();
  await page.getByRole("button", { name: "Same as last time" }).click();
  await dialog.getByRole("heading", { name: "Next visit" }).waitFor();
};

// From the page of the visit that just ended. Looking at the dates books nothing and changes nothing.
await page.goto(`${process.argv[2]}/calendar/visits/${last.split("/").pop()}`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: "Book next visit" }).click();
await dialog.getByRole("heading", { name: "Next visit" }).waitFor();
await dialog.getByRole("radio").nth(2).waitFor();
await shot("next-visit-from-the-visit");
await dialog.getByRole("button", { name: "Cancel" }).click();
if ((await coming()).length !== 0 || JSON.stringify(await must("GET visit", api("GET", last))) !== before) throw new Error("looking at the dates changed something");
log("ok   a completed visit leads to the dates of the next one");

await openAgain();
await dialog.getByText("No balance due").waitFor();
await dialog.getByRole("radio").first().waitFor();
if ((await dialog.getByRole("radio").count()) !== 3) throw new Error("there are not three dates");
if ((await coming()).length !== 0) throw new Error("something was booked before anybody confirmed it");
await dialog.getByRole("checkbox", { name: "Canela" }).click();
await dialog.getByRole("radio", { name: /Coco: .*Canela: / }).first().waitFor();
await dialog.getByRole("radio").first().click();
await shot("next-visit-chosen");
log("ok   both pets have three dates six weeks after their last visit, and nothing is booked yet");

// Somebody else takes a place of that day while the page is open: both pets' times are gone but one.
const date = dayIn(42);
const placeOf = async (name) => {
  const text = await dialog.getByRole("radio").first().innerText();
  const [, hour, minute, half] = text.match(new RegExp(`${name}: (\\d+):(\\d+)\\s([AP]M)`));
  const clock = `${String((Number(hour) % 12) + (half === "PM" ? 12 : 0)).padStart(2, "0")}:${minute}`;
  return new Date(`${date}T${clock}:00-04:00`).toISOString();
};
const taken = await placeOf("Canela");
const rocky = { id: randomUUID(), name: "Rocky", species: "dog", size: "medium" };
await must("other client", api("POST", `${base}/customers`, { id: randomUUID(), name: "Luis Ortiz", contacts: [{ id: randomUUID(), name: "Luis Ortiz", phone: "+17875550127", language: "es", mayPickUp: true }], pets: [rocky] }));
await must("other visit", api("POST", `${base}/appointments`, { id: randomUUID(), locationId: location.id, petId: rocky.id, serviceIds: [serviceId], groomerId: member.id, serviceDate: date, dropOff: { exactTime: taken } }));
await dialog.getByRole("button", { name: "Book 2 pets" }).click();
await dialog.getByText("Canela needs a new time.").waitFor();
await dialog.getByText("Coco is booked").waitFor();
await dialog.getByText("Canela is not booked yet").waitFor();
await shot("next-visit-refused");
await dialog.getByRole("button", { name: "Choose a time" }).click();

// The answer to the next try is lost on the way back, although the server saved it.
let lost = 0;
await page.route("**/appointments", async (route) => {
  if (route.request().method() !== "POST" || lost > 0) return route.continue();
  lost += 1;
  await route.fetch();
  await route.fulfill({ status: 504, body: "" });
});
await dialog.locator(".time-choice:not(:disabled)").last().click();
await dialog.getByRole("button", { name: "Book Canela" }).click();
await dialog.getByText("Could not confirm that Canela is booked.").waitFor();
await shot("next-visit-lost-answer");
await dialog.getByRole("button", { name: "Retry booking" }).click();
await dialog.getByRole("heading", { name: "Appointments booked" }).waitFor();
await dialog.getByRole("button", { name: "Close" }).click();
const booked = (await coming()).filter((one) => one.pet.name !== "Rocky");
if (booked.map((one) => one.pet.name).sort().join() !== "Canela,Coco") throw new Error(`the server holds ${booked.map((one) => one.pet.name).join()}`);
if (booked.some((one) => one.serviceDate !== date)) throw new Error("a visit is on another day than the one chosen");
if (booked.some((one) => one.priceAccepted || one.payments.length > 0 || one.signatures.length > 0 || one.notes.length > 0 || one.depositRequiredCents !== 0)) throw new Error("something of the last visit came along");
if (booked.some((one) => one.quotedFromCents !== 4500 || one.quotedToCents !== 6000)) throw new Error("the price is not the one of today");
if (JSON.stringify(await must("GET visit", api("GET", last))) !== before) throw new Error("the completed visit changed");
log("ok   the refused pet gets another time, a lost answer books nothing twice, and the last visit stays as it was");

// The same with the page closed before anybody saw what became of it.
lost = 0;
await openAgain();
await dialog.getByRole("button", { name: "8 weeks" }).click();
await dialog.getByRole("radio").first().click();
await dialog.getByRole("button", { name: "Book", exact: true }).click();
await dialog.getByText("Could not confirm that Coco is booked.").waitFor();
await openAgain();
await dialog.getByText("Coco was already booked.").waitFor();
await shot("next-visit-already-booked");
if ((await coming()).filter((one) => one.pet.name === "Coco").length !== 2) throw new Error("the lost booking is not there once");
log("ok   after the page was closed on a lost answer, it says that the visit was booked");

// That visit is called off at the counter while the same try is still open on another page.
const second = (await coming()).find((one) => one.pet.name === "Coco" && one.serviceDate !== date);
await must("cancel", api("POST", `${base}/appointments/${second.id}/cancel`, { reason: "Client called" }));
const scheduled = async () => (await coming()).filter((one) => one.pet.name === "Coco" && one.status === "scheduled" && one.serviceDate !== date);
lost = 0;
await openAgain();
await dialog.getByRole("button", { name: "8 weeks" }).click();
await dialog.getByRole("radio").first().click();
await dialog.getByRole("button", { name: "Book", exact: true }).click();
await dialog.getByText("Could not confirm that Coco is booked.").waitFor();
const [third] = await scheduled();
await must("cancel", api("POST", `${base}/appointments/${third.id}/cancel`, { reason: "Client called" }));
// The server repeats its first answer to the same try. While the visit itself cannot be read, that says nothing.
const visitOfThird = (url) => url.pathname.endsWith(`/appointments/${third.id}`);
let unread = 0;
await page.route(visitOfThird, (route) => {
  unread += 1;
  return route.fulfill({ status: 504, body: "" });
});
await dialog.getByRole("button", { name: "Retry booking" }).click();
await page.waitForFunction(() => !document.querySelector("dialog [aria-busy=true]"));
await dialog.getByText("Could not confirm that Coco is booked.").waitFor();
if (unread === 0) throw new Error("nobody asked the server for the visit");
if (await dialog.getByRole("heading", { name: "Appointment booked" }).count()) throw new Error("a cancelled visit was called booked while it could not be read");
await page.unroute(visitOfThird);
await dialog.getByRole("button", { name: "Retry booking" }).click();
await dialog.getByRole("heading", { name: "Appointment booked" }).waitFor();
await shot("next-visit-after-cancelled");
const now = await scheduled();
if (now.length !== 1 || now[0].id === third.id) throw new Error(`a cancelled visit was taken for a booking: ${now.map((one) => one.id).join()}`);
log("ok   a visit that was cancelled after a lost answer is not called booked, and the next try books a new one");
await finish();
