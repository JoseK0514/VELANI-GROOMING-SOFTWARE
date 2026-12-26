import { authorizeSharedDevice, listSharedDevices } from "@/server/salon/shared-devices";

export const dynamic = "force-dynamic";
export const GET = listSharedDevices;
export const POST = authorizeSharedDevice;
