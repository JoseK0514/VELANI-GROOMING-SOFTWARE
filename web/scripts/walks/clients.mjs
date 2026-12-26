// Walks the clients scenes: search, a new client, a contact, a pet, a file and a signature.
export default async function add({ walk, open, desktop, phone }) {
  const gone = (page) => page.getByRole("dialog").waitFor({ state: "detached", timeout: 6000 });
  const says = (page, text) => page.getByRole("dialog").getByRole("status").filter({ hasText: text }).waitFor({ timeout: 4000 });

  await walk("clients: a search finds an owner by a pet's name, and the page opens beside the list", desktop, async (page) => {
    await open(page, "clients");
    await page.getByRole("searchbox", { name: "Search clients" }).fill("Toby");
    await page.getByRole("button", { name: /^María Santiago/ }).waitFor({ state: "detached" });
    await page.getByRole("button", { name: /^Elena Cruz/ }).click();
    await page.getByRole("heading", { level: 1, name: "Elena Cruz" }).waitFor();
    await page.getByRole("heading", { level: 1, name: "Clients" }).waitFor();
  });

  await walk("clients: a search with no match starts the new client's form", desktop, async (page) => {
    await open(page, "clients");
    await page.getByRole("searchbox", { name: "Search clients" }).fill("787 555 0133");
    await page.getByRole("heading", { name: /No client matches/ }).waitFor();
    await page.getByRole("button", { name: "Add a client" }).last().click();
    const dialog = page.getByRole("dialog");
    if ((await dialog.getByLabel("Phone").inputValue()) !== "787 555 0133") throw new Error("the phone number did not come along");
    const add = dialog.getByRole("button", { name: "Add client" });
    if (!(await add.isDisabled())) throw new Error("the button is on with no name");
    await dialog.getByLabel("Name", { exact: true }).fill("Gloria Marrero");
    await dialog.getByLabel("Pet's name").fill("Canela");
    await dialog.getByRole("radio", { name: "Small" }).click();
    await add.click();
    await says(page, "Gloria Marrero is a client now");
    await gone(page);
    await page.getByRole("heading", { level: 1, name: "Gloria Marrero" }).waitFor();
    await page.getByRole("button", { name: /^Canela/ }).waitFor();
  });

  await walk("clients: a phone number that is taken shows whose it is, and opens them", desktop, async (page) => {
    await open(page, "clientsNew");
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Phone").fill("7875550177");
    await dialog.getByRole("button", { name: /^María Santiago/ }).click();
    await gone(page);
    await page.getByRole("heading", { level: 1, name: "María Santiago" }).waitFor();
  });

  await walk("clients: with little room, whose phone it is comes into view while the field is still in use", { width: 375, height: 400 }, async (page) => {
    await open(page, "clientsNew");
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Phone").fill("7875550177");
    const note = dialog.getByText("This phone number already belongs to a client.");
    await note.waitFor();
    await page.waitForTimeout(700);
    const [said, field, body] = [await note.boundingBox(), await dialog.getByLabel("Phone").boundingBox(), await dialog.locator(".sheet-body").boundingBox()];
    if (said.y + said.height > body.y + body.height) throw new Error("the bar covers whose phone it is");
    if (field.y < body.y) throw new Error("the phone field left the page");
    if (!(await dialog.getByLabel("Phone").evaluate((input) => input === document.activeElement))) throw new Error("the field lost the keyboard");
  });

  for (const [size, viewport] of [
    ["desktop", desktop],
    ["phone", phone],
  ]) {
    await walk(`${size}: what a client owes opens the visit, and is gone once it is paid`, viewport, async (page) => {
      await open(page, "clientsOwes");
      await page.getByRole("heading", { name: "Owes $45.00" }).waitFor();
      await page.getByRole("button", { name: /^Lola\s*\$15\.00/ }).click();
      await page.getByRole("button", { name: "Take payment" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("radio", { name: "Cash" }).click();
      await dialog.getByRole("button", { name: "Record $15.00" }).click();
      await gone(page);
      await page.getByRole("button", { name: "Back to María Santiago" }).or(page.getByRole("button", { name: "María Santiago", exact: true })).first().click();
      await page.getByRole("heading", { name: "Owes $30.00" }).waitFor({ timeout: 4000 });
      if (await page.getByRole("button", { name: /^Lola\s*\$15\.00/ }).count()) throw new Error("the paid visit is still listed as owed");
    });
  }

  await walk("clients: a groomer and a client who owes nothing see no debt", desktop, async (page) => {
    for (const scene of ["clientsClientGroomer", "clientsClient"]) {
      await open(page, scene);
      await page.getByRole("heading", { name: "Contacts" }).waitFor();
      if (await page.getByText("Owes").count()) throw new Error(`${scene} says something is owed`);
    }
  });

  await walk("clients: a contact is removed from the end of its form, away from the button that saves", phone, async (page) => {
    await open(page, "clientsContact");
    const dialog = page.getByRole("dialog");
    const remove = dialog.getByRole("button", { name: "Remove the contact" });
    if ((await dialog.locator(".action-bar").getByRole("button").count()) !== 1) throw new Error("the bar holds more than the button that saves");
    await remove.click();
    await dialog.getByRole("heading", { name: /Remove Carlos Santiago/ }).waitFor();
  });

  await walk("clients: a contact is saved, said so in place, and the page shows it", desktop, async (page) => {
    await open(page, "clientsClient");
    await page.getByRole("button", { name: "Options for Carlos Santiago" }).click();
    await page.getByRole("menuitem", { name: "Edit the contact" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name").fill("Carlos Santiago Ruiz");
    const button = dialog.getByRole("button", { name: "Save" });
    // The dialog has arrived.
    await page.waitForTimeout(500);
    const before = await button.boundingBox();
    await button.click();
    await says(page, "Contact saved");
    const after = await dialog.locator(".motion-saving").boundingBox();
    if (Math.abs(before.y - after.y) > 1 || before.height !== after.height || before.width !== after.width) throw new Error("the line does not take the button's place");
    await gone(page);
    await page.getByRole("button", { name: "Options for Carlos Santiago Ruiz" }).waitFor();
  });

  await walk("clients: the options of a contact open from the keyboard, move with the arrows and give the focus back", phone, async (page) => {
    await open(page, "clientsClient");
    const dots = page.getByRole("button", { name: "Options for Carlos Santiago" });
    const focused = () => page.evaluate(() => document.activeElement?.textContent || document.activeElement?.getAttribute("aria-label"));
    const at = async (words) => {
      if ((await focused()) !== words) throw new Error(`the focus is on ${await focused()} and not on ${words}`);
    };
    await dots.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu", { name: "Options for Carlos Santiago" });
    await menu.waitFor();
    const names = await menu.getByRole("menuitem").allTextContents();
    const wanted = ["Call (787) 555-0177", "Send a text message", "Email carlos@santiago.example", "Copy the number", "Edit the contact", "Remove the contact"];
    if (names.join("|") !== wanted.join("|")) throw new Error(`the options are ${names.join(", ")}`);
    await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "menuitem");
    await at(wanted[0]);
    await page.keyboard.press("ArrowUp");
    await at(wanted[5]);
    await page.keyboard.press("ArrowDown");
    await at(wanted[0]);
    await page.keyboard.press("End");
    await at(wanted[5]);
    const box = await menu.boundingBox();
    const size = page.viewportSize();
    if (box.x < 0 || box.y < 0 || box.x + box.width > size.width || box.y + box.height > size.height) throw new Error("the menu leaves the screen");
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    await at("Options for Carlos Santiago");
    // From the bottom with the up arrow, and into the question, which gives the focus back when it closes.
    await page.keyboard.press("ArrowUp");
    await page.waitForFunction(() => document.activeElement?.textContent === "Remove the contact");
    await page.keyboard.press("Enter");
    await page.getByRole("dialog").getByRole("heading", { name: /Remove Carlos Santiago/ }).waitFor();
    await page.keyboard.press("Escape");
    await gone(page);
    await at("Options for Carlos Santiago");
  });

  await walk("clients: a number is copied, and said so only when it was", desktop, async (page) => {
    await page.addInitScript(() => {
      const copied = [];
      window.copied = copied;
      Object.defineProperty(navigator, "clipboard", { value: { writeText: (text) => (window.refuses ? Promise.reject(new Error("no")) : (copied.push(text), Promise.resolve())) } });
    });
    await open(page, "clientsClient");
    const copy = async () => {
      await page.getByRole("button", { name: "Options for Carlos Santiago" }).click();
      await page.getByRole("menuitem", { name: "Copy the number" }).click();
    };
    await page.evaluate(() => void (window.refuses = true));
    await copy();
    await page.locator(".bad", { hasText: "The number could not be copied." }).waitFor();
    await page.evaluate(() => void (window.refuses = false));
    await copy();
    await page.locator(".phone-number", { hasText: "Number copied" }).waitFor();
    if ((await page.evaluate(() => window.copied.join())) !== "(787) 555-0177") throw new Error("another number was copied");
    await page.locator(".phone-number", { hasText: "(787) 555-0177" }).waitFor();
  });

  await walk("clients: a pet's alert is added and removed", desktop, async (page) => {
    await open(page, "clientsPet");
    await page.getByRole("button", { name: "Add an alert" }).click();
    let dialog = page.getByRole("dialog");
    if (await dialog.getByRole("radio", { name: "Bites" }).isVisible()) throw new Error("an alert the pet has is offered again");
    await dialog.getByRole("radio", { name: "Seizures" }).click();
    await dialog.getByRole("button", { name: "Add alert" }).click();
    await says(page, "Alert added");
    await gone(page);
    await page.getByRole("button", { name: "Options for Seizures" }).click();
    await page.getByRole("menuitem", { name: "Remove the alert" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Remove alert" }).click();
    await says(page, "Alert removed");
    await gone(page);
    await page.getByRole("button", { name: "Options for Seizures" }).waitFor({ state: "detached" });
  });

  await walk("clients: a document is chosen, sent and waits for review", desktop, async (page) => {
    await open(page, "clientsPetNew");
    await page.getByRole("button", { name: "Add a document" }).click();
    const dialog = page.getByRole("dialog");
    const file = dialog.locator("input[type=file]").last();
    await file.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a record") });
    await dialog.getByText("Not a photo or PDF.").waitFor();
    await file.setInputFiles({ name: "record.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 made up") });
    await dialog.getByRole("button", { name: "Save the document" }).click();
    await says(page, "Document saved");
    await gone(page);
    await page.getByText("Waiting for review").waitFor();
  });

  await walk("clients: a client signs with the mouse, can clear it, and it is saved", desktop, async (page) => {
    await open(page, "clientsSign");
    const dialog = page.getByRole("dialog");
    const save = dialog.getByRole("button", { name: "Save the signature" });
    const pad = dialog.getByRole("img", { name: /Signature pad/ });
    const draw = async () => {
      await pad.scrollIntoViewIfNeeded();
      const box = await pad.boundingBox();
      await page.mouse.move(box.x + 40, box.y + 90);
      await page.mouse.down();
      await page.mouse.move(box.x + 120, box.y + 40, { steps: 6 });
      await page.mouse.move(box.x + 220, box.y + 110, { steps: 6 });
      await page.mouse.up();
    };
    if (!(await save.isDisabled())) throw new Error("the button is on with no signature");
    await draw();
    await dialog.getByRole("img", { name: "Signature pad, signed" }).waitFor();
    await dialog.getByRole("button", { name: "Clear" }).click();
    if (!(await save.isDisabled())) throw new Error("the button stays on after Clear");
    await draw();
    await save.click();
    await says(page, "Signed by María Santiago");
    await gone(page);
    await page.locator("section, .part").filter({ has: page.getByRole("heading", { name: "Earlier signatures" }) }).getByRole("listitem").nth(2).waitFor();
  });

  await walk("clients: a signature stays with the person, the language and the pad it was given on", phone, async (page) => {
    await open(page, "clientsSign");
    const dialog = page.getByRole("dialog");
    const save = dialog.getByRole("button", { name: "Save the signature" });
    const pad = dialog.getByRole("img", { name: /Signature pad/ });
    const ink = () => pad.evaluate((one) => one.getContext("2d").getImageData(0, 0, one.width, one.height).data.filter((value, index) => index % 4 === 0 && value < 128).length);
    const draw = async () => {
      await pad.scrollIntoViewIfNeeded();
      const box = await pad.boundingBox();
      await page.mouse.move(box.x + 40, box.y + 90);
      await page.mouse.down();
      await page.mouse.move(box.x + 160, box.y + 40, { steps: 6 });
      await page.mouse.up();
    };
    const isOff = async (what) => {
      if (!(await save.isDisabled())) throw new Error(`it can still be saved after ${what}`);
    };
    const paper = async () => {
      await dialog.getByRole("radio", { name: "On paper, with a photo of it" }).click();
      const photo = await page.evaluate(async () => {
        const canvas = Object.assign(document.createElement("canvas"), { width: 60, height: 40 });
        return canvas.toDataURL("image/png").split(",")[1];
      });
      await dialog.locator("input[type=file]").last().setInputFiles({ name: "paper.png", mimeType: "image/png", buffer: Buffer.from(photo, "base64") });
      await page.waitForFunction(() => [...document.querySelectorAll("dialog button")].some((one) => one.textContent === "Save the signature" && !one.disabled));
    };
    await draw();
    const drawn = await ink();
    if (!drawn) throw new Error("nothing was drawn");
    // The other way to sign and back: the lines are still there, and so is what would be saved.
    await dialog.getByRole("radio", { name: "On paper, with a photo of it" }).click();
    await isOff("choosing paper");
    await dialog.getByRole("radio", { name: "On this screen" }).click();
    if ((await ink()) !== drawn) throw new Error("the pad came back without its lines");
    if (await save.isDisabled()) throw new Error("the drawing was lost");
    await dialog.getByRole("radio", { name: /^(English|Inglés)$/ }).or(dialog.getByRole("button", { name: /^(English|Inglés)$/ })).first().click();
    await isOff("another language");
    if (await ink()) throw new Error("the lines stay after another language");
    await paper();
    await dialog.getByRole("radio", { name: "Carlos Santiago" }).click();
    await isOff("another person");
    await dialog.getByRole("radio", { name: "María Santiago" }).click();
    await isOff("the first person again");
    await paper();
    await save.click();
    await says(page, "Signed by María Santiago");
  });

  await walk("clients: a dot is not a signature, and the pad says what is missing without moving", phone, async (page) => {
    for (const [lang, hint, button] of [["en", "Draw a line to sign. A dot is not enough.", "Save the signature"], ["es", "Haga un trazo para firmar. Un punto no basta.", "Guardar la firma"]]) {
      await open(page, "clientsSign", lang);
      const dialog = page.getByRole("dialog");
      const save = dialog.getByRole("button", { name: button });
      const pad = dialog.locator("canvas");
      await pad.scrollIntoViewIfNeeded();
      const box = await pad.boundingBox();
      await page.mouse.click(box.x + 150, box.y + 80);
      await dialog.locator(".signature-hint", { hasText: hint }).waitFor();
      await dialog.getByRole("status").filter({ hasText: hint }).waitFor();
      if (!(await save.isDisabled())) throw new Error("a dot can be saved");
      const after = await pad.boundingBox();
      if (after.y !== box.y || after.height !== box.height) throw new Error("the pad moved");
      await page.mouse.move(box.x + 100, box.y + 60);
      await page.mouse.down();
      await page.mouse.move(box.x + 125, box.y + 60, { steps: 4 });
      if (await dialog.locator(".signature-hint").count()) throw new Error("the words stay under the pen");
      await page.mouse.up();
      await page.waitForFunction((name) => [...document.querySelectorAll("dialog button")].some((one) => one.textContent === name && !one.disabled), button);
      if (await dialog.locator(".signature-hint").count()) throw new Error("the words stay after a signature");
    }
  });

  /** Where the black ink of the pad lies, in the page's own pixels. */
  const inkOf = (pad) =>
    pad.evaluate((one) => {
      const { data } = one.getContext("2d").getImageData(0, 0, one.width, one.height);
      const box = { left: one.width, right: -1 };
      for (let at = 0; at < data.length; at += 4) {
        if (data[at] >= 128) continue;
        const x = (at / 4) % one.width;
        box.left = Math.min(box.left, x);
        box.right = Math.max(box.right, x);
      }
      const scale = one.width / one.clientWidth;
      return { ...box, width: Math.max(0, box.right - box.left + 1) / scale };
    });
  const signing = async (page) => {
    await open(page, "clientsSign");
    const dialog = page.getByRole("dialog");
    const pad = dialog.locator("canvas");
    const place = async () => {
      await pad.scrollIntoViewIfNeeded();
      return pad.boundingBox();
    };
    return {
      dialog,
      pad,
      place,
      save: dialog.getByRole("button", { name: "Save the signature" }),
      canSave: () => page.waitForFunction(() => [...document.querySelectorAll("dialog button")].some((one) => one.textContent === "Save the signature" && !one.disabled), undefined, { timeout: 4000 }),
      line: async (from, to, steps = 5) => {
        const box = await place();
        await page.mouse.move(box.x + from[0], box.y + from[1]);
        await page.mouse.down();
        await page.mouse.move(box.x + to[0], box.y + to[1], { steps });
        await page.mouse.up();
      },
    };
  };

  await walk("clients: only a line that is seen on the pad is a signature, at every edge", phone, async (page) => {
    const { dialog, pad, place, save, canSave, line } = await signing(page);
    const { width, height } = await place();
    const past = [
      [[5, 80], [-60, 80]],
      [[width - 5, 80], [width + 60, 80]],
      [[80, 5], [80, -60]],
      [[80, height - 5], [80, height + 60]],
      [[60, 80], [83, 80]],
    ];
    for (const [from, to] of past) {
      await line(from, to, 6);
      await dialog.locator(".signature-hint").waitFor();
      if (!(await save.isDisabled())) throw new Error(`a line from ${from} to ${to} can be saved`);
      await dialog.getByRole("button", { name: "Clear", exact: true }).click();
    }
    // One quick step gives the browser only two places.
    await line([60, 80], [84, 80], 1);
    await canSave();
    const ink = await inkOf(pad);
    if (ink.width < 24) throw new Error(`the ink is ${ink.width} wide`);
  });

  await walk("clients: two fingers that rest on the pad draw no signature", desktop, async (page) => {
    const { dialog, pad, place, save, canSave } = await signing(page);
    const box = await place();
    const hand = await page.context().newCDPSession(page);
    const touch = (type, ...touchPoints) => hand.send("Input.dispatchTouchEvent", { type, touchPoints });
    const one = { x: box.x + 60, y: box.y + 66, id: 1 };
    const two = { x: box.x + 210, y: box.y + 66, id: 2 };
    await touch("touchStart", one);
    await touch("touchStart", one, two);
    await touch("touchMove", { ...one, x: one.x + 3 }, two);
    await touch("touchEnd");
    await dialog.locator(".signature-hint").waitFor();
    const rested = await inkOf(pad);
    if (rested.width > 10 || !(await save.isDisabled())) throw new Error(`two fingers left ${rested.width} of ink`);
    // The second one moves, and still draws nothing.
    await touch("touchStart", one);
    await touch("touchStart", one, two);
    await touch("touchMove", one, { ...two, x: two.x + 90 });
    await touch("touchEnd");
    const moved = await inkOf(pad);
    if (moved.width > 10 || !(await save.isDisabled())) throw new Error(`the second finger left ${moved.width} of ink`);
    // A line the system takes away leaves nothing behind.
    await touch("touchStart", one);
    await touch("touchMove", { ...one, x: one.x + 90 });
    await touch("touchCancel");
    const taken = await inkOf(pad);
    if (taken.width > 10 || !(await save.isDisabled())) throw new Error(`a line that was taken away left ${taken.width} of ink`);
    await touch("touchStart", one);
    for (const far of [30, 60, 90]) await touch("touchMove", { ...one, x: one.x + far });
    await touch("touchEnd");
    await canSave();
  });

  await walk("clients: the whole signature stays on a pad that gets narrower and wide again", desktop, async (page) => {
    const { dialog, pad, place, canSave, line } = await signing(page);
    const { width } = await place();
    await line([width - 110, 80], [width - 20, 60]);
    await canSave();
    const before = await inkOf(pad);
    await dialog.getByRole("radio", { name: "On paper, with a photo of it" }).click();
    await dialog.getByRole("radio", { name: "On this screen" }).click();
    await page.setViewportSize({ width: 320, height: 810 });
    const drawnAgain = (fits) =>
      page.waitForFunction(
        ([least, most]) => {
          const one = document.querySelector("dialog canvas");
          return one.clientWidth >= least && one.clientWidth <= most && one.width === Math.round(one.clientWidth * devicePixelRatio);
        },
        fits,
      );
    await drawnAgain([1, 300]);
    const narrow = await inkOf(pad);
    if (Math.abs(narrow.width - before.width) > 1) throw new Error(`${before.width} of ink became ${narrow.width}`);
    // A dot after that is added to the signature, and does not take its place.
    const box = await place();
    await page.mouse.click(box.x + 20, box.y + 20);
    await canSave();
    if ((await inkOf(pad)).width < before.width) throw new Error("the signature left the pad");
    await page.setViewportSize(desktop);
    await drawnAgain([width - 3, width]);
    if ((await inkOf(pad)).width < before.width) throw new Error("the signature did not come back");
  });

  await walk("clients: a signature is saved only once the picture of its last line is there", phone, async (page) => {
    const { save, canSave, line } = await signing(page);
    await line([40, 40], [140, 40]);
    await canSave();
    await page.evaluate(() => {
      const real = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (done, ...rest) {
        real.call(this, (blob) => (window.release = () => done(blob)), ...rest);
      };
    });
    await line([60, 100], [160, 130]);
    await page.waitForFunction(() => window.release);
    if (!(await save.isDisabled())) throw new Error("the picture of the first line can be saved");
    await page.evaluate(() => window.release());
    await canSave();
    // A picture the browser cannot make is said, and nothing old is sent in its place.
    await page.evaluate(() => (HTMLCanvasElement.prototype.toBlob = (done) => done(null)));
    await line([60, 60], [160, 90]);
    const note = page.getByRole("dialog").getByText("The signature was not kept.");
    await note.waitFor();
    await page.waitForTimeout(700);
    const [said, body] = [await note.boundingBox(), await page.locator("dialog .sheet-body").boundingBox()];
    if (said.y + said.height > body.y + body.height) throw new Error("the button covers what went wrong");
    if (!(await save.isDisabled())) throw new Error("a signature with no picture can be saved");
  });

  await walk("clients: Show all moves on to the first row that came", desktop, async (page) => {
    await open(page, "clientsClient");
    const all = page.getByRole("button", { name: /^Show all \d+ past visits/ });
    await all.waitFor();
    const before = await all.evaluate((one) => one.previousElementSibling.children.length);
    await all.focus();
    await page.keyboard.press("Enter");
    await all.waitFor({ state: "detached" });
    const at = await page.evaluate(() => {
      const row = document.activeElement?.closest("li");
      return row ? [...row.parentElement.children].indexOf(row) : -1;
    });
    if (at !== before) throw new Error(`the focus is on row ${at}, not ${before}`);
  });

  await walk("clients: the arrow keys choose the duplicate to merge with", desktop, async (page) => {
    await open(page, "clientsClient");
    await page.getByRole("button", { name: "Merge with a duplicate" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Find the duplicate").fill("a");
    const rows = dialog.getByRole("radiogroup", { name: "Clients" }).getByRole("radio");
    await rows.nth(1).waitFor();
    const stops = await rows.evaluateAll((all) => all.filter((one) => one.tabIndex === 0).length);
    if (stops !== 1) throw new Error(`Tab stops ${stops} times`);
    await rows.first().focus();
    await page.keyboard.press("ArrowDown");
    if ((await rows.nth(1).getAttribute("aria-checked")) !== "true") throw new Error("the arrow chose nothing");
    if (!(await rows.nth(1).evaluate((one) => one === document.activeElement))) throw new Error("the focus stayed behind");
    await page.keyboard.press("ArrowUp");
    if ((await rows.first().getAttribute("aria-checked")) !== "true") throw new Error("the arrow does not go back");
  });

  await walk("clients: a groomer opens a document to read it only, and a photo needs no visit", desktop, async (page) => {
    await open(page, "clientsPetGroomer");
    await page.getByRole("button", { name: /^Vaccination record/ }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("img", { name: /Vaccination record/ }).waitFor();
    if (await dialog.getByRole("button", { name: "Accept the document" }).isVisible()) throw new Error("a groomer is asked to accept it");
    await open(page, "clientsPetNew");
    await page.getByRole("button", { name: "Add a photo" }).click();
    await dialog.getByRole("button", { name: "Save the photo" }).waitFor();
  });

  await walk("clients: a groomer gets no action the server refuses", desktop, async (page) => {
    await open(page, "clientsClientGroomer");
    await page.getByRole("button", { name: "Options for María Santiago" }).click();
    await page.getByRole("menuitem", { name: "Call (787) 555-0142" }).waitFor();
    for (const name of ["Edit the contact", "Remove the contact"]) {
      if (await page.getByRole("menuitem", { name }).isVisible()) throw new Error(`${name} is offered`);
    }
    await page.keyboard.press("Escape");
    for (const name of ["Edit", "Change the name", "Add a contact", "Add a pet", "Merge with a duplicate", "Archive the client", "Add a client"]) {
      if (await page.getByRole("button", { name, exact: true }).isVisible()) throw new Error(`${name} is offered`);
    }
    await open(page, "clientsPetGroomer");
    await page.getByRole("button", { name: "Add an alert" }).waitFor();
    for (const name of ["Edit", "Options for Bites"]) {
      if (await page.getByRole("button", { name, exact: true }).first().isVisible()) throw new Error(`${name} is offered`);
    }
  });

  await walk("clients: on a phone a page takes the list's place, and going back returns to the same name", phone, async (page) => {
    await open(page, "clients");
    const rosa = page.getByRole("button", { name: /^Rosa Vélez/ });
    await rosa.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);
    await rosa.click();
    await page.getByRole("heading", { level: 1, name: "Rosa Vélez" }).waitFor();
    if (await page.getByRole("heading", { level: 1, name: "Clients" }).isVisible()) throw new Error("the list still shows");
    if ((await page.evaluate(() => window.scrollY)) !== 0) throw new Error("the page did not open at its top");
    await page.getByRole("button", { name: /^Simba/ }).click();
    await page.getByRole("heading", { level: 1, name: "Simba" }).waitFor().catch(() => page.getByText("This pet is not in your list.").waitFor());
    await page.locator(".back").click();
    await page.getByRole("heading", { level: 1, name: "Rosa Vélez" }).waitFor();
    await page.locator("main").getByRole("button", { name: "Clients" }).click();
    await rosa.waitFor();
    const after = await page.evaluate(() => window.scrollY);
    if (Math.abs(after - before) > 2) throw new Error(`the list moved from ${before} to ${after}`);
  });

  await walk("clients: from the list to a client, a pet and its visit, and back through the same places", phone, async (page) => {
    await open(page, "clients");
    const at = () => page.evaluate(() => window.scrollY);
    const title = (name) => page.getByRole("heading", { level: 1, name }).waitFor({ timeout: 4000 });
    const same = async (name, place) => {
      // The place is given back before the page is painted, and stays.
      const now = [await at()];
      await page.waitForTimeout(500);
      now.push(await at());
      if (now.some((one) => Math.abs(one - place) > 2)) throw new Error(`${name} was at ${place} and came back at ${now.join(", then ")}`);
    };
    const press = async (control) => {
      await control.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      const place = await at();
      await control.click();
      return place;
    };
    const list = await press(page.getByRole("button", { name: /^María Santiago/ }));
    await title("María Santiago");
    const visits = page.getByRole("button", { name: /^Show all \d+ past visits/ });
    await visits.scrollIntoViewIfNeeded();
    await visits.click();
    await page.evaluate(() => window.scrollTo(0, 260));
    const client = await press(page.locator("main").getByRole("button", { name: /^Max/ }).first());
    await title("Max");
    const pet = await press(page.getByRole("button", { name: /Last visit/ }).first());
    await page.locator(".visit-inside").waitFor();
    if ((await at()) !== 0) throw new Error("the visit did not open at its top");
    await page.locator(".back").first().click();
    await title("Max");
    await same("the pet", pet);
    await page.locator(".back").first().click();
    await title("María Santiago");
    await same("the client", client);
    if (await visits.count()) throw new Error("the past visits closed");
    const book = await press(page.getByRole("button", { name: "New appointment" }));
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await same("the client after an appointment", book);
    await page.locator(".back").first().click();
    await title("Clients");
    await same("the list", list);
  });

  await walk("clients: the form for a new client leaves the list where it was", phone, async (page) => {
    await open(page, "clients");
    await page.evaluate(() => window.scrollTo(0, 200));
    await page.waitForTimeout(200);
    const before = await page.evaluate(() => window.scrollY);
    await page.getByRole("button", { name: "Add a client" }).evaluate((button) => button.click());
    await page.getByRole("dialog").waitFor();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    const after = await page.evaluate(() => window.scrollY);
    if (before === 0 || Math.abs(after - before) > 2) throw new Error(`the list moved from ${before} to ${after}`);
  });

  await walk("clients: the bar of a sheet keeps its height, and what was saved is a plain line in it", phone, async (page) => {
    const bar = async (scene) => {
      await open(page, scene);
      // The sheet has arrived.
      await page.waitForTimeout(500);
      const { y, height } = await page.getByRole("dialog").locator(".action-bar").boundingBox();
      return `${y} ${height}`;
    };
    const waiting = await bar("clientsContactSaving");
    const ready = await bar("clientsContact");
    const saved = await bar("clientsContactSaved");
    if (ready !== waiting || ready !== saved) throw new Error(`the bar went from ${ready} to ${waiting} to ${saved}`);
    for (const scene of ["clientsContactSaved", "clientsNewSaved", "clientsSigned", "clientsPhotoSaved", "clientsAlertRemoved"]) {
      await open(page, scene);
      if (!(await page.getByRole("dialog").locator(".action-bar .motion-saving.done").count())) throw new Error(`${scene} does not say what was saved in the shared line`);
    }
  });

  await walk("clients: what is known of a client stays where it is when the rest is read", phone, async (page) => {
    const place = async (scene) => {
      await open(page, scene);
      return (await page.getByRole("heading", { name: "Contacts" }).boundingBox()).y;
    };
    const [waiting, read] = [await place("clientsClientLoading"), await place("clientsClient")];
    if (waiting !== read) throw new Error(`the contacts moved from ${waiting} to ${read}`);
  });

  for (const [name, width] of [["390", 390], ["320", 320]]) {
    await walk(`clients: nothing is wider than a ${name} px screen, or cut`, { width, height: 720 }, async (page) => {
      for (const scene of ["clients", "clientsLongNames", "clientsPetLongNames", "clientsClient", "clientsPet", "clientsPaper", "clientsNewSamePhone", "clientsPrices", "clientsSign", "clientsDocumentFailed", "clientsContactSaved"]) {
        for (const language of ["en", "es"]) {
          await page.goto(page.url().startsWith("http") ? new URL(`/scenes/${scene}?lang=${language}`, page.url()).href : "about:blank");
          if (page.url() === "about:blank") await open(page, scene);
          await page.waitForLoadState("networkidle");
          const found = await page.evaluate(() => {
            const wide = document.documentElement.scrollWidth - window.innerWidth;
            const cut = [...document.querySelectorAll(".main *, dialog *")].filter((element) => {
              const text = [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim());
              if (!text || element.closest(".hidden-words") || element.closest("svg")) return false;
              const box = element.getBoundingClientRect();
              return box.width > 0 && (element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).display !== "inline" || box.right > window.innerWidth + 1 || box.left < -1);
            });
            return { wide, cut: cut.slice(0, 3).map((element) => element.textContent.trim().slice(0, 60)) };
          });
          if (found.wide > 0) throw new Error(`${scene} in ${language} is ${found.wide}px wider than the screen`);
          if (found.cut.length > 0) throw new Error(`${scene} in ${language} cuts: ${found.cut.join(" | ")}`);
        }
      }
    });
  }
}
