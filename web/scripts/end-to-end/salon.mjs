// What each feature's walk needs before its own part: a person signed in
// through the real screens, and a salon that can take bookings.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");

const must = async (what, answer, ...ok) => {
  const got = await answer;
  if (!(ok.length ? ok : [200, 201, 204]).includes(got.status)) throw new Error(`${what}: ${got.status} ${JSON.stringify(got.json).slice(0, 400)}`);
  return got.json;
};

/** A drop-off today, some minutes from now. In the last minutes of the salon's day it is that long ago, as tomorrow would be another day. */
export const soonToday = (zone, minutes = 5) => {
  const day = (at) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(at);
  const minute = Math.ceil(Date.now() / 60_000) * 60_000;
  const later = new Date(minute + minutes * 60_000);
  return (day(later) === day(new Date()) ? later : new Date(minute - minutes * 60_000)).toISOString();
};

/** Calls the server from a page the way the app does, with the cookie of whoever is signed in there. */
export const apiOf = (page) => (method, path, body) =>
  page.evaluate(
    async ([method, path, body, key]) => {
      const response = await fetch(`/api/v1${path}`, {
        method,
        headers: { ...(body ? { "content-type": "application/json" } : {}), ...(method === "GET" ? {} : { "idempotency-key": key }) },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await response.text();
      return { status: response.status, json: text ? JSON.parse(text) : undefined };
    },
    [method, path, body, randomUUID()],
  );

/** Signs a person in through the screens, in a browser window of their own. */
export async function signIn(browser, { web, mail, viewport, email, refusals = [] }) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: "en-US", timezoneId: "America/Puerto_Rico" });
  const page = await context.newPage();
  const errors = [];
  // Asking who is signed in while nobody is gets a 401, and the browser logs it.
  const expected = [401, ...refusals].map((status) => `status of ${status}`);
  page.on("console", (m) => m.type() === "error" && !expected.some((one) => m.text().includes(one)) && errors.push(`${m.text()} ${m.location().url}`));
  page.on("pageerror", (e) => errors.push(e.message));
  const api = apiOf(page);
  await page.goto(web + "/", { waitUntil: "networkidle" });
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByRole("heading", { name: "Enter your code" }).waitFor();
  await page.getByLabel("Code").fill(JSON.parse(fs.readFileSync(mail, "utf8")).subject.match(/\d{8}/)[0]);
  await page.getByRole("button", { name: "Sign in" }).click();
  return { context, page, errors, api };
}

/** Invites a groomer, who signs in with their own browser window and joins. `finish` fails if that window logged an error. */
export async function join({ page, web, mail, api, base }, { name, email, refusals }) {
  const id = randomUUID();
  await must("invite", api("POST", `${base}/members`, { id, name, email, isOwner: false, isFrontDesk: false, isGroomer: true }));
  const theirs = await signIn(page.context().browser(), { web, mail, viewport: { width: 390, height: 844 }, email, refusals });
  await theirs.page.getByRole("button", { name: /^Join / }).click();
  // Offered once, after the first code. These walks are about something else.
  await theirs.page.getByRole("button", { name: "Not now" }).click();
  await theirs.page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
  const { version } = await must("GET member", api("GET", `${base}/members/${id}`));
  const finish = async () => {
    await theirs.context.close();
    if (theirs.errors.length) throw new Error(`the browser of ${name} reported: ` + theirs.errors.join(" | "));
  };
  return { id, version, page: theirs.page, finish };
}

/**
 * Signs a new owner in and creates their salon in the app.
 *
 * `api` calls the server the way the app does, through the web's own address
 * with the person's cookie. `must` fails the walk when an answer has another
 * status. `finish` closes the browser and fails if it logged an error.
 * `refusals` are the statuses the walk makes the server refuse with, which the
 * browser logs too.
 */
export async function openSalon({ web, mail, viewport = { width: 1440, height: 900 }, name = "Salón Patitas", refusals = [], password }) {
  const browser = await chromium.launch();
  const email = `owner-${randomUUID().slice(0, 8)}@patitas.example`;
  const { context, page, errors, api } = await signIn(browser, { web, mail, viewport, email, refusals });
  const log = (line) => console.log(line);
  await page.getByRole("button", { name: "Create a new salon" }).click();
  await page.getByLabel("Your name").fill("Sonia Rosario");
  await page.getByLabel("Salon name").fill(name);
  await page.getByRole("button", { name: "Create salon" }).click();
  await page.getByRole("heading", { name: "Want a password?" }).waitFor();
  if (password) {
    await page.getByLabel("New password").fill(password);
    await page.getByRole("button", { name: "Save password" }).click();
  } else {
    await page.getByRole("button", { name: "Not now" }).click();
  }
  await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();

  const me = await must("GET me", api("GET", "/me"));
  const businessId = me.memberships[0].businessId;
  const base = `/businesses/${businessId}`;
  const location = (await must("GET locations", api("GET", `${base}/locations`))).items[0];
  const member = (await must("GET members", api("GET", `${base}/members`))).items[0];

  /** Opens the salon every hour of the week, with one service and the owner as its groomer. */
  const makeBookable = async () => {
    const days = [0, 1, 2, 3, 4, 5, 6];
    const serviceId = randomUUID();
    await must("hours", api("PUT", `${base}/locations/${location.id}/hours`, { version: location.version, hours: days.map((weekday) => ({ weekday, opensAt: "00:00", closesAt: "23:59" })) }));
    await must("service", api("POST", `${base}/services`, {
      id: serviceId, nameEn: "Full groom", nameEs: "Grooming completo", kind: "main", bathMinutes: 30, finishMinutes: 60,
      prices: ["small", "medium", "large", "extra_large"].map((size) => ({ size, priceFromCents: 4500, priceToCents: 6000 })),
    }));
    const full = await must("member", api("GET", `${base}/members/${member.id}`));
    const groomer = await must("groomer", api("PATCH", `${base}/members/${member.id}`, { version: full.version, isGroomer: true }));
    const working = await must("shifts", api("PUT", `${base}/members/${member.id}/shifts`, {
      version: groomer.version,
      shifts: days.map((weekday) => ({ id: randomUUID(), locationId: location.id, weekday, startsAt: "00:00", endsAt: "23:59" })),
    }));
    await must("performs", api("PUT", `${base}/members/${member.id}/services`, { version: working.version, serviceIds: [serviceId] }));
    return { serviceId };
  };

  const finish = async () => {
    await browser.close();
    if (errors.length) throw new Error("the browser reported: " + errors.join(" | "));
    log("ok   the browser reported no errors");
  };
  return { web, mail, email, browser, page, context, api, must, log, base, businessId, location, member, makeBookable, finish };
}
