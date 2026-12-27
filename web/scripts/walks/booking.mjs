// The calendar and booking, the way a person uses them.
import { readFileSync } from "node:fs";

const scenes = readFileSync(new URL("../scenes/booking.txt", import.meta.url), "utf8").split("\n").filter(Boolean);

export default async function booking({ walk, open, desktop, phone }) {
  /** Opens the options of a pet or a part of the page, and takes one. */
  const option = async (page, name, title) => {
    await page.getByRole("button", { name: `Options for ${name}` }).click();
    await page.getByRole("menuitem", { name: title, exact: true }).click();
  };
  const heading = (page, name) => page.getByRole("heading", { name, exact: true }).first().waitFor({ timeout: 4000 });
  const says = (page, text) => page.getByText(text, { exact: false }).first().waitFor({ timeout: 4000 });

  await walk("calendar: a day shows its visits, and the arrow keys move between days", desktop, async (page) => {
    await open(page, "bookingWeek");
    await page.getByRole("button", { name: /^Friday, December 25/ }).click();
    await heading(page, "Friday, December 25");
    await page.getByRole("button", { name: /^Rocky/ }).waitFor();
    await page.keyboard.press("ArrowLeft");
    await heading(page, "Thursday, December 24");
    // The focus follows on the next frame.
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-day") === "2026-12-24");
  });

  await walk("calendar: choosing the month moves neither button", { width: 390, height: 844 }, async (page) => {
    await open(page, "bookingWeek");
    await page.goto(page.url().replace("lang=en", "lang=es"), { waitUntil: "networkidle" });
    const places = () => page.locator(".segments button").evaluateAll((all) => all.map((one) => [one.getBoundingClientRect().x, one.getBoundingClientRect().width]).join());
    const before = await places();
    await page.getByRole("button", { name: "Mes", exact: true }).click();
    await page.waitForTimeout(300);
    if ((await places()) !== before) throw new Error(`the buttons moved from ${before} to ${await places()}`);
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

  await walk("booking: what a client owes is said, opens in another tab, and stops nothing", desktop, async (page) => {
    for (const scene of ["bookingOwes", "bookingWalkInOwes"]) {
      await open(page, scene);
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("heading", { name: "Owes $45.00" }).waitFor();
      const visit = dialog.getByRole("link", { name: /^Lola\s*\$15\.00/ });
      if ((await visit.getAttribute("target")) !== "_blank") throw new Error("the visit would take the booking's place");
      if ((await visit.getAttribute("href")) !== "/clients/scene-santiago/visits/scene-v3") throw new Error(`the visit's address is ${await visit.getAttribute("href")}`);
      if (await dialog.locator(".action-bar .primary").isDisabled()) throw new Error("booking is stopped");
    }
  });

  await walk("booking: only the pet that was refused gets another time", desktop, async (page) => {
    await open(page, "bookingOneRefused");
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Canela needs a new time.").waitFor();
    if ((await dialog.locator("[data-times]").count()) !== 1) throw new Error("the pet that is booked still asks for a time");
    const standing = dialog.locator('[data-part="standing"]');
    await standing.getByText("Coco is booked").waitFor();
    await standing.getByText("Canela is not booked yet").waitFor();
    // The refusal leads to Canela's times, for a mouse and for a keyboard.
    await dialog.getByRole("button", { name: "Choose a time" }).click();
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-times") === "scene-pet-canela");
    await dialog.getByRole("button", { name: /^2:30 PM/ }).first().click();
    await dialog.getByRole("button", { name: "Book Canela", exact: true }).click();
    await dialog.getByRole("heading", { name: "Appointments booked" }).waitFor();
  });

  await walk("booking: after a refusal, what is booked and what is left show together on a phone", phone, async (page) => {
    await open(page, "bookingOneRefused");
    await page.waitForTimeout(700);
    const dialog = page.getByRole("dialog");
    const foot = (await dialog.locator(".action-bar").boundingBox()).y;
    for (const words of ["Coco is booked", "Canela is not booked yet"]) {
      const place = await dialog.getByText(words).boundingBox();
      if (place.y < 0 || place.y + place.height > foot) throw new Error(`"${words}" is out of sight`);
    }
  });

  await walk("booking: two pets booked from the end of a long page open at the title, with both in sight", phone, async (page) => {
    await open(page, "bookingPets");
    const dialog = page.getByRole("dialog");
    await dialog.locator(".sheet-body").evaluate((body) => body.scrollTo(0, body.scrollHeight));
    await dialog.getByRole("button", { name: "Book 2 pets" }).click();
    await dialog.getByRole("heading", { name: "Appointments booked" }).waitFor();
    await page.waitForTimeout(500);
    const foot = (await dialog.locator(".action-bar").boundingBox()).y;
    for (const name of ["Appointments booked", "Coco", "Canela"]) {
      const place = await dialog.getByRole("heading", { name, exact: true }).boundingBox();
      if (place.y < 0 || place.y + place.height > foot) throw new Error(`"${name}" is out of sight`);
    }
  });

  await walk("next visit: from a completed visit to a date in six weeks", phone, async (page) => {
    await open(page, "bookingNextRow");
    await page.getByRole("button", { name: "Book next visit" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "Next visit" }).waitFor();
    const book = dialog.getByRole("button", { name: "Book", exact: true });
    await dialog.getByRole("radio", { name: /^Thursday, February 4/ }).waitFor();
    if (!(await book.isDisabled())) throw new Error("it can be booked with no date chosen");
    await dialog.getByRole("button", { name: "8 weeks" }).click();
    await dialog.getByRole("radio", { name: /^Thursday, February 18/ }).click();
    await option(page, "the date", "Other times that day");
    await dialog.getByRole("button", { name: /^2:30 PM/ }).first().click();
    await dialog.getByRole("radio", { name: /^Thursday, February 18.*2:30 PM with Kiara Vega/ }).waitFor();
    await book.click();
    await dialog.getByRole("heading", { name: "Appointment booked" }).waitFor();
    await dialog.getByRole("button", { name: "Close" }).click();
    await says(page, "Thursday, February 18, 2:30 PM with Kiara Vega");
  });

  await walk("next visit: the weeks and all three dates are in view when it opens, and still when it can be booked", phone, async (page) => {
    const dialog = page.getByRole("dialog");
    const inView = async (control, name) => {
      const box = await control.boundingBox();
      const foot = (await dialog.locator(".action-bar").boundingBox()).y;
      if (!box || box.y < 0 || box.y + box.height > foot) throw new Error(`${name} is out of sight: ${JSON.stringify(box)} over ${foot}`);
    };
    for (const scene of ["bookingNext", "bookingNextTwo", "bookingNextChanged"]) {
      await open(page, scene);
      await dialog.getByRole("radio").nth(2).waitFor();
      await inView(dialog.getByRole("group", { name: "Weeks after the last visit" }), `the weeks of ${scene}`);
      for (const at of [0, 1, 2]) await inView(dialog.getByRole("radio").nth(at), `date ${at + 1} of ${scene}`);
      await dialog.getByRole("radio").nth(2).click();
      const book = dialog.locator(".action-bar").getByRole("button");
      if (await book.isDisabled()) throw new Error("a date does not turn the button on");
      await inView(dialog.getByRole("radio", { checked: true }), `the chosen date of ${scene}`);
      const heads = await dialog.locator(".sheet-body h2, .sheet-body h3").allTextContents();
      if (heads.indexOf("Day") > heads.findIndex((head) => head.startsWith("Services"))) throw new Error(`the headings are ${heads.join()}`);
    }
    // What is not as it was last time is said once, where the dates are.
    for (const words of ["Kiara Vega no longer works here.", "Full groom was $45.00 to $60.00", "The salon no longer offers Nail trim."]) {
      if ((await dialog.getByText(words).count()) !== 1) throw new Error(`"${words}" is not said once`);
      await inView(dialog.locator('[data-part="day"]').getByText(words), words);
    }
    await open(page, "bookingPets");
    const heads = await dialog.locator(".sheet-body h2, .sheet-body h3").allTextContents();
    if (heads.indexOf("Day") < heads.findIndex((head) => head.startsWith("Services"))) throw new Error(`a new appointment has ${heads.join()}`);
  });

  await walk("next visit: leaving books nothing, and what was left is offered and not used", desktop, async (page) => {
    await open(page, "bookingNextRow");
    const dialog = page.getByRole("dialog");
    await page.getByRole("button", { name: "Book next visit" }).click();
    await dialog.getByRole("radio", { name: /^Friday, February 5/ }).click();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Book next visit" }).click();
    await dialog.getByText("You left an appointment for Max unfinished.").waitFor();
    if (!(await dialog.getByRole("button", { name: "Book", exact: true }).isDisabled())) throw new Error("what was left is used without asking");
    await dialog.getByRole("button", { name: "Continue with it" }).click();
    await dialog.getByRole("button", { name: /^Friday, February 5/, pressed: true }).waitFor();
    await dialog.getByRole("button", { name: "Book", exact: true }).click();
    await dialog.getByRole("heading", { name: "Appointment booked" }).waitFor();
  });

  await walk("next visit: two pets come back together", phone, async (page) => {
    await open(page, "bookingNextTwo");
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: /^Friday, January 22.*Coco: .*Sonia Rosario.*Canela: .*Kiara Vega/, checked: true }).waitFor();
    await dialog.getByRole("button", { name: "Book 2 pets" }).click();
    await dialog.getByRole("heading", { name: "Appointments booked" }).waitFor();
  });

  await walk("next visit: nobody has room with the last groomer, and another one does", desktop, async (page) => {
    await open(page, "bookingNextNoDates");
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Kiara Vega has no open time from").waitFor();
    await page.getByRole("dialog").getByRole("button", { name: "Any groomer", exact: true }).click();
    await dialog.getByRole("radio", { name: /Sonia Rosario/ }).first().waitFor();
  });

  await walk("booking: earlier visits that could not be checked can be checked again", desktop, async (page) => {
    await open(page, "bookingBalanceUnread");
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Couldn't check earlier visits").waitFor();
    await dialog.getByRole("button", { name: "Try again" }).click();
    await dialog.getByText("Couldn't check earlier visits").waitFor();
  });

  await walk("booking: a lost answer can be tried again, and the visit is saved once", desktop, async (page) => {
    await open(page, "bookingNoAnswer");
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Could not confirm that Max is booked.").waitFor();
    await dialog.getByRole("button", { name: "Retry booking" }).click();
    await dialog.getByRole("heading", { name: "Appointment booked" }).waitFor();
  });

  await walk("booking: front desk adds the deposit, and then it is booked for", desktop, async (page) => {
    await open(page, "bookingDeposit");
    const dialog = page.getByRole("dialog");
    const book = dialog.getByRole("button", { name: "Book", exact: true });
    // Until there is a deposit the button leads to it, and books nothing.
    await dialog.getByRole("button", { name: "Add a deposit", exact: true }).click();
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-times") === "deposit");
    if ((await book.count()) > 0) throw new Error("it can be booked with no deposit");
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

  // Every frame counts, so a part that jumps and comes back is found too.
  const still = async (control, footer, name, act) => {
    await control.scrollIntoViewIfNeeded();
    await control.page().waitForTimeout(400);
    const [one, two] = [await control.elementHandle(), await footer.elementHandle()];
    const drift = control.page().evaluate(async ([one, two]) => {
      const first = [one, two].map((element) => element.getBoundingClientRect().top);
      let most = [0, 0];
      const start = performance.now();
      while (performance.now() - start < 900) {
        await new Promise(requestAnimationFrame);
        most = [one, two].map((element, index) => Math.max(most[index], Math.abs(element.getBoundingClientRect().top - first[index])));
      }
      return most;
    }, [one, two]);
    await act();
    const [own, bottom] = await drift;
    if (own > 1) throw new Error(`${name} moved by ${own}px under the finger`);
    if (bottom > 1) throw new Error(`the button at the bottom moved by ${bottom}px with ${name}`);
  };

  await walk("booking: what is pressed and the button at the bottom stay put while the form changes", { width: 390, height: 700 }, async (page) => {
    await open(page, "bookingTimes");
    const dialog = page.getByRole("dialog");
    const book = dialog.locator(".action-bar");
    const press = async (control, name) => still(control, book, name, () => control.click());
    await press(dialog.getByRole("button", { name: /^Saturday, December 26/ }), "a day");
    await press(dialog.getByRole("button", { name: /^Friday, December 25/ }), "another day");
    await press(dialog.getByRole("button", { name: /^2:30 PM/ }).last(), "a time");
    await press(dialog.getByRole("button", { name: "Next week" }), "the next week");
    await press(dialog.getByRole("checkbox", { name: /^Nail trim/ }).first(), "one more service");
    await press(dialog.getByRole("checkbox", { name: /^Nail trim/ }).first(), "one service less");
    await press(dialog.getByRole("checkbox", { name: /^Full groom/ }).first(), "the last service");
    await open(page, "bookingPets");
    await press(dialog.getByRole("checkbox", { name: /^Canela/ }), "one pet less");
    await press(dialog.getByRole("checkbox", { name: /^Canela/ }), "one pet more");
    await open(page, "bookingNext");
    await press(dialog.getByRole("radio", { name: /^Friday, February 5/ }), "a date");
    await press(dialog.getByRole("button", { name: "8 weeks" }), "other weeks");
    // The services stand under the dates, which are looked for again each time.
    const service = (name) => dialog.getByRole("checkbox", { name });
    // The link is gone once it is pressed, so the row over it is what has to stay.
    const others = dialog.getByRole("button", { name: "Other services" });
    await others.scrollIntoViewIfNeeded();
    await still(service(/^Full groom/), book, "the other services", () => others.click());
    await press(service(/^Nail trim/), "one more service of the next visit");
    await press(service(/^Nail trim/), "one service less of the next visit");
    await press(service(/^Full groom/), "the last service of the next visit");
    await dialog.getByText("Choose the services to see the dates.").waitFor();
    await press(service(/^Full groom/), "the first service of the next visit");
    await press(service(/^Same as last time/), "letting go of the last visit");
    await press(service(/^Same as last time/), "the last visit again");
    await dialog.getByRole("radio").nth(2).waitFor();
    for (const scene of ["bookingNextTimes", "bookingNextNoDates", "bookingNextTwo", "bookingNextOffline"]) {
      await open(page, scene);
      await press(service(/^Full groom/).first(), `the service of ${scene}`);
      await press(service(/^Full groom/).first(), `the service of ${scene} again`);
    }
    await open(page, "bookingNext");
    // The menu closes under the finger, so its button is what has to stay.
    await still(dialog.getByRole("button", { name: "Options for the date" }), book, "any groomer", () => option(page, "the date", "Any groomer"));
  });

  await walk("visit: marking it as confirmed moves nothing until the answer comes", phone, async (page) => {
    await open(page, "bookingConfirming");
    const waiting = await page.locator(".change-row").boundingBox();
    if (!(await page.getByRole("button", { name: "Options for the appointment" }).isDisabled())) throw new Error("another change can start while this one is saved");
    await open(page, "bookingVisit");
    const ready = await page.locator(".change-row").boundingBox();
    if (waiting.y !== ready.y || waiting.height !== ready.height) throw new Error("the row moved");
  });

  await walk("visit: what else can be done waits behind one button, and what cannot be undone comes last", phone, async (page) => {
    await open(page, "bookingVisit");
    const button = page.getByRole("button", { name: "Options for the appointment" });
    const size = await button.boundingBox();
    if (size.width < 44 || size.height < 44) throw new Error(`the button is ${size.width} by ${size.height}`);
    // Where the menu is in the first frame a person can see, which is where it has to stay.
    const first = await button.evaluate((one) => new Promise((done) => {
      one.click();
      requestAnimationFrame(() => done(document.getElementById(one.getAttribute("popovertarget")).getBoundingClientRect().toJSON()));
    }));
    const items = await page.getByRole("menuitem").evaluateAll((all) => all.map((one) => [one.textContent, one.className]));
    const last = items.slice(-2).map(([title]) => title).join();
    if (items.length !== 6 || last !== "Cancel the appointment,Mark as no-show") throw new Error(`the options are ${JSON.stringify(items)}`);
    if (items.some(([, name], index) => (name === "destructive") !== (index > 3))) throw new Error("what cannot be undone looks like the rest");
    const menu = await page.getByRole("menu").boundingBox();
    if (Math.abs(first.x - menu.x) > 1 || Math.abs(first.y - menu.y) > 6) throw new Error(`the options opened at ${first.x}, ${first.y} and then went to ${menu.x}, ${menu.y}`);
    if (menu.x < 0 || menu.x + menu.width > 390 || menu.y < 0 || menu.y + menu.height > 844) throw new Error("the options do not fit the screen");
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Options for the appointment");
  });

  for (const width of [390, 320]) {
    await walk(`booking and clients: a phone number stays on one line on a ${width}px screen`, { width, height: 844 }, async (page) => {
      for (const scene of ["bookingFind", "bookingPets", "bookingLongNames", "clients", "clientsClient", "clientsLongNames", "clientsNewSamePhone"]) {
        await open(page, scene);
        const broken = await page.evaluate(() => {
          const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          while (texts.nextNode()) {
            const found = /\(\d{3}\)\s\d{3}.\d{4}/.exec(texts.currentNode.data);
            if (!found) continue;
            const range = document.createRange();
            range.setStart(texts.currentNode, found.index);
            range.setEnd(texts.currentNode, found.index + found[0].length);
            if (new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size > 1) return found[0];
          }
        });
        if (broken) throw new Error(`${scene} breaks ${broken}`);
      }
    });
  }

  await walk("visit: move it, then cancel it with a reason", desktop, async (page) => {
    await open(page, "bookingVisit");
    await option(page, "the appointment", "Move");
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "Move Coco" }).waitFor();
    await dialog.getByRole("button", { name: /^Friday, December 25/ }).click();
    await dialog.getByRole("button", { name: /^2:30 PM/ }).first().click();
    await dialog.getByRole("button", { name: "Move", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await says(page, "Moved.");
    await says(page, "Friday, December 25, 2:30 PM");
    await option(page, "the appointment", "Cancel the appointment");
    const cancel = page.getByRole("dialog").getByRole("button", { name: "Cancel the appointment" });
    if (!(await cancel.isDisabled())) throw new Error("it can be cancelled with no reason");
    await page.getByRole("dialog").getByRole("radio", { name: "Pet is sick" }).click();
    await cancel.click();
    await says(page, "Appointment cancelled.");
    await page.getByRole("button", { name: "Options for the appointment" }).waitFor({ state: "detached", timeout: 2000 });
  });

  await walk("visit: another groomer, confirmed, and a no-show", desktop, async (page) => {
    await open(page, "bookingVisit");
    await option(page, "the appointment", "Change the groomer");
    await page.getByRole("dialog").getByRole("radio", { name: "Sonia Rosario" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Change the groomer" }).click();
    await says(page, "Groomer changed.");
    await option(page, "the appointment", "Mark as confirmed");
    await says(page, "Marked as confirmed.");
    await option(page, "the appointment", "Mark as no-show");
    await page.getByRole("dialog").getByRole("button", { name: "Mark as no-show" }).click();
    await says(page, "Marked as a no-show.");
  });

  for (const reducedMotion of ["no-preference", "reduce"]) {
    await walk(`visit: the keyboard goes on from what was confirmed (motion: ${reducedMotion})`, desktop, async (page) => {
      await page.emulateMedia({ reducedMotion });
      await open(page, "bookingVisit");
      await page.getByRole("button", { name: "Options for the appointment" }).focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.activeElement?.textContent === "Mark as confirmed");
      // Down to the end and round to the start again, then the first one.
      await page.keyboard.press("End");
      await page.waitForFunction(() => document.activeElement?.textContent === "Mark as no-show");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await says(page, "Marked as confirmed.");
      await page.waitForTimeout(700);
      const place = await page.evaluate(() => ({ at: document.activeElement.getAttribute("aria-label"), ring: getComputedStyle(document.activeElement).outlineStyle }));
      if (place.at !== "Options for the appointment" || place.ring === "none") throw new Error(`the keyboard is at ${JSON.stringify(place)}`);
    });
  }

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

  // Safari's text at 200% leaves an iPhone this much room.
  await walk("large text: no word of Today, More or the next visit breaks inside", { width: 195, height: 422 }, async (page) => {
    for (const scene of ["today", "more", "bookingNext", "bookingNextTwo", "bookingNextChanged"]) {
      for (const lang of ["en", "es"]) {
        await open(page, scene, lang);
        const broken = await page.evaluate(() => {
          const found = [];
          const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let text; (text = texts.nextNode()); ) {
            const parent = text.parentElement;
            if (!parent?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || parent.closest("[aria-hidden=true], [inert], script, style")) continue;
            if (parent.getBoundingClientRect().width < 4 || text.data.includes("@")) continue;
            for (const word of text.data.matchAll(/[^\s\-/]+/g)) {
              const range = document.createRange();
              range.setStart(text, word.index);
              range.setEnd(text, word.index + word[0].length);
              if (new Set([...range.getClientRects()].filter((one) => one.width > 0).map((one) => Math.round(one.top))).size > 1) found.push(word[0]);
            }
          }
          return found;
        });
        if (broken.length > 0) throw new Error(`${scene} in ${lang}: ${broken.join(", ")}`);
      }
    }
  });
}
