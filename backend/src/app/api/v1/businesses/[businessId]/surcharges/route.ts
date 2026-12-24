import { createSurcharge, listSurcharges } from "@/server/salon/catalog";

export const dynamic = "force-dynamic";
export const GET = listSurcharges;
export const POST = createSurcharge;
