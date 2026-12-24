import { createLocation, listLocations } from "@/server/salon/locations";

export const dynamic = "force-dynamic";
export const GET = listLocations;
export const POST = createLocation;
