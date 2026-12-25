/** What the drawing shows now: its outlines, or nothing when it is not there. */
const outlines = (page, box) => page.evaluate((box) => document.querySelector(`.motion-drawing[viewBox="${box}"]`)?.innerHTML ?? "", box);
/** Waits until the drawing has stopped, however slow the machine is, and gives its last frame. */
const stopped = async (page, box) => {
  for (let last = ""; ; ) {
    await page.waitForTimeout(500);
    const now = await outlines(page, box);
    if (now === last) return now;
    last = now;
  }
};
const brush = "12 8 100 112";
const settled = "-18 4 164 90";
const homeward = "-4 0 400 106";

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
    await walk(`${name}: the first brush plays beside the page without moving it or taking the focus`, size, async (page) => {
      await open(page, "motionFirstPage");
      const button = page.getByRole("button", { name: /^Join/ });
      const before = await button.boundingBox();
      const start = await outlines(page, brush);
      const end = await stopped(page, brush);
      const after = await button.boundingBox();
      if (!start || start === end) throw new Error("it did not play");
      if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error("the button moved");
      if (await page.evaluate(() => document.activeElement !== document.body)) throw new Error("something took the focus");
    });
  }
  await walk("phone: a page opened again has no brush, and the pet of the empty day is asleep at once", phone, async (page) => {
    await open(page, "motionOnce");
    if (!(await outlines(page, brush))) throw new Error("no brush on the first visit");
    const asleep = await stopped(page, settled);
    await open(page, "motionOnce");
    await page.getByRole("button", { name: /^Join/ }).waitFor();
    if (await outlines(page, brush)) throw new Error("the brush came back");
    if ((await outlines(page, settled)) !== asleep) throw new Error("the pet lay down again");
  });
  await walk("phone: joining works while the brush still plays", phone, async (page) => {
    await open(page, "motionFirstPage");
    await page.getByRole("button", { name: /^Join/ }).click();
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor({ timeout: 4000 });
  });
  await walk("phone: declining leads to the next page, and the brush does not play twice", phone, async (page) => {
    await open(page, "motionFirstPage");
    await page.getByRole("button", { name: "Decline" }).click();
    await page.getByRole("heading", { level: 1, name: "No salon yet" }).waitFor({ timeout: 4000 });
    if (await outlines(page, brush)) throw new Error("the brush played again");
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
      if (await page.locator(".motion-said").count()) throw new Error("it was said twice");
    }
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
  await walk("phone: the bar with the places stays over the moving rows, and works", phone, async (page) => {
    await open(page, "todayBecomesReady");
    const more = await page.getByRole("button", { name: "More" }).boundingBox();
    await page.waitForFunction(() => document.getAnimations().some((one) => one.effect?.pseudoElement?.includes("row-")), undefined, { polling: "raf", timeout: 5000 });
    await page.mouse.click(more.x + more.width / 2, more.y + more.height / 2);
    await page.waitForFunction(() => [...document.querySelectorAll("nav button")].some((one) => one.textContent === "More" && one.getAttribute("aria-current")), undefined, { timeout: 1500 });
  });
  await walk("phone: the pet of an empty day lies down and stays", phone, async (page) => {
    await open(page, "todayEmpty");
    const start = await outlines(page, settled);
    const asleep = await stopped(page, settled);
    if (!start || start === asleep) throw new Error("it did not lie down");
  });
  await walk("phone: the last pet walks home only in front of someone who saw it leave", phone, async (page) => {
    await open(page, "todayLastLeaves");
    await page.getByText("Everyone has gone home.").waitFor({ timeout: 5000 });
    const start = await outlines(page, homeward);
    if (!start || start === (await stopped(page, homeward))) throw new Error("it did not walk");
    await open(page, "todayAllGone");
    await page.getByText("Everyone has gone home.").waitFor();
    if (await outlines(page, homeward)) throw new Error("it walked for a person who came later");
  });
  await walk("phone: with less motion nothing travels and every drawing rests on its last frame", phone, async (page) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [scene, box] of [["todayEmpty", settled], ["todayLastLeaves", homeward]]) {
      await open(page, scene);
      await page.waitForFunction((box) => document.querySelector(`.motion-drawing[viewBox="${box}"]`), box, { timeout: 5000 });
      const start = await outlines(page, box);
      if (start !== (await stopped(page, box))) throw new Error(`${scene} moved`);
    }
    await open(page, "todayBecomesReady");
    await rowIn(page, "Toby", "ready");
  });
}
