import type { Invitation, Person } from "./account";
import { failureOf } from "./failure";
import { Model } from "./model";
import type { Session } from "./session";

export type InvitationWork = "joining" | "declining";
export type InvitationProblem = "offline" | "noAnswer" | "closed";

/** Answering a salon's invitation. */
export class InvitationModel extends Model {
  work: InvitationWork | undefined;
  problem: InvitationProblem | undefined;
  failed: InvitationWork | undefined;

  constructor(
    private readonly session: Session,
    start: Partial<Pick<InvitationModel, "work" | "problem" | "failed">> = {},
  ) {
    super();
    Object.assign(this, start);
  }

  accept(invitation: Invitation): Promise<void> {
    return this.answer(invitation, "joining");
  }

  decline(invitation: Invitation): Promise<void> {
    return this.answer(invitation, "declining");
  }

  private async answer(invitation: Invitation, kind: InvitationWork): Promise<void> {
    if (this.work !== undefined) return;
    this.work = kind;
    this.problem = undefined;
    this.failed = undefined;
    this.changed();
    try {
      let person: Person;
      if (kind === "joining") {
        person = await this.session.account.accept(invitation.businessId);
      } else {
        person = await this.session.account.decline(invitation.businessId);
        this.session.noteDeclined(invitation);
      }
      this.work = undefined;
      this.session.update(person);
    } catch (error) {
      const failure = failureOf(error);
      this.work = undefined;
      if (failure.kind === "signedOut") {
        this.session.expire();
      } else if (failure.kind === "notFound") {
        // The invitation is gone. Show what the server has now.
        try {
          this.session.update(await this.session.account.me());
        } catch {
          this.problem = "closed";
          this.failed = kind;
        }
      } else {
        this.problem = failure.kind === "offline" ? "offline" : "noAnswer";
        this.failed = kind;
      }
    }
    this.changed();
  }
}
