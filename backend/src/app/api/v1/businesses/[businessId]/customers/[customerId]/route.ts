import { getCustomer, updateCustomer } from "@/server/salon/customers";

export const dynamic = "force-dynamic";
export const GET = getCustomer;
export const PATCH = updateCustomer;
