// The services and the price of a visit, a lower price, and a ready pet that goes back, walked in the scenes.

const near = async (page, text) => page.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 4000 });
const gone = async (page) => page.getByRole("dialog").waitFor({ state: "detached", timeout: 4000 });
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
      await isOff(accept, "an empty discount can be saved");
      await dialog.getByRole("button", { name: "Percent" }).click();
      await dialog.getByLabel("Take off").fill("10");
      await isOff(accept, "a discount without a reason can be saved");
      await dialog.getByLabel("Reason").fill("Tenth visit");
      await dialog.getByRole("button", { name: "Accept $49.50" }).click();
      await gone(page);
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
      await dialog.getByRole("button", { name: "Lower to $60.00" }).click();
      await gone(page);
      await page.getByRole("button", { name: "Give back $10.00" }).click();
      await page.getByRole("dialog").getByLabel("Amount").waitFor();
      const amount = await page.getByRole("dialog").getByLabel("Amount").inputValue();
      if (amount !== "10.00") throw new Error(`the refund starts at ${amount}`);
    });
  }

  await walk("visit: front desk cannot make a booked visit cheaper", desktop, async (page) => {
    await open(page, "visitPriceNeedsOwner");
    const dialog = page.getByRole("dialog");
    await near(dialog, "An owner has to accept this");
    await isOff(dialog.getByRole("button", { name: "Accept $30.00" }), "the button is on");
    if (await dialog.getByRole("button", { name: "Give a discount" }).count()) throw new Error("front desk is offered a discount");
    await dialog.getByRole("checkbox", { name: /Full groom/ }).click();
    await dialog.getByRole("button", { name: "Accept $75.00" }).waitFor();
  });

  await walk("visit: a ready pet goes back to grooming with a reason", phone, async (page) => {
    await open(page, "visitReady");
    await page.getByRole("button", { name: "Return to grooming" }).click();
    const dialog = page.getByRole("dialog");
    const back = dialog.getByRole("button", { name: "Return to grooming" });
    await isOff(back, "the button is on with no reason");
    await dialog.getByRole("radio", { name: "Needs more work" }).click();
    await back.click();
    await near(dialog, "Bella is back in grooming");
    await gone(page);
    await page.getByRole("button", { name: "Mark ready" }).waitFor();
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
