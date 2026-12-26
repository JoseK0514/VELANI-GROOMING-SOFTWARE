// Clients against the real server: a new household with its answers, the same
// phone twice, a name found without its accent, a merge, signatures under two
// texts, a pet's records, files that go to storage and back, a visit opened
// from the client's page, and what a groomer sees of all this.
// Usage: CAPTURE_FILE=<file> node clients.mjs <web address> [folder for pictures]
import { randomUUID } from "node:crypto";
import { join, openSalon } from "../salon.mjs";

const [web, shots] = process.argv.slice(2);

async function walk() {
  const salon = await openSalon({ web, mail: process.env.CAPTURE_FILE });
  const { page, api, must, log, base, location, member } = salon;
  const picture = async (name) => shots && page.screenshot({ path: `${shots}/clients-${name}.png` });
  const dialog = page.getByRole("dialog");
  const main = page.locator(".pane");
  const saved = async (words) => {
    await dialog.getByRole("status").filter({ hasText: words }).waitFor();
    await dialog.waitFor({ state: "detached" });
  };
  const equal = (what, got, wanted) => {
    if (JSON.stringify(got) !== JSON.stringify(wanted)) throw new Error(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(wanted)}`);
  };
  const { serviceId } = await salon.makeBookable();
  const agreementId = randomUUID();
  await must("agreement", api("POST", `${base}/agreements`, {
    id: agreementId, kind: "other", nameEn: "Grooming agreement", nameEs: "Acuerdo de grooming", required: true,
    firstVersion: { id: randomUUID(), textEn: "The salon calls before it changes the price.", textEs: "El salón llama antes de cambiar el precio." },
  }));

  // 1. A new client, with a pet and the two answers.
  await page.getByRole("button", { name: "Clients" }).click();
  await page.getByRole("heading", { name: "No clients yet" }).waitFor();
  await page.getByRole("button", { name: "Add a client" }).last().click();
  await dialog.getByLabel("Name", { exact: true }).fill("María Santiago");
  await dialog.getByLabel("Phone").fill("787 555 0142");
  await dialog.getByLabel("Pet's name").fill("Max");
  await dialog.getByRole("radio", { name: "Large", exact: true }).click();
  await dialog.getByRole("radiogroup", { name: /send messages/ }).getByRole("radio", { name: "Yes" }).click();
  await dialog.getByRole("radio", { name: "WhatsApp" }).click();
  await dialog.getByRole("radiogroup", { name: /take photos/ }).getByRole("radio", { name: "Yes" }).click();
  await dialog.getByRole("button", { name: "Add client" }).click();
  await saved("María Santiago is a client now");
  await page.getByRole("heading", { level: 1, name: "María Santiago" }).waitFor();
  await page.waitForLoadState("networkidle");
  await picture("1-new");
  const clientId = page.url().split("/").at(-1);
  const read = () => must("GET client", api("GET", `${base}/customers/${clientId}`));
  const first = await read();
  const consents = first.consents.filter((one) => one.granted).map((one) => one.kind).sort();
  equal("answers", consents, ["appointment_messages", "marketing_photos", "report_card_photos"]);
  equal("the contact the messages go to", first.consents.find((one) => one.kind === "appointment_messages").contactId, first.contacts[0].id);
  log("ok   the client, the pet and the answers are on the server");

  // 2. The same phone again: the form shows whose it is and still adds the new one.
  await page.getByRole("button", { name: "Add a client" }).click();
  await dialog.getByLabel("Name", { exact: true }).fill("Maria S. Ortiz");
  await dialog.getByLabel("Phone").fill("(787) 555-0142");
  await dialog.getByRole("button", { name: /^María Santiago/ }).waitFor();
  await picture("2-same-phone");
  await dialog.getByLabel("Pet's name").fill("Luna");
  await dialog.getByRole("radio", { name: "Small", exact: true }).click();
  await dialog.getByRole("button", { name: "Add client" }).click();
  await saved("Maria S. Ortiz is a client now");
  await page.getByRole("heading", { level: 1, name: "Maria S. Ortiz" }).waitFor();
  log("ok   the same phone showed the first client, and the second one could still be added");

  // 3. Search without the accent and by the pet's name, and the merge.
  await page.getByRole("searchbox").fill("maria santiago");
  await page.getByRole("button", { name: /^Maria S. Ortiz/ }).waitFor({ state: "detached" });
  await page.getByRole("button", { name: /^María Santiago/ }).waitFor();
  log("ok   María is found by a person who types maria");
  await page.getByRole("searchbox").fill("Max");
  await page.getByRole("button", { name: /^Maria S. Ortiz/ }).waitFor({ state: "detached" });
  await page.getByRole("button", { name: /^María Santiago/ }).click();
  await page.getByRole("searchbox").fill("");
  await main.getByRole("button", { name: "Merge with a duplicate" }).click();
  await dialog.getByRole("radio", { name: /^Maria S. Ortiz/ }).click();
  await picture("3-merge");
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();
  await saved("The two clients are one now");
  await main.getByRole("button", { name: /^Luna/ }).waitFor();
  await page.locator(".list").getByRole("button", { name: /^Maria S. Ortiz/ }).waitFor({ state: "detached" });
  log("ok   the merge moved the pet over and took the duplicate off the list");

  // 4. A contact who may pick up.
  await main.getByRole("button", { name: "Add a contact" }).click();
  await dialog.getByLabel("Name", { exact: true }).fill("Carlos Santiago");
  await dialog.getByLabel("Phone").fill("787 555 0177");
  await dialog.getByRole("button", { name: "Add contact" }).click();
  await saved("Carlos Santiago was added");
  await main.getByRole("button", { name: "Options for Carlos Santiago" }).waitFor();
  log("ok   a second contact was added");

  // 5. A signature drawn with the mouse.
  await main.getByRole("button", { name: /^Grooming agreement|^Acuerdo de grooming/ }).click();
  await dialog.getByText("El salón llama antes de cambiar el precio.").waitFor();
  const pad = dialog.getByRole("img", { name: /Signature pad/ });
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  await page.mouse.move(box.x + 40, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + 40, { steps: 8 });
  await page.mouse.move(box.x + 260, box.y + 110, { steps: 8 });
  await page.mouse.up();
  // The window gets narrower, a second line follows, and what is sent is the pad as it stands.
  const size = page.viewportSize();
  await page.setViewportSize({ width: 340, height: size.height });
  await pad.scrollIntoViewIfNeeded();
  const now = await pad.boundingBox();
  await page.mouse.move(now.x + 30, now.y + 140);
  await page.mouse.down();
  await page.mouse.move(now.x + 120, now.y + 150, { steps: 4 });
  await page.mouse.up();
  await picture("4-sign");
  const onPad = await pad.evaluate((one) => one.toDataURL("image/png").split(",")[1]);
  const sending = page.waitForRequest((request) => request.method() === "PUT" && request.headers()["content-type"] === "image/png");
  await dialog.getByRole("button", { name: "Save the signature" }).click();
  const sent = await sending;
  await saved("Signed by María Santiago");
  // Read from storage the way the API does, which has no signed address.
  const { origin, pathname } = new URL(sent.url());
  const stored = await fetch(origin + pathname, { headers: { authorization: "the API" } });
  if (Buffer.from(await stored.arrayBuffer()).toString("base64") !== onPad) throw new Error("the picture in storage is not what the pad showed");
  await page.setViewportSize(size);
  log("ok   the agreement was read in Spanish and signed, and the picture in storage is what the pad showed");
  await page.reload({ waitUntil: "networkidle" });
  await main.getByText("Signed by María Santiago, ").waitFor();
  await must("new text", api("POST", `${base}/agreements/${agreementId}/versions`, {
    id: randomUUID(), textEn: "The salon calls before it changes the price or the time.", textEs: "El salón llama antes de cambiar el precio o la hora.",
  }));
  await page.reload({ waitUntil: "networkidle" });
  await main.getByRole("heading", { name: "Earlier signatures" }).waitFor();
  await main.getByText("Required before grooming").waitFor();
  await main.getByText("The text has changed since").waitFor();
  await picture("4-signatures");
  log("ok   the signature is there when the page opens again, and moves to the earlier ones once the text changes");

  // 6. The pet: an alert, its facts, its price and a note.
  await main.getByRole("button", { name: /^Max/ }).click();
  await page.getByRole("heading", { level: 1, name: "Max" }).waitFor();
  await main.getByRole("button", { name: "Add an alert" }).click();
  await dialog.getByRole("radio", { name: "Bites" }).click();
  await dialog.getByLabel("More about it").fill("When the nails are cut");
  await dialog.getByRole("button", { name: "Add alert" }).click();
  await saved("Alert added");
  await main.getByText("When the nails are cut").waitFor();
  await main.getByRole("button", { name: "Edit" }).first().click();
  await dialog.getByLabel("Breed").fill("Goldendoodle");
  await dialog.getByLabel("Weight in pounds").fill("62");
  await dialog.getByLabel("Birth date").fill("2020-04-30");
  await dialog.getByRole("button", { name: "Save" }).click();
  await saved("Max is saved");
  await main.getByText("62 lb").waitFor();
  await main.getByRole("button", { name: "Edit" }).last().click();
  await dialog.getByLabel("Price in dollars").fill("75.50");
  await dialog.getByRole("button", { name: "Save the prices" }).click();
  await saved("Prices saved");
  await main.getByText("$75.50").waitFor();
  await main.getByRole("button", { name: "Add a note" }).click();
  await dialog.getByLabel("Note").fill("Calm with the door closed");
  await dialog.getByRole("button", { name: "Save the note" }).click();
  await saved("Note saved");
  await main.getByText("Calm with the door closed").waitFor();
  log("ok   an alert, facts, a price and a note were saved and read back");

  // 7. A document goes to storage, comes back and is accepted.
  const jpeg = Buffer.from(
    await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const context = canvas.getContext("2d");
      context.fillStyle = "#e8e0d2";
      context.fillRect(0, 0, 640, 480);
      context.fillStyle = "#6b4a2f";
      context.fillRect(180, 120, 280, 240);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
      return [...new Uint8Array(await blob.arrayBuffer())];
    }),
  );
  const send = (name) => dialog.locator("input[type=file]").last().setInputFiles({ name, mimeType: "image/jpeg", buffer: jpeg });
  await main.getByRole("button", { name: "Add a document" }).click();
  await send("record.jpg");
  await dialog.getByRole("button", { name: "Save the document" }).click();
  await saved("Document saved");
  await main.getByRole("button", { name: /^Vaccination record/ }).click();
  const shown = () => page.waitForFunction(() => [...document.querySelectorAll("dialog .picture img")].some((image) => image.complete && image.naturalWidth === 640));
  await shown();
  const accept = dialog.getByRole("button", { name: "Accept the document" });
  await accept.click();
  await dialog.getByText("Write the date the record expires.").waitFor();
  await dialog.getByLabel("Expires on").fill("2031-04-30");
  await picture("5-review");
  await accept.click();
  await saved("Document accepted");
  await main.getByText("Accepted. Expires").waitFor();
  log("ok   a vaccination record was sent, opened from storage and accepted with its date");

  // 8. A photo with no visit. Then a visit that has begun takes one, and opens from the client's page.
  const petId = page.url().split("/").at(-1);
  const photos = (count) => page.waitForFunction((count) => [...document.querySelectorAll(".photos img")].filter((image) => image.complete && image.naturalWidth === 640).length === count, count);
  await main.getByRole("button", { name: "Add a photo" }).click();
  await send("alone.jpg");
  await dialog.getByRole("button", { name: "Save the photo" }).click();
  await saved("Photo saved");
  await page.reload({ waitUntil: "networkidle" });
  await photos(1);
  log("ok   a photo added without a visit is still on the pet's page after a reload");
  const appointment = randomUUID();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: location.timeZone }).format(new Date());
  const soon = new Date(Math.ceil(Date.now() / 60_000) * 60_000 + 5 * 60_000).toISOString();
  await must("appointment", api("POST", `${base}/appointments`, {
    id: appointment, locationId: location.id, petId, serviceIds: [serviceId], groomerId: member.id, serviceDate: today, dropOff: { exactTime: soon },
  }));
  await must("check in", api("POST", `${base}/appointments/${appointment}/check-in`, { occurredAt: new Date().toISOString() }));
  await page.reload({ waitUntil: "networkidle" });
  await main.getByRole("button", { name: "Add a photo" }).click();
  await send("before.jpg");
  await dialog.getByRole("button", { name: "Save the photo" }).click();
  await saved("Photo saved");
  await photos(2);
  await page.waitForLoadState("networkidle");
  await picture("6-pet");
  await main.getByRole("button", { name: "María Santiago" }).click();
  await main.getByRole("button", { name: /Max, Full groom/ }).click();
  await page.getByRole("heading", { level: 1, name: "Max" }).waitFor();
  await main.getByText("History").waitFor();
  await main.locator(".name-link", { hasText: "María Santiago" }).click();
  await page.getByRole("heading", { level: 1, name: "María Santiago" }).waitFor();
  log("ok   a photo was kept with the visit, and the visit opened from the client's page");

  // 9. A photo too large for the server is made smaller on this device.
  await main.getByRole("button", { name: /^Max/ }).click();
  await main.getByRole("button", { name: "Add a photo" }).click();
  const large = Buffer.concat([jpeg, Buffer.alloc(21 * 1024 * 1024)]);
  await dialog.locator("input[type=file]").last().setInputFiles({ name: "large.jpg", mimeType: "image/jpeg", buffer: large });
  await dialog.getByText(/^0\.1 MB$/).waitFor();
  await dialog.getByRole("radio", { name: "After grooming" }).click();
  await dialog.getByRole("button", { name: "Save the photo" }).click();
  await saved("Photo saved");
  log("ok   a 21 MB photo was made smaller here and accepted");

  // 10. A groomer opens the record of a pet they groom, and is not asked to accept it.
  const kiara = await join(salon, { name: "Kiara Vega", email: `kiara-${randomUUID().slice(0, 8)}@patitas.example` });
  await must("shifts", api("PUT", `${base}/members/${kiara.id}/shifts`, {
    version: kiara.version, shifts: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ id: randomUUID(), locationId: location.id, weekday, startsAt: "00:00", endsAt: "23:59" })),
  }));
  const theirs = await must("GET member", api("GET", `${base}/members/${kiara.id}`));
  await must("performs", api("PUT", `${base}/members/${kiara.id}/services`, { version: theirs.version, serviceIds: [serviceId] }));
  const later = new Date(Date.parse(soon) + 7 * 86_400_000);
  await must("appointment", api("POST", `${base}/appointments`, {
    id: randomUUID(), locationId: location.id, petId, serviceIds: [serviceId], groomerId: kiara.id,
    serviceDate: new Intl.DateTimeFormat("en-CA", { timeZone: location.timeZone }).format(later), dropOff: { exactTime: later.toISOString() },
  }));
  const tab = kiara.page;
  await tab.goto(`${web}/clients/${clientId}/pets/${petId}`, { waitUntil: "networkidle" });
  await tab.getByRole("button", { name: /^Vaccination record/ }).click();
  await tab.waitForFunction(() => [...document.querySelectorAll("dialog .picture img")].some((image) => image.complete && image.naturalWidth === 640));
  if (await tab.getByRole("button", { name: "Accept the document" }).isVisible()) throw new Error("a groomer is asked to accept a document");
  if (shots) await tab.screenshot({ path: `${shots}/clients-7-groomer.png` });
  await kiara.finish();
  log("ok   a groomer opens the record of a pet they groom, to read it only");
  await salon.finish();
}

walk().catch((error) => {
  console.error("FAIL " + error.message.split("\n").slice(0, 3).join(" "));
  process.exit(1);
});
