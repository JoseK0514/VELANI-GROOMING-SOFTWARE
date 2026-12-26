import { beforeEach, describe, expect, it } from "vitest";
import type { ClientContact, SalonAgreement } from "@/core/clients";
import { ScriptedClients } from "@/core/clientsScripted";
import { liveDesk } from "@/core/desk";
import { PlainMemory } from "@/core/memory";
import { ScriptedAccount, ScriptedSalon } from "@/core/scripted";
import { Session } from "@/core/session";
import type { Point } from "@/core/signatureInk";
import { SigningModel } from "@/core/signingModel";
import { setLanguage } from "@/core/words";
import * as fx from "./fixtures";

const contact = (id: string, name: string, language: "es" | "en"): ClientContact => ({
  id, name, language, isPrimary: id === "k-1", mayPickUp: true, isEmergency: false, isArchived: false, version: 1,
});
const maria = contact("k-1", "María Santiago", "es");
const carlos = contact("k-2", "Carlos Santiago", "en");
const pedro = contact("k-3", "Pedro Santiago", "en");
const waiver = { id: "g-1", versionId: "v-2", name: { es: "Relevo", en: "Waiver" }, text: { es: "Texto", en: "Text" }, isRetired: false } as unknown as SalonAgreement;
const picture = (text: string) => new Blob([text]);
const photoOf = (who: string) => picture(`the paper ${who} signed`);

/** `redraw` stands for a photo that takes a while to prepare. */
function signing({ redraw = async () => undefined as Blob | undefined } = {}) {
  const membership = fx.salon;
  const api = new ScriptedClients({ clients: [], agreements: [waiver] });
  const account = new ScriptedAccount(fx.person({ salons: [membership] }));
  const session = new Session(account, new ScriptedSalon(), new PlainMemory(), { kind: "signedIn", person: account.person }, { ...liveDesk, clients: api });
  return { api, model: new SigningModel(session, membership, redraw, waiver, maria) };
}

const pad = { width: 343, height: 176 };

/** One line on the pad, until the hand is lifted. */
const write = (model: SigningModel, [first, ...rest]: Point[] = [{ x: 1, y: 1 }, { x: 40, y: 30 }]) => {
  model.startLine(first!, pad);
  for (const point of rest) model.addToLine(point);
};
const draw = async (model: SigningModel, what = "a line") => {
  write(model);
  await model.endLine(() => Promise.resolve(picture(what)));
};
/** A picture that is ready when the test says so. */
const slow = () => {
  let ready: (picture: Blob | null) => void = () => undefined;
  return { make: () => new Promise<Blob | null>((resolve) => (ready = resolve)), ready: (picture: Blob | null) => ready(picture) };
};
/** What would be sent. */
const kept = async (model: SigningModel) => model.drawn.file?.bytes.text();

beforeEach(() => setLanguage("en"));

describe("What was signed belongs to the person who signed it", () => {
  it("lets go of the photo of the paper when another person is chosen", async () => {
    const { model, api } = signing();
    model.chooseMethod("paper");
    await model.paper.choose(photoOf("María"), "image/jpeg");
    expect(model.canSave).toBe(true);
    model.chooseContact(carlos);
    expect([model.contact?.id, model.paper.file, model.canSave]).toEqual(["k-2", undefined, false]);
    expect(await model.save("c-1")).toBeUndefined();
    expect(api.received).toEqual([]);
  });

  it("does not bring it back when the first person is chosen again", async () => {
    const { model } = signing();
    model.chooseMethod("paper");
    await model.paper.choose(photoOf("María"), "image/jpeg");
    model.chooseContact(carlos);
    model.chooseContact(maria);
    expect([model.paper.file, model.canSave]).toEqual([undefined, false]);
  });

  it("does not give a photo that was still being prepared to the next person", async () => {
    let ready: (photo: Blob) => void = () => undefined;
    const { model } = signing({ redraw: () => new Promise((resolve) => (ready = resolve)) });
    model.chooseMethod("paper");
    const preparing = model.paper.choose(photoOf("María"), "image/heic");
    model.chooseContact(carlos);
    ready(photoOf("María"));
    await preparing;
    expect([model.paper.file, model.canSave]).toEqual([undefined, false]);
  });

  it("does not give a photo that was still being opened to the next person", async () => {
    const { model } = signing();
    model.chooseMethod("paper");
    // The page took hold of the field before the photo was read.
    const field = model.paper;
    model.chooseContact(carlos);
    await field.choose(photoOf("María"), "image/jpeg");
    expect([model.paper.file, model.canSave]).toEqual([undefined, false]);
  });

  it("does not give a drawing that was still being made to the next person", async () => {
    const { make, ready } = slow();
    const { model } = signing();
    write(model);
    const ending = model.endLine(make);
    model.chooseContact(carlos);
    ready(picture("María's line"));
    await ending;
    expect([model.drawn.file, model.ink.lines.length, model.canSave]).toEqual([undefined, 0, false]);
  });

  it("clears the other way to sign too", async () => {
    const { model } = signing();
    await draw(model);
    model.chooseMethod("paper");
    await model.paper.choose(photoOf("María"), "image/jpeg");
    model.chooseContact(carlos);
    model.chooseMethod("on_device");
    expect([model.drawn.file, model.canSave]).toEqual([undefined, false]);
  });

  it("saves the person, the text, the language and the way it was signed", async () => {
    const { model, api } = signing();
    model.chooseContact(carlos);
    model.chooseMethod("paper");
    await model.paper.choose(photoOf("Carlos"), "image/jpeg");
    expect(await model.save("c-1")).toBe("Carlos Santiago");
    expect(api.received.map((one) => one.change)).toMatchObject([{ kind: "sign", contactId: "k-2", name: "Carlos Santiago", versionId: "v-2", language: "en", method: "paper" }]);
  });

  it("stays with its person while it is being sent", async () => {
    const { model, api } = signing();
    await draw(model);
    const release = api.hold("apply");
    const saving = model.save("c-1");
    await new Promise((resolve) => setTimeout(resolve));
    model.chooseContact(carlos);
    model.chooseLanguage("en");
    model.chooseMethod("paper");
    model.clearPad();
    release();
    expect(await saving).toBe("María Santiago");
    expect([model.contact?.id, model.language, model.method]).toEqual(["k-1", "es", "on_device"]);
    expect(model.canSave).toBe(false);
  });
});

describe("What was signed belongs to the words that were read", () => {
  it.each(["on_device", "paper"] as const)("is signed again when the language changes: %s", async (method) => {
    const { model } = signing();
    model.chooseMethod(method);
    if (method === "paper") await model.paper.choose(photoOf("María"), "image/jpeg");
    else await draw(model);
    expect(model.canSave).toBe(true);
    model.chooseLanguage("en");
    expect([model.contact?.id, model.file.file, model.ink.lines.length, model.canSave]).toEqual(["k-1", undefined, 0, false]);
    model.chooseLanguage("es");
    expect(model.canSave).toBe(false);
  });

  it("stays when the same person or the same language is chosen again", async () => {
    const { model } = signing();
    await draw(model);
    model.chooseContact(maria);
    model.chooseLanguage("es");
    expect(model.canSave).toBe(true);
  });

  it("starts in the language of the next person", () => {
    const { model } = signing();
    model.chooseContact(pedro);
    expect(model.language).toBe("en");
  });
});

describe("The pad shows what would be saved", () => {
  it("keeps its lines while the person looks at the other way to sign", async () => {
    const { model } = signing();
    await draw(model);
    model.chooseMethod("paper");
    expect(model.canSave).toBe(false);
    model.chooseMethod("on_device");
    expect([model.ink.lines.length, model.canSave]).toEqual([1, true]);
  });

  it("is empty after it was cleared, also when its picture comes late", async () => {
    const { make, ready } = slow();
    const { model } = signing();
    write(model);
    const ending = model.endLine(make);
    model.clearPad();
    ready(picture("a line"));
    await ending;
    expect([model.ink.lines.length, model.drawn.file, model.canSave]).toEqual([0, undefined, false]);
  });

  it("cannot be saved while a line is being drawn, or while its picture is made", async () => {
    const { model } = signing();
    await draw(model, "one line");
    expect([model.canSave, await kept(model)]).toEqual([true, "one line"]);
    write(model, [{ x: 50, y: 50 }, { x: 90, y: 90 }]);
    expect([model.canSave, model.drawn.file]).toEqual([false, undefined]);
    const { make, ready } = slow();
    const ending = model.endLine(make);
    expect(model.canSave).toBe(false);
    expect(await model.save("c-1")).toBeUndefined();
    ready(picture("two lines"));
    await ending;
    expect([model.canSave, await kept(model)]).toEqual([true, "two lines"]);
  });

  it("keeps the picture of the last line, whichever comes last", async () => {
    const { model } = signing();
    const [first, second] = [slow(), slow()];
    write(model);
    const one = model.endLine(first.make);
    write(model, [{ x: 50, y: 50 }, { x: 90, y: 90 }]);
    const two = model.endLine(second.make);
    second.ready(picture("two lines"));
    await two;
    first.ready(picture("one line"));
    await one;
    expect([model.canSave, await kept(model)]).toEqual([true, "two lines"]);
  });

  it("does not take the picture of the line before while the next one is drawn", async () => {
    const { model } = signing();
    const { make, ready } = slow();
    write(model);
    const one = model.endLine(make);
    write(model, [{ x: 50, y: 50 }, { x: 90, y: 90 }]);
    ready(picture("one line"));
    await one;
    expect([model.canSave, model.drawn.file]).toEqual([false, undefined]);
  });

  it.each([["comes back empty", () => Promise.resolve(null)], ["fails", () => Promise.reject(new Error("no memory"))]])("says so when the picture %s, and a new one can be drawn", async (_, make) => {
    const { model } = signing();
    write(model);
    await model.endLine(make);
    expect([model.canSave, model.drawn.problem]).toEqual([false, "unreadable"]);
    model.clearPad();
    expect(model.drawn.problem).toBeUndefined();
    await draw(model);
    expect(model.canSave).toBe(true);
  });

  it("goes back to what it was when the system takes the finger away", async () => {
    const { model } = signing();
    write(model);
    await model.cancelLine(async () => picture("nothing"));
    expect([model.mark, model.ink.lines.length, model.canSave]).toEqual(["empty", 0, false]);
    await draw(model);
    write(model, [{ x: 50, y: 50 }, { x: 90, y: 90 }]);
    await model.cancelLine(async () => picture("one line again"));
    expect([model.mark, model.ink.lines.length, model.canSave, await kept(model)]).toEqual(["signed", 1, true, "one line again"]);
  });

  it("holds the person, the language and the way to sign while a line is drawn", async () => {
    const { model } = signing();
    write(model);
    model.chooseContact(carlos);
    model.chooseLanguage("en");
    model.chooseMethod("paper");
    model.clearPad();
    expect([model.contact?.id, model.language, model.method, model.ink.lines.length]).toEqual(["k-1", "es", "on_device", 1]);
    await model.endLine(async () => picture("a line"));
    expect(model.canSave).toBe(true);
  });
});

describe("A dot is not a signature", () => {
  it("keeps no picture of it, and a line can follow", async () => {
    const { model, api } = signing();
    write(model, [{ x: 50, y: 50 }]);
    await model.endLine(async () => picture("a dot"));
    expect([model.mark, model.drawn.file, model.canSave]).toEqual(["tooSmall", undefined, false]);
    expect(await model.save("c-1")).toBeUndefined();
    expect(api.received).toEqual([]);
    await draw(model);
    expect([model.mark, model.canSave]).toEqual(["signed", true]);
    model.clearPad();
    expect([model.mark, model.canSave]).toEqual(["empty", false]);
  });

  it("is not asked of a signed paper", async () => {
    const { model } = signing();
    write(model, [{ x: 50, y: 50 }]);
    await model.endLine(async () => picture("a dot"));
    model.chooseMethod("paper");
    await model.paper.choose(photoOf("María"), "image/jpeg");
    expect(model.canSave).toBe(true);
  });
});
