import { listAppointments } from "@/server/salon/appointments";
import { createAppointment } from "@/server/salon/booking";

export const dynamic = "force-dynamic";
export const GET = listAppointments;
export const POST = createAppointment;
