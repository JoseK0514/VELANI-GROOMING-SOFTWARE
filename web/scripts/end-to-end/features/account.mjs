// Walks the account against the real server: a password, a forgotten one, the
// emergency code, the devices, a computer the staff share with their PINs,
// going from one person to the next, and closing a salon and an account.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import { join, openSalon } from "../salon.mjs";

createRequire(import.meta.url)("playwright");
const [web, shots] = process.argv.slice(2);
const mail = process.env.CAPTURE_FILE;
const database = (process.env.MIGRATION_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/postgres").replace(/[^/]+$/, process.env.E2E_DATABASE ?? "velani_e2e");
/** The newest code sent to one email. The server answers before it sends one, so that the time it takes tells nobody who has an account. */
async function code(to) {
  for (let turn = 0; turn < 50; turn += 1) {
    try {
      const letter = JSON.parse(fs.readFileSync(mail, "utf8"));
      const digits = letter.to === to && letter.subject.match(/\d{8}/)?.[0];
      if (digits && digits !== lastCode) return (lastCode = digits);
    } catch {
      // It is being written.
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`no code came for ${to}`);
}
let lastCode;
const first = "tres perros azules";
const second = "cuatro gatos verdes";

async function walk() {
  // The walk gives wrong answers on purpose: a PIN, a password, and changes that ask who it is.
  const salon = await openSalon({ web, mail, password: first, refusals: [403, 409, 422] });
  const { page, context, browser, email, api, must, log, base } = salon;
  const heading = (on, name) => on.getByRole("heading", { level: 1, name }).waitFor();
  const click = (on, name) => on.getByRole("button", { name, exact: true }).click();
  const picture = async (on, name) => shots && (await on.screenshot({ path: `${shots}/account-${name}.png` }));
  const newWindow = async () => {
    const own = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-US", timezoneId: "America/Puerto_Rico" });
    const tab = await own.newPage();
    await tab.goto(web + "/", { waitUntil: "networkidle" });
    return tab;
  };
  const cookie = async (on, name) => (await on.cookies()).find((one) => one.name.endsWith(name));
  const more = async (on, name) => {
    await on.goto(web + "/more", { waitUntil: "networkidle" });
    await on.getByRole("button", { name }).first().click();
  };
  log("ok   the first password was offered after the salon was made, and saved");

  // 1. The password opens a second browser, and a wrong one says nothing about which was wrong.
  const phone = await newWindow();
  await phone.getByLabel("Email").fill(email);
  await phone.getByLabel("Password", { exact: true }).fill("no es esta de verdad");
  await click(phone, "Sign in");
  await phone.getByText("The email and password do not match.").waitFor();
  await phone.getByLabel("Password", { exact: true }).fill(first);
  await click(phone, "Sign in");
  await heading(phone, "Today");
  if ((await cookie(phone.context(), "velani_session")).expires !== -1) throw new Error("the browser keeps a session nobody asked to keep");
  log("ok   a wrong password is refused, the right one signs in, and the session ends with the browser");

  // 2. The devices, and ending every other one.
  await more(page, /^Sonia Rosario/);
  await page.getByRole("button", { name: "Your devices" }).click();
  await heading(page, "Your devices");
  await page.getByRole("button", { name: /^Options for / }).waitFor();
  if ((await page.locator(".act-row").count()) !== 2) throw new Error("the list does not show the two browsers");
  if (!(await page.locator(".act-row").first().innerText()).includes("This device")) throw new Error("this device is not first");
  await picture(page, "devices");
  await click(page, "Sign out everywhere else");
  await page.getByRole("dialog").getByRole("button", { name: "Sign out everywhere else" }).click();
  await page.getByText("1 session ended.").waitFor();
  await phone.reload({ waitUntil: "networkidle" });
  await heading(phone, "Sign in");
  log("ok   signing out everywhere else says how many the server ended, and the other browser is out");

  // 3. An emergency code, after confirming who it is once the last proof is old.
  execFileSync("psql", [database, "-q", "-c", "update sign_in.session set \"confirmedAt\" = now() - interval '1 hour'"]);
  await more(page, /^Sonia Rosario/);
  await page.getByRole("button", { name: /^Emergency code/ }).click();
  await click(page, "Make the code");
  await page.getByRole("heading", { name: "Confirm it is you" }).waitFor();
  await page.getByRole("dialog").getByLabel("Password", { exact: true }).fill(first);
  await click(page, "Confirm");
  await page.getByRole("heading", { name: "Save this code now" }).waitFor();
  const emergency = (await page.locator(".recovery-code span").allInnerTexts()).join("-");
  await click(page, "I saved it");
  await page.getByText(/^Made on /).waitFor();
  log("ok   the server asked who it was, and the emergency code came after the password");

  // 4. A forgotten password. An email nobody has reads the same as one somebody does.
  await click(phone, "Forgot password?");
  await phone.getByLabel("Email").fill("nobody@patitas.example");
  await click(phone, "Send code");
  await phone.getByText("If nobody@patitas.example has an account, a code is on its way.").waitFor();
  await click(phone, "Use another email");
  await click(phone, "Forgot password?").catch(() => undefined);
  await phone.getByLabel("Email").fill(email);
  await click(phone, "Send code");
  await phone.getByText(`If ${email} has an account, a code is on its way.`).waitFor();
  await phone.getByLabel("Code").fill(await code(email));
  await phone.getByLabel("New password").fill("password123");
  await click(phone, "Save and sign in");
  await phone.getByText("That password is easy to guess.").waitFor();
  await phone.getByLabel("New password").fill(second);
  await click(phone, "Save and sign in");
  await heading(phone, "Your new password works");
  await click(phone, "Continue");
  await heading(phone, "Today");
  await page.reload({ waitUntil: "networkidle" });
  await heading(page, "Sign in");
  log("ok   a forgotten password is replaced with a code, an easy one is refused first, and every other device is out");

  // 5. The emergency code opens the account once.
  await click(page, "Forgot password?");
  await click(page, "I cannot open my email");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Emergency code").fill(emergency.toLowerCase().replaceAll("-", " "));
  await click(page, "Sign in");
  await heading(page, "You are in");
  await picture(page, "recovered");
  await click(page, "Continue");
  // Back to the page they were on.
  await heading(page, "Account");
  log("ok   the emergency code signs in, and offers new ways in");

  // 6. The computer becomes one the staff share.
  await salon.makeBookable();
  const luis = await join(salon, { name: "Luis Vega", email: "luis@patitas.example", refusals: [403] });
  await more(page, "Shared devices");
  await click(page, "Share this computer");
  await page.getByLabel("Name of this device").fill("Front desk");
  await page.getByLabel("Your own PIN, to get back in").fill("4826");
  await picture(page, "share");
  await page.getByRole("dialog").getByRole("button", { name: "Share this computer" }).click();
  await heading(page, "Who is working?");
  if (await cookie(context, "velani_session")) throw new Error("the owner is still signed in on the shared computer");
  const device = await cookie(context, "pombop_device");
  if (!device?.httpOnly) throw new Error("the page can read the shared device's secret");
  await picture(page, "names");
  log("ok   sharing signs the owner out, and the names show");

  // 7. A PIN opens the salon as that person, without their account.
  await page.getByRole("button", { name: /^Sonia Rosario/ }).click();
  await page.getByLabel("PIN").fill("1111");
  await page.getByText("That PIN is not right.").waitFor();
  await page.getByLabel("PIN").pressSequentially("4826");
  await heading(page, "Today");
  const refused = await api("GET", "/me/security");
  if (refused.status !== 403) throw new Error(`a PIN reads the account: ${refused.status}`);
  await page.goto(web + "/more/account", { waitUntil: "networkidle" });
  if (await page.getByRole("button", { name: "Delete account" }).count()) throw new Error("a PIN opens the account page");
  log("ok   a wrong PIN is refused, the right one opens the salon, and the account stays closed to it");

  // 8. From one person to the next, on the page and on the server.
  const client = crypto.randomUUID();
  await must("a client", api("POST", `${base}/customers`, { id: client, name: "Ana Rivera", contacts: [{ id: crypto.randomUUID(), name: "Ana Rivera", phone: "+17875550163", language: "es", mayPickUp: true }], pets: [{ id: crypto.randomUUID(), name: "Coco", species: "dog", size: "medium" }] }));
  await page.goto(`${web}/clients/${client}`, { waitUntil: "networkidle" });
  await heading(page, "Ana Rivera");
  await page.locator(".side").getByRole("button", { name: "Switch person" }).click();
  await heading(page, "Who is working?");
  if ((await page.locator("body").innerText()).includes("Ana Rivera")) throw new Error("the client of the last person still shows");
  if ((await api("GET", "/me")).status !== 401) throw new Error("the last person is still signed in on the server");
  await page.goBack();
  await page.waitForTimeout(800);
  if ((await page.locator("body").innerText()).includes("Ana Rivera")) throw new Error("the back button shows the last person's client");
  log("ok   Switch person: the client is gone, the server ended the session, and going back shows nothing");

  // 9. Somebody without a PIN makes one with their own sign-in.
  await page.goto(web + "/", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Luis Vega/ }).click();
  await click(page, "Make my PIN");
  await page.getByLabel("Email").fill("luis@patitas.example");
  await click(page, "Email me a code");
  await heading(page, "Enter your code");
  await page.getByLabel("Code").fill(await code("luis@patitas.example"));
  await click(page, "Sign in");
  await heading(page, "Choose your PIN");
  await page.getByLabel("New PIN").fill("7391");
  await click(page, "Save and open");
  await heading(page, "Today");
  const me = await must("GET me", api("GET", "/me"));
  if (me.session.kind !== "staff") throw new Error("a personal session stayed on the shared computer");
  log("ok   a person without a PIN signs in once, chooses it, and is in with it alone");

  // 10. Five minutes without a touch.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.endsWith("touchedAt")) localStorage.setItem(key, String(Date.now() - 6 * 60_000));
  });
  await page.reload({ waitUntil: "networkidle" });
  await heading(page, "Who is working?");
  if ((await api("GET", "/me")).status !== 401) throw new Error("the session outlived the five minutes");
  log("ok   after five minutes without a touch the names are back and the session has ended");

  // 11. The owner takes the computer off the list from their phone.
  await phone.goto(web + "/more/shared", { waitUntil: "networkidle" });
  if (await phone.getByRole("heading", { name: "Sign in" }).count()) {
    await phone.getByLabel("Email").fill(email);
    await phone.getByLabel("Password", { exact: true }).fill(second);
    await click(phone, "Sign in");
  }
  await heading(phone, "Shared devices");
  await phone.getByRole("button", { name: "Options for Front desk" }).click();
  await phone.getByRole("menuitem", { name: "Remove" }).click();
  await phone.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await phone.getByText("No device is shared yet.").waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await page.getByText("This device is no longer shared.").waitFor();
  log("ok   removed by the owner, the computer forgets the salon and says so");

  // 12. Closing the salon, opening it again, and deleting the account.
  await phone.goto(web + "/more/account/delete", { waitUntil: "networkidle" });
  await phone.getByText("You are its only owner.").waitFor();
  if (!(await phone.getByRole("button", { name: "Continue" }).isDisabled())) throw new Error("the only owner can go on");
  const close = async () => {
    await phone.getByRole("button", { name: "Close the salon" }).click();
    await phone.getByLabel("Write Salón Patitas to close it").fill("salón patitas");
    await phone.getByRole("dialog").getByRole("button", { name: "Close the salon" }).click();
    await phone.getByText(/You can open it again until/).first().waitFor();
  };
  await close();
  await luis.page.getByRole("button", { name: "Calendar" }).click();
  await luis.page.getByRole("heading", { level: 1, name: "Salón Patitas is closed" }).waitFor();
  log("ok   closing the salon tells whoever is in it");
  await phone.goto(web + "/", { waitUntil: "networkidle" });
  await phone.getByRole("button", { name: /^Open Salón Patitas again/ }).click();
  await heading(phone, "Today");
  log("ok   the owner opens it again");
  await phone.goto(web + "/more/account/delete", { waitUntil: "networkidle" });
  await phone.getByRole("button", { name: "Make someone else an owner" }).click();
  await phone.getByRole("dialog").getByText("Luis Vega").waitFor();
  await phone.getByRole("dialog").getByRole("button", { name: "Make owner" }).click();
  await phone.getByText("Luis Vega is an owner now.").first().waitFor();
  await phone.getByRole("dialog").waitFor({ state: "detached" });
  await click(phone, "Continue");
  await heading(phone, "Delete your account?");
  await picture(phone, "delete");
  await click(phone, "Delete my account");
  await heading(phone, "Your account is deleted");
  if (await cookie(phone.context(), "velani_session")) throw new Error("the cookie outlived the account");
  await click(phone, "Done");
  await phone.getByLabel("Email").fill(email);
  await phone.getByLabel("Password", { exact: true }).fill(second);
  await click(phone, "Sign in");
  await phone.getByText("The email and password do not match.").waitFor();
  log("ok   after handing the salon over, the account is deleted and its password opens nothing");

  await luis.page.goto(web + "/", { waitUntil: "networkidle" });
  await heading(luis.page, "Today");
  await luis.finish();
  await salon.finish();
}

walk().catch((error) => {
  console.error("FAIL " + error.stack.split("\n").slice(0, 6).join(" "));
  process.exit(1);
});
