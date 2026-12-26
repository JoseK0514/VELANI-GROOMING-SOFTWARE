/** Signing in, the account, and a device the staff share, as far as they go without a server. */
export default async function account({ walk, open, desktop, phone }) {
  await walk("sign in: password managers find a real form, and the password can be shown", phone, async (page) => {
    await open(page, "signIn");
    const names = await page.locator("form input").evaluateAll((all) => all.map((one) => `${one.type} ${one.autocomplete}`));
    if (names.join() !== "email username,password current-password") throw new Error(names.join());
    await page.getByLabel("Password", { exact: true }).fill("tres perros");
    await page.getByRole("button", { name: "Show password" }).click();
    if ((await page.locator("input[autocomplete=current-password]").getAttribute("type")) !== "text") throw new Error("the password stays hidden");
  });

  await walk("sign in: after a wrong code, what helps stays above a phone's keyboard", { width: 390, height: 844 - 336 }, async (page) => {
    await open(page, "signInWrongCode");
    const field = page.getByLabel("Code");
    if ((await field.inputValue()) !== "") throw new Error("the wrong code is still there");
    if (!(await field.evaluate((one) => one === document.activeElement))) throw new Error("the field lost the keyboard");
    for (const name of ["Send a new code", "Use another email"]) {
      const box = await page.getByRole("button", { name }).boundingBox();
      if (!box || box.y < 0 || box.y + box.height > 508) throw new Error(`${name} is out of sight`);
    }
  });

  await walk("sign in: a pasted code keeps its digits alone", phone, async (page) => {
    await open(page, "signInCode");
    const field = page.getByLabel("Code");
    await field.fill("");
    await field.focus();
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text", "4827 1936");
      const field = document.activeElement;
      if (field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))) document.execCommand("insertText", false, "4827 1936");
    });
    if ((await field.inputValue()).replaceAll(" ", "") !== "48271936") throw new Error(await field.inputValue());
  });

  await walk("options of a row: opened, read and closed with the keyboard", desktop, async (page) => {
    await open(page, "accountDevices");
    const button = page.getByRole("button", { name: "Options for iPhone 17" });
    await button.focus();
    await page.keyboard.press("Enter");
    const item = page.getByRole("menuitem", { name: "Sign out" });
    await item.waitFor();
    if (!(await item.evaluate((one) => one === document.activeElement))) throw new Error("the first option is not focused");
    if ((await button.getAttribute("aria-expanded")) !== "true") throw new Error("the button does not say it is open");
    await page.keyboard.press("Escape");
    await item.waitFor({ state: "hidden" });
    if (!(await button.evaluate((one) => one === document.activeElement))) throw new Error("the focus is lost");
  });

  await walk("options of a row: the one that takes something away comes last", phone, async (page) => {
    await open(page, "accountTwoSalons");
    const names = await page.getByRole("menuitem").allInnerTexts();
    if (names.join() !== "Open this salon,Leave the salon") throw new Error(names.join());
  });

  await walk("a shared computer: a name, then the PIN from the keyboard, and the way back", desktop, async (page) => {
    await open(page, "accountChooser");
    await page.getByRole("button", { name: /^Kiara Vega/ }).click();
    await page.getByLabel("PIN").waitFor();
    await page.keyboard.type("48");
    if ((await page.locator(".pin-marks .full").count()) !== 2) throw new Error("the digits do not show");
    await page.getByRole("button", { name: "Someone else" }).click();
    await page.getByRole("heading", { name: "Who is working?" }).waitFor();
    await page.getByRole("button", { name: /^Andrés Colón/ }).click();
    await page.getByRole("button", { name: "Make my PIN" }).waitFor();
  });

  await walk("a staff session: More names who works and offers the next person, and no account", phone, async (page) => {
    await open(page, "accountMoreStaff");
    await page.getByRole("button", { name: "Switch person" }).waitFor();
    for (const name of ["Sign out", "My PIN", "Shared devices", "Switch salon"]) if (await page.getByRole("button", { name }).count()) throw new Error(`${name} shows`);
  });

  await walk("closing a salon: the button waits for its name", phone, async (page) => {
    await open(page, "accountClose");
    const act = page.getByRole("dialog").getByRole("button", { name: "Close the salon" });
    if (!(await act.isDisabled())) throw new Error("it closes with half the name");
    await page.getByLabel("Write Salón Patitas to close it").fill("salón patitas");
    if (await act.isDisabled()) throw new Error("the name does not turn it on");
  });

  await walk("account: every page fits 320 px, also with its text at twice the size", { width: 320, height: 568 }, async (page) => {
    for (const scene of ["signIn", "accountNewPassword", "account", "accountTwoSalons", "accountDevices", "accountCodeShown", "accountShare", "accountChooser", "accountEnterPin", "accountDelete", "accountClose", "accountDeleteLast"]) {
      await open(page, scene);
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      await page.waitForTimeout(150);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (wide > 0) throw new Error(`${scene} is ${wide}px too wide`);
    }
  });
}
