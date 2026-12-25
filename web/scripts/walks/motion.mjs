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
}
