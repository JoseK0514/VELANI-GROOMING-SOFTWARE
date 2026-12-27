export default async function add({ walk, open, desktop, phone }) {
  for (const [name, size] of [["desktop", desktop], ["phone", phone]]) {
    await walk(`${name}: the (i) of a sheet opens, stays on screen, and Escape closes it before the sheet`, size, async (page) => {
      await open(page, "infoInSheet");
      await page.getByRole("button", { name: "About this service" }).click();
      const panel = page.getByRole("dialog", { name: "About this service" });
      await panel.waitFor();
      await page.waitForTimeout(300);
      const starts = await panel.evaluate((element) =>
        [...element.querySelectorAll("p, button")].filter((one) => one.textContent.trim()).map((one) => {
          const words = document.createRange();
          words.selectNodeContents(one);
          return Math.round(words.getBoundingClientRect().left);
        }),
      );
      if (new Set(starts).size !== 1) throw new Error(`its words do not start in one line: ${starts.join(", ")}`);
      const box = await panel.boundingBox();
      const view = page.viewportSize();
      if (box.x < 0 || box.y < 0 || box.x + box.width > view.width + 1 || box.y + box.height > view.height + 1) throw new Error(`it leaves the screen: ${JSON.stringify(box)}`);
      await page.keyboard.press("Escape");
      await panel.waitFor({ state: "hidden" });
      await page.getByRole("heading", { name: "Full groom" }).waitFor();
    });
  }

  await walk("desktop: with animations off the (i) opens in its place, and not in the corner first", desktop, async (page) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "infoInSheet");
    const [first, last] = await page.getByRole("button", { name: "About this service" }).evaluate((button) => new Promise((done) => {
      const place = () => document.getElementById(button.getAttribute("popovertarget")).getBoundingClientRect().toJSON();
      button.click();
      requestAnimationFrame(() => {
        const first = place();
        setTimeout(() => done([first, place()]), 200);
      });
    }));
    if (Math.abs(first.x - last.x) > 1 || Math.abs(first.y - last.y) > 1) throw new Error(`it opened at ${first.x}, ${first.y} and then went to ${last.x}, ${last.y}`);
  });
}
