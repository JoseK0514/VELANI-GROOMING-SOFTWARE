// The calendar and booking, the way a person uses them.
import { readFileSync } from "node:fs";

const scenes = readFileSync(new URL("../scenes/booking.txt", import.meta.url), "utf8").split("\n").filter(Boolean);

export default async function booking({ walk, open, desktop, phone }) {
  const heading = (page, name) => page.getByRole("heading", { name, exact: true }).first().waitFor({ timeout: 4000 });
  const says = (page, text) => page.getByText(text, { exact: false }).first().waitFor({ timeout: 4000 });

  await walk("calendar: a day shows its visits, and the arrow keys move between days", desktop, async (page) => {
    await open(page, "bookingWeek");
    await page.getByRole("button", { name: /^Friday, December 25/ }).click();
    await heading(page, "Friday, December 25");
    await page.getByRole("button", { name: /^Rocky/ }).waitFor();
    await page.keyboard.press("ArrowLeft");
    await heading(page, "Thursday, December 24");
    const day = await page.evaluate(() => document.activeElement?.getAttribute("data-day"));
    if (day !== "2026-12-24") throw new Error(`the focus is on ${day}`);
  });

  await walk("calendar: the month is one press away, and so is today", desktop, async (page) => {
    await open(page, "bookingWeek");
    await page.getByRole("button", { name: "Month", exact: true }).click();
    await page.getByRole("button", { name: /^Tuesday, December 1/ }).first().waitFor();
    await page.getByRole("button", { name: "Next month" }).click();
    await heading(page, "January 2027");
    await page.getByRole("button", { name: "Go to today" }).click();
    await heading(page, "Thursday, December 24");
  });

  await walk("booking: two pets of one client, each with its own service and time", phone, async (page) => {
    await open(page, "bookingWeek");
    await page.getByRole("button", { name: "New appointment" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Client or pet").fill("canela");
    await dialog.getByRole("button", { name: /^Luis Ortiz/ }).waitFor({ state: "detached" });
    await dialog.getByRole("button", { name: /^Ana Rivera/ }).click();
    await dialog.getByRole("checkbox", { name: "Coco" }).click();
    await dialog.getByRole("checkbox", { name: "Canela" }).click();
    await dialog.getByRole("group", { name: "Services for Coco" }).getByRole("checkbox", { name: /^Full groom/ }).click();
    await dialog.getByRole("group", { name: "Services for Canela" }).getByRole("checkbox", { name: /^Bath and brush/ }).click();
    const book = dialog.getByRole("button", { name: "Book 2 pets" });
    if (!(await book.isDisabled())) throw new Error("it can be booked with no time chosen");
    const times = dialog.getByRole("button", { name: /^1:00 PM/ });
    await times.first().waitFor();
    await dialog.getByRole("button", { name: /^Friday, December 25/ }).click();
    await dialog.locator("[data-times]").nth(0).getByRole("button", { name: /^9:00 AM/ }).first().click();
    await dialog.locator("[data-times]").nth(1).getByRole("button", { name: /^9:30 AM/ }).first().click();
    await book.click();
    await dialog.getByRole("heading", { name: "Appointments booked" }).waitFor();
    await dialog.getByRole("button", { name: "Close" }).click();
    await heading(page, "Friday, December 25");
    await page.getByRole("button", { name: /^Canela/ }).waitFor();
  });

  await walk("booking: only the pet that was refused gets another time", desktop, async (page) => {
    await open(page, "bookingOneRefused");
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Canela is not booked.").waitFor();
    if ((await dialog.locator("[data-times]").count()) !== 1) throw new Error("the pet that is booked still asks for a time");
    await dialog.getByRole("button", { name: /^2:30 PM/ }).first().click();
    await dialog.getByRole("button", { name: "Book", exact: true }).click();
    await dialog.getByRole("heading", { name: "Appointments booked" }).waitFor();
  });

  await walk("booking: a lost answer can be tried again, and the visit is saved once", desktop, async (page) => {
    await open(page, "bookingNoAnswer");
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Not sure Max is booked.").waitFor();
    await dialog.getByRole("button", { name: "Try again" }).click();
    await dialog.getByRole("heading", { name: "Appointment booked" }).waitFor();
  });

  await walk("booking: front desk adds the deposit, and then it is booked for", desktop, async (page) => {
    await open(page, "bookingDeposit");
    const dialog = page.getByRole("dialog");
    const book = dialog.getByRole("button", { name: "Book", exact: true });
    if (!(await book.isDisabled())) throw new Error("it can be booked with no deposit");
    await dialog.getByRole("button", { name: /^Raise/ }).click();
    if (await book.isDisabled()) throw new Error("the deposit does not turn the button on");
  });

  await walk("booking: nothing above the times moves when another day is read", phone, async (page) => {
    await open(page, "bookingTimes");
    const dialog = page.getByRole("dialog");
    const day = dialog.getByRole("button", { name: /^Saturday, December 26/ });
    await day.scrollIntoViewIfNeeded();
    const before = await day.boundingBox();
    await day.click();
    await page.waitForTimeout(300);
    const after = await day.boundingBox();
    if (before.y !== after.y) throw new Error(`the day moved by ${after.y - before.y}px`);
  });

  await walk("visit: move it, then cancel it with a reason", desktop, async (page) => {
    await open(page, "bookingVisit");
    await page.getByRole("button", { name: "Move", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "Move Coco" }).waitFor();
    await dialog.getByRole("button", { name: /^Friday, December 25/ }).click();
    await dialog.getByRole("button", { name: /^2:30 PM/ }).first().click();
    await dialog.getByRole("button", { name: "Move", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await says(page, "Moved.");
    await says(page, "Friday, December 25, 2:30 PM");
    await page.getByRole("button", { name: "Cancel the appointment" }).click();
    const cancel = page.getByRole("dialog").getByRole("button", { name: "Cancel the appointment" });
    if (!(await cancel.isDisabled())) throw new Error("it can be cancelled with no reason");
    await page.getByRole("dialog").getByRole("radio", { name: "Pet is sick" }).click();
    await cancel.click();
    await says(page, "Appointment cancelled.");
    if (await page.getByRole("button", { name: "Move", exact: true }).count()) throw new Error("a cancelled visit still offers a move");
  });

  await walk("visit: another groomer, confirmed, and a no-show", desktop, async (page) => {
    await open(page, "bookingVisit");
    await page.getByRole("button", { name: "Change the groomer" }).click();
    await page.getByRole("dialog").getByRole("radio", { name: "Sonia Rosario" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Change the groomer" }).click();
    await says(page, "Groomer changed.");
    await page.getByRole("button", { name: "Mark as confirmed" }).click();
    await says(page, "Marked as confirmed.");
    await page.getByRole("button", { name: "Mark as no-show" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Mark as no-show" }).click();
    await says(page, "Marked as a no-show.");
  });

  for (const width of [390, 320]) {
    await walk(`booking: nothing is wider than a ${width}px screen`, { width, height: 844 }, async (page) => {
      for (const scene of scenes) {
        await open(page, scene);
        const wide = await page.evaluate(() =>
          [document.documentElement, ...document.querySelectorAll(".sheet-body, .list-scroll")].reduce((most, one) => Math.max(most, one.scrollWidth - one.clientWidth), 0),
        );
        if (wide > 0) throw new Error(`${scene} is ${wide}px wider than the screen`);
      }
    });
  }
}
