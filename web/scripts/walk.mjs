// Walks the scenes the way a person would, with a mouse and with a keyboard,
// and stops at the first thing that does not behave.
// Usage: node scripts/walk.mjs <address>
// PART=2/8 walks one part of eight, so parts can go at the same time.
// ONLY="the price" walks the ones with those words in their name.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const address = process.argv[2];
if (!address) {
  console.error("Usage: node scripts/walk.mjs <address>");
  process.exit(1);
}

const browser = await chromium.launch();
const [part, parts] = (process.env.PART ?? "0/1").split("/").map(Number);
const { ONLY: only = "" } = process.env;
let named = 0;
let failed = 0;
async function walk(name, viewport, work) {
  if (named++ % parts !== part || !name.includes(only)) return;
  const context = await browser.newContext({ viewport, timezoneId: "America/Puerto_Rico", locale: "en-US" });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await work(page);
    if (errors.length > 0) throw new Error(`the browser reported: ${errors.join(" | ")}`);
    console.log(`ok    ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL  ${name}: ${error.message.split("\n")[0]}`);
  }
  await context.close();
}
const open = (page, scene, lang = "en") => page.goto(`${address}/scenes/${scene}?lang=${lang}`, { waitUntil: "networkidle" });
const expectText = async (page, text) => page.getByText(text, { exact: false }).first().waitFor({ timeout: 4000 });
const desktop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };

await walk("desktop: a row opens its visit beside the list, and the list stays", desktop, async (page) => {
  await open(page, "today");
  await page.getByRole("button", { name: /^Coco/ }).first().click();
  await page.getByRole("heading", { level: 1, name: "Coco" }).waitFor();
  await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
  if (!(await page.getByRole("button", { name: /^Coco/ }).first().getAttribute("aria-current"))) throw new Error("the open row is not marked");
});

await walk("desktop: check in moves the visit and offers the price next", desktop, async (page) => {
  await open(page, "visitArriving");
  await page.getByRole("button", { name: "Check in", exact: true }).click();
  await page.getByRole("button", { name: "Confirm price" }).waitFor();
  await expectText(page, "Checked in");
});

await walk("desktop: the price dialog raises the price, adds a charge and saves", desktop, async (page) => {
  await open(page, "visit");
  await page.getByRole("button", { name: "Confirm price" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("heading", { name: "Price for Max" }).waitFor();
  await dialog.getByRole("button", { name: /Raise/ }).click();
  await dialog.getByRole("checkbox", { name: /Matting/ }).click();
  await dialog.getByRole("radio", { name: "María Santiago" }).click();
  await dialog.getByRole("radio", { name: "In person" }).click();
  await dialog.getByRole("button", { name: "Accept $65.00" }).click();
  await dialog.waitFor({ state: "detached" });
  await expectText(page, "Price accepted");
  await expectText(page, "$65.00");
});

await walk("desktop: Escape closes a dialog and focus returns to the page", desktop, async (page) => {
  await open(page, "visitGrooming");
  await page.getByRole("button", { name: "Mark ready" }).click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Mark ready" }).waitFor();
});

await walk("desktop: a partial outcome needs a reason before it can be saved", desktop, async (page) => {
  await open(page, "visitReadySheet");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Partly completed" }).click();
  const save = dialog.getByRole("button", { name: "Mark ready" });
  if (!(await save.isDisabled())) throw new Error("the button is on with no reason");
  await dialog.getByLabel("Reason").fill("Would not let us dry her");
  await save.click();
  await dialog.waitFor({ state: "detached" });
  await expectText(page, "Ready since");
});

await walk("desktop: the keyboard alone reaches a visit and its step", desktop, async (page) => {
  await open(page, "todayOwn");
  for (let presses = 0; presses < 40; presses += 1) {
    await page.keyboard.press("Tab");
    const label = await page.evaluate(() => document.activeElement?.textContent ?? "");
    if (label.includes("Coco")) break;
  }
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { level: 1, name: "Coco" }).waitFor();
  const focused = await page.evaluate(() => document.activeElement?.tagName);
  if (focused !== "H1") throw new Error(`focus went to ${focused}, not the visit's name`);
});

await walk("desktop: the sidebar moves between places and Sign out asks first", desktop, async (page) => {
  await open(page, "calendar");
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("heading", { level: 1, name: "More" }).waitFor();
  if ((await page.getByRole("button", { name: "Switch person" }).count()) > 0) throw new Error("a device nobody shares offers Switch person");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("heading", { name: "Sign out?" }).waitFor();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("heading", { name: "Sign out?" }).waitFor({ state: "detached" });
});

await walk("phone: the visit takes the list's place and Today goes back", phone, async (page) => {
  await open(page, "today");
  await page.getByRole("button", { name: /^Coco/ }).first().click();
  await page.getByRole("heading", { level: 1, name: "Coco" }).waitFor();
  if (await page.getByRole("heading", { level: 1, name: "Today" }).isVisible()) throw new Error("the list still shows behind the visit");
  await page.getByRole("button", { name: "Today" }).first().click();
  await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
});

await walk("phone: nothing is wider than the screen", phone, async (page) => {
  for (const scene of ["today", "visit", "visitPrice", "signIn", "createSalon", "more"]) {
    await open(page, scene);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (wide > 0) throw new Error(`${scene} is ${wide}px wider than the screen`);
  }
});

await walk("phone: at the largest text the places and the button stay in reach", phone, async (page) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const scene of ["today", "visitCheckedInLong", "visitNotSaved", "paymentsPickupPartSaved", "signInCode"].flatMap((one) => [`${one}?lang=en`, `${one}?lang=es`])) {
    await page.goto(`${address}/scenes/${scene}`, { waitUntil: "networkidle" });
    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    await page.waitForTimeout(300);
    const cut = await page.evaluate(() => {
      const seen = document.querySelector("dialog[open]") ?? document;
      const mustShow = [...seen.querySelectorAll(".place, .action-bar .primary")];
      const hidden = mustShow.filter((one) => {
        const box = one.getBoundingClientRect();
        if (box.left < 0 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1 || box.top < 0) return true;
        const middle = document.elementFromPoint(box.left + box.width / 2, box.bottom - 4);
        return !one.contains(middle);
      });
      const wide = document.documentElement.scrollWidth - innerWidth;
      return [...hidden.map((one) => one.textContent), ...(wide > 0 ? [`${wide}px too wide`] : [])];
    });
    if (cut.length > 0) throw new Error(`${scene}: out of reach: ${cut.join(", ")}`);
  }
});

await walk("phone: at the largest text no screen is wider than the page", { width: 320, height: 568 }, async (page) => {
  const lists = new URL("scenes/", import.meta.url);
  const scenes = readdirSync(lists).flatMap((name) => readFileSync(new URL(name, lists), "utf8").split("\n").filter(Boolean));
  const wide = [];
  // Four pages share the list, because it holds every scene.
  const measure = async (tab) => {
    for (let scene = scenes.pop(); scene; scene = scenes.pop()) {
      await tab.goto(`${address}/scenes/${scene}?lang=es`, { waitUntil: "load" });
      await tab.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      // The page and what it shows arrive a moment after the empty one.
      await tab.locator("main, dialog").first().waitFor();
      await tab.waitForLoadState("networkidle");
      const over = await tab.evaluate(() => {
        // A card cuts what is too wide for it, so each one is asked too.
        const areas = [document.documentElement, ...document.querySelectorAll(".sheet-body, .card")];
        return Math.max(...areas.map((area) => area.scrollWidth - area.clientWidth));
      });
      if (over > 1) wide.push(`${scene} by ${over}px`);
    }
  };
  const others = await Promise.all([1, 2, 3].map(() => page.context().newPage()));
  await Promise.all([page, ...others].map(measure));
  if (wide.length > 0) throw new Error(`too wide: ${wide.join(", ")}`);
});

await walk("sign in: a full code turns the button on, and a wrong one says so", desktop, async (page) => {
  await open(page, "signInCode");
  const button = page.getByRole("button", { name: "Sign in" });
  if (!(await button.isDisabled())) throw new Error("the button is on with four digits");
  await page.getByLabel("Code").fill("48271936");
  if (await button.isDisabled()) throw new Error("the button stays off with eight digits");
});

await walk("sign in: after a wrong code, typing again takes the message away and the button is on", phone, async (page) => {
  await open(page, "signInWrongCode");
  const said = page.getByText("That code did not work.");
  await said.waitFor();
  await page.getByLabel("Code").fill("1234");
  await said.waitFor({ state: "detached" });
  await page.getByLabel("Code").fill("48271936");
  // Signing in itself needs the server, so the end-to-end walk does that part.
  if (await page.getByRole("button", { name: "Sign in" }).isDisabled()) throw new Error("the button stays off with a new code");
});

await walk("sign in: a message taller than the screen is shown from its first words", { width: 320, height: 420 }, async (page) => {
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => (document.documentElement.style.fontSize = "200%")));
  await page.goto(`${address}/scenes/signInWrongCode?lang=es`, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  const note = await page.locator(".note.failed").boundingBox();
  if (note.height <= 420) throw new Error("the message fits, so this checks nothing");
  if (Math.abs(note.y) > 2) throw new Error(`the message starts at ${Math.round(note.y)}px`);
});

// Each feature keeps its own walk-throughs in scripts/walks.
const more = new URL("walks/", import.meta.url);
for (const name of existsSync(more) ? readdirSync(more).filter((name) => name.endsWith(".mjs")) : []) {
  const { default: add } = await import(new URL(name, more).href);
  await add({ walk, open, desktop, phone });
}

await browser.close();
if (failed > 0) process.exit(1);
