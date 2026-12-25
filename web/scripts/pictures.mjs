// Takes a picture of every scene, in the sizes and looks the app must hold up in.
// Usage: node scripts/pictures.mjs <address> <folder> [group or scene ...]
// TIGHT=1 takes the places with the least room instead: the narrowest phone,
// its largest text, a phone on its side, and one with its keyboard open.
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

// Playwright comes from the machine that takes the pictures. The app does not depend on it.
const { chromium } = createRequire(import.meta.url)("playwright");

const [address, folder, ...only] = process.argv.slice(2);
if (!address || !folder) {
  console.error("Usage: node scripts/pictures.mjs <address> <folder> [group or scene ...]");
  process.exit(1);
}

const everyday = [
  { name: "desktop-en-light", width: 1440, height: 900, language: "en", scheme: "light" },
  { name: "desktop-es-dark", width: 1440, height: 900, language: "es", scheme: "dark" },
  { name: "tablet-es-light", width: 834, height: 1112, language: "es", scheme: "light" },
  { name: "phone-en-light", width: 390, height: 844, language: "en", scheme: "light" },
  { name: "phone-es-dark", width: 390, height: 844, language: "es", scheme: "dark" },
];
const tight = [
  { name: "small-es-light", width: 320, height: 568, language: "es", scheme: "light" },
  { name: "small-es-largest", width: 320, height: 568, language: "es", scheme: "light", text: "200%" },
  { name: "sideways-en-dark", width: 844, height: 390, language: "en", scheme: "dark" },
  { name: "keyboard-es-light", width: 390, height: 460, language: "es", scheme: "light" },
];
const looks = process.env.TIGHT ? tight : everyday;

// One list for each part of the app. Name a list, such as "clients", or single scenes; without either, all.
const lists = new URL("scenes/", import.meta.url);
const groups = Object.fromEntries(
  readdirSync(lists).map((name) => [name.replace(/\.txt$/, ""), readFileSync(new URL(name, lists), "utf8").split("\n").filter(Boolean)]),
);
const scenes = only.length === 0 ? Object.values(groups).flat() : only.flatMap((name) => groups[name] ?? [name]);

mkdirSync(folder, { recursive: true });
const browser = await chromium.launch();
let problems = 0;
for (const look of looks) {
  const context = await browser.newContext({
    viewport: { width: look.width, height: look.height },
    deviceScaleFactor: 2,
    colorScheme: look.scheme,
    reducedMotion: "reduce",
    locale: look.language === "es" ? "es-PR" : "en-US",
    timezoneId: "America/Puerto_Rico",
  });
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") {
      problems += 1;
      console.error(`${look.name}: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => {
    problems += 1;
    console.error(`${look.name}: ${error.message}`);
  });
  for (const scene of scenes) {
    await page.goto(`${address}/scenes/${scene}?lang=${look.language}`, { waitUntil: "networkidle" });
    if (look.text) await page.evaluate((size) => (document.documentElement.style.fontSize = size), look.text);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${folder}/${scene}-${look.name}.png` });
  }
  await context.close();
}
await browser.close();
console.log(`${scenes.length * looks.length} pictures in ${folder}.`);
if (problems > 0) process.exit(1);
