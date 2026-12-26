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

/**
 * Books the next visit of a pet whose visit is completed. That visit is only
 * read: it stays as it is, whether something gets booked or not. Shows
 * nothing for a visit in any other state, or to a groomer.
 */
export function BookNextVisitRow({
  session,
  salon,
  zone,
  visit,
  now,
  onSaved,
}: {
  session: Session;
  salon: Membership;
  zone: string;
  visit: DayVisit;
  now?: () => Date;
  /** Called each time the server has saved a visit, once for every pet. */
  onSaved?: (visit: DayVisit) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [booked, setBooked] = useState<DayVisit[]>([]);
  if (visit.status !== "completed" || !isOffice(salon)) return null;
  return (
    <div className="next-visit">
      {booked.map((one) => (
        <SavedNote key={one.id} notice={{ head: t("%@ booked", one.petName), detail: whenAndWho(one, zone) }} />
      ))}
      <ActionRows rows={[{ id: "again", title: t("Book next visit"), onAct: () => setIsOpen(true) }]} />
      {isOpen ? (
        <NewBooking
          session={session}
          salon={salon}
          customerId={visit.customerId}
          petId={visit.petId}
          again={{ visitId: visit.id }}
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
