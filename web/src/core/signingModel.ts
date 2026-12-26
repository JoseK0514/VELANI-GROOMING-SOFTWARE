import type { Membership } from "./account";
import type { ClientContact, SalonAgreement, SignatureMethod } from "./clients";
import { FileModel, type Redraw } from "./clientsFile";
import { Model } from "./model";
import type { Session } from "./session";
import { type PadMark, type Point, SignatureInk, type Size } from "./signatureInk";
import type { Language } from "./words";

/** What one person gave as a signature, for one text in one language. It never passes to another. */
interface Signature {
  contact: ClientContact | undefined;
  language: Language;
  ink: SignatureInk;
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
  /** Counts the pictures of the pad, so a slow one does not replace a newer one. */
  private pictures = 0;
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

  get ink(): SignatureInk {
    return this.signature.ink;
  }

  /** What the lines that were finished add up to. */
  get mark(): PadMark {
    return this.ink.mark;
  }

  /** A finger or the mouse is on the pad. Until it is lifted nothing else about the signature changes. */
  get isWriting(): boolean {
    return this.ink.isWriting;
  }

  get canSave(): boolean {
    if (this.method === "on_device" && (this.isWriting || this.mark !== "signed")) return false;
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
    if (this.isHeld) return;
    this.method = method;
    this.changed();
  }

  /** The picture there was shows less than the pad does from here on, so it is let go of. */
  startLine(at: Point, pad: Size): void {
    if (this.isHeld) return;
    this.ink.start(at, pad);
    this.drawn.clear();
    this.changed();
  }

  /** Not told to the page: the pad draws it, and nothing else changes with it. */
  addToLine(to: Point): void {
    this.ink.move(to);
  }

  /** The hand was lifted. */
  async endLine(picture: () => Promise<Blob | null>): Promise<void> {
    if (!this.isWriting) return;
    this.ink.end();
    await this.keep(picture);
  }

  /** The system took the finger away, so its line does not count. */
  async cancelLine(picture: () => Promise<Blob | null>): Promise<void> {
    if (!this.isWriting) return;
    this.ink.cancel();
    await this.keep(picture);
  }

  clearPad(): void {
    if (this.isHeld) return;
    this.signature.ink = new SignatureInk();
    this.drawn.clear();
    this.changed();
  }

  /**
   * Keeps the picture of the pad once it holds a signature. It takes a moment
   * to make. One that comes after the pad changed again is dropped, and Save
   * waits for the one of what the pad shows. With no picture at all the page
   * says so, and the person signs again.
   */
  private async keep(picture: () => Promise<Blob | null>): Promise<void> {
    const mine = (this.pictures += 1);
    this.changed();
    if (this.mark !== "signed") return;
    const { drawn, ink } = this.signature;
    const made = await picture().catch(() => null);
    if (mine !== this.pictures || ink !== this.signature.ink || ink.isWriting) return;
    await drawn.choose(made ?? new Blob(), "image/png");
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

  /** A line that is being drawn is finished first, by the hand that draws it. */
  private get isHeld(): boolean {
    return this.isLeaving || this.isWriting;
  }

  private startOver(contact: ClientContact | undefined, language: Language): void {
    if (this.isHeld) return;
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
    return { contact, language, ink: new SignatureInk(), drawn, paper };
  }
}
