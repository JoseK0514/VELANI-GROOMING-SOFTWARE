import type { Membership } from "./account";
import type { ClientContact, SalonAgreement, SignatureMethod } from "./clients";
import { FileModel, type Redraw } from "./clientsFile";
import { Model } from "./model";
import type { Session } from "./session";
import type { Language } from "./words";

export type Point = { x: number; y: number };

/** What one person gave as a signature, for one text in one language. It never passes to another. */
interface Signature {
  contact: ClientContact | undefined;
  language: Language;
  strokes: Point[][];
  drawn: FileModel;
  paper: FileModel;
}

/**
 * Signing one agreement: who signs, in which language they read it, and how.
 *
 * What was drawn and the photo of the paper belong to the person and the
 * language they were given for. Another person or another language starts with
 * nothing, and a photo that is still being prepared stays with the one it was
 * taken for.
 */
export class SigningModel extends Model {
  method: SignatureMethod = "on_device";
  /** Grows with each new start, so the page begins its pad and its file field again too. */
  turn = 0;
  private signature: Signature;
  private stopListening = () => {};

  constructor(
    private readonly session: Session,
    private readonly salon: Membership,
    private readonly redraw: Redraw,
    readonly agreement: SalonAgreement,
    contact: ClientContact | undefined,
  ) {
    super();
    this.signature = this.begin(contact, contact?.language ?? "es");
  }

  get contact(): ClientContact | undefined {
    return this.signature.contact;
  }

  get language(): Language {
    return this.signature.language;
  }

  get drawn(): FileModel {
    return this.signature.drawn;
  }

  get paper(): FileModel {
    return this.signature.paper;
  }

  get file(): FileModel {
    return this.method === "on_device" ? this.drawn : this.paper;
  }

  get strokes(): readonly Point[][] {
    return this.signature.strokes;
  }

  get canSave(): boolean {
    return this.contact !== undefined && this.file.file !== undefined && !this.file.isBusy && this.file.step !== "saved";
  }

  /** Another person can read another language, and has not signed yet. */
  chooseContact(contact: ClientContact): void {
    if (contact.id !== this.contact?.id) this.startOver(contact, contact.language);
  }

  /** It is signed in the words the person read, so other words are signed again. */
  chooseLanguage(language: Language): void {
    if (language !== this.language) this.startOver(this.contact, language);
  }

  chooseMethod(method: SignatureMethod): void {
    if (this.isLeaving) return;
    this.method = method;
    this.changed();
  }

  startStroke(point: Point): void {
    this.signature.strokes.push([point]);
    this.changed();
  }

  addToStroke(point: Point): void {
    this.signature.strokes.at(-1)?.push(point);
  }

  /** Keeps the picture of the pad, which takes a moment to make. One of a pad that was cleared meanwhile is dropped. */
  async endStroke(picture: Promise<Blob | null>): Promise<void> {
    const { drawn, strokes } = this.signature;
    const made = await picture;
    if (made && strokes === this.signature.strokes) await drawn.choose(made, "image/png");
  }

  clearPad(): void {
    if (this.isLeaving) return;
    this.signature.strokes = [];
    this.drawn.clear();
    this.changed();
  }

  /** @returns The name that signed, once the server confirmed it. */
  async save(clientId: string): Promise<string | undefined> {
    const { contact, language } = this.signature;
    if (!contact || !this.canSave) return undefined;
    const { method, file, agreement } = this;
    const isSaved = await file.send((uploadId) => ({
      kind: "sign",
      clientId,
      versionId: agreement.versionId,
      contactId: contact.id,
      name: contact.name,
      language,
      method,
      uploadId,
    }));
    return isSaved ? contact.name : undefined;
  }

  /** It is on its way or saved, so nothing about it changes any more. */
  private get isLeaving(): boolean {
    const { step } = this.file;
    return step === "sending" || step === "saving" || step === "saved";
  }

  private startOver(contact: ClientContact | undefined, language: Language): void {
    if (this.isLeaving) return;
    this.signature = this.begin(contact, language);
    this.turn += 1;
    this.changed();
  }

  private begin(contact: ClientContact | undefined, language: Language): Signature {
    this.stopListening();
    const file = () => new FileModel(this.session, this.salon, "signature", this.redraw);
    const [drawn, paper] = [file(), file()];
    const stops = [drawn, paper].map((one) => one.subscribe(() => this.changed()));
    this.stopListening = () => stops.forEach((stop) => stop());
    return { contact, language, strokes: [], drawn, paper };
  }
}
