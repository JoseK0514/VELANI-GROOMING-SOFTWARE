// Salon setup, walked the way an owner would.
export default async function ({ walk, open, desktop, phone }) {
  const saved = (page, text) => page.getByRole("status").filter({ hasText: text }).waitFor({ timeout: 4000 });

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
    await page.getByRole("button", { name: "Today" }).click();
    await page.getByRole("button", { name: /^Set your hours.*Done/ }).waitFor();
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

  await walk("setup: the last step says the salon can take bookings, and the steps go away", desktop, async (page) => {
    await open(page, "setupStepsSome");
    await page.getByRole("button", { name: /^Say who grooms/ }).click();
    await page.getByRole("button", { name: "I groom" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await saved(page, "The salon can take bookings now.");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Today" }).click();
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
    if (await page.getByText("Before your first booking").isVisible()) throw new Error("the steps are still there");
  });

  await walk("setup: a rule is saved in place, and the button keeps its height", phone, async (page) => {
    await open(page, "setupRules");
    const height = () => page.locator(".save-place").evaluate((element) => element.getBoundingClientRect().height);
    const before = await height();
    await page.getByRole("switch", { name: "Large dogs count double" }).click();
    await page.getByRole("button", { name: "Save rules" }).click();
    await saved(page, "These rules apply from now on.");
    if ((await height()) !== before) throw new Error("the bar changed height");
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
    await lost.waitFor();
    await dialog.getByRole("button", { name: "Save hours" }).click();
    await dialog.waitFor({ state: "detached" });
    await page.getByText("Outside your opening hours").waitFor();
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
