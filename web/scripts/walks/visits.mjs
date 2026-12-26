// The services and the price of a visit, a lower price, and a ready pet that goes back, walked in the scenes.

const near = async (page, text) => page.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 4000 });
const gone = async (page) => page.getByRole("dialog").waitFor({ state: "detached", timeout: 4000 });
/** The scenes of Today keep showing Today. The bar says where the person was led. */
const ledTo = async (page, place) =>
  page.waitForFunction((place) => [...document.querySelectorAll("nav button")].some((one) => one.textContent === place && one.getAttribute("aria-current")), place, { timeout: 4000 });
const isOff = async (button, why) => {
  if (!(await button.isDisabled())) throw new Error(why);
};

export default async function visits({ walk, open, desktop, phone }) {
  for (const [size, viewport] of [
    ["desktop", desktop],
    ["phone", phone],
  ]) {
    await walk(`${size}: a service and a discount join the price in one sheet`, viewport, async (page) => {
      await open(page, "visit");
      await page.getByRole("button", { name: "Confirm price" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Change the services" }).click();
      await dialog.getByRole("checkbox", { name: /Nail trim/ }).click();
      await dialog.getByRole("button", { name: "Accept $55.00" }).waitFor();
      await dialog.getByRole("button", { name: "Done choosing" }).click();
      await dialog.getByRole("button", { name: "Give a discount" }).click();
      const accept = dialog.getByRole("button", { name: /^Accept/ });
      await accept.click();
      await near(dialog, "Write how much.");
      await dialog.getByRole("button", { name: "Percent" }).click();
      await dialog.getByLabel("Take off").fill("10");
      await accept.click();
      await near(dialog, "Write why it costs less.");
      await dialog.getByLabel("Reason").fill("Tenth visit");
      await dialog.getByRole("button", { name: "Accept $49.50" }).click();
      // Nobody is chosen for the client, so the button asks and saves nothing.
      await near(dialog, "Choose who accepts the price.");
      await dialog.getByRole("radio", { name: "Carlos Santiago" }).click();
      await near(dialog, "Choose how Carlos Santiago accepts.");
      await dialog.getByRole("radio", { name: "By phone" }).click();
      await near(dialog, "Carlos Santiago accepts $49.50 by phone.");
      await dialog.getByRole("button", { name: "Accept $49.50" }).click();
      await gone(page);
      await near(page, "Carlos Santiago, by phone");
      await near(page, "$49.50");
      await near(page, "Nail trim");
    });

    await walk(`${size}: the owner lowers a paid price and gives the difference back`, viewport, async (page) => {
      await open(page, "visitLowerPrice");
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Take off").fill("80");
      await near(dialog, "The most you can take off is $70.00.");
      await dialog.getByLabel("Take off").fill("10");
      await dialog.getByLabel("Reason").fill("Waited too long");
      await near(dialog, "To give back");
      await dialog.getByRole("radio", { name: "In person" }).click();
      await dialog.getByRole("button", { name: "Lower to $60.00" }).click();
      await gone(page);
      await page.getByRole("button", { name: "Give back $10.00" }).click();
      await page.getByRole("dialog").getByLabel("Amount").waitFor();
      const amount = await page.getByRole("dialog").getByLabel("Amount").inputValue();
      if (amount !== "10.00") throw new Error(`the refund starts at ${amount}`);
    });
  }

  for (const [size, viewport] of [
    ["desktop", desktop],
    ["phone", phone],
  ]) {
    await walk(`${size}: a price whose answer was lost is checked, never called unsaved, and found`, viewport, async (page) => {
      await open(page, "visitLosesAnswer");
      await page.getByRole("button", { name: "Confirm price" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("textbox", { name: /Full groom/ }).fill("52.50");
      await dialog.getByRole("radio", { name: "María Santiago" }).click();
      await dialog.getByRole("radio", { name: "In person" }).click();
      await dialog.getByRole("button", { name: "Accept $52.50" }).click();
      await near(dialog, "Price not confirmed.");
      if (await page.getByText("Price not saved.").count()) throw new Error("a lost answer is called unsaved");
      // Closing the dialog keeps the question on the visit.
      await dialog.getByRole("button", { name: "Close" }).click();
      await gone(page);
      await near(page, "Price not confirmed.");
      await page.getByRole("button", { name: "Send it again" }).waitFor();
      await page.getByRole("button", { name: "Check price" }).click();
      await near(page, "Price accepted");
      await near(page, "$52.50");
      await near(page, "María Santiago, in person");
      await page.getByText("Price not confirmed.").waitFor({ state: "detached", timeout: 4000 });
    });

    await walk(`${size}: the price being agreed is still there after another visit was opened`, viewport, async (page) => {
      await open(page, "visitUnsigned");
      await page.getByRole("button", { name: "Confirm price" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("textbox", { name: /Full groom/ }).fill("51.25");
      await dialog.getByRole("checkbox", { name: /Matting/ }).click();
      await dialog.getByRole("radio", { name: "Carlos Santiago" }).click();
      await dialog.getByRole("button", { name: "Close" }).click();
      await gone(page);
      // The agreement is signed on the client's page.
      await page.getByRole("button", { name: "Grooming agreement" }).click();
      await page.getByRole("navigation").getByRole("button", { name: "Today" }).click();
      await page.getByRole("button", { name: /^Max/ }).click();
      await page.getByRole("button", { name: "Confirm price" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Accept $66.25" }).waitFor();
      if (!(await page.getByRole("dialog").getByRole("radio", { name: "Carlos Santiago" }).isChecked())) throw new Error("who accepts was forgotten");
    });

    await walk(`${size}: a pet is found among the visits of the day, and one that is not leads to Clients`, viewport, async (page) => {
      await open(page, "todayTwoLunas");
      const lunas = page.getByRole("button", { name: /^Luna/ });
      if ((await lunas.count()) !== 2) throw new Error("both Lunas should show");
      await page.getByRole("button", { name: /^Luna Shih tzu[\s\S]*Javier Rivera/ }).waitFor();
      await page.getByRole("button", { name: /^Luna Pastor alemán[\s\S]*Marta Peña[\s\S]*Heart condition[\s\S]*Seizures/ }).waitFor();
      const search = page.getByRole("searchbox");
      await search.fill("luna pena");
      await page.getByRole("button", { name: /^Luna Shih tzu/ }).waitFor({ state: "detached", timeout: 4000 });
      await search.fill("canela");
      await near(page, "“canela” is not on today");
      await page.getByRole("button", { name: "Look in Clients" }).click();
      await ledTo(page, "Clients");
    });
  }

  await walk("visit: front desk cannot make a booked visit cheaper", desktop, async (page) => {
    await open(page, "visitPriceNeedsOwner");
    const dialog = page.getByRole("dialog");
    await near(dialog, "An owner has to accept this");
    await near(dialog, "Sonia Rosario can open this visit on their phone or on a shared device.");
    await near(dialog, "Tell them: Bath and brush, total $30.00.");
    await isOff(dialog.getByRole("button", { name: "Accept $30.00" }), "the button is on");
    if (await dialog.getByRole("button", { name: "Give a discount" }).count()) throw new Error("front desk is offered a discount");
    await dialog.getByRole("checkbox", { name: /Full groom/ }).click();
    await dialog.getByRole("button", { name: "Accept $75.00" }).waitFor();
  });

  await walk("visit: a ready pet goes back to grooming with a reason", phone, async (page) => {
    await open(page, "visitReady");
    await page.getByRole("button", { name: "Options for Bella" }).click();
    await page.getByRole("menuitem", { name: "Return to grooming" }).click();
    const dialog = page.getByRole("dialog");
    const back = dialog.getByRole("button", { name: "Return to grooming" });
    await isOff(back, "the button is on with no reason");
    await dialog.getByRole("radio", { name: "Needs more work" }).click();
    await back.click();
    await near(dialog, "Bella is back in grooming");
    await gone(page);
    await page.getByRole("button", { name: "Mark ready" }).waitFor();
  });

  await walk("visit: the options of a contact and of the pet work with the keyboard alone", desktop, async (page) => {
    await open(page, "visit");
    // The focus goes in as soon as the browser says that the menu is open.
    const inMenu = () => page.waitForFunction(() => document.activeElement?.role === "menuitem", undefined, { timeout: 4000 });
    const pet = page.getByRole("button", { name: "Options for Max" });
    if (await page.getByRole("menu").count()) throw new Error("a menu is open before it is asked for");
    await pet.focus();
    await page.keyboard.press("Enter");
    // The browser says that a menu opened a moment after it shows, and only then does the focus move into it.
    const inMenu = () => page.waitForFunction(() => document.activeElement?.getAttribute("role") === "menuitem");
    await inMenu();
    const focused = () => page.evaluate(() => document.activeElement?.textContent);
    await inMenu();
    if ((await focused()) !== "Undo check-in") throw new Error(`the menu starts at ${await focused()}`);
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "detached", timeout: 4000 }).catch(() => {});
    if (await page.getByRole("menuitem").count()) throw new Error("Escape left the menu open");
    if (!(await pet.evaluate((one) => one === document.activeElement))) throw new Error("the focus did not come back");
    const person = page.getByRole("button", { name: "Options for María Santiago" });
    await person.focus();
    await page.keyboard.press("Enter");
    await inMenu();
    const names = await page.getByRole("menuitem").allTextContents();
    if (names.join() !== "Call (787) 555-0142,Send a text message,Edit") throw new Error(`the menu has ${names}`);
    if (!/^tel:/.test(await page.getByRole("menuitem", { name: /^Call / }).getAttribute("href"))) throw new Error("Call has no number");
    if (!/^sms:/.test(await page.getByRole("menuitem", { name: "Send a text message" }).getAttribute("href"))) throw new Error("Message has no number");
    await page.keyboard.press("ArrowUp");
    if ((await focused()) !== "Edit") throw new Error("the arrows do not go around");
    await page.keyboard.press("Enter");
    await ledTo(page, "Clients");
  });

  await walk("visit: the services of an appointment change before the pet arrives", desktop, async (page) => {
    await open(page, "bookingChangeServices");
    const dialog = page.getByRole("dialog");
    const save = dialog.getByRole("button", { name: "Change the services" });
    await isOff(save, "the button is on with nothing changed");
    await dialog.getByRole("checkbox", { name: /Nail trim/ }).click();
    await near(dialog, "Estimate");
    await save.click();
    await gone(page);
    await near(page, "Services changed.");
  });
}
