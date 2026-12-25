// A person who works alone opens a new salon and finishes the steps on Today
// through the screens. Then a real appointment is booked, in a window and at
// an exact time, to show that the salon can take one.
//
//   node features/setup.mjs <web address> [folder for pictures]
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { openSalon } from "../salon.mjs";

const [web, folder] = process.argv.slice(2);
const mail = process.env.CAPTURE_FILE;
// 422 for a window outside the hours, 503 when the email service refuses, 409 when somebody else saved first.
const { page, context, api, must, log, base, location, member, finish } = await openSalon({ web, mail, viewport: { width: 390, height: 844 }, refusals: [422, 503, 409] });

const picture = async (name) => folder && page.screenshot({ path: `${folder}/setup-${name}.png` });
const saved = (text) => page.getByRole("status").filter({ hasText: text }).waitFor();
const dialog = page.getByRole("dialog");
// The steps open inside Today, so the page's own way back leads there.
const back = async () => {
  await page.locator(".back").getByText("Today", { exact: true }).click();
  await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
};
const steps = page.getByText("Before your first booking");
/** What the three steps say, in their order. */
const stepsSay = async (...done) => {
  const rows = page.locator(".step-row");
  await rows.first().waitFor();
  const are = await rows.evaluateAll((all) => all.map((one) => one.classList.contains("done")));
  expect(`the steps are ${are}, not ${done}`, are.join() === done.join());
};
const expect = (what, is) => {
  if (!is) throw new Error(what);
};

// ── The three steps ─────────────────────────────────────────────────────────
await stepsSay(false, false, false);
await picture("steps");

await page.getByRole("button", { name: "Set your hours" }).click();
await page.getByRole("button", { name: "Set your hours" }).click();
await dialog.getByRole("radio", { name: "Both" }).click();
await picture("hours");
await dialog.getByRole("button", { name: "Save hours" }).click();
await saved("These are the salon's hours now.");
await dialog.waitFor({ state: "detached" });
const place = (await must("GET locations", api("GET", `${base}/locations`))).items[0];
expect("the hours were not saved", place.hours.length === 6);
expect("the windows were not saved", place.dropOffWindows.length > 0);
log("ok   one save sets the hours and the windows the owner confirmed");

await back();
await stepsSay(true, false, false);
await picture("steps-one-done");
await page.getByRole("button", { name: /^Add services and prices/ }).click();
await page.getByRole("button", { name: /^Full groom/ }).click();
await dialog.getByRole("button", { name: "Add service" }).click();
await dialog.getByText("Set the price of at least one size.").waitFor();
await dialog.getByLabel("Small, up to 20 lb, from").fill("45");
await dialog.getByLabel("Small, up to 20 lb, up to").fill("60");
await dialog.getByRole("button", { name: "Add service" }).click();
await saved("Full groom is on your list of services.");
await dialog.waitFor({ state: "detached" });
await picture("services");
log("ok   a service needs a price, and is added with one");

await back();
await stepsSay(true, true, false);
await page.getByRole("button", { name: /^Say who grooms/ }).click();
await page.getByRole("button", { name: "I groom" }).click();
await picture("groomer");
await dialog.getByRole("button", { name: "Save" }).click();
await saved("The salon can take bookings now.");
await picture("ready");
await dialog.waitFor({ state: "detached" });
await back();
await stepsSay(true, true, true);
await picture("steps-all-done");
await steps.waitFor({ state: "detached" });
await page.reload();
await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
await page.waitForLoadState("networkidle");
expect("the steps came back to Today", !(await steps.isVisible()));
await picture("today");
log("ok   one question about the owner finishes the steps, and they leave Today");

// ── A real booking ──────────────────────────────────────────────────────────
// The next Monday that is not today, so the whole day is still ahead.
const day = new Date();
day.setUTCDate(day.getUTCDate() + ((8 - day.getUTCDay()) % 7 || 7));
const serviceDate = day.toISOString().slice(0, 10);
const serviceId = (await must("GET services", api("GET", `${base}/services`))).items[0].id;
const pets = [randomUUID(), randomUUID()];
const toby = randomUUID();
await must("POST customer", api("POST", `${base}/customers`, {
  id: randomUUID(),
  name: "Ana Rivera",
  contacts: [{ id: randomUUID(), name: "Ana Rivera", phone: "+17875550123", language: "es", mayPickUp: true }],
  pets: pets.map((id, index) => ({ id, name: ["Coco", "Nala"][index], species: "dog", size: "small" })),
}));
const open = async (petId) =>
  (await must("GET availability", api("GET", `${base}/availability?locationId=${location.id}&serviceDate=${serviceDate}&petId=${petId}&serviceIds=${serviceId}`))).groomers.find((one) => one.groomer.id === member.id);
const book = (petId, dropOff) =>
  must("POST appointment", api("POST", `${base}/appointments`, { id: randomUUID(), locationId: location.id, petId, serviceIds: [serviceId], groomerId: member.id, serviceDate, dropOff }));

const choices = await open(pets[0]);
await book(pets[0], { windowId: choices.windows[0].windowId });
log("ok   a pet is booked with the owner in a drop-off window");
const times = (await open(pets[1])).exactTimes;
await book(pets[1], { exactTime: times[times.length - 1].exactTime });
log("ok   another pet is booked at an exact time");

// ── Changing it later ───────────────────────────────────────────────────────
const more = async (row) => {
  await page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: row }).click();
};
await more(/^Rules/);
await page.getByRole("switch", { name: "Limit after missed visits" }).click();
await page.getByRole("button", { name: "Save rules" }).click();
await saved("These rules apply from now on.");
expect("the limit was not saved", (await must("GET business", api("GET", base))).noShowLimit !== null);
await page.getByRole("button", { name: "Save rules" }).waitFor();
await page.getByRole("switch", { name: "Limit after missed visits" }).click();
await page.getByRole("button", { name: "Save rules" }).click();
await saved("These rules apply from now on.");
expect("the limit was not taken off", (await must("GET business", api("GET", base))).noShowLimit === null);
log("ok   a limit is set, and taken off again");

// ── Hours and windows ───────────────────────────────────────────────────────
await more(/^Hours/);
await page.getByRole("button", { name: "Change how clients arrive" }).click();
await dialog.getByRole("button", { name: "Add a window" }).click();
await dialog.getByLabel(/^Window \d+, from/).last().fill("20:00");
await dialog.getByLabel(/^Window \d+, until/).last().fill("21:00");
// Nothing moves under a field while it is being filled in, so the note waits until it is left.
await dialog.getByRole("radio", { name: "Both" }).focus();
await dialog.getByText("Outside your opening hours").waitFor();
await picture("window-outside");
await dialog.getByRole("button", { name: "Cancel" }).click();
await dialog.waitFor({ state: "detached" });
const now = (await must("GET locations", api("GET", `${base}/locations`))).items[0];
const refused = await must("windows outside the hours", api("PUT", `${base}/locations/${location.id}/drop-off-windows`, {
  version: now.version, windows: [...now.dropOffWindows, { id: randomUUID(), opensAt: "20:00", closesAt: "21:00" }],
}), 422, 400);
expect("the refusal does not name the window", refused.fields?.some((one) => one.path === `windows.${now.dropOffWindows.length}` && one.code === "outside_hours"));
log("ok   a window outside the opening hours is marked in its form, and the server refuses it by name");

await page.getByRole("button", { name: "Change hours" }).click();
await must("somebody else's hours", api("PUT", `${base}/locations/${location.id}/hours`, { version: now.version, hours: now.hours }));
await dialog.getByRole("checkbox").first().click();
await dialog.getByRole("button", { name: "Save hours" }).click();
await dialog.waitFor({ state: "detached" });
await page.getByText("Already changed.").waitFor();
await picture("overtaken");
const kept = (await must("GET locations", api("GET", `${base}/locations`))).items[0];
expect("the older page replaced the newer hours", JSON.stringify(kept.hours) === JSON.stringify(now.hours));
log("ok   hours that somebody else saved first are not replaced, and the page says so");

await more(/^Team/);
await page.getByRole("button", { name: "Invite someone" }).click();
await dialog.getByLabel("Name").fill("Kiara Vega");
await dialog.getByLabel("Email").fill("kiara@patitas.example");
fs.writeFileSync(`${mail}.refuse`, "");
await dialog.getByRole("button", { name: "Invite", exact: true }).click();
await dialog.getByText("The email was not sent.").waitFor();
await picture("invitation-not-sent");
const invited = async () => (await must("GET members", api("GET", `${base}/members`))).items.find((one) => one.name === "Kiara Vega");
expect("the invitation was lost with its email", (await invited())?.status === "invited" && (await invited()).invitationSentAt === null);
fs.rmSync(`${mail}.refuse`);
await dialog.getByRole("button", { name: "Send the email" }).click();
await saved("An email tells Kiara Vega how to join.");
await dialog.waitFor({ state: "detached" });
const letter = JSON.parse(fs.readFileSync(mail, "utf8"));
expect(`the email is not the invitation: ${letter.subject}`, letter.to === "kiara@patitas.example" && letter.subject === "Salón Patitas invited you to VELANI / le invitó a VELANI");
expect("the email was not noted", (await invited()).invitationSentAt !== null);
log("ok   an invitation stays when its email is refused, and the email goes out on the second try, in both languages");
await page.getByRole("button", { name: /^Kiara Vega/ }).click();
fs.rmSync(mail);
await page.getByRole("button", { name: "Send the email again" }).click();
await saved("An email tells Kiara Vega how to join.");
expect("no second email", fs.existsSync(mail));
await picture("invited");
await page.getByRole("button", { name: "Team" }).first().click();
log("ok   the owner sends the email again from the person's page");
const kiara = (await must("GET members", api("GET", `${base}/members`))).items.find((one) => one.name === "Kiara Vega");
expect("the invited groomer has no shifts", kiara.shifts.length === 6);
expect("the invited groomer does no service", kiara.serviceIds.includes(serviceId));
await must("POST customer", api("POST", `${base}/customers`, {
  id: randomUUID(),
  name: "Luis Ortiz",
  contacts: [{ id: randomUUID(), name: "Luis Ortiz", phone: "+17875550124", language: "es", mayPickUp: true }],
  pets: [{ id: toby, name: "Toby", species: "dog", size: "small" }],
}));
await must("POST appointment", api("POST", `${base}/appointments`, {
  id: randomUUID(), locationId: location.id, petId: toby, serviceIds: [serviceId], groomerId: kiara.id, serviceDate, dropOff: { windowId: choices.windows[0].windowId },
}));
log("ok   a groomer who was invited can be booked before they sign in");

// The refusal is a 409, which the browser logs. This tab expects that one and no other error.
const tab = await context.newPage();
const surprises = [];
tab.on("console", (m) => m.type() === "error" && !m.text().includes("status of 409") && surprises.push(m.text()));
tab.on("pageerror", (e) => surprises.push(e.message));
await tab.goto(page.url(), { waitUntil: "networkidle" });
await tab.getByRole("button", { name: /^Kiara Vega/ }).click();
await tab.getByRole("button", { name: "Remove from the team" }).click();
await tab.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
await tab.getByRole("status").filter({ hasText: "Not removed." }).waitFor();
if (folder) await tab.screenshot({ path: `${folder}/setup-coming-visits.png`, animations: "disabled" });
expect(`the browser reported: ${surprises.join(" | ")}`, surprises.length === 0);
expect("a groomer with coming visits was removed", (await must("GET member", api("GET", `${base}/members/${kiara.id}`))).status === "invited");
log("ok   a groomer with coming visits stays, and the page says so");

await finish();
