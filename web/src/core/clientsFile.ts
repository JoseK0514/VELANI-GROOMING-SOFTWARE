import type { Membership } from "./account";
import type { ClientsChange, FilePurpose, FileType, UploadTicket } from "./clients";
import { type Failure, failureOf, mayHaveArrived } from "./failure";
import { newId } from "./http";
import { Model } from "./model";
import { isFinal } from "./clientsSend";
import type { Attempt } from "./salon";
import type { Session } from "./session";

/** The largest file the server takes: 20 MB. */
export const largestFile = 20 * 1024 * 1024;

/** Why a file cannot be sent at all. */
export type FileProblem = "tooLarge" | "wrongType" | "unreadable";

/** A file on its way out: the bytes and what they are. */
export interface ReadyFile {
  bytes: Blob;
  type: FileType;
}

/** Draws a photo again as a JPEG, at most this many pixels on its longer side. Undefined when this device cannot open it. */
export type Redraw = (photo: Blob, longestSide: number) => Promise<Blob | undefined>;

const typeByEnding: Record<string, string> = { heic: "image/heic", heif: "image/heic", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", pdf: "application/pdf" };

/** What the file says it is. Some systems leave the type out, and the ending of its name still tells. */
export const typeOf = (type: string, name: string): string => (type === "image/heif" ? "image/heic" : type || (typeByEnding[name.split(".").at(-1)?.toLowerCase() ?? ""] ?? ""));

/**
 * Gets a file ready for the server, or says why it cannot go.
 *
 * A photo that is too large, or of a type the server refuses, is drawn again
 * as a smaller JPEG. An iPhone's HEIC photo is too, because most browsers
 * cannot show one. If this device cannot draw it, it goes as it is.
 */
export async function readyFile(file: Blob, type: string, purpose: FilePurpose, redraw: Redraw, limit = largestFile): Promise<ReadyFile | FileProblem> {
  if (file.size === 0) return "unreadable";
  if (type === "application/pdf") {
    if (purpose !== "document") return "wrongType";
    return file.size > limit ? "tooLarge" : { bytes: file, type };
  }
  if (!type.startsWith("image/")) return "wrongType";
  const accepted = type === "image/jpeg" || type === "image/png" || type === "image/heic";
  if (accepted && type !== "image/heic" && file.size <= limit) return { bytes: file, type };
  for (const side of [3000, 2000, 1200]) {
    const smaller = await redraw(file, side);
    if (!smaller) break;
    if (smaller.size <= limit) return { bytes: smaller, type: "image/jpeg" };
  }
  if (!accepted) return "wrongType";
  return file.size > limit ? "tooLarge" : { bytes: file, type };
}

export type FileStep =
  /** No file chosen, or the chosen one cannot go. */
  | "empty"
  | "preparing"
  | "ready"
  | "sending"
  /** The file is there. The record that keeps it is being saved. */
  | "saving"
  | "failed"
  | "saved";

export interface FileStart {
  file?: ReadyFile;
  step?: FileStep;
  progress?: number;
  problem?: FileProblem;
  failure?: Failure;
  now?: () => Date;
}

/**
 * One file, from the person's hand to the record that keeps it: ask for a
 * private address, send the bytes there, then save the record.
 *
 * The file stays here until the record is saved. A try that fails picks up
 * where it stopped, so bytes that already arrived are not sent twice.
 */
export class FileModel extends Model {
  file: ReadyFile | undefined;
  step: FileStep;
  problem: FileProblem | undefined;
  failure: Failure | undefined;
  /** How much of the file has left, from 0 to 1. */
  progress: number;

  private readonly now: () => Date;
  private uploadId = newId();
  private ticket: UploadTicket | undefined;
  private isStored = false;
  private unsent: { step: string; attempt: Attempt } | undefined;
  /** Counts the choices, so a slow photo does not replace one chosen after it. */
  private choices = 0;

  constructor(
    private readonly session: Session,
    readonly salon: Membership,
    readonly purpose: FilePurpose,
    private readonly redraw: Redraw,
    start: FileStart = {},
  ) {
    super();
    this.file = start.file;
    this.step = start.step ?? (start.file ? "ready" : "empty");
    this.progress = start.progress ?? 0;
    this.problem = start.problem;
    this.failure = start.failure;
    this.now = start.now ?? (() => new Date());
  }

  get isBusy(): boolean {
    return this.step === "preparing" || this.step === "sending" || this.step === "saving";
  }

  /** The file arrived and its record was on its way when the answer was lost, so it may be saved. */
  get maybeSaved(): boolean {
    return this.isStored && this.failure !== undefined && mayHaveArrived(this.failure);
  }

  async choose(file: Blob, type: string): Promise<void> {
    if (this.step === "sending" || this.step === "saving") return;
    const mine = (this.choices += 1);
    this.step = "preparing";
    this.problem = undefined;
    this.failure = undefined;
    this.changed();
    const ready = await readyFile(file, type, this.purpose, this.redraw);
    if (mine !== this.choices) return;
    this.startOver();
    if (typeof ready === "string") {
      this.file = undefined;
      this.problem = ready;
      this.step = "empty";
    } else {
      this.file = ready;
      this.step = "ready";
    }
    this.changed();
  }

  clear(): void {
    if (this.step === "sending" || this.step === "saving") return;
    this.choices += 1;
    this.file = undefined;
    this.problem = undefined;
    this.failure = undefined;
    this.step = "empty";
    this.startOver();
    this.changed();
  }

  /** Another file is another upload. */
  private startOver(): void {
    this.uploadId = newId();
    this.ticket = undefined;
    this.isStored = false;
    this.unsent = undefined;
    this.progress = 0;
  }

  /** Sends the file, then saves the record that keeps it. True once the server confirmed the record. */
  async send(record: (uploadId: string) => ClientsChange): Promise<boolean> {
    const file = this.file;
    if (!file || this.isBusy) return false;
    const { clients } = this.session.desk;
    const { businessId } = this.salon;
    this.failure = undefined;
    this.problem = undefined;
    try {
      if (!this.isStored) {
        this.step = "sending";
        this.progress = 0;
        this.changed();
        // The address works for a few minutes. The margin covers a clock that is a little off.
        if (!this.ticket || this.ticket.expiresAt.getTime() - this.now().getTime() < 30_000) {
          this.ticket = await clients.openUpload(this.uploadId, this.purpose, file.type, file.bytes.size, businessId);
        }
        await clients.sendFile(this.ticket, file.bytes, (share) => {
          this.progress = share;
          this.changed();
        });
        this.isStored = true;
      }
      this.step = "saving";
      this.progress = 1;
      this.changed();
      const change = record(this.uploadId);
      const written = JSON.stringify(change);
      const attempt = this.unsent?.step === written ? this.unsent.attempt : { key: newId(), at: this.now() };
      this.unsent = { step: written, attempt };
      await clients.apply(change, businessId, attempt);
      this.step = "saved";
      this.changed();
      return true;
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") this.session.expire();
      else if (failure.kind === "invalid" && failure.fields.includes("uploadId")) this.startOver();
      // Storage turned the address down, so the next try asks for a new one.
      else if (failure.kind === "unexpected") this.ticket = undefined;
      if (isFinal(failure)) this.unsent = undefined;
      this.failure = failure;
      this.step = "failed";
      this.changed();
      return false;
    }
  }
}
