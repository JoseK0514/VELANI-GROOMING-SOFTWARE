"use client";

import { useState } from "react";
import type { Membership } from "@/core/account";
import { whenAndWho } from "@/core/bookingWords";
import { isOffice } from "@/core/clientsList";
import type { DayVisit } from "@/core/salon";
import type { Session } from "@/core/session";
import { t } from "@/core/words";
import { ActionRows } from "./actionRows";
import { SavedNote } from "./bookingParts";
import { NewBooking } from "./newBooking";

interface Common {
  session: Session;
  salon: Membership;
  zone: string;
  now?: () => Date;
  /** Called each time the server has saved a visit, once for every pet. */
  onSaved?: (visit: DayVisit) => void;
}

/**
 * Books the next visit of a pet whose visit is completed. That visit is only
 * read: it stays as it is, whether something gets booked or not. Shows
 * nothing for a visit in any other state, or to a groomer.
 */
export function BookNextVisitRow({ visit, ...rest }: Common & { visit: DayVisit }) {
  if (visit.status !== "completed") return null;
  return <AgainRow {...rest} title={t("Book next visit")} customerId={visit.customerId} petId={visit.petId} visitId={visit.id} />;
}

/** The same from the page of a pet that has a completed visit. */
export function SameAsLastTimeRow(props: Common & { customerId: string; petId: string }) {
  return <AgainRow {...props} title={t("Same as last time")} />;
}

function AgainRow({ session, salon, zone, title, customerId, petId, visitId, now, onSaved }: Common & { title: string; customerId: string; petId: string; visitId?: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [booked, setBooked] = useState<DayVisit[]>([]);
  if (!isOffice(salon)) return null;
  return (
    <div className="next-visit">
      {booked.map((visit) => (
        <SavedNote key={visit.id} notice={{ head: t("%@ booked", visit.petName), detail: whenAndWho(visit, zone) }} />
      ))}
      <ActionRows rows={[{ id: "again", title, onAct: () => setIsOpen(true) }]} />
      {isOpen ? (
        <NewBooking
          session={session}
          salon={salon}
          customerId={customerId}
          petId={petId}
          again={{ visitId }}
          now={now}
          onSaved={onSaved}
          onClose={(visits) => {
            setIsOpen(false);
            if (visits.length > 0) setBooked(visits);
          }}
        />
      ) : null}
    </div>
  );
}
