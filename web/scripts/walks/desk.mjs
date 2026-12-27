// The front desk's own work, the way a person does it.
export default async function desk({ walk, open, desktop, phone }) {
  /** Opens the options of a pet or a part of the page, and takes one. */
  const option = async (page, name, title) => {
    await page.getByRole("button", { name: `Options for ${name}` }).click();
    await page.getByRole("menuitem", { name: title, exact: true }).click();
  };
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

  await walk("visit: an appointment for another day moves to today, and then the pet can be checked in", desktop, async (page) => {
    await open(page, "deskOtherDay");
    const checkIn = page.getByRole("button", { name: "Check in", exact: true });
    await page.getByText("Only an appointment for today can be checked in.").waitFor();
    if ((await checkIn.count()) > 0) throw new Error("it offers to check in on another day");
    await option(page, "the appointment", "Move");
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /^Thursday, December 24/ }).click();
    await dialog.getByRole("button", { name: /^2:30 PM/ }).first().click();
    await dialog.getByRole("button", { name: "Move", exact: true }).click();
    await checkIn.waitFor();
    if ((await page.getByText("Only an appointment for today can be checked in.").count()) > 0) throw new Error("it still says it is not for today");
  });

  await walk("changes to review: from More, a change is opened, compared with its visit and marked as reviewed", phone, async (page) => {
    await open(page, "deskMore");
    await page.getByRole("button", { name: "Changes to review 4" }).click();
    await page.getByRole("button", { name: /^Nala's check-in was not applied/ }).click();
    const sheet = page.getByRole("dialog", { name: /^Nala's check-in was not applied/ });
    await sheet.getByRole("button", { name: "Open the visit" }).click();
    await page.getByRole("heading", { name: "Nala" }).waitFor();
    await page.getByRole("button", { name: "Changes to review" }).click();
    await page.getByRole("button", { name: /^Nala's check-in was not applied/ }).click();
    await sheet.getByLabel("Review note (optional)").fill("She came later");
    await sheet.getByRole("button", { name: "Mark as reviewed" }).click();
    await sheet.getByText("Marked as reviewed").first().waitFor();
    await sheet.waitFor({ state: "detached" });
    await page.getByRole("button", { name: /^Nala's check-in was not applied/ }).waitFor({ state: "detached" });
    await page.getByRole("button", { name: "More", exact: true }).first().click();
    await page.getByRole("button", { name: "Changes to review 3" }).waitFor();
  });

  await walk("changes to review: a count that failed asks to check, and coming back counts again", desktop, async (page) => {
    await open(page, "deskMoreUnread");
    await page.getByRole("button", { name: "Changes to review Check changes" }).waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.getByRole("button", { name: "Changes to review 4" }).waitFor();
  });

  await walk("changes to review: Today leads to them on a day with no visits", desktop, async (page) => {
    await open(page, "deskReviewOnToday");
    await page.getByRole("button", { name: /^Changes to review/ }).click();
    await page.getByRole("heading", { name: "Changes to review", level: 1 }).waitFor();
    await page.getByRole("button", { name: "Today" }).first().click();
    await page.getByRole("heading", { name: "No appointments today" }).waitFor();
  });

  await walk("help, privacy and terms: opened beside the sign-in, in both languages, and one leads to the other", phone, async (page) => {
    await open(page, "signIn");
    const opened = page.waitForEvent("popup");
    await page.getByRole("link", { name: "Privacy" }).click();
    const reader = await opened;
    await reader.getByRole("heading", { name: "Privacy", level: 1 }).waitFor();
    await reader.getByText("This is a draft. A lawyer has yet to review it.").waitFor();
    await reader.getByRole("link", { name: "Español" }).click();
    await reader.getByRole("heading", { name: "Privacidad", level: 1 }).waitFor();
    await reader.getByRole("link", { name: "Ayuda" }).click();
    await reader.getByRole("heading", { name: "Ayuda", level: 1 }).waitFor();
    if ((await reader.getByRole("link", { name: "help@velanigroom.com" }).getAttribute("href")) !== "mailto:help@velanigroom.com") throw new Error("the address does not open an email");
    if ((await page.getByLabel("Email").inputValue()) !== "kiara@patitas.example") throw new Error("the email that was typed is gone");
  });

  await walk("deleting an account: its section opens by its own address, in both languages, and from Privacy", phone, async (page) => {
    const inSight = async (title) => {
      const head = page.getByRole("heading", { name: title, level: 2 });
      await head.waitFor();
      await page.waitForTimeout(300);
      const { y } = await head.boundingBox();
      if (y < 0 || y > 200) throw new Error(`"${title}" is at ${y}, not at the top of the screen`);
    };
    const { origin } = new URL(process.argv[2]);
    await page.goto(`${origin}/help?lang=en#delete-account`);
    await inSight("Delete your account");
    await page.goto("about:blank");
    await page.goto(`${origin}/help?lang=es#delete-account`);
    await inSight("Eliminar su cuenta");
    await page.goto(`${origin}/privacy?lang=es`);
    await page.getByRole("link", { name: "Cómo eliminar su cuenta" }).click();
    await inSight("Eliminar su cuenta");
  });
}
