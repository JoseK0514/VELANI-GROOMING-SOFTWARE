import { type BookingAPI, liveBooking } from "./booking";
import { type ClientsAPI, liveClients } from "./clients";
import { type PaymentsAPI, livePayments } from "./payments";
import { liveSetup, type SetupAPI } from "./setup";

/**
 * The parts of the server beyond the day itself, one for each feature.
 *
 * A screen reaches its part through the session, so a test or a scene can
 * hand it a script instead.
 */
export interface Desk {
  payments: PaymentsAPI;
  clients: ClientsAPI;
  booking: BookingAPI;
  setup: SetupAPI;
}

export const liveDesk: Desk = { payments: livePayments, clients: liveClients, booking: liveBooking, setup: liveSetup };
