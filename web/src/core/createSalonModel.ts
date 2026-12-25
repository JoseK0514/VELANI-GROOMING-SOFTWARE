import { failureOf } from "./failure";
import { newId } from "./http";
import { Model } from "./model";
import type { Session } from "./session";
import { currentLanguage, type Language } from "./words";

export type CreateSalonProblem = "offline" | "noAnswer" | "refused";

/** Creating a salon, in a way one click can never make two. */
export class CreateSalonModel extends Model {
  static readonly minPlaces = 1;
  static readonly maxPlaces = 50;

  yourName = "";
  salonName = "";
  places = 4;
  isWorking = false;
  problem: CreateSalonProblem | undefined;
  private mayHaveGoneThrough = false;

  constructor(
    private readonly session: Session,
    private readonly language: Language = currentLanguage(),
    private readonly timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone,
    start: Partial<Pick<CreateSalonModel, "yourName" | "salonName" | "places" | "isWorking" | "problem">> = {},
  ) {
    super();
    Object.assign(this, start);
  }

  get needsName(): boolean {
    return this.session.person?.name === "";
  }

  get canCreate(): boolean {
    return !this.isWorking && this.salonName.trim().length > 1 && (!this.needsName || this.yourName.trim().length > 1);
  }

  set(field: "yourName" | "salonName", text: string): void {
    this[field] = text;
    this.changed();
  }

  setPlaces(places: number): void {
    this.places = Math.min(CreateSalonModel.maxPlaces, Math.max(CreateSalonModel.minPlaces, Math.round(places)));
    this.changed();
  }

  async create(): Promise<void> {
    let person = this.session.person;
    if (!this.canCreate || !person) return;
    this.isWorking = true;
    this.problem = undefined;
    this.changed();
    try {
      if (this.mayHaveGoneThrough) {
        // An earlier answer was lost. Ask before sending again, so one click never makes two salons.
        person = await this.session.account.me();
        this.session.update(person);
        if (person.salons.length > 0) return;
      }
      if (person.name === "") {
        person = await this.session.account.setName(this.yourName.trim(), person.version, newId());
        this.session.update(person);
      }
      await this.session.account.createSalon({
        id: newId(),
        memberId: newId(),
        locationId: newId(),
        idempotencyKey: newId(),
        name: this.salonName.trim(),
        language: this.language,
        timeZone: this.timeZone,
        places: this.places,
      });
      this.mayHaveGoneThrough = true;
      this.session.update(await this.session.account.me());
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") {
        this.session.expire();
      } else if (failure.kind === "invalid") {
        this.problem = "refused";
      } else {
        this.mayHaveGoneThrough = true;
        this.problem = failure.kind === "offline" ? "offline" : "noAnswer";
      }
    } finally {
      this.isWorking = false;
      this.changed();
    }
  }
}
