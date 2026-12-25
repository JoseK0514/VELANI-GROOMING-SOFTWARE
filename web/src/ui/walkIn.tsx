"use client";

import { useState } from "react";
import type { Membership } from "@/core/account";
import type { DayVisit } from "@/core/salon";
import type { Session } from "@/core/session";
import { t } from "@/core/words";
import { NewBooking } from "./newBooking";
import { LinkButton } from "./parts";

/** For a pet that is standing at the counter: books it for now and checks it in. Owners and front desk see it. */
export function WalkIn({
  session,
  salon,
  locationId,
  onSaved,
  onOpen,
}: {
  session: Session;
  salon: Membership;
  locationId: string | undefined;
  onSaved: (visit: DayVisit) => void;
  /** Opens the visit of a pet that is here, for the price and the next step. */
  onOpen: (visitId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!salon.roles.owner && !salon.roles.frontDesk) return null;
  return (
    <>
      <LinkButton className="walk-in" onClick={() => setOpen(true)}>
        {t("Book and check in")}
      </LinkButton>
      {open ? (
        <NewBooking
          session={session}
          salon={salon}
          purpose="walkIn"
          locationId={locationId}
          onSaved={onSaved}
          onClose={(visits) => {
            setOpen(false);
            const [only, another] = visits;
            // One that comes back later needs nothing more now.
            if (only && !another && (only.status !== "scheduled" || only.dropOffFrom <= new Date())) onOpen(only.id);
          }}
        />
      ) : null}
    </>
  );
}
