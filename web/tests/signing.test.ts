import { beforeEach, describe, expect, it } from "vitest";
import type { ClientContact, SalonAgreement } from "@/core/clients";
import { ScriptedClients } from "@/core/clientsScripted";
import { liveDesk } from "@/core/desk";
import { PlainMemory } from "@/core/memory";
import { ScriptedAccount, ScriptedSalon } from "@/core/scripted";
import { Session } from "@/core/session";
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

const draw = async (model: SigningModel, what = "a line") => {
  model.startStroke({ x: 1, y: 1 });
  model.addToStroke({ x: 40, y: 30 });
  await model.endStroke(() => Promise.resolve(picture(what)));
};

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
    let made: (picture: Blob) => void = () => undefined;
    const { model } = signing();
    model.startStroke({ x: 1, y: 1 });
    model.addToStroke({ x: 40, y: 30 });
    const ending = model.endStroke(() => new Promise((resolve) => (made = resolve)));
    model.chooseContact(carlos);
    made(picture("María's line"));
    await ending;
    expect([model.drawn.file, model.strokes.length, model.canSave]).toEqual([undefined, 0, false]);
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
    expect([model.contact?.id, model.file.file, model.strokes.length, model.canSave]).toEqual(["k-1", undefined, 0, false]);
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
    expect([model.strokes.length, model.canSave]).toEqual([1, true]);
  });

  it("is empty after it was cleared, also when its picture comes late", async () => {
    let made: (picture: Blob) => void = () => undefined;
    const { model } = signing();
    model.startStroke({ x: 1, y: 1 });
    model.addToStroke({ x: 40, y: 30 });
    const ending = model.endStroke(() => new Promise((resolve) => (made = resolve)));
    model.clearPad();
    made(picture("a line"));
    await ending;
    expect([model.strokes.length, model.drawn.file, model.canSave]).toEqual([0, undefined, false]);
  });
});

describe("A signature is a line drawn on purpose", () => {
  const line = async (model: SigningModel, ...points: [number, number][]) => {
    const [first, ...rest] = points.map(([x, y]) => ({ x, y }));
    model.startStroke(first!);
    for (const point of rest) model.addToStroke(point);
    await model.endStroke(async () => picture("the pad"));
  };

  it.each<[string, [number, number][]]>([
    ["a tap", [[50, 50]]],
    ["a finger that rests and trembles", Array.from({ length: 200 }, (_, index) => [50 + (index % 5), 50 + (index % 3)] as [number, number])],
    ["a line that is just too short", [[50, 50], [73, 50]]],
  ])("is not %s", async (_, points) => {
    const { model, api } = signing();
    await line(model, ...points);
    expect([model.mark, model.drawn.file, model.canSave]).toEqual(["tooSmall", undefined, false]);
    expect(await model.save("c-1")).toBeUndefined();
    expect(api.received).toEqual([]);
  });

  it("is not many dots", async () => {
    const { model } = signing();
    for (const x of [10, 60, 110, 160]) await line(model, [x, 50]);
    expect([model.mark, model.canSave]).toEqual(["tooSmall", false]);
  });

  it.each<[string, [number, number][][]]>([
    ["a short line", [[[50, 50], [74, 50]]]],
    ["an X", [[[50, 50], [70, 70]], [[70, 50], [50, 70]]]],
    ["an initial", [[[50, 80], [50, 50], [60, 65], [70, 50], [70, 80]]]],
    ["a small loop", [[[50, 50], [70, 45], [70, 65], [50, 65], [50, 50]]]],
  ])("is %s", async (_, strokes) => {
    const { model } = signing();
    for (const stroke of strokes) await line(model, ...stroke);
    expect([model.mark, model.canSave]).toEqual(["signed", true]);
  });

  it("can follow a dot, and keeps the dots that belong to it", async () => {
    const { model } = signing();
    await line(model, [50, 50]);
    await line(model, [50, 60], [50, 90]);
    expect([model.mark, model.canSave]).toEqual(["signed", true]);
    await line(model, [80, 50]);
    expect([model.mark, model.strokes.length, model.canSave]).toEqual(["signed", 3, true]);
    model.clearPad();
    expect([model.mark, model.canSave]).toEqual(["empty", false]);
  });

  it("is not asked of a signed paper", async () => {
    const { model } = signing();
    await line(model, [50, 50]);
    model.chooseMethod("paper");
    await model.paper.choose(photoOf("María"), "image/jpeg");
    expect(model.canSave).toBe(true);
  });
});
