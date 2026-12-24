import { createCustomer, listCustomers } from "@/server/salon/customers";

export const dynamic = "force-dynamic";
export const GET = listCustomers;
export const POST = createCustomer;
