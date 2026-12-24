import { createTimeOff, listTimeOff } from "@/server/salon/time-off";

export const dynamic = "force-dynamic";
export const GET = listTimeOff;
export const POST = createTimeOff;
