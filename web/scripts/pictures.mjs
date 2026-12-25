// Takes a picture of every scene, in the sizes and looks the app must hold up in.
// Usage: node scripts/pictures.mjs <address> <folder> [scene ...]
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

// Playwright comes from the machine that takes the pictures. The app does not depend on it.
const { chromium } = createRequire(import.meta.url)("playwright");

const [address, folder, ...only] = process.argv.slice(2);
if (!address || !folder) {
  console.error("Usage: node scripts/pictures.mjs <address> <folder> [scene ...]");
  process.exit(1);
}

const looks = [
  { name: "desktop-en-light", width: 1440, height: 900, language: "en", scheme: "light" },
  { name: "desktop-es-dark", width: 1440, height: 900, language: "es", scheme: "dark" },
  { name: "tablet-es-light", width: 834, height: 1112, language: "es", scheme: "light" },
  { name: "phone-en-light", width: 390, height: 844, language: "en", scheme: "light" },
  { name: "phone-es-dark", width: 390, height: 844, language: "es", scheme: "dark" },
];

const scenes = [
  "starting", "unreachable", "signIn", "signInCode", "signInWrongCode", "signInSending", "invitation", "noSalon", "createSalon",
  "salonPicker", "today", "todayLocations", "todayOwn", "todayFull", "todayEmpty", "todayLoading", "todayOffline", "todayNoLocation",
  "todayStale", "attentionList", "visit", "visitArriving", "visitCheckingIn", "visitNotSaved", "visitOvertaken", "visitPrice",
  "visitPriceNotSaved", "visitStart", "visitOwnerStart", "visitGrooming", "visitReadySheet", "visitUndo", "visitReady", "visitUnread",
  "calendar", "more",
].filter((scene) => only.length === 0 || only.includes(scene));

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
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${folder}/${scene}-${look.name}.png` });
  }
  await context.close();
}
await browser.close();
console.log(`${scenes.length * looks.length} pictures in ${folder}.`);
if (problems > 0) process.exit(1);
