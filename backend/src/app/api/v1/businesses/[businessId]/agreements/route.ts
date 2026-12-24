import { createAgreement, listAgreements } from "@/server/salon/catalog";

export const dynamic = "force-dynamic";
export const GET = listAgreements;
export const POST = createAgreement;
