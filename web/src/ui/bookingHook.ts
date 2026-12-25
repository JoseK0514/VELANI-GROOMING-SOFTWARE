import type { ReactNode } from "react";
import type { Membership } from "@/core/account";
import type { Session } from "@/core/session";

/**
 * A screen that adds a client, or a pet to a client, in the middle of a
 * booking. It opens as a dialog over the booking and calls `onCreated` once
 * the server has saved the household and its pet.
 */
export type AddClientScreen = (props: {
  session: Session;
  salon: Membership;
  /** Set when only a pet is missing: the household it belongs to. */
  customerId?: string;
  onCreated: (customerId: string, petId?: string) => void;
  onClose: () => void;
}) => ReactNode;

/** Not here yet. While this is empty, a booking shows no "New client" and no "New pet". */
export const addClientScreen: AddClientScreen | undefined = undefined;
