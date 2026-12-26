"use client";

import type { ReactNode } from "react";
import type { Failure } from "@/core/failure";
import type { FlaggedChange, WrittenStep } from "@/core/review";
import { ScriptedReview } from "@/core/reviewScripted";
import type { VisitDetail, VisitEvent, VisitStatus } from "@/core/salon";
import { t } from "@/core/words";
import { Router } from "@/ui/router";
import { Review } from "@/ui/review";
import { Shell } from "@/ui/shell";
import * as sample from "./sample";
import { place, today, world } from "./stage";

/** Steps that arrived too late at the made-up salon, and the visits they were for. */

const { at } = sample;
const daily = { missingAgreements: [], missingDocuments: [], services: [] };

function changed(pet: string, client: string, status: VisitStatus, since: Date, events: Omit<VisitEvent, "id">[]): VisitDetail {
  return {
    visit: { ...sample.coco, id: `scene-late-${pet.toLowerCase()}`, petName: pet, customerName: client, status, statusSince: since, steps: [] },
    contacts: [{ id: `scene-contact-${pet}`, name: client, phone: "(787) 555-0136", isPrimary: true, mayPickUp: true }],
    events: events.map((event, index) => ({ ...event, id: `scene-late-${pet}-${index}` })),
    ...daily,
  };
}

const booked = (at: Date) => ({ status: "scheduled" as const, at, actorId: sample.andres.id });

const nala = changed("Nala", "Luis Ortiz", "cancelled", at(9, 30), [booked(at(15, 5, 4)), { status: "cancelled", from: "scheduled", at: at(9, 30), actorId: sample.sonia.id }]);
const kira = changed("Kira", "Ángel Torres", "no_show", at(12, 15, 1), [booked(at(10, 0, 6)), { status: "no_show", from: "scheduled", at: at(12, 15, 1), actorId: sample.andres.id }]);

const late = (id: string, change: Omit<FlaggedChange, "id" | "written"> & { written?: WrittenStep }): FlaggedChange => ({ id: `scene-change-${id}`, written: {}, ...change });

const changes: FlaggedChange[] = [
  late("bella", {
    memberId: sample.andres.id,
    step: "completePickup",
    visitId: sample.bella.id,
    at: at(10, 38),
    receivedAt: at(10, 38),
    written: { pickedUpBy: "Marta Morales", authorizedBy: "Pedro Morales" },
  }),
  late("nala", { memberId: sample.kiara.id, step: "checkIn", visitId: nala.visit.id, at: at(9, 40), receivedAt: at(10, 25) }),
  late("kira", {
    memberId: sample.kiara.id,
    step: "acceptPrice",
    visitId: kira.visit.id,
    at: at(12, 40, 1),
    receivedAt: at(12, 41, 1),
    written: { totalCents: 5500, acceptedBy: "Ángel Torres" },
  }),
  late("gone", { memberId: "scene-gone", step: "startGrooming", visitId: "scene-late-missing", at: at(9, 15, 3), receivedAt: at(9, 15, 3) }),
];
const many = Array.from({ length: 24 }, (_, index) => ({ ...changes[index % 3]!, id: `scene-many-${index}`, at: at(16, 30 - index, 1 + (index % 2)), receivedAt: at(16, 40, 1 + (index % 2)) }));

const visits = [...sample.everyVisit, nala, kira];

interface ReviewScene {
  changes?: FlaggedChange[];
  /** The change whose sheet is open, and how it stands. */
  opens?: string;
  note?: string;
  isDone?: boolean;
  visitId?: string;
  first?: Failure | "waiting";
  trouble?: Failure;
}

function review(scene: ReviewScene = {}): ReactNode {
  const api = new ScriptedReview(scene.changes ?? changes);
  if (scene.first === "waiting") api.hold();
  else if (scene.first) api.fail("waiting", scene.first);
  const salon = sample.owner;
  const made = world(sample.person({ name: "Sonia Rosario", email: "sonia@patitas.example", salons: [salon] }), undefined, sample.busyDay, visits, { review: api });
  const nothing = () => {};
  return (
    <Shell session={made.session} salon={salon} router={new Router("/more/review")} memory={made.memory}>
      <Review session={made.session} salon={salon} visitId={scene.visitId} from={t("More")} onBack={nothing} onVisit={nothing} onPerson={nothing} start={{ now: sample.now, ...scene }} />
    </Shell>
  );
}

const waiting = { kind: "changeToReview" as const };
const toReview = { ...sample.emptyDay, attention: [waiting, waiting, waiting, waiting] };

export const reviewScenes: Record<string, () => ReactNode> = {
  deskReview: () => review(),
  deskReviewChange: () => review({ opens: "scene-change-nala" }),
  deskReviewPickup: () => review({ opens: "scene-change-bella", note: "Bella se fue a las 10:38. La entrega ya está en su visita." }),
  deskReviewDone: () => review({ opens: "scene-change-nala", isDone: true }),
  deskReviewFails: () => review({ opens: "scene-change-nala", note: "Nala sí vino. Se agendó otra vez.", trouble: { kind: "offline" } }),
  deskReviewVisit: () => review({ visitId: nala.visit.id }),
  deskReviewMany: () => review({ changes: many }),
  deskReviewEmpty: () => review({ changes: [] }),
  deskReviewWaiting: () => review({ first: "waiting" }),
  deskReviewOffline: () => review({ first: { kind: "offline" } }),
  deskReviewOnToday: () => today({ day: toReview }),
  deskMoreUnread: () => {
    const api = new ScriptedReview(changes);
    api.fail("waiting", { kind: "offline" });
    // The connection comes back when the browser says so.
    if (typeof window !== "undefined") window.addEventListener("online", () => api.succeed("waiting"), { once: true });
    return place("/more", sample.owner, [sample.owner], { review: api }, visits);
  },
  deskMore: () => place("/more", sample.owner, [sample.owner], { review: new ScriptedReview(changes) }, visits),
};
