// Walks the web app against the real server in a browser: sign in with a real
// code, create a salon, book a pet, take the visit from arrival to ready and
// sign out. It also checks where the session lives and that another site
// cannot use it. `run.sh` beside this file starts everything it needs.
// Usage: CAPTURE_FILE=<file the email stand-in writes> node walk.mjs <web address> [folder for pictures]
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const web = process.argv[2];
const shots = process.argv[3];
const mail = process.env.CAPTURE_FILE;
if (!web || !mail) {
  console.error("Usage: CAPTURE_FILE=<file> node walk.mjs <web address> [folder for pictures]");
  process.exit(1);
}
const log = (line) => console.log(line);

async function walk() {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: "en-US", timezoneId: "America/Puerto_Rico" });
  const page = await context.newPage();
  const picture = async (name) => {
    if (shots) await page.screenshot({ path: `${shots}/${name}` });
  };
  // Asking who is signed in while nobody is gets a 401, and the browser logs it. Anything else it logs is a fault.
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !m.text().includes("status of 401") && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  const api = (method, path, body, headers = {}) =>
    page.evaluate(
      async ([method, path, body, headers]) => {
        const response = await fetch(`/api/v1${path}`, {
          method,
          headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers },
          body: body ? JSON.stringify(body) : undefined,
        });
        const text = await response.text();
        let json;
        try { json = JSON.parse(text); } catch { json = text; }
        return { status: response.status, json };
      },
      [method, path, body, headers],
    );
  const must = (what, answer, ...ok) => {
    if (!ok.includes(answer.status)) throw new Error(`${what}: ${answer.status} ${JSON.stringify(answer.json).slice(0, 400)}`);
    log(`ok   ${what} (${answer.status})`);
    return answer.json;
  };

  // 1. Sign in with a real code from the real server.
  await page.goto(web + "/", { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  await page.getByLabel("Email").fill(`sonia-${Date.now()}@patitas.example`);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByRole("heading", { name: "Enter your code" }).waitFor();
  const code = JSON.parse(fs.readFileSync(mail, "utf8")).subject.match(/\d{8}/)[0];
  log("ok   the server made a code and handed it to the email stand-in");
  await page.getByLabel("Code").fill("00000000");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("That code did not work.").waitFor();
  log("ok   a wrong code is refused, in the app's own words");
  await page.getByLabel("Code").fill(code);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "No salon yet" }).waitFor();
  log("ok   signed in, and a person with no salon lands on No salon yet");

  // 2. Where the session lives.
  const cookies = await context.cookies();
  const session = cookies.find((c) => c.name.includes("velani_session"));
  if (!session) throw new Error("no session cookie");
  log(`ok   session cookie ${session.name}: httpOnly=${session.httpOnly} secure=${session.secure} sameSite=${session.sameSite} path=${session.path}`);
  const seen = await page.evaluate(() => ({ cookie: document.cookie, stored: JSON.stringify(localStorage) + JSON.stringify(sessionStorage) }));
  if (seen.cookie.includes("velani") || /token|bearer/i.test(seen.stored)) throw new Error("the page can read the session");
  log("ok   scripts on the page cannot read the session, and nothing about it is in storage");
  const me = must("GET me through the web", await api("GET", "/me"), 200);
  if (JSON.stringify(me).includes(session.value)) throw new Error("the token came back in an answer");

  // 3. Create a salon in the app.
  await page.getByRole("button", { name: "Create a new salon" }).click();
  await page.getByLabel("Your name").fill("Sonia Rosario");
  await page.getByLabel("Salon name").fill("Salón Patitas");
  await page.getByRole("button", { name: "Create salon" }).click();
  await page.getByRole("heading", { name: "Want a password?" }).waitFor();
  await page.getByRole("button", { name: "Not now" }).click();
  await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
  await page.waitForLoadState("networkidle");
  await picture("1-first-day.png");
  log("ok   the salon was created and Today opened: " + (await page.locator(".center h2, .center p").allInnerTexts()).join(" / "));

  // 4. Book a pet for today, through the same door the app uses.
  const who = must("GET me", await api("GET", "/me"), 200);
  const business = who.memberships?.[0] ?? who.salons?.[0] ?? who.businesses?.[0];
  const b = business.businessId ?? business.id;
  const locations = must("GET locations", await api("GET", `/businesses/${b}/locations`), 200);
  const location = (locations.items ?? locations.locations ?? locations)[0];
  log("     location: " + JSON.stringify(location).slice(0, 300));
  const members = must("GET members", await api("GET", `/businesses/${b}/members`), 200);
  const member = (members.items ?? members.members ?? members)[0];
  const key = () => ({ "idempotency-key": randomUUID() });
  const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensAt: "00:00", closesAt: "23:59" }));
  must("PUT hours", await api("PUT", `/businesses/${b}/locations/${location.id}/hours`, { version: location.version, hours: week }, key()), 200, 204);
  const service = randomUUID(), customer = randomUUID(), contact = randomUUID(), pet = randomUUID(), appointment = randomUUID();
  must("POST service", await api("POST", `/businesses/${b}/services`, {
    id: service, nameEn: "Full groom", nameEs: "Grooming completo", kind: "main", bathMinutes: 30, finishMinutes: 60,
    prices: ["small", "medium", "large", "extra_large"].map((size) => ({ size, priceFromCents: 4500, priceToCents: 6000 })),
  }, key()), 200, 201);
  must("POST customer and pet", await api("POST", `/businesses/${b}/customers`, {
    id: customer, name: "Ana Rivera",
    contacts: [{ id: contact, name: "Ana Rivera", phone: "+17875550163", language: "es", mayPickUp: true }],
    pets: [{ id: pet, name: "Coco", species: "dog", size: "medium" }],
  }, key()), 200, 201);
  const full = must("GET member", await api("GET", `/businesses/${b}/members/${member.id}`), 200);
  log("     member: " + JSON.stringify(full).slice(0, 300));
  const groomer = must("PATCH member to groomer", await api("PATCH", `/businesses/${b}/members/${member.id}`, { version: full.version, isGroomer: true }, key()), 200);
  const working = must("PUT shifts", await api("PUT", `/businesses/${b}/members/${member.id}/shifts`, {
    version: groomer.version,
    shifts: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ id: randomUUID(), locationId: location.id, weekday, startsAt: "00:00", endsAt: "23:59" })),
  }, key()), 200, 204);
  must("PUT services performed", await api("PUT", `/businesses/${b}/members/${member.id}/services`, { version: working.version, serviceIds: [service] }, key()), 200, 204);
  const zone = location.timeZone;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date());
  const soon = new Date(Math.ceil(Date.now() / 60_000) * 60_000 + 5 * 60_000).toISOString();
  must("POST appointment", await api("POST", `/businesses/${b}/appointments`, {
    id: appointment, locationId: location.id, petId: pet, serviceIds: [service], groomerId: member.id, serviceDate: today, dropOff: { exactTime: soon },
  }, key()), 200, 201);

  // 5. Take the visit from arrival to ready in the app.
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Coco/ }).click();
  await page.getByRole("heading", { level: 1, name: "Coco" }).waitFor();
  await page.getByText("History").waitFor();
  await picture("2-arriving.png");
  await page.getByRole("button", { name: "Check in", exact: true }).click();
  await page.getByRole("button", { name: "Confirm price" }).waitFor();
  log("ok   Check in: the server confirmed, and the next step is Confirm price");
  await page.getByText("Places taken: 1 of 4").waitFor({ timeout: 5000 });
  if (await page.getByText("Needs attention").isVisible()) throw new Error("Not confirmed still shows after check-in");
  log("ok   Today caught up at once: Places taken: 1 of 4, and nothing left under Needs attention");
  await page.getByRole("button", { name: "Confirm price" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Raise/ }).click();
  await picture("3-price.png");
  await dialog.getByRole("radio", { name: "In person" }).click();
  await dialog.getByText("Ana Rivera accepts $50.00 in person.").waitFor();
  await dialog.getByRole("button", { name: "Accept $50.00" }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByRole("button", { name: /Start/ }).waitFor();
  log("ok   Confirm price: $50.00 accepted and saved; next step: " + (await page.locator(".visit-foot button").innerText()));
  await page.locator(".visit-foot button").click();
  if (await page.getByRole("dialog").isVisible().catch(() => false)) {
    await page.getByRole("dialog").getByLabel("Reason").fill("Client will bring the record at pickup");
    await page.getByRole("dialog").getByRole("button", { name: "Start grooming" }).click();
  }
  await page.getByRole("button", { name: "Mark ready" }).waitFor();
  log("ok   Start grooming: confirmed");
  await page.getByRole("button", { name: "Mark ready" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Mark ready" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByText(/Ready since/).first().waitFor();
  await page.waitForLoadState("networkidle");
  await picture("4-ready.png");
  log("ok   Mark ready: confirmed. The list shows: " + (await page.locator("button.row", { hasText: "Coco" }).first().innerText()).replace(/\n/g, " | "));

  // The owner lowers the price of a ready pet, sends it back to grooming, and marks it ready again.
  await page.getByRole("button", { name: /^Options for/ }).first().click();
  await page.getByRole("menuitem", { name: "Lower the price" }).click();
  await dialog.getByLabel("Take off").fill("5");
  await dialog.getByLabel("Reason").fill("Waited too long");
  await dialog.getByRole("radio", { name: "By phone" }).click();
  await dialog.getByRole("button", { name: "Lower to $45.00" }).click();
  await dialog.waitFor({ state: "detached" });
  await page.locator(".visit-body, main").getByText("$45.00").first().waitFor();
  log("ok   Lower the price: $45.00 saved after the pet was ready");
  await page.getByRole("button", { name: /^Options for/ }).first().click();
  await page.getByRole("menuitem", { name: "Return to grooming" }).click();
  await dialog.getByRole("radio", { name: "Needs more work" }).click();
  await dialog.getByRole("button", { name: "Return to grooming" }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Mark ready" }).click();
  await dialog.getByRole("button", { name: "Mark ready" }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByText(/Ready since/).first().waitFor();
  log("ok   Return to grooming: saved with its reason, and marked ready again");
  await page.locator(".name-link", { hasText: "Coco" }).click();
  await page.waitForURL(/\/clients\/.+\/pets\//);
  await page.getByRole("heading", { level: 1, name: "Coco" }).waitFor();
  await page.goBack();
  await page.getByText(/Ready since/).first().waitFor();
  log("ok   the pet's name opens its page, and Back returns to the visit");

  // 6. A reload keeps the person signed in, on the same visit, with what the server holds.
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { level: 1, name: "Coco" }).waitFor();
  await page.getByText(/Ready since/).first().waitFor();
  log("ok   after a reload: still signed in, same address, same visit, still Ready");
  const history = await page.locator(".history").allInnerTexts();
  log("     history: " + history.map((h) => h.replace(/\n/g, " ")).join(" ; "));

  // 7. A request another site makes with this person's cookie is refused.
  const foreign = await context.request.post(web + `/api/v1/businesses/${b}/appointments/${appointment}/check-in/undo`, {
    headers: { origin: "https://evil.example", "content-type": "application/json", "idempotency-key": randomUUID() },
    data: { reason: "x" },
  });
  if (foreign.status() !== 403) throw new Error(`a foreign site got ${foreign.status()}`);
  log("ok   a request from another site with this cookie is refused (403)");

  // 8. Sign out.
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  // The page leaves at once, and the answer that takes the cookie away comes a moment later.
  const answered = page.waitForResponse((r) => r.request().method() === "DELETE" && r.url().endsWith("/auth/sessions/current"));
  await page.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  await (await answered).finished();
  const left = (await context.cookies()).find((c) => c.name.includes("velani_session"));
  if (left) throw new Error("the cookie is still there after signing out");
  const after = await api("GET", "/me");
  if (after.status !== 401) throw new Error("still signed in after signing out");
  log("ok   Sign out: the cookie is gone and the server no longer knows the session");

  // 9. A file of the app that does not arrive. The page keeps its policy, speaks the person's language and loads again.
  for (const [locale, title, again, signIn] of [
    ["en-US", "The app did not load", "Try again", "Sign in"],
    ["es-PR", "La app no cargó", "Intentar de nuevo", "Iniciar sesión"],
  ]) {
    const broken = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale });
    const tab = await broken.newPage();
    const blocked = [];
    tab.on("console", (m) => /Content Security Policy/i.test(m.text()) && blocked.push(m.text()));
    // The page names the files it starts with. The app itself comes after them.
    const first = await (await broken.request.get(web + "/")).text();
    const isLater = (url) => url.pathname.endsWith(".js") && !first.includes(url.pathname);
    await tab.route(isLater, (route) => route.abort());
    await tab.goto(web + "/");
    await tab.getByRole("heading", { name: title }).waitFor();
    if ((await tab.locator("html").getAttribute("lang")) !== locale.slice(0, 2)) throw new Error("the page that did not load has another language");
    if (shots) await tab.screenshot({ path: `${shots}/5-not-loaded-${locale}.png` });
    await tab.unroute(isLater);
    await tab.getByRole("button", { name: again }).click();
    await tab.getByRole("heading", { name: signIn, exact: true }).waitFor();
    if (blocked.length) throw new Error("the policy blocked: " + blocked.join(" | "));
    await broken.close();
  }
  log("ok   when a file does not load, the page says so in the person's language and loads again");

  await browser.close();
  if (errors.length) throw new Error("the browser reported: " + errors.join(" | "));
  log("ok   the browser reported no errors");
}

walk().catch((error) => {
  console.error("FAIL " + error.message.split("\n").slice(0, 3).join(" "));
  process.exit(1);
});
