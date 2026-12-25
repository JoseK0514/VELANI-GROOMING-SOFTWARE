import type { Membership } from "@/core/account";
import type { Memory } from "@/core/memory";
import type { Session } from "@/core/session";
import type { Router } from "./router";

/** What every screen inside a salon is given. */
export interface PlaceProps {
  session: Session;
  salon: Membership;
  router: Router;
  memory: Memory;
}
