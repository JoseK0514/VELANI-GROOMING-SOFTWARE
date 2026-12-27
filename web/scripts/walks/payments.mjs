// Money at pickup and handing a pet over, walked in the scenes.

const near = async (page, text) => page.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 4000 });
const gone = async (page) => page.getByRole("dialog").waitFor({ state: "detached", timeout: 4000 });

async function heightOf(dialog) {
  return dialog.evaluate((element) => element.getBoundingClientRect().height);
}

export default async function payments({ walk, open, desktop, phone }) {
  for (const [size, viewport] of [
    ["desktop", desktop],
    ["phone", phone],
  ]) {
    await walk(`${size}: a payment, a tip and the handover are saved with one press`, viewport, async (page) => {
      await open(page, "paymentsReady");
      await page.getByRole("button", { name: "Hand over Bella" }).click();
      const dialog = page.getByRole("dialog");
      const finish = dialog.getByRole("button", { name: /^Hand over/ });
      if (await dialog.getByText("Choose how they paid.").count()) throw new Error("it asks for an answer before the button is pressed");
      await finish.click();
      await near(dialog, "Choose how they paid.");
      await dialog.getByRole("radio", { name: "Cash" }).click();
      await dialog.getByLabel("Tip (optional)").fill("8");
      await dialog.getByRole("radio", { name: "Pedro Morales" }).click();
      await near(dialog, "$43.00");
      await finish.click();
      await gone(page);
      await near(page, "Bella handed over.");
      await near(page, "Payment of $35.00 saved.");
      await near(page, "Tip of $8.00 saved.");
      await near(page, "Nothing is owed.");
      await near(page, "Picked up");
      await near(page, "Taken by");
    });
  }

  await walk("payments: Today shows a pickup right after it is saved", desktop, async (page) => {
    await open(page, "paymentsPickupFilled");
    await page.getByRole("dialog").getByRole("button", { name: "Hand over Bella" }).click();
    await gone(page);
    await page.getByRole("button", { name: /^Bella[\s\S]*Picked up/ }).waitFor({ timeout: 4000 });
  });

  await walk("payments: a second payment is added before the pet leaves", phone, async (page) => {
    await open(page, "paymentsReady");
    await page.getByRole("button", { name: "Hand over Bella" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: "Cash" }).click();
    await dialog.getByLabel("Amount").fill("20");
    await dialog.getByRole("button", { name: "Save $20.00 and add another payment" }).click();
    await near(dialog, "Payment, cash");
    await near(dialog, "$15.00");
    await near(dialog, "Payment of $20.00 saved.");
    // It is said above the form, which was scrolled down to the button.
    await page.waitForTimeout(700);
    const [top, said, bottom] = await dialog.evaluate((sheet) => {
      const body = sheet.querySelector(".sheet-body").getBoundingClientRect();
      const note = sheet.querySelector(".money-said").getBoundingClientRect();
      return [body.top, note.top, body.bottom - note.height].map(Math.round);
    });
    if (said < top || said > bottom) throw new Error(`what was saved is out of sight: ${said}, seen from ${top} to ${bottom}`);
    if (await dialog.getByRole("radio", { name: "Cash" }).isChecked()) throw new Error("the second payment starts with the first one's method");
    await dialog.getByRole("button", { name: "Close" }).click();
    await gone(page);
    await near(page, "$15.00");
    await page.waitForTimeout(700);
    if (await page.getByText("Payment of $20.00 saved.").filter({ visible: true }).count()) throw new Error("the visit confirms what the dialog confirmed already");
  });

  await walk("payments: the ways few clients use open when asked for, and ATH Móvil says who checks it", phone, async (page) => {
    await open(page, "paymentsPickup");
    const dialog = page.getByRole("dialog");
    if (await dialog.getByRole("radio", { name: "Check" }).count()) throw new Error("every way to pay shows at once");
    await dialog.getByRole("radio", { name: "Not paying now" }).waitFor();
    await dialog.getByRole("radio", { name: "ATH Móvil" }).click();
    await near(dialog, "The app does not verify it.");
    await dialog.getByRole("button", { name: "Other ways to pay" }).click();
    await dialog.getByRole("radio", { name: "Check" }).click();
    await dialog.getByLabel("Reference (optional)").fill("1042");
    await dialog.getByRole("radio", { name: "Pedro Morales" }).click();
    await dialog.getByRole("button", { name: "Hand over Bella" }).click();
    await gone(page);
    await near(page, "Reference 1042");
  });

  await walk("payments: after a pickup saved in part only the pet is handed over", phone, async (page) => {
    await open(page, "paymentsPickupInterrupted");
    await near(page, "Payment and tip saved. Not handed over.");
    await near(page, "Trying again sends only the pickup.");
    await page.getByRole("button", { name: "Retry pickup" }).click();
    const dialog = page.getByRole("dialog");
    await near(dialog, "Pickup by Pedro Morales");
    await dialog.getByRole("button", { name: "Retry pickup" }).click();
    await gone(page);
    await near(page, "Bella handed over.");
    if ((await page.getByText("Payment", { exact: true }).filter({ visible: true }).count()) !== 1) throw new Error("the payment was recorded twice");
  });

  await walk("payments: a pet leaves with money owed only after the amount is said", desktop, async (page) => {
    await open(page, "paymentsPickup");
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: "Not paying now" }).click();
    await dialog.getByRole("radio", { name: "Pedro Morales" }).click();
    await near(dialog, "Still owed after this");
    await dialog.getByRole("button", { name: "Hand over with $55.00 owed" }).click();
    await gone(page);
    await near(page, "$55.00 still owed.");
    await page.getByRole("button", { name: "Take payment" }).waitFor();
  });

  await walk("payments: someone who is not listed needs a name and who authorized it", desktop, async (page) => {
    await open(page, "paymentsPickupSomeoneElse");
    const dialog = page.getByRole("dialog");
    const finish = dialog.getByRole("button", { name: "Hand over Bella" });
    await finish.click();
    await near(dialog, "Write who authorized it.");
    await dialog.getByLabel("Authorized by (required)").fill("Pedro Morales");
    await finish.click();
    await gone(page);
    await near(page, "Carla Nieves");
  });

  await walk("payments: a card number is refused and its last four digits are not", desktop, async (page) => {
    await open(page, "paymentsPickupCardNumber");
    const dialog = page.getByRole("dialog");
    await near(dialog, "This looks like a card number.");
    await dialog.getByRole("radio", { name: "Pedro Morales" }).click();
    const finish = dialog.getByRole("button", { name: "Hand over Bella" });
    await finish.click();
    await page.waitForTimeout(500);
    await near(dialog, "This looks like a card number.");
    await dialog.getByLabel("Reference (optional)").fill("1111");
    await finish.click();
    await gone(page);
    await near(page, "Bella handed over.");
  });

  await walk("payments: the dialog keeps its height while a save tries again", phone, async (page) => {
    await open(page, "paymentsPickupPartSaved");
    const dialog = page.getByRole("dialog");
    const before = await heightOf(dialog);
    await page.evaluate(() => {
      window.heights = [];
      const look = () => {
        // The dialog, and then the picture of it that leaves.
        const one = document.querySelector("dialog.sheet");
        if (one) window.heights.push(one.offsetHeight);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await dialog.getByRole("button", { name: "Retry pickup" }).click();
    await gone(page);
    await page.waitForTimeout(400);
    const during = await page.evaluate(() => window.heights);
    if (during.length < 3 || during.some((height) => Math.abs(height - before) > 2)) throw new Error(`the dialog went from ${before} to ${during}`);
    await near(page, "Bella handed over.");
  });

  await walk("payments: an entry is undone and stays on the visit as undone", desktop, async (page) => {
    await open(page, "paymentsEntry");
    await page.getByRole("dialog").getByRole("button", { name: "Undo this entry" }).click();
    await gone(page);
    await near(page, "Entry of $55.00 undone.");
    await near(page, "Undone by");
  });

  await walk("payments: a refund is recorded and the client owes nothing", desktop, async (page) => {
    await open(page, "paymentsRefund");
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Amount").fill("80");
    await dialog.getByRole("button", { name: "Record $80.00" }).click();
    await near(dialog, "No more than $55.00 can be returned.");
    await dialog.getByLabel("Amount").fill("15");
    await dialog.getByRole("button", { name: "Record $15.00" }).click();
    await gone(page);
    await near(page, "Refund of $15.00 saved.");
    await near(page, "Nothing due");
    if (await page.getByText("Owes $15.00").count()) throw new Error("the client owes the refund again");
  });

  await walk("payments: what is wrong with an amount is in view while it is typed", phone, async (page) => {
    await open(page, "paymentsPickup");
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: "Cash" }).click();
    // The amount opens under the choice first.
    await page.waitForTimeout(500);
    await dialog.getByLabel("Amount").first().focus();
    await page.keyboard.type("9999", { delay: 60 });
    const problem = dialog.locator(".money-problem:not(:empty)").first();
    await problem.waitFor();
    await page.waitForTimeout(700);
    const said = await problem.boundingBox();
    const room = await dialog.locator(".sheet-body").boundingBox();
    if (said.y + said.height > room.y + room.height + 1) throw new Error(`it ends at ${Math.round(said.y + said.height)}px, under the foot at ${Math.round(room.y + room.height)}px`);
    if (!(await dialog.getByLabel("Amount").first().evaluate((field) => field === document.activeElement))) throw new Error("the field lost the keyboard");
    await near(dialog, "Bella's visit owes $55.00. Add anything extra as a tip.");
    const save = dialog.getByRole("button", { name: /^Hand over/ });
    if (await save.isEnabled()) throw new Error("more than is owed can be saved");
    await dialog.getByLabel("Amount").first().fill("55");
    if (!(await save.isEnabled())) throw new Error("the save stays off once the amount is right");
  });

  await walk("payments: what the pickup explains is behind its (i)", phone, async (page) => {
    await open(page, "paymentsPickupFilled");
    if (await page.getByText("Charge the card on your terminal.").isVisible()) throw new Error("the explanation is on the page");
    await page.getByRole("button", { name: "About this pickup" }).click();
    const panel = page.getByRole("dialog", { name: "About this pickup" });
    await near(panel, "Charge the card on your terminal.");
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    await page.getByRole("heading", { name: "Hand over Bella" }).waitFor();
  });

  await walk("payments: Escape closes the pickup and nothing is saved", desktop, async (page) => {
    await open(page, "paymentsPickupFilled");
    await page.keyboard.press("Escape");
    await gone(page);
    await near(page, "Ready since");
    await page.getByRole("button", { name: "Hand over Bella" }).waitFor();
  });

  await walk("payments: nothing is cut or wider than the screen, from 320 px up", { width: 320, height: 700 }, async (page) => {
    for (const scene of [
      "paymentsLongNames",
      "paymentsLongNamesPickup",
      "paymentsPickupPartSaved",
      "paymentsUndone",
      "paymentsRefund",
      "paymentsPickupDone",
      "moneyDay",
      "moneyDayLong",
    ]) {
      await open(page, scene);
      const wide = await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll("dialog, .sheet-body, .card")]
          .filter(
            (element) =>
              element.scrollWidth > element.clientWidth + 1 || (element.matches(".card") && element.scrollHeight > element.clientHeight + 1),
          )
          .map((element) => `${element.tagName}.${element.className}`),
      );
      if (wide.length > 0) throw new Error(`${scene}: ${wide.join(", ")}`);
    }
  });

  await walk("money: Today opens the day's money, which goes back a day and never past today", phone, async (page) => {
    await open(page, "today");
    await page.getByRole("button", { name: "Day's money" }).click();
    await page.getByRole("heading", { level: 1, name: "Day's money" }).waitFor();
    if (await page.getByRole("button", { name: "Next day" }).isEnabled()) throw new Error("it can go to tomorrow");
    await near(page, "No money recorded yet today.");
    await page.getByRole("button", { name: "Previous day" }).click();
    await near(page, "No money was recorded this day.");
    await page.getByRole("button", { name: "Go to today" }).click();
    await near(page, "No money recorded yet today.");
    await page.getByRole("button", { name: "Today", exact: true }).first().click();
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
  });

  await walk("money: cash comes first, with its tips and refunds, and an undone check counts nowhere", desktop, async (page) => {
    await open(page, "moneyDay");
    await near(page, "$179.00");
    const ways = await page.locator("main section.card h2.total span:first-child").allTextContents();
    if (ways.join() !== "Cash,ATH Móvil,Card") throw new Error(`the ways of paying are ${ways}`);
    await near(page, "−$15.00");
    await page.getByRole("button", { name: "Previous day" }).click();
    await near(page, "−$30.00");
  });

  await walk("money: a groomer has no way in, on Today or in More", desktop, async (page) => {
    for (const scene of ["todayOwn", "more"]) {
      await open(page, scene);
      await page.getByRole("heading", { level: 1 }).first().waitFor();
      if (await page.getByRole("button", { name: "Day's money" }).count()) throw new Error(`${scene} opens the day's money`);
    }
  });
}
