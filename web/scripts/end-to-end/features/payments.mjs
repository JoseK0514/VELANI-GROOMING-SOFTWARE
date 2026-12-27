// Money at pickup against the real server: a split payment, a tip, the
// handover, an undo, a refund, and a pet that leaves with money owed.
import { randomUUID } from "node:crypto";
import { openSalon } from "../salon.mjs";

async function payments() {
  const [web, pictures] = process.argv.slice(2);
  const { page, api, must, log, base, location, member, makeBookable, finish } = await openSalon({ web, mail: process.env.CAPTURE_FILE });
  const picture = async (name) => pictures && page.screenshot({ path: `${pictures}/${name}` });
  const { serviceId } = await makeBookable();

  /** A pet checked in through the server, whose price is still to be accepted. */
  const arrived = async (petName, client) => {
    const [id, contactId, petId] = [randomUUID(), randomUUID(), randomUUID()];
    await must("client", api("POST", `${base}/customers`, {
      id: randomUUID(),
      name: client,
      contacts: [{ id: contactId, name: client, phone: "+17875550163", language: "es", mayPickUp: true }],
      pets: [{ id: petId, name: petName, species: "dog", size: "medium" }],
    }));
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: location.timeZone }).format(new Date());
    const soon = new Date(Math.ceil(Date.now() / 60_000) * 60_000 + 5 * 60_000).toISOString();
    await must("visit", api("POST", `${base}/appointments`, {
      id, locationId: location.id, petId, serviceIds: [serviceId], groomerId: member.id, serviceDate: today, dropOff: { exactTime: soon },
    }));
    const visit = `${base}/appointments/${id}`;
    const now = () => new Date().toISOString();
    await must("check in", api("POST", `${visit}/check-in`, { occurredAt: now() }));
    return { visit, contactId, now };
  };
  /** A pet brought to ready, so the walk starts where the pickup does. */
  const ready = async (petName, client) => {
    const { visit, contactId, now } = await arrived(petName, client);
    await must("price", api("POST", `${visit}/price-acceptances`, {
      id: randomUUID(), lines: [{ kind: "service", serviceId, amountCents: 5000 }],
      acceptedByContactId: contactId, acceptedByName: client, method: "in_person", acceptedAt: now(),
    }));
    await must("start", api("POST", `${visit}/start`, { occurredAt: now(), exceptionReason: "Client will bring the record at pickup" }));
    await must("ready", api("POST", `${visit}/ready`, { occurredAt: now(), outcome: "complete", notifyCustomer: false }));
    return visit;
  };
  const show = async (petName) => {
    await page.goto(web + "/", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: new RegExp(`^${petName}`) }).click();
    await page.getByRole("heading", { level: 1, name: petName }).waitFor();
    await page.getByRole("heading", { name: "History" }).waitFor();
  };
  const dialog = page.getByRole("dialog");
  const said = async (text) => page.getByText(text, { exact: false }).first().waitFor({ timeout: 8000 });
  const closed = async () => dialog.waitFor({ state: "detached", timeout: 8000 });
  const balance = async (visit) => (await must("visit", api("GET", visit))).balance;

  const coco = await ready("Coco", "Ana Rivera");
  await show("Coco");
  await page.getByRole("button", { name: "Hand over Coco" }).click();
  await dialog.getByRole("radio", { name: "Cash" }).click();
  await dialog.getByLabel("Amount").fill("30");
  await dialog.getByRole("button", { name: "Save $30.00 and add another payment" }).click();
  await dialog.getByText("Payment, cash").waitFor({ timeout: 8000 });
  await dialog.getByRole("radio", { name: "ATH Móvil" }).click();
  await dialog.getByLabel("Reference (optional)").fill("ATH 48210");
  await dialog.getByLabel("Tip (optional)").fill("8");
  await dialog.getByRole("radio", { name: "Ana Rivera" }).click();
  await picture("payments-1-pickup.png");
  await dialog.getByRole("button", { name: "Hand over Coco" }).click();
  await closed();
  await said("Coco handed over.");
  await said("Payment of $20.00 saved.");
  await said("Tip of $8.00 saved.");
  await picture("payments-2-done.png");
  const paid = await must("visit", api("GET", coco));
  if (paid.status !== "completed" || paid.balance.paidCents !== 5000 || paid.balance.tipCents !== 800 || paid.balance.dueCents !== 0) {
    throw new Error("the server holds " + JSON.stringify([paid.status, paid.balance]));
  }
  if (paid.payments.length !== 3) throw new Error(`the server holds ${paid.payments.length} entries, not 3`);
  if (paid.payments.find((one) => one.kind === "tip")?.tipForId !== member.id) throw new Error("the tip is not the groomer's");
  log("ok   a split payment, a tip and the handover: three entries on the server, nothing owed, picked up");
  await page.getByRole("button", { name: /^Coco[\s\S]*Picked up/ }).waitFor({ timeout: 8000 });
  log("ok   Today shows the pickup without a reload");

  await page.getByRole("button", { name: /\$20\.00/ }).click();
  await dialog.getByRole("button", { name: "Undo this entry" }).click();
  await closed();
  await said("Entry of $20.00 undone.");
  await said("Undone by Sonia Rosario");
  if ((await balance(coco)).dueCents !== 2000) throw new Error("undoing did not bring the balance back");
  log("ok   undoing an entry keeps it on the visit as undone, and $20.00 is owed again");

  await page.getByRole("button", { name: "Take payment" }).click();
  await dialog.getByRole("radio", { name: "Card" }).click();
  await dialog.getByLabel("Reference (optional)").fill("1111");
  await dialog.getByRole("button", { name: "Record $20.00" }).click();
  await closed();
  await said("Payment of $20.00 saved.");
  if ((await balance(coco)).dueCents !== 0) throw new Error("the later payment is not on the server");
  log("ok   a visit already picked up takes a payment");

  await page.getByRole("button", { name: /\$30\.00/ }).click();
  await dialog.getByRole("button", { name: "Record a refund" }).click();
  await dialog.getByLabel("Amount").fill("10");
  await dialog.getByRole("button", { name: "Record $10.00" }).click();
  await closed();
  await said("Refund of $10.00 saved.");
  const after = await balance(coco);
  if (after.refundedCents !== 1000) throw new Error("the refund is not on the server");
  if (after.dueCents !== 0) throw new Error("the client owes the refund again");
  await picture("payments-3-corrections.png");
  log("ok   the owner records a refund of $10.00, and the client owes nothing");

  const nala = await ready("Nala", "Luis Ortiz");
  await show("Nala");
  await page.getByRole("button", { name: "Hand over Nala" }).click();
  await dialog.getByRole("radio", { name: "Not paying now" }).click();
  await dialog.getByRole("radio", { name: "Someone else" }).click();
  await dialog.getByLabel("Name (required)", { exact: true }).fill("Carla Nieves");
  await dialog.getByLabel("Authorized by (required)").fill("Luis Ortiz");
  await dialog.getByRole("button", { name: "Hand over with $50.00 owed" }).click();
  await closed();
  await said("Nala handed over.");
  const left = await must("visit", api("GET", nala));
  if (left.release?.releasedToName !== "Carla Nieves" || left.release.releaseAuthorizedBy !== "Luis Ortiz") throw new Error("the release is " + JSON.stringify(left.release));
  if (left.balance.dueCents !== 5000) throw new Error("the visit should owe $50.00");
  log("ok   a pet leaves with someone else and $50.00 owed, with both names on the server");

  // The answer to a payment is lost on the way back. The retry must not record it twice.
  const luna = await ready("Luna", "Javier Rivera");
  await show("Luna");
  let lost = 0;
  await page.route("**/payments", async (route) => {
    if (route.request().method() !== "POST" || lost > 0) return route.continue();
    lost += 1;
    await route.fetch();
    await route.abort("connectionreset");
  });
  await page.getByRole("button", { name: "Hand over Luna" }).click();
  await dialog.getByRole("radio", { name: "Cash" }).click();
  await dialog.getByRole("radio", { name: "Javier Rivera" }).click();
  await dialog.getByRole("button", { name: "Hand over Luna" }).click();
  await dialog.getByText("Payment not confirmed.").waitFor({ timeout: 8000 });
  await picture("payments-4-not-confirmed.png");
  await dialog.getByRole("button", { name: "Try again" }).click();
  await closed();
  await said("Luna handed over.");
  const once = await must("visit", api("GET", luna));
  if (once.payments.length !== 1 || once.balance.paidCents !== 5000 || once.status !== "completed") {
    throw new Error("the server holds " + JSON.stringify([once.status, once.payments.length, once.balance]));
  }
  log("ok   a lost answer is said, and trying again records the money once");

  // The payment is saved and the handover is not. The page is opened again, and only the handover is sent.
  const bella = await ready("Bella", "Pedro Morales");
  await show("Bella");
  await page.route("**/pickup", (route) => route.abort("connectionreset"));
  await page.getByRole("button", { name: "Hand over Bella" }).click();
  await dialog.getByRole("radio", { name: "ATH Móvil" }).click();
  await dialog.locator(".group-note", { hasText: "The app does not verify it." }).waitFor();
  await dialog.getByLabel("Tip (optional)").fill("5");
  await dialog.getByRole("radio", { name: "Pedro Morales" }).click();
  await dialog.getByRole("button", { name: "Hand over Bella" }).click();
  await dialog.getByText("Payment and tip saved. Pickup not confirmed.").waitFor({ timeout: 8000 });
  await dialog.getByText("Payment of $50.00").first().waitFor();
  await page.unroute("**/pickup");
  await show("Bella");
  await said("Payment and tip saved.");
  await picture("payments-5-after-reopening.png");
  await page.getByRole("button", { name: /^(Retry pickup|Check the visit)$/ }).first().click();
  await dialog.getByText("Pickup by Pedro Morales").waitFor();
  await dialog.getByRole("button", { name: "Retry pickup" }).click();
  await closed();
  await said("Bella handed over.");
  const split = await must("visit", api("GET", bella));
  if (split.status !== "completed" || split.payments.length !== 2 || split.balance.paidCents !== 5000 || split.balance.tipCents !== 500 || split.release?.releasedToName !== "Pedro Morales") {
    throw new Error("the server holds " + JSON.stringify([split.status, split.payments.length, split.balance, split.release]));
  }
  log("ok   a pickup saved in part is finished after the page is opened again, and the money is there once");

  // The answer to the price is lost after the server saved it. Looking at the visit finds it.
  const priced = async (petName, amount) => {
    await page.getByRole("button", { name: "Confirm price" }).click();
    await dialog.getByRole("textbox", { name: /Full groom/ }).fill(amount);
    await dialog.getByRole("radio", { name: "By phone" }).click();
    await dialog.getByRole("button", { name: `Accept $${amount}` }).click();
    await dialog.getByText("Price not confirmed.").waitFor({ timeout: 8000 });
    if (await page.getByText("Price not saved.").count()) throw new Error("a lost answer is called unsaved");
  };
  const max = await arrived("Max", "María Santiago");
  await show("Max");
  await page.route("**/price-acceptances", async (route) => {
    await route.fetch();
    await route.abort("connectionreset");
  });
  await priced("Max", "47.25");
  await page.unroute("**/price-acceptances");
  await dialog.getByRole("button", { name: "Check price" }).click();
  await closed();
  await said("María Santiago, by phone");
  if ((await must("visit", api("GET", max.visit))).priceAcceptances.length !== 1) throw new Error("the price was accepted twice");
  log("ok   a price whose answer was lost is found on the visit, with who accepted it and how");

  // The price never reached the server. After the page is opened again it can still be sent, once.
  const kira = await arrived("Kira", "Ángel Torres");
  await show("Kira");
  await page.route("**/price-acceptances", (route) => route.abort("connectionreset"));
  await priced("Kira", "48.75");
  await page.unroute("**/price-acceptances");
  await show("Kira");
  // Opening the visit reads it, which settles the question without another press.
  await said("Price not saved.");
  await picture("payments-6-price-not-there.png");
  await page.getByRole("button", { name: "Try again" }).click();
  await dialog.getByText("Ángel Torres accepts $48.75 by phone.").waitFor();
  await dialog.getByRole("button", { name: /^(Accept \$48\.75|Try again)$/ }).click();
  await closed();
  await said("Ángel Torres, by phone");
  const sent = await must("visit", api("GET", kira.visit));
  if (sent.priceAcceptances.length !== 1 || sent.balance.dueCents !== 4875) throw new Error("the server holds " + JSON.stringify([sent.priceAcceptances.length, sent.balance]));
  log("ok   a price that never arrived is said so after a look, keeps what was typed, and is saved once");

  // The browser logs the answer this walk dropped on purpose.
  await finish().catch((error) => {
    const others = error.message.replace(/^the browser reported: /, "").split(" | ").filter((line) => !line.includes("ERR_CONNECTION_RESET"));
    if (others.length > 0) throw new Error("the browser reported: " + others.join(" | "));
    log("ok   the browser reported no errors but the answer dropped on purpose");
  });
}

payments().catch((error) => {
  console.error("FAIL " + error.message.split("\n").slice(0, 4).join(" "));
  process.exit(1);
});
