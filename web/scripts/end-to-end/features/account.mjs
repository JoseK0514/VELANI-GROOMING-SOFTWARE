// Walks the account against the real server: a password, a forgotten one, the
// emergency code, the devices, a computer the staff share with their PINs,
// going from one person to the next, and closing a salon and an account.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import { apiOf, join, openSalon, signIn } from "../salon.mjs";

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
const third = "siete loros rojos";
const second = "cuatro gatos verdes";

async function walk() {
  // The walk gives wrong answers on purpose: a PIN until it locks, a password, and changes that ask who it is.
  const salon = await openSalon({ web, mail, password: first, refusals: [403, 409, 422, 429] });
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
  /** Asks the server from a page, the way the app does. */
  const asks = (on, path) => on.evaluate(async (path) => { const answer = await fetch(`/api/v1${path}`); return { status: answer.status, json: await answer.json().catch(() => undefined) }; }, path);
  const refusesNext = async (on, who) => {
    const { status } = await asks(on, "/me");
    if (status !== 401) throw new Error(`the next request of ${who} got ${status}`);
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
  const salons = async (on) => JSON.stringify((await asks(on, "/me")).json.memberships);
  if ((await salons(phone)) !== (await salons(page))) throw new Error("the password opens other salons than the code");
  log("ok   a wrong password is refused, the right one opens the same salons as the code, and the session ends with the browser");
  const kept = await newWindow();
  await kept.getByLabel("Email").fill(email);
  await kept.getByLabel("Password", { exact: true }).fill(first);
  await kept.getByRole("checkbox", { name: "Keep me signed in on this computer" }).click();
  await click(kept, "Sign in");
  await heading(kept, "Today");
  const days = ((await cookie(kept.context(), "velani_session")).expires - Date.now() / 1000) / 86_400;
  if (days < 29 || days > 91) throw new Error(`the browser keeps the session ${days} days`);
  log(`ok   asked to stay signed in, the browser keeps the session ${Math.round(days)} days`);

  // 2. The devices, and ending every other one.
  await more(page, /^Sonia Rosario/);
  await page.getByRole("button", { name: "Your devices" }).click();
  await heading(page, "Your devices");
  await page.getByRole("button", { name: /^Options for / }).first().waitFor();
  if ((await page.locator(".act-row").count()) !== 3) throw new Error("the list does not show the three browsers");
  if (!(await page.locator(".act-row").first().innerText()).includes("This device")) throw new Error("this device is not first");
  await picture(page, "devices");
  await click(page, "Sign out everywhere else");
  await page.getByRole("dialog").getByRole("button", { name: "Sign out everywhere else" }).click();
  await page.getByText("2 sessions ended.").waitFor();
  await refusesNext(phone, "the second browser");
  await refusesNext(kept, "the browser that stayed signed in");
  await kept.context().close();
  await phone.reload({ waitUntil: "networkidle" });
  await heading(phone, "Sign in");
  log("ok   signing out everywhere else says how many the server ended, and their next request is refused");

  // 3. An emergency code, after confirming who it is once the last proof is old.
  execFileSync("psql", [database, "-q", "-c", "update sign_in.session set \"confirmedAt\" = now() - interval '1 hour'"]);
  await more(page, /^Sonia Rosario/);
  await page.getByRole("button", { name: /^Emergency code/ }).click();
  await click(page, "Make the code");
  await page.getByRole("heading", { name: "Confirm it is you" }).waitFor();
  await page.getByRole("dialog").getByLabel("Password", { exact: true }).fill(first);
  await click(page, "Confirm");
  await page.getByRole("heading", { name: "Save this code now" }).waitFor();
  const shownCode = async (on) => (await on.locator(".recovery-code span").allInnerTexts()).join("-");
  const firstEmergency = await shownCode(page);
  await click(page, "I saved it");
  await page.getByText(/^Made on /).waitFor();
  log("ok   the server asked who it was, and the emergency code came after the password");

  // A changed password ends every other device, and the emergency code with them.
  await phone.getByLabel("Email").fill(email);
  await phone.getByLabel("Password", { exact: true }).fill(first);
  await click(phone, "Sign in");
  await heading(phone, "Today");
  await page.getByRole("button", { name: /^Password/ }).click();
  await page.getByRole("dialog").getByText("Your other devices are signed out and your emergency code stops working.").waitFor();
  await page.getByRole("dialog").getByLabel("New password").fill(third);
  // The words of a save stand ready before its end, so the answer itself says when.
  const changed = page.waitForResponse((answer) => answer.url().endsWith("/me/password") && answer.ok());
  await click(page, "Save password");
  await changed;
  await page.getByRole("heading", { name: "Make a new emergency code" }).waitFor();
  await picture(page, "new-code");
  await click(page, "Not now");
  await page.getByRole("button", { name: /^Emergency code\s*Not set/ }).waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Emergency code\s*Not set/ }).waitFor();
  await page.getByRole("button", { name: /^Password/ }).click();
  await page.getByRole("dialog").getByText("Your other devices are signed out when it changes.").waitFor();
  await click(page, "Cancel");
  log("ok   the password says that the emergency code ends, offers a new one, and the account shows none");
  await refusesNext(phone, "the browser with the old password");
  await phone.reload({ waitUntil: "networkidle" });
  await phone.getByLabel("Email").fill(email);
  await phone.getByLabel("Password", { exact: true }).fill(first);
  await click(phone, "Sign in");
  await phone.getByText("The email and password do not match.").waitFor();
  log("ok   after changing the password the other browser is out, and the old password opens nothing");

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
  await phone.getByText(/If you had an emergency code, it no longer works\.$/).waitFor();
  await click(phone, "Make an emergency code");
  await click(phone, "Make the code");
  await phone.getByRole("heading", { name: "Save this code now" }).waitFor();
  const emergency = await shownCode(phone);
  if (emergency === firstEmergency) throw new Error("the new code is the old one");
  await click(phone, "I saved it");
  await phone.getByRole("button", { name: "Make an emergency code" }).waitFor({ state: "detached" });
  await click(phone, "Continue");
  await heading(phone, "Today");
  await page.reload({ waitUntil: "networkidle" });
  await heading(page, "Sign in");
  log("ok   a forgotten password is replaced with a code, an easy one is refused first, and every other device is out");

  const newcomer = `nuevo-${Date.now()}@patitas.example`;
  const byCode = await signIn(browser, { web, mail, viewport: { width: 390, height: 844 }, email: newcomer });
  await heading(byCode.page, "No salon yet");
  const forgetful = await newWindow();
  await click(forgetful, "Forgot password?");
  await forgetful.getByLabel("Email").fill(newcomer);
  lastCode = JSON.parse(fs.readFileSync(mail, "utf8")).subject.match(/\d{8}/)?.[0];
  await click(forgetful, "Send code");
  await forgetful.getByLabel("Code").fill(await code(newcomer));
  await forgetful.getByLabel("New password").fill("cinco peces morados");
  await click(forgetful, "Save and sign in");
  await heading(forgetful, "Your new password works");
  await click(forgetful, "Continue");
  await heading(forgetful, "No salon yet");
  await refusesNext(byCode.page, "the browser signed in with the code");
  await forgetful.context().close();
  await byCode.context.close();
  log("ok   somebody who only ever used codes makes a password the same way");

  // 5. The emergency code opens the account once.
  await click(page, "Forgot password?");
  await click(page, "I cannot open my email");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Emergency code").fill(firstEmergency);
  await click(page, "Sign in");
  await page.getByText("That emergency code did not work.").waitFor();
  await page.getByLabel("Emergency code").fill(emergency.toLowerCase().replaceAll("-", " "));
  await click(page, "Sign in");
  await heading(page, "You are in");
  await picture(page, "recovered");
  await click(page, "Continue");
  // Back to the page they were on.
  await heading(page, "Account");
  const again = await newWindow();
  await click(again, "Forgot password?");
  await click(again, "I cannot open my email");
  await again.getByLabel("Email").fill(email);
  await again.getByLabel("Emergency code").fill(emergency);
  await click(again, "Sign in");
  await again.getByText("That emergency code did not work.").waitFor();
  await again.context().close();
  log("ok   the code that a password ended opens nothing, and the one made after it signs in once, offers new ways in, and is refused the second time");

  // 6. The computer becomes one the staff share.
  await salon.makeBookable();
  const luis = await join(salon, { name: "Luis Vega", email: "luis@patitas.example", refusals: [403] });
  // An owner is invited only by somebody who just proved who they are, and what was typed is sent then.
  const old = () => execFileSync("psql", [database, "-q", "-c", "update sign_in.session set \"confirmedAt\" = now() - interval '1 hour'"]);
  const people = async () => (await must("GET members", api("GET", `${base}/members`))).items;
  const proof = async (on) => {
    await on.getByRole("heading", { name: "Confirm it is you" }).waitFor();
    await on.getByLabel("Password", { exact: true }).fill(second);
    await click(on, "Confirm");
  };
  old();
  await more(page, "Team");
  await click(page, "Invite someone");
  await page.getByLabel("Name", { exact: true }).fill("Nora Díaz");
  await page.getByLabel("Email", { exact: true }).fill("nora@patitas.example");
  await page.getByRole("dialog").getByRole("switch", { name: "Owner" }).click();
  await page.getByRole("dialog").getByRole("switch", { name: "Groomer" }).click();
  await click(page, "Invite");
  await page.getByRole("heading", { name: "Confirm it is you" }).waitFor();
  await picture(page, "owner-proof");
  await page.getByRole("button", { name: "Cancel" }).last().click();
  await page.getByRole("heading", { name: "Confirm it is you" }).waitFor({ state: "detached" });
  if ((await page.getByLabel("Name", { exact: true }).inputValue()) !== "Nora Díaz") throw new Error("closing the question lost what was typed");
  if ((await people()).some((one) => one.name === "Nora Díaz")) throw new Error("an owner was invited without a proof");
  await click(page, "Invite");
  await proof(page);
  await page.getByRole("button", { name: /^Nora Díaz/ }).waitFor();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  const nora = (await people()).find((one) => one.name === "Nora Díaz");
  if (!nora?.isOwner || !nora.invitationSentAt) throw new Error("the owner was not invited after the proof");
  old();
  await page.getByRole("button", { name: /^Nora Díaz/ }).click();
  await click(page, "Send the email again");
  await proof(page);
  await page.getByText("Sent.", { exact: false }).first().waitFor();
  old();
  await page.goto(`${web}/more/team/${nora.id}`, { waitUntil: "networkidle" });
  await click(page, "Remove from the team");
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await proof(page);
  await heading(page, "Team");
  if ((await people()).find((one) => one.name === "Nora Díaz")?.status !== "removed") throw new Error("the owner is still on the team");
  log("ok   inviting, emailing and removing an owner each ask who it is, and go on with what was typed");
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

  // What controls the salon is there to read, with one line that says why and the way to the owner's own sign-in.
  const byPin = await must("GET me", api("GET", "/me"));
  if (byPin.email !== null || byPin.memberships.length !== 1) throw new Error("a PIN reads the owner's email or another salon");
  for (const [place, title] of [["team", "Team"], ["services", "Services and prices"], ["hours", "Hours"], ["agreements", "Agreements"], ["rules", "Rules"], ["salon", "Salon"]]) {
    await page.goto(`${web}/more/${place}`, { waitUntil: "networkidle" });
    await heading(page, title);
    await page.getByText(/^To change (this|the team), sign in with your email\. A PIN is not enough\.$/).waitFor();
    for (const name of ["Invite someone", "Save", "Save rules", "Add agreement", "Change the hours"]) if (await page.getByRole("button", { name, exact: true }).count()) throw new Error(`a PIN is offered ${name}`);
  }
  await page.goto(`${web}/more/team`, { waitUntil: "networkidle" });
  await picture(page, "team-by-pin");
  const named = await api("PATCH", "/me", { version: byPin.version, name: "Otra Persona" });
  if (named.status !== 403) throw new Error(`a PIN changes the name: ${named.status}`);
  const spoken = await must("the language", api("PATCH", "/me", { version: byPin.version, language: byPin.language === "es" ? "en" : "es" }));
  await must("the language back", api("PATCH", "/me", { version: spoken.version, language: byPin.language }));
  await click(page, "Sign in with email");
  await heading(page, "Sign in");
  if ((await api("GET", "/me")).status !== 401) throw new Error("the PIN's session is still open under the sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(second);
  await click(page, "Sign in");
  await heading(page, "Today");
  await page.goto(`${web}/more/team`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Invite someone" }).waitFor();
  if (await page.getByText("A PIN is not enough.").count()) throw new Error("the owner's own sign-in is told about PINs");
  await page.locator(".side").getByRole("button", { name: "Switch person" }).click();
  await heading(page, "Who is working?");
  await page.getByRole("button", { name: /^Sonia Rosario/ }).click();
  await page.getByLabel("PIN").pressSequentially("4826");
  await heading(page, "Today");
  log("ok   a PIN reads the settings and changes only its language, and one press leads to the owner's own sign-in, which changes them");

  // 8. From one person to the next, on the page and on the server.
  const client = crypto.randomUUID();
  await must("a client", api("POST", `${base}/customers`, { id: client, name: "Ana Rivera", contacts: [{ id: crypto.randomUUID(), name: "Ana Rivera", phone: "+17875550163", language: "es", mayPickUp: true }], pets: [{ id: crypto.randomUUID(), name: "Coco", species: "dog", size: "medium" }] }));
  await page.goto(`${web}/clients/${client}`, { waitUntil: "networkidle" });
  await heading(page, "Ana Rivera");
  await page.locator(".side").getByRole("button", { name: "Switch person" }).click();
  await heading(page, "Who is working?");
  if ((await page.locator("body").innerText()).includes("Ana Rivera")) throw new Error("the client of the last person still shows");
  if ((await api("GET", "/me")).status !== 401) throw new Error("the last person is still signed in on the server");
  const stored = await page.evaluate(() => Object.keys(localStorage).concat(Object.keys(sessionStorage)));
  const left = stored.filter((key) => !/(device|motion)\.|language/i.test(key));
  if (left.length) throw new Error("the browser still keeps of the last person: " + left.join(", "));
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

  // Five wrong PINs lock it. The next person is not in the way of it.
  await page.locator(".side").getByRole("button", { name: "Switch person" }).click();
  await page.getByRole("button", { name: /^Luis Vega/ }).click();
  for (let turn = 1; turn <= 5; turn += 1) {
    await page.getByLabel("PIN").pressSequentially("2468");
    await page.getByText(turn < 5 ? "That PIN is not right." : "Too many tries.").waitFor();
    if (turn < 5) await page.waitForFunction(() => document.querySelector(".pin input").value === "" && !document.querySelector(".pin input").disabled);
  }
  if (!(await page.getByLabel("PIN").isDisabled())) throw new Error("a locked PIN can still be typed");
  await page.getByText(/^.*Try again at \d/).first().waitFor();
  await click(page, "Someone else");
  await page.getByRole("button", { name: /^Sonia Rosario/ }).click();
  await page.getByLabel("PIN").pressSequentially("4826");
  await heading(page, "Today");
  log("ok   the fifth wrong PIN locks it and says until when, and another person still gets in with theirs");

  // 10. Five minutes without a touch.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.endsWith("touchedAt")) localStorage.setItem(key, String(Date.now() - 6 * 60_000));
  });
  await page.reload({ waitUntil: "networkidle" });
  await heading(page, "Who is working?");
  if ((await api("GET", "/me")).status !== 401) throw new Error("the session outlived the five minutes");
  log("ok   after five minutes without a touch the names are back and the session has ended");

  // Luis comes back with a new password. His PIN went with the old way in, and the names know it.
  await click(page, "Sign in with email");
  await click(page, "Forgot password?");
  await page.getByLabel("Email").fill("luis@patitas.example");
  await click(page, "Send code");
  await page.getByLabel("Code").fill(await code("luis@patitas.example"));
  await page.getByLabel("New password").fill("ocho nubes blancas");
  await click(page, "Save and sign in");
  await heading(page, "Your new password works");
  await page.getByText(/Your PIN no longer works either\.$/).waitFor();
  await picture(page, "lost-pin");
  await click(page, "Continue");
  await heading(page, "Today");
  await page.locator(".side").getByRole("button", { name: "Switch person" }).click();
  await heading(page, "Who is working?");
  await page.getByRole("button", { name: /^Luis Vega/ }).click();
  await page.getByText("You have no PIN yet.", { exact: false }).waitFor();
  await click(page, "Someone else");
  // His own phone was signed out with everything else, and the new password opens it.
  await luis.page.goto(web + "/", { waitUntil: "networkidle" });
  await heading(luis.page, "Sign in");
  await luis.page.getByLabel("Email").fill("luis@patitas.example");
  await luis.page.getByLabel("Password", { exact: true }).fill("ocho nubes blancas");
  await click(luis.page, "Sign in");
  await heading(luis.page, "Today");
  log("ok   a new password by email ends the person's PIN: the page says so, and the names show none yet");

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

  // Signing out while the server is away: the page lets go at once, says so, and the server is told later.
  const away = await newWindow();
  await away.getByLabel("Email").fill(email);
  await away.getByLabel("Password", { exact: true }).fill(second);
  await click(away, "Sign in");
  await heading(away, "Today");
  await away.goto(`${web}/more`, { waitUntil: "networkidle" });
  const theirsBefore = await away.context().cookies();
  const server = -Number(process.env.API_GROUP);
  process.kill(server, "SIGSTOP");
  try {
    await click(away, "Sign out");
    await away.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
    await heading(away, "Sign in");
    await away.getByText("You signed out without a connection.").waitFor();
    if (await cookie(away.context(), "velani_session")) throw new Error("the browser still opens the session");
    await picture(away, "not-told");
  } finally {
    process.kill(server, "SIGCONT");
  }
  // Another browser with the same cookie is still let in until the server is told, and never after.
  const copy = await browser.newContext();
  await copy.addCookies(theirsBefore);
  const still = async () => (await copy.request.get(`${web}/api/v1/me`)).status();
  await away.reload({ waitUntil: "networkidle" });
  await heading(away, "Sign in");
  for (let turn = 0; turn < 60 && (await still()) !== 401; turn += 1) await new Promise((done) => setTimeout(done, 250));
  if ((await still()) !== 401) throw new Error("the server was never told that they left");
  await copy.close();
  await away.context().close();
  log("ok   signing out while the server is away lets go at once, says so, and ends the session once it is back");

  // Leaving one salon keeps the account.
  const marta = await join({ ...salon, api: apiOf(phone) }, { name: "Marta Ruiz", email: "marta@patitas.example", refusals: [403] });
  await marta.page.goto(web + "/more/account", { waitUntil: "networkidle" });
  await marta.page.getByRole("button", { name: "Options for Salón Patitas" }).click();
  await marta.page.getByRole("menuitem", { name: "Leave the salon" }).click();
  await click(marta.page, "Leave the salon");
  await marta.page.getByText("Salón Patitas", { exact: true }).waitFor({ state: "detached" });
  const theirs = await asks(marta.page, "/me");
  if (theirs.status !== 200 || theirs.json.memberships.length) throw new Error("leaving the salon did not keep the account alone");
  if ((await asks(marta.page, `${base}/customers`)).status === 200) throw new Error("somebody who left still reads the clients");
  await marta.finish();
  log("ok   leaving a salon ends its access at once and keeps the account");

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

  // 13. The only owner closes the salon, deletes the account, and the answer is lost on its way.
  const other = await openSalon({ web, mail, name: "Salón Luna", refusals: [403] });
  const alone = other.page;
  await alone.goto(web + "/more/account/delete", { waitUntil: "networkidle" });
  await alone.getByRole("button", { name: "Close the salon" }).click();
  await alone.getByLabel("Write Salón Luna to close it").fill("Salón Luna");
  await alone.getByRole("dialog").getByRole("button", { name: "Close the salon" }).click();
  await alone.getByRole("dialog").waitFor({ state: "detached" });
  await click(alone, "Continue");
  await alone.getByText("Salón Luna stays closed. Nobody can open it again.").waitFor();
  let sent = 0;
  await alone.route("**/api/v1/me/deletion", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    sent += 1;
    if (sent > 1) return route.continue();
    const before = await other.context.cookies();
    await route.fetch();
    // The browser never saw this answer, so it still has the cookie.
    await other.context.addCookies(before);
    await route.abort("connectionreset");
  });
  await click(alone, "Delete my account");
  await alone.getByText("Not confirmed.").first().waitFor();
  await click(alone, "Delete my account");
  await heading(alone, "Your account is deleted");
  if (sent !== 2) throw new Error(`the deletion was sent ${sent} times`);
  await other.browser.close();
  log("ok   the only owner of a closed salon deletes the account, also when the first answer is lost");
  await salon.finish();
}

walk().catch((error) => {
  console.error("FAIL " + error.stack.split("\n").slice(0, 6).join(" "));
  process.exit(1);
});
