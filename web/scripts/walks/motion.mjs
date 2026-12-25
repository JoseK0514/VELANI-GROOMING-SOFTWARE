/** Where Velo is now in one of its places, or nothing when it is not there. */
const whereIs = (page, place) => page.evaluate((place) => document.querySelector(`${place} picture[style*="translate"]`)?.style.cssText ?? "", place);
/** Waits until Velo has stopped, however slow the machine is, and says where. */
const stopped = async (page, place) => {
  for (let last = ""; ; ) {
    await page.waitForTimeout(500);
    const now = await whereIs(page, place);
    if (now === last) return now;
    last = now;
  }
};
const welcome = ".wordmark";
const emptyDay = ".velo-arrives";
const goneHome = ".velo-leaves";

/** The group a pet's row is in, and whether its line is being combed. */
const row = (page, pet) =>
  page.evaluate((pet) => {
    const row = [...document.querySelectorAll("[data-moves]")].find((one) => one.textContent.trim().startsWith(pet));
    return row ? { group: row.closest("[data-makes-room]").dataset.makesRoom, combed: Boolean(row.querySelector(".motion-combed")) } : undefined;
  }, pet);
const rowIn = (page, pet, group) =>
  page.waitForFunction(
    ([pet, group]) => [...document.querySelectorAll(`.card[data-makes-room="${group}"] [data-moves]`)].some((one) => one.textContent.trim().startsWith(pet)),
    [pet, group],
    { timeout: 5000 },
  );
const same = (one, other) => Math.abs(one.y - other.y) < 1 && Math.abs(one.x - other.x) < 1 && Math.abs(one.height - other.height) < 1;

export default async function add({ walk, open, desktop, phone }) {
  for (const [name, size] of [["desktop", desktop], ["phone", phone]]) {
    await walk(`${name}: Velo trots onto the name without moving the page or taking the focus`, size, async (page) => {
      await open(page, "motionFirstPage");
      const button = page.getByRole("button", { name: /^Join/ });
      const before = await button.boundingBox();
      const start = await whereIs(page, welcome);
      const end = await stopped(page, welcome);
      const after = await button.boundingBox();
      if (!start || start === end) throw new Error("it did not play");
      if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error("the button moved");
      if (await page.evaluate(() => document.activeElement !== document.body)) throw new Error("something took the focus");
    });
  }
  await walk("phone: on a page opened again Velo stands at once, and so it does on the empty day", phone, async (page) => {
    await open(page, "motionOnce");
    if (!(await whereIs(page, welcome))) throw new Error("Velo did not trot in on the first visit");
    const standing = await stopped(page, emptyDay);
    await open(page, "motionOnce");
    await page.getByRole("button", { name: /^Join/ }).waitFor();
    if (await whereIs(page, welcome)) throw new Error("Velo trotted in again");
    if ((await whereIs(page, emptyDay)) !== standing) throw new Error("Velo trotted in on the same empty day again");
  });
  await walk("phone: joining works while Velo still trots", phone, async (page) => {
    await open(page, "motionFirstPage");
    await page.getByRole("button", { name: /^Join/ }).click();
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor({ timeout: 4000 });
  });
  await walk("phone: declining leads to the next page, and Velo does not trot in twice", phone, async (page) => {
    await open(page, "motionFirstPage");
    await page.getByRole("button", { name: "Decline" }).click();
    // Declining cannot be taken back, so it asks first, and Cancel changes nothing.
    const asked = page.getByRole("dialog", { name: "Decline the invitation?" });
    await asked.getByRole("button", { name: "Cancel" }).click();
    await asked.waitFor({ state: "detached" });
    await page.getByRole("button", { name: /^Join/ }).waitFor();
    await page.getByRole("button", { name: "Decline" }).click();
    await asked.getByRole("button", { name: "Decline" }).click();
    await page.getByRole("heading", { level: 1, name: "No salon yet" }).waitFor({ timeout: 4000 });
    if (await whereIs(page, welcome)) throw new Error("Velo trotted in again");
  });

  await walk("phone: check in confirms in the button's place, and the next step works at once and stays where it is", phone, async (page) => {
    await open(page, "visitArriving");
    const before = await page.getByRole("button", { name: "Check in", exact: true }).boundingBox();
    await page.getByRole("button", { name: "Check in", exact: true }).click();
    const next = page.getByRole("button", { name: "Confirm price" });
    await next.waitFor();
    if ((await page.locator(".motion-said.done").count()) !== 1) throw new Error("nothing says it was saved");
    await page.waitForTimeout(700);
    const early = await next.boundingBox();
    if (!same(before, early)) throw new Error("the next step is not where the button was");
    await page.locator(".motion-said").waitFor({ state: "detached" });
    if (!same(early, await next.boundingBox())) throw new Error("the next step moved when the line left");
  });
  await walk("phone: the next step can be pressed while the last one still says it was saved", phone, async (page) => {
    await open(page, "visitArriving");
    await page.getByRole("button", { name: "Check in", exact: true }).click();
    await page.getByRole("button", { name: "Confirm price" }).click();
    await page.getByRole("dialog").getByRole("heading", { name: "Price for Coco" }).waitFor({ timeout: 1500 });
    await page.waitForTimeout(1800);
    await page.getByRole("dialog").getByRole("button", { name: /^Accept/ }).waitFor();
  });
  await walk("phone: a dialog says what was saved and leaves, and Close leaves at once", phone, async (page) => {
    for (const byHand of [false, true]) {
      await open(page, "visitReadySheet");
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Mark ready" }).click();
      await dialog.getByText("Toby is ready for pickup").first().waitFor();
      const start = Date.now();
      if (byHand) await dialog.getByRole("button", { name: "Close" }).click();
      await dialog.waitFor({ state: "detached" });
      const took = Date.now() - start;
      if (byHand ? took > 1000 : took < 900) throw new Error(`it left after ${took} ms`);
      if (await page.locator(".visit-foot .motion-said").count()) throw new Error("it was said twice");
    }
  });
  await walk("phone: a dialog is seen leaving, and the page behind it works at once", phone, async (page) => {
    await open(page, "visitGrooming");
    const step = page.getByRole("button", { name: "Mark ready" });
    await step.click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await page.waitForTimeout(400);
    const box = await dialog.boundingBox();
    await page.evaluate(() => {
      window.leaving = [];
      const look = () => {
        const picture = document.querySelector("dialog.parting");
        if (picture) window.leaving.push({ y: picture.getBoundingClientRect().y, height: picture.offsetHeight, opacity: Number(getComputedStyle(picture).opacity) });
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    if (!(await step.evaluate((button) => button === document.activeElement))) throw new Error("the keyboard's place was lost");
    await step.click({ timeout: 1000 });
    await dialog.waitFor({ timeout: 1000 });
    await page.waitForTimeout(700);
    const frames = await page.evaluate(() => window.leaving);
    if (frames.length < 3) throw new Error("it was gone at once");
    if (Math.abs(frames[0].height - box.height) > 1 || Math.abs(frames[0].y - box.y) > 8) throw new Error(`it jumped before it left: ${JSON.stringify([box, frames[0]])}`);
    if (frames.at(-1).opacity > 0.6) throw new Error("it did not fade");
    if (await page.locator("dialog.parting").count()) throw new Error("it is still there");
  });
  await walk("phone: going back shows the list where it was left", { width: 390, height: 480 }, async (page) => {
    await open(page, "today");
    const row = page.getByRole("button", { name: /^Simba/ }).first();
    await row.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const before = await page.evaluate(() => window.scrollY);
    if (before < 50) throw new Error("the list is too short for this walk");
    await row.click();
    await page.getByRole("heading", { level: 1, name: "Simba" }).waitFor();
    if (await page.evaluate(() => window.scrollY)) throw new Error("the visit did not open at its top");
    await page.locator(".back").first().click();
    await row.waitFor();
    const after = await page.evaluate(() => window.scrollY);
    if (Math.abs(after - before) > 2) throw new Error(`the list moved from ${before} to ${after}`);
  });
  await walk("phone: a pet marked ready moves to its group when the list is seen again, and is combed once", phone, async (page) => {
    await open(page, "visitGrooming");
    await page.getByRole("button", { name: "Mark ready" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Mark ready" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    const back = () => page.getByRole("button", { name: "Today" }).first().click();
    await back();
    if ((await row(page, "Toby")).group !== "inSalon") throw new Error("the row moved before anyone could see it");
    await rowIn(page, "Toby", "ready");
    if (!(await row(page, "Toby")).combed) throw new Error("the line was not combed");
    await page.getByRole("button", { name: /^Toby/ }).first().click();
    await page.getByRole("heading", { level: 1, name: "Toby" }).waitFor();
    await back();
    await page.waitForTimeout(600);
    if ((await row(page, "Toby")).combed) throw new Error("the line was combed again");
  });
  await walk("desktop: a row can be pressed while another one moves", desktop, async (page) => {
    await open(page, "todayBecomesReady");
    const luna = await page.getByRole("button", { name: /^Luna/ }).first().boundingBox();
    await page.waitForFunction(() => document.getAnimations().some((one) => one.effect?.pseudoElement?.includes("row-")), undefined, { polling: "raf", timeout: 5000 });
    await page.mouse.click(luna.x + luna.width / 2, luna.y + luna.height / 2);
    await page.locator(".pane").getByRole("heading", { level: 1 }).waitFor({ timeout: 1500 });
    await rowIn(page, "Toby", "ready");
  });
  await walk("desktop: a press that began on one row and ends on another while they move opens neither", desktop, async (page) => {
    await open(page, "todayBecomesReady");
    const middle = async (name) => {
      const box = await page.getByRole("button", { name }).first().boundingBox();
      return [box.x + box.width / 2, box.y + box.height / 2];
    };
    const luna = await middle(/^Luna/);
    await page.mouse.move(...(await middle(/^More/)));
    await page.mouse.down();
    await page.waitForFunction(() => document.getAnimations().some((one) => one.effect?.pseudoElement?.includes("row-")), undefined, { polling: "raf", timeout: 5000 });
    await page.mouse.move(...luna);
    await page.mouse.up();
    await rowIn(page, "Toby", "ready");
    await page.waitForTimeout(300);
    if (await page.locator(".pane").getByRole("heading", { level: 1 }).count()) throw new Error("it opened a visit");
  });
  await walk("phone: the bar with the places stays over the moving rows, and works", phone, async (page) => {
    await open(page, "todayBecomesReady");
    const more = await page.getByRole("button", { name: "More" }).boundingBox();
    await page.waitForFunction(() => document.getAnimations().some((one) => one.effect?.pseudoElement?.includes("row-")), undefined, { polling: "raf", timeout: 5000 });
    await page.mouse.click(more.x + more.width / 2, more.y + more.height / 2);
    await page.waitForFunction(() => [...document.querySelectorAll("nav button")].some((one) => one.textContent === "More" && one.getAttribute("aria-current")), undefined, { timeout: 1500 });
  });
  await walk("phone: Velo trots in on an empty day and stays", phone, async (page) => {
    await open(page, "todayEmpty");
    const start = await whereIs(page, emptyDay);
    const standing = await stopped(page, emptyDay);
    if (!start || start === standing) throw new Error("it did not trot in");
  });
  await walk("phone: Velo trots out only in front of someone who saw it leave", phone, async (page) => {
    await open(page, "todayLastLeaves");
    await page.getByText("Everyone has gone home.").waitFor({ timeout: 5000 });
    const start = await whereIs(page, goneHome);
    if (!start || start === (await stopped(page, goneHome))) throw new Error("it did not trot out");
    await open(page, "todayAllGone");
    await page.getByText("Everyone has gone home.").waitFor();
    if (await whereIs(page, goneHome)) throw new Error("it trotted out for a person who came later");
  });
  await walk("phone: with less motion nothing travels and Velo is at rest", phone, async (page) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [scene, box] of [["todayEmpty", emptyDay], ["todayLastLeaves", goneHome]]) {
      await open(page, scene);
      await page.waitForFunction((box) => document.querySelector(`${box} picture`), box, { timeout: 5000 });
      const start = await whereIs(page, box);
      if (start !== (await stopped(page, box))) throw new Error(`${scene} moved`);
    }
    await open(page, "todayBecomesReady");
    await rowIn(page, "Toby", "ready");
  });
}
