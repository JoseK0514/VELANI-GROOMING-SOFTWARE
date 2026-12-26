import type { DropOff } from "./booking";
import type { Memory } from "./memory";
import type { WeekChoice } from "./returnVisit";

/**
 * A booking a person left before it was finished. It holds ids and times, and
 * nothing that names a client or a pet.
 */
export interface BookingDraft {
  /** The visit it would have become. Used again, so the server can never save it twice. */
  visitId: string;
  /** It was sent and no answer said whether it was saved. */
  isSent: boolean;
  services: string[];
  /** It started from the pet's last visit. */
  isAgain: boolean;
  weeks?: WeekChoice;
  /** The day the person chose, also while no time on it is. */
  day?: string;
  time?: { locationId: string; serviceDate: string; groomerId: string; dropOff: DropOff };
  keptAt: Date;
}

const daysKept = 7;
const mostKept = 20;

/** The unfinished bookings of one person at one salon, one for each pet, kept on this device for a week. */
export class BookingDrafts {
  private readonly name: string;

  constructor(
    private readonly memory: Memory,
    businessId: string,
    memberId: string,
    private readonly now: () => Date,
  ) {
    this.name = `bookingDrafts.${businessId}.${memberId}`;
  }

  read(petId: string): BookingDraft | undefined {
    return this.all().get(petId);
  }

  keep(petId: string, draft: Omit<BookingDraft, "keptAt">): void {
    const all = this.all();
    all.delete(petId);
    this.write([...all, [petId, { ...draft, keptAt: this.now() }]]);
  }

  forget(petId: string): void {
    const all = this.all();
    if (all.delete(petId)) this.write([...all]);
  }

  private write(all: [string, BookingDraft][]): void {
    if (all.length === 0) this.memory.forget(this.name);
    else this.memory.write(this.name, JSON.stringify(this.latest(all)));
  }

  /** One that may be saved stays, or its pet could be booked twice. */
  private latest(all: [string, BookingDraft][]): [string, BookingDraft][] {
    const left = all.filter(([, draft]) => !draft.isSent).slice(-mostKept);
    return all.filter((one) => one[1].isSent || left.includes(one));
  }

  /** What cannot be read, such as a draft of an older version of the app, is as good as gone. */
  private all(): Map<string, BookingDraft> {
    const oldest = this.now().getTime() - daysKept * 86_400_000;
    try {
      const kept = JSON.parse(this.memory.read(this.name) ?? "[]") as [string, BookingDraft][];
      return new Map(kept.map(([petId, draft]): [string, BookingDraft] => [petId, revived(draft)]).filter(([, draft]) => draft.keptAt.getTime() > oldest));
    } catch {
      return new Map();
    }
  }
}

function revived(draft: BookingDraft): BookingDraft {
  const { time } = draft;
  if (typeof draft.visitId !== "string" || !Array.isArray(draft.services)) throw new Error("not a draft");
  return { ...draft, keptAt: new Date(draft.keptAt), ...(time ? { time: { ...time, dropOff: dated(time.dropOff) } } : {}) };
}

const dated = (dropOff: DropOff): DropOff =>
  dropOff.kind === "window" ? { ...dropOff, from: new Date(dropOff.from), to: new Date(dropOff.to) } : { ...dropOff, at: new Date(dropOff.at) };
