import { createService, listServices } from "@/server/salon/catalog";

export const dynamic = "force-dynamic";
export const GET = listServices;
export const POST = createService;
