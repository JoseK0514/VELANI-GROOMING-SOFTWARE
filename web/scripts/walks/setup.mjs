// Salon setup, walked the way an owner would.
export default async function ({ walk, open, desktop, phone }) {
  const saved = (page, text) => page.getByRole("status").filter({ hasText: text }).waitFor({ timeout: 4000 });
  /** The way back to Today at the top of a page, and not the place in the bar. */
  const backToToday = (page) => page.locator(".back").filter({ hasText: "Today" }).click();

  /**
   * Notes where some things stand in every frame while something changes, and
   * says how far each one went and the farthest it went between two frames.
   */
  const watch = async (page, things, act, time = 700) => {
    for (const [name, thing] of Object.entries(things)) await thing.evaluate((element, as) => (((window.watched ??= {})[as] = element)), name);
    await page.evaluate((until) => {
      const rows = (window.places = []);
      const start = performance.now();
      const look = () => {
        rows.push(Object.fromEntries(Object.entries(window.watched).map(([name, element]) => [name, element.getBoundingClientRect().top])));
        if (performance.now() - start < until) requestAnimationFrame(look);
        else window.watchIsOver = true;
      };
      window.watchIsOver = false;
      look();
    }, time);
    await act();
    await page.waitForFunction(() => window.watchIsOver);
    const rows = await page.evaluate(() => [window.places, (window.watched = {})][0]);
    return Object.fromEntries(
      Object.keys(things).map((name) => {
        const tops = rows.map((row) => row[name]);
        const steps = tops.slice(1).map((top, index) => Math.abs(top - tops[index]));
        return [name, { way: tops.at(-1) - tops[0], step: Math.max(...steps), most: Math.max(...tops) - Math.min(...tops) }];
      }),
    );
  };
  const stands = (what, { most }) => {
    if (most > 0.5) throw new Error(`${what} moved ${most.toFixed(1)} px`);
  };
  const slides = (what, { way, step }) => {
    if (Math.abs(way) < 4) throw new Error(`${what} did not move`);
    if (step > Math.abs(way) * 0.6) throw new Error(`${what} jumped ${step.toFixed(1)} of its ${Math.abs(way).toFixed(1)} px`);
  };

  await walk("setup: the steps lead to hours, and one save sets them with their windows", phone, async (page) => {
    await open(page, "setupSteps");
    await page.getByRole("button", { name: "Set your hours" }).click();
    await page.getByRole("heading", { level: 1, name: "Hours" }).waitFor();
    await page.getByRole("button", { name: "Set your hours" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("checkbox", { name: "Saturday" }).click();
    await dialog.getByLabel("Window 3, from").waitFor();
    await dialog.getByRole("button", { name: "Save hours" }).click();
    await saved(page, "These are the salon's hours now.");
    await dialog.waitFor({ state: "detached" });
    await page.getByText("Monday to Friday").waitFor();
    await backToToday(page);
    await page.getByRole("button", { name: /^Set your hours.*Finished/ }).waitFor();
  });

  await walk("setup: a service cannot be added without a price", desktop, async (page) => {
    await open(page, "setupServicesNone");
    await page.getByRole("button", { name: /^Bath and brush/ }).click();
    const dialog = page.getByRole("dialog");
    const add = dialog.getByRole("button", { name: "Add service" });
    const missing = dialog.getByText("Set the price of at least one size.");
    if (await missing.isVisible()) throw new Error("the reason shows before a try");
    await add.click();
    await missing.waitFor();
    await dialog.getByLabel("Small, up to 20 lb, from").fill("30");
    await add.click();
    await saved(page, "Bath and brush is on your list of services.");
    await dialog.waitFor({ state: "detached" });
    await page.getByRole("button", { name: /^Bath and brush.*\$30\.00/ }).waitFor();
  });

  await walk("setup: the last step says the salon can take bookings, shows as done, and then the steps fold away", desktop, async (page) => {
    await open(page, "setupStepsSome");
    await page.getByRole("button", { name: /^Say who grooms/ }).click();
    await page.getByRole("button", { name: "I groom" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await saved(page, "The salon can take bookings now.");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await backToToday(page);
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
    await page.getByRole("button", { name: /^Say who grooms.*Finished/ }).waitFor();
    const gone = page.getByText("Before your first booking").waitFor({ state: "detached" });
    const { day } = await watch(page, { day: page.getByText("No appointments today") }, () => gone, 2600);
    slides("the day under the steps", day);
    // They do not come back.
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "Today" }).click();
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
    if (await page.getByText("Before your first booking").isVisible()) throw new Error("the steps came back");
  });

  await walk("setup: a rule is saved in place, and the button keeps its height", phone, async (page) => {
    await open(page, "setupRules");
    await page.getByRole("switch", { name: "Large dogs count double" }).click();
    const { bar } = await watch(page, { bar: page.locator(".save-bar") }, async () => {
      await page.getByRole("button", { name: "Save rules" }).click();
      await saved(page, "These rules apply from now on.");
    }, 2400);
    stands("the bar", bar);
    await page.getByRole("button", { name: "Save rules" }).waitFor();
  });

  await walk("setup: a person is removed after a question, and the team shows again", desktop, async (page) => {
    await open(page, "setupMember");
    await page.getByRole("button", { name: "Remove from the team" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
    await saved(page, "Kiara Vega is no longer on the team.");
    await page.getByRole("heading", { level: 1, name: "Team" }).waitFor();
    if (await page.getByRole("button", { name: /^Kiara Vega/ }).isVisible()) throw new Error("the person is still listed");
  });

  await walk("setup: shorter hours say which windows they no longer fit, and still save", desktop, async (page) => {
    await open(page, "setupHours");
    await page.getByRole("button", { name: "Change hours" }).click();
    const dialog = page.getByRole("dialog");
    const lost = dialog.getByText(/^Not offered with these hours: 11/);
    if (await lost.isVisible()) throw new Error("a window is called lost before the hours change");
    await dialog.getByRole("checkbox", { name: "Saturday" }).click();
    for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) await dialog.getByLabel(`${day}, until`).fill("12:00");
    if (await lost.isVisible()) throw new Error("the page moved under a field that was still being filled in");
    await dialog.getByRole("checkbox", { name: "Friday" }).focus();
    await lost.waitFor();
    await dialog.getByRole("button", { name: "Save hours" }).click();
    await dialog.waitFor({ state: "detached" });
    await page.getByText("Outside your opening hours").waitFor();
  });

  await walk("setup: a day that closes keeps every other day in its place", phone, async (page) => {
    await open(page, "setupOpening");
    const dialog = page.getByRole("dialog");
    const day = (name) => dialog.getByRole("checkbox", { name });
    for (const name of ["Tuesday", "Tuesday"]) {
      const { above, below } = await watch(page, { above: day("Monday"), below: day("Wednesday") }, () => day(name).click());
      stands("Monday", above);
      stands("Wednesday", below);
    }
  });

  await walk("setup: a window that is added or removed slides what is under it", desktop, async (page) => {
    await open(page, "setupArrival");
    const dialog = page.getByRole("dialog");
    const add = dialog.getByRole("button", { name: "Add a window" });
    const first = dialog.getByLabel("Window 1, from");
    const added = await watch(page, { add, first }, () => add.click());
    slides("the row under the new window", added.add);
    const removed = await watch(page, { add }, () => dialog.getByRole("button", { name: "Remove window 2" }).click());
    slides("the row under the window that went", removed.add);
    if ((await dialog.getByRole("button", { name: /^Remove window/ }).count()) !== 2) throw new Error("the wrong number of windows is left");
    await dialog.getByRole("radio", { name: "Exact times" }).click();
    await add.waitFor({ state: "detached" });
    await dialog.getByRole("radio", { name: "Both" }).click();
    await add.waitFor();
  });

  await walk("setup: nothing moves under a field while it is being filled in", desktop, async (page) => {
    await open(page, "setupServicesNone");
    await page.getByRole("button", { name: /^Bath and brush/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Add service" }).click();
    await dialog.getByText("Set the price of at least one size.").waitFor();
    await page.waitForTimeout(900);
    const price = dialog.getByLabel("Small, up to 20 lb, from");
    const bath = dialog.getByRole("textbox", { name: /^Bath/ });
    await price.focus();
    await price.scrollIntoViewIfNeeded();
    const typed = await watch(page, { next: bath }, () => price.fill("30"));
    stands("the next field", typed.next);
    const left = await watch(page, { next: bath }, () => page.keyboard.press("Tab"));
    slides("the next field", left.next);
  });

  await walk("setup: an invitation that is sent again keeps the page where it is", phone, async (page) => {
    await open(page, "setupInvited");
    const things = { roles: page.getByRole("button", { name: /^Name and roles/ }), days: page.getByRole("heading", { name: "Days off" }) };
    const { roles, days } = await watch(page, things, async () => {
      await page.getByRole("button", { name: "Send the email again" }).click();
      await saved(page, "An email tells Luis Ortiz how to join.");
      await page.getByRole("button", { name: "Send the email again" }).waitFor();
    }, 3000);
    stands("the card under it", roles);
    stands("the days off", days);
  });

  await walk("setup: a day off that is removed says so where the page stays still", desktop, async (page) => {
    await open(page, "setupMember");
    await page.getByRole("button", { name: /^Options for Jan/ }).first().click();
    await page.getByRole("menuitem", { name: "Remove the days off" }).click();
    await saved(page, "Kiara Vega works those days again.");
    await page.getByText("None planned.").waitFor();
    await page.getByRole("button", { name: "Add days off" }).waitFor();
  });

  await walk("setup: a limit that is turned on slides the rules under it", desktop, async (page) => {
    await open(page, "setupRules");
    const limit = page.getByRole("switch", { name: "Limit after missed visits" });
    for (const turn of ["off", "on"]) {
      const { below } = await watch(page, { below: page.getByRole("heading", { name: "Before grooming" }) }, () => limit.click());
      slides(`the rules under the limit, turned ${turn}`, below);
    }
  });

  await walk("setup: with less motion a window comes and goes at once", { ...desktop }, async (page) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "setupArrival");
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Add a window" }).click();
    await dialog.getByRole("button", { name: "Remove window 3" }).click();
    await dialog.getByRole("button", { name: "Remove window 3" }).waitFor({ state: "detached" });
  });

  await walk("setup: the explanations of a form are behind its one (i)", desktop, async (page) => {
    await open(page, "setupServiceNew");
    const words = page.getByText("Leave a size empty when you do not offer it.");
    if (await words.isVisible()) throw new Error("the explanation is on the page");
    await page.getByRole("dialog").getByRole("button", { name: "About services" }).click();
    await words.waitFor();
  });

  await walk("setup: Escape closes a form", desktop, async (page) => {
    await open(page, "setupServices");
    await page.getByRole("button", { name: /^Full groom/ }).click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
  });

  for (const width of [390, 320]) {
    await walk(`setup: nothing is wider than ${width} px or cut, in both languages`, { width, height: 844 }, async (page) => {
      const wrong = [];
      for (const scene of ["setupSteps", "setupMore", "setupSalon", "setupOpening", "setupHours", "setupArrival", "setupArrivalOutside", "setupInvitationNotSent", "setupServices", "setupServiceNew", "setupServiceTried", "setupServiceSaved", "setupMember", "setupMemberVisits", "setupInvite", "setupAgreement", "setupRules", "setupLongMember", "setupLongService"]) {
        await open(page, scene);
        const english = page.url();
        for (const language of ["en", "es"]) {
          await page.goto(english.replace("lang=en", `lang=${language}`), { waitUntil: "networkidle" });
          const found = await page.evaluate(() => {
            const past = [...document.querySelectorAll(".setup-page *, dialog *, .list *")].filter((element) => {
              const box = element.getBoundingClientRect();
              const style = getComputedStyle(element);
              if (box.width <= 1 || element.closest("svg, .hidden-words")) return false;
              const isCut = style.overflow !== "visible" && style.overflowY !== "auto" && element.scrollWidth > element.clientWidth + 1;
              return box.right > window.innerWidth + 1 || box.left < -1 || isCut;
            });
            return past.slice(0, 2).map((element) => `${element.tagName}.${element.className} "${(element.textContent ?? "").slice(0, 30)}"`);
          });
          if (found.length > 0) wrong.push(`${scene} ${language}: ${found.join(", ")}`);
        }
      }
      if (wrong.length > 0) throw new Error(wrong.join("; "));
    });
  }
}
