export default async function add({ walk, open, desktop, phone }) {
  for (const [name, size] of [["desktop", desktop], ["phone", phone]]) {
    await walk(`${name}: the (i) of a sheet opens, stays on screen, and Escape closes it before the sheet`, size, async (page) => {
      await open(page, "infoInSheet");
      await page.getByRole("button", { name: "About this service" }).click();
      const panel = page.getByRole("dialog", { name: "About this service" });
      await panel.waitFor();
      await page.waitForTimeout(300);
      const box = await panel.boundingBox();
      const view = page.viewportSize();
      if (box.x < 0 || box.y < 0 || box.x + box.width > view.width + 1 || box.y + box.height > view.height + 1) throw new Error(`it leaves the screen: ${JSON.stringify(box)}`);
      await page.keyboard.press("Escape");
      await panel.waitFor({ state: "hidden" });
      await page.getByRole("heading", { name: "Full groom" }).waitFor();
    });
  }
}
