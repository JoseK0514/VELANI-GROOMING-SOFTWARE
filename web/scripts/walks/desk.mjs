// The front desk's own work, the way a person does it.
export default async function desk({ walk, open, phone }) {
  await walk("walk-in: with nobody free, a later time today is booked and the pet is not checked in", phone, async (page) => {
    await open(page, "deskNobodyFree");
    const dialog = page.getByRole("dialog");
    await dialog.getByText("No one is free right now").waitFor();
    if (!(await dialog.getByRole("button", { name: "Book", exact: true }).isDisabled())) throw new Error("it can be booked with no time chosen");
    await dialog.getByRole("radio", { name: /^1:00 PM\s*Kiara Vega/ }).click();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await dialog.getByRole("button", { name: /^Book for 2:30 PM$/ }).click();
    await dialog.getByRole("heading", { name: "Appointment booked" }).waitFor();
    if ((await dialog.getByText("checked in").count()) > 0) throw new Error("it says the pet was checked in");
  });

  await walk("walk-in: on a full day, another day keeps the client, the pet and the service", phone, async (page) => {
    await open(page, "deskDayFull");
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Choose another day" }).click();
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-part") === "day");
    if ((await dialog.getByRole("checkbox", { name: /^Full groom/ }).getAttribute("aria-checked")) !== "true") throw new Error("the service was lost");
    await dialog.getByRole("button", { name: /^9:30 AM/ }).first().click();
    await dialog.getByRole("button", { name: "Book", exact: true }).click();
    await dialog.getByRole("heading", { name: "Appointment booked" }).waitFor();
    await dialog.getByText("Friday, December 25").waitFor();
  });
}
